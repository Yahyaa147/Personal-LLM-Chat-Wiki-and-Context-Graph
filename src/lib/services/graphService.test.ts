import { describe, expect, it } from "vitest";
import { MemoryContextGraphRepository } from "../db/memoryRepository";
import type { ConversationGraphCommunity, ConversationGraphEdge, ConversationGraphNode, ConversationSummary } from "../types";
import type { RagAiProvider, RagGenerateResult } from "./ragProvider";
import {
  GraphService,
  buildConversationVectors,
  layoutGraphNodes,
  parseGraphLabels,
  rankConversationEdges,
  rankConversationNeighborhood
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

  it("uses union top-k nearest neighbors instead of a strict global degree cap", () => {
    const vectors = buildConversationVectors(
      [
        conversation("conv-a", "A"),
        conversation("conv-b", "B"),
        conversation("conv-c", "C"),
        conversation("conv-d", "D")
      ],
      [
        embeddedChunk("chunk-a", "conv-a", [1, 0, 0, 0], 1),
        embeddedChunk("chunk-b", "conv-b", [0.8, 0.6, 0, 0], 1),
        embeddedChunk("chunk-c", "conv-c", [0.8, 0, 0.6, 0], 1),
        embeddedChunk("chunk-d", "conv-d", [0.8, 0, 0, 0.6], 1)
      ]
    );

    const edges = rankConversationEdges(vectors, 0.7, 1);

    expect(edges).toHaveLength(3);
    expect(edges.map((edge) => [edge.source.conversation.id, edge.target.conversation.id])).toEqual([
      ["conv-a", "conv-b"],
      ["conv-a", "conv-c"],
      ["conv-a", "conv-d"]
    ]);
  });

  it("uses minimum similarity as a filter while preserving hidden nearest neighbors", () => {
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

    const visible = rankConversationNeighborhood(vectors, 0.7, 2);
    const filtered = rankConversationNeighborhood(vectors, 0.995, 2);

    expect(visible.edges).toHaveLength(1);
    expect(filtered.edges).toHaveLength(0);
    expect(filtered.neighbors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          nodeId: "conv-a",
          neighborId: "conv-b",
          rank: 1,
          status: "filtered"
        })
      ])
    );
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

  it("keeps same-community nodes closer to their own cluster center", () => {
    const communities = [
      community("community-1", ["conv-a", "conv-b", "conv-c"]),
      community("community-2", ["conv-d", "conv-e", "conv-f"])
    ];
    const laidOut = layoutGraphNodes(
      [
        layoutNode("conv-a", "Alpha", "community-1", 2),
        layoutNode("conv-b", "Beta", "community-1", 1),
        layoutNode("conv-c", "Gamma", "community-1", 1),
        layoutNode("conv-d", "Delta", "community-2", 2),
        layoutNode("conv-e", "Epsilon", "community-2", 1),
        layoutNode("conv-f", "Zeta", "community-2", 1)
      ],
      communities,
      [
        graphEdge("edge-ab", "conv-a", "conv-b", 0.9),
        graphEdge("edge-de", "conv-d", "conv-e", 0.9)
      ]
    );
    const centers = communityCentroids(laidOut, communities);

    for (const node of laidOut) {
      const ownCenter = centers.get(node.communityId);
      const otherCenters = [...centers.entries()].filter(([communityId]) => communityId !== node.communityId);
      expect(ownCenter).toBeDefined();
      expect(otherCenters.length).toBeGreaterThan(0);
      const ownDistance = distance(node, ownCenter!);
      const nearestOtherDistance = Math.min(...otherCenters.map(([, center]) => distance(node, center)));
      expect(ownDistance).toBeLessThan(nearestOtherDistance);
    }
  });

  it("pulls bridge nodes toward linked communities without moving them out of their cluster", () => {
    const communities = [
      community("community-1", ["conv-a", "conv-b", "conv-bridge"]),
      community("community-2", ["conv-c", "conv-d"])
    ];
    const nodes = [
      layoutNode("conv-a", "Alpha", "community-1", 1),
      layoutNode("conv-b", "Beta", "community-1", 1),
      layoutNode("conv-bridge", "Bridge", "community-1", 2),
      layoutNode("conv-c", "Charlie", "community-2", 2),
      layoutNode("conv-d", "Delta", "community-2", 1)
    ];
    const localEdges = [graphEdge("edge-ab", "conv-a", "conv-b", 0.9), graphEdge("edge-cd", "conv-c", "conv-d", 0.9)];
    const withoutBridge = layoutGraphNodes(nodes, communities, localEdges);
    const withBridge = layoutGraphNodes(nodes, communities, [
      ...localEdges,
      graphEdge("edge-bridge-c", "conv-bridge", "conv-c", 0.82)
    ]);
    const centers = communityCentroids(withBridge, communities);
    const ownCenter = centers.get("community-1")!;
    const linkedCenter = centers.get("community-2")!;
    const bridgeWithout = withoutBridge.find((node) => node.id === "conv-bridge")!;
    const bridgeWith = withBridge.find((node) => node.id === "conv-bridge")!;

    expect(distance(bridgeWith, linkedCenter)).toBeLessThan(distance(bridgeWithout, linkedCenter));
    expect(distance(bridgeWith, ownCenter)).toBeLessThan(distance(bridgeWith, linkedCenter));
  });

  it("lays out graph nodes deterministically and handles isolated nodes", () => {
    const communities = [
      community("community-1", ["conv-a", "conv-b"]),
      community("community-2", ["conv-c"])
    ];
    const nodes = [
      layoutNode("conv-a", "Alpha", "community-1", 1),
      layoutNode("conv-b", "Beta", "community-1", 1),
      layoutNode("conv-c", "Isolated", "community-2", 0)
    ];
    const edges = [graphEdge("edge-ab", "conv-a", "conv-b", 0.9)];

    const first = layoutGraphNodes(nodes, communities, edges);
    const second = layoutGraphNodes(nodes, communities, edges);

    expect(first.map((node) => [node.id, node.x, node.y])).toEqual(second.map((node) => [node.id, node.x, node.y]));
    expect(first.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true);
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

  it("keeps communities and edge counts based on visible filtered edges only", async () => {
    const repository = await buildGraphRepository([
      ["conv-a", "A", [1, 0]],
      ["conv-b", "B", [0.8, 0.2]],
      ["conv-c", "C", [0, 1]]
    ]);

    const service = new GraphService(repository, new LabelProvider());
    const snapshot = await service.getConversationGraph({
      similarityThreshold: 0.995,
      maxEdgesPerNode: 2,
      includeAiLabels: false
    });

    expect(snapshot.edges).toHaveLength(0);
    expect(snapshot.stats.edgeCount).toBe(0);
    expect(snapshot.neighbors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ nodeId: "conv-a", neighborId: "conv-b", status: "filtered" })
      ])
    );
    expect(snapshot.communities.every((community) => community.nodeIds.length === 1)).toBe(true);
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

function layoutNode(
  id: string,
  title: string,
  communityId: string,
  degree: number
): ConversationGraphNode {
  return {
    id,
    title,
    sourceType: "Claude",
    filename: "demo.json",
    messageCount: 4,
    chunkCount: 1,
    degree,
    communityId,
    isFavorite: false,
    preview: `${title} preview`,
    x: 0,
    y: 0,
    size: 10,
    color: "#2563eb"
  };
}

function community(id: string, nodeIds: string[]): ConversationGraphCommunity {
  return {
    id,
    nodeIds,
    color: "#2563eb"
  };
}

function graphEdge(
  id: string,
  source: string,
  target: string,
  similarity: number
): ConversationGraphEdge {
  return {
    id,
    source,
    target,
    similarity,
    weight: similarity,
    width: 2,
    color: "rgba(100, 116, 139, 0.45)"
  };
}

function communityCentroids(
  nodes: ConversationGraphNode[],
  communities: ConversationGraphCommunity[]
): Map<string, { x: number; y: number }> {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));

  return new Map(
    communities.map((item) => {
      const communityNodes = item.nodeIds.flatMap((nodeId) => {
        const node = nodesById.get(nodeId);
        return node ? [node] : [];
      });
      const total = communityNodes.reduce(
        (sum, node) => ({ x: sum.x + node.x, y: sum.y + node.y }),
        { x: 0, y: 0 }
      );
      return [
        item.id,
        {
          x: total.x / Math.max(communityNodes.length, 1),
          y: total.y / Math.max(communityNodes.length, 1)
        }
      ];
    })
  );
}

function distance(
  left: { x: number; y: number },
  right: { x: number; y: number }
): number {
  return Math.sqrt((left.x - right.x) ** 2 + (left.y - right.y) ** 2);
}
