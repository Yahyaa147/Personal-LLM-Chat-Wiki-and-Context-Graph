import { useEffect, useRef } from "react";
import { UndirectedGraph } from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import Sigma from "sigma";
import type { ConversationGraphSnapshot } from "../../lib/types";

type GraphCanvasProps = {
  snapshot: ConversationGraphSnapshot;
  selectedNodeId?: string;
  selectedEdgeId?: string;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
  onClearSelection: () => void;
};

export function GraphCanvas({
  snapshot,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  onClearSelection
}: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const graph = new UndirectedGraph();

    for (const node of snapshot.nodes) {
      graph.addNode(node.id, {
        label: node.title,
        x: node.x,
        y: node.y,
        size: node.size,
        color: node.color,
        communityId: node.communityId
      });
    }

    for (const edge of snapshot.edges) {
      if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) {
        continue;
      }

      graph.addUndirectedEdgeWithKey(edge.id, edge.source, edge.target, {
        label: `${Math.round(edge.similarity * 100)}%`,
        size: edge.width,
        weight: edge.weight,
        color: edge.color
      });
    }

    if (snapshot.nodes.length > 1 && snapshot.edges.length > 0) {
      forceAtlas2.assign(graph, {
        iterations: snapshot.nodes.length > 120 ? 120 : 80,
        getEdgeWeight: "weight",
        settings: {
          barnesHutOptimize: snapshot.nodes.length > 80,
          edgeWeightInfluence: 1,
          gravity: 1.2,
          scalingRatio: 10,
          slowDown: 2
        }
      });
    }

    const renderer = new Sigma(graph, container, {
      allowInvalidContainer: true,
      enableEdgeEvents: true,
      hideEdgesOnMove: false,
      hideLabelsOnMove: true,
      labelColor: { color: "#e2e8f0" },
      labelRenderedSizeThreshold: 14,
      labelDensity: 0.03,
      renderEdgeLabels: false,
      minEdgeThickness: 0.8,
      nodeReducer: (nodeId, data) => {
        if (!selectedNodeId && !selectedEdgeId) {
          return data;
        }

        const isSelected = nodeId === selectedNodeId;
        const touchesSelectedEdge = selectedEdgeId
          ? snapshot.edges.some((edge) => edge.id === selectedEdgeId && (edge.source === nodeId || edge.target === nodeId))
          : false;

        return {
          ...data,
          color: isSelected || touchesSelectedEdge ? "#0f172a" : `${data.color}55`,
          size: isSelected || touchesSelectedEdge ? data.size * 1.25 : data.size * 0.86,
          forceLabel: isSelected || touchesSelectedEdge
        };
      },
      edgeReducer: (edgeId, data) => {
        if (!selectedNodeId && !selectedEdgeId) {
          return data;
        }

        const edge = snapshot.edges.find((item) => item.id === edgeId);
        const isSelected = edgeId === selectedEdgeId;
        const touchesSelectedNode = selectedNodeId && edge
          ? edge.source === selectedNodeId || edge.target === selectedNodeId
          : false;

        return {
          ...data,
          color: isSelected || touchesSelectedNode ? "rgba(15, 23, 42, 0.78)" : "rgba(148, 163, 184, 0.18)",
          size: isSelected || touchesSelectedNode ? Math.max(data.size * 1.5, 2) : Math.max(data.size * 0.65, 0.5)
        };
      }
    });

    renderer.on("clickNode", ({ node }) => onSelectNode(node));
    renderer.on("clickEdge", ({ edge }) => onSelectEdge(edge));
    renderer.on("clickStage", () => onClearSelection());

    return () => {
      renderer.kill();
      graph.clear();
    };
  }, [onClearSelection, onSelectEdge, onSelectNode, selectedEdgeId, selectedNodeId, snapshot]);

  return <div ref={containerRef} className="h-full min-h-[480px] w-full" aria-label="Conversation similarity graph" />;
}
