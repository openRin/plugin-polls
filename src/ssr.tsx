/** @jsxImportSource @openrin/jsx */
import type { RinD1Database } from "@openrin/contracts";
import type { SsrNode } from "@openrin/jsx";
import { defineSsrPlugin, type SsrPageDefinition } from "@openrin/plugin-kernel/ssr";
import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import { Column } from "@openrin/ui/ssr";
import { getPollsCopy, getPollsNavLabel, registerPollsPublicI18n } from "./i18n/public.ts";
import { buildPollsMirrorPathsForLocales, matchPollsPath } from "./lib/paths.ts";
import {
  MAX_MIRROR_PAGES,
  POLLS_EXTRAS_KEY,
  POLLS_PLUGIN_ID,
  type PollDTO,
  PUBLIC_PAGE_SIZE,
} from "./lib/types.ts";
import { ensurePollsTables } from "./migrations.ts";
import { assemblePolls, countPublicPolls, listPolls } from "./server/repository.ts";
import { renderPollCard } from "./ssr/poll-card.tsx";
import { type PollsPageData, renderPollsArchive } from "./ssr/polls-view.tsx";

registerPollsPublicI18n();

export interface MirrorPathsContext {
  readonly db: RinD1Database;
  readonly locales?: readonly string[];
  readonly defaultLocale?: string;
}

export type MirrorableSsrPageDefinition<TData> = SsrPageDefinition<TData> & {
  readonly pluginId?: string;
  readonly mirrorPaths?: (ctx: MirrorPathsContext) => Promise<string[]>;
};

export async function buildPollsMirrorPaths(ctx: MirrorPathsContext): Promise<string[]> {
  await ensurePollsTables(ctx.db);
  const total = await countPublicPolls(ctx.db);
  const totalPages = Math.min(
    MAX_MIRROR_PAGES,
    Math.max(1, Math.ceil(total / Math.max(1, PUBLIC_PAGE_SIZE))),
  );
  return buildPollsMirrorPathsForLocales(totalPages, ctx.locales, ctx.defaultLocale ?? "zh-CN");
}

function resolveRequestedPage(url: URL, params: Record<string, string>): number {
  const paramPage = Number(params.page);
  if (Number.isSafeInteger(paramPage) && paramPage > 1) return paramPage;
  const queryPage = Number(url.searchParams.get("page") ?? "1");
  return Number.isSafeInteger(queryPage) && queryPage > 0 ? queryPage : 1;
}

export const pollsSsrPlugin = defineSsrPlugin({
  id: POLLS_PLUGIN_ID,
  inject: { required: ["ssr"] },
  apply(ctx) {
    const ssr = ctx.require("ssr");

    ctx.onDispose(
      ssr.addNavItem(
        (site) => {
          const s = site as unknown as ThemeSiteViewModel;
          const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
          return {
            id: "polls",
            label: getPollsNavLabel(locale),
            labelKey: "nav.polls",
            path: "/polls",
            activePatterns: [/^\/polls(?:\/.*)?$/],
          };
        },
        { order: 36 },
      ),
    );

    ctx.onDispose(
      ssr.extendPageBatch("entry", ({ db, params }) => {
        const subQuery = typeof params.subQuery === "string" ? params.subQuery : undefined;
        const bindArgs = Array.isArray(params.bindArgs) ? params.bindArgs : undefined;
        if (!subQuery || !bindArgs) return null;

        return {
          statements: [
            db
              .prepare(
                `SELECT p.id, p.slug, p.question, p.entry_slug, p.allow_multiple, p.status, p.expires_at, p.total_votes, p.created_at, p.updated_at
                 FROM polls p
                 WHERE p.status IN ('active', 'closed')
                   AND p.entry_slug = (SELECT e.slug FROM entries e WHERE e.id = ${subQuery} LIMIT 1)
                 ORDER BY p.created_at DESC, p.id DESC`,
              )
              .bind(...bindArgs),
            db
              .prepare(
                `SELECT o.id, o.poll_id, o.label, o.sort_order, o.vote_count
                 FROM poll_options o
                 WHERE o.poll_id IN (
                   SELECT p.id FROM polls p
                   WHERE p.status IN ('active', 'closed')
                     AND p.entry_slug = (SELECT e.slug FROM entries e WHERE e.id = ${subQuery} LIMIT 1)
                 )
                 ORDER BY o.poll_id ASC, o.sort_order ASC, o.id ASC`,
              )
              .bind(...bindArgs),
          ],
          parse(results, state) {
            const pollRows = (results[0]?.results ?? []) as unknown as Parameters<
              typeof assemblePolls
            >[0];
            const optRows = (results[1]?.results ?? []) as unknown as Parameters<
              typeof assemblePolls
            >[1];
            const polls = assemblePolls(pollRows, optRows);
            const extras =
              state.extras && typeof state.extras === "object"
                ? (state.extras as Record<string, unknown>)
                : {};
            extras[POLLS_EXTRAS_KEY] = polls;
            state.extras = extras;
          },
        };
      }),
    );

    ctx.onDispose(
      ssr.addSlot("entry:after-prose", ({ mode, site, model, renderIsland }) => {
        if (mode !== "entry") return null;
        const extras =
          model.extras && typeof model.extras === "object"
            ? (model.extras as Record<string, unknown>)
            : undefined;
        const polls = Array.isArray(extras?.[POLLS_EXTRAS_KEY])
          ? (extras[POLLS_EXTRAS_KEY] as PollDTO[])
          : [];
        if (polls.length === 0) return null;

        const siteView = site as unknown as ThemeSiteViewModel;
        const locale = typeof siteView.locale === "string" ? siteView.locale : "zh-CN";
        const ids = polls.map((p) => p.id);

        return (
          <Column gap={4} class="rin-entry-polls" data-rin-polls-group="">
            {polls.map((poll) => renderPollCard(poll, locale))}
            {
              renderIsland({
                name: "polls:polls",
                hydrate: "idle",
                props: { ids, locale },
              }) as SsrNode
            }
          </Column>
        );
      }),
    );

    const pollsPageDef: MirrorableSsrPageDefinition<PollsPageData> = {
      id: "polls",
      pluginId: POLLS_PLUGIN_ID,
      mirrorPaths: buildPollsMirrorPaths,
      match: matchPollsPath,
      async load({ db, url, preloadedSite }, params) {
        await ensurePollsTables(db);
        const page = resolveRequestedPage(url, params);
        const result = await listPolls(db, {
          page,
          pageSize: PUBLIC_PAGE_SIZE,
          publicOnly: true,
        });
        return {
          data: result,
          site: preloadedSite,
        };
      },
      render({ data, theme, site, render, slots, renderIsland }) {
        const t = theme as unknown as RinTheme;
        const s = site as unknown as ThemeSiteViewModel & { defaultLocale?: string };
        const pageData = data as PollsPageData;
        const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
        const defaultLocale = typeof s.defaultLocale === "string" ? s.defaultLocale : locale;
        const copy = getPollsCopy(locale);
        const ids = pageData.items.map((p) => p.id);
        const islandNode =
          ids.length > 0
            ? (renderIsland({
                name: "polls:polls",
                hydrate: "idle",
                props: { ids, locale },
              }) as SsrNode)
            : undefined;
        const content = renderPollsArchive(pageData, locale, islandNode, defaultLocale);

        if (t.Layout) {
          const Layout = t.Layout;
          return (
            <Layout
              site={s}
              render={render as never}
              headerActions={slots.headerActions as never}
              title={copy.title}
            >
              {content as SsrNode}
            </Layout>
          );
        }
        return content;
      },
    };

    ctx.onDispose(ssr.addPage<PollsPageData>(pollsPageDef));
  },
});

export default pollsSsrPlugin;
