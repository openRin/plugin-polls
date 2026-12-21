<script setup lang="ts">
import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { RinBadge, RinButton, RinColumn, RinDialog, RinInput, RinRow } from "@openrin/ui";
import { Plus } from "lucide-vue-next";
import { onBeforeUnmount, ref, watch } from "vue";
import type { PollDTO } from "../lib/types.ts";
import { pollsApi } from "./api.ts";

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  select: [poll: PollDTO];
  create: [];
}>();

const { t } = useAdminI18n();

const query = ref("");
const items = ref<PollDTO[]>([]);
const loading = ref(false);
let fetchSeq = 0;
let searchTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSearch(): void {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void loadList();
  }, 180);
}

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer);
});

async function loadList(): Promise<void> {
  const seq = ++fetchSeq;
  loading.value = true;
  try {
    const res = await pollsApi.list({
      page: 1,
      pageSize: 20,
      q: query.value,
    });
    if (seq !== fetchSeq) return;
    items.value = res.items.filter((item) => item.status !== "draft");
  } catch (err) {
    if (seq !== fetchSeq) return;
    toastApiError(err, t("polls.loading"));
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    query.value = "";
    void loadList();
  },
  { immediate: true },
);

function statusTone(status: PollDTO["status"]): "success" | "muted" | "warning" {
  if (status === "active") return "success";
  if (status === "draft") return "warning";
  return "muted";
}

function statusLabel(status: PollDTO["status"]): string {
  if (status === "active") return t("polls.statusActive");
  if (status === "draft") return t("polls.statusDraft");
  return t("polls.statusClosed");
}
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="t('polls.insertDialogTitle')"
    @update:open="emit('update:open', $event)"
  >
    <RinColumn :gap="3">
      <RinRow :gap="2" align="center" wrap>
        <form class="poll-picker-search" @submit.prevent="loadList">
          <RinInput
            v-model="query"
            type="search"
            :placeholder="t('polls.searchPlaceholder')"
            :aria-label="t('polls.searchPlaceholder')"
            @update:model-value="scheduleSearch"
          />
        </form>
        <RinButton type="button" variant="secondary" size="sm" @click="emit('create')">
          <Plus :size="14" />
          <span>{{ t("polls.newPoll") }}</span>
        </RinButton>
      </RinRow>

      <div class="poll-picker-list">
        <div v-if="loading" class="poll-picker-state">{{ t("polls.loading") }}</div>
        <div v-else-if="items.length === 0" class="poll-picker-state">
          {{ t("polls.insertEmptyDesc") }}
        </div>
        <div v-for="poll in items" :key="poll.id" class="poll-picker-row">
          <div class="poll-picker-main">
            <div class="poll-picker-title-line">
              <span class="poll-picker-question">{{ poll.question }}</span>
              <RinBadge
                v-if="poll.status !== 'active'"
                variant="dot"
                :tone="statusTone(poll.status)"
              >
                {{ statusLabel(poll.status) }}
              </RinBadge>
            </div>
            <span class="poll-picker-meta">
              {{ t("polls.totalVotes", { count: poll.totalVotes }) }}
            </span>
          </div>
          <RinButton
            type="button"
            variant="secondary"
            size="sm"
            class="poll-picker-insert-btn"
            @click="emit('select', poll)"
          >
            {{ t("polls.insertAction") }}
          </RinButton>
        </div>
      </div>

      <RinRow justify="end">
        <RinButton type="button" variant="secondary" @click="emit('update:open', false)">
          {{ t("polls.cancel") }}
        </RinButton>
      </RinRow>
    </RinColumn>
  </RinDialog>
</template>

<style scoped lang="less">
.poll-picker-search {
  flex: 1 1 12rem;
  min-width: 0;
}

.poll-picker-list {
  display: flex;
  flex-direction: column;
  max-height: 22rem;
  overflow-y: auto;
  border: 1px solid var(--rin-border);
  border-radius: var(--rin-radius-md, 0.75rem);
  background: var(--rin-surface);
}

.poll-picker-state {
  padding: 2rem 1rem;
  text-align: center;
  font-size: 0.8125rem;
  color: var(--rin-text-muted);
}

.poll-picker-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.7rem 0.9rem;
  border-bottom: 1px solid var(--rin-border);
  background: var(--rin-surface);

  &:last-child {
    border-bottom: 0;
  }
}

.poll-picker-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.poll-picker-title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem;
  min-width: 0;
}

.poll-picker-question {
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--rin-text);
  overflow-wrap: anywhere;
}

.poll-picker-meta {
  font-size: 0.75rem;
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
}

.poll-picker-insert-btn {
  flex-shrink: 0;
}
</style>
