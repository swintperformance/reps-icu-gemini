import { supabase } from "@/integrations/supabase/client";
import { friendlySupabaseError } from "./supabase-errors";
import type { DirectMessage, MessageThread } from "./messaging";

// Untyped PostgREST handle matching src/lib/supabase-data.ts for live tables newer than types.ts.
function restTable(name: string) {
  return (supabase as unknown as { from: (table: string) => ReturnType<typeof supabase.from> }).from(
    name,
  );
}

function asThreadRow(row: unknown): MessageThread {
  const r = row as Record<string, unknown>;
  return {
    id: String(r["id"] ?? ""),
    coach_id: String(r["coach_id"] ?? ""),
    athlete_id: String(r["athlete_id"] ?? ""),
    last_message_at: r["last_message_at"] ? String(r["last_message_at"]) : null,
    created_at: String(r["created_at"] ?? new Date().toISOString()),
  };
}

function asMessageRow(row: unknown): DirectMessage {
  const r = row as Record<string, unknown>;
  return {
    id: String(r["id"] ?? ""),
    thread_id: String(r["thread_id"] ?? ""),
    sender_id: String(r["sender_id"] ?? ""),
    body: String(r["body"] ?? ""),
    read_at: r["read_at"] ? String(r["read_at"]) : null,
    created_at: String(r["created_at"] ?? new Date().toISOString()),
  };
}

export async function fetchMessageThreads(userId: string): Promise<{
  threads: MessageThread[];
  error: string | null;
}> {
  const { data, error } = await restTable("message_threads")
    .select("id, coach_id, athlete_id, last_message_at, created_at")
    .or(`coach_id.eq.${userId},athlete_id.eq.${userId}`)
    .order("last_message_at", { ascending: false, nullsFirst: false });

  if (error) {
    return { threads: [], error: friendlySupabaseError("load conversations", error) };
  }
  return {
    threads: (data ?? []).map(asThreadRow),
    error: null,
  };
}

export async function fetchMessagesForThreads(threadIds: string[]): Promise<{
  messages: DirectMessage[];
  error: string | null;
}> {
  if (threadIds.length === 0) return { messages: [], error: null };
  const { data, error } = await restTable("messages")
    .select("id, thread_id, sender_id, body, read_at, created_at")
    .in("thread_id", threadIds)
    .order("created_at", { ascending: true });

  if (error) {
    return { messages: [], error: friendlySupabaseError("load messages", error) };
  }
  return {
    messages: (data ?? []).map(asMessageRow),
    error: null,
  };
}

export async function fetchMessagesForThread(threadId: string): Promise<{
  messages: DirectMessage[];
  error: string | null;
}> {
  const { data, error } = await restTable("messages")
    .select("id, thread_id, sender_id, body, read_at, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });

  if (error) {
    return { messages: [], error: friendlySupabaseError("load conversation history", error) };
  }
  return {
    messages: (data ?? []).map(asMessageRow),
    error: null,
  };
}

export async function getOrCreateMessageThread(params: {
  coachId: string;
  athleteId: string;
}): Promise<{ thread: MessageThread | null; error: string | null }> {
  const { coachId, athleteId } = params;
  const existing = await restTable("message_threads")
    .select("id, coach_id, athlete_id, last_message_at, created_at")
    .eq("coach_id", coachId)
    .eq("athlete_id", athleteId)
    .maybeSingle();

  if (existing.error && existing.error.code !== "PGRST116") {
    return { thread: null, error: friendlySupabaseError("open conversation", existing.error) };
  }
  if (existing.data) {
    return { thread: asThreadRow(existing.data), error: null };
  }

  const created = await restTable("message_threads")
    .insert({
      coach_id: coachId,
      athlete_id: athleteId,
      last_message_at: new Date().toISOString(),
    } as never)
    .select("id, coach_id, athlete_id, last_message_at, created_at")
    .single();

  if (created.error || !created.data) {
    return {
      thread: null,
      error: friendlySupabaseError("start conversation", created.error),
    };
  }
  return { thread: asThreadRow(created.data), error: null };
}

export async function sendDirectMessage(params: {
  threadId: string;
  senderId: string;
  body: string;
}): Promise<{ message: DirectMessage | null; error: string | null }> {
  const trimmed = params.body.trim();
  if (!trimmed) return { message: null, error: "Message cannot be empty." };

  const inserted = await restTable("messages")
    .insert({
      thread_id: params.threadId,
      sender_id: params.senderId,
      body: trimmed,
    } as never)
    .select("id, thread_id, sender_id, body, read_at, created_at")
    .single();

  if (inserted.error || !inserted.data) {
    return {
      message: null,
      error: friendlySupabaseError("send message", inserted.error),
    };
  }

  const message = asMessageRow(inserted.data);

  // Keep thread ordering synced via message_threads.last_message_at.
  await restTable("message_threads")
    .update({ last_message_at: message.created_at } as never)
    .eq("id", params.threadId);

  return { message, error: null };
}

export async function markThreadMessagesRead(params: {
  threadId: string;
  currentUserId: string;
}): Promise<{ error: string | null }> {
  const nowIso = new Date().toISOString();
  const { error } = await restTable("messages")
    .update({ read_at: nowIso } as never)
    .eq("thread_id", params.threadId)
    .neq("sender_id", params.currentUserId)
    .is("read_at", null);

  if (error) {
    return { error: friendlySupabaseError("mark messages as read", error) };
  }
  return { error: null };
}

export async function fetchUnreadMessageCount(userId: string): Promise<number> {
  try {
    const { threads, error } = await fetchMessageThreads(userId);
    if (error || threads.length === 0) return 0;
    const threadIds = threads.map((t) => t.id);
    const { count, error: countErr } = await restTable("messages")
      .select("id", { count: "exact", head: true })
      .in("thread_id", threadIds)
      .neq("sender_id", userId)
      .is("read_at", null);
    if (countErr) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export function subscribeToMessagesRealtime(
  onInsert: (message: DirectMessage) => void,
): () => void {
  const client = supabase as unknown as {
    channel?: (name: string) => {
      on: (
        event: string,
        filter: Record<string, string>,
        cb: (payload: { new?: unknown }) => void,
      ) => unknown;
      subscribe: () => unknown;
    };
    removeChannel?: (ch: unknown) => unknown;
  };
  if (typeof client.channel !== "function") {
    return () => undefined;
  }

  const channel = client.channel(`reps-messages-${Math.random().toString(36).slice(2, 8)}`);
  channel.on(
    "postgres_changes",
    { event: "INSERT", schema: "public", table: "messages" },
    (payload) => {
      if (payload?.new) {
        onInsert(asMessageRow(payload.new));
      }
    },
  );
  channel.subscribe();

  return () => {
    try {
      client.removeChannel?.(channel);
    } catch {
      // Safe cleanup ignore in torn-down/mocked environments.
    }
  };
}
