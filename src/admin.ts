import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { BarChart3 } from "lucide-vue-next";
import { loadPollsAdminLocale } from "./i18n/admin-async.ts";
import { POLLS_PLUGIN_ID } from "./lib/types.ts";

const NAV_LABELS: Readonly<Record<string, string>> = {
  en: "Post Polls",
  "zh-CN": "文章互动投票",
  "zh-TW": "文章互動投票",
  ja: "記事アンケート投票",
};

export const pollsAdminPlugin = defineAdminPlugin({
  id: POLLS_PLUGIN_ID,
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    for (const [locale, label] of Object.entries(NAV_LABELS)) {
      ctx.onDispose(admin.addMessages(locale, { polls: { nav: label } }));
    }
    ctx.onDispose(admin.addLocaleLoader(loadPollsAdminLocale));
    ctx.onDispose(
      admin.addRoute({
        path: "/polls",
        name: "polls",
        component: () => import("./admin/PollsPage.vue"),
        meta: {
          titleKey: "polls.nav",
          permission: "site:manage",
          skeleton: "list",
          featureId: POLLS_PLUGIN_ID,
        },
      }),
    );
    ctx.onDispose(
      admin.addNavItem({
        id: "polls",
        labelKey: "polls.nav",
        to: "/polls",
        icon: BarChart3,
        section: "content",
        order: 44,
        permission: "site:manage",
        featureId: POLLS_PLUGIN_ID,
      }),
    );
  },
});

export default pollsAdminPlugin;
