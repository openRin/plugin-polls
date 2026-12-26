import type { RinD1Database } from "@openrin/contracts";
import { Router, type RouterContext } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import { AppError, localizedErrorPayload, validateJson } from "@openrin/server/errors";
import { registerPollsServerErrors } from "../i18n/errors.ts";
import {
  ADMIN_PAGE_SIZE,
  type CreatePollInput,
  CreatePollSchema,
  normalizeExpiresAt,
  type PollStatus,
  type PollsSettings,
  PollsSettingsSchema,
  type UpdatePollInput,
  UpdatePollSchema,
} from "../lib/types.ts";
import { ensurePollsTables, withPollsReadFallback, withPollsSchema } from "../migrations.ts";
import {
  createPoll,
  deletePoll,
  getPollById,
  listPolls,
  setPollStatus,
  updatePoll,
} from "./repository.ts";
import { isD1ReadOnlyOrQuotaError } from "./routes-public.ts";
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

async function degradeD1WriteResponse(
  c: RouterContext<ServerEnv>,
  action: string,
  err: unknown,
): Promise<Response> {
  console.warn(`[polls] D1 write unavailable during ${action}:`, err);
  skipD1Bookmark(c);
  c.header("X-Rin-Degraded", "d1-write-quota");
  c.header("Cache-Control", "no-store");
  return c.json(
    {
      ...(await localizedErrorPayload(c, "INTERNAL_ERROR", "polls.writeUnavailable")),
      degraded: true,
    },
    503,
  );
}

export function createPollsAdminRoutes(getDb: () => RinD1Database) {
  registerPollsServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const rawPage = Number(c.req.query("page") ?? "1") || 1;
    const rawPageSize =
      Number(c.req.query("pageSize") ?? String(ADMIN_PAGE_SIZE)) || ADMIN_PAGE_SIZE;
    const pageSize = Math.max(1, Math.min(50, Math.floor(rawPageSize)));
    const status = parseStatusFilter(c.req.query("status"));
    const query = c.req.query("q") ?? "";
    const result = await withPollsReadFallback(
      () => listPolls(db, { page: rawPage, pageSize, status, query }),
      { items: [], total: 0, page: 1, pageSize },
    );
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
    try {
      const settings = await writePollsSettings(db, input);
      return c.json({ settings });
    } catch (err) {
      if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) throw err;
      return degradeD1WriteResponse(c, "settings update", err);
    }
  });

  app.get("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parsePollId(c.req.param("id"));
    const item = await withPollsReadFallback(() => getPollById(db, id), null);
    if (!item) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    return c.json({ item });
  });

  app.post("/", validateJson(CreatePollSchema, "polls.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const input = c.req.valid<CreatePollInput>("json");
    const expiresAt = assertValidExpiresAt(input.expiresAt);
    let created: Awaited<ReturnType<typeof createPoll>>;
    try {
      await ensurePollsTables(db);
      created = await createPoll(db, { ...input, expiresAt });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "polls.duplicateSlug");
      }
      if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) throw err;
      return degradeD1WriteResponse(c, "create poll", err);
    }
    return c.json({ item: created }, 201);
  });

  app.put("/:id", validateJson(UpdatePollSchema, "polls.invalidPayload"), async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parsePollId(c.req.param("id"));
    const input = c.req.valid<UpdatePollInput>("json");
    const expiresAt = assertValidExpiresAt(input.expiresAt);
    let updated: Awaited<ReturnType<typeof updatePoll>>;
    try {
      const existing = await withPollsSchema(db, () => getPollById(db, id));
      if (!existing) throw new AppError("NOT_FOUND", 404, "polls.notFound");
      updated = await updatePoll(db, id, { ...input, expiresAt });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError("CONFLICT", 409, "polls.duplicateSlug");
      }
      if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) throw err;
      return degradeD1WriteResponse(c, "update poll", err);
    }
    if (!updated) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    return c.json({ item: updated });
  });

  app.post("/:id/close", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parsePollId(c.req.param("id"));
    let updated: Awaited<ReturnType<typeof setPollStatus>>;
    try {
      updated = await withPollsSchema(db, () => setPollStatus(db, id, "closed"));
    } catch (err) {
      if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) throw err;
      return degradeD1WriteResponse(c, "close poll", err);
    }
    if (!updated) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    return c.json({ item: updated });
  });

  app.post("/:id/reopen", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parsePollId(c.req.param("id"));
    let updated: Awaited<ReturnType<typeof setPollStatus>>;
    try {
      updated = await withPollsSchema(db, () => setPollStatus(db, id, "active"));
    } catch (err) {
      if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) throw err;
      return degradeD1WriteResponse(c, "reopen poll", err);
    }
    if (!updated) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    return c.json({ item: updated });
  });

  app.delete("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parsePollId(c.req.param("id"));
    let deletedSlug: Awaited<ReturnType<typeof deletePoll>>;
    try {
      deletedSlug = await withPollsSchema(db, () => deletePoll(db, id));
    } catch (err) {
      if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) throw err;
      return degradeD1WriteResponse(c, "delete poll", err);
    }
    if (!deletedSlug) throw new AppError("NOT_FOUND", 404, "polls.notFound");
    return c.json({ ok: true });
  });

  return app;
}
