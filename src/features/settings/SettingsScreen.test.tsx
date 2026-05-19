import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsScreen } from "./SettingsScreen";

describe("SettingsScreen", () => {
  it("saves the selected RAG reranker mode", async () => {
    const onAiSettingsChange = vi.fn(async (settings) => ({
      theme: "system" as const,
      ragAnswerModel: "gemini-3.1-flash-lite" as const,
      ragRerankMode: settings.ragRerankMode ?? "local",
      hasGeminiApiKey: true
    }));

    render(
      <SettingsScreen
        conversations={[]}
        imports={[]}
        localDataInfo={{ databasePath: "context_graph.sqlite", databaseSizeBytes: 0, canOpenDatabaseFolder: false }}
        settings={{
          theme: "system",
          ragAnswerModel: "gemini-3.1-flash-lite",
          ragRerankMode: "local",
          hasGeminiApiKey: true
        }}
        onAiSettingsChange={onAiSettingsChange}
        onOpenDatabaseFolder={vi.fn()}
        onTestGeminiConnection={vi.fn()}
        onThemeChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Gemini reranker/i }));

    await waitFor(() =>
      expect(onAiSettingsChange).toHaveBeenCalledWith(
        expect.objectContaining({
          ragRerankMode: "gemini"
        })
      )
    );
  });
});
