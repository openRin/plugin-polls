/** @jsxImportSource @openrin/jsx */
import type { SsrNode } from "@openrin/jsx";
import { Column, Container, Surface, Text } from "@openrin/ui/ssr";
import { getPollsCopy } from "../i18n/public.ts";
import { buildPollsHref } from "../lib/paths.ts";
import type { PollDTO, RelatedEntryLink } from "../lib/types.ts";
import { renderPollCard } from "./poll-card.tsx";

export interface PollsPageData {
  items: PollDTO[];
  total: number;
  page: number;
  pageSize: number;
  relatedBySlug?: Record<string, RelatedEntryLink[]>;
}

function formatTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ""));
}

export function renderPollsArchive(
  data: PollsPageData,
  locale: string,
  islandNode?: SsrNode,
  defaultLocale?: string,
): SsrNode {
  const copy = getPollsCopy(locale);
  const totalPages = Math.max(1, Math.ceil(data.total / Math.max(1, data.pageSize)));

  return (
    <Container size="md">
      <Column gap={5} class="rin-polls-page">
        <Column gap={1} class="rin-polls-header">
          <Text as="h1" size="xl" weight="bold">
            {copy.title}
          </Text>
        </Column>

        {data.items.length === 0 ? (
          <Surface variant="bordered" padding="lg" class="rin-polls-empty">
            <Column gap={2} align="center">
              <Text size="md" weight="medium">
                {copy.emptyTitle}
              </Text>
              <Text size="sm" tone="muted">
                {copy.emptyDesc}
              </Text>
            </Column>
          </Surface>
        ) : (
          <Column gap={4} class="rin-polls-list">
            {data.items.map((poll) =>
              renderPollCard(poll, locale, data.relatedBySlug?.[poll.slug]),
            )}
          </Column>
        )}

        {totalPages > 1 ? (
          <nav aria-label="Pagination" class="rin-polls-pagination">
            <div class="rin-polls-pagination-bar">
              {data.page > 1 ? (
                <a
                  href={buildPollsHref(data.page - 1, locale, defaultLocale)}
                  rel="prev"
                  class="rin-polls-page-link rin-polls-page-prev"
                >
                  {copy.prevPage}
                </a>
              ) : null}
              <Text size="xs" tone="muted" class="rin-polls-page-info">
                {formatTemplate(copy.pageInfo, { page: data.page, totalPages })}
              </Text>
              {data.page < totalPages ? (
                <a
                  href={buildPollsHref(data.page + 1, locale, defaultLocale)}
                  rel="next"
                  class="rin-polls-page-link rin-polls-page-next"
                >
                  {copy.nextPage}
                </a>
              ) : null}
            </div>
          </nav>
        ) : null}

        {islandNode ?? null}
      </Column>
    </Container>
  );
}
