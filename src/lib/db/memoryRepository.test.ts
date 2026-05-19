import { describe, expect, it } from "vitest";
import { MemoryContextGraphRepository } from "./memoryRepository";

describe("MemoryContextGraphRepository import summaries", () => {
  it("lists completed imports with live aggregate counts, newest first", async () => {
    const repository = await buildRepositoryFixture();

    const imports = await repository.listImports();

    expect(imports).toEqual([
      {
        id: "import_beta",
        source: "Claude",
        filename: "beta.json",
        importedAt: "2024-02-01T00:00:00.000Z",
        conversationCount: 1,
        messageCount: 1,
        chunkCount: 1
      },
      {
        id: "import_alpha",
        source: "Claude",
        filename: "alpha.json",
        importedAt: "2024-01-01T00:00:00.000Z",
        conversationCount: 2,
        messageCount: 3,
        chunkCount: 2
      }
    ]);
  });

  it("returns details for one imported source only", async () => {
    const repository = await buildRepositoryFixture();

    await expect(repository.getImportDetails("import_alpha")).resolves.toEqual({
      id: "import_alpha",
      source: "Claude",
      filename: "alpha.json",
      importedAt: "2024-01-01T00:00:00.000Z",
      conversationCount: 2,
      messageCount: 3,
      chunkCount: 2
    });
    await expect(repository.getImportDetails("import_pending")).resolves.toBeUndefined();
    await expect(repository.getImportDetails("missing")).resolves.toBeUndefined();
  });

  it("returns only conversations that belong to the requested imported source", async () => {
    const repository = await buildRepositoryFixture();

    const conversations = await repository.getConversationsByImport("import_alpha");

    expect(conversations.map((conversation) => conversation.id)).toEqual(["conversation_alpha_2", "conversation_alpha_1"]);
    expect(conversations.every((conversation) => conversation.filename === "alpha.json")).toBe(true);
    await expect(repository.getConversationsByImport("import_pending")).resolves.toEqual([]);
  });

  it("toggles the favorite flag on conversation summaries and details", async () => {
    const repository = await buildRepositoryFixture();

    await repository.toggleConversationFavorite("conversation_alpha_1", true);

    const conversations = await repository.getConversationsByImport("import_alpha");
    expect(conversations.find((conversation) => conversation.id === "conversation_alpha_1")?.isFavorite).toBe(true);
    await expect(repository.getConversation("conversation_alpha_1")).resolves.toMatchObject({
      id: "conversation_alpha_1",
      isFavorite: true
    });

    await repository.toggleConversationFavorite("conversation_alpha_1", false);
    await expect(repository.getConversation("conversation_alpha_1")).resolves.toMatchObject({
      id: "conversation_alpha_1",
      isFavorite: false
    });
  });

  it("returns aggregate archive stats", async () => {
    const repository = await buildRepositoryFixture();
    await repository.toggleConversationFavorite("conversation_alpha_1", true);

    const stats = await repository.getArchiveStats();

    expect(stats.overview).toEqual({
      importCount: 2,
      conversationCount: 3,
      messageCount: 4,
      chunkCount: 3,
      favoriteConversationCount: 1
    });
    expect(stats.sourceBreakdown).toEqual([{ source: "Claude", conversationCount: 3 }]);
    expect(stats.messagesByRole).toEqual([
      { role: "user", messageCount: 3 },
      { role: "assistant", messageCount: 1 }
    ]);
    expect(stats.topConversations[0]).toMatchObject({
      id: "conversation_alpha_1",
      messageCount: 2
    });
    expect(stats.recentImports.map((sourceImport) => sourceImport.id)).toEqual(["import_beta", "import_alpha"]);
    expect(stats.dataQuality).toEqual({
      emptyConversationCount: 0,
      emptyImportCount: 0,
      zeroMessageImportCount: 0,
      noPreviewConversationCount: 0,
      untitledConversationCount: 0,
      invalidImportRecordCount: 0
    });
  });

  it("deletes one import with its related rows and preserves other imports", async () => {
    const repository = await buildRepositoryFixture();

    await repository.deleteImport("import_alpha");

    await expect(repository.getImportDetails("import_alpha")).resolves.toBeUndefined();
    expect((await repository.listImports()).map((item) => item.id)).toEqual(["import_beta"]);
    expect(await repository.getConversationsByImport("import_alpha")).toEqual([]);
    expect((await repository.getConversationsByImport("import_beta")).map((conversation) => conversation.id)).toEqual([
      "conversation_beta_1"
    ]);
    expect(repository.getRecordCounts()).toEqual({
      sourceImports: 2,
      conversations: 2,
      messages: 2,
      chunks: 2,
      processingJobs: 1
    });
  });

  it("deletes an import that contains an empty conversation", async () => {
    const repository = await buildRepositoryFixture();

    await repository.createSourceImport({
      id: "import_empty",
      source: "Claude",
      fileName: "users.json",
      fileHash: "hash-empty",
      status: "imported",
      importedAt: "2024-04-01T00:00:00.000Z"
    });
    await repository.saveConversation({
      id: "conversation_empty",
      sourceImportId: "import_empty",
      source: "Claude",
      title: "Untitled conversation 1",
      messageCount: 0,
      importedAt: "2024-04-01T00:00:00.000Z"
    });

    await repository.deleteImport("import_empty");

    await expect(repository.getImportDetails("import_empty")).resolves.toBeUndefined();
    await expect(repository.getConversation("conversation_empty")).resolves.toBeUndefined();
    expect(repository.getRecordCounts()).toEqual({
      sourceImports: 3,
      conversations: 4,
      messages: 5,
      chunks: 4,
      processingJobs: 5
    });
  });

  it("rolls back deleteImport when cleanup fails partway through", async () => {
    const repository = await buildRepositoryFixture(new FailingDeleteSourceImportRepository());

    await expect(repository.deleteImport("import_alpha")).rejects.toThrow("Simulated import delete failure");

    await expect(repository.getImportDetails("import_alpha")).resolves.toMatchObject({
      id: "import_alpha",
      conversationCount: 2,
      messageCount: 3,
      chunkCount: 2
    });
    expect(repository.getRecordCounts()).toEqual({
      sourceImports: 3,
      conversations: 4,
      messages: 5,
      chunks: 4,
      processingJobs: 5
    });
  });

  it("deletes one conversation while preserving its import and sibling conversations", async () => {
    const repository = await buildRepositoryFixture();

    await repository.deleteConversation("conversation_alpha_1");

    await expect(repository.getConversation("conversation_alpha_1")).resolves.toBeUndefined();
    await expect(repository.getConversation("conversation_alpha_2")).resolves.toMatchObject({
      id: "conversation_alpha_2"
    });
    await expect(repository.getImportDetails("import_alpha")).resolves.toMatchObject({
      id: "import_alpha",
      conversationCount: 1,
      messageCount: 1,
      chunkCount: 1
    });
    expect(repository.getRecordCounts()).toEqual({
      sourceImports: 3,
      conversations: 3,
      messages: 3,
      chunks: 3,
      processingJobs: 2
    });
  });

  it("tracks missing and stale chunk embeddings for the RAG index", async () => {
    const repository = await buildRepositoryFixture();

    await repository.saveChunkEmbeddings([
      {
        chunkId: "chunk_alpha_1",
        provider: "Gemini",
        model: "gemini-embedding-001",
        dimensions: 2,
        vector: [1, 0],
        contentHash: "chunk-hash-alpha-1",
        embeddedAt: "2024-01-03T00:00:00.000Z"
      },
      {
        chunkId: "chunk_alpha_2",
        provider: "Gemini",
        model: "gemini-embedding-001",
        dimensions: 2,
        vector: [0.8, 0.2],
        contentHash: "old-hash",
        embeddedAt: "2024-01-04T00:00:00.000Z"
      }
    ]);

    await expect(
      repository.getRagIndexStatus("Gemini", "gemini-embedding-001", "gemini-3.1-flash-lite", true)
    ).resolves.toMatchObject({
      totalChunks: 3,
      embeddedChunks: 1,
      missingChunks: 1,
      staleChunks: 1,
      ready: false,
      lastEmbeddedAt: "2024-01-04T00:00:00.000Z"
    });

    await expect(repository.listChunksNeedingEmbedding("Gemini", "gemini-embedding-001", 10)).resolves.toEqual([
      expect.objectContaining({ id: "chunk_alpha_2" }),
      expect.objectContaining({ id: "chunk_beta_1" })
    ]);
  });

  it("returns lexical chunk hits for hybrid RAG search", async () => {
    const repository = await buildRepositoryFixture();

    const results = await repository.searchChunksByKeyword("beta chunk", 10);

    expect(results[0]).toMatchObject({
      id: "chunk_beta_1",
      conversationTitle: "Beta one",
      role: "user"
    });
  });

  it("removes embeddings when deleting their conversation", async () => {
    const repository = await buildRepositoryFixture();
    await repository.saveChunkEmbeddings([
      {
        chunkId: "chunk_alpha_1",
        provider: "Gemini",
        model: "gemini-embedding-001",
        dimensions: 2,
        vector: [1, 0],
        contentHash: "chunk-hash-alpha-1",
        embeddedAt: "2024-01-03T00:00:00.000Z"
      }
    ]);

    expect(repository.getEmbeddingCount()).toBe(1);

    await repository.deleteConversation("conversation_alpha_1");

    expect(repository.getEmbeddingCount()).toBe(0);
  });

  it("caches graph labels by fingerprint, provider, and model", async () => {
    const repository = await buildRepositoryFixture();

    await repository.saveConversationGraphLabels([
      {
        fingerprint: "fingerprint-1",
        provider: "Mock",
        model: "gemini-3.1-flash-lite",
        communityId: "community-1",
        label: "RAG Indexing",
        summary: "Manual indexing and evidence status.",
        generatedAt: "2024-01-05T00:00:00.000Z"
      }
    ]);

    await expect(repository.getConversationGraphLabels("fingerprint-1", "Mock", "gemini-3.1-flash-lite")).resolves.toEqual([
      {
        fingerprint: "fingerprint-1",
        provider: "Mock",
        model: "gemini-3.1-flash-lite",
        communityId: "community-1",
        label: "RAG Indexing",
        summary: "Manual indexing and evidence status.",
        generatedAt: "2024-01-05T00:00:00.000Z"
      }
    ]);
  });

  it("misses graph label cache when the graph fingerprint changes", async () => {
    const repository = await buildRepositoryFixture();

    await repository.saveConversationGraphLabels([
      {
        fingerprint: "fingerprint-1",
        provider: "Mock",
        model: "gemini-3.1-flash-lite",
        communityId: "community-1",
        label: "RAG Indexing",
        summary: "Manual indexing and evidence status.",
        generatedAt: "2024-01-05T00:00:00.000Z"
      }
    ]);

    await expect(repository.getConversationGraphLabels("fingerprint-2", "Mock", "gemini-3.1-flash-lite")).resolves.toEqual([]);
  });
});

async function buildRepositoryFixture(
  repository: MemoryContextGraphRepository = new MemoryContextGraphRepository()
): Promise<MemoryContextGraphRepository> {
  await repository.initialize();

  await repository.createSourceImport({
    id: "import_alpha",
    source: "Claude",
    fileName: "alpha.json",
    fileHash: "hash-alpha",
    status: "imported",
    importedAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.createSourceImport({
    id: "import_beta",
    source: "Claude",
    fileName: "beta.json",
    fileHash: "hash-beta",
    status: "imported",
    importedAt: "2024-02-01T00:00:00.000Z"
  });
  await repository.createSourceImport({
    id: "import_pending",
    source: "Claude",
    fileName: "pending.json",
    fileHash: "hash-pending",
    status: "importing",
    importedAt: "2024-03-01T00:00:00.000Z"
  });

  await repository.saveConversation({
    id: "conversation_alpha_1",
    sourceImportId: "import_alpha",
    source: "Claude",
    title: "Alpha one",
    createdAt: "2024-01-01T01:00:00.000Z",
    updatedAt: "2024-01-01T01:05:00.000Z",
    messageCount: 2,
    importedAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.saveConversation({
    id: "conversation_alpha_2",
    sourceImportId: "import_alpha",
    source: "Claude",
    title: "Alpha two",
    createdAt: "2024-01-02T01:00:00.000Z",
    updatedAt: "2024-01-02T01:05:00.000Z",
    messageCount: 1,
    importedAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.saveConversation({
    id: "conversation_beta_1",
    sourceImportId: "import_beta",
    source: "Claude",
    title: "Beta one",
    createdAt: "2024-02-01T01:00:00.000Z",
    updatedAt: "2024-02-01T01:05:00.000Z",
    messageCount: 1,
    importedAt: "2024-02-01T00:00:00.000Z"
  });
  await repository.saveConversation({
    id: "conversation_pending_1",
    sourceImportId: "import_pending",
    source: "Claude",
    title: "Pending one",
    createdAt: "2024-03-01T01:00:00.000Z",
    updatedAt: "2024-03-01T01:05:00.000Z",
    messageCount: 1,
    importedAt: "2024-03-01T00:00:00.000Z"
  });

  await repository.saveMessages([
    {
      id: "message_alpha_1",
      conversationId: "conversation_alpha_1",
      role: "user",
      content: "Alpha message one",
      orderIndex: 0,
      createdAt: "2024-01-01T01:00:00.000Z",
      contentHash: "message-hash-alpha-1"
    },
    {
      id: "message_alpha_2",
      conversationId: "conversation_alpha_1",
      role: "assistant",
      content: "Alpha message two",
      orderIndex: 1,
      createdAt: "2024-01-01T01:01:00.000Z",
      contentHash: "message-hash-alpha-2"
    },
    {
      id: "message_alpha_3",
      conversationId: "conversation_alpha_2",
      role: "user",
      content: "Alpha message three",
      orderIndex: 0,
      createdAt: "2024-01-02T01:00:00.000Z",
      contentHash: "message-hash-alpha-3"
    },
    {
      id: "message_beta_1",
      conversationId: "conversation_beta_1",
      role: "user",
      content: "Beta message one",
      orderIndex: 0,
      createdAt: "2024-02-01T01:00:00.000Z",
      contentHash: "message-hash-beta-1"
    },
    {
      id: "message_pending_1",
      conversationId: "conversation_pending_1",
      role: "user",
      content: "Pending message one",
      orderIndex: 0,
      createdAt: "2024-03-01T01:00:00.000Z",
      contentHash: "message-hash-pending-1"
    }
  ]);

  await repository.saveChunks([
    {
      id: "chunk_alpha_1",
      conversationId: "conversation_alpha_1",
      messageId: "message_alpha_1",
      chunkIndex: 0,
      text: "Alpha chunk one",
      tokenCount: 3,
      contentHash: "chunk-hash-alpha-1",
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: "2024-01-01T01:00:00.000Z"
    },
    {
      id: "chunk_alpha_2",
      conversationId: "conversation_alpha_2",
      messageId: "message_alpha_3",
      chunkIndex: 0,
      text: "Alpha chunk two",
      tokenCount: 3,
      contentHash: "chunk-hash-alpha-2",
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: "2024-01-02T01:00:00.000Z"
    },
    {
      id: "chunk_beta_1",
      conversationId: "conversation_beta_1",
      messageId: "message_beta_1",
      chunkIndex: 0,
      text: "Beta chunk one",
      tokenCount: 3,
      contentHash: "chunk-hash-beta-1",
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: "2024-02-01T01:00:00.000Z"
    },
    {
      id: "chunk_pending_1",
      conversationId: "conversation_pending_1",
      messageId: "message_pending_1",
      chunkIndex: 0,
      text: "Pending chunk one",
      tokenCount: 3,
      contentHash: "chunk-hash-pending-1",
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: "2024-03-01T01:00:00.000Z"
    }
  ]);

  await repository.createProcessingJob({
    id: "job_alpha_import",
    jobType: "chunk_import",
    targetType: "source_import",
    targetId: "import_alpha",
    status: "completed",
    createdAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.createProcessingJob({
    id: "job_alpha_conversation",
    jobType: "conversation_review",
    targetType: "conversation",
    targetId: "conversation_alpha_1",
    status: "completed",
    createdAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.createProcessingJob({
    id: "job_alpha_message",
    jobType: "message_review",
    targetType: "message",
    targetId: "message_alpha_1",
    status: "completed",
    createdAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.createProcessingJob({
    id: "job_alpha_chunk",
    jobType: "chunk_review",
    targetType: "chunk",
    targetId: "chunk_alpha_1",
    status: "completed",
    createdAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.createProcessingJob({
    id: "job_beta_import",
    jobType: "chunk_import",
    targetType: "source_import",
    targetId: "import_beta",
    status: "completed",
    createdAt: "2024-02-01T00:00:00.000Z"
  });

  return repository;
}

class FailingDeleteSourceImportRepository extends MemoryContextGraphRepository {
  async deleteSourceImport(id: string): Promise<void> {
    await super.deleteSourceImport(id);
    throw new Error("Simulated import delete failure");
  }
}
