import type { RinD1Database } from "@openrin/contracts";
import type { SupportedLocale } from "@openrin/contracts/lite";
import { buildLocalizedPath, normalizeLocaleTag } from "@openrin/i18n/routing";
import { localizePollsPath } from "../lib/paths.ts";
import type { PollDTO, RelatedEntryLink } from "../lib/types.ts";

const MAX_RELATED_PER_POLL = 5;
const MAX_KEY_CHUNK = 80;
const DEFAULT_PERMALINK_FORMAT = "/post/:slug";
// Only surface published, publicly listed, and non-password-protected entries on /polls.
const PUBLIC_ENTRY_VISIBILITY_SQL =
  "e.status = 'published' AND e.listed = 1 AND e.password_hash IS NULL AND (e.published_at IS NULL OR e.published_at <= ?)";

interface EntryMatchRow {
  id: number;
  slug: string;
  type: string;
  published_at: string | null;
  created_at: string;
}

interface EmbedJoinRow extends EntryMatchRow {
  embed_key: string;
}

interface TranslationTitleRow {
  entry_id: number;
  locale: string;
  title: string;
  sort_order: number;
}

function isMissingTableError(err: unknown, tablePattern: RegExp): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return tablePattern.test(msg);
}

function formatPostPermalink(entry: EntryMatchRow, permalinkFormat: string): string {
  const fmt = permalinkFormat.trim() || DEFAULT_PERMALINK_FORMAT;
  const rawDate = entry.published_at ?? entry.created_at;
  const ms = Date.parse(rawDate);
  const d = Number.isNaN(ms) ? null : new Date(ms);
  const year = d ? String(d.getUTCFullYear()) : "";
  const month = d ? String(d.getUTCMonth() + 1).padStart(2, "0") : "";
  const day = d ? String(d.getUTCDate()).padStart(2, "0") : "";

  const replaced = fmt
    .replace(/:slug\b/g, entry.slug)
    .replace(/:id\b/g, String(entry.id))
    .replace(/:year\b/g, year)
    .replace(/:month\b/g, month)
    .replace(/:day\b/g, day)
    .replace(/\/{2,}/g, "/");

  return replaced.startsWith("/") ? replaced : `/${replaced}`;
}

function buildEntryHref(
  entry: EntryMatchRow,
  permalinkFormat: string,
  locale: string,
  defaultLocale: string,
): string {
  const canonicalPath =
    entry.type === "page" ? `/${entry.slug}` : formatPostPermalink(entry, permalinkFormat);
  const normalizedLoc = normalizeLocaleTag(locale);
  const normalizedDefault = normalizeLocaleTag(defaultLocale);
  if (normalizedLoc && normalizedDefault) {
    return buildLocalizedPath(
      canonicalPath,
      normalizedLoc as SupportedLocale,
      normalizedDefault as SupportedLocale,
    );
  }
  return localizePollsPath(canonicalPath, locale, defaultLocale);
}

function pickBestTitle(
  rows: readonly TranslationTitleRow[],
  locale: string,
  defaultLocale: string,
  fallbackSlug: string,
): string {
  if (rows.length === 0) return fallbackSlug;
  const normLoc = normalizeLocaleTag(locale)?.toLowerCase() ?? locale.toLowerCase();
  const normDef = normalizeLocaleTag(defaultLocale)?.toLowerCase() ?? defaultLocale.toLowerCase();

  let best = rows[0]!;
  let bestRank = 2;
  for (const row of rows) {
    const rowLoc = (normalizeLocaleTag(row.locale) ?? row.locale).toLowerCase();
    const rank = rowLoc === normLoc ? 0 : rowLoc === normDef ? 1 : 2;
    if (rank < bestRank || (rank === bestRank && row.sort_order < best.sort_order)) {
      best = row;
      bestRank = rank;
    }
  }
  return best.title.trim() || fallbackSlug;
}

export async function findRelatedEntriesForPolls(
  db: RinD1Database,
  items: readonly Pick<PollDTO, "slug" | "entrySlug">[],
  options: {
    locale: string;
    defaultLocale: string;
    permalinkFormat?: string;
  },
): Promise<Record<string, RelatedEntryLink[]>> {
  if (items.length === 0) return {};

  const pollSlugs = [...new Set(items.map((item) => item.slug.trim()).filter(Boolean))];
  const legacyByEntrySlug = new Map<string, string[]>();
  for (const item of items) {
    const eSlug = item.entrySlug?.trim();
    if (!eSlug) continue;
    const list = legacyByEntrySlug.get(eSlug);
    if (list) list.push(item.slug);
    else legacyByEntrySlug.set(eSlug, [item.slug]);
  }
  const legacyEntrySlugs = [...legacyByEntrySlug.keys()];
  const nowIso = new Date().toISOString();

  // Map pollSlug -> matched entries (deduplicated by entry.id)
  const matchesByPoll = new Map<string, Map<number, EntryMatchRow>>();
  const allEntries = new Map<number, EntryMatchRow>();

  const recordMatch = (pollSlug: string, entry: EntryMatchRow) => {
    let byId = matchesByPoll.get(pollSlug);
    if (!byId) {
      byId = new Map<number, EntryMatchRow>();
      matchesByPoll.set(pollSlug, byId);
    }
    if (!byId.has(entry.id)) {
      byId.set(entry.id, entry);
    }
    if (!allEntries.has(entry.id)) {
      allEntries.set(entry.id, entry);
    }
  };

  // 1. Lookup via entry_embeds reverse index
  if (pollSlugs.length > 0) {
    try {
      for (let i = 0; i < pollSlugs.length; i += MAX_KEY_CHUNK) {
        const chunk = pollSlugs.slice(i, i + MAX_KEY_CHUNK);
        const placeholders = chunk.map(() => "?").join(", ");
        const res = await db
          .prepare(
            `SELECT ee.embed_key, e.id, e.slug, e.type, e.published_at, e.created_at
             FROM entry_embeds ee
             INNER JOIN entries e ON e.id = ee.entry_id
             WHERE ee.embed_type = 'poll'
               AND ee.embed_key IN (${placeholders})
               AND ${PUBLIC_ENTRY_VISIBILITY_SQL}`,
          )
          .bind(...chunk, nowIso)
          .all<EmbedJoinRow>();
        for (const row of res.results ?? []) {
          recordMatch(row.embed_key, {
            id: Number(row.id),
            slug: row.slug,
            type: row.type,
            published_at: row.published_at ?? null,
            created_at: row.created_at,
          });
        }
      }
    } catch (err) {
      if (!isMissingTableError(err, /no such table:\s*(?:entry_embeds|entries)\b/i)) {
        throw err;
      }
    }
  }

  // 2. Fallback lookup for legacy entry_slug bindings
  if (legacyEntrySlugs.length > 0) {
    try {
      for (let i = 0; i < legacyEntrySlugs.length; i += MAX_KEY_CHUNK) {
        const chunk = legacyEntrySlugs.slice(i, i + MAX_KEY_CHUNK);
        const placeholders = chunk.map(() => "?").join(", ");
        const res = await db
          .prepare(
            `SELECT e.id, e.slug, e.type, e.published_at, e.created_at
             FROM entries e
             WHERE e.slug IN (${placeholders})
               AND ${PUBLIC_ENTRY_VISIBILITY_SQL}`,
          )
          .bind(...chunk, nowIso)
          .all<EntryMatchRow>();
        for (const row of res.results ?? []) {
          const entry: EntryMatchRow = {
            id: Number(row.id),
            slug: row.slug,
            type: row.type,
            published_at: row.published_at ?? null,
            created_at: row.created_at,
          };
          for (const pollSlug of legacyByEntrySlug.get(row.slug) ?? []) {
            recordMatch(pollSlug, entry);
          }
        }
      }
    } catch (err) {
      if (!isMissingTableError(err, /no such table:\s*entries\b/i)) {
        throw err;
      }
    }
  }

  if (allEntries.size === 0) return {};

  // 3. Batch-load titles from entry_translations
  const entryIds = [...allEntries.keys()];
  const titlesByEntryId = new Map<number, TranslationTitleRow[]>();
  try {
    for (let i = 0; i < entryIds.length; i += MAX_KEY_CHUNK) {
      const chunk = entryIds.slice(i, i + MAX_KEY_CHUNK);
      const placeholders = chunk.map(() => "?").join(", ");
      const res = await db
        .prepare(
          `SELECT entry_id, locale, title, sort_order
           FROM entry_translations
           WHERE entry_id IN (${placeholders})
           ORDER BY entry_id ASC, sort_order ASC, id ASC`,
        )
        .bind(...chunk)
        .all<TranslationTitleRow>();
      for (const row of res.results ?? []) {
        const eid = Number(row.entry_id);
        const list = titlesByEntryId.get(eid);
        if (list) list.push({ ...row, entry_id: eid, sort_order: Number(row.sort_order ?? 0) });
        else {
          titlesByEntryId.set(eid, [
            { ...row, entry_id: eid, sort_order: Number(row.sort_order ?? 0) },
          ]);
        }
      }
    }
  } catch (err) {
    if (!isMissingTableError(err, /no such table:\s*entry_translations\b/i)) {
      throw err;
    }
  }

  const permalinkFormat = options.permalinkFormat ?? DEFAULT_PERMALINK_FORMAT;
  const output: Record<string, RelatedEntryLink[]> = {};

  for (const [pollSlug, entryMap] of matchesByPoll) {
    const links: RelatedEntryLink[] = [];
    for (const entry of entryMap.values()) {
      if (links.length >= MAX_RELATED_PER_POLL) break;
      const title = pickBestTitle(
        titlesByEntryId.get(entry.id) ?? [],
        options.locale,
        options.defaultLocale,
        entry.slug,
      );
      links.push({
        entryId: entry.id,
        slug: entry.slug,
        title,
        href: buildEntryHref(entry, permalinkFormat, options.locale, options.defaultLocale),
      });
    }
    if (links.length > 0) {
      output[pollSlug] = links;
    }
  }

  return output;
}
