import type { McpToolDefinition } from "@openrin/plugin-kernel/server";
import {
  ADMIN_PAGE_SIZE,
  computeOptionPercent,
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  normalizeExpiresAt,
  POLLS_CACHE_SCOPE,
  type PollStatus,
} from "../lib/types.ts";
import { ensurePollsTables, withPollsReadFallback, withPollsSchema } from "../migrations.ts";
import { createPoll, getPollById, listPolls, setPollStatus } from "./repository.ts";

function parseStatusArg(raw: unknown): PollStatus | null {
  if (raw === "active" || raw === "closed" || raw === "draft") return raw;
  return null;
}

export const POLLS_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "list_polls",
    description: "List polls with vote counts and status metadata.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "number", description: "1-based page number (default 1)" },
        pageSize: { type: "number", description: "Items per page (1-50, default 20)" },
        status: {
          type: "string",
          enum: ["active", "closed", "draft"],
          description: "Optional status filter",
        },
        entrySlug: { type: "string", description: "Optional target entry slug filter" },
      },
    },
    mutating: false,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) return { data: { error: "Database unavailable" }, isError: true };
      const rawPage = Number(args.page ?? 1);
      const rawSize = Number(args.pageSize ?? ADMIN_PAGE_SIZE);
      const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
      const pageSize =
        Number.isFinite(rawSize) && rawSize > 0
          ? Math.min(50, Math.floor(rawSize))
          : ADMIN_PAGE_SIZE;
      const result = await withPollsReadFallback(
        () =>
          listPolls(db, {
            page,
            pageSize,
            status: parseStatusArg(args.status),
            entrySlug: typeof args.entrySlug === "string" ? args.entrySlug.trim() || null : null,
          }),
        { items: [], total: 0, page: 1, pageSize },
      );
      return { data: result };
    },
  },
  {
    name: "create_poll",
    description: "Create a new single- or multi-choice poll with 2 to 8 options.",
    inputSchema: {
      type: "object",
      required: ["question", "options"],
      properties: {
        question: { type: "string", description: "Poll question text" },
        slug: { type: "string", description: "Optional unique URL slug" },
        entrySlug: {
          type: "string",
          description: "Optional target post slug to embed after prose",
        },
        allowMultiple: { type: "boolean", description: "Allow selecting multiple options" },
        status: {
          type: "string",
          enum: ["active", "closed", "draft"],
          description: "Initial status (default active)",
        },
        expiresAt: { type: "string", description: "Optional ISO-8601 closing timestamp" },
        options: {
          type: "array",
          items: { type: "string" },
          minItems: MIN_POLL_OPTIONS,
          maxItems: MAX_POLL_OPTIONS,
          description: "List of 2 to 8 option labels",
        },
      },
    },
    mutating: true,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) return { data: { error: "Database unavailable" }, isError: true };
      const question = typeof args.question === "string" ? args.question.trim() : "";
      const rawOptions = Array.isArray(args.options)
        ? args.options
            .filter((o): o is string => typeof o === "string")
            .map((label) => ({ label: label.trim() }))
            .filter((o) => o.label.length > 0)
        : [];
      if (!question) return { data: { error: "Question is required" }, isError: true };
      if (rawOptions.length < MIN_POLL_OPTIONS || rawOptions.length > MAX_POLL_OPTIONS) {
        return { data: { error: "Between 2 and 8 non-empty options are required" }, isError: true };
      }
      const expiresAtRaw = typeof args.expiresAt === "string" ? args.expiresAt : undefined;
      const expiresAt = expiresAtRaw ? normalizeExpiresAt(expiresAtRaw) : null;
      if (expiresAtRaw && expiresAt === undefined) {
        return { data: { error: "Invalid expiresAt timestamp" }, isError: true };
      }
      await ensurePollsTables(db);
      const created = await createPoll(db, {
        question,
        slug: typeof args.slug === "string" ? args.slug : undefined,
        entrySlug: typeof args.entrySlug === "string" ? args.entrySlug.trim() || null : null,
        allowMultiple: Boolean(args.allowMultiple),
        status: parseStatusArg(args.status) ?? "active",
        expiresAt: expiresAt ?? null,
        options: rawOptions,
      });
      return {
        data: { item: created },
        mutated: true,
        cacheScope: `${POLLS_CACHE_SCOPE}|embed:poll:${created.slug}`,
      };
    },
  },
  {
    name: "get_poll_results",
    description: "Get detailed vote breakdown and percentages for a poll by ID.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "number", description: "Poll ID" },
      },
    },
    mutating: false,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) return { data: { error: "Database unavailable" }, isError: true };
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) {
        return { data: { error: "Invalid poll ID" }, isError: true };
      }
      const poll = await withPollsReadFallback(() => getPollById(db, id), null);
      if (!poll) return { data: { error: "Poll not found" }, isError: true };
      return {
        data: {
          ...poll,
          options: poll.options.map((opt) => ({
            ...opt,
            percent: computeOptionPercent(opt.voteCount, poll.totalVotes),
          })),
        },
      };
    },
  },
  {
    name: "close_poll",
    description: "Close an active or draft poll so it no longer accepts votes.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "number", description: "Poll ID" },
      },
    },
    mutating: true,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) return { data: { error: "Database unavailable" }, isError: true };
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0) {
        return { data: { error: "Invalid poll ID" }, isError: true };
      }
      const updated = await withPollsSchema(db, () => setPollStatus(db, id, "closed"));
      if (!updated) return { data: { error: "Poll not found" }, isError: true };
      return {
        data: { item: updated },
        mutated: true,
        cacheScope: `${POLLS_CACHE_SCOPE}|embed:poll:${updated.slug}`,
      };
    },
  },
];
