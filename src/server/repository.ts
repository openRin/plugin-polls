import type { RinD1Database } from "@openrin/contracts";
import {
  isPollClosed,
  type PaginatedPollsResult,
  type PollDTO,
  type PollOptionDTO,
  type PollStatus,
} from "../lib/types.ts";

export interface PollRow {
  id: number;
  slug: string;
  question: string;
  entry_slug: string | null;
  allow_multiple: number;
  status: string;
  expires_at: string | null;
  total_votes: number;
  created_at: string;
  updated_at: string;
}

export interface PollOptionRow {
  id: number;
  poll_id: number;
  label: string;
  sort_order: number;
  vote_count: number;
}

function normalizeStatus(raw: string): PollStatus {
  if (raw === "closed" || raw === "draft") return raw;
  return "active";
}

function toOptionDto(row: PollOptionRow): PollOptionDTO {
  return {
    id: Number(row.id),
    pollId: Number(row.poll_id),
    label: row.label,
    sortOrder: Number(row.sort_order),
    voteCount: Math.max(0, Number(row.vote_count ?? 0)),
  };
}

export function toPollDto(row: PollRow, options: PollOptionDTO[], nowMs = Date.now()): PollDTO {
  const status = normalizeStatus(row.status);
  const expiresAt = row.expires_at ?? null;
  return {
    id: Number(row.id),
    slug: row.slug,
    question: row.question,
    entrySlug: row.entry_slug ?? null,
    allowMultiple: Number(row.allow_multiple) === 1,
    status,
    expiresAt,
    isClosed: isPollClosed(status, expiresAt, nowMs),
    totalVotes: Math.max(0, Number(row.total_votes ?? 0)),
    options,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function groupPollOptions(rows: readonly PollOptionRow[]): Map<number, PollOptionDTO[]> {
  const grouped = new Map<number, PollOptionDTO[]>();
  for (const row of rows) {
    const opt = toOptionDto(row);
    const list = grouped.get(opt.pollId);
    if (list) list.push(opt);
    else grouped.set(opt.pollId, [opt]);
  }
  return grouped;
}

export function assemblePolls(
  pollRows: readonly PollRow[],
  optionRows: readonly PollOptionRow[],
  nowMs = Date.now(),
): PollDTO[] {
  const grouped = groupPollOptions(optionRows);
  return pollRows.map((row) => toPollDto(row, grouped.get(Number(row.id)) ?? [], nowMs));
}

export async function fetchOptionsForPollIds(
  db: RinD1Database,
  pollIds: readonly number[],
): Promise<Map<number, PollOptionDTO[]>> {
  if (pollIds.length === 0) return new Map();
  const placeholders = pollIds.map(() => "?").join(", ");
  const res = await db
    .prepare(
      `SELECT id, poll_id, label, sort_order, vote_count
       FROM poll_options
       WHERE poll_id IN (${placeholders})
       ORDER BY poll_id ASC, sort_order ASC, id ASC`,
    )
    .bind(...pollIds)
    .all<PollOptionRow>();
  return groupPollOptions(res.results ?? []);
}

export async function getPollById(db: RinD1Database, id: number): Promise<PollDTO | null> {
  const row = await db
    .prepare(
      `SELECT id, slug, question, entry_slug, allow_multiple, status, expires_at, total_votes, created_at, updated_at
       FROM polls WHERE id = ? LIMIT 1`,
    )
    .bind(id)
    .first<PollRow>();
  if (!row) return null;
  const optionsMap = await fetchOptionsForPollIds(db, [Number(row.id)]);
  return toPollDto(row, optionsMap.get(Number(row.id)) ?? []);
}

export async function listPolls(
  db: RinD1Database,
  params: {
    page: number;
    pageSize: number;
    publicOnly?: boolean;
    status?: PollStatus | null;
    entrySlug?: string | null;
    query?: string;
  },
): Promise<PaginatedPollsResult> {
  const pageSize = Math.max(1, Math.min(50, Math.floor(params.pageSize)));
  const requestedPage = Math.max(1, Math.floor(params.page));
  const where: string[] = [];
  const binds: (string | number)[] = [];

  if (params.publicOnly) {
    where.push("status IN ('active', 'closed')");
  } else if (params.status) {
    where.push("status = ?");
    binds.push(params.status);
  }
  if (params.entrySlug) {
    where.push("entry_slug = ?");
    binds.push(params.entrySlug);
  }
  if (params.query?.trim()) {
    where.push("(question LIKE ? OR slug LIKE ? OR COALESCE(entry_slug, '') LIKE ?)");
    const pattern = `%${params.query.trim()}%`;
    binds.push(pattern, pattern, pattern);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const countRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM polls ${whereSql}`)
    .bind(...binds)
    .first<{ cnt: number }>();
  const total = Number(countRow?.cnt ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  const rowsRes = await db
    .prepare(
      `SELECT id, slug, question, entry_slug, allow_multiple, status, expires_at, total_votes, created_at, updated_at
       FROM polls ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(...binds, pageSize, offset)
    .all<PollRow>();
  const rows = rowsRes.results ?? [];
  const optionsMap = await fetchOptionsForPollIds(
    db,
    rows.map((r) => Number(r.id)),
  );
  const items = rows.map((row) => toPollDto(row, optionsMap.get(Number(row.id)) ?? []));
  return { items, total, page, pageSize };
}

export async function countPublicPolls(db: RinD1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS cnt FROM polls WHERE status IN ('active', 'closed')")
    .first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

export {
  type CastVoteOutcome,
  castPollVote,
  getPollResultsByIds,
  getVotedOptionIds,
} from "./repository-votes.ts";
export { createPoll, deletePoll, setPollStatus, updatePoll } from "./repository-write.ts";
