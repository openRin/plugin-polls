import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { setCacheScope } from "@openrin/server/cache-scope";
import { AppError, validateJson } from "@openrin/server/errors";
import { registerPollsServerErrors } from "../i18n/errors.ts";
import {
  ADMIN_PAGE_SIZE,
  type CreatePollInput,
  CreatePollSchema,
  normalizeExpiresAt,
  POLLS_CACHE_SCOPE,
  type PollStatus,
  type PollsSettings,
  PollsSettingsSchema,
  type UpdatePollInput,
  UpdatePollSchema,
} from "../lib/types.ts";
import { ensurePollsTables } from "../migrations.ts";
import {
  createPoll,
  deletePoll,
  getPollById,
  listPolls,
  setPollStatus,
  updatePoll,
} from "./repository.ts";
import { readPollsSettings, writePollsSettings } from "./settings.ts";

function parsePollId(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError("BAD_REQUEST", 400, "polls.invalidId");
  }
  return num;
}

function parseStatusFilter(raw: string | undefined): PollStatus | null {
  if (raw === "active" || raw === "closed" || raw === "draft") return raw;
  return null;
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed/i.test(msg);
}

function assertValidExpiresAt(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined || raw === null || raw.trim() === "") return raw;
  const normalized = normalizeExpiresAt(raw);
  if (normalized === undefined) {
    throw new AppError("BAD_REQUEST", 400, "polls.invalidExpiresAt");
  }
  return normalized;
}

export function createPollsAdminRoutes(getDb: () => RinD1Database) {
  registerPollsServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensurePollsTables(db);
    const page = Number(c.req.query("page") ?? "1") || 1;
    const pageSize = Number(c.req.query("pageSize") ?? String(ADMIN_PAGE_SIZE)) || ADMIN_PAGE_SIZE;
    const status = parseStatusFilter(c.req.query("status"));
    const query = c.req.query("q") ?? "";
    const result = await listPolls(db, { page, pageSize, status, query });
    return c.json(result);
  });

  app.get("/settings", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const settings = await readPollsSettings(db);
    return c.json({ settings });
  });

  app.put("/settings", validateJson(PollsSettingsSchema, "polls.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const input = c.req.valid<PollsSettings>("json");
    const settings = await writePollsSettings(db, input);
    setCacheScope(c, "full");
    return c.json({ settings });
  });

  app.get("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensurePollsTables(db);
    const id = parsePollId(c.req.param("id"));
    const item = await getPollById(db, id);
    if (!item) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    return c.json({ item });
  });

  app.post("/", validateJson(CreatePollSchema, "polls.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensurePollsTables(db);
    const input = c.req.valid<CreatePollInput>("json");
    const expiresAt = assertValidExpiresAt(input.expiresAt);
    let created: Awaited<ReturnType<typeof createPoll>>;
    try {
      created = await createPoll(db, { ...input, expiresAt });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "polls.duplicateSlug");
      }
      throw err;
    }
    setCacheScope(c, `${POLLS_CACHE_SCOPE}|embed:poll:${created.slug}`);
    return c.json({ item: created }, 201);
  });

  app.put("/:id", validateJson(UpdatePollSchema, "polls.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensurePollsTables(db);
    const id = parsePollId(c.req.param("id"));
    const input = c.req.valid<UpdatePollInput>("json");
    const expiresAt = assertValidExpiresAt(input.expiresAt);
    const existing = await getPollById(db, id);
    if (!existing) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    let updated: Awaited<ReturnType<typeof updatePoll>>;
    try {
      updated = await updatePoll(db, id, { ...input, expiresAt });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "polls.duplicateSlug");
      }
      throw err;
    }
    if (!updated) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    const embedScope = existing.slug === updated.slug ? `embed:poll:${updated.slug}` : "embed:poll";
    setCacheScope(c, `${POLLS_CACHE_SCOPE}|${embedScope}`);
    return c.json({ item: updated });
  });

  app.post("/:id/close", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensurePollsTables(db);
    const id = parsePollId(c.req.param("id"));
    const updated = await setPollStatus(db, id, "closed");
    if (!updated) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    setCacheScope(c, `${POLLS_CACHE_SCOPE}|embed:poll:${updated.slug}`);
    return c.json({ item: updated });
  });

  app.post("/:id/reopen", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensurePollsTables(db);
    const id = parsePollId(c.req.param("id"));
    const updated = await setPollStatus(db, id, "active");
    if (!updated) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    setCacheScope(c, `${POLLS_CACHE_SCOPE}|embed:poll:${updated.slug}`);
    return c.json({ item: updated });
  });

  app.delete("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensurePollsTables(db);
    const id = parsePollId(c.req.param("id"));
    const deletedSlug = await deletePoll(db, id);
    if (!deletedSlug) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    setCacheScope(c, `${POLLS_CACHE_SCOPE}|embed:poll:${deletedSlug}`);
    return c.json({ ok: true });
  });

  return app;
}
