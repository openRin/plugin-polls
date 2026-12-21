import { type InferOutput, v } from "@openrin/contracts";

export const POLLS_PLUGIN_ID = "polls";
export const POLLS_CACHE_SCOPE = "plugin:polls";
export const POLLS_EXTRAS_KEY = "polls";
export const POLLS_SETTINGS_KEY = "polls.settings";

export interface PollsSettings {
  showPublicPage: boolean;
}

export const DEFAULT_POLLS_SETTINGS: PollsSettings = {
  showPublicPage: false,
};

export const PollsSettingsSchema = v.object({
  showPublicPage: v.boolean(),
});

export function parsePollsSettings(raw: unknown): PollsSettings {
  let candidate: unknown = raw;
  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return { ...DEFAULT_POLLS_SETTINGS };
    }
  }
  if (!candidate || typeof candidate !== "object") {
    return { ...DEFAULT_POLLS_SETTINGS };
  }
  const obj = candidate as Record<string, unknown>;
  return {
    showPublicPage: obj.showPublicPage === true,
  };
}

export interface RelatedEntryLink {
  entryId: number;
  slug: string;
  title: string;
  href: string;
}

export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 8;
export const MAX_QUESTION_LENGTH = 240;
export const MAX_OPTION_LABEL_LENGTH = 120;
export const MAX_SLUG_LENGTH = 80;
export const PUBLIC_PAGE_SIZE = 10;
export const MAX_PUBLIC_PAGE_SIZE = 50;
export const ADMIN_PAGE_SIZE = 20;
export const MAX_MIRROR_PAGES = 20;
export const MAX_RESULT_BATCH_IDS = 50;

export type PollStatus = "active" | "closed" | "draft";

export interface PollOptionDTO {
  id: number;
  pollId: number;
  label: string;
  sortOrder: number;
  voteCount: number;
}

export interface PollDTO {
  id: number;
  slug: string;
  question: string;
  entrySlug: string | null;
  allowMultiple: boolean;
  status: PollStatus;
  expiresAt: string | null;
  isClosed: boolean;
  totalVotes: number;
  options: PollOptionDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface PollResultDTO {
  id: number;
  status: PollStatus;
  isClosed: boolean;
  allowMultiple: boolean;
  expiresAt: string | null;
  totalVotes: number;
  options: Array<{ id: number; voteCount: number }>;
  votedOptionIds: number[];
}

export interface PaginatedPollsResult {
  items: PollDTO[];
  total: number;
  page: number;
  pageSize: number;
}

const PollOptionInputSchema = v.object({
  id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  label: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_OPTION_LABEL_LENGTH)),
});

export const PollStatusSchema = v.picklist(["active", "closed", "draft"]);

export const CreatePollSchema = v.object({
  slug: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(MAX_SLUG_LENGTH))),
  question: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_QUESTION_LENGTH)),
  entrySlug: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(160)))),
  allowMultiple: v.optional(v.boolean()),
  status: v.optional(PollStatusSchema),
  expiresAt: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(64)))),
  options: v.pipe(
    v.array(PollOptionInputSchema),
    v.minLength(MIN_POLL_OPTIONS),
    v.maxLength(MAX_POLL_OPTIONS),
  ),
});

export const UpdatePollSchema = v.object({
  slug: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_SLUG_LENGTH))),
  question: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_QUESTION_LENGTH)),
  ),
  entrySlug: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(160)))),
  allowMultiple: v.optional(v.boolean()),
  status: v.optional(PollStatusSchema),
  expiresAt: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(64)))),
  options: v.optional(
    v.pipe(
      v.array(PollOptionInputSchema),
      v.minLength(MIN_POLL_OPTIONS),
      v.maxLength(MAX_POLL_OPTIONS),
    ),
  ),
});

export const VotePollSchema = v.object({
  optionIds: v.pipe(
    v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
    v.minLength(1),
    v.maxLength(MAX_POLL_OPTIONS),
  ),
});

export type PollOptionInput = InferOutput<typeof PollOptionInputSchema>;
export type CreatePollInput = InferOutput<typeof CreatePollSchema>;
export type UpdatePollInput = InferOutput<typeof UpdatePollSchema>;
export type VotePollInput = InferOutput<typeof VotePollSchema>;

export function isPollExpired(expiresAt: string | null, nowMs = Date.now()): boolean {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) return false;
  return parsed <= nowMs;
}

export function isPollClosed(
  status: PollStatus,
  expiresAt: string | null,
  nowMs = Date.now(),
): boolean {
  if (status === "closed") return true;
  if (status === "draft") return false;
  return isPollExpired(expiresAt, nowMs);
}

export function normalizeSlug(raw: string): string {
  const ascii = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]+/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii.slice(0, MAX_SLUG_LENGTH);
}

export function generatePollSlug(question: string): string {
  const base = normalizeSlug(question).slice(0, 40);
  const rand = crypto.getRandomValues(new Uint8Array(4));
  let suffix = "";
  for (let i = 0; i < rand.length; i += 1) {
    suffix += rand[i]!.toString(16).padStart(2, "0");
  }
  return base ? `${base}-${suffix}` : `poll-${suffix}`;
}

export function normalizeExpiresAt(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw.trim() === "") return null;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString();
}

export function computeOptionPercent(voteCount: number, totalVotes: number): number {
  if (totalVotes <= 0 || voteCount <= 0) return 0;
  return Math.min(100, Math.round((voteCount / totalVotes) * 100));
}
