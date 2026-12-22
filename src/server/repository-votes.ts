import type { RinD1Database, RinD1PreparedStatement } from "@openrin/contracts";
import { isPollExpired, type PollResultDTO } from "../lib/types.ts";
import { fetchOptionsForPollIds, getPollById, type PollRow, toPollDto } from "./repository.ts";

export async function getVotedOptionIds(
  db: RinD1Database,
  pollIds: readonly number[],
  voterHash: string,
): Promise<Map<number, number[]>> {
  const result = new Map<number, number[]>();
  if (pollIds.length === 0 || !voterHash) return result;
  const placeholders = pollIds.map(() => "?").join(", ");
  const res = await db
    .prepare(
      `SELECT poll_id, option_id FROM poll_votes
       WHERE poll_id IN (${placeholders}) AND voter_hash = ?
       ORDER BY option_id ASC`,
    )
    .bind(...pollIds, voterHash)
    .all<{ poll_id: number; option_id: number }>();
  for (const row of res.results ?? []) {
    const pid = Number(row.poll_id);
    const oid = Number(row.option_id);
    const list = result.get(pid);
    if (list) list.push(oid);
    else result.set(pid, [oid]);
  }
  return result;
}

export async function getPollResultsByIds(
  db: RinD1Database,
  ids: readonly number[],
  voterMap: ReadonlyMap<number, string>,
): Promise<PollResultDTO[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(", ");
  const rowsRes = await db
    .prepare(
      `SELECT id, slug, question, entry_slug, allow_multiple, status, expires_at, total_votes, created_at, updated_at
       FROM polls
       WHERE id IN (${placeholders}) AND status IN ('active', 'closed')`,
    )
    .bind(...ids)
    .all<PollRow>();
  const rows = rowsRes.results ?? [];
  if (rows.length === 0) return [];

  const optionsMap = await fetchOptionsForPollIds(
    db,
    rows.map((r) => Number(r.id)),
  );

  const voteQueries = rows
    .map((r) => ({ id: Number(r.id), hash: voterMap.get(Number(r.id)) ?? "" }))
    .filter((entry) => entry.hash.length > 0);
  const votedByPoll = new Map<number, number[]>();
  if (voteQueries.length > 0) {
    const conds = voteQueries.map(() => "(poll_id = ? AND voter_hash = ?)").join(" OR ");
    const binds: (string | number)[] = [];
    for (const q of voteQueries) binds.push(q.id, q.hash);
    const voteRes = await db
      .prepare(`SELECT poll_id, option_id FROM poll_votes WHERE ${conds} ORDER BY option_id ASC`)
      .bind(...binds)
      .all<{ poll_id: number; option_id: number }>();
    for (const vr of voteRes.results ?? []) {
      const pid = Number(vr.poll_id);
      const oid = Number(vr.option_id);
      const list = votedByPoll.get(pid);
      if (list) list.push(oid);
      else votedByPoll.set(pid, [oid]);
    }
  }

  const nowMs = Date.now();
  return rows.map((row) => {
    const poll = toPollDto(row, optionsMap.get(Number(row.id)) ?? [], nowMs);
    return {
      id: poll.id,
      status: poll.status,
      isClosed: poll.isClosed,
      allowMultiple: poll.allowMultiple,
      expiresAt: poll.expiresAt,
      totalVotes: poll.totalVotes,
      options: poll.options.map((o) => ({ id: o.id, voteCount: o.voteCount })),
      votedOptionIds: votedByPoll.get(poll.id) ?? [],
    };
  });
}

export type CastVoteOutcome =
  | { ok: true; result: PollResultDTO }
  | {
      ok: false;
      reason:
        | "not_found"
        | "draft"
        | "closed"
        | "expired"
        | "single_choice_only"
        | "invalid_option"
        | "already_voted";
    };

export async function castPollVote(
  db: RinD1Database,
  pollId: number,
  rawOptionIds: readonly number[],
  voterHash: string,
): Promise<CastVoteOutcome> {
  const uniqueIds = [...new Set(rawOptionIds)];
  const poll = await getPollById(db, pollId);
  if (!poll) return { ok: false, reason: "not_found" };
  if (poll.status === "draft") return { ok: false, reason: "draft" };
  if (poll.status === "closed") return { ok: false, reason: "closed" };
  if (isPollExpired(poll.expiresAt)) return { ok: false, reason: "expired" };
  if (!poll.allowMultiple && uniqueIds.length > 1) {
    return { ok: false, reason: "single_choice_only" };
  }

  const validOptionIds = new Set(poll.options.map((o) => o.id));
  for (const oid of uniqueIds) {
    if (!validOptionIds.has(oid)) return { ok: false, reason: "invalid_option" };
  }

  const existingVotes = await db
    .prepare("SELECT option_id FROM poll_votes WHERE poll_id = ? AND voter_hash = ? LIMIT 1")
    .bind(pollId, voterHash)
    .first<{ option_id: number }>();
  if (existingVotes) {
    return { ok: false, reason: "already_voted" };
  }

  const now = new Date().toISOString();
  const isMultiSubmit = uniqueIds.length > 1 ? 1 : 0;
  const stmts: RinD1PreparedStatement[] = uniqueIds.map((oid) =>
    db
      .prepare(
        `INSERT INTO poll_votes (poll_id, option_id, voter_hash, created_at)
         SELECT ?, ?, ?, ?
         FROM polls p
         WHERE p.id = ?
           AND p.status = 'active'
           AND (p.expires_at IS NULL OR p.expires_at > ?)
           AND (? = 0 OR p.allow_multiple = 1)
           AND EXISTS (SELECT 1 FROM poll_options o WHERE o.id = ? AND o.poll_id = p.id)
           AND (p.allow_multiple = 1 OR NOT EXISTS (SELECT 1 FROM poll_votes v WHERE v.poll_id = p.id AND v.voter_hash = ?))`,
      )
      .bind(pollId, oid, voterHash, now, pollId, now, isMultiSubmit, oid, voterHash),
  );
  stmts.push(
    db
      .prepare(
        `UPDATE poll_options
         SET vote_count = (
           SELECT COUNT(*) FROM poll_votes
           WHERE poll_votes.poll_id = poll_options.poll_id
             AND poll_votes.option_id = poll_options.id
         )
         WHERE poll_id = ?`,
      )
      .bind(pollId),
    db
      .prepare(
        `UPDATE polls
         SET total_votes = (
           SELECT COUNT(*) FROM poll_votes WHERE poll_votes.poll_id = polls.id
         ),
         updated_at = ?
         WHERE id = ?`,
      )
      .bind(now, pollId),
  );

  const results = await db.batch(stmts);
  let insertedRows = 0;
  for (let i = 0; i < uniqueIds.length; i += 1) {
    insertedRows += Number(
      (results[i] as { meta?: { changes?: number } } | undefined)?.meta?.changes ?? 0,
    );
  }
  if (insertedRows < uniqueIds.length) {
    const latest = await getPollById(db, pollId);
    if (!latest) return { ok: false, reason: "not_found" };
    if (latest.status === "draft") return { ok: false, reason: "draft" };
    if (latest.status === "closed") return { ok: false, reason: "closed" };
    if (isPollExpired(latest.expiresAt)) return { ok: false, reason: "expired" };
    if (!latest.allowMultiple && uniqueIds.length > 1) {
      return { ok: false, reason: "single_choice_only" };
    }
    const latestOptIds = new Set(latest.options.map((o) => o.id));
    if (uniqueIds.some((oid) => !latestOptIds.has(oid))) {
      return { ok: false, reason: "invalid_option" };
    }
    return { ok: false, reason: "already_voted" };
  }

  const [updatedPoll, votedMap] = await Promise.all([
    getPollById(db, pollId),
    getVotedOptionIds(db, [pollId], voterHash),
  ]);
  const finalPoll = updatedPoll!;
  return {
    ok: true,
    result: {
      id: finalPoll.id,
      status: finalPoll.status,
      isClosed: finalPoll.isClosed,
      allowMultiple: finalPoll.allowMultiple,
      expiresAt: finalPoll.expiresAt,
      totalVotes: finalPoll.totalVotes,
      options: finalPoll.options.map((o) => ({ id: o.id, voteCount: o.voteCount })),
      votedOptionIds: votedMap.get(pollId) ?? [],
    },
  };
}
