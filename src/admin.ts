import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { BarChart3 } from "lucide-vue-next";
import { defineAsyncComponent } from "vue";
import { loadPollsAdminLocale } from "./i18n/admin-async.ts";
import { POLLS_PLUGIN_ID } from "./lib/types.ts";

const PollToolbarButton = defineAsyncComponent(() => import("./admin/PollToolbarButton.vue"));

const EAGER_MESSAGES: Readonly<Record<string, { nav: string; insertIntoEntry: string }>> = {
  en: { nav: "Post Polls", insertIntoEntry: "Insert poll" },
  "zh-CN": { nav: "文章互动投票", insertIntoEntry: "插入投票" },
  "zh-TW": { nav: "文章互動投票", insertIntoEntry: "插入投票" },
  ja: { nav: "記事アンケート投票", insertIntoEntry: "投票を挿入" },
};

export const pollsAdminPlugin = defineAdminPlugin({
  id: POLLS_PLUGIN_ID,
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    for (const [locale, msgs] of Object.entries(EAGER_MESSAGES)) {
      ctx.onDispose(admin.addMessages(locale, { polls: msgs }));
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
