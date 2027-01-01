/** @jsxImportSource @openrin/jsx */
import type { RinD1Database } from "@openrin/contracts";
import type { SsrNode } from "@openrin/jsx";
import {
  defineSsrPlugin,
  PROSE_EMBEDS_EXTRAS_KEY,
  type SsrLoadedProseEmbeds,
  type SsrPageDefinition,
} from "@openrin/plugin-kernel/ssr";
import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import { Column } from "@openrin/ui/ssr";
import { getPollsCopy, getPollsNavLabel, registerPollsPublicI18n } from "./i18n/public.ts";
import { buildPollsMirrorPathsForLocales, matchPollsPath } from "./lib/paths.ts";
import {
  MAX_MIRROR_PAGES,
  POLLS_EXTRAS_KEY,
  POLLS_PLUGIN_ID,
  type PollDTO,
  PUBLIC_PAGE_SIZE,
} from "./lib/types.ts";
import { withPollsReadFallback } from "./migrations.ts";
import { findRelatedEntriesForPolls } from "./server/related-entries.ts";
import {
  assemblePolls,
  countPublicPolls,
  fetchOptionsForPollIds,
  listPolls,
  type PollRow,
  toPollDto,
} from "./server/repository.ts";
import { readPollsSettings, readPollsSettingsFromSiteHint } from "./server/settings.ts";
import { renderPollCard } from "./ssr/poll-card.tsx";
import { type PollsPageData, renderPollsArchive } from "./ssr/polls-view.tsx";

registerPollsPublicI18n();

export interface MirrorPathsContext {
  readonly db: RinD1Database;
  readonly locales?: readonly string[];
  readonly defaultLocale?: string;
}

export type MirrorableSsrPageDefinition<TData> = SsrPageDefinition<TData> & {
  readonly pluginId?: string;
  readonly mirrorPaths?: (ctx: MirrorPathsContext) => Promise<string[]>;
};

function readPermalinkFormatFromSite(siteLike: unknown): string | undefined {
  if (!siteLike || typeof siteLike !== "object") return undefined;
  const publicSettings = (siteLike as { publicSettings?: unknown }).publicSettings;
  if (!publicSettings || typeof publicSettings !== "object") return undefined;
  const raw = (publicSettings as Record<string, unknown>)["entries.config"];
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!parsed || typeof parsed !== "object") return undefined;
  const fmt = (parsed as Record<string, unknown>).postPermalinkFormat;
  return typeof fmt === "string" && fmt.trim() ? fmt.trim() : undefined;
}

export async function buildPollsMirrorPaths(ctx: MirrorPathsContext): Promise<string[]> {
  const settings = await readPollsSettings(ctx.db);
  if (!settings.showPublicPage) return [];
  const total = await withPollsReadFallback(() => countPublicPolls(ctx.db), 0);
  const totalPages = Math.min(
    MAX_MIRROR_PAGES,
    Math.max(1, Math.ceil(total / Math.max(1, PUBLIC_PAGE_SIZE))),
  );
  return buildPollsMirrorPathsForLocales(totalPages, ctx.locales, ctx.defaultLocale ?? "zh-CN");
}

function resolveRequestedPage(url: URL, params: Record<string, string>): number {
  const paramPage = Number(params.page);
  if (Number.isSafeInteger(paramPage) && paramPage > 1) return paramPage;
  const queryPage = Number(url.searchParams.get("page") ?? "1");
  return Number.isSafeInteger(queryPage) && queryPage > 0 ? queryPage : 1;
}

export const pollsSsrPlugin = defineSsrPlugin({
  id: POLLS_PLUGIN_ID,
  inject: { required: ["ssr"] },
  apply(ctx) {
    const ssr = ctx.require("ssr");

    ctx.onDispose(
      ssr.addNavItem(
        (site) => {
          const settings = readPollsSettingsFromSiteHint(
            site as unknown as Record<string, unknown>,
          );
          if (settings?.showPublicPage !== true) return null;
          const s = site as unknown as ThemeSiteViewModel;
          const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
          return {
            id: "polls",
            label: getPollsNavLabel(locale),
            labelKey: "nav.polls",
            path: "/polls",
            activePatterns: [/^\/polls(?:\/.*)?$/],
          };
        },
        { order: 36 },
      ),
    );

    ctx.onDispose(
      ssr.addProseEmbed("poll", {
        async loadBatch({ db, keys }) {
          const uniqueKeys = [...new Set(keys.map((k) => k.trim()).filter(Boolean))];
          if (uniqueKeys.length === 0) return new Map<string, PollDTO>();
          return withPollsReadFallback(async () => {
            const placeholders = uniqueKeys.map(() => "?").join(", ");
            const rowsRes = await db
              .prepare(
                `SELECT id, slug, question, entry_slug, allow_multiple, status, expires_at, total_votes, created_at, updated_at
                 FROM polls
                 WHERE status IN ('active', 'closed') AND slug IN (${placeholders})`,
              )
              .bind(...uniqueKeys)
              .all<PollRow>();
            const rows = rowsRes.results ?? [];
            if (rows.length === 0) return new Map<string, PollDTO>();
            const optionsMap = await fetchOptionsForPollIds(
              db,
              rows.map((r) => Number(r.id)),
            );
            const result = new Map<string, PollDTO>();
            for (const row of rows) {
              result.set(row.slug, toPollDto(row, optionsMap.get(Number(row.id)) ?? []));
            }
            return result;
          }, new Map<string, PollDTO>());
        },
        render({ key, data, site, renderIsland }) {
          const poll = data instanceof Map ? (data.get(key) as PollDTO | undefined) : undefined;
          if (!poll) return null;
          const siteView = site as unknown as ThemeSiteViewModel;
          const locale = typeof siteView.locale === "string" ? siteView.locale : "zh-CN";
          return (
            <div class="rin-entry-polls rin-embed-poll" data-rin-polls-group="">
              {renderPollCard(poll, locale)}
              {
                renderIsland({
                  name: "polls:polls",
                  hydrate: "idle",
                  props: { ids: [poll.id], locale },
                }) as SsrNode
              }
            </div>
          );
        },
      }),
    );

    ctx.onDispose(
      ssr.extendPageBatch("entry", ({ db, params }) => {
        const subQuery = typeof params.subQuery === "string" ? params.subQuery : undefined;
        const bindArgs = Array.isArray(params.bindArgs) ? params.bindArgs : undefined;
        if (!subQuery || !bindArgs) return null;

        return {
          statements: [
            db
              .prepare(
                // Exclude password-protected entries at SQL time so locked entries never preload polls.
                `SELECT p.id, p.slug, p.question, p.entry_slug, p.allow_multiple, p.status, p.expires_at, p.total_votes, p.created_at, p.updated_at
                 FROM polls p
                 WHERE p.status IN ('active', 'closed')
                   AND p.entry_slug = (SELECT e.slug FROM entries e WHERE e.id = ${subQuery} AND e.password_hash IS NULL LIMIT 1)
                 ORDER BY p.created_at DESC, p.id DESC`,
              )
              .bind(...bindArgs),
            db
              .prepare(
                `SELECT o.id, o.poll_id, o.label, o.sort_order, o.vote_count
                 FROM poll_options o
                 WHERE o.poll_id IN (
                   SELECT p.id FROM polls p
                   WHERE p.status IN ('active', 'closed')
                     AND p.entry_slug = (SELECT e.slug FROM entries e WHERE e.id = ${subQuery} AND e.password_hash IS NULL LIMIT 1)
                 )
                 ORDER BY o.poll_id ASC, o.sort_order ASC, o.id ASC`,
              )
              .bind(...bindArgs),
          ],
          parse(results, state) {
            const pollRows = (results[0]?.results ?? []) as unknown as Parameters<
              typeof assemblePolls
            >[0];
            const optRows = (results[1]?.results ?? []) as unknown as Parameters<
              typeof assemblePolls
            >[1];
            const polls = assemblePolls(pollRows, optRows);
            const extras =
              state.extras && typeof state.extras === "object"
                ? (state.extras as Record<string, unknown>)
                : {};
            extras[POLLS_EXTRAS_KEY] = polls;
            state.extras = extras;
          },
        };
      }),
    );

    ctx.onDispose(
      ssr.addSlot("entry:after-prose", ({ mode, site, model, renderIsland }) => {
        if (mode !== "entry") return null;
        const entry =
          model.entry && typeof model.entry === "object"
            ? (model.entry as { isProtected?: boolean })
            : undefined;
        // Defense in depth: never render polls on password-protected entries.
        if (entry?.isProtected) return null;
        const extras =
          model.extras && typeof model.extras === "object"
            ? (model.extras as Record<string, unknown>)
            : undefined;
        const rawPolls = Array.isArray(extras?.[POLLS_EXTRAS_KEY])
          ? (extras[POLLS_EXTRAS_KEY] as PollDTO[])
          : [];
        const embeddedSlugs = new Set(
          (extras?.[PROSE_EMBEDS_EXTRAS_KEY] as SsrLoadedProseEmbeds | undefined)?.keysByType
            ?.poll ?? [],
        );
        const polls = rawPolls.filter((p) => !embeddedSlugs.has(p.slug));
        if (polls.length === 0) return null;

        const siteView = site as unknown as ThemeSiteViewModel;
        const locale = typeof siteView.locale === "string" ? siteView.locale : "zh-CN";
        const ids = polls.map((p) => p.id);

        return (
          <Column gap={4} class="rin-entry-polls" data-rin-polls-group="">
            {polls.map((poll) => renderPollCard(poll, locale))}
            {
              renderIsland({
                name: "polls:polls",
                hydrate: "idle",
                props: { ids, locale },
              }) as SsrNode
            }
          </Column>
        );
      }),
    );

    const pollsPageDef: MirrorableSsrPageDefinition<PollsPageData> = {
      id: "polls",
      pluginId: POLLS_PLUGIN_ID,
      mirrorPaths: buildPollsMirrorPaths,
      match: matchPollsPath,
      async load({ db, url, preloadedSite }, params) {
        const settings =
          readPollsSettingsFromSiteHint(preloadedSite as unknown as Record<string, unknown>) ??
          (await readPollsSettings(db));
        if (!settings.showPublicPage) return null;

        const page = resolveRequestedPage(url, params);
        const result = await withPollsReadFallback(
          () =>
            listPolls(db, {
              page,
              pageSize: PUBLIC_PAGE_SIZE,
              publicOnly: true,
            }),
          { items: [], total: 0, page: 1, pageSize: PUBLIC_PAGE_SIZE },
        );
        const siteView = preloadedSite as
          | (ThemeSiteViewModel & { defaultLocale?: string })
          | undefined;
        const locale = typeof siteView?.locale === "string" ? siteView.locale : "zh-CN";
        const defaultLocale =
          typeof siteView?.defaultLocale === "string" ? siteView.defaultLocale : locale;
        const permalinkFormat = readPermalinkFormatFromSite(preloadedSite);
        const relatedBySlug = await findRelatedEntriesForPolls(db, result.items, {
          locale,
          defaultLocale,
          permalinkFormat,
        });
        return {
          data: { ...result, relatedBySlug },
          site: preloadedSite,
        };
      },
      render({ data, theme, site, render, slots, renderIsland }) {
        const t = theme as unknown as RinTheme;
        const s = site as unknown as ThemeSiteViewModel & { defaultLocale?: string };
        const pageData = data as PollsPageData;
        const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
        const defaultLocale = typeof s.defaultLocale === "string" ? s.defaultLocale : locale;
        const copy = getPollsCopy(locale);
        const ids = pageData.items.map((p) => p.id);
        const islandNode =
          ids.length > 0
            ? (renderIsland({
                name: "polls:polls",
                hydrate: "idle",
                props: { ids, locale },
              }) as SsrNode)
            : undefined;
        const content = renderPollsArchive(pageData, locale, islandNode, defaultLocale);

        if (t.Layout) {
          const Layout = t.Layout;
          return (
            <Layout
              site={s}
              render={render as never}
              headerActions={slots.headerActions as never}
              title={copy.title}
            >
              {content as SsrNode}
            </Layout>
          );
        }
        return content;
      },
    };

    ctx.onDispose(ssr.addPage<PollsPageData>(pollsPageDef));
  },
});

export default pollsSsrPlugin;
