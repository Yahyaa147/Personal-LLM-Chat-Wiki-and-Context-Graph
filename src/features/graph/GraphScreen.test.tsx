import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppStorage } from "../../lib/database";
import type { ConversationGraphSnapshot } from "../../lib/types";
import { GraphScreen } from "./GraphScreen";

vi.mock("./GraphCanvas", () => ({
  GraphCanvas: ({
    snapshot,
    onSelectEdge,
    onSelectNode
  }: {
    snapshot: ConversationGraphSnapshot;
    onSelectEdge: (edgeId: string) => void;
    onSelectNode: (nodeId: string) => void;
  }) => (
    <div data-testid="graph-canvas">
      <span>Mock graph canvas</span>
      {snapshot.nodes[0] ? (
        <button type="button" onClick={() => onSelectNode(snapshot.nodes[0].id)}>
          Select node
        </button>
      ) : null}
      {snapshot.edges[0] ? (
        <button type="button" onClick={() => onSelectEdge(snapshot.edges[0].id)}>
          Select edge
        </button>
      ) : null}
    </div>
  )
}));

describe("GraphScreen", () => {
  it("renders an empty graph state", async () => {
    const storage = {
      getConversationGraph: vi.fn().mockResolvedValue(snapshotFixture("empty"))
    } as unknown as AppStorage;

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={vi.fn()} />);

    expect(await screen.findByText("No conversations to map")).toBeInTheDocument();
    expect(screen.getByText("empty")).toBeInTheDocument();
  });

  it("renders the needs-index state and builds the RAG index", async () => {
    const storage = {
      getConversationGraph: vi
        .fn()
        .mockResolvedValueOnce(snapshotFixture("needs_index"))
        .mockResolvedValue(snapshotFixture("ready")),
      buildGraphRagIndex: vi.fn().mockResolvedValue({
        totalChunks: 1,
        embeddedChunks: 1,
        missingChunks: 0,
        staleChunks: 0,
        startedAt: "2024-01-01T00:00:00.000Z",
        completedAt: "2024-01-01T00:00:01.000Z"
      })
    } as unknown as AppStorage;

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: /Build RAG Index/i }));

    await waitFor(() => expect(storage.buildGraphRagIndex).toHaveBeenCalledWith(
      expect.objectContaining({ maxConversations: 1000 }),
      expect.any(Function)
    ));
    expect(await screen.findByTestId("graph-canvas")).toBeInTheDocument();
  });

  it("shows string errors from graph loading instead of staying on the loading state", async () => {
    const storage = {
      getConversationGraph: vi.fn().mockRejectedValue("SQLite could not read graph rows.")
    } as unknown as AppStorage;

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={vi.fn()} />);

    expect(await screen.findByText("Graph failed")).toBeInTheDocument();
    expect(screen.getByText("SQLite could not read graph rows.")).toBeInTheDocument();
    expect(screen.queryByText("Aggregating embeddings into conversation vectors.")).not.toBeInTheDocument();
  });

  it("shows string errors from RAG index builds", async () => {
    const storage = {
      getConversationGraph: vi.fn().mockResolvedValue(snapshotFixture("needs_index")),
      buildGraphRagIndex: vi.fn().mockRejectedValue("Add a Gemini API key in Settings before using RAG.")
    } as unknown as AppStorage;

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: /Build RAG Index/i }));

    expect(await screen.findByText("Graph failed")).toBeInTheDocument();
    expect(screen.getByText("Add a Gemini API key in Settings before using RAG.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try Index Again/i })).toBeInTheDocument();
    expect(screen.queryByText("Could not build the RAG index.")).not.toBeInTheDocument();
  });

  it("renders a loaded graph and opens the node inspector", async () => {
    const storage = {
      getConversationGraph: vi.fn().mockResolvedValue(snapshotFixture("ready"))
    } as unknown as AppStorage;
    const onOpenConversation = vi.fn();

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={onOpenConversation} />);

    expect(await screen.findByTestId("graph-canvas")).toBeInTheDocument();
    expect(screen.getByText("labels generated")).toBeInTheDocument();
    expect(screen.getByText("Nodes")).toBeInTheDocument();
    expect(screen.getByText("Minimum similarity")).toBeInTheDocument();
    expect(screen.getByText("Neighbors per conversation")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Select node" }));

    expect(screen.getByText("Manual RAG index decision")).toBeInTheDocument();
    expect(screen.getByText("RAG Indexing")).toBeInTheDocument();
    expect(screen.getByText("Nearest Neighbors")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Open conversation/i }));
    expect(onOpenConversation).toHaveBeenCalledWith("conv-a");
  });

  it("shows filtered nearest neighbors instead of hiding them silently", async () => {
    const snapshot = {
      ...snapshotFixture("ready"),
      nodes: [
        ...snapshotFixture("ready").nodes,
        {
          id: "conv-c",
          title: "Below threshold neighbor",
          sourceType: "Claude",
          filename: "demo.json",
          messageCount: 4,
          chunkCount: 2,
          degree: 0,
          communityId: "community-2",
          isFavorite: false,
          preview: "A nearby neighbor hidden by the current filter.",
          x: 2,
          y: 2,
          size: 10,
          color: "#16a34a"
        }
      ],
      neighbors: [
        ...snapshotFixture("ready").neighbors,
        {
          nodeId: "conv-a",
          neighborId: "conv-c",
          rank: 2,
          similarity: 0.62,
          status: "filtered" as const,
          edgeId: "edge-filtered"
        }
      ]
    };
    const storage = {
      getConversationGraph: vi.fn().mockResolvedValue(snapshot)
    } as unknown as AppStorage;

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={vi.fn()} />);

    await screen.findByTestId("graph-canvas");
    fireEvent.click(screen.getByRole("button", { name: "Select node" }));

    expect(screen.getByText("Below threshold neighbor")).toBeInTheDocument();
    expect(screen.getByText("below 72% minimum")).toBeInTheDocument();
  });

  it("marks graph output as partial when the RAG index is incomplete", async () => {
    const storage = {
      getConversationGraph: vi.fn().mockResolvedValue({
        ...snapshotFixture("ready"),
        status: "partial_index",
        stats: {
          ...snapshotFixture("ready").stats,
          indexTotalChunks: 508,
          indexEmbeddedChunks: 96,
          indexMissingChunks: 412,
          indexStaleChunks: 0
        }
      }),
      buildGraphRagIndex: vi.fn().mockResolvedValue({
        totalChunks: 508,
        embeddedChunks: 412,
        missingChunks: 0,
        staleChunks: 0,
        startedAt: "2024-01-01T00:00:00.000Z",
        completedAt: "2024-01-01T00:00:01.000Z"
      })
    } as unknown as AppStorage;

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={vi.fn()} />);

    expect(await screen.findByTestId("graph-canvas")).toBeInTheDocument();
    expect(screen.getByText("partial index")).toBeInTheDocument();
    expect(screen.getByText("Considering 2 of 2 eligible conversations.")).toBeInTheDocument();
    expect(screen.getByText("Partial graph: 2 of 2 capped conversations have embeddings.")).toBeInTheDocument();
    expect(screen.getByText("Partial graph: 2 / 2 capped conversations")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await waitFor(() => expect(storage.buildGraphRagIndex).toHaveBeenCalledWith(
      expect.objectContaining({ maxConversations: 1000 }),
      expect.any(Function)
    ));
  });

  it("opens the edge inspector with representative snippets", async () => {
    const storage = {
      getConversationGraph: vi.fn().mockResolvedValue(snapshotFixture("ready"))
    } as unknown as AppStorage;
    const onOpenConversation = vi.fn();

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={onOpenConversation} />);

    await screen.findByTestId("graph-canvas");
    fireEvent.click(screen.getByRole("button", { name: "Select edge" }));

    expect(screen.getByText("Similarity Edge")).toBeInTheDocument();
    expect(screen.getByText("91%")).toBeInTheDocument();
    expect(screen.getByText("Manual indexing keeps demos predictable.")).toBeInTheDocument();
    expect(screen.getByText("Evidence status shows the source chunks.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Manual RAG index decision/i }));
    expect(onOpenConversation).toHaveBeenCalledWith("conv-a", "msg-a");
  });

  it("renders label generation errors without hiding the graph", async () => {
    const storage = {
      getConversationGraph: vi.fn().mockResolvedValue({
        ...snapshotFixture("ready"),
        labelStatus: "error",
        labelError: "Could not parse Gemini label JSON."
      })
    } as unknown as AppStorage;

    render(<GraphScreen storage={storage} imports={[]} onOpenConversation={vi.fn()} />);

    expect(await screen.findByTestId("graph-canvas")).toBeInTheDocument();
    expect(screen.getByText("labels error")).toBeInTheDocument();
    expect(screen.getByText("Could not parse Gemini label JSON.")).toBeInTheDocument();
  });
});

function snapshotFixture(status: ConversationGraphSnapshot["status"]): ConversationGraphSnapshot {
  const base = {
    status,
    generatedAt: "2024-01-01T00:00:00.000Z",
    provider: "Mock" as const,
    embeddingModel: "gemini-embedding-001",
    answerModel: "gemini-3.1-flash-lite" as const,
    fingerprint: `fingerprint-${status}`,
    options: {
      similarityThreshold: 0.72,
      maxEdgesPerNode: 4,
      maxConversations: 1000,
      favoritesOnly: false,
      query: "",
      includeAiLabels: true
    },
    nodes: [],
    edges: [],
    neighbors: [],
    communities: [],
    labelStatus: "disabled" as const,
    stats: {
      totalConversations: status === "empty" ? 0 : 2,
      candidateConversations: status === "empty" ? 0 : 2,
      embeddedConversations: 0,
      cappedConversations: 0,
      embeddedChunks: 0,
      indexTotalChunks: status === "empty" ? 0 : 4,
      indexEmbeddedChunks: status === "ready" ? 4 : 0,
      indexMissingChunks: status === "ready" || status === "empty" ? 0 : 4,
      indexStaleChunks: 0,
      edgeCount: 0,
      communityCount: 0
    }
  };

  if (status !== "ready") {
    return base;
  }

  return {
    ...base,
    status: "ready",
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
        targetSnippet: "Evidence status shows the source chunks.",
        sourceMessageId: "msg-a",
        targetMessageId: "msg-b"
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
        color: "#2563eb",
        label: {
          fingerprint: "fingerprint-ready",
          provider: "Mock",
          model: "gemini-3.1-flash-lite",
          communityId: "community-1",
          label: "RAG Indexing",
          summary: "Manual indexing and evidence status.",
          generatedAt: "2024-01-01T00:00:00.000Z"
        }
      }
    ],
    labelStatus: "generated",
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
