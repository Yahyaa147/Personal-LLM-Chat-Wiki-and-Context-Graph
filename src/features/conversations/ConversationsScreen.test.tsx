import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppStorage } from "../../lib/database";
import type { ConversationDetail, ConversationSummary } from "../../lib/types";
import { ConversationsScreen } from "./ConversationsScreen";

const conversationSummary: ConversationSummary = {
  id: "conv-1",
  sourceType: "Claude",
  filename: "fake.json",
  title: "Search target conversation",
  createdAt: "2024-01-01T10:00:00Z",
  updatedAt: "2024-01-01T10:05:00Z",
  messageCount: 2,
  isFavorite: false,
  preview: "Opening message"
};

const conversationDetail: ConversationDetail = {
  ...conversationSummary,
  externalId: "external-1",
  importedAt: "2024-01-01T10:10:00Z",
  messages: [
    {
      id: "msg-1",
      conversationId: "conv-1",
      role: "user",
      content: "Opening message",
      createdAt: "2024-01-01T10:00:00Z",
      orderIndex: 0
    },
    {
      id: "msg-2",
      conversationId: "conv-1",
      role: "assistant",
      content: "Matched message",
      createdAt: "2024-01-01T10:01:00Z",
      orderIndex: 1
    }
  ]
};

const scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ConversationsScreen search target navigation", () => {
  it("scrolls to and highlights a target message after loading the conversation", async () => {
    const storage = {
      getConversation: vi.fn().mockResolvedValue(conversationDetail)
    } as unknown as AppStorage;
    const onTargetMessageHandled = vi.fn();

    render(
      <ConversationsScreen
        storage={storage}
        conversations={[conversationSummary]}
        selectedConversationId="conv-1"
        targetMessageId="msg-2"
        targetMessageRequestId={1}
        onTargetMessageHandled={onTargetMessageHandled}
        onSelectConversation={vi.fn()}
      />
    );

    await screen.findByText("Matched message");

    await waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    });

    await waitFor(() => {
      expect(screen.getByText("Matched message").closest("article")).toHaveClass("bg-amber-50");
    });
    expect(onTargetMessageHandled).toHaveBeenCalled();
  });

  it("filters the visible conversation list by title", async () => {
    const storage = {
      getConversation: vi.fn().mockResolvedValue(conversationDetail)
    } as unknown as AppStorage;
    const otherConversation: ConversationSummary = {
      ...conversationSummary,
      id: "conv-2",
      title: "Budget planning",
      isFavorite: true,
      preview: "Numbers and notes"
    };

    render(
      <ConversationsScreen
        storage={storage}
        conversations={[conversationSummary, otherConversation]}
        selectedConversationId="conv-1"
        onSelectConversation={vi.fn()}
      />
    );

    await screen.findByText("Matched message");
    expect(screen.getAllByText("Search target conversation").length).toBeGreaterThan(0);
    expect(screen.getByText("Budget planning")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Filter conversations..."), {
      target: { value: "SEARCH" }
    });

    expect(screen.getAllByText("Search target conversation").length).toBeGreaterThan(0);
    expect(screen.queryByText("Budget planning")).not.toBeInTheDocument();
  });

  it("composes the favorites-only toggle with the title filter", async () => {
    const storage = {
      getConversation: vi.fn().mockResolvedValue(conversationDetail)
    } as unknown as AppStorage;
    const favoriteConversation: ConversationSummary = {
      ...conversationSummary,
      id: "conv-2",
      title: "Favorite budget planning",
      isFavorite: true,
      preview: "Numbers and notes"
    };

    render(
      <ConversationsScreen
        storage={storage}
        conversations={[conversationSummary, favoriteConversation]}
        onSelectConversation={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText("Show favorites only"));
    expect(screen.queryByText("Search target conversation")).not.toBeInTheDocument();
    expect(screen.getByText("Favorite budget planning")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Filter conversations..."), {
      target: { value: "missing" }
    });

    expect(screen.queryByText("Favorite budget planning")).not.toBeInTheDocument();
    expect(screen.getByText("No conversations match the active filters.")).toBeInTheDocument();
  });
});
