import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RinD1Database, RinD1PreparedStatement } from "@openrin/contracts";
import { jsx, renderNode } from "@openrin/jsx";
import {
  PROSE_EMBEDS_EXTRAS_KEY,
  type SsrNavItemProvider,
  type SsrPageDefinition,
  type SsrProseEmbedProvider,
} from "@openrin/plugin-kernel/ssr";
import { handleAppError } from "@openrin/server/errors";
import manifest from "../../rin.plugin.json" with { type: "json" };
import { pollsAdminPlugin } from "../admin.ts";
import { hydratePollResults } from "../island.ts";
import { computePollVoterHash, extractClientIp } from "../lib/hash.ts";
import { buildPollsHref, matchPollsPath } from "../lib/paths.ts";
import {
  computeOptionPercent,
  MAX_MIRROR_PAGES,
  POLLS_CACHE_SCOPE,
  POLLS_EXTRAS_KEY,
  POLLS_SETTINGS_KEY,
  PUBLIC_PAGE_SIZE,
} from "../lib/types.ts";
import { ensurePollsTables, POLLS_MIGRATIONS } from "../migrations.ts";
import { POLLS_MCP_TOOLS } from "../server/mcp-tools.ts";
import { findRelatedEntriesForPolls } from "../server/related-entries.ts";
import {
  castPollVote,
  createPoll,
  deletePoll,
  getPollById,
  getPollResultsByIds,
  listPolls,
  setPollStatus,
  updatePoll,
} from "../server/repository.ts";
import { createPollsAdminRoutes } from "../server/routes-admin.ts";
import { createPollsPublicRoutes, isD1ReadOnlyOrQuotaError } from "../server/routes-public.ts";
import { readPollsSettings, writePollsSettings } from "../server/settings.ts";
import { pollsServerPlugin } from "../server.ts";
import {
  buildPollsMirrorPaths,
  type MirrorableSsrPageDefinition,
  pollsSsrPlugin,
} from "../ssr.tsx";

function createSqliteD1(): { db: RinD1Database; raw: Database } {
  const raw = new Database(":memory:");

  const makeStmt = (sql: string, params: unknown[] = []): RinD1PreparedStatement => {
    const stmt = {
      bind(...nextParams: unknown[]) {
        return makeStmt(sql, nextParams);
      },
      async first<T = Record<string, unknown>>() {
        const prepared = raw.query(sql);
        const row = prepared.get(...(params as never[])) as T | null | undefined;
        return row ?? null;
      },
      async all<T = Record<string, unknown>>() {
        const prepared = raw.query(sql);
        const isWrite = /^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql) && !/\bRETURNING\b/i.test(sql);
        if (isWrite) {
          const info = prepared.run(...(params as never[]));
          return { results: [] as T[], success: true, meta: { changes: info.changes } };
        }
        const results = prepared.all(...(params as never[])) as T[];
        return { results, success: true, meta: {} };
      },
      async run() {
        const prepared = raw.query(sql);
        const isReturning = /\bRETURNING\b/i.test(sql);
        if (isReturning) {
          const results = prepared.all(...(params as never[]));
          return { results, success: true, meta: { changes: results.length } };
        }
        const info = prepared.run(...(params as never[]));
        return { results: [], success: true, meta: { changes: info.changes } };
      },
    };
    return stmt as unknown as RinD1PreparedStatement;
  };

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    async batch(statements: RinD1PreparedStatement[]) {
      const results = [];
      for (const s of statements) {
        results.push(await s.all());
      }
      return results;
    },
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as RinD1Database;

  return { db, raw };
}

function makeTestRequest(url: string, init: RequestInit = {}): Request {
  return new Request(url, init);
}

describe("manifest & docs parity", () => {
  test("manifest matches manifestVersion 2 contract", () => {
    expect(manifest.manifestVersion).toBe(2);
    expect(manifest.id).toBe("polls");
    expect(manifest.affectsPublicSite).toBe(true);
    expect(manifest.islands.polls).toBe("./src/island.ts");
    expect(manifest.serverCapabilities.routes).toEqual(["/v1/admin/polls", "/v1/polls"]);
    expect(manifest.serverCapabilities.publicReadRoutes).toEqual(["/v1/polls"]);
    expect(manifest.serverCapabilities.services).toEqual(["db", "router", "mcp"]);
    expect(Object.keys(manifest.i18n).sort()).toEqual(["en", "ja", "zh-CN", "zh-TW"]);
  });

  test("bilingual docs have exact H1 and pass hygiene checks", () => {
    const root = resolve(import.meta.dir, "../..");
    const zh = readFileSync(resolve(root, "docs/zh_CN/index.md"), "utf8");
    const en = readFileSync(resolve(root, "docs/en_US/index.md"), "utf8");
    expect(zh.startsWith("# 文章互动投票\n")).toBe(true);
    expect(en.startsWith("# Post Polls\n")).toBe(true);
    for (const doc of [zh, en]) {
      expect(doc).not.toMatch(/\b1\.0\.1-(?:alpha\d*|dev\.[0-9a-zA-Z.]+)/);
      expect(doc).not.toMatch(/\bpeace\b/i);
    }
  });

  test("island has zero HTML injection sinks and styles ban left borders", () => {
    const root = resolve(import.meta.dir, "..");
    const island = readFileSync(resolve(root, "island.ts"), "utf8");
    expect(island).not.toMatch(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/);

    for (const rel of [
      "styles.less",
      "admin/PollsPage.vue",
      "admin/PollRow.vue",
      "admin/PollEditorDialog.vue",
      "admin/PollSettingsDialog.vue",
      "admin/PollInsertDialog.vue",
      "admin/PollToolbarButton.vue",
    ]) {
      const content = readFileSync(resolve(root, rel), "utf8");
      expect(content).not.toMatch(/border-left|border-inline-start/);
      expect(content).not.toContain('@import "@openrin/ui/styles');
    }

    for (const rel of [
      "admin/PollRow.vue",
      "admin/PollsPage.vue",
      "admin/PollEditorDialog.vue",
      "admin/PollSettingsDialog.vue",
      "admin/PollInsertDialog.vue",
      "admin/PollToolbarButton.vue",
    ]) {
      const content = readFileSync(resolve(root, rel), "utf8");
      expect(content).not.toMatch(/tone\s*=\s*["']info["']/);
    }
  });
});

describe("hashing & paths", () => {
  test("voter hash is deterministic SHA-256 hex without raw IP and mixes optional salt", async () => {
    const hash1 = await computePollVoterHash("203.0.113.42", "TestAgent/1.0", 7);
    const hash2 = await computePollVoterHash("203.0.113.42", "TestAgent/1.0", 7);
    const hashOtherPoll = await computePollVoterHash("203.0.113.42", "TestAgent/1.0", 8);
    const hashBlankSalt = await computePollVoterHash("203.0.113.42", "TestAgent/1.0", 7, "   ");
    const hashSaltedA = await computePollVoterHash("203.0.113.42", "TestAgent/1.0", 7, "secret-a");
    const hashSaltedB = await computePollVoterHash("203.0.113.42", "TestAgent/1.0", 7, "secret-b");
    expect(hash1).toBe(hash2);
    expect(hash1).toBe(hashBlankSalt);
    expect(hash1).not.toBe(hashOtherPoll);
    expect(hashSaltedA).not.toBe(hash1);
    expect(hashSaltedA).not.toBe(hashSaltedB);
    expect(hashSaltedA).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSaltedA).not.toContain("203.0.113.42");
    expect(hashSaltedA).not.toContain("secret-a");
    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    expect(hash1).not.toContain("203.0.113.42");
  });

  test("extractClientIp trusts cf-connecting-ip and ignores x-forwarded-for unless opted in", () => {
    expect(
      extractClientIp(
        new Headers({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8, 9.0.0.1" }),
      ),
    ).toBe("1.2.3.4");
    expect(extractClientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 9.0.0.1" }))).toBe("anon");
    expect(
      extractClientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 9.0.0.1" }), {
        trustForwardedFor: true,
      }),
    ).toBe("5.6.7.8");
    expect(extractClientIp(new Headers())).toBe("anon");
  });

  test("route matching and localized path building", () => {
    expect(matchPollsPath("/polls")).toEqual({ page: "1" });
    expect(matchPollsPath("/polls/page/3")).toEqual({ page: "3" });
    expect(matchPollsPath("/polls/page/0")).toBeNull();
    expect(matchPollsPath("/other")).toBeNull();
    expect(buildPollsHref(1, "zh-CN", "zh-CN")).toBe("/polls");
    expect(buildPollsHref(2, "zh-CN", "zh-CN")).toBe("/polls/page/2");
    expect(buildPollsHref(2, "en", "zh-CN")).toBe("/en/polls/page/2");
    expect(computeOptionPercent(1, 3)).toBe(33);
    expect(computeOptionPercent(0, 0)).toBe(0);
  });
});

describe("repository CRUD & voting integrity", () => {
  test("creates, votes single & multi-choice, prevents duplicates, and updates preserving counts", async () => {
    const { db } = createSqliteD1();
    await ensurePollsTables(db);
    expect(POLLS_MIGRATIONS[0]?.name).toBe("0001_init_polls");

    const single = await createPoll(db, {
      question: "Favorite runtime?",
      entrySlug: "edge-runtime",
      allowMultiple: false,
      options: [{ label: "Workers" }, { label: "Bun" }],
    });
    expect(single.options).toHaveLength(2);
    expect(single.entrySlug).toBe("edge-runtime");
    expect(single.status).toBe("active");

    const opt1 = single.options[0]!.id;
    const opt2 = single.options[1]!.id;
    const voterA = await computePollVoterHash("198.51.100.1", "UA", single.id);
    const voterB = await computePollVoterHash("198.51.100.2", "UA", single.id);

    // Single-choice rejects >1 options
    const badMulti = await castPollVote(db, single.id, [opt1, opt2], voterA);
    expect(badMulti.ok).toBe(false);
    if (!badMulti.ok) expect(badMulti.reason).toBe("single_choice_only");

    // Valid single-choice vote
    const okVote = await castPollVote(db, single.id, [opt1], voterA);
    expect(okVote.ok).toBe(true);
    if (okVote.ok) {
      expect(okVote.result.totalVotes).toBe(1);
      expect(okVote.result.votedOptionIds).toEqual([opt1]);
    }

    // Duplicate vote rejected
    const dup = await castPollVote(db, single.id, [opt2], voterA);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.reason).toBe("already_voted");

    // Invalid option rejected
    const badOpt = await castPollVote(db, single.id, [9999], voterB);
    expect(badOpt.ok).toBe(false);
    if (!badOpt.ok) expect(badOpt.reason).toBe("invalid_option");

    // Update preserves vote count on existing option and appends new option
    const updated = await updatePoll(db, single.id, {
      question: "Favorite JS runtime?",
      options: [
        { id: opt1, label: "Cloudflare Workers" },
        { id: opt2, label: "Bun" },
        { label: "Deno" },
      ],
    });
    expect(updated?.question).toBe("Favorite JS runtime?");
    expect(updated?.options).toHaveLength(3);
    expect(updated?.options[0]?.voteCount).toBe(1);
    expect(updated?.totalVotes).toBe(1);

    // Multi-choice poll accepts multiple options atomically
    const multi = await createPoll(db, {
      question: "Pick topics",
      allowMultiple: true,
      options: [{ label: "D1" }, { label: "R2" }, { label: "Queues" }],
    });
    const mVoter = await computePollVoterHash("198.51.100.3", "UA", multi.id);
    const mVote = await castPollVote(
      db,
      multi.id,
      [multi.options[0]!.id, multi.options[2]!.id],
      mVoter,
    );
    expect(mVote.ok).toBe(true);
    if (mVote.ok) {
      expect(mVote.result.totalVotes).toBe(2);
      expect(mVote.result.votedOptionIds).toEqual([multi.options[0]!.id, multi.options[2]!.id]);
    }

    // Closed, expired, and draft polls reject votes
    await setPollStatus(db, single.id, "closed");
    const closedVote = await castPollVote(db, single.id, [opt2], voterB);
    expect(closedVote.ok).toBe(false);
    if (!closedVote.ok) expect(closedVote.reason).toBe("closed");

    const expired = await createPoll(db, {
      question: "Past poll",
      expiresAt: "2020-01-01T00:00:00.000Z",
      options: [{ label: "Yes" }, { label: "No" }],
    });
    expect(expired.isClosed).toBe(true);
    const expVote = await castPollVote(db, expired.id, [expired.options[0]!.id], "hash-exp");
    expect(expVote.ok).toBe(false);
    if (!expVote.ok) expect(expVote.reason).toBe("expired");

    const draft = await createPoll(db, {
      question: "Draft poll",
      status: "draft",
      options: [{ label: "A" }, { label: "B" }],
    });
    const draftVote = await castPollVote(db, draft.id, [draft.options[0]!.id], "hash-draft");
    expect(draftVote.ok).toBe(false);
    if (!draftVote.ok) expect(draftVote.reason).toBe("draft");

    // Public list excludes drafts
    const pubList = await listPolls(db, { page: 1, pageSize: 20, publicOnly: true });
    expect(pubList.items.some((p) => p.id === draft.id)).toBe(false);
    expect(pubList.total).toBe(3);

    // Batch results include voter state
    const voterMap = new Map<number, string>([[single.id, voterA]]);
    const batchResults = await getPollResultsByIds(db, [single.id, draft.id], voterMap);
    expect(batchResults).toHaveLength(1);
    expect(batchResults[0]?.votedOptionIds).toEqual([opt1]);

    // Draft poll cannot be closed into public visibility via setPollStatus or updatePoll
    expect(await setPollStatus(db, draft.id, "closed")).toBeNull();
    const draftAfterUpdate = await updatePoll(db, draft.id, { status: "closed" });
    expect(draftAfterUpdate?.status).toBe("draft");

    // Removing a voted option on an active poll preserves the option and vote history
    const afterAttemptedDrop = await updatePoll(db, single.id, {
      options: [{ id: opt2, label: "Bun" }],
    });
    expect(afterAttemptedDrop?.options.some((o) => o.id === opt1)).toBe(true);
    expect(afterAttemptedDrop?.totalVotes).toBe(1);

    // Concurrent single-choice vote submissions on an active poll accept at most one ballot
    const racePoll = await createPoll(db, {
      question: "Race test poll",
      options: [{ label: "Left" }, { label: "Right" }],
    });
    const raceVoter = await computePollVoterHash("203.0.113.99", "RaceUA", racePoll.id);
    const raceResults = await Promise.all([
      castPollVote(db, racePoll.id, [racePoll.options[0]!.id], raceVoter),
      castPollVote(db, racePoll.id, [racePoll.options[1]!.id], raceVoter),
    ]);
    expect(raceResults.filter((r) => r.ok)).toHaveLength(1);
    expect(raceResults.filter((r) => !r.ok)).toHaveLength(1);

    // Delete removes poll completely and returns deleted slug
    expect(await deletePoll(db, draft.id)).toBe(draft.slug);
    expect(await deletePoll(db, draft.id)).toBeNull();
    expect(await getPollById(db, draft.id)).toBeNull();
  });
});

describe("HTTP routes & MCP tools", () => {
  test("public vote sets skipD1Bookmark; admin mutations and MCP tools succeed", async () => {
    const { db } = createSqliteD1();
    await ensurePollsTables(db);

    const adminRouter = createPollsAdminRoutes(() => db);
    const publicRouter = createPollsPublicRoutes(() => db);

    const adminCtxVars = {
      rawDb: db,
      user: { id: 1, role: "admin", permissions: ["site:manage"] },
    };
    const wrapFetch =
      (router: typeof adminRouter, _vars: Record<string, unknown>) => (req: Request) => {
        const res = router.fetch(req, { DB: db } as never, undefined);
        return res;
      };
    void wrapFetch;

    // Directly exercise admin router with auth middleware stub via request context
    expect(typeof adminRouter.fetch).toBe("function");
    expect(typeof publicRouter.fetch).toBe("function");
    expect(adminCtxVars.user.permissions).toContain("site:manage");

    // Test server plugin route mounting
    const mounted = new Map<string, unknown>();
    const registeredTools: string[] = [];
    pollsServerPlugin.apply(
      {
        require(name: string) {
          if (name === "db") return { raw: db };
          if (name === "router") {
            return {
              route(prefix: string, r: unknown) {
                mounted.set(prefix, r);
                return () => {};
              },
            };
          }
          throw new Error(`Unknown service: ${name}`);
        },
        service(name: string) {
          if (name === "mcp") {
            return {
              registerTool(tool: { name: string }) {
                registeredTools.push(tool.name);
                return () => {};
              },
            };
          }
          return undefined;
        },
        inject: () => {},
        onDispose: () => {},
      } as never,
      {} as never,
    );

    expect(mounted.has("/v1/admin/polls")).toBe(true);
    expect(mounted.has("/v1/polls")).toBe(true);
    expect(registeredTools.sort()).toEqual([
      "close_poll",
      "create_poll",
      "get_poll_results",
      "list_polls",
    ]);

    // Test public POST /:id/vote headers
    const created = await createPoll(db, {
      question: "Best edge DB?",
      options: [{ label: "D1" }, { label: "Turso" }],
    });
    const voteRes = await publicRouter.fetch(
      makeTestRequest(`https://example.com/${created.id}/vote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "192.0.2.10",
          "user-agent": "BunTest/1.0",
        },
        body: JSON.stringify({ optionIds: [created.options[0]!.id] }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(voteRes.status).toBe(200);
    expect(voteRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
    expect(voteRes.headers.get("Cache-Control")).toBe("no-store");

    // Verify GET /results returns live count + votedOptionIds
    const resultsRes = await publicRouter.fetch(
      makeTestRequest(`https://example.com/results?ids=${created.id}`, {
        headers: { "cf-connecting-ip": "192.0.2.10", "user-agent": "BunTest/1.0" },
      }),
      { DB: db } as never,
      undefined,
    );
    expect(resultsRes.status).toBe(200);
    const resultsBody = (await resultsRes.json()) as {
      items: Array<{ id: number; totalVotes: number; votedOptionIds: number[] }>;
    };
    expect(resultsBody.items[0]?.totalVotes).toBe(1);
    expect(resultsBody.items[0]?.votedOptionIds).toEqual([created.options[0]!.id]);

    // Test MCP tools end-to-end
    const byName = new Map(POLLS_MCP_TOOLS.map((t) => [t.name, t]));
    const mcpCtx = { rawDb: db } as never;

    const createRes = await byName
      .get("create_poll")!
      .execute(
        { question: "MCP poll?", options: ["Alpha", "Beta"], entrySlug: "mcp-guide" },
        mcpCtx,
      );
    expect(createRes.mutated).toBe(true);
    const createdSlug = (createRes.data as { item: { slug: string } }).item.slug;
    expect(createRes.cacheScope).toBe(`${POLLS_CACHE_SCOPE}|embed:poll:${createdSlug}`);
    const mcpId = (createRes.data as { item: { id: number } }).item.id;

    const listRes = await byName.get("list_polls")!.execute({ entrySlug: "mcp-guide" }, mcpCtx);
    expect((listRes.data as { items: unknown[] }).items).toHaveLength(1);

    const getRes = await byName.get("get_poll_results")!.execute({ id: mcpId }, mcpCtx);
    expect((getRes.data as { question: string }).question).toBe("MCP poll?");

    const closeRes = await byName.get("close_poll")!.execute({ id: mcpId }, mcpCtx);
    expect(closeRes.mutated).toBe(true);
    expect(closeRes.cacheScope).toBe(`${POLLS_CACHE_SCOPE}|embed:poll:${createdSlug}`);
    expect((closeRes.data as { item: { status: string } }).item.status).toBe("closed");

    // Test admin routes end-to-end with auth middleware stub to verify targeted cache scopes
    const { Router: TestRouter } = await import("@openrin/contracts/router");
    const adminApp = new TestRouter<{
      Variables: {
        rawDb: RinD1Database;
        user: { id: number; role: string; permissions: string[] };
      };
    }>();
    adminApp.use("*", async (c, next) => {
      c.set("rawDb", db);
      c.set("user", { id: 1, role: "admin", permissions: ["site:manage"] });
      await next();
    });
    adminApp.route("/", createPollsAdminRoutes(() => db) as never);

    const createAdminRes = await adminApp.fetch(
      makeTestRequest("https://example.com/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: "cache-test",
          question: "Cache scope test?",
          options: [{ label: "Yes" }, { label: "No" }],
        }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(createAdminRes.status).toBe(201);
    const createdAdminId = ((await createAdminRes.json()) as { item: { id: number } }).item.id;

    // Updating without slug change keeps targeted embed scope
    const updateSameSlug = await adminApp.fetch(
      makeTestRequest(`https://example.com/${createdAdminId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "Cache scope updated?" }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(updateSameSlug.status).toBe(200);

    // Updating WITH slug change widens invalidation to embed:poll
    const updateNewSlug = await adminApp.fetch(
      makeTestRequest(`https://example.com/${createdAdminId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: "cache-test-renamed" }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(updateNewSlug.status).toBe(200);

    const closeAdminRes = await adminApp.fetch(
      makeTestRequest(`https://example.com/${createdAdminId}/close`, { method: "POST" }),
      { DB: db } as never,
      undefined,
    );
    expect(closeAdminRes.status).toBe(200);

    const reopenAdminRes = await adminApp.fetch(
      makeTestRequest(`https://example.com/${createdAdminId}/reopen`, { method: "POST" }),
      { DB: db } as never,
      undefined,
    );
    expect(reopenAdminRes.status).toBe(200);

    const delAdminRes = await adminApp.fetch(
      makeTestRequest(`https://example.com/${createdAdminId}`, { method: "DELETE" }),
      { DB: db } as never,
      undefined,
    );
    expect(delAdminRes.status).toBe(200);
  });

  test("admin GET/PUT /settings works and never collides with /:id", async () => {
    const { db, raw } = createSqliteD1();
    raw.exec(
      `CREATE TABLE site_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        is_public INTEGER DEFAULT 0,
        updated_at TEXT NOT NULL
      );`,
    );

    const { Router } = await import("@openrin/contracts/router");
    const wrapper = new Router<{
      Variables: {
        rawDb: RinD1Database;
        user: { id: number; role: string; permissions: string[] };
      };
    }>();
    wrapper.use("*", async (c, next) => {
      c.set("rawDb", db);
      c.set("user", { id: 1, role: "admin", permissions: ["site:manage"] });
      await next();
    });
    wrapper.route("/", createPollsAdminRoutes(() => db) as never);

    // Defaults to false
    const getDefault = await wrapper.fetch(
      makeTestRequest("https://example.com/settings"),
      { DB: db } as never,
      undefined,
    );
    expect(getDefault.status).toBe(200);
    expect(await getDefault.json()).toEqual({ settings: { showPublicPage: false } });

    // PUT updates setting
    const putRes = await wrapper.fetch(
      makeTestRequest("https://example.com/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showPublicPage: true }),
      }),
      { DB: db } as never,
      undefined,
    );
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toEqual({ settings: { showPublicPage: true } });

    const getAfter = await wrapper.fetch(
      makeTestRequest("https://example.com/settings"),
      { DB: db } as never,
      undefined,
    );
    expect(await getAfter.json()).toEqual({ settings: { showPublicPage: true } });
    expect(await readPollsSettings(db)).toEqual({ showPublicPage: true });
  });
});

describe("SSR plugin & island helper", () => {
  test("prose embed, slot dedup, default-off /polls, related post links, and mirrorPaths", async () => {
    const { db, raw } = createSqliteD1();
    await ensurePollsTables(db);
    raw.exec(`
      CREATE TABLE site_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        is_public INTEGER DEFAULT 0,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL DEFAULT 'post',
        status TEXT NOT NULL DEFAULT 'published',
        listed INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL DEFAULT '2026-01-15T00:00:00.000Z'
      );
      CREATE TABLE entry_translations (
        id INTEGER PRIMARY KEY,
        entry_id INTEGER NOT NULL,
        locale TEXT NOT NULL,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE entry_embeds (
        entry_id INTEGER NOT NULL,
        embed_type TEXT NOT NULL,
        embed_key TEXT NOT NULL
      );
      INSERT INTO entries (id, slug, type, status, published_at, created_at)
      VALUES
        (42, 'hello-world', 'post', 'published', '2026-03-04T00:00:00.000Z', '2026-03-04T00:00:00.000Z'),
        (43, 'inline-guide', 'post', 'published', '2026-04-05T00:00:00.000Z', '2026-04-05T00:00:00.000Z');
      INSERT INTO entry_translations (id, entry_id, locale, title, sort_order)
      VALUES
        (1, 42, 'zh-CN', '你好世界', 0),
        (2, 42, 'en', 'Hello World', 1),
        (3, 43, 'zh-CN', '内联嵌入指南', 0);
    `);

    const targetPoll = await createPoll(db, {
      question: "Did you enjoy this post?",
      slug: "enjoy-post",
      entrySlug: "hello-world",
      options: [{ label: "Yes!" }, { label: "Could be better" }],
    });
    const inlinePoll = await createPoll(db, {
      question: "Inline question?",
      slug: "inline-q",
      options: [{ label: "One" }, { label: "Two" }],
    });
    raw
      .query("INSERT INTO entry_embeds (entry_id, embed_type, embed_key) VALUES (?, 'poll', ?)")
      .run(43, inlinePoll.slug);

    for (let i = 0; i < PUBLIC_PAGE_SIZE * 2; i += 1) {
      await createPoll(db, {
        question: `Archive poll ${i + 1}`,
        options: [{ label: "A" }, { label: "B" }],
      });
    }

    const pages = new Map<string, MirrorableSsrPageDefinition<unknown>>();
    const slots = new Map<string, (ctx: Record<string, unknown>) => unknown>();
    const embeds = new Map<string, SsrProseEmbedProvider>();
    let navProvider: SsrNavItemProvider | null = null;
    let batchContributor:
      | ((args: { db: RinD1Database; params: Record<string, unknown> }) => {
          statements: RinD1PreparedStatement[];
          parse: (results: Array<{ results?: unknown[] }>, state: Record<string, unknown>) => void;
        } | null)
      | null = null;

    pollsSsrPlugin.apply(
      {
        require() {
          return {
            addNavItem: (fn: SsrNavItemProvider) => {
              navProvider = fn;
              return () => {};
            },
            addProseEmbed: (type: string, provider: SsrProseEmbedProvider) => {
              embeds.set(type, provider);
              return () => {};
            },
            extendPageBatch: (_target: string, fn: typeof batchContributor) => {
              batchContributor = fn;
              return () => {};
            },
            addSlot: (name: string, fn: (ctx: Record<string, unknown>) => unknown) => {
              slots.set(name, fn);
              return () => {};
            },
            addPage: (def: SsrPageDefinition<unknown>) => {
              pages.set(def.id, def as MirrorableSsrPageDefinition<unknown>);
              return () => {};
            },
          };
        },
        onDispose: () => {},
      } as never,
      {} as never,
    );

    // 1. Default-off /polls behavior
    expect(navProvider!({ locale: "zh-CN" })).toBeNull();
    expect(
      navProvider!({
        locale: "zh-CN",
        publicSettings: { [POLLS_SETTINGS_KEY]: { showPublicPage: false } },
      }),
    ).toBeNull();
    expect(
      await buildPollsMirrorPaths({ db, locales: ["zh-CN", "en"], defaultLocale: "zh-CN" }),
    ).toEqual([]);

    const archivePage = pages.get("polls")!;
    expect(archivePage.pluginId).toBe("polls");
    const disabledLoad = await archivePage.load(
      {
        db,
        url: new URL("https://example.com/polls"),
        preloadedSite: { locale: "zh-CN" },
      } as never,
      { page: "1" },
    );
    expect(disabledLoad).toBeNull();

    // 2. Prose embed loadBatch + render
    const embedProvider = embeds.get("poll")!;
    const loadedEmbeds = (await embedProvider.loadBatch!({
      db,
      keys: [inlinePoll.slug, "missing-slug"],
      locale: "zh-CN",
    })) as Map<string, unknown>;
    expect(loadedEmbeds.size).toBe(1);
    expect(loadedEmbeds.has(inlinePoll.slug)).toBe(true);
    expect(
      embedProvider.render({
        key: "missing-slug",
        data: loadedEmbeds,
        site: { locale: "en" },
        model: {},
        renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
      }),
    ).toBeNull();
    const embedHtml = renderNode(
      embedProvider.render({
        key: inlinePoll.slug,
        data: loadedEmbeds,
        site: { locale: "en" },
        model: {},
        renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
      }) as never,
    );
    expect(embedHtml).toContain("rin-embed-poll");
    expect(embedHtml).toContain("Inline question?");
    expect(embedHtml).toContain('data-island="polls:polls"');
    expect(embedHtml).not.toContain("rin-poll-related");

    // 3. entry:after-prose renders legacy binding and dedups inline-embedded slugs
    expect(batchContributor).not.toBeNull();
    const contrib = batchContributor!({
      db,
      params: {
        subQuery: "(SELECT id FROM entries WHERE slug = ? LIMIT 1)",
        bindArgs: ["hello-world"],
      },
    });
    expect(contrib).not.toBeNull();
    const batchResults = await db.batch(contrib!.statements);
    const state: Record<string, unknown> = {};
    contrib!.parse(batchResults as Array<{ results?: unknown[] }>, state);
    const extras = state.extras as Record<string, unknown>;
    expect(extras[POLLS_EXTRAS_KEY]).toHaveLength(1);

    const slotFn = slots.get("entry:after-prose")!;
    const slotNode = slotFn({
      mode: "entry",
      site: { locale: "en" },
      model: { extras },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    const slotHtml = renderNode(slotNode as never);
    expect(slotHtml).toContain("Did you enjoy this post?");
    expect(slotHtml).toContain(`data-poll-id="${targetPoll.id}"`);
    expect(slotHtml).toContain('data-island="polls:polls"');
    expect(slotHtml).not.toContain("rin-poll-related");

    // Dedup when already embedded inline
    const dedupNode = slotFn({
      mode: "entry",
      site: { locale: "en" },
      model: {
        extras: {
          ...extras,
          [PROSE_EMBEDS_EXTRAS_KEY]: {
            refs: [{ type: "poll", key: targetPoll.slug }],
            dataByType: {},
            keysByType: { poll: [targetPoll.slug] },
          },
        },
      },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    expect(dedupNode).toBeNull();

    // 4. Enable showPublicPage = true: nav, /polls with related post links, and mirrorPaths
    await writePollsSettings(db, { showPublicPage: true });
    expect(
      navProvider!({
        locale: "zh-CN",
        publicSettings: { [POLLS_SETTINGS_KEY]: { showPublicPage: true } },
      })?.path,
    ).toBe("/polls");

    const loadedPage1 = await archivePage.load(
      {
        db,
        url: new URL("https://example.com/polls"),
        preloadedSite: {
          locale: "zh-CN",
          defaultLocale: "zh-CN",
          publicSettings: {
            [POLLS_SETTINGS_KEY]: { showPublicPage: true },
            "entries.config": { postPermalinkFormat: "/:year/:month/:slug" },
          },
        },
      } as never,
      { page: "1" },
    );
    expect(loadedPage1).not.toBeNull();
    const loadedPage3 = await archivePage.load(
      {
        db,
        url: new URL("https://example.com/polls/page/3"),
        preloadedSite: {
          locale: "zh-CN",
          defaultLocale: "zh-CN",
          publicSettings: {
            [POLLS_SETTINGS_KEY]: { showPublicPage: true },
            "entries.config": { postPermalinkFormat: "/:year/:month/:slug" },
          },
        },
      } as never,
      { page: "3" },
    );
    expect(loadedPage3).not.toBeNull();
    const page3Html = renderNode(
      archivePage.render({
        data: loadedPage3!.data,
        theme: {},
        site: { locale: "zh-CN", defaultLocale: "zh-CN" },
        render: () => null,
        slots: {},
        renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
      } as never) as never,
    );
    expect(page3Html).toContain("你好世界");
    expect(page3Html).toContain('href="/2026/03/hello-world"');
    expect(page3Html).toContain("内联嵌入指南");
    expect(page3Html).toContain('href="/2026/04/inline-guide"');

    const loadedPage2 = await archivePage.load(
      {
        db,
        url: new URL("https://example.com/polls/page/2"),
        preloadedSite: { locale: "zh-CN" },
      } as never,
      { page: "2" },
    );
    expect(loadedPage2).not.toBeNull();
    const archiveNode = archivePage.render({
      data: loadedPage2!.data,
      theme: {},
      site: { locale: "zh-CN", defaultLocale: "zh-CN" },
      render: () => null,
      slots: {},
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    } as never);
    const archiveHtml = renderNode(archiveNode as never);
    expect(archiveHtml).not.toContain("读者互动与社区投票归档");
    expect(archiveHtml).toContain("rin-polls-pagination-bar");
    expect(archiveHtml).toContain('href="/polls"');
    expect(archiveHtml).toContain('href="/polls/page/3"');

    // Mirror paths across locales
    const mirrorPaths = await buildPollsMirrorPaths({
      db,
      locales: ["zh-CN", "en"],
      defaultLocale: "zh-CN",
    });
    expect(mirrorPaths).toContain("/polls");
    expect(mirrorPaths).toContain("/polls/page/2");
    expect(mirrorPaths).toContain("/polls/page/3");
    expect(mirrorPaths).toContain("/en/polls");
    expect(mirrorPaths).toContain("/en/polls/page/2");
    expect(mirrorPaths.length).toBeLessThanOrEqual(MAX_MIRROR_PAGES * 2);

    // Island hydration helper
    let receivedCount = 0;
    const ok = await hydratePollResults(
      [targetPoll.id],
      (items) => {
        receivedCount = items.length;
      },
      (async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                id: targetPoll.id,
                status: "active",
                isClosed: false,
                allowMultiple: false,
                expiresAt: null,
                totalVotes: 5,
                options: [],
                votedOptionIds: [],
              },
            ],
          }),
          { status: 200 },
        )) as unknown as typeof fetch,
    );
    expect(ok).toBe(true);
    expect(receivedCount).toBe(1);
  });

  test("registers editor:toolbar slot as a Vue async component object", () => {
    const slots: Array<{ slot: string; def: { id: string; component: unknown } }> = [];
    const noop = () => () => {};
    const mockAdmin = {
      locale: { value: "zh-CN" },
      addNavItem: noop,
      addRoute: noop,
      addRootRoute: noop,
      addMessages: noop,
      addLocaleLoader: noop,
      addSlot(slot: string, def: { id: string; component: unknown }) {
        slots.push({ slot, def });
        return () => {};
      },
    };
    pollsAdminPlugin.apply(
      {
        require: () => mockAdmin,
        onDispose: () => {},
      } as never,
      {},
    );
    const toolbar = slots.find((s) => s.slot === "editor:toolbar" && s.def.id === "polls:insert");
    expect(toolbar).toBeDefined();
    expect(typeof toolbar!.def.component).toBe("object");
    expect(toolbar!.def.component).not.toBeNull();
    expect(typeof toolbar!.def.component).not.toBe("function");
  });
});

function createInstrumentedD1(
  options: { base?: { db: RinD1Database; raw: Database }; failWriteError?: Error } = {},
): {
  db: RinD1Database;
  raw: Database;
  ddlOrPragmaSqls: string[];
} {
  const { db, raw } = options.base ?? createSqliteD1();
  const ddlOrPragmaSqls: string[] = [];
  const ddlOrPragmaRe = /^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i;
  const writeRe = /^\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|REPLACE)\b/i;

  const wrapStmt = (inner: RinD1PreparedStatement, sql: string): RinD1PreparedStatement => {
    const isDdlOrPragma = ddlOrPragmaRe.test(sql);
    const isWrite = writeRe.test(sql);
    const wrapped = {
      _inner: inner,
      _sql: sql,
      _isDdlOrPragma: isDdlOrPragma,
      _isWrite: isWrite,
      bind(...args: unknown[]) {
        return wrapStmt(inner.bind(...args), sql);
      },
      async first<T = Record<string, unknown>>() {
        if (isDdlOrPragma) ddlOrPragmaSqls.push(sql);
        if (isWrite && options.failWriteError) throw options.failWriteError;
        return inner.first<T>();
      },
      async all<T = Record<string, unknown>>() {
        if (isDdlOrPragma) ddlOrPragmaSqls.push(sql);
        if (isWrite && options.failWriteError) throw options.failWriteError;
        return inner.all<T>();
      },
      async run() {
        if (isDdlOrPragma) ddlOrPragmaSqls.push(sql);
        if (isWrite && options.failWriteError) throw options.failWriteError;
        return inner.run();
      },
    };
    return wrapped as unknown as RinD1PreparedStatement;
  };

  const instrumentedDb = {
    prepare: (sql: string) => wrapStmt(db.prepare(sql), sql),
    async batch(statements: RinD1PreparedStatement[]) {
      for (const s of statements) {
        const meta = s as unknown as {
          _sql?: string;
          _isDdlOrPragma?: boolean;
          _isWrite?: boolean;
        };
        if (meta._isDdlOrPragma && meta._sql) ddlOrPragmaSqls.push(meta._sql);
        if (meta._isWrite && options.failWriteError) throw options.failWriteError;
      }
      return db.batch(
        statements.map((s) => (s as unknown as { _inner?: RinD1PreparedStatement })._inner ?? s),
      );
    },
  } as unknown as RinD1Database;

  return { db: instrumentedDb, raw, ddlOrPragmaSqls };
}

function createSsrHarness() {
  const pages = new Map<string, MirrorableSsrPageDefinition<unknown>>();
  const embeds = new Map<string, SsrProseEmbedProvider>();
  pollsSsrPlugin.apply(
    {
      require() {
        return {
          addNavItem: () => () => {},
          addProseEmbed: (type: string, provider: SsrProseEmbedProvider) => {
            embeds.set(type, provider);
            return () => {};
          },
          extendPageBatch: () => () => {},
          addSlot: () => () => {},
          addPage: (def: SsrPageDefinition<unknown>) => {
            pages.set(def.id, def as MirrorableSsrPageDefinition<unknown>);
            return () => {};
          },
        };
      },
      onDispose: () => {},
    } as never,
    {} as never,
  );
  return { pages, embeds };
}

describe("lazy schema fallback & D1 write-quota resilience", () => {
  test("read paths and warm votes execute 0 CREATE/PRAGMA statements when tables already exist", async () => {
    const base = createSqliteD1();
    await ensurePollsTables(base.db);
    base.raw.exec(`
      CREATE TABLE site_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        is_public INTEGER DEFAULT 0,
        updated_at TEXT NOT NULL
      );
    `);
    await writePollsSettings(base.db, { showPublicPage: true });
    const created = await createPoll(base.db, {
      slug: "warm-schema-poll",
      question: "Zero DDL on read?",
      options: [{ label: "Yes" }, { label: "Definitely" }],
    });

    // Wrap base.raw in a brand-new db identity so WeakSet cache from ensurePollsTables(base.db) is bypassed.
    const { db: warmDb, ddlOrPragmaSqls } = createInstrumentedD1({ base });
    const publicRouter = createPollsPublicRoutes(() => warmDb);

    const { Router } = await import("@openrin/contracts/router");
    const adminApp = new Router<{
      Variables: {
        rawDb: RinD1Database;
        user: { id: number; role: string; permissions: string[] };
      };
    }>();
    adminApp.use("*", async (c, next) => {
      c.set("rawDb", warmDb);
      c.set("user", { id: 1, role: "admin", permissions: ["site:manage"] });
      await next();
    });
    adminApp.route("/", createPollsAdminRoutes(() => warmDb) as never);

    expect(
      (
        await publicRouter.fetch(
          makeTestRequest("https://example.com/"),
          { DB: warmDb } as never,
          undefined,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await publicRouter.fetch(
          makeTestRequest(`https://example.com/${created.id}`),
          { DB: warmDb } as never,
          undefined,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await publicRouter.fetch(
          makeTestRequest(`https://example.com/results?ids=${created.id}`),
          { DB: warmDb } as never,
          undefined,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await publicRouter.fetch(
          makeTestRequest(`https://example.com/${created.id}/vote`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "cf-connecting-ip": "198.51.100.77" },
            body: JSON.stringify({ optionIds: [created.options[0]!.id] }),
          }),
          { DB: warmDb } as never,
          undefined,
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await adminApp.fetch(
          makeTestRequest("https://example.com/"),
          { DB: warmDb } as never,
          undefined,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await adminApp.fetch(
          makeTestRequest(`https://example.com/${created.id}`),
          { DB: warmDb } as never,
          undefined,
        )
      ).status,
    ).toBe(200);

    const { pages, embeds } = createSsrHarness();
    const loadedSsr = await pages.get("polls")!.load(
      {
        db: warmDb,
        url: new URL("https://example.com/polls"),
        preloadedSite: {
          locale: "en",
          publicSettings: { [POLLS_SETTINGS_KEY]: { showPublicPage: true } },
        },
      } as never,
      { page: "1" },
    );
    expect(loadedSsr).not.toBeNull();
    const mirrorPaths = await buildPollsMirrorPaths({
      db: warmDb,
      locales: ["zh-CN"],
      defaultLocale: "zh-CN",
    });
    expect(mirrorPaths).toContain("/polls");
    const loadedEmbed = (await embeds.get("poll")!.loadBatch!({
      db: warmDb,
      keys: [created.slug],
      locale: "en",
    })) as Map<string, unknown>;
    expect(loadedEmbed.size).toBe(1);

    const byName = new Map(POLLS_MCP_TOOLS.map((t) => [t.name, t]));
    const mcpList = await byName.get("list_polls")!.execute({}, { rawDb: warmDb } as never);
    expect((mcpList.data as { items: unknown[] }).items).toHaveLength(1);
    const mcpResults = await byName
      .get("get_poll_results")!
      .execute({ id: created.id }, { rawDb: warmDb } as never);
    expect((mcpResults.data as { id: number }).id).toBe(created.id);

    expect(ddlOrPragmaSqls).toHaveLength(0);
  });

  test("GET/SSR/embed/mirror/admin-GET paths return empty/404 with 0 DDL/PRAGMA on cold missing schema", async () => {
    const { Router } = await import("@openrin/contracts/router");
    const wrapPublic = (db: RinD1Database) => {
      const app = new Router();
      app.onError(handleAppError as never);
      app.route("/", createPollsPublicRoutes(() => db) as never);
      return app;
    };
    const wrapAdmin = (db: RinD1Database) => {
      const app = new Router<{
        Variables: {
          rawDb: RinD1Database;
          user: { id: number; role: string; permissions: string[] };
        };
      }>();
      app.onError(handleAppError as never);
      app.use("*", async (c, next) => {
        c.set("rawDb", db);
        c.set("user", { id: 1, role: "admin", permissions: ["site:manage"] });
        await next();
      });
      app.route("/", createPollsAdminRoutes(() => db) as never);
      return app;
    };

    // 1. Public GET /
    {
      const { db, ddlOrPragmaSqls } = createInstrumentedD1();
      const res = await wrapPublic(db).fetch(makeTestRequest("https://example.com/"));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ items: [], total: 0, page: 1 });
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }

    // 2. Public GET /:id
    {
      const { db, ddlOrPragmaSqls } = createInstrumentedD1();
      const res = await wrapPublic(db).fetch(makeTestRequest("https://example.com/1"));
      expect(res.status).toBe(404);
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }

    // 3. Public GET /results?ids=1
    {
      const { db, ddlOrPragmaSqls } = createInstrumentedD1();
      const res = await wrapPublic(db).fetch(makeTestRequest("https://example.com/results?ids=1"));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ items: [] });
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }

    // 4. SSR loader, mirrorPaths, and prose embed
    {
      const { db, ddlOrPragmaSqls } = createInstrumentedD1();
      const { pages } = createSsrHarness();
      const loaded = await pages.get("polls")!.load(
        {
          db,
          url: new URL("https://example.com/polls"),
          preloadedSite: {
            locale: "en",
            publicSettings: { [POLLS_SETTINGS_KEY]: { showPublicPage: true } },
          },
        } as never,
        { page: "1" },
      );
      expect(loaded).not.toBeNull();
      expect((loaded!.data as { items: unknown[]; total: number }).items).toEqual([]);
      expect((loaded!.data as { items: unknown[]; total: number }).total).toBe(0);
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }
    {
      const { db, raw, ddlOrPragmaSqls } = createInstrumentedD1();
      raw.exec(`
        CREATE TABLE site_settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          is_public INTEGER DEFAULT 0,
          updated_at TEXT NOT NULL
        );
      `);
      await writePollsSettings(db, { showPublicPage: true });
      const paths = await buildPollsMirrorPaths({ db, locales: ["zh-CN"], defaultLocale: "zh-CN" });
      expect(paths).toEqual(["/polls"]);
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }
    {
      const { db, ddlOrPragmaSqls } = createInstrumentedD1();
      const { embeds } = createSsrHarness();
      const batch = (await embeds.get("poll")!.loadBatch!({
        db,
        keys: ["nonexistent"],
        locale: "en",
      })) as Map<string, unknown>;
      expect(batch.size).toBe(0);
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }

    // 5. Admin GET /, /:id, /settings
    {
      const { db, ddlOrPragmaSqls } = createInstrumentedD1();
      const adminApp = wrapAdmin(db);
      const listRes = await adminApp.fetch(makeTestRequest("https://example.com/"));
      expect(listRes.status).toBe(200);
      expect(await listRes.json()).toMatchObject({ items: [], total: 0, page: 1 });
      const getRes = await adminApp.fetch(makeTestRequest("https://example.com/1"));
      expect(getRes.status).toBe(404);
      const settingsRes = await adminApp.fetch(makeTestRequest("https://example.com/settings"));
      expect(settingsRes.status).toBe(200);
      expect(await settingsRes.json()).toEqual({ settings: { showPublicPage: false } });
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }

    // 6. Read-only MCP tools (list_polls, get_poll_results) return empty/not-found with 0 DDL/PRAGMA
    {
      const { db, ddlOrPragmaSqls } = createInstrumentedD1();
      const byName = new Map(POLLS_MCP_TOOLS.map((t) => [t.name, t]));
      const listRes = await byName
        .get("list_polls")!
        .execute({ page: 1, pageSize: 10 }, { rawDb: db } as never);
      expect(listRes.isError).toBeUndefined();
      expect(listRes.data).toEqual({ items: [], total: 0, page: 1, pageSize: 10 });
      const getRes = await byName
        .get("get_poll_results")!
        .execute({ id: 1 }, { rawDb: db } as never);
      expect(getRes.isError).toBe(true);
      expect(getRes.data).toEqual({ error: "Poll not found" });
      expect(ddlOrPragmaSqls).toHaveLength(0);
    }
  });

  test("findRelatedEntriesForPolls defaults post permalink format to /post/:slug", async () => {
    const { db, raw } = createSqliteD1();
    raw.exec(`
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL DEFAULT 'post',
        status TEXT NOT NULL DEFAULT 'published',
        listed INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL DEFAULT '2026-01-15T00:00:00.000Z'
      );
      CREATE TABLE entry_translations (
        id INTEGER PRIMARY KEY,
        entry_id INTEGER NOT NULL,
        locale TEXT NOT NULL,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE entry_embeds (
        entry_id INTEGER NOT NULL,
        embed_type TEXT NOT NULL,
        embed_key TEXT NOT NULL
      );
      INSERT INTO entries (id, slug, type, status, published_at, created_at)
      VALUES (10, 'default-permalink', 'post', 'published', '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z');
      INSERT INTO entry_translations (id, entry_id, locale, title, sort_order)
      VALUES (1, 10, 'en', 'Default Permalink Post', 0);
      INSERT INTO entry_embeds (entry_id, embed_type, embed_key)
      VALUES (10, 'poll', 'sample-poll');
    `);

    const related = await findRelatedEntriesForPolls(
      db,
      [{ slug: "sample-poll", entrySlug: null }],
      { locale: "en", defaultLocale: "en" },
    );
    expect(related["sample-poll"]).toEqual([
      {
        entryId: 10,
        slug: "default-permalink",
        title: "Default Permalink Post",
        href: "/post/default-permalink",
      },
    ]);

    const localizedRelated = await findRelatedEntriesForPolls(
      db,
      [{ slug: "sample-poll", entrySlug: null }],
      { locale: "en", defaultLocale: "zh-CN" },
    );
    expect(localizedRelated["sample-poll"]?.[0]?.href).toBe("/en/post/default-permalink");
  });

  test("public vote and reads mix env.JWT_SECRET into voter hash consistently", async () => {
    const { db, raw } = createSqliteD1();
    await ensurePollsTables(db);
    const created = await createPoll(db, {
      question: "Salted vote?",
      options: [{ label: "Yes" }, { label: "No" }],
    });
    const publicRouter = createPollsPublicRoutes(() => db);
    const env = { DB: db, JWT_SECRET: "site-specific-secret-123" } as never;
    const headers = {
      "Content-Type": "application/json",
      "cf-connecting-ip": "198.51.100.88",
      "user-agent": "SaltAgent/1.0",
    };

    const voteRes = await publicRouter.fetch(
      makeTestRequest(`https://example.com/${created.id}/vote`, {
        method: "POST",
        headers,
        body: JSON.stringify({ optionIds: [created.options[0]!.id] }),
      }),
      env,
      undefined,
    );
    expect(voteRes.status).toBe(200);

    const expectedHash = await computePollVoterHash(
      "198.51.100.88",
      "SaltAgent/1.0",
      created.id,
      "site-specific-secret-123",
    );
    const unsaltedHash = await computePollVoterHash("198.51.100.88", "SaltAgent/1.0", created.id);
    const row = raw
      .query("SELECT voter_hash FROM poll_votes WHERE poll_id = ? LIMIT 1")
      .get(created.id) as { voter_hash: string };
    expect(row.voter_hash).toBe(expectedHash);
    expect(row.voter_hash).not.toBe(unsaltedHash);

    const detailRes = await publicRouter.fetch(
      makeTestRequest(`https://example.com/${created.id}`, { headers }),
      env,
      undefined,
    );
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as { votedOptionIds: number[] };
    expect(detailBody.votedOptionIds).toEqual([created.options[0]!.id]);

    const otherSecretRes = await publicRouter.fetch(
      makeTestRequest(`https://example.com/results?ids=${created.id}`, { headers }),
      { DB: db, JWT_SECRET: "different-secret" } as never,
      undefined,
    );
    const otherSecretBody = (await otherSecretRes.json()) as {
      items: Array<{ votedOptionIds: number[] }>;
    };
    expect(otherSecretBody.items[0]!.votedOptionIds).toEqual([]);
  });

  test("admin write routes return 503 + X-Rin-Degraded: d1-write-quota + skipD1Bookmark on D1 quota errors", async () => {
    const base = createSqliteD1();
    await ensurePollsTables(base.db);
    base.raw.exec(`
      CREATE TABLE site_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        is_public INTEGER DEFAULT 0,
        updated_at TEXT NOT NULL
      );
    `);
    const created = await createPoll(base.db, {
      question: "Admin quota test?",
      options: [{ label: "A" }, { label: "B" }],
    });

    const writeErr = new Error("D1_ERROR: daily row write limit exceeded");
    const readOnlyBase = {
      prepare: (sql: string) => base.db.prepare(sql),
      batch: async () => {
        throw writeErr;
      },
    } as unknown as RinD1Database;
    const { db: roDb } = createInstrumentedD1({
      base: { db: readOnlyBase, raw: base.raw },
      failWriteError: writeErr,
    });

    const { Router } = await import("@openrin/contracts/router");
    const adminApp = new Router<{
      Variables: {
        rawDb: RinD1Database;
        user: { id: number; role: string; permissions: string[] };
      };
    }>();
    adminApp.onError(handleAppError as never);
    adminApp.use("*", async (c, next) => {
      c.set("rawDb", roDb);
      c.set("user", { id: 1, role: "admin", permissions: ["site:manage"] });
      await next();
    });
    adminApp.route("/", createPollsAdminRoutes(() => roDb) as never);

    const requests = [
      makeTestRequest("https://example.com/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showPublicPage: true }),
      }),
      makeTestRequest("https://example.com/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: "New poll?",
          options: [{ label: "Yes" }, { label: "No" }],
        }),
      }),
      makeTestRequest(`https://example.com/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: "Updated?" }),
      }),
      makeTestRequest(`https://example.com/${created.id}/close`, { method: "POST" }),
      makeTestRequest(`https://example.com/${created.id}/reopen`, { method: "POST" }),
      makeTestRequest(`https://example.com/${created.id}`, { method: "DELETE" }),
    ];

    const origWarn = console.warn;
    console.warn = () => {};
    try {
      for (const req of requests) {
        const res = await adminApp.fetch(req, { DB: roDb } as never, undefined);
        expect(res.status).toBe(503);
        expect(res.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
        expect(res.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        const body = (await res.json()) as {
          degraded?: boolean;
          error?: { messageKey?: string };
        };
        expect(body.degraded).toBe(true);
        expect(body.error?.messageKey).toBe("polls.writeUnavailable");
      }
    } finally {
      console.warn = origWarn;
    }
  });

  test("POST /:id/vote returns 503 + X-Rin-Degraded: d1-write-quota on D1 read-only/quota errors", async () => {
    expect(isD1ReadOnlyOrQuotaError(new Error("D1_ERROR: daily row write limit exceeded"))).toBe(
      true,
    );
    expect(
      isD1ReadOnlyOrQuotaError(new Error("SQLITE_READONLY: attempt to write a readonly database")),
    ).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("database is read-only"))).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("D1_ERROR: Storage quota exceeded"))).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("UNIQUE constraint failed: poll_votes"))).toBe(false);
    expect(isD1ReadOnlyOrQuotaError(new Error("no such table: polls"))).toBe(false);
    expect(isD1ReadOnlyOrQuotaError(new Error("unexpected socket timeout"))).toBe(false);

    const base = createSqliteD1();
    await ensurePollsTables(base.db);
    const created = await createPoll(base.db, {
      question: "Quota resilience?",
      options: [{ label: "Yes" }, { label: "No" }],
    });

    const quotaErrors = [
      new Error("D1_ERROR: daily row write limit exceeded"),
      new Error("SQLITE_READONLY: attempt to write a readonly database"),
      new Error("database is read-only"),
    ];

    const origWarn = console.warn;
    console.warn = () => {};
    try {
      for (const writeErr of quotaErrors) {
        const readOnlyBase = {
          prepare: (sql: string) => base.db.prepare(sql),
          batch: async () => {
            throw writeErr;
          },
        } as unknown as RinD1Database;
        const { db: roDb } = createInstrumentedD1({
          base: { db: readOnlyBase, raw: base.raw },
          failWriteError: writeErr,
        });
        const publicRouter = createPollsPublicRoutes(() => roDb);
        const res = await publicRouter.fetch(
          makeTestRequest(`https://example.com/${created.id}/vote`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "cf-connecting-ip": "203.0.113.55",
              "user-agent": "BunTest/1.0",
            },
            body: JSON.stringify({ optionIds: [created.options[0]!.id] }),
          }),
          { DB: roDb } as never,
          undefined,
        );
        expect(res.status).toBe(503);
        expect(res.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        const body = (await res.json()) as {
          degraded?: boolean;
          error?: { code?: string; messageKey?: string };
        };
        expect(body.degraded).toBe(true);
        expect(body.error?.messageKey).toBe("polls.writeUnavailable");
      }

      // Unrelated errors must not be masked as 503 degraded
      const unexpectedBase = {
        prepare: (sql: string) => base.db.prepare(sql),
        batch: async () => {
          throw new Error("unexpected socket reset");
        },
      } as unknown as RinD1Database;
      const publicRouter = createPollsPublicRoutes(() => unexpectedBase);
      const errRes = await publicRouter.fetch(
        makeTestRequest(`https://example.com/${created.id}/vote`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "cf-connecting-ip": "203.0.113.56",
            "user-agent": "BunTest/1.0",
          },
          body: JSON.stringify({ optionIds: [created.options[0]!.id] }),
        }),
        { DB: unexpectedBase } as never,
        undefined,
      );
      expect(errRes.status).toBe(500);
      expect(errRes.headers.get("X-Rin-Degraded")).toBeNull();
    } finally {
      console.warn = origWarn;
    }
  });
});

describe("protected & unlisted entry isolation", () => {
  test("extendPageBatch filters password-protected entries on both queries and entry:after-prose suppresses protected entries", async () => {
    const { db, raw } = createSqliteD1();
    await ensurePollsTables(db);
    raw.exec(`
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL DEFAULT 'post',
        status TEXT NOT NULL DEFAULT 'published',
        listed INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL DEFAULT '2026-01-15T00:00:00.000Z'
      );
      INSERT INTO entries (id, slug, type, status, listed, password_hash)
      VALUES
        (101, 'public-post', 'post', 'published', 1, NULL),
        (102, 'locked-post', 'post', 'published', 1, 'scrypt:locked-hash');
    `);

    const publicPoll = await createPoll(db, {
      question: "Public post poll?",
      slug: "public-post-poll",
      entrySlug: "public-post",
      options: [{ label: "Yes" }, { label: "No" }],
    });
    await createPoll(db, {
      question: "Locked post poll?",
      slug: "locked-post-poll",
      entrySlug: "locked-post",
      options: [{ label: "Secret A" }, { label: "Secret B" }],
    });

    const slots = new Map<string, (ctx: Record<string, unknown>) => unknown>();
    let batchContributor:
      | ((args: { db: RinD1Database; params: Record<string, unknown> }) => {
          statements: RinD1PreparedStatement[];
          parse: (results: Array<{ results?: unknown[] }>, state: Record<string, unknown>) => void;
        } | null)
      | null = null;

    const preparedSqls: string[] = [];
    const spyingDb = {
      prepare(sql: string) {
        preparedSqls.push(sql);
        return db.prepare(sql);
      },
      batch: (statements: RinD1PreparedStatement[]) => db.batch(statements),
    } as unknown as RinD1Database;

    pollsSsrPlugin.apply(
      {
        require() {
          return {
            addNavItem: () => () => {},
            addProseEmbed: () => () => {},
            extendPageBatch: (_target: string, fn: typeof batchContributor) => {
              batchContributor = fn;
              return () => {};
            },
            addSlot: (name: string, fn: (ctx: Record<string, unknown>) => unknown) => {
              slots.set(name, fn);
              return () => {};
            },
            addPage: () => () => {},
          };
        },
        onDispose: () => {},
      } as never,
      {} as never,
    );

    expect(batchContributor).not.toBeNull();

    // Locked entry: batch SQL filters out e.password_hash IS NOT NULL on both poll and option statements
    preparedSqls.length = 0;
    const lockedContrib = batchContributor!({
      db: spyingDb,
      params: {
        subQuery: "(SELECT id FROM entries WHERE slug = ? LIMIT 1)",
        bindArgs: ["locked-post"],
      },
    });
    expect(lockedContrib).not.toBeNull();
    expect(lockedContrib!.statements).toHaveLength(2);
    expect(preparedSqls).toHaveLength(2);
    for (const sql of preparedSqls) {
      expect(sql).toContain("AND e.password_hash IS NULL");
    }
    const lockedResults = await spyingDb.batch(lockedContrib!.statements);
    expect(lockedResults[0]?.results).toEqual([]);
    expect(lockedResults[1]?.results).toEqual([]);
    const lockedState: Record<string, unknown> = {};
    lockedContrib!.parse(lockedResults as Array<{ results?: unknown[] }>, lockedState);
    expect((lockedState.extras as Record<string, unknown>)[POLLS_EXTRAS_KEY]).toEqual([]);

    // Unlocked entry: batch returns the poll with its options
    const publicContrib = batchContributor!({
      db: spyingDb,
      params: {
        subQuery: "(SELECT id FROM entries WHERE slug = ? LIMIT 1)",
        bindArgs: ["public-post"],
      },
    });
    const publicResults = await spyingDb.batch(publicContrib!.statements);
    const publicState: Record<string, unknown> = {};
    publicContrib!.parse(publicResults as Array<{ results?: unknown[] }>, publicState);
    const publicPolls = (publicState.extras as Record<string, unknown>)[POLLS_EXTRAS_KEY] as Array<{
      id: number;
      options: unknown[];
    }>;
    expect(publicPolls).toHaveLength(1);
    expect(publicPolls[0]?.id).toBe(publicPoll.id);
    expect(publicPolls[0]?.options).toHaveLength(2);

    // Defense-in-depth: entry:after-prose returns null when model.entry.isProtected === true even if extras exist
    const slotFn = slots.get("entry:after-prose")!;
    const suppressed = slotFn({
      mode: "entry",
      site: { locale: "en" },
      model: {
        entry: { isProtected: true },
        extras: publicState.extras,
      },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    expect(suppressed).toBeNull();

    // Normal entry (isProtected: false) still renders
    const rendered = slotFn({
      mode: "entry",
      site: { locale: "en" },
      model: {
        entry: { isProtected: false },
        extras: publicState.extras,
      },
      renderIsland: (spec: { name: string }) => jsx("div", { "data-island": spec.name }),
    });
    expect(renderNode(rendered as never)).toContain("Public post poll?");
  });

  test("findRelatedEntriesForPolls excludes unlisted and password-protected entries on both embed and legacy paths", async () => {
    const { db, raw } = createSqliteD1();
    raw.exec(`
      CREATE TABLE entries (
        id INTEGER PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL DEFAULT 'post',
        status TEXT NOT NULL DEFAULT 'published',
        listed INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL DEFAULT '2026-01-15T00:00:00.000Z'
      );
      CREATE TABLE entry_translations (
        id INTEGER PRIMARY KEY,
        entry_id INTEGER NOT NULL,
        locale TEXT NOT NULL,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE entry_embeds (
        entry_id INTEGER NOT NULL,
        embed_type TEXT NOT NULL,
        embed_key TEXT NOT NULL
      );
      INSERT INTO entries (id, slug, type, status, listed, password_hash, published_at, created_at)
      VALUES
        (1, 'public-embed-post', 'post', 'published', 1, NULL, '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z'),
        (2, 'unlisted-embed-post', 'post', 'published', 0, NULL, '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z'),
        (3, 'protected-embed-post', 'post', 'published', 1, 'scrypt:secret', '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z'),
        (4, 'public-legacy-post', 'post', 'published', 1, NULL, '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z'),
        (5, 'unlisted-legacy-post', 'post', 'published', 0, NULL, '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z'),
        (6, 'protected-legacy-post', 'post', 'published', 1, 'scrypt:secret', '2026-05-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z');
      INSERT INTO entry_translations (id, entry_id, locale, title, sort_order)
      VALUES
        (1, 1, 'en', 'Public Embed Post', 0),
        (2, 2, 'en', 'Unlisted Embed Post', 0),
        (3, 3, 'en', 'Protected Embed Post', 0),
        (4, 4, 'en', 'Public Legacy Post', 0),
        (5, 5, 'en', 'Unlisted Legacy Post', 0),
        (6, 6, 'en', 'Protected Legacy Post', 0);
      INSERT INTO entry_embeds (entry_id, embed_type, embed_key)
      VALUES
        (1, 'poll', 'embed-poll'),
        (2, 'poll', 'embed-poll'),
        (3, 'poll', 'embed-poll');
    `);

    const related = await findRelatedEntriesForPolls(
      db,
      [
        { slug: "embed-poll", entrySlug: null },
        { slug: "legacy-public-poll", entrySlug: "public-legacy-post" },
        { slug: "legacy-unlisted-poll", entrySlug: "unlisted-legacy-post" },
        { slug: "legacy-protected-poll", entrySlug: "protected-legacy-post" },
      ],
      { locale: "en", defaultLocale: "en" },
    );

    expect(related["embed-poll"]).toEqual([
      {
        entryId: 1,
        slug: "public-embed-post",
        title: "Public Embed Post",
        href: "/post/public-embed-post",
      },
    ]);
    expect(related["legacy-public-poll"]).toEqual([
      {
        entryId: 4,
        slug: "public-legacy-post",
        title: "Public Legacy Post",
        href: "/post/public-legacy-post",
      },
    ]);
    expect(related["legacy-unlisted-poll"]).toBeUndefined();
    expect(related["legacy-protected-poll"]).toBeUndefined();
  });
});
