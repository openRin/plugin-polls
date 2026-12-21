<script setup lang="ts">
import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, toast } from "@openrin/ui";
import { BarChart3 } from "lucide-vue-next";
import { defineAsyncComponent, ref } from "vue";
import type { PollDTO } from "../lib/types.ts";
import { type PollPayload, pollsApi } from "./api.ts";

const PollInsertDialog = defineAsyncComponent(() => import("./PollInsertDialog.vue"));
const PollEditorDialog = defineAsyncComponent(() => import("./PollEditorDialog.vue"));

const props = defineProps<{
  insertBlock?: (md: string) => void;
  insertSnippet?: (before: string, after?: string) => void;
  entrySlug?: string;
  entryId?: number | null;
  locale?: string;
}>();

const { t } = useAdminI18n();

const pickerOpen = ref(false);
const createOpen = ref(false);
const saving = ref(false);

function insertShortcode(slug: string): void {
  const token = `[[poll:${slug}]]`;
  if (typeof props.insertBlock === "function") {
    props.insertBlock(token);
  } else if (typeof props.insertSnippet === "function") {
    props.insertSnippet(`\n\n${token}\n\n`);
  }
  toast.success(t("polls.insertedToast"));
}

function openPicker(): void {
  createOpen.value = false;
  pickerOpen.value = true;
}

function switchToCreate(): void {
  pickerOpen.value = false;
  createOpen.value = true;
}

function handleSelect(poll: PollDTO): void {
  pickerOpen.value = false;
  insertShortcode(poll.slug);
}

async function handleCreate(payload: PollPayload): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  try {
    const res = await pollsApi.create(payload);
    createOpen.value = false;
    insertShortcode(res.item.slug);
  } catch (err) {
    toastApiError(err, t("polls.saveFailed"));
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <RinButton
    type="button"
    variant="ghost"
    size="sm"
    :title="t('polls.insertIntoEntry')"
    :aria-label="t('polls.insertIntoEntry')"
    @click="openPicker"
  >
    <BarChart3 :size="15" />
  </RinButton>

  <PollInsertDialog
    v-if="pickerOpen"
    v-model:open="pickerOpen"
    @select="handleSelect"
    @create="switchToCreate"
  />

  <PollEditorDialog
    v-if="createOpen"
    v-model:open="createOpen"
    :editing="null"
    :saving="saving"
    @submit="handleCreate"
  />
</template>
