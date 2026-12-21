import type { RinD1Database } from "@openrin/contracts";
import {
  DEFAULT_POLLS_SETTINGS,
  POLLS_SETTINGS_KEY,
  type PollsSettings,
  parsePollsSettings,
} from "../lib/types.ts";

function isMissingSiteSettingsError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table:\s*site_settings/i.test(msg);
}

export async function readPollsSettings(db: RinD1Database): Promise<PollsSettings> {
  try {
    const row = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(POLLS_SETTINGS_KEY)
      .first<{ value_json?: string }>();
    if (!row?.value_json) return { ...DEFAULT_POLLS_SETTINGS };
    const parsed = JSON.parse(row.value_json) as unknown;
    return parsePollsSettings(parsed);
  } catch (err) {
    if (isMissingSiteSettingsError(err) || err instanceof SyntaxError) {
      return { ...DEFAULT_POLLS_SETTINGS };
    }
    throw err;
  }
}

export async function writePollsSettings(
  db: RinD1Database,
  patch: Partial<PollsSettings>,
): Promise<PollsSettings> {
  const previous = await readPollsSettings(db);
  const next = parsePollsSettings({
    showPublicPage:
      patch.showPublicPage !== undefined ? patch.showPublicPage : previous.showPublicPage,
  });

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO site_settings (key, value_json, is_public, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         is_public = 1,
         updated_at = excluded.updated_at`,
    )
    .bind(POLLS_SETTINGS_KEY, JSON.stringify(next), now)
    .run();

  return next;
}

export function readPollsSettingsFromSiteHint(siteLike: unknown): PollsSettings | null {
  if (!siteLike || typeof siteLike !== "object") return null;
  const publicSettings = (siteLike as { publicSettings?: unknown }).publicSettings;
  if (!publicSettings || typeof publicSettings !== "object") return null;
  const raw = (publicSettings as Record<string, unknown>)[POLLS_SETTINGS_KEY];
  if (raw === undefined) return null;
  return parsePollsSettings(raw);
}
