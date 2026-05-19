import { ArrowRight, Search, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import { pluralize } from "../../lib/format";
import type { ConversationSummary } from "../../lib/types";
import { ConversationCard } from "../conversations/ConversationCard";

type FavoriteSort = "newest" | "oldest" | "messages";

type FavoritesScreenProps = {
  conversations: ConversationSummary[];
  onOpenConversation: (conversationId: string) => void;
  onToggleFavorite: (conversationId: string, isFavorite: boolean) => Promise<void>;
  onViewConversations: () => void;
};

export function FavoritesScreen({
  conversations,
  onOpenConversation,
  onToggleFavorite,
  onViewConversations
}: FavoritesScreenProps) {
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<FavoriteSort>("newest");
  const [optimisticRemovedIds, setOptimisticRemovedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setOptimisticRemovedIds((current) => {
      const next = new Set(
        [...current].filter((conversationId) =>
          conversations.some((conversation) => conversation.id === conversationId && conversation.isFavorite)
        )
      );
      return next.size === current.size ? current : next;
    });
  }, [conversations]);

  const favorites = useMemo(
    () => conversations.filter((conversation) => conversation.isFavorite && !optimisticRemovedIds.has(conversation.id)),
    [conversations, optimisticRemovedIds]
  );
  const visibleFavorites = useMemo(() => {
    const normalizedFilter = filter.trim().toLowerCase();

    return favorites
      .filter((conversation) => !normalizedFilter || conversation.title.toLowerCase().includes(normalizedFilter))
      .sort((left, right) => {
        if (sort === "messages") {
          return right.messageCount - left.messageCount || compareNewest(left, right);
        }

        if (sort === "oldest") {
          return compareOldest(left, right);
        }

        return compareNewest(left, right);
      });
  }, [favorites, filter, sort]);

  async function handleToggleFavorite(conversationId: string, isFavorite: boolean) {
    if (!isFavorite) {
      setOptimisticRemovedIds((current) => new Set(current).add(conversationId));
    }

    try {
      await onToggleFavorite(conversationId, isFavorite);
    } catch (error) {
      if (!isFavorite) {
        setOptimisticRemovedIds((current) => {
          const next = new Set(current);
          next.delete(conversationId);
          return next;
        });
      }
      console.error("Could not update favorite.", error);
    }
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Favorites"
        title="Favorites"
        description="Your starred conversations."
        actions={<StatusPill tone={favorites.length > 0 ? "success" : "neutral"}>{pluralize(favorites.length, "favorite")}</StatusPill>}
      />

      <div className="min-h-0 flex-1 overflow-auto px-8 py-6">
        <section className="max-w-4xl space-y-4">
          {favorites.length === 0 ? (
            <div className="flex min-h-[360px] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-8 shadow-soft">
              <div className="max-w-md text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-amber-50 text-amber-500">
                  <Star size={24} aria-hidden="true" />
                </div>
                <h2 className="mt-5 text-lg font-semibold text-slate-950">No favorite conversations yet.</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Star important conversations to find them here later.
                </p>
                <button
                  type="button"
                  onClick={onViewConversations}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Go to Conversations
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-line bg-white p-4 shadow-soft">
                <div className="grid gap-3 md:grid-cols-[1fr_220px]">
                  <label className="flex items-center gap-2 rounded-lg border border-line bg-slate-50 px-3 py-2.5 focus-within:border-slate-400 focus-within:bg-white">
                    <Search size={17} className="shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="sr-only">Filter favorites by title</span>
                    <input
                      value={filter}
                      onChange={(event) => setFilter(event.target.value)}
                      placeholder="Filter favorites..."
                      className="min-w-0 flex-1 bg-transparent text-sm text-slate-950 outline-none placeholder:text-slate-400"
                    />
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2.5 text-sm text-slate-700">
                    <span className="shrink-0 font-medium">Sort</span>
                    <select
                      value={sort}
                      onChange={(event) => setSort(event.target.value as FavoriteSort)}
                      className="min-w-0 flex-1 bg-transparent text-sm text-slate-950 outline-none"
                    >
                      <option value="newest">Newest updated first</option>
                      <option value="oldest">Oldest updated first</option>
                      <option value="messages">Most messages</option>
                    </select>
                  </label>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  Showing {pluralize(visibleFavorites.length, "favorite")} for quick return.
                </p>
              </div>

              {visibleFavorites.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm leading-6 text-slate-600">
                  No favorites match this filter.
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleFavorites.map((conversation) => (
                    <ConversationCard
                      key={conversation.id}
                      conversation={conversation}
                      onClick={() => onOpenConversation(conversation.id)}
                      onToggleFavorite={(isFavorite) => void handleToggleFavorite(conversation.id, isFavorite)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function compareNewest(left: ConversationSummary, right: ConversationSummary): number {
  return sortDate(right.updatedAt ?? right.createdAt) - sortDate(left.updatedAt ?? left.createdAt);
}

function compareOldest(left: ConversationSummary, right: ConversationSummary): number {
  return sortDate(left.updatedAt ?? left.createdAt) - sortDate(right.updatedAt ?? right.createdAt);
}

function sortDate(value?: string): number {
  if (!value) {
    return 0;
  }

  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}
