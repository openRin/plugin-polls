import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { registerPollsServerErrors } from "./i18n/errors.ts";
import { POLLS_PLUGIN_ID } from "./lib/types.ts";
import { POLLS_MIGRATIONS, POLLS_OWNED_TABLES } from "./migrations.ts";
import { POLLS_MCP_TOOLS } from "./server/mcp-tools.ts";
import { createPollsAdminRoutes } from "./server/routes-admin.ts";
import { createPollsPublicRoutes } from "./server/routes-public.ts";

registerPollsServerErrors();

export { POLLS_MIGRATIONS };

export const pollsServerPlugin = defineServerPlugin({
  id: POLLS_PLUGIN_ID,
  name: "Post Polls",
  version: "1.0.0",
  description: "Privacy-first interactive single & multi-choice post polls with /polls archive",
  defaultEnabled: true,
  inject: { required: ["db", "router"], optional: ["mcp"] },
  migrations: POLLS_MIGRATIONS,
  ownedTables: POLLS_OWNED_TABLES,
  apply(ctx) {
    registerPollsServerErrors();
    const dbService = ctx.require("db");
    const router = ctx.require("router");

    const mcpService = typeof ctx.service === "function" ? ctx.service("mcp") : undefined;
    if (mcpService) {
      for (const tool of POLLS_MCP_TOOLS) {
        ctx.onDispose(mcpService.registerTool(tool));
      }
    } else if (typeof ctx.inject === "function") {
      ctx.inject(["mcp"], (mCtx) => {
        const mcp = mCtx.require("mcp");
        for (const tool of POLLS_MCP_TOOLS) {
          mCtx.onDispose(mcp.registerTool(tool));
        }
      });
    }

    ctx.onDispose(
      router.route("/v1/admin/polls", createPollsAdminRoutes(() => dbService.raw) as never),
    );
    ctx.onDispose(
      router.route("/v1/polls", createPollsPublicRoutes(() => dbService.raw) as never),
    );
  },
});

export default pollsServerPlugin;
