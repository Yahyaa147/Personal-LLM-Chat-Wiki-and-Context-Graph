import { useEffect, useRef } from "react";
import { UndirectedGraph } from "graphology";
import Sigma from "sigma";
import type { NodeHoverDrawingFunction, NodeLabelDrawingFunction } from "sigma/rendering";
import type { ConversationGraphSnapshot } from "../../lib/types";

type GraphCanvasProps = {
  snapshot: ConversationGraphSnapshot;
  selectedNodeId?: string;
  selectedEdgeId?: string;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
  onClearSelection: () => void;
};

const SELECTED_EDGE_COLOR = "rgba(226, 232, 240, 0.86)";
const DIMMED_EDGE_COLOR = "rgba(100, 116, 139, 0.2)";
const LABEL_MAX_WIDTH = 230;
const LABEL_PADDING_X = 8;
const LABEL_PADDING_Y = 5;

const drawGraphNodeLabel: NodeLabelDrawingFunction = (context, data, settings) => {
  if (!data.label) {
    return;
  }

  const fontSize = Math.max(11, Math.min(settings.labelSize, 13));
  const fontWeight = data.highlighted || data.forceLabel ? "600" : settings.labelWeight;
  context.save();
  context.font = `${fontWeight} ${fontSize}px ${settings.labelFont}`;

  const label = fitLabelText(context, data.label, LABEL_MAX_WIDTH);
  const textWidth = context.measureText(label).width;
  const boxWidth = Math.ceil(textWidth + LABEL_PADDING_X * 2);
  const boxHeight = Math.ceil(fontSize + LABEL_PADDING_Y * 2);
  const viewportWidth = getCanvasCssSize(context.canvas, "width");
  const viewportHeight = getCanvasCssSize(context.canvas, "height");
  const side = viewportWidth - (data.x + data.size) < boxWidth + 18 && data.x > boxWidth + data.size + 18 ? -1 : 1;
  const labelGap = Math.max(12, data.size * 0.45 + 8);
  const rawX = side === 1 ? data.x + data.size + labelGap : data.x - data.size - labelGap - boxWidth;
  let rawY = data.highlighted || data.forceLabel
    ? data.y - data.size - boxHeight - 8
    : data.y - boxHeight / 2;

  if (rawY < 8 && (data.highlighted || data.forceLabel)) {
    rawY = data.y + data.size + 8;
  }

  const x = clamp(rawX, 8, viewportWidth - boxWidth - 8);
  const y = clamp(rawY, 8, viewportHeight - boxHeight - 8);

  context.shadowColor = "rgba(0, 0, 0, 0.28)";
  context.shadowBlur = data.highlighted || data.forceLabel ? 10 : 5;
  context.shadowOffsetY = 2;
  context.fillStyle = data.highlighted || data.forceLabel ? "rgba(15, 23, 42, 0.9)" : "rgba(15, 23, 42, 0.72)";
  roundedRect(context, x, y, boxWidth, boxHeight, 5);
  context.fill();
  context.shadowBlur = 0;
  context.shadowOffsetY = 0;
  context.strokeStyle = data.highlighted || data.forceLabel ? "rgba(226, 232, 240, 0.48)" : "rgba(148, 163, 184, 0.26)";
  context.lineWidth = 1;
  context.stroke();

  context.fillStyle = data.highlighted || data.forceLabel ? "#f8fafc" : "#dbeafe";
  context.textBaseline = "middle";
  context.fillText(label, x + LABEL_PADDING_X, y + boxHeight / 2);
  context.restore();
};

const drawGraphNodeHover: NodeHoverDrawingFunction = (context, data, settings) => {
  context.save();
  context.shadowColor = "rgba(0, 0, 0, 0.38)";
  context.shadowBlur = 12;
  context.fillStyle = "rgba(226, 232, 240, 0.14)";
  context.beginPath();
  context.arc(data.x, data.y, data.size + 6, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;

  context.lineWidth = 2;
  context.strokeStyle = "rgba(248, 250, 252, 0.92)";
  context.beginPath();
  context.arc(data.x, data.y, data.size + 3, 0, Math.PI * 2);
  context.stroke();

  context.fillStyle = data.color;
  context.beginPath();
  context.arc(data.x, data.y, data.size, 0, Math.PI * 2);
  context.fill();
  context.restore();

  drawGraphNodeLabel(context, { ...data, forceLabel: true, highlighted: true }, settings);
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
  const rendererRef = useRef<Sigma | null>(null);
  const graphRef = useRef<UndirectedGraph | null>(null);
  const snapshotEdgesRef = useRef(snapshot.edges);
  const selectionRef = useRef({ selectedNodeId, selectedEdgeId });
  const handlersRef = useRef({ onSelectNode, onSelectEdge, onClearSelection });

  selectionRef.current = { selectedNodeId, selectedEdgeId };
  handlersRef.current = { onSelectNode, onSelectEdge, onClearSelection };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const graph = new UndirectedGraph();
    snapshotEdgesRef.current = snapshot.edges;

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
      zIndex: true,
      defaultDrawNodeLabel: drawGraphNodeLabel,
      defaultDrawNodeHover: drawGraphNodeHover,
      nodeReducer: (nodeId, data) => {
        const { selectedNodeId, selectedEdgeId } = selectionRef.current;

        if (!selectedNodeId && !selectedEdgeId) {
          return data;
        }

        const isSelected = nodeId === selectedNodeId;
        const touchesSelectedEdge = selectedEdgeId
          ? snapshotEdgesRef.current.some((edge) => edge.id === selectedEdgeId && (edge.source === nodeId || edge.target === nodeId))
          : false;

        return {
          ...data,
          color: isSelected || touchesSelectedEdge ? data.color : withOpacity(data.color, 0.34),
          size: isSelected || touchesSelectedEdge ? Math.max(data.size * 1.18, data.size + 2) : data.size * 0.82,
          highlighted: isSelected || touchesSelectedEdge,
          zIndex: isSelected ? 2 : touchesSelectedEdge ? 1 : 0
        };
      },
      edgeReducer: (edgeId, data) => {
        const { selectedNodeId, selectedEdgeId } = selectionRef.current;

        if (!selectedNodeId && !selectedEdgeId) {
          return data;
        }

        const edge = snapshotEdgesRef.current.find((item) => item.id === edgeId);
        const isSelected = edgeId === selectedEdgeId;
        const touchesSelectedNode = selectedNodeId && edge
          ? edge.source === selectedNodeId || edge.target === selectedNodeId
          : false;

        return {
          ...data,
          color: isSelected || touchesSelectedNode ? SELECTED_EDGE_COLOR : DIMMED_EDGE_COLOR,
          size: isSelected || touchesSelectedNode ? Math.max(data.size * 1.5, 2) : Math.max(data.size * 0.65, 0.5)
        };
      }
    });

    rendererRef.current = renderer;
    graphRef.current = graph;

    renderer.on("clickNode", ({ node }) => handlersRef.current.onSelectNode(node));
    renderer.on("clickEdge", ({ edge }) => handlersRef.current.onSelectEdge(edge));
    renderer.on("clickStage", () => handlersRef.current.onClearSelection());

    return () => {
      renderer.kill();
      graph.clear();
      rendererRef.current = null;
      graphRef.current = null;
    };
  }, [snapshot]);

  useEffect(() => {
    const renderer = rendererRef.current;
    const graph = graphRef.current;

    if (!renderer || !graph) {
      return;
    }

    renderer.refresh({
      partialGraph: {
        nodes: graph.nodes(),
        edges: graph.edges()
      },
      schedule: true
    });
  }, [selectedEdgeId, selectedNodeId]);

  return <div ref={containerRef} className="h-full min-h-[480px] w-full" aria-label="Conversation similarity graph" />;
}

function fitLabelText(context: CanvasRenderingContext2D, label: string, maxWidth: number): string {
  if (context.measureText(label).width <= maxWidth) {
    return label;
  }

  const ellipsis = "...";
  let trimmed = label;

  while (trimmed.length > 8 && context.measureText(`${trimmed}${ellipsis}`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }

  return `${trimmed.trimEnd()}${ellipsis}`;
}

function getCanvasCssSize(canvas: HTMLCanvasElement, dimension: "width" | "height"): number {
  const clientSize = dimension === "width" ? canvas.clientWidth : canvas.clientHeight;

  if (clientSize > 0) {
    return clientSize;
  }

  const styleSize = Number.parseFloat(dimension === "width" ? canvas.style.width : canvas.style.height);
  return Number.isFinite(styleSize) && styleSize > 0 ? styleSize : canvas[dimension];
}

function withOpacity(color: string, opacity: number): string {
  if (/^#[\da-f]{6}$/i.test(color)) {
    const alpha = Math.round(clamp(opacity, 0, 1) * 255).toString(16).padStart(2, "0");
    return `${color}${alpha}`;
  }

  return color;
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  if (typeof context.roundRect === "function") {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
    return;
  }

  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return min;
  }

  return Math.min(Math.max(value, min), max);
}
