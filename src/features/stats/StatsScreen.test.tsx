import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppStorage } from "../../lib/database";
import type { ArchiveStats } from "../../lib/types";
import { StatsScreen } from "./StatsScreen";

const stats: ArchiveStats = {
  overview: {
    importCount: 2,
    conversationCount: 3,
    messageCount: 20,
    chunkCount: 5,
    favoriteConversationCount: 1
  },
  sourceBreakdown: [{ source: "Claude", conversationCount: 3 }],
  messagesByRole: [
    { role: "user", messageCount: 10 },
    { role: "assistant", messageCount: 10 }
  ],
  topConversations: [
    {
      id: "conv-1",
      title: "Big conversation",
      sourceType: "Claude",
      messageCount: 12
    }
  ],
  recentImports: [
    {
      id: "import-1",
      source: "Claude",
      filename: "conversations.json",
      importedAt: "2024-01-01T10:00:00Z",
      conversationCount: 3,
      messageCount: 20,
      chunkCount: 5
    }
  ],
  dataQuality: {
    emptyConversationCount: 1,
    emptyImportCount: 0,
    zeroMessageImportCount: 1,
    noPreviewConversationCount: 1,
    untitledConversationCount: 0,
    invalidImportRecordCount: 0
  }
};

function renderStats(overrides: Partial<ArchiveStats> = {}) {
  const storage = {
    getArchiveStats: vi.fn().mockResolvedValue({ ...stats, ...overrides })
  } as unknown as AppStorage;
  const handlers = {
    onOpenConversation: vi.fn(),
    onOpenConversations: vi.fn(),
    onOpenFavorites: vi.fn(),
    onOpenImports: vi.fn()
  };

  render(
    <StatsScreen
      storage={storage}
      localDataInfo={{ databasePath: "context_graph.sqlite", databaseSizeBytes: 2048, canOpenDatabaseFolder: false }}
      {...handlers}
    />
  );

  return handlers;
}

describe("StatsScreen", () => {
  it("makes overview cards and report rows actionable", async () => {
    const handlers = renderStats();

    fireEvent.click(await screen.findByRole("button", { name: /total conversations/i }));
    expect(handlers.onOpenConversations).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /favorites/i }));
    expect(handlers.onOpenFavorites).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /total imports/i }));
    expect(handlers.onOpenImports).toHaveBeenCalledWith();

    fireEvent.click(screen.getByRole("button", { name: /big conversation/i }));
    expect(handlers.onOpenConversation).toHaveBeenCalledWith("conv-1");

    fireEvent.click(screen.getByRole("button", { name: /conversations\.json/i }));
    expect(handlers.onOpenImports).toHaveBeenCalledWith("import-1");
  });

  it("surfaces data quality warnings with an import action", async () => {
    const handlers = renderStats();

    expect(await screen.findByText("1 empty conversation detected")).toBeInTheDocument();
    expect(screen.getByText("1 import has 0 messages")).toBeInTheDocument();
    expect(screen.getByText("1 conversation has no preview")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /review imports/i })[0]);
    expect(handlers.onOpenImports).toHaveBeenCalled();
  });
});
