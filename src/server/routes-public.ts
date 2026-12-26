import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import { AppError, localizedErrorPayload, validateJson } from "@openrin/server/errors";
import { rateLimit } from "@openrin/server/rate-limit";
import { registerPollsServerErrors } from "../i18n/errors.ts";
import { computePollVoterHash, extractClientIp } from "../lib/hash.ts";
import {
  MAX_PUBLIC_PAGE_SIZE,
  MAX_RESULT_BATCH_IDS,
  PUBLIC_PAGE_SIZE,
  type VotePollInput,
  VotePollSchema,
} from "../lib/types.ts";
import {
  isMissingPollsSchemaError,
  withPollsReadFallback,
  withPollsSchema,
} from "../migrations.ts";
import {
  castPollVote,
  getPollById,
  getPollResultsByIds,
  getVotedOptionIds,
  listPolls,
} from "./repository.ts";

const D1_READONLY_OR_QUOTA_RE =
  /\bD1_ERROR\b.*(?:daily row|exceeded|quota|limit|read-?only|storage|free tier)|daily row (?:write|read) limit|attempt to write a readonly database|SQLITE_READONLY|database is read-only/i;

export function isD1ReadOnlyOrQuotaError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current !== undefined && current !== null; depth += 1) {
    const msg = current instanceof Error ? current.message : String(current);
    if (D1_READONLY_OR_QUOTA_RE.test(msg)) return true;
    if (!(current instanceof Error)) break;
    current = current.cause;
  }
  return false;
}

function parsePollId(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError("BAD_REQUEST", 400, "polls.invalidId");
  }
  return num;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : fallback;
}

function parseIdsParam(raw: string | undefined): number[] {
  if (!raw) return [];
  const out = new Set<number>();
  for (const part of raw.split(",")) {
    const num = Number(part.trim());
    if (Number.isInteger(num) && num > 0) {
      out.add(num);
      if (out.size >= MAX_RESULT_BATCH_IDS) break;
    }
  }
  return [...out];
}

const AUTH_SIGNING_SECRET_KEY = "auth.signing_secret";

async function resolveVoterHashSalt(
  db: RinD1Database,
  env: { JWT_SECRET?: string; SITE_ORIGIN?: string } | undefined,
): Promise<string | undefined> {
  const envSecret = env?.JWT_SECRET?.trim();
  if (envSecret) return envSecret;
  try {
    const row = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = ? LIMIT 1")
      .bind(AUTH_SIGNING_SECRET_KEY)
      .first<{ value_json?: string }>();
    if (row?.value_json) {
      const parsed = JSON.parse(row.value_json) as unknown;
      if (typeof parsed === "string" && parsed.trim()) {
        return parsed.trim();
      }
      if (parsed && typeof parsed === "object") {
        const secret = (parsed as { secret?: unknown }).secret;
        if (typeof secret === "string" && secret.trim()) return secret.trim();
      }
    }
  } catch (err) {
    if (!(err instanceof SyntaxError) && !isMissingPollsSchemaError(err)) {
      throw err;
    }
  }
  const siteOrigin = env?.SITE_ORIGIN?.trim();
  return siteOrigin || undefined;
}

export function createPollsPublicRoutes(getDb: () => RinD1Database) {
  registerPollsServerErrors();
  const app = new Router<ServerEnv>();

  app.get("/", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const page = parsePositiveInt(c.req.query("page"), 1);
    const requestedSize = parsePositiveInt(c.req.query("pageSize"), PUBLIC_PAGE_SIZE);
    const pageSize = Math.min(MAX_PUBLIC_PAGE_SIZE, requestedSize);
    const entrySlug = c.req.query("entrySlug")?.trim() || null;

    const result = await withPollsReadFallback(
      () =>
        listPolls(db, {
          page,
          pageSize,
          publicOnly: true,
          entrySlug,
        }),
      { items: [], total: 0, page: 1, pageSize },
    );
    c.header("Cache-Control", "public, max-age=30, s-maxage=60");
    return c.json(result);
  });

  app.get("/results", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const ids = parseIdsParam(c.req.query("ids"));
    c.header("Cache-Control", "no-store");
    if (ids.length === 0) {
      return c.json({ items: [] });
    }
    const ip = extractClientIp(c.req.raw.headers);
    const ua = c.req.header("user-agent") ?? "";
    const salt = await resolveVoterHashSalt(db, c.env);
    const voterMap = new Map<number, string>();
    await Promise.all(
      ids.map(async (id) => {
        voterMap.set(id, await computePollVoterHash(ip, ua, id, salt));
      }),
    );
    const items = await withPollsReadFallback(() => getPollResultsByIds(db, ids, voterMap), []);
    return c.json({ items });
  });

  app.get("/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parsePollId(c.req.param("id"));
    const poll = await withPollsReadFallback(() => getPollById(db, id), null);
    if (!poll || poll.status === "draft") {
      throw new AppError("NOT_FOUND", 404, "polls.notFound");
    }
    const ip = extractClientIp(c.req.raw.headers);
    const ua = c.req.header("user-agent") ?? "";
    const salt = await resolveVoterHashSalt(db, c.env);
    const voterHash = await computePollVoterHash(ip, ua, id, salt);
    const votedMap = await withPollsReadFallback(
      () => getVotedOptionIds(db, [id], voterHash),
      new Map<number, number[]>(),
    );
    c.header("Cache-Control", "no-store");
    return c.json({
      item: poll,
      votedOptionIds: votedMap.get(id) ?? [],
    });
  });

  app.post(
    "/:id/vote",
    rateLimit({ scope: "polls:vote", limit: 30, windowSec: 60 }),
    validateJson(VotePollSchema, "polls.invalidPayload"),
    async (c) => {
      skipD1Bookmark(c);
      c.header("Cache-Control", "no-store");

      const db = c.get("rawDb") ?? getDb();
      const id = parsePollId(c.req.param("id"));
      const input = c.req.valid<VotePollInput>("json");
      const ip = extractClientIp(c.req.raw.headers);
      const ua = c.req.header("user-agent") ?? "";
      const salt = await resolveVoterHashSalt(db, c.env);
      const voterHash = await computePollVoterHash(ip, ua, id, salt);

      let outcome: Awaited<ReturnType<typeof castPollVote>>;
      try {
        outcome = await withPollsSchema(db, () => castPollVote(db, id, input.optionIds, voterHash));
      } catch (err) {
        if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) throw err;
        console.warn("[polls] D1 write unavailable; unable to record vote:", err);
        c.header("X-Rin-Degraded", "d1-write-quota");
        return c.json(
          {
            ...(await localizedErrorPayload(c, "INTERNAL_ERROR", "polls.writeUnavailable")),
            degraded: true,
          },
          503,
        );
      }

      if (!outcome.ok) {
        switch (outcome.reason) {
          case "not_found":
            throw new AppError("NOT_FOUND", 404, "polls.notFound");
          case "draft":
            throw new AppError("FORBIDDEN", 403, "polls.draft");
          case "closed":
            throw new AppError("CONFLICT", 409, "polls.closed");
          case "expired":
            throw new AppError("CONFLICT", 409, "polls.expired");
          case "single_choice_only":
            throw new AppError("BAD_REQUEST", 400, "polls.singleChoiceOnly");
          case "invalid_option":
            throw new AppError("BAD_REQUEST", 400, "polls.invalidOption");
          case "already_voted":
            throw new AppError("CONFLICT", 409, "polls.alreadyVoted");
        }
      }

      return c.json({ result: outcome.result });
    },
  );

  return app;
}
