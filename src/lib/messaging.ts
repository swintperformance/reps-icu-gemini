import type { Athlete } from "./training";

export interface MessageThread {
  id: string;
  coach_id: string;
  athlete_id: string;
  last_message_at: string | null;
  created_at: string;
}

export interface DirectMessage {
  id: string;
  thread_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
  optimistic?: boolean;
  failed?: boolean;
}

export interface MessageThreadSummary {
  thread: MessageThread;
  athleteId: string;
  athleteName: string;
  athleteInitials: string;
  athleteColor: Athlete["color"];
  lastMessageBody: string;
  lastMessageAt: string;
  lastMessageSenderId: string | null;
  unreadCount: number;
}

function safeTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function buildThreadSummaries(params: {
  threads: MessageThread[];
  messages: DirectMessage[];
  athletes: Athlete[];
  currentUserId: string;
}): MessageThreadSummary[] {
  const { threads, messages, athletes, currentUserId } = params;
  const athleteById = new Map(athletes.map((a) => [a.id, a]));
  const messagesByThread = new Map<string, DirectMessage[]>();

  for (const msg of messages) {
    const list = messagesByThread.get(msg.thread_id);
    if (list) list.push(msg);
    else messagesByThread.set(msg.thread_id, [msg]);
  }

  const summaries: MessageThreadSummary[] = threads.map((thread) => {
    const counterpartId =
      thread.coach_id === currentUserId ? thread.athlete_id : thread.coach_id;
    const athlete = athleteById.get(counterpartId) ?? athleteById.get(thread.athlete_id);
    const threadMsgs = (messagesByThread.get(thread.id) ?? []).slice().sort(
      (a, b) => safeTimeMs(a.created_at) - safeTimeMs(b.created_at),
    );
    const latest = threadMsgs.at(-1) ?? null;
    const unreadCount = threadMsgs.filter(
      (m) => m.sender_id !== currentUserId && !m.read_at && !m.optimistic,
    ).length;
    const lastMessageAt =
      latest?.created_at && safeTimeMs(latest.created_at) >= safeTimeMs(thread.last_message_at)
        ? latest.created_at
        : (thread.last_message_at ?? thread.created_at);

    return {
      thread,
      athleteId: counterpartId,
      athleteName: athlete?.name ?? "Athlete",
      athleteInitials: athlete?.initials ?? "AT",
      athleteColor: athlete?.color ?? "mint",
      lastMessageBody: latest?.body ?? "",
      lastMessageAt,
      lastMessageSenderId: latest?.sender_id ?? null,
      unreadCount,
    };
  });

  return summaries.sort((a, b) => safeTimeMs(b.lastMessageAt) - safeTimeMs(a.lastMessageAt));
}

export function totalUnreadCount(summaries: MessageThreadSummary[]): number {
  return summaries.reduce((sum, s) => sum + s.unreadCount, 0);
}

export function filterThreadSummaries(
  summaries: MessageThreadSummary[],
  query: string,
): MessageThreadSummary[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return summaries;
  return summaries.filter(
    (s) =>
      s.athleteName.toLowerCase().includes(clean) ||
      s.lastMessageBody.toLowerCase().includes(clean),
  );
}

export function filterLinkableAthletes(
  athletes: Athlete[],
  currentUserId: string | null,
  query: string,
): Athlete[] {
  const clean = query.trim().toLowerCase();
  return athletes
    .filter((a) => !currentUserId || a.id !== currentUserId)
    .filter(
      (a) =>
        !clean ||
        a.name.toLowerCase().includes(clean) ||
        a.sport.toLowerCase().includes(clean),
    );
}

export function mergeIncomingMessage(
  existing: DirectMessage[],
  incoming: DirectMessage,
): DirectMessage[] {
  if (existing.some((m) => m.id === incoming.id)) {
    return existing.map((m) => (m.id === incoming.id ? { ...incoming, optimistic: false } : m));
  }
  const optimisticMatchIdx = existing.findIndex(
    (m) =>
      m.optimistic &&
      m.thread_id === incoming.thread_id &&
      m.sender_id === incoming.sender_id &&
      m.body === incoming.body,
  );
  if (optimisticMatchIdx >= 0) {
    const next = existing.slice();
    next[optimisticMatchIdx] = { ...incoming, optimistic: false };
    return next;
  }
  return [...existing, incoming].sort(
    (a, b) => safeTimeMs(a.created_at) - safeTimeMs(b.created_at),
  );
}

export function formatMessageTimestamp(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const date = new Date(ms);
  const now = new Date(nowMs);
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  const diffDays = Math.floor((nowMs - ms) / 86_400_000);
  if (diffDays >= 0 && diffDays < 7) {
    return date.toLocaleDateString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}
