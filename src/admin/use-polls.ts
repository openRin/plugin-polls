import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { confirmDialog, toast } from "@openrin/ui";
import { onMounted, ref } from "vue";
import {
  ADMIN_PAGE_SIZE,
  DEFAULT_POLLS_SETTINGS,
  type PollDTO,
  type PollStatus,
  type PollsSettings,
} from "../lib/types.ts";
import { type PollPayload, pollsApi } from "./api.ts";

export function usePollsAdmin() {
  const { t } = useAdminI18n();

  const items = ref<PollDTO[]>([]);
  const total = ref(0);
  const page = ref(1);
  const query = ref("");
  const statusFilter = ref<PollStatus | "">("");
  const loading = ref(false);
  const hasLoaded = ref(false);
  const busyIds = ref<Set<number>>(new Set());

  const dialogOpen = ref(false);
  const editingPoll = ref<PollDTO | null>(null);
  const saving = ref(false);

  const settings = ref<PollsSettings>({ ...DEFAULT_POLLS_SETTINGS });
  const settingsOpen = ref(false);
  const savingSettings = ref(false);

  async function loadSettings(): Promise<void> {
    try {
      const res = await pollsApi.getSettings();
      settings.value = { showPublicPage: res.settings.showPublicPage === true };
    } catch (err) {
      toastApiError(err, t("polls.settingsTitle"));
    }
  }

  function openSettings(): void {
    settingsOpen.value = true;
  }

  async function saveSettings(next: PollsSettings): Promise<void> {
    if (savingSettings.value) return;
    savingSettings.value = true;
    try {
      const res = await pollsApi.updateSettings(next);
      settings.value = { showPublicPage: res.settings.showPublicPage === true };
      toast.success(t("polls.saved"));
      settingsOpen.value = false;
    } catch (err) {
      toastApiError(err, t("polls.saveFailed"));
    } finally {
      savingSettings.value = false;
    }
  }

  async function loadPolls(targetPage = page.value): Promise<void> {
    loading.value = true;
    try {
      const res = await pollsApi.list({
        page: targetPage,
        pageSize: ADMIN_PAGE_SIZE,
        status: statusFilter.value,
        q: query.value,
      });
      items.value = res.items;
      total.value = res.total;
      page.value = res.page;
      hasLoaded.value = true;
    } catch (err) {
      toastApiError(err, t("polls.loading"));
    } finally {
      loading.value = false;
    }
  }

  function handleSearch(): void {
    void loadPolls(1);
  }

  function handleStatusChange(next: string | number): void {
    statusFilter.value = next === "active" || next === "closed" || next === "draft" ? next : "";
    void loadPolls(1);
  }

  function goToPage(nextPage: number): void {
    void loadPolls(nextPage);
  }

  function openCreate(): void {
    editingPoll.value = null;
    dialogOpen.value = true;
  }

  function openEdit(poll: PollDTO): void {
    editingPoll.value = poll;
    dialogOpen.value = true;
  }

  async function savePoll(payload: PollPayload): Promise<void> {
    if (saving.value) return;
    saving.value = true;
    try {
      if (editingPoll.value) {
        await pollsApi.update(editingPoll.value.id, payload);
      } else {
        await pollsApi.create(payload);
      }
      toast.success(t("polls.saved"));
      dialogOpen.value = false;
      await loadPolls(editingPoll.value ? page.value : 1);
    } catch (err) {
      toastApiError(err, t("polls.saveFailed"));
    } finally {
      saving.value = false;
    }
  }

  async function toggleStatus(poll: PollDTO): Promise<void> {
    if (busyIds.value.has(poll.id)) return;
    busyIds.value = new Set(busyIds.value).add(poll.id);
    try {
      if (poll.status === "closed") {
        await pollsApi.reopen(poll.id);
        toast.success(t("polls.reopened"));
      } else {
        await pollsApi.close(poll.id);
        toast.success(t("polls.closed"));
      }
      await loadPolls(page.value);
    } catch (err) {
      toastApiError(err, t("polls.saveFailed"));
    } finally {
      const next = new Set(busyIds.value);
      next.delete(poll.id);
      busyIds.value = next;
    }
  }

  async function removePoll(poll: PollDTO): Promise<void> {
    const confirmed = await confirmDialog({
      title: t("polls.deleteTitle"),
      description: t("polls.deleteConfirm", { question: poll.question }),
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await pollsApi.remove(poll.id);
      toast.success(t("polls.deleted"));
      const nextPage = items.value.length === 1 && page.value > 1 ? page.value - 1 : page.value;
      await loadPolls(nextPage);
    } catch (err) {
      toastApiError(err, t("polls.delete"));
    }
  }

  onMounted(() => {
    void Promise.all([loadPolls(1), loadSettings()]);
  });

  return {
    t,
    items,
    total,
    page,
    pageSize: ADMIN_PAGE_SIZE,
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
  };
}
