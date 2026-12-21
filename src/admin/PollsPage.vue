<script setup lang="ts">
import { useTopbarPublicLink } from "@openrin/admin-runtime";
import { AdminListState, AdminPagination } from "@openrin/admin-ui";
import { RinButton, RinColumn, RinInput, RinRow, RinSelect } from "@openrin/ui";
import { Plus, Settings2 } from "lucide-vue-next";
import { computed, defineAsyncComponent } from "vue";
import PollRow from "./PollRow.vue";
import { usePollsAdmin } from "./use-polls.ts";

const PollEditorDialog = defineAsyncComponent(() => import("./PollEditorDialog.vue"));
const PollSettingsDialog = defineAsyncComponent(() => import("./PollSettingsDialog.vue"));

const {
  t,
  items,
  total,
  page,
  pageSize,
  query,
  statusFilter,
  loading,
  hasLoaded,
  busyIds,
  dialogOpen,
  editingPoll,
  saving,
  settings,
  settingsOpen,
  savingSettings,
  handleSearch,
  handleStatusChange,
  goToPage,
  openCreate,
  openEdit,
  openSettings,
  saveSettings,
  savePoll,
  toggleStatus,
  removePoll,
} = usePollsAdmin();

const statusOptions = computed(() => [
  { value: "", label: t("polls.statusAll") },
  { value: "active", label: t("polls.statusActive") },
  { value: "closed", label: t("polls.statusClosed") },
  { value: "draft", label: t("polls.statusDraft") },
]);

useTopbarPublicLink(() =>
  settings.value.showPublicPage
    ? {
        href: "/polls",
        label: t("polls.visitPage"),
        title: t("polls.visitPage"),
        icon: "external-link",
      }
    : null,
);
</script>

<template>
  <RinColumn :gap="4">
    <RinRow :gap="3" align="center" justify="between" wrap>
      <RinRow :gap="2" align="center" wrap class="polls-filters">
        <form class="polls-search-form" @submit.prevent="handleSearch">
          <RinInput
            v-model="query"
            type="search"
            :placeholder="t('polls.searchPlaceholder')"
            :aria-label="t('polls.searchPlaceholder')"
            @update:model-value="handleSearch"
          />
        </form>
        <div class="polls-status-select">
          <RinSelect
            :model-value="statusFilter"
            :options="statusOptions"
            @update:model-value="handleStatusChange"
          />
        </div>
      </RinRow>

      <RinRow :gap="2" align="center" class="polls-toolbar-actions">
        <RinButton variant="secondary" size="sm" @click="openSettings">
          <Settings2 :size="14" />
          <span>{{ t("polls.settings") }}</span>
        </RinButton>
        <RinButton variant="primary" size="sm" @click="openCreate">
          <Plus :size="14" />
          <span>{{ t("polls.newPoll") }}</span>
        </RinButton>
      </RinRow>
    </RinRow>

    <AdminListState
      :loading="loading"
      :has-loaded="hasLoaded"
      :empty="items.length === 0"
      :loading-text="t('polls.loading')"
      :empty-title="t('polls.emptyTitle')"
      :empty-description="t('polls.emptyDesc')"
      layout="list-card"
    >
      <PollRow
        v-for="poll in items"
        :key="poll.id"
        :poll="poll"
        :busy="busyIds.has(poll.id)"
        @toggle-status="toggleStatus"
        @edit="openEdit"
        @delete="removePoll"
      />
    </AdminListState>

    <AdminPagination
      :page="page"
      :page-size="pageSize"
      :total="total"
      :loading="loading"
      @change="goToPage"
    />

    <PollEditorDialog
      v-if="dialogOpen"
      v-model:open="dialogOpen"
      :editing="editingPoll"
      :saving="saving"
      @submit="savePoll"
    />

    <PollSettingsDialog
      v-if="settingsOpen"
      v-model:open="settingsOpen"
      :settings="settings"
      :saving="savingSettings"
      @save="saveSettings"
    />
  </RinColumn>
</template>

<style scoped lang="less">
.polls-filters {
  flex: 1 1 18rem;
  min-width: 0;
}

.polls-search-form {
  flex: 1 1 13rem;
  max-width: 18rem;
  min-width: 0;
}

.polls-status-select {
  width: 9.5rem;
  flex-shrink: 0;
}

.polls-toolbar-actions {
  flex-shrink: 0;
}
</style>
