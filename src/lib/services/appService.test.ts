import { describe, expect, it } from "vitest";
import { MemoryContextGraphRepository } from "../db/memoryRepository";
import { AppService } from "./appService";

describe("AppService", () => {
  it("builds graph RAG indexes only for the current graph scope", async () => {
    const repository = await buildRepository();
    const service = new AppService(repository);

    const receipt = await service.buildGraphRagIndex({ query: "New graph" });
    const scopedStatus = await repository.getRagIndexStatus(
      "Mock",
      "gemini-embedding-001",
      "gemini-3.1-flash-lite",
      true,
      ["conv-new"]
    );
    const outsideStatus = await repository.getRagIndexStatus(
      "Mock",
      "gemini-embedding-001",
      "gemini-3.1-flash-lite",
      true,
      ["conv-old"]
    );
    const globalStatus = await repository.getRagIndexStatus(
      "Mock",
      "gemini-embedding-001",
      "gemini-3.1-flash-lite",
      true
    );

    expect(receipt).toMatchObject({
      totalChunks: 1,
      embeddedChunks: 1,
      missingChunks: 0,
      staleChunks: 0
    });
    expect(scopedStatus.ready).toBe(true);
    expect(outsideStatus).toMatchObject({ embeddedChunks: 0, missingChunks: 1, ready: false });
    expect(globalStatus).toMatchObject({ totalChunks: 2, embeddedChunks: 1, missingChunks: 1, ready: false });
  });

  it("does not fall back to full-archive indexing when the graph scope is empty", async () => {
    const repository = await buildRepository();
    const service = new AppService(repository);

    const receipt = await service.buildGraphRagIndex({ query: "no matching graph conversations" });
    const globalStatus = await repository.getRagIndexStatus(
      "Mock",
      "gemini-embedding-001",
      "gemini-3.1-flash-lite",
      true
    );

    expect(receipt).toMatchObject({
      totalChunks: 0,
      embeddedChunks: 0,
      missingChunks: 0,
      staleChunks: 0
    });
    expect(globalStatus).toMatchObject({ totalChunks: 2, embeddedChunks: 0, missingChunks: 2 });
  });
});

async function buildRepository(): Promise<MemoryContextGraphRepository> {
  const repository = new MemoryContextGraphRepository();
  await repository.initialize();
  await repository.createSourceImport({
    id: "import-1",
    source: "Claude",
    fileName: "demo.json",
    fileHash: "hash-1",
    status: "imported",
    importedAt: "2024-01-01T00:00:00.000Z"
  });

  await saveConversation(repository, "conv-old", "Old graph conversation", "2024-01-01T00:00:00.000Z");
  await saveConversation(repository, "conv-new", "New graph conversation", "2024-01-02T00:00:00.000Z");
  return repository;
}

async function saveConversation(
  repository: MemoryContextGraphRepository,
  conversationId: string,
  title: string,
  updatedAt: string
): Promise<void> {
  await repository.saveConversation({
    id: conversationId,
    sourceImportId: "import-1",
    source: "Claude",
    title,
    updatedAt,
    messageCount: 1,
    importedAt: updatedAt
  });
  await repository.saveMessages([
    {
      id: `msg-${conversationId}`,
      conversationId,
      role: "assistant",
      content: `${title} content.`,
      orderIndex: 0,
      contentHash: `message-hash-${conversationId}`
    }
  ]);
  await repository.saveChunks([
    {
      id: `chunk-${conversationId}`,
      conversationId,
      messageId: `msg-${conversationId}`,
      chunkIndex: 0,
      text: `assistant: ${title} content.`,
      tokenCount: 8,
      contentHash: `chunk-hash-${conversationId}`,
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: updatedAt
    }
  ]);
}
