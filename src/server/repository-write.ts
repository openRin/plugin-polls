import type { RinD1Database, RinD1PreparedStatement } from "@openrin/contracts";
import {
  generatePollSlug,
  MAX_OPTION_LABEL_LENGTH,
  normalizeExpiresAt,
  normalizeSlug,
  type PollDTO,
  type PollOptionInput,
  type PollStatus,
} from "../lib/types.ts";
import { getPollById } from "./repository.ts";

export async function createPoll(
  db: RinD1Database,
  input: {
    slug?: string;
    question: string;
    entrySlug?: string | null;
    allowMultiple?: boolean;
    status?: PollStatus;
    expiresAt?: string | null;
    options: readonly PollOptionInput[];
  },
): Promise<PollDTO> {
  const now = new Date().toISOString();
  const cleanSlug = input.slug?.trim()
    ? normalizeSlug(input.slug) || generatePollSlug(input.question)
    : generatePollSlug(input.question);
  const cleanEntrySlug = input.entrySlug?.trim() ? input.entrySlug.trim() : null;
  const allowMultiple = input.allowMultiple ? 1 : 0;
  const status: PollStatus = input.status ?? "active";
  const expiresAt = normalizeExpiresAt(input.expiresAt) ?? null;

  const inserted = await db
    .prepare(
      `INSERT INTO polls (slug, question, entry_slug, allow_multiple, status, expires_at, total_votes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
       RETURNING id`,
    )
    .bind(
      cleanSlug,
      input.question.trim(),
      cleanEntrySlug,
      allowMultiple,
      status,
      expiresAt,
      now,
      now,
    )
    .first<{ id: number }>();
  const pollId = Number(inserted?.id ?? 0);

  const optionStmts: RinD1PreparedStatement[] = input.options.map((opt, idx) =>
    db
      .prepare(
        `INSERT INTO poll_options (poll_id, label, sort_order, vote_count)
         VALUES (?, ?, ?, 0)`,
      )
      .bind(pollId, opt.label.trim().slice(0, MAX_OPTION_LABEL_LENGTH), idx),
  );
  if (optionStmts.length > 0) {
    await db.batch(optionStmts);
  }

  return (await getPollById(db, pollId))!;
}

export async function updatePoll(
  db: RinD1Database,
  id: number,
  input: {
    slug?: string;
    question?: string;
    entrySlug?: string | null;
    allowMultiple?: boolean;
    status?: PollStatus;
    expiresAt?: string | null;
    options?: readonly PollOptionInput[];
  },
): Promise<PollDTO | null> {
  const existing = await getPollById(db, id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextSlug =
    input.slug !== undefined ? normalizeSlug(input.slug) || existing.slug : existing.slug;
  const nextQuestion = input.question !== undefined ? input.question.trim() : existing.question;
  const nextEntrySlug =
    input.entrySlug !== undefined
      ? input.entrySlug?.trim()
        ? input.entrySlug.trim()
        : null
      : existing.entrySlug;
  const nextAllowMultiple =
    input.allowMultiple !== undefined
      ? input.allowMultiple
        ? 1
        : 0
      : existing.allowMultiple
        ? 1
        : 0;
  const nextStatus: PollStatus =
    input.status === "closed" && existing.status === "draft"
      ? "draft"
      : (input.status ?? existing.status);
  const nextExpiresAt =
    input.expiresAt !== undefined
      ? (normalizeExpiresAt(input.expiresAt) ?? null)
      : existing.expiresAt;

  const stmts: RinD1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE polls
         SET slug = ?, question = ?, entry_slug = ?, allow_multiple = ?, status = ?, expires_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        nextSlug,
        nextQuestion,
        nextEntrySlug,
        nextAllowMultiple,
        nextStatus,
        nextExpiresAt,
        now,
        id,
      ),
  ];

  if (input.options) {
    const existingIds = new Set(existing.options.map((o) => o.id));
    const keptIds = new Set<number>();

    for (let idx = 0; idx < input.options.length; idx += 1) {
      const opt = input.options[idx]!;
      const label = opt.label.trim().slice(0, MAX_OPTION_LABEL_LENGTH);
      if (opt.id && existingIds.has(opt.id) && !keptIds.has(opt.id)) {
        keptIds.add(opt.id);
        stmts.push(
          db
            .prepare(
              "UPDATE poll_options SET label = ?, sort_order = ? WHERE id = ? AND poll_id = ?",
            )
            .bind(label, idx, opt.id, id),
        );
      } else {
        stmts.push(
          db
            .prepare(
              "INSERT INTO poll_options (poll_id, label, sort_order, vote_count) VALUES (?, ?, ?, 0)",
            )
            .bind(id, label, idx),
        );
      }
    }

    for (const oldOpt of existing.options) {
      if (!keptIds.has(oldOpt.id) && oldOpt.voteCount === 0 && existing.status === "draft") {
        stmts.push(
          db.prepare("DELETE FROM poll_options WHERE id = ? AND poll_id = ?").bind(oldOpt.id, id),
        );
      }
    }

    stmts.push(
      db
        .prepare(
          "UPDATE polls SET total_votes = (SELECT COUNT(*) FROM poll_votes WHERE poll_id = ?) WHERE id = ?",
        )
        .bind(id, id),
    );
  }

  await db.batch(stmts);
  return getPollById(db, id);
}

export async function setPollStatus(
  db: RinD1Database,
  id: number,
  status: PollStatus,
): Promise<PollDTO | null> {
  const now = new Date().toISOString();
  const res = await db
    .prepare(
      "UPDATE polls SET status = ?, updated_at = ? WHERE id = ? AND (status != 'draft' OR ? != 'closed') RETURNING id",
    )
    .bind(status, now, id, status)
    .first<{ id: number }>();
  if (!res) return null;
  return getPollById(db, id);
}

export async function deletePoll(db: RinD1Database, id: number): Promise<string | null> {
  const existing = await db
    .prepare("SELECT id, slug FROM polls WHERE id = ? LIMIT 1")
    .bind(id)
    .first<{ id: number; slug: string }>();
  if (!existing) return null;
  await db.batch([
    db.prepare("DELETE FROM poll_votes WHERE poll_id = ?").bind(id),
    db.prepare("DELETE FROM poll_options WHERE poll_id = ?").bind(id),
    db.prepare("DELETE FROM polls WHERE id = ?").bind(id),
  ]);
  return existing.slug;
}
