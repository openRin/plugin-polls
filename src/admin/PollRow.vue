<script setup lang="ts">
import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { RinBadge, RinButton, RinColumn, RinRow, toast } from "@openrin/ui";
import { ChevronDown, ChevronUp, Copy, Lock, Pencil, Play, Trash2 } from "lucide-vue-next";
import { computed, ref } from "vue";
import { computeOptionPercent, type PollDTO } from "../lib/types.ts";

const props = defineProps<{
  poll: PollDTO;
  busy: boolean;
}>();

const emit = defineEmits<{
  toggleStatus: [poll: PollDTO];
  edit: [poll: PollDTO];
  delete: [poll: PollDTO];
}>();

const { t } = useAdminI18n();
const expanded = ref(false);

const statusTone = computed<"success" | "muted" | "warning">(() => {
  if (props.poll.status === "active") return "success";
  if (props.poll.status === "draft") return "warning";
  return "muted";
});

const statusLabel = computed(() => {
  if (props.poll.status === "active") return t("polls.statusActive");
  if (props.poll.status === "draft") return t("polls.statusDraft");
  return t("polls.statusClosed");
});

const shortcode = computed(() => `[[poll:${props.poll.slug}]]`);

async function copyShortcode(): Promise<void> {
  try {
    await navigator.clipboard.writeText(shortcode.value);
    toast.success(t("polls.shortcodeCopied"));
  } catch (err) {
    toastApiError(err, t("polls.copyShortcode"));
  }
}

const expiryLabel = computed(() => {
  if (!props.poll.expiresAt) return "";
  const ms = Date.parse(props.poll.expiresAt);
  if (Number.isNaN(ms)) return "";
  const formatted = new Date(ms).toLocaleDateString();
  return props.poll.isClosed && props.poll.status === "active"
    ? t("polls.expired")
    : t("polls.expiresAt", { date: formatted });
});
</script>

<template>
  <article class="poll-row">
    <RinRow align="center" justify="between" :gap="3" wrap class="poll-row-head">
      <RinColumn :gap="1" class="poll-row-main">
        <RinRow align="center" :gap="2" wrap>
          <span class="poll-row-question">{{ props.poll.question }}</span>
          <RinBadge :tone="statusTone">{{ statusLabel }}</RinBadge>
        </RinRow>
        <div class="poll-row-meta">
          <span>{{ t("polls.totalVotes", { count: props.poll.totalVotes }) }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ props.poll.allowMultiple ? t("polls.multiChoice") : t("polls.singleChoice") }}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            class="poll-shortcode-btn"
            :title="t('polls.copyShortcode')"
            @click="copyShortcode"
          >
            <span>{{ shortcode }}</span>
            <Copy :size="12" />
          </button>
          <template v-if="props.poll.entrySlug">
            <span aria-hidden="true">·</span>
            <span>{{ t("polls.targetEntry", { slug: props.poll.entrySlug }) }}</span>
          </template>
          <template v-if="expiryLabel">
            <span aria-hidden="true">·</span>
            <span>{{ expiryLabel }}</span>
          </template>
        </div>
      </RinColumn>

      <RinRow :gap="1" align="center" class="poll-row-actions">
        <RinButton
          variant="ghost"
          size="sm"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <ChevronUp v-if="expanded" :size="14" />
          <ChevronDown v-else :size="14" />
          <span>{{ expanded ? t("polls.hideBreakdown") : t("polls.showBreakdown") }}</span>
        </RinButton>
        <RinButton
          variant="ghost"
          size="sm"
          :disabled="props.busy"
          :title="props.poll.status === 'closed' ? t('polls.reopen') : t('polls.close')"
          :aria-label="props.poll.status === 'closed' ? t('polls.reopen') : t('polls.close')"
          @click="emit('toggleStatus', props.poll)"
        >
          <Play v-if="props.poll.status === 'closed'" :size="14" />
          <Lock v-else :size="14" />
        </RinButton>
        <RinButton
          variant="ghost"
          size="sm"
          :title="t('polls.edit')"
          :aria-label="t('polls.edit')"
          @click="emit('edit', props.poll)"
        >
          <Pencil :size="14" />
        </RinButton>
        <RinButton
          variant="ghost"
          size="sm"
          :title="t('polls.delete')"
          :aria-label="t('polls.delete')"
          @click="emit('delete', props.poll)"
        >
          <Trash2 :size="14" />
        </RinButton>
      </RinRow>
    </RinRow>

    <div v-if="expanded" class="poll-breakdown">
      <div v-for="opt in props.poll.options" :key="opt.id" class="poll-breakdown-item">
        <div class="poll-breakdown-top">
          <span class="poll-breakdown-label">{{ opt.label }}</span>
          <span class="poll-breakdown-stats">
            {{ computeOptionPercent(opt.voteCount, props.poll.totalVotes) }}% ({{ opt.voteCount }})
          </span>
        </div>
        <div class="poll-breakdown-track">
          <div
            class="poll-breakdown-fill"
            :style="{ width: `${computeOptionPercent(opt.voteCount, props.poll.totalVotes)}%` }"
          />
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped lang="less">
.poll-row {
  padding: 0.9rem 1rem;
  border-bottom: 1px solid var(--rin-border);
  background: var(--rin-surface);

  &:last-child {
    border-bottom: 0;
  }
}

.poll-row-head {
  min-width: 0;
}

.poll-row-main {
  flex: 1 1 16rem;
  min-width: 0;
}

.poll-row-question {
  font-size: 0.9375rem;
  font-weight: 500;
  color: var(--rin-text);
  overflow-wrap: anywhere;
}

.poll-row-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.75rem;
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
}

.poll-shortcode-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.1rem 0.35rem;
  border: 1px solid var(--rin-border);
  border-radius: var(--rin-radius-sm, 0.375rem);
  background: var(--rin-surface);
  color: var(--rin-text-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.6875rem;
  line-height: 1.3;
  cursor: pointer;
  max-width: 100%;
  overflow-wrap: anywhere;

  &:hover {
    border-color: var(--rin-accent);
    color: var(--rin-accent);
  }

  &:focus-visible {
    outline: 2px solid var(--rin-accent);
    outline-offset: 2px;
  }
}

.poll-row-actions {
  flex-shrink: 0;
}

.poll-breakdown {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  margin-top: 0.8rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--rin-border);
}

.poll-breakdown-item {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.poll-breakdown-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.8125rem;
}

.poll-breakdown-label {
  color: var(--rin-text);
  min-width: 0;
  overflow-wrap: anywhere;
}

.poll-breakdown-stats {
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}

.poll-breakdown-track {
  height: 0.4rem;
  border-radius: 999px;
  background: var(--rin-surface-muted);
  overflow: hidden;
}

.poll-breakdown-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--rin-accent);
  transition: width 260ms ease;
}

@media (prefers-reduced-motion: reduce) {
  .poll-breakdown-fill {
    transition: none;
  }
}
</style>
