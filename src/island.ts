export interface PollsIslandProps {
  ids?: number[];
  locale?: string;
}

export interface PollResultPayload {
  id: number;
  status: "active" | "closed" | "draft";
  isClosed: boolean;
  allowMultiple: boolean;
  expiresAt: string | null;
  totalVotes: number;
  options: Array<{ id: number; voteCount: number }>;
  votedOptionIds: number[];
}

const STORAGE_PREFIX = "rin:polls:voted:";

function readStoredVotes(pollId: number): number[] {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${pollId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is number => typeof v === "number" && Number.isInteger(v) && v > 0);
  } catch {
    return [];
  }
}

function writeStoredVotes(pollId: number, optionIds: readonly number[]): void {
  try {
    const key = `${STORAGE_PREFIX}${pollId}`;
    if (optionIds.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify([...new Set(optionIds)]));
    }
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

function computePercent(count: number, total: number): number {
  if (total <= 0 || count <= 0) return 0;
  return Math.min(100, Math.round((count / total) * 100));
}

function formatTotal(template: string, count: number): string {
  return template.replace("{count}", String(Math.max(0, count)));
}

function showFeedback(card: HTMLElement, message: string): void {
  const el = card.querySelector<HTMLElement>("[data-rin-poll-feedback]");
  if (!el) return;
  el.textContent = message;
  el.hidden = message.length === 0;
}

export function applyPollResultToCard(
  card: HTMLElement,
  result: PollResultPayload,
  fallbackVotedIds: readonly number[] = [],
): void {
  const votedSet = new Set<number>(
    result.votedOptionIds.length > 0 ? result.votedOptionIds : fallbackVotedIds,
  );
  const hasVoted = votedSet.size > 0;
  const isClosed = Boolean(result.isClosed || result.status === "closed");
  const showResults = isClosed || hasVoted;

  card.dataset.pollClosed = isClosed ? "true" : "false";
  card.dataset.pollShowResults = showResults ? "true" : "false";

  const statusEl = card.querySelector<HTMLElement>("[data-rin-poll-status]");
  if (statusEl) {
    statusEl.dataset.tone = isClosed ? "muted" : "success";
    statusEl.textContent = isClosed
      ? (card.dataset.pollStatusClosed ?? "Closed")
      : (card.dataset.pollStatusActive ?? "Active");
  }

  const totalEl = card.querySelector<HTMLElement>("[data-rin-poll-total]");
  if (totalEl) {
    const tpl = card.dataset.pollVotesTpl ?? "{count} votes";
    totalEl.textContent = formatTotal(tpl, result.totalVotes);
  }

  const countsById = new Map<number, number>();
  for (const opt of result.options) {
    countsById.set(opt.id, Math.max(0, opt.voteCount));
  }

  const optionEls = card.querySelectorAll<HTMLElement>("[data-rin-poll-option]");
  for (const optEl of optionEls) {
    const optId = Number(optEl.dataset.optionId);
    const count = countsById.get(optId) ?? 0;
    const pct = computePercent(count, result.totalVotes);
    const selected = votedSet.has(optId);
    optEl.dataset.voted = selected ? "true" : "false";

    const barEl = optEl.querySelector<HTMLElement>("[data-rin-poll-bar]");
    if (barEl) {
      barEl.style.width = showResults ? `${pct}%` : "0%";
    }
    const metricEl = optEl.querySelector<HTMLElement>("[data-rin-poll-metric]");
    if (metricEl) {
      metricEl.hidden = !showResults;
    }
    const pctEl = optEl.querySelector<HTMLElement>("[data-rin-poll-pct]");
    if (pctEl) pctEl.textContent = `${pct}%`;
    const countEl = optEl.querySelector<HTMLElement>("[data-rin-poll-count]");
    if (countEl) countEl.textContent = String(count);

    const inputEl = optEl.querySelector<HTMLInputElement>("[data-rin-poll-input]");
    if (inputEl) {
      inputEl.disabled = showResults;
      if (hasVoted) inputEl.checked = selected;
    }
  }

  const submitBtn = card.querySelector<HTMLButtonElement>("[data-rin-poll-submit]");
  if (submitBtn) {
    submitBtn.hidden = showResults;
    submitBtn.disabled = showResults;
  }

  const votedTag = card.querySelector<HTMLElement>("[data-rin-poll-voted]");
  if (votedTag) {
    votedTag.hidden = !hasVoted;
  }

  if (result.votedOptionIds.length > 0) {
    writeStoredVotes(result.id, result.votedOptionIds);
  }
}

export async function hydratePollResults(
  ids: readonly number[],
  onItems: (items: PollResultPayload[]) => void,
  fetchFn?: typeof fetch,
): Promise<boolean> {
  const uniqueIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
  if (uniqueIds.length === 0) return false;
  const fetcher = fetchFn ?? globalThis.fetch;
  if (typeof fetcher !== "function") return false;
  try {
    const res = await fetcher(`/api/v1/polls/results?ids=${uniqueIds.join(",")}`, {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { items?: PollResultPayload[] };
    if (!Array.isArray(data?.items)) return false;
    onItems(data.items);
    return true;
  } catch {
    return false;
  }
}

function bindPollCard(card: HTMLElement): void {
  if (card.dataset.pollBound === "1") return;
  card.dataset.pollBound = "1";

  const pollId = Number(card.dataset.pollId);
  if (!Number.isInteger(pollId) || pollId <= 0) return;

  const form = card.querySelector<HTMLFormElement>("[data-rin-poll-form]");
  if (!form) return;

  const stored = readStoredVotes(pollId);
  if (stored.length > 0) {
    const storedSet = new Set(stored);
    for (const input of form.querySelectorAll<HTMLInputElement>("[data-rin-poll-input]")) {
      const optId = Number(input.value);
      input.checked = storedSet.has(optId);
      input.disabled = true;
    }
    card.dataset.pollShowResults = "true";
    const submitBtn = card.querySelector<HTMLButtonElement>("[data-rin-poll-submit]");
    if (submitBtn) submitBtn.hidden = true;
    const votedTag = card.querySelector<HTMLElement>("[data-rin-poll-voted]");
    if (votedTag) votedTag.hidden = false;
  }

  let submitting = false;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submitting || card.dataset.pollShowResults === "true") return;

    const checked = Array.from(
      form.querySelectorAll<HTMLInputElement>("[data-rin-poll-input]:checked"),
    )
      .map((el) => Number(el.value))
      .filter((id) => Number.isInteger(id) && id > 0);

    if (checked.length === 0) {
      showFeedback(card, card.dataset.pollSelectHint ?? "Please select at least one option.");
      return;
    }

    submitting = true;
    showFeedback(card, "");
    const submitBtn = card.querySelector<HTMLButtonElement>("[data-rin-poll-submit]");
    const prevLabel = submitBtn?.textContent ?? "";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = card.dataset.pollVotingLabel ?? "Submitting...";
    }

    void fetch(`/api/v1/polls/${pollId}/vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ optionIds: checked }),
    })
      .then(async (res) => {
        if (res.status === 409) {
          const payload = (await res.json().catch(() => ({}))) as { error?: { key?: string } };
          const key = payload?.error?.key ?? "";
          if (key === "polls.alreadyVoted") {
            showFeedback(card, card.dataset.pollErrorVoted ?? "You have already voted.");
          } else {
            showFeedback(card, card.dataset.pollErrorClosed ?? "This poll is closed.");
          }
          void hydratePollResults([pollId], (items) => {
            for (const item of items) applyPollResultToCard(card, item, readStoredVotes(pollId));
          });
          return;
        }
        if (!res.ok) {
          showFeedback(card, card.dataset.pollErrorGeneric ?? "Unable to submit your vote.");
          return;
        }
        const data = (await res.json()) as { result?: PollResultPayload };
        if (data.result) {
          writeStoredVotes(pollId, data.result.votedOptionIds);
          applyPollResultToCard(card, data.result);
        }
      })
      .catch(() => {
        showFeedback(card, card.dataset.pollErrorGeneric ?? "Unable to submit your vote.");
      })
      .finally(() => {
        submitting = false;
        if (submitBtn && card.dataset.pollShowResults !== "true") {
          submitBtn.disabled = false;
          submitBtn.textContent = prevLabel || (card.dataset.pollVoteLabel ?? "Vote");
        }
      });
  });
}

export async function mountPollsIsland(
  root: HTMLElement,
  props: PollsIslandProps = {},
): Promise<void> {
  const scope = root.closest<HTMLElement>("[data-rin-polls-group], .rin-polls-page") ?? document;
  const cards = Array.from(scope.querySelectorAll<HTMLElement>("[data-rin-poll]"));
  if (cards.length === 0) return;

  const cardsById = new Map<number, HTMLElement>();
  const ids: number[] = [];
  for (const card of cards) {
    bindPollCard(card);
    const id = Number(card.dataset.pollId);
    if (Number.isInteger(id) && id > 0) {
      cardsById.set(id, card);
      ids.push(id);
    }
  }

  const targetIds = props.ids && props.ids.length > 0 ? props.ids : ids;
  await hydratePollResults(targetIds, (items) => {
    for (const item of items) {
      const card = cardsById.get(item.id);
      if (card) applyPollResultToCard(card, item, readStoredVotes(item.id));
    }
  });
}

export default mountPollsIsland;
