<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, RinCheckbox, RinColumn, RinDialog, RinRow } from "@openrin/ui";
import { ref, watch } from "vue";
import type { PollsSettings } from "../lib/types.ts";

const props = defineProps<{
  open: boolean;
  settings: PollsSettings;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  save: [settings: PollsSettings];
}>();

const { t } = useAdminI18n();
const showPublicPage = ref(false);

watch(
  () => [props.open, props.settings.showPublicPage] as const,
  ([isOpen, value]) => {
    if (!isOpen) return;
    showPublicPage.value = value === true;
  },
  { immediate: true },
);

function handleSubmit(): void {
  if (props.saving) return;
  emit("save", { showPublicPage: showPublicPage.value });
}
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="t('polls.settingsTitle')"
    @update:open="emit('update:open', $event)"
  >
    <form @submit.prevent="handleSubmit">
      <RinColumn :gap="3">
        <RinColumn :gap="2">
          <RinCheckbox v-model="showPublicPage" :label="t('polls.showPublicPageLabel')" />
          <p class="poll-settings-hint">{{ t("polls.showPublicPageHint") }}</p>
        </RinColumn>

        <RinRow justify="end" :gap="2">
          <RinButton type="button" variant="secondary" @click="emit('update:open', false)">
            {{ t("polls.cancel") }}
          </RinButton>
          <RinButton type="submit" variant="primary" :loading="props.saving">
            {{ t("polls.save") }}
          </RinButton>
        </RinRow>
      </RinColumn>
    </form>
  </RinDialog>
</template>

<style scoped lang="less">
.poll-settings-hint {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: var(--rin-text-muted);
}
</style>
