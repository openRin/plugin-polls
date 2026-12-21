import { apiRequest, mutateJson } from "@openrin/admin-runtime";
import type {
  PaginatedPollsResult,
  PollDTO,
  PollOptionInput,
  PollStatus,
  PollsSettings,
} from "../lib/types.ts";

const BASE = "/api/v1/admin/polls";

export interface PollPayload {
  question: string;
  slug?: string;
  entrySlug?: string | null;
  allowMultiple: boolean;
  status: PollStatus;
  expiresAt?: string | null;
  options: PollOptionInput[];
}

export const pollsApi = {
  list(params: {
    page: number;
    pageSize: number;
    status?: PollStatus | "";
    q?: string;
  }): Promise<PaginatedPollsResult> {
    const qs = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });
    if (params.status) qs.set("status", params.status);
    if (params.q?.trim()) qs.set("q", params.q.trim());
    return apiRequest<PaginatedPollsResult>(`${BASE}?${qs.toString()}`, { method: "GET" });
  },

  create(payload: PollPayload): Promise<{ item: PollDTO }> {
    return mutateJson<{ item: PollDTO }>("POST", BASE, payload);
  },

  update(id: number, payload: Partial<PollPayload>): Promise<{ item: PollDTO }> {
    return mutateJson<{ item: PollDTO }>("PUT", `${BASE}/${id}`, payload);
  },

  close(id: number): Promise<{ item: PollDTO }> {
    return apiRequest<{ item: PollDTO }>(`${BASE}/${id}/close`, { method: "POST" });
  },

  reopen(id: number): Promise<{ item: PollDTO }> {
    return apiRequest<{ item: PollDTO }>(`${BASE}/${id}/reopen`, { method: "POST" });
  },

  remove(id: number): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>(`${BASE}/${id}`, { method: "DELETE" });
  },

  getSettings(): Promise<{ settings: PollsSettings }> {
    return apiRequest<{ settings: PollsSettings }>(`${BASE}/settings`, { method: "GET" });
  },

  updateSettings(payload: PollsSettings): Promise<{ settings: PollsSettings }> {
    return mutateJson<{ settings: PollsSettings }>("PUT", `${BASE}/settings`, payload);
  },
};
