import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildThreadSummaries,
  filterLinkableAthletes,
  filterThreadSummaries,
  formatMessageTimestamp,
  mergeIncomingMessage,
  type DirectMessage,
  type MessageThread,
} from "@/lib/messaging";
import {
  fetchMessageThreads,
  fetchMessagesForThreads,
  getOrCreateMessageThread,
  markThreadMessagesRead,
  sendDirectMessage,
  subscribeToMessagesRealtime,
} from "@/lib/supabase-messages";
import type { Athlete } from "@/lib/training";

interface MessagingDashboardProps {
  currentUserId: string | null;
  athletes: Athlete[];
  initialAthleteId?: string | null;
  onUnreadCountChange?: (count: number) => void;
  onNotice?: (message: string, tone?: "success" | "error") => void;
}

export function MessagingDashboard({
  currentUserId,
  athletes,
  initialAthleteId = null,
  onUnreadCountChange,
  onNotice,
}: MessagingDashboardProps) {
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const initialAthleteHandledRef = useRef<string | null>(null);

  const loadConversations = useCallback(
    async (silent = false) => {
      if (!currentUserId) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);
      try {
        const threadRes = await fetchMessageThreads(currentUserId);
        if (threadRes.error) {
          setLoadError(threadRes.error);
          return;
        }
        setThreads(threadRes.threads);
        const ids = threadRes.threads.map((t) => t.id);
        const msgRes = await fetchMessagesForThreads(ids);
        if (msgRes.error) {
          setLoadError(msgRes.error);
          return;
        }
        setMessages(msgRes.messages);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentUserId],
  );

  useEffect(() => {
    void loadConversations(false);
  }, [loadConversations]);

  // Realtime INSERT subscription on messages table (with manual refresh button fallback).
  useEffect(() => {
    if (!currentUserId) return;
    const unsubscribe = subscribeToMessagesRealtime((incoming) => {
      setMessages((prev) => mergeIncomingMessage(prev, incoming));
      setThreads((prev) => {
        const idx = prev.findIndex((t) => t.id === incoming.thread_id);
        if (idx === -1) {
          // New thread started externally — refresh list cleanly.
          void loadConversations(true);
          return prev;
        }
        const next = prev.slice();
        next[idx] = { ...next[idx]!, last_message_at: incoming.created_at };
        return next;
      });
    });
    return unsubscribe;
  }, [currentUserId, loadConversations]);

  const summaries = useMemo(() => {
    if (!currentUserId) return [];
    return buildThreadSummaries({
      threads,
      messages,
      athletes,
      currentUserId,
    });
  }, [threads, messages, athletes, currentUserId]);

  useEffect(() => {
    if (!onUnreadCountChange) return;
    const total = summaries.reduce((sum, s) => sum + s.unreadCount, 0);
    onUnreadCountChange(total);
  }, [summaries, onUnreadCountChange]);

  const filteredSummaries = useMemo(
    () => filterThreadSummaries(summaries, searchQuery),
    [summaries, searchQuery],
  );

  const linkableAthletes = useMemo(
    () => filterLinkableAthletes(athletes, currentUserId, pickerQuery),
    [athletes, currentUserId, pickerQuery],
  );

  const activeSummary = useMemo(
    () => summaries.find((s) => s.thread.id === selectedThreadId) ?? null,
    [summaries, selectedThreadId],
  );

  const activeMessages = useMemo(() => {
    if (!selectedThreadId) return [];
    return messages
      .filter((m) => m.thread_id === selectedThreadId)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  }, [messages, selectedThreadId]);

  const openThreadWithAthlete = useCallback(
    async (athleteId: string) => {
      if (!currentUserId) return;
      const existing = threads.find(
        (t) =>
          (t.coach_id === currentUserId && t.athlete_id === athleteId) ||
          (t.athlete_id === currentUserId && t.coach_id === athleteId),
      );
      if (existing) {
        setSelectedThreadId(existing.id);
        setPickerOpen(false);
        setPickerQuery("");
        setMobileShowThread(true);
        return;
      }
      const res = await getOrCreateMessageThread({
        coachId: currentUserId,
        athleteId,
      });
      if (res.error || !res.thread) {
        onNotice?.(res.error ?? "Unable to start conversation.", "error");
        return;
      }
      setThreads((prev) =>
        prev.some((t) => t.id === res.thread!.id) ? prev : [res.thread!, ...prev],
      );
      setSelectedThreadId(res.thread.id);
      setPickerOpen(false);
      setPickerQuery("");
      setMobileShowThread(true);
    },
    [currentUserId, threads, onNotice],
  );

  // Deep-link support from athlete cards/profiles (/messages?athlete=<id>).
  useEffect(() => {
    if (!initialAthleteId || !currentUserId) return;
    if (initialAthleteHandledRef.current === initialAthleteId) return;
    if (loading) return;
    initialAthleteHandledRef.current = initialAthleteId;
    void openThreadWithAthlete(initialAthleteId);
  }, [initialAthleteId, currentUserId, loading, openThreadWithAthlete]);

  // Mark incoming unread messages as read when a conversation is open.
  useEffect(() => {
    if (!selectedThreadId || !currentUserId) return;
    const hasUnread = messages.some(
      (m) =>
        m.thread_id === selectedThreadId &&
        m.sender_id !== currentUserId &&
        !m.read_at &&
        !m.optimistic,
    );
    if (!hasUnread) return;
    const readIso = new Date().toISOString();
    setMessages((prev) =>
      prev.map((m) =>
        m.thread_id === selectedThreadId && m.sender_id !== currentUserId && !m.read_at
          ? { ...m, read_at: readIso }
          : m,
      ),
    );
    void markThreadMessagesRead({ threadId: selectedThreadId, currentUserId });
  }, [selectedThreadId, currentUserId, messages]);

  // Auto-scroll to newest message on thread open or new message.
  useEffect(() => {
    if (typeof threadEndRef.current?.scrollIntoView === "function") {
      threadEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [selectedThreadId, activeMessages.length]);

  const handleSend = async () => {
    if (!selectedThreadId || !currentUserId) return;
    const text = draft.trim();
    if (!text || sending) return;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimisticCreatedAt = new Date().toISOString();
    const optimisticMsg: DirectMessage = {
      id: tempId,
      thread_id: selectedThreadId,
      sender_id: currentUserId,
      body: text,
      read_at: null,
      created_at: optimisticCreatedAt,
      optimistic: true,
    };

    setDraft("");
    setSending(true);
    setMessages((prev) => [...prev, optimisticMsg]);
    setThreads((prev) =>
      prev.map((t) =>
        t.id === selectedThreadId ? { ...t, last_message_at: optimisticCreatedAt } : t,
      ),
    );

    const res = await sendDirectMessage({
      threadId: selectedThreadId,
      senderId: currentUserId,
      body: text,
    });
    setSending(false);

    if (res.error || !res.message) {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, failed: true } : m)));
      onNotice?.(res.error ?? "Failed to send message.", "error");
      return;
    }

    setMessages((prev) => mergeIncomingMessage(prev, res.message!));
    setThreads((prev) =>
      prev.map((t) =>
        t.id === selectedThreadId ? { ...t, last_message_at: res.message!.created_at } : t,
      ),
    );
  };

  if (!currentUserId) {
    return (
      <div className="empty-state">
        <MessageSquarePlus />
        <h3>Sign in to message athletes</h3>
        <p className="text-xs text-muted-foreground">
          Connect your coaching account to send and receive real-time messages.
        </p>
      </div>
    );
  }

  return (
    <section
      className={`msg-shell ${mobileShowThread ? "is-thread-open" : ""}`}
      data-testid="messaging-dashboard"
      aria-label="Messaging dashboard"
    >
      {/* Left Pane: Thread List */}
      <aside className="msg-sidebar" aria-label="Conversations">
        <div className="msg-sidebar-head">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-bold truncate">Conversations</h2>
            {summaries.reduce((sum, s) => sum + s.unreadCount, 0) > 0 && (
              <span className="msg-unread-badge tabular-nums">
                {summaries.reduce((sum, s) => sum + s.unreadCount, 0)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              title="Refresh messages"
              aria-label="Refresh messages"
              disabled={refreshing}
              onClick={() => void loadConversations(true)}
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : undefined} />
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 px-2.5 text-xs"
              data-testid="new-message-btn"
              onClick={() => setPickerOpen((open) => !open)}
            >
              {pickerOpen ? <X size={13} /> : <MessageSquarePlus size={13} />}
              {pickerOpen ? "Close" : "New Message"}
            </Button>
          </div>
        </div>

        {pickerOpen && (
          <div className="msg-picker" data-testid="new-message-picker">
            <label className="msg-search">
              <Search size={13} />
              <input
                type="text"
                placeholder="Pick a linked athlete…"
                aria-label="Search linked athletes"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                autoFocus
              />
            </label>
            <ul className="msg-picker-list" role="listbox" aria-label="Linked athletes">
              {linkableAthletes.length === 0 ? (
                <li className="text-xs text-muted-foreground px-2 py-3 text-center">
                  No linked athletes found.
                </li>
              ) : (
                linkableAthletes.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      role="option"
                      className="msg-picker-item"
                      onClick={() => void openThreadWithAthlete(a.id)}
                    >
                      <span className={`avatar ${a.color}`}>{a.initials}</span>
                      <span className="min-w-0 flex-1 text-left">
                        <strong className="block truncate text-xs">{a.name}</strong>
                        <small className="block truncate text-[10px] text-muted-foreground">
                          {a.sport}
                        </small>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        )}

        <div className="msg-search-wrap">
          <label className="msg-search">
            <Search size={13} />
            <input
              type="text"
              placeholder="Search threads…"
              aria-label="Search conversations"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </label>
        </div>

        {loadError && (
          <div role="alert" className="msg-error-banner">
            <span>{loadError}</span>
            <button
              type="button"
              className="underline font-semibold"
              onClick={() => void loadConversations(false)}
            >
              Retry
            </button>
          </div>
        )}

        <div className="msg-thread-list" role="list">
          {loading && summaries.length === 0 ? (
            <p className="text-xs text-muted-foreground p-4 text-center">Loading threads…</p>
          ) : filteredSummaries.length === 0 ? (
            <div className="text-xs text-muted-foreground p-5 text-center space-y-2">
              <p>No conversations yet.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPickerOpen(true)}
              >
                Start a message
              </Button>
            </div>
          ) : (
            filteredSummaries.map((s) => {
              const isSelected = s.thread.id === selectedThreadId;
              return (
                <button
                  key={s.thread.id}
                  type="button"
                  data-testid={`thread-item-${s.thread.id}`}
                  className={`msg-thread-row ${isSelected ? "is-active" : ""} ${s.unreadCount > 0 ? "has-unread" : ""}`}
                  onClick={() => {
                    setSelectedThreadId(s.thread.id);
                    setMobileShowThread(true);
                  }}
                >
                  <span className={`avatar ${s.athleteColor}`}>{s.athleteInitials}</span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="flex items-center justify-between gap-2">
                      <strong className="truncate text-xs">{s.athleteName}</strong>
                      <small className="text-[10px] text-muted-foreground shrink-0 tabular-nums">
                        {formatMessageTimestamp(s.lastMessageAt)}
                      </small>
                    </span>
                    <span className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="truncate text-[11px] text-muted-foreground">
                        {s.lastMessageBody || "No messages yet"}
                      </span>
                      {s.unreadCount > 0 && (
                        <span
                          className="msg-unread-badge tabular-nums shrink-0"
                          aria-label={`${s.unreadCount} unread`}
                        >
                          {s.unreadCount}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Pane: Active Conversation */}
      <div className="msg-pane" aria-label="Conversation history">
        {!activeSummary ? (
          <div className="msg-empty">
            <MessageSquarePlus size={28} className="text-muted-foreground" />
            <h3 className="text-sm font-bold">Select a conversation</h3>
            <p className="text-xs text-muted-foreground max-w-xs">
              Pick a thread on the left or click New Message to text one of your linked athletes.
            </p>
          </div>
        ) : (
          <>
            <header className="msg-pane-head">
              <div className="flex items-center gap-2.5 min-w-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="msg-back-btn h-8 w-8"
                  aria-label="Back to conversations"
                  onClick={() => setMobileShowThread(false)}
                >
                  <ArrowLeft size={16} />
                </Button>
                <span className={`avatar ${activeSummary.athleteColor}`}>
                  {activeSummary.athleteInitials}
                </span>
                <div className="min-w-0">
                  <strong className="block truncate text-sm">{activeSummary.athleteName}</strong>
                  <small className="block text-[10px] text-muted-foreground">
                    1-on-1 direct thread · Realtime enabled
                  </small>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Refresh active conversation"
                onClick={() => void loadConversations(true)}
              >
                <RefreshCw size={14} className={refreshing ? "animate-spin" : undefined} />
              </Button>
            </header>

            <div className="msg-history" data-testid="message-history">
              {activeMessages.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center my-auto py-8">
                  Send your first message to {activeSummary.athleteName}.
                </p>
              ) : (
                activeMessages.map((m) => {
                  const mine = m.sender_id === currentUserId;
                  return (
                    <div
                      key={m.id}
                      data-testid="message-bubble"
                      className={`msg-bubble-row ${mine ? "is-mine" : "is-theirs"}`}
                    >
                      <div
                        className={`msg-bubble ${mine ? "is-mine" : "is-theirs"} ${m.optimistic ? "is-optimistic" : ""} ${m.failed ? "is-failed" : ""}`}
                      >
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <span className="msg-bubble-time tabular-nums">
                          {m.failed
                            ? "Failed to send"
                            : m.optimistic
                              ? "Sending…"
                              : formatMessageTimestamp(m.created_at)}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={threadEndRef} />
            </div>

            <form
              className="msg-composer"
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
            >
              <textarea
                rows={1}
                aria-label={`Message ${activeSummary.athleteName}`}
                placeholder={`Message ${activeSummary.athleteName}… (Enter to send, Shift+Enter for newline)`}
                className="msg-composer-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
              />
              <Button
                type="submit"
                size="sm"
                className="h-9 px-3 shrink-0"
                aria-label="Send message"
                disabled={!draft.trim() || sending}
              >
                <Send size={14} />
                Send
              </Button>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
