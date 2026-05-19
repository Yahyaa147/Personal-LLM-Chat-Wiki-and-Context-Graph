import { describe, expect, it } from "vitest";
import { MemoryContextGraphRepository } from "../db/memoryRepository";
import type { ConversationSummary } from "../types";
import type { RagAiProvider, RagGenerateResult } from "./ragProvider";
import {
  GraphService,
  buildConversationVectors,
  parseGraphLabels,
  rankConversationEdges
} from "./graphService";

describe("GraphService utilities", () => {
  it("aggregates conversation vectors with token weighting and normalization", () => {
    const [vector] = buildConversationVectors(
      [conversation("conv-a", "A")],
      [
        embeddedChunk("chunk-a-1", "conv-a", [1, 0], 3),
        embeddedChunk("chunk-a-2", "conv-a", [0, 1], 1)
      ]
    );

    expect(vector.vector[0]).toBeCloseTo(0.9486, 3);
    expect(vector.vector[1]).toBeCloseTo(0.3162, 3);
    expect(vector.tokenWeight).toBe(4);
  });

  it("ranks deterministic top-k undirected edges", () => {
    const vectors = buildConversationVectors(
      [
        conversation("conv-a", "A"),
        conversation("conv-b", "B"),
        conversation("conv-c", "C")
      ],
      [
        embeddedChunk("chunk-a", "conv-a", [1, 0], 1),
        embeddedChunk("chunk-b", "conv-b", [0.99, 0.01], 1),
        embeddedChunk("chunk-c", "conv-c", [0.98, 0.02], 1)
      ]
    );

    const edges = rankConversationEdges(vectors, 0.9, 1);

    expect(edges).toHaveLength(1);
    expect([edges[0].source.conversation.id, edges[0].target.conversation.id]).toEqual(["conv-a", "conv-b"]);
  });

  it("changes edge count when threshold changes", () => {
    const vectors = buildConversationVectors(
      [
        conversation("conv-a", "A"),
        conversation("conv-b", "B"),
        conversation("conv-c", "C")
      ],
      [
        embeddedChunk("chunk-a", "conv-a", [1, 0], 1),
        embeddedChunk("chunk-b", "conv-b", [0.9, 0.1], 1),
        embeddedChunk("chunk-c", "conv-c", [0, 1], 1)
      ]
    );

    expect(rankConversationEdges(vectors, 0.7, 4)).toHaveLength(1);
    expect(rankConversationEdges(vectors, 0.995, 4)).toHaveLength(0);
  });

  it("ignores mixed-dimension embeddings safely", () => {
    const vectors = buildConversationVectors(
      [
        conversation("conv-a", "A"),
        conversation("conv-b", "B"),
        conversation("conv-c", "C")
      ],
      [
        embeddedChunk("chunk-a", "conv-a", [1, 0], 1),
        embeddedChunk("chunk-b", "conv-b", [0, 1], 1),
        embeddedChunk("chunk-c", "conv-c", [1, 1, 1], 1)
      ]
    );

    expect(vectors.map((vector) => vector.conversation.id)).toEqual(["conv-a", "conv-b"]);
  });

  it("parses Gemini graph labels from strict JSON", () => {
    const labels = parseGraphLabels(
      '{"communities":[{"communityId":"community-1","label":"RAG Indexing","summary":"Manual indexing and evidence status."}]}',
      {
        fingerprint: "fingerprint-1",
        provider: "Mock",
        model: "gemini-3.1-flash-lite",
        generatedAt: "2024-01-01T00:00:00.000Z",
        allowedCommunityIds: new Set(["community-1"])
      }
    );

    expect(labels).toEqual([
      {
        fingerprint: "fingerprint-1",
        provider: "Mock",
        model: "gemini-3.1-flash-lite",
        communityId: "community-1",
        label: "RAG Indexing",
        summary: "Manual indexing and evidence status.",
        generatedAt: "2024-01-01T00:00:00.000Z"
      }
    ]);
  });
});

describe("GraphService", () => {
  it("excludes stale and missing embeddings through the repository", async () => {
    const repository = await buildGraphRepository(undefined, false);
    await repository.saveChunkEmbeddings([
      embedding("chunk-a", [1, 0], "chunk-hash-a"),
      embedding("chunk-b", [0.9, 0.1], "old-hash")
    ]);

    const service = new GraphService(repository, new LabelProvider());
    const snapshot = await service.getConversationGraph({ includeAiLabels: false });

    expect(snapshot.status).toBe("partial_index");
    expect(snapshot.nodes.map((node) => node.id)).toEqual(["conv-a"]);
    expect(snapshot.stats.embeddedConversations).toBe(1);
    expect(snapshot.stats.indexEmbeddedChunks).toBe(1);
    expect(snapshot.stats.indexMissingChunks).toBe(1);
    expect(snapshot.stats.indexStaleChunks).toBe(1);
  });

  it("assigns Louvain communities from similarity edges", async () => {
    const repository = await buildGraphRepository([
      ["conv-a", "A", [1, 0]],
      ["conv-b", "B", [0.99, 0.01]],
      ["conv-c", "C", [0, 1]],
      ["conv-d", "D", [0.01, 0.99]]
    ]);

    const service = new GraphService(repository, new LabelProvider());
    const snapshot = await service.getConversationGraph({ similarityThreshold: 0.95, includeAiLabels: false });

    expect(snapshot.status).toBe("ready");
    expect(snapshot.edges).toHaveLength(2);
    expect(snapshot.communities.filter((community) => community.nodeIds.length === 2)).toHaveLength(2);
  });

  it("generates and caches Gemini community labels", async () => {
    const repository = await buildGraphRepository([
      ["conv-a", "A", [1, 0]],
      ["conv-b", "B", [0.99, 0.01]]
    ]);
    const provider = new LabelProvider();
    const service = new GraphService(repository, provider);

    const first = await service.getConversationGraph({ similarityThreshold: 0.95 });
    const second = await service.getConversationGraph({ similarityThreshold: 0.95 });

    expect(first.labelStatus).toBe("generated");
    expect(first.communities[0]?.label?.label).toBe("RAG Indexing");
    expect(second.labelStatus).toBe("cached");
    expect(provider.generateCalls).toBe(1);
  });

  it("does not block graph output or cache partial labels when label generation fails", async () => {
    const repository = await buildGraphRepository([
      ["conv-a", "A", [1, 0]],
      ["conv-b", "B", [0.99, 0.01]]
    ]);
    const service = new GraphService(repository, new FailingLabelProvider());

    const snapshot = await service.getConversationGraph({ similarityThreshold: 0.95 });
    const cached = await repository.getConversationGraphLabels(
      snapshot.fingerprint,
      snapshot.provider,
      snapshot.answerModel
    );

    expect(snapshot.status).toBe("ready");
    expect(snapshot.labelStatus).toBe("error");
    expect(cached).toEqual([]);
  });
});

class LabelProvider implements RagAiProvider {
  readonly name = "Mock" as const;
  generateCalls = 0;

  async hasApiKey() {
    return true;
  }

  async embedTexts(texts: string[]) {
    return texts.map(() => [1, 0]);
  }

  async generateAnswer(): Promise<RagGenerateResult> {
    this.generateCalls += 1;
    return {
      text: JSON.stringify({
        communities: [
          {
            communityId: "community-1",
            label: "RAG Indexing",
            summary: "Manual indexing and evidence status."
          }
        ]
      })
    };
  }

  async testConnection() {
    return;
  }
}

class FailingLabelProvider extends LabelProvider {
  async generateAnswer(): Promise<RagGenerateResult> {
    this.generateCalls += 1;
    return {
      text: "not-json"
    };
  }
}

async function buildGraphRepository(
  items: [id: string, title: string, vector: number[]][] = [["conv-a", "A", [1, 0]], ["conv-b", "B", [0.9, 0.1]], ["conv-c", "C", [0, 1]]],
  saveEmbeddings = true
): Promise<MemoryContextGraphRepository> {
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

  for (const [index, [id, title, vector]] of items.entries()) {
    await repository.saveConversation({
      id,
      sourceImportId: "import-1",
      source: "Claude",
      title,
      createdAt: `2024-01-0${index + 1}T00:00:00.000Z`,
      updatedAt: `2024-01-0${index + 1}T00:10:00.000Z`,
      messageCount: 1,
      importedAt: "2024-01-01T00:00:00.000Z"
    });
    await repository.saveMessages([
      {
        id: `msg-${id}`,
        conversationId: id,
        role: "assistant",
        content: `${title} semantic content`,
        orderIndex: 0,
        contentHash: `message-hash-${id}`
      }
    ]);
    await repository.saveChunks([
      {
        id: `chunk-${id.slice(-1)}`,
        conversationId: id,
        messageId: `msg-${id}`,
        chunkIndex: 0,
        text: `assistant: ${title} semantic content`,
        tokenCount: 10,
        contentHash: `chunk-hash-${id.slice(-1)}`,
        createdAt: "2024-01-01T00:00:00.000Z"
      }
    ]);
    if (saveEmbeddings) {
      await repository.saveChunkEmbeddings([
        embedding(`chunk-${id.slice(-1)}`, vector, `chunk-hash-${id.slice(-1)}`)
      ]);
    }
  }

  return repository;
}

function conversation(id: string, title: string): ConversationSummary {
  return {
    id,
    sourceType: "Claude",
    filename: "demo.json",
    title,
    messageCount: 1,
    isFavorite: false,
    preview: `${title} preview`
  };
}

function embeddedChunk(id: string, conversationId: string, vector: number[], tokenCount: number) {
  return {
    id,
    conversationId,
    messageId: `msg-${id}`,
    text: `${id} text`,
    tokenCount,
    contentHash: `hash-${id}`,
    conversationTitle: conversationId,
    role: "assistant" as const,
    vector,
    dimensions: vector.length,
    embeddedAt: "2024-01-01T00:00:00.000Z"
  };
}

function embedding(chunkId: string, vector: number[], contentHash: string) {
  return {
    chunkId,
    provider: "Mock" as const,
    model: "gemini-embedding-001",
    dimensions: vector.length,
    vector,
    contentHash,
    embeddedAt: "2024-01-01T00:00:00.000Z"
  };
}
