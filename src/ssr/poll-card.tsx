/** @jsxImportSource @openrin/jsx */
import type { SsrNode } from "@openrin/jsx";
import { Column, Icon, Row, Surface, Text } from "@openrin/ui/ssr";
import { BarChart3, CheckCircle2, Clock, FileText } from "lucide";
import { getPollsCopy } from "../i18n/public.ts";
import { computeOptionPercent, type PollDTO, type RelatedEntryLink } from "../lib/types.ts";

function formatShortDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso.slice(0, 10);
  return new Date(ms).toISOString().slice(0, 10);
}

function formatTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ""));
}

export function renderPollCard(
  poll: PollDTO,
  locale: string,
  relatedEntries?: readonly RelatedEntryLink[],
): SsrNode {
  const copy = getPollsCopy(locale);
  const inputType = poll.allowMultiple ? "checkbox" : "radio";
  const choiceLabel = poll.allowMultiple ? copy.multiChoice : copy.singleChoice;
  const totalLabel = formatTemplate(copy.totalVotes, { count: poll.totalVotes });
  const dateLabel = poll.expiresAt
    ? formatTemplate(poll.isClosed ? copy.endedAt : copy.endsAt, {
        date: formatShortDate(poll.expiresAt),
      })
    : null;

  return (
    <Surface
      key={poll.id}
      as="section"
      variant="bordered"
      padding="md"
      class="rin-poll-card"
      data-rin-poll=""
      data-poll-id={String(poll.id)}
      data-poll-multiple={poll.allowMultiple ? "true" : "false"}
      data-poll-closed={poll.isClosed ? "true" : "false"}
      data-poll-show-results={poll.isClosed ? "true" : "false"}
      data-poll-expires-at={poll.expiresAt ?? ""}
      data-poll-votes-tpl={copy.totalVotes}
      data-poll-status-active={copy.active}
      data-poll-status-closed={copy.closed}
      data-poll-voted-label={copy.voted}
      data-poll-vote-label={copy.voteButton}
      data-poll-voting-label={copy.voting}
      data-poll-select-hint={copy.selectHint}
      data-poll-error-generic={copy.voteError}
      data-poll-error-voted={copy.alreadyVotedError}
      data-poll-error-closed={copy.pollClosedError}
      aria-labelledby={`rin-poll-q-${poll.id}`}
    >
      <Column gap={3}>
        <Row align="start" justify="between" gap={3} wrap class="rin-poll-header">
          <h3 id={`rin-poll-q-${poll.id}`} class="rin-poll-question">
            {poll.question}
          </h3>
          <span
            class="rin-poll-status"
            data-rin-poll-status=""
            data-tone={poll.isClosed ? "muted" : "success"}
          >
            {poll.isClosed ? copy.closed : copy.active}
          </span>
        </Row>

        <form class="rin-poll-form" data-rin-poll-form="">
          {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: both group and radiogroup roles support aria-labelledby */}
          <div
            class="rin-poll-options"
            role={poll.allowMultiple ? "group" : "radiogroup"}
            aria-labelledby={`rin-poll-q-${poll.id}`}
          >
            {poll.options.map((opt) => {
              const pct = computeOptionPercent(opt.voteCount, poll.totalVotes);
              return (
                <label
                  key={opt.id}
                  class="rin-poll-option"
                  data-rin-poll-option=""
                  data-option-id={String(opt.id)}
                >
                  <span
                    class="rin-poll-bar"
                    data-rin-poll-bar=""
                    aria-hidden="true"
                    style={poll.isClosed ? `width:${pct}%` : "width:0%"}
                  />
                  <span class="rin-poll-option-inner">
                    <span class="rin-poll-option-left">
                      <input
                        type={inputType}
                        name={`rin-poll-${poll.id}`}
                        value={String(opt.id)}
                        class="rin-poll-input"
                        data-rin-poll-input=""
                        data-rin-island-trigger="polls:polls"
                        disabled={poll.isClosed ? true : undefined}
                      />
                      <span class="rin-poll-label">{opt.label}</span>
                    </span>
                    <span
                      class="rin-poll-metric"
                      data-rin-poll-metric=""
                      hidden={!poll.isClosed ? true : undefined}
                    >
                      <span class="rin-poll-pct" data-rin-poll-pct="">
                        {`${pct}%`}
                      </span>
                      <span class="rin-poll-count" data-rin-poll-count="">
                        {String(opt.voteCount)}
                      </span>
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          <p class="rin-poll-feedback" data-rin-poll-feedback="" role="alert" hidden />

          <Row align="center" justify="between" gap={3} wrap class="rin-poll-footer">
            <Row align="center" gap={2} wrap class="rin-poll-meta">
              <span class="rin-poll-meta-item">
                <Icon icon={BarChart3} size={13} />
                <span data-rin-poll-total="">{totalLabel}</span>
              </span>
              <span class="rin-poll-meta-sep" aria-hidden="true">
                ·
              </span>
              <Text size="xs" tone="muted">
                {choiceLabel}
              </Text>
              {dateLabel ? (
                <>
                  <span class="rin-poll-meta-sep" aria-hidden="true">
                    ·
                  </span>
                  <span class="rin-poll-meta-item">
                    <Icon icon={Clock} size={13} />
                    <span>{dateLabel}</span>
                  </span>
                </>
              ) : null}
            </Row>

            <div class="rin-poll-actions">
              <span class="rin-poll-voted-tag" data-rin-poll-voted="" hidden>
                <Icon icon={CheckCircle2} size={13} />
                <span>{copy.voted}</span>
              </span>
              <button
                type="submit"
                class="rin-poll-submit"
                data-rin-poll-submit=""
                data-rin-island-trigger="polls:polls"
                hidden={poll.isClosed ? true : undefined}
              >
                {copy.voteButton}
              </button>
            </div>
          </Row>
        </form>

        {relatedEntries && relatedEntries.length > 0 ? (
          <div class="rin-poll-related">
            <span class="rin-poll-related-label">
              <Icon icon={FileText} size={13} />
              <span>{copy.relatedEntry}</span>
            </span>
            <div class="rin-poll-related-links">
              {relatedEntries.map((entry, idx) => (
                <>
                  {idx > 0 ? (
                    <span class="rin-poll-meta-sep" aria-hidden="true">
                      ·
                    </span>
                  ) : null}
                  <a key={entry.entryId} href={entry.href} class="rin-poll-related-link">
                    {entry.title}
                  </a>
                </>
              ))}
            </div>
          </div>
        ) : null}
      </Column>
    </Surface>
  );
}
