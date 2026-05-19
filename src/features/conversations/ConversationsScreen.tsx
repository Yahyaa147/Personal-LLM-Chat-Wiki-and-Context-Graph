import { AlertTriangle, Copy, Loader2, MessageSquareText, Search, Star, Trash2 } from "lucide-react";
import clsx from "clsx";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import type { AppStorage } from "../../lib/database";
import { formatDate, pluralize, roleLabel } from "../../lib/format";
import type { ConversationDetail, ConversationSummary, ImportSummary, StoredMessage } from "../../lib/types";
import { ConversationCard } from "./ConversationCard";

type ConversationsScreenProps = {
  storage: AppStorage;
  conversations: ConversationSummary[];
  importFilter?: ImportSummary;
  selectedConversationId?: string;
  targetMessageId?: string;
  targetMessageRequestId?: number;
  onTargetMessageHandled?: () => void;
  onClearImportFilter?: () => void;
  onDeleteConversation?: (conversationId: string) => Promise<void>;
  onToggleFavorite?: (conversationId: string, isFavorite: boolean) => Promise<void>;
  onSelectConversation: (conversationId: string) => void;
};

export function ConversationsScreen({
  storage,
  conversations,
  importFilter,
  selectedConversationId,
  targetMessageId,
  targetMessageRequestId,
  onTargetMessageHandled,
  onClearImportFilter,
  onDeleteConversation,
  onToggleFavorite,
  onSelectConversation
}: ConversationsScreenProps) {
  const [detail, setDetail] = useState<ConversationDetail | undefined>();
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | undefined>();
  const [isDeletingConversation, setIsDeletingConversation] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [titleFilter, setTitleFilter] = useState("");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  const visibleConversations = useMemo(() => {
    const normalizedFilter = titleFilter.trim().toLowerCase();

    return conversations.filter((conversation) => {
      if (showFavoritesOnly && !conversation.isFavorite) {
        return false;
      }

      return !normalizedFilter || conversation.title.toLowerCase().includes(normalizedFilter);
    });
  }, [conversations, showFavoritesOnly, titleFilter]);

  useEffect(() => {
    let cancelled = false;

    if (!selectedConversationId) {
      setDetail(undefined);
      return;
    }

    setIsLoadingDetail(true);
    storage
      .getConversation(selectedConversationId)
      .then((conversation) => {
        if (!cancelled) {
          setDetail(conversation);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingDetail(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedConversationId, storage]);

  useEffect(() => {
    if (!detail || !targetMessageId || targetMessageRequestId === undefined) {
      return;
    }

    const element = Array.from(document.querySelectorAll<HTMLElement>("[data-message-id]")).find(
      (node) => node.dataset.messageId === targetMessageId
    );

    if (!element) {
      onTargetMessageHandled?.();
      return;
    }

    element.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMessageId(undefined);

    const highlightTimer = window.setTimeout(() => {
      setHighlightedMessageId(targetMessageId);
    }, 0);
    const clearTimer = window.setTimeout(() => {
      setHighlightedMessageId((current) => (current === targetMessageId ? undefined : current));
    }, 1500);

    onTargetMessageHandled?.();

    return () => {
      window.clearTimeout(highlightTimer);
      window.clearTimeout(clearTimer);
    };
  }, [detail, onTargetMessageHandled, targetMessageId, targetMessageRequestId]);

  async function handleDeleteConversation(conversation: ConversationDetail) {
    if (!onDeleteConversation) {
      return;
    }

    const confirmed = window.confirm(
      `Delete this conversation? This will remove ${conversation.messages.length.toLocaleString()} messages. This action cannot be undone.`
    );

    if (!confirmed) {
      return;
    }

    setIsDeletingConversation(true);
    setDeleteError(undefined);

    try {
      await onDeleteConversation(conversation.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The conversation could not be deleted.";
      setDeleteError(message);
    } finally {
      setIsDeletingConversation(false);
    }
  }

  async function handleToggleFavorite(conversationId: string, isFavorite: boolean) {
    if (!onToggleFavorite) {
      return;
    }

    await onToggleFavorite(conversationId, isFavorite);
    setDetail((current) => (current?.id === conversationId ? { ...current, isFavorite } : current));
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Conversations"
        title="Imported Chats"
        description={
          importFilter
            ? `Showing conversations from ${importFilter.filename}.`
            : "Browse Claude conversations stored in the local database."
        }
        actions={
          importFilter ? (
            <button
              type="button"
              onClick={onClearImportFilter}
              className="inline-flex items-center rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Clear Filter
            </button>
          ) : undefined
        }
      />

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,440px)_1fr]">
        <section className="min-h-0 overflow-auto border-r border-line bg-white">
          {conversations.length === 0 ? (
            <div className="p-8 text-sm leading-6 text-slate-500">No conversations imported yet.</div>
          ) : (
            <div className="space-y-3 p-4">
              <label className="flex items-center gap-2 rounded-lg border border-line bg-slate-50 px-3 py-2.5 focus-within:border-slate-400 focus-within:bg-white">
                <Search size={17} className="shrink-0 text-slate-500" aria-hidden="true" />
                <span className="sr-only">Filter conversations by title</span>
                <input
                  value={titleFilter}
                  onChange={(event) => setTitleFilter(event.target.value)}
                  placeholder="Filter conversations..."
                  className="min-w-0 flex-1 bg-transparent text-sm text-slate-950 outline-none placeholder:text-slate-400"
                />
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={showFavoritesOnly}
                  onChange={(event) => setShowFavoritesOnly(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                Show favorites only
              </label>

              {visibleConversations.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-sm leading-6 text-slate-500">
                  No conversations match the active filters.
                </div>
              ) : (
                visibleConversations.map((conversation) => (
                  <ConversationCard
                    key={conversation.id}
                    conversation={conversation}
                    isSelected={conversation.id === selectedConversationId}
                    onClick={() => onSelectConversation(conversation.id)}
                    onToggleFavorite={(isFavorite) => void handleToggleFavorite(conversation.id, isFavorite)}
                  />
                ))
              )}
            </div>
          )}
        </section>

        <section className="min-h-0 overflow-hidden bg-mist">
          {isLoadingDetail ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">Loading conversation...</div>
          ) : detail ? (
            <ConversationDetailView
              conversation={detail}
              deleteError={deleteError}
              highlightedMessageId={highlightedMessageId}
              isDeletingConversation={isDeletingConversation}
              onDeleteConversation={handleDeleteConversation}
              onToggleFavorite={(isFavorite) => void handleToggleFavorite(detail.id, isFavorite)}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-500">
              Select a conversation to inspect messages.
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function ConversationDetailView({
  conversation,
  deleteError,
  highlightedMessageId,
  isDeletingConversation,
  onDeleteConversation,
  onToggleFavorite
}: {
  conversation: ConversationDetail;
  deleteError?: string;
  highlightedMessageId?: string;
  isDeletingConversation: boolean;
  onDeleteConversation: (conversation: ConversationDetail) => Promise<void>;
  onToggleFavorite: (isFavorite: boolean) => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line bg-white px-8 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex min-w-0 items-start gap-3">
              <h2 className="break-words text-xl font-semibold text-slate-950">{conversation.title}</h2>
              <button
                type="button"
                onClick={() => onToggleFavorite(!conversation.isFavorite)}
                aria-label={conversation.isFavorite ? "Remove from favorites" : "Add to favorites"}
                className={clsx(
                  "mt-0.5 rounded-md p-1 transition hover:bg-amber-50",
                  conversation.isFavorite ? "text-amber-500" : "text-slate-400"
                )}
              >
                <Star size={20} fill={conversation.isFavorite ? "currentColor" : "none"} aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusPill>{conversation.sourceType}</StatusPill>
              <StatusPill>{pluralize(conversation.messageCount, "message")}</StatusPill>
              <StatusPill>Imported {formatDate(conversation.importedAt)}</StatusPill>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onDeleteConversation(conversation)}
            disabled={isDeletingConversation}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDeletingConversation ? (
              <Loader2 size={17} className="animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 size={17} aria-hidden="true" />
            )}
            Delete
          </button>
        </div>
        {deleteError ? (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 shrink-0 text-red-600" size={17} aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-red-800">Delete failed</p>
                <p className="mt-1 text-sm leading-6 text-red-700">{deleteError}</p>
              </div>
            </div>
          </div>
        ) : null}
        <dl className="mt-4 grid gap-3 text-xs text-slate-500 md:grid-cols-3">
          <div>
            <dt className="font-medium uppercase tracking-wide">Created</dt>
            <dd className="mt-1 text-slate-700">{formatDate(conversation.createdAt)}</dd>
          </div>
          <div>
            <dt className="font-medium uppercase tracking-wide">Updated</dt>
            <dd className="mt-1 text-slate-700">{formatDate(conversation.updatedAt)}</dd>
          </div>
          <div>
            <dt className="font-medium uppercase tracking-wide">External ID</dt>
            <dd className="mt-1 break-all text-slate-700">{conversation.externalId}</dd>
          </div>
        </dl>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        {conversation.messages.length === 0 ? (
          <div className="rounded-lg border border-line bg-white p-6 text-sm text-slate-500">
            This conversation has no messages.
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-4">
            {conversation.messages.map((message) => (
              <MessageBubble key={message.id} message={message} isHighlighted={message.id === highlightedMessageId} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MessageBubble({ message, isHighlighted }: { message: StoredMessage; isHighlighted: boolean }) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";

  async function copyMessage() {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }

  return (
    <article
      data-message-id={message.id}
      className={clsx(
        "rounded-lg border p-4 shadow-sm transition-colors duration-700",
        isHighlighted ? "bg-amber-50" : "bg-white",
        isUser && "border-sky-200",
        isAssistant && "border-emerald-200",
        message.role === "unknown" && "border-line"
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageSquareText
            size={17}
            className={clsx(isUser && "text-sky-700", isAssistant && "text-emerald-700", message.role === "unknown" && "text-slate-500")}
            aria-hidden="true"
          />
          <span className="text-sm font-semibold text-slate-900">{roleLabel(message.role)}</span>
          <span className="text-xs text-slate-500">{formatDate(message.createdAt)}</span>
        </div>
        <button
          type="button"
          onClick={copyMessage}
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
        >
          <Copy size={14} aria-hidden="true" />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-800">
        {message.content || <span className="text-slate-400">Empty message</span>}
      </div>
    </article>
  );
}
