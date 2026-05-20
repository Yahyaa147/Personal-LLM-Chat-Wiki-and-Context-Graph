import { AlertTriangle, BrainCircuit, ExternalLink, Filter, Loader2, Network, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import clsx from "clsx";
import { PageHeader } from "../../components/PageHeader";
import { StatusPill } from "../../components/StatusPill";
import type { AppStorage } from "../../lib/database";
import { getErrorMessage } from "../../lib/errorMessage";
import { DEFAULT_CONVERSATION_GRAPH_OPTIONS } from "../../lib/services/graphService";
import { formatDate } from "../../lib/format";
import type {
  ConversationGraphEdge,
  ConversationGraphNeighbor,
  ConversationGraphNode,
  ConversationGraphOptions,
  ConversationGraphSnapshot,
  ImportSummary,
  RagIndexProgress,
  RagIndexReceipt
} from "../../lib/types";
import { GraphCanvas } from "./GraphCanvas";

type GraphScreenProps = {
  storage: AppStorage;
  imports: ImportSummary[];
  onOpenConversation: (conversationId: string, messageId?: string) => void;
};

type Selection =
  | { type: "node"; id: string }
  | { type: "edge"; id: string }
  | undefined;

const MIN_GRAPH_CONVERSATIONS = 10;
const MAX_GRAPH_CONVERSATIONS = 2500;

export function GraphScreen({ storage, imports, onOpenConversation }: GraphScreenProps) {
  const [threshold, setThreshold] = useState(DEFAULT_CONVERSATION_GRAPH_OPTIONS.similarityThreshold);
  const [maxEdges, setMaxEdges] = useState(DEFAULT_CONVERSATION_GRAPH_OPTIONS.maxEdgesPerNode);
  const [maxConversations, setMaxConversations] = useState(DEFAULT_CONVERSATION_GRAPH_OPTIONS.maxConversations);
  const [importId, setImportId] = useState<string | undefined>();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [includeAiLabels, setIncludeAiLabels] = useState(true);
  const [query, setQuery] = useState("");
  const [snapshot, setSnapshot] = useState<ConversationGraphSnapshot | undefined>();
  const [selection, setSelection] = useState<Selection>();
  const [isLoading, setIsLoading] = useState(false);
  const [isIndexing, setIsIndexing] = useState(false);
  const [progress, setProgress] = useState<RagIndexProgress | undefined>();
  const [receipt, setReceipt] = useState<RagIndexReceipt | undefined>();
  const [error, setError] = useState<string | undefined>();

  const graphOptions = useMemo<ConversationGraphOptions>(
    () => ({
      similarityThreshold: threshold,
      maxEdgesPerNode: maxEdges,
      maxConversations,
      importId,
      favoritesOnly,
      query,
      includeAiLabels
    }),
    [favoritesOnly, importId, includeAiLabels, maxConversations, maxEdges, query, threshold]
  );

  const loadGraph = useCallback(async () => {
    setIsLoading(true);
    setError(undefined);

    try {
      const nextSnapshot = await storage.getConversationGraph(graphOptions);
      setSnapshot(nextSnapshot);
      setSelection((current) => {
        if (!current) {
          return undefined;
        }

        const stillExists = current.type === "node"
          ? nextSnapshot.nodes.some((node) => node.id === current.id)
          : nextSnapshot.edges.some((edge) => edge.id === current.id);
        return stillExists ? current : undefined;
      });
    } catch (loadError) {
      setError(getErrorMessage(loadError, "Could not build the graph."));
      setSnapshot(undefined);
    } finally {
      setIsLoading(false);
    }
  }, [graphOptions, storage]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void loadGraph();
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loadGraph]);

  async function buildIndex() {
    setIsIndexing(true);
    setProgress(undefined);
    setReceipt(undefined);
    setError(undefined);

    try {
      const nextReceipt = await storage.buildGraphRagIndex(graphOptions, (nextProgress) => setProgress(nextProgress));
      setReceipt(nextReceipt);
      await loadGraph();
    } catch (indexError) {
      setError(getErrorMessage(indexError, "Could not build the RAG index."));
    } finally {
      setIsIndexing(false);
    }
  }

  const selectedNode = selection?.type === "node"
    ? snapshot?.nodes.find((node) => node.id === selection.id)
    : undefined;
  const selectedEdge = selection?.type === "edge"
    ? snapshot?.edges.find((edge) => edge.id === selection.id)
    : undefined;

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      <PageHeader
        eyebrow="Graph"
        title="Conversation Graph"
        description="Semantic similarity map built from indexed conversation embeddings."
        actions={
          <button
            type="button"
            onClick={() => void loadGraph()}
            disabled={isLoading || isIndexing}
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={17} aria-hidden="true" />}
            Refresh
          </button>
        }
      />

      <div className="grid min-h-0 flex-1 grid-cols-[280px_minmax(0,1fr)_320px]">
        <GraphControls
          imports={imports}
          includeAiLabels={includeAiLabels}
          importId={importId}
          favoritesOnly={favoritesOnly}
          maxConversations={maxConversations}
          maxEdges={maxEdges}
          query={query}
          snapshot={snapshot}
          threshold={threshold}
          onIncludeAiLabelsChange={setIncludeAiLabels}
          onImportIdChange={setImportId}
          onFavoritesOnlyChange={setFavoritesOnly}
          onMaxConversationsChange={setMaxConversations}
          onMaxEdgesChange={setMaxEdges}
          onQueryChange={setQuery}
          onThresholdChange={setThreshold}
        />

        <section className="min-h-0 overflow-hidden bg-slate-950">
          <GraphMain
            error={error}
            isIndexing={isIndexing}
            isLoading={isLoading}
            progress={progress}
            receipt={receipt}
            selectedEdgeId={selection?.type === "edge" ? selection.id : undefined}
            selectedNodeId={selection?.type === "node" ? selection.id : undefined}
            snapshot={snapshot}
            onBuildIndex={buildIndex}
            onClearSelection={() => setSelection(undefined)}
            onSelectEdge={(id) => setSelection({ type: "edge", id })}
            onSelectNode={(id) => setSelection({ type: "node", id })}
          />
        </section>

        <GraphInspector
          edge={selectedEdge}
          node={selectedNode}
          snapshot={snapshot}
          onOpenConversation={onOpenConversation}
        />
      </div>
    </main>
  );
}

function GraphControls({
  imports,
  includeAiLabels,
  importId,
  favoritesOnly,
  maxConversations,
  maxEdges,
  query,
  snapshot,
  threshold,
  onIncludeAiLabelsChange,
  onImportIdChange,
  onFavoritesOnlyChange,
  onMaxConversationsChange,
  onMaxEdgesChange,
  onQueryChange,
  onThresholdChange
}: {
  imports: ImportSummary[];
  includeAiLabels: boolean;
  importId?: string;
  favoritesOnly: boolean;
  maxConversations: number;
  maxEdges: number;
  query: string;
  snapshot?: ConversationGraphSnapshot;
  threshold: number;
  onIncludeAiLabelsChange: (value: boolean) => void;
  onImportIdChange: (value: string | undefined) => void;
  onFavoritesOnlyChange: (value: boolean) => void;
  onMaxConversationsChange: (value: number) => void;
  onMaxEdgesChange: (value: number) => void;
  onQueryChange: (value: string) => void;
  onThresholdChange: (value: number) => void;
}) {
  return (
    <aside className="min-h-0 overflow-auto border-r border-line bg-white p-5">
      <div className="flex items-center gap-2">
        <Filter size={18} className="text-slate-500" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-slate-950">Graph Controls</h2>
      </div>

      <div className="mt-5 space-y-5">
        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search</span>
          <span className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-slate-50 px-3 py-2 focus-within:border-slate-400 focus-within:bg-white">
            <Search size={16} className="shrink-0 text-slate-500" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Title, preview, file"
              className="min-w-0 flex-1 bg-transparent text-sm text-slate-950 outline-none placeholder:text-slate-400"
            />
          </span>
        </label>

        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Import</span>
          <select
            value={importId ?? ""}
            onChange={(event) => onImportIdChange(event.target.value || undefined)}
            className="mt-2 w-full rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-slate-950 outline-none focus:border-slate-400 focus:bg-white"
          >
            <option value="">All imports</option>
            {imports.map((item) => (
              <option key={item.id} value={item.id}>
                {item.filename}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Minimum similarity
            <span>{Math.round(threshold * 100)}%</span>
          </span>
          <input
            type="range"
            min={0.5}
            max={0.95}
            step={0.01}
            value={threshold}
            onChange={(event) => onThresholdChange(Number(event.target.value))}
            className="mt-3 w-full accent-slate-900"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Neighbors per conversation</span>
          <select
            value={maxEdges}
            onChange={(event) => onMaxEdgesChange(Number(event.target.value))}
            className="mt-2 w-full rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-slate-950 outline-none focus:border-slate-400 focus:bg-white"
          >
            {[2, 3, 4, 5, 6, 8, 10, 12].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Graph conversation cap</span>
          <input
            type="number"
            min={MIN_GRAPH_CONVERSATIONS}
            max={MAX_GRAPH_CONVERSATIONS}
            step={10}
            inputMode="numeric"
            value={maxConversations}
            onChange={(event) => {
              const nextValue = Number(event.target.value);
              if (Number.isFinite(nextValue)) {
                onMaxConversationsChange(nextValue);
              }
            }}
            onBlur={() => onMaxConversationsChange(clampGraphConversationLimit(maxConversations))}
            className="mt-2 w-full rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-slate-950 outline-none focus:border-slate-400 focus:bg-white"
          />
        </label>
        {snapshot ? (
          <p className="-mt-3 text-xs leading-5 text-slate-500">
            Considering {snapshot.stats.cappedConversations.toLocaleString()} of {snapshot.stats.candidateConversations.toLocaleString()} eligible conversations.
          </p>
        ) : null}

        <label className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={favoritesOnly}
            onChange={(event) => onFavoritesOnlyChange(event.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-slate-900"
          />
          Show favorites only
        </label>

        <label className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={includeAiLabels}
            onChange={(event) => onIncludeAiLabelsChange(event.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-slate-900"
          />
          AI cluster names
        </label>

        <GraphSummary snapshot={snapshot} />
      </div>
    </aside>
  );
}

function GraphSummary({ snapshot }: { snapshot?: ConversationGraphSnapshot }) {
  if (!snapshot) {
    return <div className="rounded-lg border border-line bg-slate-50 p-3 text-sm text-slate-500">Loading graph metadata...</div>;
  }

  const indexedInScope = `${snapshot.stats.embeddedConversations.toLocaleString()} / ${snapshot.stats.cappedConversations.toLocaleString()}`;
  const excludedByCap = Math.max(0, snapshot.stats.candidateConversations - snapshot.stats.cappedConversations);
  const missingChunkCount = snapshot.stats.indexMissingChunks + snapshot.stats.indexStaleChunks;

  return (
    <div className="space-y-3 rounded-lg border border-line bg-slate-50 p-3">
      <div className="flex flex-wrap gap-2">
        <StatusPill tone={snapshot.status === "ready" ? "success" : snapshot.status === "empty" ? "neutral" : "warning"}>
          {formatGraphStatus(snapshot.status)}
        </StatusPill>
        <StatusPill tone={snapshot.labelStatus === "error" ? "danger" : snapshot.labelStatus === "generated" || snapshot.labelStatus === "cached" ? "success" : "neutral"}>
          labels {snapshot.labelStatus}
        </StatusPill>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-xs">
        <Metric label="Nodes" value={snapshot.nodes.length.toLocaleString()} />
        <Metric label="Edges" value={snapshot.edges.length.toLocaleString()} />
        <Metric label="In cap" value={`${snapshot.stats.cappedConversations.toLocaleString()} / ${snapshot.stats.candidateConversations.toLocaleString()}`} />
        <Metric label="Indexed in cap" value={indexedInScope} />
        <Metric label="Global chunks" value={`${snapshot.stats.indexEmbeddedChunks.toLocaleString()} / ${snapshot.stats.indexTotalChunks.toLocaleString()}`} />
        <Metric label="Missing chunks" value={missingChunkCount.toLocaleString()} />
      </dl>
      {snapshot.status === "partial_index" ? (
        <p className="text-xs leading-5 text-amber-700">
          Partial graph: {snapshot.stats.embeddedConversations.toLocaleString()} of {snapshot.stats.cappedConversations.toLocaleString()} capped conversations have embeddings.
        </p>
      ) : null}
      {excludedByCap > 0 ? (
        <p className="text-xs leading-5 text-slate-500">
          Cap excludes {excludedByCap.toLocaleString()} eligible conversations from this graph view.
        </p>
      ) : null}
      {snapshot.labelError ? <p className="text-xs leading-5 text-amber-700">{snapshot.labelError}</p> : null}
    </div>
  );
}

function GraphMain({
  error,
  isIndexing,
  isLoading,
  progress,
  receipt,
  selectedEdgeId,
  selectedNodeId,
  snapshot,
  onBuildIndex,
  onClearSelection,
  onSelectEdge,
  onSelectNode
}: {
  error?: string;
  isIndexing: boolean;
  isLoading: boolean;
  progress?: RagIndexProgress;
  receipt?: RagIndexReceipt;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  snapshot?: ConversationGraphSnapshot;
  onBuildIndex: () => void | Promise<void>;
  onClearSelection: () => void;
  onSelectEdge: (edgeId: string) => void;
  onSelectNode: (nodeId: string) => void;
}) {
  if (error) {
    return (
      <CenteredState
        icon={<AlertTriangle size={26} />}
        title="Graph failed"
        detail={error}
      >
        {snapshot?.status === "needs_index" || snapshot?.status === "partial_index" ? (
          <button
            type="button"
            onClick={() => void onBuildIndex()}
            disabled={isIndexing}
            className="mt-5 inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-200 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isIndexing ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <BrainCircuit size={17} aria-hidden="true" />}
            {isIndexing ? "Indexing..." : "Try Index Again"}
          </button>
        ) : null}
      </CenteredState>
    );
  }

  if (!snapshot || (isLoading && !snapshot)) {
    return <CenteredState icon={<Loader2 className="animate-spin" size={26} />} title="Building graph" detail="Aggregating embeddings into conversation vectors." />;
  }

  if (snapshot.status === "empty") {
    return <CenteredState icon={<Network size={26} />} title="No conversations to map" detail="Import conversations before building a semantic graph." />;
  }

  if (snapshot.status === "needs_index") {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="max-w-md rounded-lg border border-slate-700 bg-slate-900 p-6 text-center shadow-soft">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-slate-800 text-sky-200">
            {isIndexing ? <Loader2 size={24} className="animate-spin" aria-hidden="true" /> : <BrainCircuit size={24} aria-hidden="true" />}
          </div>
          <h2 className="mt-4 text-base font-semibold text-white">Build embeddings first</h2>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            The graph uses the existing RAG index as its semantic foundation.
          </p>
          {progress ? (
            <p className="mt-3 text-sm text-sky-200">
              Indexed {progress.embeddedChunks.toLocaleString()} of {progress.totalChunks.toLocaleString()} graph-scope chunks.
            </p>
          ) : null}
          {receipt ? (
            <p className="mt-3 text-sm text-emerald-200">
              Indexed {receipt.embeddedChunks.toLocaleString()} graph-scope chunks.
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => void onBuildIndex()}
            disabled={isIndexing}
            className="mt-5 inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-200 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isIndexing ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <BrainCircuit size={17} aria-hidden="true" />}
            {isIndexing ? "Indexing..." : "Build RAG Index"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full">
      {isLoading ? (
        <div className="absolute right-4 top-4 z-10 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm">
          Refreshing graph...
        </div>
      ) : null}
      {snapshot.status === "partial_index" ? (
        <div className="absolute left-4 top-4 z-10 max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900 shadow-soft">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">
              Partial graph: {snapshot.stats.embeddedConversations.toLocaleString()} / {snapshot.stats.cappedConversations.toLocaleString()} capped conversations
            </span>
            <button
              type="button"
              onClick={() => void onBuildIndex()}
              disabled={isIndexing}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 font-semibold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isIndexing ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <BrainCircuit size={13} aria-hidden="true" />}
              {isIndexing ? "Indexing" : "Continue"}
            </button>
          </div>
        </div>
      ) : null}
      <GraphCanvas
        snapshot={snapshot}
        selectedEdgeId={selectedEdgeId}
        selectedNodeId={selectedNodeId}
        onClearSelection={onClearSelection}
        onSelectEdge={onSelectEdge}
        onSelectNode={onSelectNode}
      />
    </div>
  );
}

function GraphInspector({
  edge,
  node,
  snapshot,
  onOpenConversation
}: {
  edge?: ConversationGraphEdge;
  node?: ConversationGraphNode;
  snapshot?: ConversationGraphSnapshot;
  onOpenConversation: (conversationId: string, messageId?: string) => void;
}) {
  return (
    <aside className="min-h-0 overflow-auto border-l border-line bg-white p-5">
      <div className="flex items-center gap-2">
        <Network size={18} className="text-slate-500" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-slate-950">Inspector</h2>
      </div>

      {!node && !edge ? (
        <p className="mt-5 text-sm leading-6 text-slate-500">Select a node or edge to inspect graph evidence.</p>
      ) : null}

      {node && snapshot ? (
        <NodeInspector node={node} snapshot={snapshot} onOpenConversation={onOpenConversation} />
      ) : null}

      {edge && snapshot ? (
        <EdgeInspector edge={edge} snapshot={snapshot} onOpenConversation={onOpenConversation} />
      ) : null}
    </aside>
  );
}

function NodeInspector({
  node,
  snapshot,
  onOpenConversation
}: {
  node: ConversationGraphNode;
  snapshot: ConversationGraphSnapshot;
  onOpenConversation: (conversationId: string, messageId?: string) => void;
}) {
  const community = snapshot.communities.find((item) => item.id === node.communityId);
  const neighbors = snapshot.neighbors
    .filter((neighbor) => neighbor.nodeId === node.id)
    .sort((left, right) => left.rank - right.rank)
    .slice(0, 6);

  return (
    <div className="mt-5 space-y-5">
      <section className="rounded-lg border border-line bg-slate-50 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Conversation</p>
            <h3 className="mt-1 break-words text-base font-semibold text-slate-950">{node.title}</h3>
          </div>
          <StatusPill>{node.sourceType}</StatusPill>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
          <Metric label="Messages" value={node.messageCount.toLocaleString()} />
          <Metric label="Chunks" value={node.chunkCount.toLocaleString()} />
          <Metric label="Visible links" value={node.degree.toLocaleString()} />
          <Metric label="Updated" value={formatDate(node.updatedAt ?? node.createdAt)} />
        </dl>
        {community?.label ? (
          <div className="mt-4 rounded-md border border-line bg-white p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Similarity Cluster</p>
            <p className="mt-1 text-sm font-semibold text-slate-950">{community.label.label}</p>
            <p className="mt-1 text-sm leading-6 text-slate-600">{community.label.summary}</p>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => onOpenConversation(node.id)}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-900 bg-slate-900 px-3 py-2 text-sm font-semibold text-white transition hover:bg-slate-700"
        >
          Open conversation <ExternalLink size={14} aria-hidden="true" />
        </button>
      </section>

      <section>
        <h3 className="text-sm font-semibold text-slate-950">Nearest Neighbors</h3>
        <div className="mt-3 space-y-2">
          {neighbors.length === 0 ? (
            <p className="rounded-lg border border-line bg-slate-50 p-3 text-sm text-slate-500">No nearest neighbors are available for this graph scope.</p>
          ) : (
            neighbors.map((neighbor) => (
              <NeighborButton
                key={`${neighbor.nodeId}-${neighbor.neighborId}`}
                neighbor={neighbor}
                threshold={snapshot.options.similarityThreshold}
                title={snapshot.nodes.find((item) => item.id === neighbor.neighborId)?.title ?? "Unknown conversation"}
                onClick={() => onOpenConversation(neighbor.neighborId)}
              />
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function NeighborButton({
  neighbor,
  threshold,
  title,
  onClick
}: {
  neighbor: ConversationGraphNeighbor;
  threshold: number;
  title: string;
  onClick: () => void;
}) {
  const isFiltered = neighbor.status === "filtered";

  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "w-full rounded-lg border p-3 text-left transition hover:bg-slate-50",
        isFiltered ? "border-dashed border-slate-300 bg-slate-50" : "border-line bg-white"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-semibold text-slate-950">{title}</p>
        <span className="shrink-0 text-xs font-semibold text-slate-500">#{neighbor.rank}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">{Math.round(neighbor.similarity * 100)}% similarity</p>
      {isFiltered ? (
        <p className="mt-2 inline-flex rounded-full bg-white px-2 py-1 text-xs font-semibold text-slate-500">
          below {Math.round(threshold * 100)}% minimum
        </p>
      ) : null}
    </button>
  );
}

function EdgeInspector({
  edge,
  snapshot,
  onOpenConversation
}: {
  edge: ConversationGraphEdge;
  snapshot: ConversationGraphSnapshot;
  onOpenConversation: (conversationId: string, messageId?: string) => void;
}) {
  const source = snapshot.nodes.find((node) => node.id === edge.source);
  const target = snapshot.nodes.find((node) => node.id === edge.target);

  return (
    <div className="mt-5 space-y-5">
      <section className="rounded-lg border border-line bg-slate-50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Similarity Edge</p>
        <p className="mt-2 text-3xl font-semibold text-slate-950">{Math.round(edge.similarity * 100)}%</p>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {source?.title ?? "Unknown"} and {target?.title ?? "Unknown"} share semantic embedding space.
        </p>
      </section>

      <section className="space-y-3">
        <ConversationLink title={source?.title ?? "Unknown conversation"} onClick={() => onOpenConversation(edge.source, edge.sourceMessageId)} />
        <ConversationLink title={target?.title ?? "Unknown conversation"} onClick={() => onOpenConversation(edge.target, edge.targetMessageId)} />
      </section>

      <section>
        <h3 className="text-sm font-semibold text-slate-950">Representative Chunks</h3>
        <div className="mt-3 space-y-3">
          <SnippetBlock title={source?.title ?? "Source"} text={edge.sourceSnippet} />
          <SnippetBlock title={target?.title ?? "Target"} text={edge.targetSnippet} />
        </div>
      </section>
    </div>
  );
}

function ConversationLink({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-white p-3 text-left transition hover:bg-slate-50"
    >
      <span className="min-w-0 break-words text-sm font-semibold text-slate-950">{title}</span>
      <ExternalLink size={14} className="shrink-0 text-slate-500" aria-hidden="true" />
    </button>
  );
}

function SnippetBlock({ title, text }: { title: string; text?: string }) {
  return (
    <div className="rounded-lg border border-line bg-white p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <p className="mt-2 text-sm leading-6 text-slate-700">{text ?? "No representative chunk available."}</p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-slate-800">{value}</dd>
    </div>
  );
}

function formatGraphStatus(status: ConversationGraphSnapshot["status"]): string {
  return status === "partial_index" ? "partial index" : status.replace("_", " ");
}

function clampGraphConversationLimit(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_CONVERSATION_GRAPH_OPTIONS.maxConversations;
  }

  return Math.max(MIN_GRAPH_CONVERSATIONS, Math.min(MAX_GRAPH_CONVERSATIONS, Math.round(value)));
}

function CenteredState({
  children,
  icon,
  title,
  detail
}: {
  children?: ReactNode;
  icon: ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex h-full items-center justify-center p-8 text-center">
      <div className={clsx("max-w-md", "text-slate-300")}>
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-slate-900 text-sky-200">
          {icon}
        </div>
        <h2 className="mt-5 text-lg font-semibold text-white">{title}</h2>
        <p className="mt-2 text-sm leading-6">{detail}</p>
        {children}
      </div>
    </div>
  );
}
