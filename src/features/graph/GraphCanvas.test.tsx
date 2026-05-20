import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationGraphSnapshot } from "../../lib/types";

const sigmaMock = vi.hoisted(() => {
  const instances: any[] = [];
  const Sigma = vi.fn(function (graph: any, container: HTMLElement, settings: any) {
    const listeners = new Map<string, (payload: any) => void>();
    const instance: any = {
      container,
      graph,
      settings,
      listeners,
      getGraph: vi.fn(() => graph),
      kill: vi.fn(),
      on: vi.fn((event: string, handler: (payload: any) => void) => {
        listeners.set(event, handler);
        return instance;
      }),
      refresh: vi.fn(() => instance)
    };

    instances.push(instance);
    return instance;
  });

  return { Sigma, instances };
});

const forceAtlasMock = vi.hoisted(() => ({
  assign: vi.fn()
}));

vi.mock("sigma", () => ({
  default: sigmaMock.Sigma
}));

vi.mock("graphology-layout-forceatlas2", () => ({
  default: forceAtlasMock
}));

import { GraphCanvas } from "./GraphCanvas";

describe("GraphCanvas", () => {
  beforeEach(() => {
    sigmaMock.Sigma.mockClear();
    sigmaMock.instances.length = 0;
    forceAtlasMock.assign.mockClear();
  });

  it("repaints node selection without recreating the Sigma renderer", () => {
    const snapshot = snapshotFixture();
    const { rerender } = render(
      <GraphCanvas
        snapshot={snapshot}
        onClearSelection={vi.fn()}
        onSelectEdge={vi.fn()}
        onSelectNode={vi.fn()}
      />
    );

    expect(sigmaMock.Sigma).toHaveBeenCalledTimes(1);
    expect(forceAtlasMock.assign).not.toHaveBeenCalled();
    const renderer = sigmaMock.instances[0];
    renderer.refresh.mockClear();

    rerender(
      <GraphCanvas
        snapshot={snapshot}
        selectedNodeId="conv-a"
        onClearSelection={vi.fn()}
        onSelectEdge={vi.fn()}
        onSelectNode={vi.fn()}
      />
    );

    expect(sigmaMock.Sigma).toHaveBeenCalledTimes(1);
    expect(renderer.kill).not.toHaveBeenCalled();
    expect(renderer.refresh).toHaveBeenCalledWith({
      partialGraph: {
        nodes: ["conv-a", "conv-b"],
        edges: ["edge-1"]
      },
      schedule: true
    });
    expect(renderer.settings.nodeReducer("conv-a", { color: "#2563eb", size: 10 })).toEqual(
      expect.objectContaining({
        color: "#2563eb",
        highlighted: true,
        size: 12
      })
    );
  });

  it("uses the latest click handlers without recreating the renderer", () => {
    const snapshot = snapshotFixture();
    const firstSelectNode = vi.fn();
    const nextSelectNode = vi.fn();
    const { rerender } = render(
      <GraphCanvas
        snapshot={snapshot}
        onClearSelection={vi.fn()}
        onSelectEdge={vi.fn()}
        onSelectNode={firstSelectNode}
      />
    );
    const renderer = sigmaMock.instances[0];

    rerender(
      <GraphCanvas
        snapshot={snapshot}
        onClearSelection={vi.fn()}
        onSelectEdge={vi.fn()}
        onSelectNode={nextSelectNode}
      />
    );
    renderer.listeners.get("clickNode")?.({ node: "conv-a" });

    expect(sigmaMock.Sigma).toHaveBeenCalledTimes(1);
    expect(firstSelectNode).not.toHaveBeenCalled();
    expect(nextSelectNode).toHaveBeenCalledWith("conv-a");
  });
});

function snapshotFixture(): ConversationGraphSnapshot {
  return {
    status: "ready",
    generatedAt: "2024-01-01T00:00:00.000Z",
    provider: "Mock",
    embeddingModel: "gemini-embedding-001",
    answerModel: "gemini-3.1-flash-lite",
    fingerprint: "fingerprint-ready",
    options: {
      similarityThreshold: 0.72,
      maxEdgesPerNode: 4,
      maxConversations: 1000,
      favoritesOnly: false,
      query: "",
      includeAiLabels: true
    },
    nodes: [
      {
        id: "conv-a",
        title: "Manual RAG index decision",
        sourceType: "Claude",
        filename: "demo.json",
        messageCount: 4,
        chunkCount: 2,
        degree: 1,
        communityId: "community-1",
        isFavorite: false,
        preview: "Manual indexing keeps demos predictable.",
        x: 0,
        y: 0,
        size: 10,
        color: "#2563eb"
      },
      {
        id: "conv-b",
        title: "Source transparency panel",
        sourceType: "Claude",
        filename: "demo.json",
        messageCount: 4,
        chunkCount: 2,
        degree: 1,
        communityId: "community-1",
        isFavorite: false,
        preview: "Evidence status shows the source chunks.",
        x: 1,
        y: 1,
        size: 10,
        color: "#2563eb"
      }
    ],
    edges: [
      {
        id: "edge-1",
        source: "conv-a",
        target: "conv-b",
        similarity: 0.91,
        weight: 0.91,
        width: 3,
        color: "rgba(100, 116, 139, 0.45)",
        sourceSnippet: "Manual indexing keeps demos predictable.",
        targetSnippet: "Evidence status shows the source chunks."
      }
    ],
    neighbors: [
      {
        nodeId: "conv-a",
        neighborId: "conv-b",
        rank: 1,
        similarity: 0.91,
        status: "visible",
        edgeId: "edge-1"
      },
      {
        nodeId: "conv-b",
        neighborId: "conv-a",
        rank: 1,
        similarity: 0.91,
        status: "visible",
        edgeId: "edge-1"
      }
    ],
    communities: [
      {
        id: "community-1",
        nodeIds: ["conv-a", "conv-b"],
        color: "#2563eb"
      }
    ],
    labelStatus: "disabled",
    stats: {
      totalConversations: 2,
      candidateConversations: 2,
      embeddedConversations: 2,
      cappedConversations: 2,
      embeddedChunks: 4,
      indexTotalChunks: 4,
      indexEmbeddedChunks: 4,
      indexMissingChunks: 0,
      indexStaleChunks: 0,
      edgeCount: 1,
      communityCount: 1
    }
  };
}
