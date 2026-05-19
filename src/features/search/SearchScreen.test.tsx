import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppStorage } from "../../lib/database";
import { SearchScreen } from "./SearchScreen";

describe("SearchScreen", () => {
  it("opens the matched conversation and message when a result is clicked", async () => {
    const storage = {
      searchMessages: vi.fn().mockResolvedValue([
        {
          conversationId: "conv-1",
          conversationTitle: "Finance planning",
          messageId: "msg-1",
          role: "assistant",
          matchedField: "content",
          date: "2024-01-01T10:00:00Z",
          snippet: "Let's review finance categories."
        }
      ])
    } as unknown as AppStorage;
    const onOpenConversation = vi.fn();

    render(<SearchScreen storage={storage} onOpenConversation={onOpenConversation} />);

    fireEvent.change(screen.getByPlaceholderText("Search messages"), {
      target: { value: "finance" }
    });

    const result = await screen.findByRole("button", { name: /finance planning/i });
    await waitFor(() => expect(storage.searchMessages).toHaveBeenCalledWith("finance"));

    expect(screen.getByText("Open conversation")).toBeInTheDocument();
    fireEvent.click(result);

    expect(onOpenConversation).toHaveBeenCalledWith("conv-1", "msg-1");
  });

  it("runs semantic search and opens the cited source", async () => {
    const storage = {
      searchMessages: vi.fn().mockResolvedValue([]),
      semanticSearch: vi.fn().mockResolvedValue([
        {
          id: "S1",
          sourceNumber: 1,
          chunkId: "chunk-1",
          conversationId: "conv-1",
          conversationTitle: "RAG planning",
          messageId: "msg-1",
          role: "assistant",
          snippet: "Use Gemini for the demo.",
          text: "Use Gemini for the demo.",
          score: 0.91
        }
      ])
    } as unknown as AppStorage;
    const onOpenConversation = vi.fn();

    render(<SearchScreen storage={storage} onOpenConversation={onOpenConversation} />);

    fireEvent.click(screen.getByRole("button", { name: "Semantic" }));
    fireEvent.change(screen.getByPlaceholderText("Search messages"), {
      target: { value: "cheap demo provider" }
    });

    const result = await screen.findByRole("button", { name: /rag planning/i });
    await waitFor(() => expect(storage.semanticSearch).toHaveBeenCalledWith("cheap demo provider"));

    expect(screen.getByText("91% match")).toBeInTheDocument();
    fireEvent.click(result);

    expect(onOpenConversation).toHaveBeenCalledWith("conv-1", "msg-1");
  });
});
