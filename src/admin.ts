import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { BarChart3 } from "lucide-vue-next";
import { defineAsyncComponent } from "vue";
import { loadPollsAdminLocale } from "./i18n/admin-async.ts";
import { POLLS_PLUGIN_ID } from "./lib/types.ts";

const PollToolbarButton = defineAsyncComponent(() => import("./admin/PollToolbarButton.vue"));

const EAGER_NAV_LABELS: Readonly<Record<string, string>> = {
  en: "Post Polls",
  "zh-CN": "文章互动投票",
  "zh-TW": "文章互動投票",
  ja: "記事アンケート投票",
};

const EAGER_INSERT_LABELS: Readonly<Record<string, string>> = {
  en: "Insert poll",
  "zh-CN": "插入投票",
  "zh-TW": "插入投票",
  ja: "投票を挿入",
};

export const pollsAdminPlugin = defineAdminPlugin({
  id: POLLS_PLUGIN_ID,
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    for (const [locale, nav] of Object.entries(EAGER_NAV_LABELS)) {
      const insertIntoEntry =
        EAGER_INSERT_LABELS[locale] ?? EAGER_INSERT_LABELS.en ?? "Insert poll";
      ctx.onDispose(admin.addMessages(locale, { polls: { nav, insertIntoEntry } }));
    }
    ctx.onDispose(admin.addLocaleLoader(loadPollsAdminLocale));
    ctx.onDispose(
      admin.addSlot("editor:toolbar", {
        id: "polls:insert",
        component: PollToolbarButton,
        order: 25,
      }),
    );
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
