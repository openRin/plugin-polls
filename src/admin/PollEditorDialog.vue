<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import {
  RinButton,
  RinCheckbox,
  RinColumn,
  RinDialog,
  RinInput,
  RinRow,
  RinSelect,
} from "@openrin/ui";
import { Plus, Trash2 } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import {
  MAX_POLL_OPTIONS,
  MIN_POLL_OPTIONS,
  type PollDTO,
  type PollStatus,
} from "../lib/types.ts";
import type { PollPayload } from "./api.ts";

interface EditableOption {
  id?: number;
  label: string;
}

const props = defineProps<{
  open: boolean;
  editing: PollDTO | null;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [payload: PollPayload];
}>();

const { t } = useAdminI18n();

const question = ref("");
const slug = ref("");
const entrySlug = ref("");
const allowMultiple = ref(false);
const status = ref<PollStatus>("active");
const expiresAtLocal = ref("");
const options = ref<EditableOption[]>([{ label: "" }, { label: "" }]);

const isEdit = computed(() => props.editing !== null);
const dialogTitle = computed(() => (isEdit.value ? t("polls.editPoll") : t("polls.newPoll")));

const statusOptions = computed(() => [
  { value: "active", label: t("polls.statusActive") },
  { value: "draft", label: t("polls.statusDraft") },
  { value: "closed", label: t("polls.statusClosed") },
]);

const nonEmptyOptions = computed(() =>
  options.value.map((o) => ({ id: o.id, label: o.label.trim() })).filter((o) => o.label.length > 0),
);

const canSubmit = computed(
  () =>
    !props.saving &&
    question.value.trim().length > 0 &&
    nonEmptyOptions.value.length >= MIN_POLL_OPTIONS &&
    nonEmptyOptions.value.length <= MAX_POLL_OPTIONS,
);

function toLocalDatetimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

watch(
  () => [props.open, props.editing] as const,
  ([isOpen, editing]) => {
    if (!isOpen) return;
    question.value = editing?.question ?? "";
    slug.value = editing?.slug ?? "";
    entrySlug.value = editing?.entrySlug ?? "";
    allowMultiple.value = editing ? editing.allowMultiple : false;
    status.value = editing?.status ?? "active";
    expiresAtLocal.value = toLocalDatetimeInput(editing?.expiresAt ?? null);
    options.value =
      editing && editing.options.length >= MIN_POLL_OPTIONS
        ? editing.options.map((o) => ({ id: o.id, label: o.label }))
        : [{ label: "" }, { label: "" }];
  },
  { immediate: true },
);

function addOption(): void {
  if (options.value.length >= MAX_POLL_OPTIONS) return;
  options.value = [...options.value, { label: "" }];
}

function removeOption(idx: number): void {
  if (options.value.length <= MIN_POLL_OPTIONS) return;
  options.value = options.value.filter((_, i) => i !== idx);
}

function updateOptionLabel(idx: number, val: string): void {
  const next = [...options.value];
  const target = next[idx];
  if (target) {
    next[idx] = { ...target, label: val };
    options.value = next;
  }
}

function handleStatusSelect(val: string | number): void {
  if (val === "active" || val === "closed" || val === "draft") {
    status.value = val;
  }
}

function handleSubmit(): void {
  if (!canSubmit.value) return;
  const rawExpiry = expiresAtLocal.value.trim();
  const parsedExpiry = rawExpiry ? new Date(rawExpiry) : null;
  const expiresAt =
    parsedExpiry && !Number.isNaN(parsedExpiry.getTime()) ? parsedExpiry.toISOString() : null;

  emit("submit", {
    question: question.value.trim(),
    slug: slug.value.trim() || undefined,
    entrySlug: entrySlug.value.trim() || null,
    allowMultiple: allowMultiple.value,
    status: status.value,
    expiresAt,
    options: nonEmptyOptions.value,
  });
}
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="dialogTitle"
    @update:open="emit('update:open', $event)"
  >
    <form @submit.prevent="handleSubmit">
      <RinColumn :gap="3">
        <RinInput
          v-model="question"
          :label="t('polls.questionLabel')"
          :placeholder="t('polls.questionPlaceholder')"
          required
        />

        <RinColumn :gap="2">
          <RinRow align="center" justify="between">
            <span class="poll-dialog-label">{{ t("polls.optionsLabel") }}</span>
            <RinButton
              type="button"
              variant="ghost"
              size="sm"
              :disabled="options.length >= MAX_POLL_OPTIONS"
              @click="addOption"
            >
              <Plus :size="14" />
              <span>{{ t("polls.addOption") }}</span>
            </RinButton>
          </RinRow>

          <RinRow
            v-for="(opt, idx) in options"
            :key="opt.id ?? `new-${idx}`"
            :gap="2"
            align="center"
          >
            <div class="poll-opt-input">
              <RinInput
                :model-value="opt.label"
                :placeholder="t('polls.optionPlaceholder', { index: idx + 1 })"
                @update:model-value="updateOptionLabel(idx, $event)"
              />
            </div>
            <RinButton
              type="button"
              variant="ghost"
              size="sm"
              :disabled="options.length <= MIN_POLL_OPTIONS"
              :title="t('polls.removeOption')"
              :aria-label="t('polls.removeOption')"
              @click="removeOption(idx)"
            >
              <Trash2 :size="14" />
            </RinButton>
          </RinRow>
        </RinColumn>

        <RinInput
          v-model="entrySlug"
          :label="t('polls.entrySlugLabel')"
          :placeholder="t('polls.entrySlugPlaceholder')"
        />

        <RinInput
          v-model="slug"
          :label="t('polls.slugLabel')"
          :placeholder="t('polls.slugPlaceholder')"
        />

        <RinSelect
          :model-value="status"
          :label="t('polls.statusLabel')"
          :options="statusOptions"
          @update:model-value="handleStatusSelect"
        />

        <RinInput
          v-model="expiresAtLocal"
          type="datetime-local"
          :label="t('polls.expiresAtLabel')"
        />

        <RinCheckbox v-model="allowMultiple" :label="t('polls.allowMultipleLabel')" />

        <RinRow justify="end" :gap="2">
          <RinButton type="button" variant="secondary" @click="emit('update:open', false)">
            {{ t("polls.cancel") }}
          </RinButton>
          <RinButton type="submit" variant="primary" :loading="props.saving" :disabled="!canSubmit">
            {{ t("polls.save") }}
          </RinButton>
        </RinRow>
      </RinColumn>
    </form>
  </RinDialog>
</template>

<style scoped lang="less">
.poll-dialog-label {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--rin-text);
}

.poll-opt-input {
  flex: 1 1 auto;
  min-width: 0;
}
</style>
