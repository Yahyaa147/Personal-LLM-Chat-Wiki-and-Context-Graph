import { describe, expect, it } from "vitest";
import { MemoryContextGraphRepository } from "../db/memoryRepository";
import { parseClaudeExport } from "../parsers/claudeParser";
import { ImportService } from "../services/importService";
import { RagService } from "../services/ragService";
import type { RagAiProvider, RagGenerateResult } from "../services/ragProvider";
import {
  contextGraphDemoArchive,
  createDemoArchiveFile,
  DEMO_ARCHIVE_CONVERSATION_COUNT,
  DEMO_ARCHIVE_FILENAME,
  DEMO_ARCHIVE_MESSAGE_COUNT
} from "./demoArchive";

describe("context graph demo archive", () => {
  it("parses as a valid fake Claude export", () => {
    const result = parseClaudeExport(contextGraphDemoArchive);

    expect(result.conversations).toHaveLength(DEMO_ARCHIVE_CONVERSATION_COUNT);
    expect(result.conversations.reduce((total, conversation) => total + conversation.messages.length, 0)).toBe(
      DEMO_ARCHIVE_MESSAGE_COUNT
    );
    expect(result.skippedConversationCount).toBe(0);
    const titles = result.conversations.map((conversation) => conversation.title);
    expect(titles.slice(0, 8)).toEqual([
      "Manual RAG index decision",
      "Gemini free tier demo safety",
      "Source transparency panel",
      "Semantic search and source cards",
      "Movie rec for tired night",
      "Old movies starting point",
      "Subtitles debate",
      "Bad ending ruining a movie"
    ]);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Late reply anxiety",
        "Why the Nile mattered",
        "Bio quiz cram",
        "Leftover soup save",
        "Train trip planning",
        "Reading slump",
        "Playlist mood",
        "Tight week budget",
        "Screen free hobby"
      ])
    );
    expect(new Set(titles).size).toBe(DEMO_ARCHIVE_CONVERSATION_COUNT);
    const ids = contextGraphDemoArchive.map((conversation) => conversation.uuid);
    for (const prefix of [
      "demo-movie",
      "demo-personal",
      "demo-history",
      "demo-school",
      "demo-food",
      "demo-travel",
      "demo-chores",
      "demo-books",
      "demo-music",
      "demo-language",
      "demo-creative",
      "demo-money",
      "demo-tech",
      "demo-hobby"
    ]) {
      expect(ids.some((id) => id.startsWith(prefix))).toBe(true);
    }
  });

  it("imports through the normal pipeline and preserves duplicate detection", async () => {
    const { repository, receipt, service, prepared } = await importDemoArchive();

    expect(prepared.fileName).toBe(DEMO_ARCHIVE_FILENAME);
    expect(prepared.preview.detectedConversationCount).toBe(DEMO_ARCHIVE_CONVERSATION_COUNT);
    expect(receipt.conversationCount).toBe(DEMO_ARCHIVE_CONVERSATION_COUNT);
    expect(receipt.messageCount).toBe(DEMO_ARCHIVE_MESSAGE_COUNT);
    expect(receipt.chunkCount).toBeGreaterThan(0);
    expect(repository.getRecordCounts()).toMatchObject({
      sourceImports: 1,
      conversations: DEMO_ARCHIVE_CONVERSATION_COUNT,
      messages: DEMO_ARCHIVE_MESSAGE_COUNT,
      processingJobs: 1
    });

    const duplicateReceipt = await service.confirmImport(prepared);
    expect(duplicateReceipt.duplicateSourceId).toBe(receipt.sourceId);
    expect(duplicateReceipt.skippedConversationCount).toBe(DEMO_ARCHIVE_CONVERSATION_COUNT);
    expect(duplicateReceipt.skippedMessageCount).toBe(DEMO_ARCHIVE_MESSAGE_COUNT);
    expect(await repository.listConversations()).toHaveLength(DEMO_ARCHIVE_CONVERSATION_COUNT);
  });

  it("supports keyword search for demo terms", async () => {
    const { repository } = await importDemoArchive();

    await expectSearchHit(repository, "manual indexing", "Manual RAG index decision");
    await expectSearchHit(repository, "Gemini free tier", "Gemini free tier demo safety");
    await expectSearchHit(repository, "source transparency", "Source transparency panel");
    await expectSearchHit(repository, "older movies", "Old movies starting point");
    await expectSearchHit(repository, "birthday", "Forgot a birthday");
    await expectSearchHit(repository, "roman roads", "Roman roads explained");
    await expectSearchHit(repository, "leftover soup", "Leftover soup save");
  });

  it("can build a mock RAG index and answer with cited diagnostics", async () => {
    const { repository, receipt } = await importDemoArchive();
    const ragService = new RagService(repository, new DemoArchiveProvider());

    const indexReceipt = await ragService.buildIndex();
    const answer = await ragService.askArchive("Why is indexing manual?");

    expect(indexReceipt.totalChunks).toBe(receipt.chunkCount);
    expect(indexReceipt.embeddedChunks).toBe(receipt.chunkCount);
    expect(answer.status).toBe("answered");
    expect(answer.answer).toContain("[S1]");
    expect(answer.sources.length).toBeGreaterThan(0);
    expect(answer.sources.some((source) => source.conversationTitle === "Manual RAG index decision")).toBe(true);
    expect(answer.diagnostics).toMatchObject({
      chunksSearched: receipt.chunkCount,
      hasEnoughEvidence: true,
      usageType: "provider"
    });
    expect(answer.diagnostics.sourcesReturned).toBe(answer.sources.length);
    expect(answer.diagnostics.topScore).toBeGreaterThan(0);
  });
});

async function importDemoArchive() {
  const repository = new MemoryContextGraphRepository();
  await repository.initialize();
  const service = new ImportService(repository);
  const prepared = await service.previewFile(createDemoArchiveFile());
  const receipt = await service.confirmImport(prepared);

  return { repository, receipt, service, prepared };
}

async function expectSearchHit(
  repository: MemoryContextGraphRepository,
  query: string,
  conversationTitle: string
) {
  const results = await repository.searchMessages(query);
  expect(results.some((result) => result.conversationTitle === conversationTitle)).toBe(true);
}

class DemoArchiveProvider implements RagAiProvider {
  readonly name = "Mock" as const;

  async hasApiKey() {
    return true;
  }

  async embedTexts(texts: string[]) {
    return texts.map((text) => {
      const normalized = text.toLowerCase();
      return [
        scoreTerms(normalized, ["manual indexing", "build rag index", "indexing manual", "manual"]),
        scoreTerms(normalized, ["gemini free tier", "fake data", "api key"]),
        scoreTerms(normalized, ["source transparency", "answer evidence", "top retrieval scores"])
      ];
    });
  }

  async generateAnswer(): Promise<RagGenerateResult> {
    return {
      text: "The archive says indexing stays manual so demos are predictable and Gemini API calls are never surprising. [S1]",
      usage: {
        inputTokens: 90,
        outputTokens: 22,
        totalTokens: 112
      }
    };
  }

  async testConnection() {
    return;
  }
}

function scoreTerms(text: string, terms: string[]): number {
  const score = terms.reduce((total, term) => (text.includes(term) ? total + 1 : total), 0);
  return score > 0 ? score : 0.01;
}
