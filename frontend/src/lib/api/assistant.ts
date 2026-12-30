import { api } from "./client";

export interface AssistantStatus {
  available: boolean;
  provider: string | null;
  model: string | null;
  dailyLimit: number;
  usedToday: number;
  historyDays: number;
}
export type AssistantRole = "user" | "assistant" | "notice";
export interface AssistantMessage {
  id: string;
  role: AssistantRole;
  content: string;
  provider: string | null;
  model: string | null;
  removed: string[];
  createdAt: string;
}
export interface AssistantConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}
export interface AssistantConversation extends AssistantConversationSummary {
  messages: AssistantMessage[];
}
export interface AskResult {
  conversationId: string;
  question: AssistantMessage;
  answer: AssistantMessage;
  removed: string[];
}

export const assistantApi = {
  status: () => api.get<AssistantStatus>("/assistant/status"),
  conversations: () => api.get<AssistantConversationSummary[]>("/assistant/conversations"),
  conversation: (id: string) => api.get<AssistantConversation>(`/assistant/conversations/${id}`),
  ask: (body: { conversationId?: string; content: string; shareAccountData: boolean }) => api.post<AskResult>("/assistant/messages", body),
  remove: (id: string) => api.del<{ deleted: true }>(`/assistant/conversations/${id}`),
  removeAll: () => api.del<{ deleted: number }>("/assistant/conversations"),
};
