import { Star } from "lucide-react";
import clsx from "clsx";
import type { KeyboardEvent, MouseEvent } from "react";
import { StatusPill } from "../../components/StatusPill";
import { formatDate, pluralize } from "../../lib/format";
import type { ConversationSummary } from "../../lib/types";

type ConversationCardProps = {
  conversation: ConversationSummary;
  isSelected?: boolean;
  onClick: () => void;
  onToggleFavorite: (isFavorite: boolean) => void;
};

export function ConversationCard({
  conversation,
  isSelected = false,
  onClick,
  onToggleFavorite
}: ConversationCardProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick();
    }
  }

  function handleFavoriteClick(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    onToggleFavorite(!conversation.isFavorite);
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      className={clsx(
        "w-full cursor-pointer rounded-lg border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400",
        isSelected ? "border-slate-900 bg-slate-50" : "border-line bg-white hover:border-slate-300 hover:bg-slate-50"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 flex-1 break-words text-sm font-semibold leading-5 text-slate-950">
          {conversation.title}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleFavoriteClick}
            aria-label={conversation.isFavorite ? "Remove from favorites" : "Add to favorites"}
            className={clsx(
              "rounded-md p-1 transition hover:bg-amber-50",
              conversation.isFavorite ? "text-amber-500" : "text-slate-400"
            )}
          >
            <Star size={17} fill={conversation.isFavorite ? "currentColor" : "none"} aria-hidden="true" />
          </button>
          <StatusPill>{conversation.sourceType}</StatusPill>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>{formatDate(conversation.updatedAt ?? conversation.createdAt)}</span>
        <span>{pluralize(conversation.messageCount, "message")}</span>
      </div>
      <p className="mt-3 line-clamp-3 text-sm leading-6 text-slate-600">
        {conversation.preview || "No preview available."}
      </p>
    </div>
  );
}
