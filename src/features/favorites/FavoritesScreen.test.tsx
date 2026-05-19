import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ConversationSummary } from "../../lib/types";
import { FavoritesScreen } from "./FavoritesScreen";

const conversations: ConversationSummary[] = [
  {
    id: "conv-1",
    sourceType: "Claude",
    filename: "archive.json",
    title: "Project roadmap",
    createdAt: "2024-01-01T10:00:00Z",
    updatedAt: "2024-01-03T10:00:00Z",
    messageCount: 4,
    isFavorite: true,
    preview: "Roadmap notes"
  },
  {
    id: "conv-2",
    sourceType: "Claude",
    filename: "archive.json",
    title: "Finance planning",
    createdAt: "2024-01-02T10:00:00Z",
    updatedAt: "2024-01-02T10:00:00Z",
    messageCount: 12,
    isFavorite: true,
    preview: "Budget notes"
  },
  {
    id: "conv-3",
    sourceType: "Claude",
    filename: "archive.json",
    title: "Not a favorite",
    createdAt: "2024-01-04T10:00:00Z",
    updatedAt: "2024-01-04T10:00:00Z",
    messageCount: 20,
    isFavorite: false,
    preview: "Hidden notes"
  }
];

describe("FavoritesScreen", () => {
  it("filters favorites by title", () => {
    render(
      <FavoritesScreen
        conversations={conversations}
        onOpenConversation={vi.fn()}
        onToggleFavorite={vi.fn()}
        onViewConversations={vi.fn()}
      />
    );

    fireEvent.change(screen.getByPlaceholderText("Filter favorites..."), {
      target: { value: "finance" }
    });

    expect(screen.getByText("Finance planning")).toBeInTheDocument();
    expect(screen.queryByText("Project roadmap")).not.toBeInTheDocument();
  });

  it("sorts favorites by message count", () => {
    const { container } = render(
      <FavoritesScreen
        conversations={conversations}
        onOpenConversation={vi.fn()}
        onToggleFavorite={vi.fn()}
        onViewConversations={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Sort"), {
      target: { value: "messages" }
    });

    const cardTitles = [...container.querySelectorAll('div[role="button"] h2')].map((node) => node.textContent);
    expect(cardTitles).toEqual(["Finance planning", "Project roadmap"]);
  });

  it("opens and unfavorites conversations from the favorites list", () => {
    const onOpenConversation = vi.fn();
    const onToggleFavorite = vi.fn().mockResolvedValue(undefined);

    render(
      <FavoritesScreen
        conversations={conversations}
        onOpenConversation={onOpenConversation}
        onToggleFavorite={onToggleFavorite}
        onViewConversations={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Project roadmap"));
    expect(onOpenConversation).toHaveBeenCalledWith("conv-1");

    fireEvent.click(screen.getAllByLabelText("Remove from favorites")[0]);
    expect(onToggleFavorite).toHaveBeenCalledWith("conv-1", false);
    expect(screen.queryByText("Project roadmap")).not.toBeInTheDocument();
  });
});
