import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ImportReceipt, PreparedImport } from "../../lib/types";
import { DEMO_ARCHIVE_FILENAME } from "../../lib/demo/demoArchive";
import { ImportScreen } from "./ImportScreen";

describe("ImportScreen", () => {
  it("loads the built-in demo archive into the normal preview flow", async () => {
    const preparedImport = createPreparedImport();
    const onPreview = vi.fn().mockResolvedValue(preparedImport);

    renderImportScreen({ onPreview });

    fireEvent.click(screen.getAllByRole("button", { name: /Load Demo Archive/i })[0]);

    await waitFor(() => expect(onPreview).toHaveBeenCalled());
    expect(onPreview.mock.calls[0][0]).toMatchObject({
      filename: DEMO_ARCHIVE_FILENAME
    });
    expect(onPreview.mock.calls[0][0].text).toContain("Manual RAG index decision");
    expect(await screen.findByText(DEMO_ARCHIVE_FILENAME)).toBeInTheDocument();
    expect(screen.getByText("Demo archive")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirm Import/i })).toBeEnabled();
  });

  it("confirms the demo archive through the normal import flow and opens Ask Archive on request", async () => {
    const preparedImport = createPreparedImport();
    const receipt: ImportReceipt = {
      sourceId: "src-demo",
      conversationCount: 6,
      messageCount: 24,
      chunkCount: 8,
      skippedConversationCount: 0,
      skippedMessageCount: 0,
      skippedConversationReasons: []
    };
    const onPreview = vi.fn().mockResolvedValue(preparedImport);
    const onImport = vi.fn().mockResolvedValue(receipt);
    const onOpenAskArchive = vi.fn();

    renderImportScreen({ onImport, onOpenAskArchive, onPreview });

    fireEvent.click(screen.getAllByRole("button", { name: /Load Demo Archive/i })[0]);
    fireEvent.click(await screen.findByRole("button", { name: /Confirm Import/i }));

    await waitFor(() => expect(onImport).toHaveBeenCalledWith(preparedImport));
    expect(await screen.findByText("Import complete")).toBeInTheDocument();
    expect(screen.getByText(/Saved 6 conversations, 24 messages, and 8 chunks/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Open Ask Archive/i }));
    expect(onOpenAskArchive).toHaveBeenCalled();
  });
});

function renderImportScreen(overrides: Partial<ImportScreenPropsForTest> = {}) {
  const props: ImportScreenPropsForTest = {
    onImport: vi.fn(),
    onLookupImport: vi.fn(),
    onOpenAskArchive: vi.fn(),
    onPreview: vi.fn(),
    onViewImportHistory: vi.fn(),
    ...overrides
  };

  render(<ImportScreen {...props} />);
  return props;
}

type ImportScreenPropsForTest = ComponentProps<typeof ImportScreen>;

function createPreparedImport(): PreparedImport {
  return {
    source: "Claude",
    fileName: DEMO_ARCHIVE_FILENAME,
    rawContent: "[]",
    fileHash: "demo-hash",
    parserVersion: "claude-parser-v1",
    conversations: [],
    skippedConversationCount: 0,
    skippedConversationReasons: [],
    preview: {
      topLevelKeys: ["chat_messages", "created_at", "name", "updated_at", "uuid"],
      detectedConversationCount: 6,
      detectedMessageFields: ["created_at", "sender", "text", "uuid"],
      warnings: [],
      firstConversation: {
        title: "Manual RAG index decision",
        externalId: "demo-manual-rag-index",
        messageCount: 4,
        preview: "Should Context Graph automatically index every import for RAG?"
      }
    }
  };
}
