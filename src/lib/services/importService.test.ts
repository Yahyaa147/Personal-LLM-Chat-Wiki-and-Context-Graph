import { describe, expect, it } from "vitest";
import { MemoryContextGraphRepository } from "../db/memoryRepository";
import type { MessageRecordInput } from "../db/types";
import { ImportService } from "./importService";
import { ChunkService } from "./chunkService";

const fakeClaudeExport = JSON.stringify([
  {
    uuid: "conversation-1",
    name: "Planning a small library",
    created_at: "2024-01-01T10:00:00Z",
    updated_at: "2024-01-01T10:10:00Z",
    chat_messages: [
      {
        uuid: "message-1",
        sender: "human",
        text: "Help me plan a tiny reading library.",
        created_at: "2024-01-01T10:00:00Z"
      },
      {
        uuid: "message-2",
        sender: "assistant",
        text: "Start with shelves, labels, and a simple checkout notebook.",
        created_at: "2024-01-01T10:01:00Z"
      }
    ]
  }
]);

const searchableClaudeExport = JSON.stringify([
  {
    uuid: "title-only",
    name: "Roadmap planning",
    created_at: "2024-02-01T10:00:00Z",
    updated_at: "2024-02-01T10:10:00Z",
    chat_messages: [
      {
        uuid: "title-message-1",
        sender: "human",
        text: "Can you help organize the next few milestones?",
        created_at: "2024-02-01T10:00:00Z"
      },
      {
        uuid: "title-message-2",
        sender: "assistant",
        text: "Start with the highest-risk milestone.",
        created_at: "2024-02-01T10:01:00Z"
      }
    ]
  },
  {
    uuid: "content-only",
    name: "House notes",
    created_at: "2024-02-02T10:00:00Z",
    updated_at: "2024-02-02T10:10:00Z",
    chat_messages: [
      {
        uuid: "content-message-1",
        sender: "human",
        text: "Please help me review the budget categories.",
        created_at: "2024-02-02T10:00:00Z"
      }
    ]
  },
  {
    uuid: "title-budget",
    name: "Budget planning",
    created_at: "2024-02-03T10:00:00Z",
    updated_at: "2024-02-03T10:10:00Z",
    chat_messages: [
      {
        uuid: "budget-title-message-1",
        sender: "human",
        text: "Can you structure the monthly categories?",
        created_at: "2024-02-03T10:00:00Z"
      }
    ]
  }
]);

const mixedClaudeExport = JSON.stringify([
  {
    uuid: "conversation-valid",
    name: "Valid mixed conversation",
    chat_messages: [
      {
        uuid: "message-valid-1",
        sender: "human",
        text: "This one should import."
      }
    ]
  },
  {
    uuid: "conversation-empty",
    name: "Empty mixed conversation",
    chat_messages: []
  }
]);

const fakeClaudeUsersExport = JSON.stringify([
  {
    uuid: "user-1",
    email_address: "person@example.com",
    full_name: "Example Person",
    created_at: "2024-01-01T00:00:00Z"
  }
]);

describe("ImportService", () => {
  it("imports fake Claude JSON into source imports, conversations, messages, chunks, and jobs", async () => {
    const repository = new MemoryContextGraphRepository();
    await repository.initialize();
    const service = new ImportService(repository);

    const prepared = await service.previewFile({
      filename: "fake-claude.json",
      text: fakeClaudeExport
    });
    const receipt = await service.confirmImport(prepared);

    expect(receipt.conversationCount).toBe(1);
    expect(receipt.messageCount).toBe(2);
    expect(receipt.chunkCount).toBeGreaterThan(0);
    expect(repository.getChunkCount()).toBe(receipt.chunkCount);
    expect(repository.getProcessingJobCount()).toBe(1);
    expect(repository.getRecordCounts()).toEqual({
      sourceImports: 1,
      conversations: 1,
      messages: 2,
      chunks: receipt.chunkCount,
      processingJobs: 1
    });

    const conversations = await repository.listConversations();
    expect(conversations).toHaveLength(1);
    expect(conversations[0].title).toBe("Planning a small library");

    const detail = await repository.getConversation(conversations[0].id);
    expect(detail?.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(detail?.messages.map((message) => message.orderIndex)).toEqual([0, 1]);
  });

  it("detects duplicate file hashes without creating a second import", async () => {
    const repository = new MemoryContextGraphRepository();
    await repository.initialize();
    const service = new ImportService(repository);

    const prepared = await service.previewFile({
      filename: "fake-claude.json",
      text: fakeClaudeExport
    });
    await service.confirmImport(prepared);
    const duplicateReceipt = await service.confirmImport(prepared);

    expect(duplicateReceipt.duplicateSourceId).toBeTruthy();
    expect(duplicateReceipt.skippedConversationCount).toBe(1);
    expect(duplicateReceipt.skippedMessageCount).toBe(2);
    expect(await repository.listConversations()).toHaveLength(1);
  });

  it("allows the same file to be imported again after its prior import is deleted", async () => {
    const repository = new MemoryContextGraphRepository();
    await repository.initialize();
    const service = new ImportService(repository);

    const prepared = await service.previewFile({
      filename: "fake-claude.json",
      text: fakeClaudeExport
    });
    const firstReceipt = await service.confirmImport(prepared);

    await repository.deleteImport(firstReceipt.sourceId);
    const secondReceipt = await service.confirmImport(prepared);

    expect(secondReceipt.duplicateSourceId).toBeUndefined();
    expect(secondReceipt.conversationCount).toBe(1);
    expect(await repository.listConversations()).toHaveLength(1);
  });

  it("rejects users.json before any database records are written", async () => {
    const repository = new MemoryContextGraphRepository();
    await repository.initialize();
    const service = new ImportService(repository);

    await expect(
      service.previewFile({
        filename: "users.json",
        text: fakeClaudeUsersExport
      })
    ).rejects.toThrow("This appears to be a Claude users.json metadata file");

    expect(repository.getRecordCounts()).toEqual({
      sourceImports: 0,
      conversations: 0,
      messages: 0,
      chunks: 0,
      processingJobs: 0
    });
  });

  it("reports skipped malformed conversations on a successful import", async () => {
    const repository = new MemoryContextGraphRepository();
    await repository.initialize();
    const service = new ImportService(repository);

    const prepared = await service.previewFile({
      filename: "mixed-claude.json",
      text: mixedClaudeExport
    });
    const receipt = await service.confirmImport(prepared);

    expect(receipt.conversationCount).toBe(1);
    expect(receipt.messageCount).toBe(1);
    expect(receipt.skippedConversationCount).toBe(1);
    expect(receipt.skippedConversationReasons).toEqual(["Skipped 1 conversation because it has 0 messages."]);
    expect(repository.getRecordCounts()).toMatchObject({
      sourceImports: 1,
      conversations: 1,
      messages: 1,
      processingJobs: 1
    });
  });

  it("rolls back all import records when a mid-import write fails", async () => {
    const repository = new FailingAfterMessagesRepository();
    await repository.initialize();
    const service = new ImportService(repository);

    const prepared = await service.previewFile({
      filename: "fake-claude.json",
      text: fakeClaudeExport
    });

    await expect(service.confirmImport(prepared)).rejects.toThrow("Database write failed. The import was rolled back.");
    expect(repository.getRecordCounts()).toEqual({
      sourceImports: 0,
      conversations: 0,
      messages: 0,
      chunks: 0,
      processingJobs: 0
    });
  });

  it("returns title-only search matches", async () => {
    const repository = await importSearchableFixture();

    const results = await repository.searchMessages("roadmap");

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      conversationTitle: "Roadmap planning",
      matchedField: "title"
    });
  });

  it("returns both title and content search matches for a shared term", async () => {
    const repository = await importSearchableFixture();

    const results = await repository.searchMessages("budget");

    expect(results.map((result) => result.matchedField)).toEqual(["title", "content"]);
    expect(results.map((result) => result.conversationTitle)).toEqual(["Budget planning", "House notes"]);
  });

  it("uses the first conversation message as the landing point for title-only matches", async () => {
    const repository = await importSearchableFixture();

    const [result] = await repository.searchMessages("roadmap");
    const detail = await repository.getConversation(result.conversationId);

    expect(result.messageId).toBe(detail?.messages[0]?.id);
  });
});

describe("ChunkService", () => {
  it("generates deterministic chunk content hashes", () => {
    const service = new ChunkService();
    const conversation = { id: "conv_test", title: "Deterministic chunks" };
    const messages = [
      {
        id: "msg_1",
        role: "user" as const,
        orderIndex: 0,
        content: "Please explain how local-first archives should be organized."
      },
      {
        id: "msg_2",
        role: "assistant" as const,
        orderIndex: 1,
        content: "Keep raw imports, normalized messages, chunks, and derived metadata separate."
      }
    ];

    const first = service.chunkConversation(conversation, messages, "2024-01-01T00:00:00Z");
    const second = service.chunkConversation(conversation, messages, "2024-01-01T00:00:00Z");

    expect(first.map((chunk) => chunk.contentHash)).toEqual(second.map((chunk) => chunk.contentHash));
    expect(first.map((chunk) => chunk.id)).toEqual(second.map((chunk) => chunk.id));
  });
});

class FailingAfterMessagesRepository extends MemoryContextGraphRepository {
  async saveMessages(records: MessageRecordInput[]): Promise<void> {
    await super.saveMessages(records);
    throw new Error("Simulated mid-import write failure");
  }
}

async function importSearchableFixture(): Promise<MemoryContextGraphRepository> {
  const repository = new MemoryContextGraphRepository();
  await repository.initialize();
  const service = new ImportService(repository);
  const prepared = await service.previewFile({
    filename: "searchable-claude.json",
    text: searchableClaudeExport
  });

  await service.confirmImport(prepared);
  return repository;
}
