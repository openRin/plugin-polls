<script setup lang="ts">
import { useTopbarPublicLink } from "@openrin/admin-runtime";
import { AdminListState, AdminPagination } from "@openrin/admin-ui";
import { RinButton, RinColumn, RinInput, RinRow, RinSelect } from "@openrin/ui";
import { Plus } from "lucide-vue-next";
import { computed, defineAsyncComponent } from "vue";
import PollRow from "./PollRow.vue";
import { usePollsAdmin } from "./use-polls.ts";

const PollEditorDialog = defineAsyncComponent(() => import("./PollEditorDialog.vue"));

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
  handleSearch,
  handleStatusChange,
  goToPage,
  openCreate,
  openEdit,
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

useTopbarPublicLink(() => ({
  href: "/polls",
  label: t("polls.visitPage"),
  title: t("polls.visitPage"),
  icon: "external-link",
}));
</script>

<template>
  <RinColumn :gap="4">
    <RinRow :gap="3" align="center" justify="between" wrap>
      <RinRow :gap="2" align="center" wrap class="polls-filters">
        <form class="polls-search-form" @submit.prevent="handleSearch">
          <RinInput
            v-model="query"
            :placeholder="t('polls.searchPlaceholder')"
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

      <RinButton variant="primary" size="sm" @click="openCreate">
        <Plus :size="14" />
        <span>{{ t("polls.newPoll") }}</span>
      </RinButton>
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
</style>
