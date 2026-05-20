import { UndirectedGraph } from "graphology";
import louvain from "graphology-communities-louvain";
import { createPreview } from "../parsers/claudeParser";
import type { ContextGraphRepository, RagEmbeddedChunk } from "../db/types";
import { loadAppSettings } from "../settings";
import type {
  ChunkEmbeddingRecord,
  ConversationGraphCommunity,
  ConversationGraphEdge,
  ConversationGraphLabel,
  ConversationGraphLabelStatus,
  ConversationGraphNeighbor,
  ConversationGraphNode,
  ConversationGraphOptions,
  ConversationGraphResolvedOptions,
  ConversationGraphSnapshot,
  ConversationSummary,
  RagAnswerModel,
  RagIndexStatus
} from "../types";
import { stableHash } from "../utils/hash";
import {
  DEFAULT_RAG_ANSWER_MODEL,
  GEMINI_EMBEDDING_MODEL,
  createRagAiProvider,
  type RagAiProvider
} from "./ragProvider";
import { cosineSimilarity } from "./ragService";

export const DEFAULT_CONVERSATION_GRAPH_OPTIONS: ConversationGraphResolvedOptions = {
  similarityThreshold: 0.65,
  maxEdgesPerNode: 4,
  maxConversations: 1000,
  favoritesOnly: false,
  query: "",
  includeAiLabels: true
};

const COMMUNITY_LABEL_LIMIT = 8;
const COMMUNITY_COLORS = [
  "#2563eb",
  "#16a34a",
  "#dc2626",
  "#9333ea",
  "#ca8a04",
  "#0891b2",
  "#db2777",
  "#4f46e5",
  "#059669",
  "#ea580c"
];
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const MIN_COMMUNITY_CENTER_RADIUS = 34;

type ConversationVector = {
  conversation: ConversationSummary;
  chunks: RagEmbeddedChunk[];
  vector: number[];
  tokenWeight: number;
};

type ConversationEdgeCandidate = {
  source: ConversationVector;
  target: ConversationVector;
  similarity: number;
};

type LabelGenerationResult = {
  labels: ConversationGraphLabel[];
  status: ConversationGraphLabelStatus;
  error?: string;
};

export class GraphService {
  constructor(
    private readonly repository: ContextGraphRepository,
    private readonly provider: RagAiProvider = createRagAiProvider()
  ) {}

  async getConversationGraph(options: ConversationGraphOptions = {}): Promise<ConversationGraphSnapshot> {
    const resolvedOptions = normalizeGraphOptions(options);
    const generatedAt = new Date().toISOString();
    const answerModel = await this.getAnswerModel();
    const [allConversations, scopedConversations, embeddedChunks, indexStatus] = await Promise.all([
      this.repository.listConversations(),
      resolvedOptions.importId
        ? this.repository.getConversationsByImport(resolvedOptions.importId)
        : this.repository.listConversations(),
      this.repository.listEmbeddedChunks(this.provider.name, GEMINI_EMBEDDING_MODEL),
      this.getIndexStatus(answerModel)
    ]);
    const candidateConversations = filterConversations(scopedConversations, resolvedOptions);
    const cappedConversations = candidateConversations.slice(0, resolvedOptions.maxConversations);
    const candidateIds = new Set(cappedConversations.map((conversation) => conversation.id));
    const candidateChunks = embeddedChunks.filter((chunk) => candidateIds.has(chunk.conversationId));

    if (candidateConversations.length === 0) {
      return emptySnapshot({
        status: "empty",
        generatedAt,
        provider: this.provider.name,
        answerModel,
        options: resolvedOptions,
        totalConversations: allConversations.length,
        candidateConversations: 0,
        cappedConversations: 0,
        indexStatus
      });
    }

    if (candidateChunks.length === 0) {
      return emptySnapshot({
        status: "needs_index",
        generatedAt,
        provider: this.provider.name,
        answerModel,
        options: resolvedOptions,
        totalConversations: allConversations.length,
        candidateConversations: candidateConversations.length,
        cappedConversations: cappedConversations.length,
        indexStatus
      });
    }

    const vectors = buildConversationVectors(cappedConversations, candidateChunks);
    if (vectors.length === 0) {
      return emptySnapshot({
        status: "needs_index",
        generatedAt,
        provider: this.provider.name,
        answerModel,
        options: resolvedOptions,
        totalConversations: allConversations.length,
        candidateConversations: candidateConversations.length,
        cappedConversations: cappedConversations.length,
        embeddedChunks: candidateChunks.length,
        indexStatus
      });
    }

    const neighborhood = rankConversationNeighborhood(
      vectors,
      resolvedOptions.similarityThreshold,
      resolvedOptions.maxEdgesPerNode
    );
    const edges = neighborhood.edges.map((candidate) =>
      toGraphEdge(candidate, resolvedOptions.similarityThreshold)
    );
    const communities = detectCommunities(vectors, edges);
    const degreeByNode = countDegrees(edges);
    const seedNodes = vectors.map((vector, index) =>
      toGraphNode(vector, index, degreeByNode.get(vector.conversation.id) ?? 0, communities.communityByNode)
    );
    const nodes = layoutGraphNodes(seedNodes, communities.communities, edges);
    const fingerprint = fingerprintGraph(nodes, edges, resolvedOptions);
    const labels = await this.labelCommunities({
      fingerprint,
      model: answerModel,
      nodes,
      communities: communities.communities,
      vectorsByConversationId: new Map(vectors.map((vector) => [vector.conversation.id, vector])),
      includeAiLabels: resolvedOptions.includeAiLabels
    });
    const labelsByCommunity = new Map(labels.labels.map((label) => [label.communityId, label]));
    const labeledCommunities = communities.communities.map((community) => ({
      ...community,
      label: labelsByCommunity.get(community.id)
    }));
    const colorByCommunity = new Map(labeledCommunities.map((community) => [community.id, community.color]));
    const coloredNodes = nodes.map((node) => ({
      ...node,
      color: colorByCommunity.get(node.communityId) ?? node.color
    }));

    return {
      status: isIndexComplete(indexStatus) ? "ready" : "partial_index",
      generatedAt,
      provider: this.provider.name,
      embeddingModel: GEMINI_EMBEDDING_MODEL,
      answerModel,
      fingerprint,
      options: resolvedOptions,
      nodes: coloredNodes,
      edges,
      neighbors: neighborhood.neighbors,
      communities: labeledCommunities,
      labelStatus: labels.status,
      labelError: labels.error,
      stats: {
        totalConversations: allConversations.length,
        candidateConversations: candidateConversations.length,
        embeddedConversations: vectors.length,
        cappedConversations: cappedConversations.length,
        embeddedChunks: candidateChunks.length,
        ...indexStats(indexStatus),
        edgeCount: edges.length,
        communityCount: labeledCommunities.length
      }
    };
  }

  async getConversationScope(options: ConversationGraphOptions = {}): Promise<ConversationSummary[]> {
    const resolvedOptions = normalizeGraphOptions(options);
    const scopedConversations = resolvedOptions.importId
      ? await this.repository.getConversationsByImport(resolvedOptions.importId)
      : await this.repository.listConversations();
    return filterConversations(scopedConversations, resolvedOptions)
      .slice(0, resolvedOptions.maxConversations);
  }

  private async labelCommunities({
    fingerprint,
    model,
    nodes,
    communities,
    vectorsByConversationId,
    includeAiLabels
  }: {
    fingerprint: string;
    model: RagAnswerModel;
    nodes: ConversationGraphNode[];
    communities: ConversationGraphCommunity[];
    vectorsByConversationId: Map<string, ConversationVector>;
    includeAiLabels: boolean;
  }): Promise<LabelGenerationResult> {
    const eligibleCommunities = communities
      .filter((community) => community.nodeIds.length > 1)
      .sort((left, right) => right.nodeIds.length - left.nodeIds.length || left.id.localeCompare(right.id))
      .slice(0, COMMUNITY_LABEL_LIMIT);

    if (!includeAiLabels || eligibleCommunities.length === 0) {
      return { labels: [], status: "disabled" };
    }

    const cachedLabels = await this.repository.getConversationGraphLabels(fingerprint, this.provider.name, model);
    const cachedByCommunity = new Map(cachedLabels.map((label) => [label.communityId, label]));
    const missingCommunities = eligibleCommunities.filter((community) => !cachedByCommunity.has(community.id));
    if (missingCommunities.length === 0) {
      return { labels: cachedLabels, status: "cached" };
    }

    const hasApiKey = await this.provider.hasApiKey();
    if (!hasApiKey) {
      return {
        labels: cachedLabels,
        status: cachedLabels.length > 0 ? "partial" : "unavailable"
      };
    }

    try {
      const prompt = buildCommunityLabelPrompt(missingCommunities, nodes, vectorsByConversationId);
      const generated = await this.provider.generateAnswer(prompt, model);
      const labels = parseGraphLabels(generated.text, {
        fingerprint,
        provider: this.provider.name,
        model,
        generatedAt: new Date().toISOString(),
        allowedCommunityIds: new Set(missingCommunities.map((community) => community.id))
      });

      if (labels.length > 0) {
        await this.repository.saveConversationGraphLabels(labels);
      }

      const nextLabels = [...cachedLabels, ...labels].sort((left, right) =>
        left.communityId.localeCompare(right.communityId)
      );
      const allEligibleLabeled = eligibleCommunities.every((community) =>
        nextLabels.some((label) => label.communityId === community.id)
      );

      return {
        labels: nextLabels,
        status: allEligibleLabeled ? "generated" : "partial"
      };
    } catch (error) {
      return {
        labels: cachedLabels,
        status: "error",
        error: error instanceof Error ? error.message : "Could not generate cluster names."
      };
    }
  }

  private async getAnswerModel(): Promise<RagAnswerModel> {
    try {
      return (await loadAppSettings()).ragAnswerModel;
    } catch {
      return DEFAULT_RAG_ANSWER_MODEL;
    }
  }

  private async getIndexStatus(answerModel: RagAnswerModel): Promise<RagIndexStatus> {
    const hasApiKey = await this.provider.hasApiKey().catch(() => false);
    return this.repository.getRagIndexStatus(
      this.provider.name,
      GEMINI_EMBEDDING_MODEL,
      answerModel,
      hasApiKey
    );
  }
}

export function normalizeGraphOptions(options: ConversationGraphOptions = {}): ConversationGraphResolvedOptions {
  const similarityThreshold = clampNumber(options.similarityThreshold, 0.1, 0.99, DEFAULT_CONVERSATION_GRAPH_OPTIONS.similarityThreshold);
  const maxEdgesPerNode = Math.max(1, Math.min(12, Math.round(options.maxEdgesPerNode ?? DEFAULT_CONVERSATION_GRAPH_OPTIONS.maxEdgesPerNode)));
  const maxConversations = Math.max(10, Math.min(2500, Math.round(options.maxConversations ?? DEFAULT_CONVERSATION_GRAPH_OPTIONS.maxConversations)));

  return {
    similarityThreshold,
    maxEdgesPerNode,
    maxConversations,
    importId: options.importId,
    favoritesOnly: options.favoritesOnly ?? DEFAULT_CONVERSATION_GRAPH_OPTIONS.favoritesOnly,
    query: options.query?.trim() ?? DEFAULT_CONVERSATION_GRAPH_OPTIONS.query,
    includeAiLabels: options.includeAiLabels ?? DEFAULT_CONVERSATION_GRAPH_OPTIONS.includeAiLabels
  };
}

export function buildConversationVectors(
  conversations: ConversationSummary[],
  chunks: RagEmbeddedChunk[]
): ConversationVector[] {
  const dimension = dominantDimension(chunks);
  if (!dimension) {
    return [];
  }

  const conversationsById = new Map(conversations.map((conversation) => [conversation.id, conversation]));
  const chunksByConversation = new Map<string, RagEmbeddedChunk[]>();
  for (const chunk of chunks) {
    if (!conversationsById.has(chunk.conversationId) || chunk.vector.length !== dimension) {
      continue;
    }

    const current = chunksByConversation.get(chunk.conversationId) ?? [];
    current.push(chunk);
    chunksByConversation.set(chunk.conversationId, current);
  }

  return conversations.flatMap((conversation) => {
    const conversationChunks = chunksByConversation.get(conversation.id) ?? [];
    if (conversationChunks.length === 0) {
      return [];
    }

    const summed = Array.from({ length: dimension }, () => 0);
    let totalWeight = 0;

    for (const chunk of conversationChunks) {
      const weight = Math.max(1, chunk.tokenCount ?? 1);
      for (let index = 0; index < dimension; index += 1) {
        summed[index] += chunk.vector[index] * weight;
      }
      totalWeight += weight;
    }

    if (totalWeight === 0) {
      return [];
    }

    const averaged = summed.map((value) => value / totalWeight);
    const normalized = normalizeVector(averaged);
    if (normalized.length === 0) {
      return [];
    }

    return [
      {
        conversation,
        chunks: conversationChunks,
        vector: normalized,
        tokenWeight: totalWeight
      }
    ];
  });
}

export function rankConversationEdges(
  vectors: ConversationVector[],
  similarityThreshold: number,
  maxEdgesPerNode: number
): ConversationEdgeCandidate[] {
  return rankConversationNeighborhood(vectors, similarityThreshold, maxEdgesPerNode).edges;
}

export function rankConversationNeighborhood(
  vectors: ConversationVector[],
  similarityThreshold: number,
  maxEdgesPerNode: number
): { edges: ConversationEdgeCandidate[]; neighbors: ConversationGraphNeighbor[] } {
  const pairByEdgeId = new Map<string, ConversationEdgeCandidate>();
  const candidatesByNode = new Map<string, ConversationEdgeCandidate[]>(
    vectors.map((vector) => [vector.conversation.id, []])
  );

  for (let leftIndex = 0; leftIndex < vectors.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < vectors.length; rightIndex += 1) {
      const left = vectors[leftIndex];
      const right = vectors[rightIndex];
      const similarity = cosineSimilarity(left.vector, right.vector);
      const candidate = { source: left, target: right, similarity };
      pairByEdgeId.set(edgeId(left.conversation.id, right.conversation.id), candidate);
      candidatesByNode.get(left.conversation.id)?.push(candidate);
      candidatesByNode.get(right.conversation.id)?.push(candidate);
    }
  }

  const visibleEdgeIds = new Set<string>();
  const neighbors: ConversationGraphNeighbor[] = [];

  for (const vector of vectors) {
    const nodeId = vector.conversation.id;
    const ranked = (candidatesByNode.get(nodeId) ?? [])
      .sort((left, right) => compareNeighborCandidates(nodeId, left, right))
      .slice(0, maxEdgesPerNode);

    for (const [index, candidate] of ranked.entries()) {
      const neighborId = otherConversationId(candidate, nodeId);
      const id = edgeId(nodeId, neighborId);
      const status = candidate.similarity >= similarityThreshold ? "visible" : "filtered";

      if (status === "visible") {
        visibleEdgeIds.add(id);
      }

      neighbors.push({
        nodeId,
        neighborId,
        rank: index + 1,
        similarity: candidate.similarity,
        status,
        edgeId: id
      });
    }
  }

  const edges = [...visibleEdgeIds]
    .map((id) => pairByEdgeId.get(id))
    .filter((candidate): candidate is ConversationEdgeCandidate => Boolean(candidate))
    .sort((left, right) =>
      left.source.conversation.id.localeCompare(right.source.conversation.id) ||
      left.target.conversation.id.localeCompare(right.target.conversation.id)
    );

  return { edges, neighbors };
}

export function fingerprintGraph(
  nodes: ConversationGraphNode[],
  edges: ConversationGraphEdge[],
  options: ConversationGraphResolvedOptions
): string {
  return stableHash(
    JSON.stringify({
      options: {
        similarityThreshold: options.similarityThreshold,
        maxEdgesPerNode: options.maxEdgesPerNode,
        maxConversations: options.maxConversations,
        importId: options.importId,
        favoritesOnly: options.favoritesOnly,
        query: options.query
      },
      nodes: nodes.map((node) => [node.id, node.chunkCount, node.messageCount, node.communityId]),
      edges: edges.map((edge) => [edge.source, edge.target, Number(edge.similarity.toFixed(6))])
    })
  );
}

export function parseGraphLabels(
  text: string,
  context: {
    fingerprint: string;
    provider: ChunkEmbeddingRecord["provider"];
    model: RagAnswerModel;
    generatedAt: string;
    allowedCommunityIds: Set<string>;
  }
): ConversationGraphLabel[] {
  const parsed = JSON.parse(extractJsonObject(text)) as {
    communities?: {
      communityId?: unknown;
      label?: unknown;
      summary?: unknown;
    }[];
  };

  return (parsed.communities ?? []).flatMap((community) => {
    const communityId = typeof community.communityId === "string" ? community.communityId : "";
    const label = typeof community.label === "string" ? cleanLabelText(community.label, 48) : "";
    const summary = typeof community.summary === "string" ? cleanLabelText(community.summary, 220) : "";
    if (!context.allowedCommunityIds.has(communityId) || !label || !summary) {
      return [];
    }

    return [
      {
        fingerprint: context.fingerprint,
        provider: context.provider,
        model: context.model,
        communityId,
        label,
        summary,
        generatedAt: context.generatedAt
      }
    ];
  });
}

function filterConversations(
  conversations: ConversationSummary[],
  options: ConversationGraphResolvedOptions
): ConversationSummary[] {
  const query = options.query.toLowerCase();
  return conversations.filter((conversation) => {
    if (options.favoritesOnly && !conversation.isFavorite) {
      return false;
    }

    if (!query) {
      return true;
    }

    return (
      conversation.title.toLowerCase().includes(query) ||
      conversation.preview.toLowerCase().includes(query) ||
      conversation.filename.toLowerCase().includes(query)
    );
  });
}

function emptySnapshot({
  status,
  generatedAt,
  provider,
  answerModel,
  options,
  totalConversations,
  candidateConversations,
  cappedConversations,
  embeddedChunks = 0,
  indexStatus
}: {
  status: ConversationGraphSnapshot["status"];
  generatedAt: string;
  provider: ChunkEmbeddingRecord["provider"];
  answerModel: RagAnswerModel;
  options: ConversationGraphResolvedOptions;
  totalConversations: number;
  candidateConversations: number;
  cappedConversations: number;
  embeddedChunks?: number;
  indexStatus: RagIndexStatus;
}): ConversationGraphSnapshot {
  return {
    status,
    generatedAt,
    provider,
    embeddingModel: GEMINI_EMBEDDING_MODEL,
    answerModel,
    fingerprint: stableHash(`${status}\u001f${totalConversations}\u001f${candidateConversations}\u001f${embeddedChunks}`),
    options,
    nodes: [],
    edges: [],
    neighbors: [],
    communities: [],
    labelStatus: "disabled",
    stats: {
      totalConversations,
      candidateConversations,
      embeddedConversations: 0,
      cappedConversations,
      embeddedChunks,
      ...indexStats(indexStatus),
      edgeCount: 0,
      communityCount: 0
    }
  };
}

function indexStats(indexStatus: RagIndexStatus) {
  return {
    indexTotalChunks: indexStatus.totalChunks,
    indexEmbeddedChunks: indexStatus.embeddedChunks,
    indexMissingChunks: indexStatus.missingChunks,
    indexStaleChunks: indexStatus.staleChunks
  };
}

function isIndexComplete(indexStatus: RagIndexStatus): boolean {
  return indexStatus.totalChunks > 0 && indexStatus.missingChunks === 0 && indexStatus.staleChunks === 0;
}

function toGraphEdge(
  candidate: ConversationEdgeCandidate,
  threshold: number
): ConversationGraphEdge {
  const sourceId = candidate.source.conversation.id;
  const targetId = candidate.target.conversation.id;
  const snippetPair = bestSnippetPair(candidate.source, candidate.target);
  const normalizedStrength = threshold >= 1 ? 1 : (candidate.similarity - threshold) / (1 - threshold);

  return {
    id: edgeId(sourceId, targetId),
    source: sourceId,
    target: targetId,
    similarity: candidate.similarity,
    weight: candidate.similarity,
    width: 1 + Math.max(0, normalizedStrength) * 4,
    color: "rgba(100, 116, 139, 0.45)",
    ...snippetPair
  };
}

function toGraphNode(
  vector: ConversationVector,
  index: number,
  degree: number,
  communityByNode: Map<string, string>
): ConversationGraphNode {
  const angle = index * 2.399963229728653;
  const ring = 12 + Math.sqrt(index + 1) * 2;
  const size = 6 + Math.min(14, Math.sqrt(vector.conversation.messageCount + vector.chunks.length) * 1.6) + Math.min(7, degree * 0.9);
  const communityId = communityByNode.get(vector.conversation.id) ?? "community-1";

  return {
    id: vector.conversation.id,
    title: vector.conversation.title,
    sourceType: vector.conversation.sourceType,
    filename: vector.conversation.filename,
    createdAt: vector.conversation.createdAt,
    updatedAt: vector.conversation.updatedAt,
    messageCount: vector.conversation.messageCount,
    chunkCount: vector.chunks.length,
    degree,
    communityId,
    isFavorite: vector.conversation.isFavorite,
    preview: vector.conversation.preview,
    x: Math.cos(angle) * ring,
    y: Math.sin(angle) * ring,
    size,
    color: COMMUNITY_COLORS[0]
  };
}

export function layoutGraphNodes(
  nodes: ConversationGraphNode[],
  communities: ConversationGraphCommunity[],
  edges: ConversationGraphEdge[]
): ConversationGraphNode[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const communityCenters = placeCommunityCenters(communities, nodes.length);
  const edgesByNode = groupEdgesByNode(edges);
  const positions = new Map<string, { x: number; y: number }>();

  for (const community of communities) {
    const center = communityCenters.get(community.id) ?? { x: 0, y: 0 };
    const nodeIds = [...community.nodeIds]
      .filter((nodeId) => nodeById.has(nodeId))
      .sort((leftId, rightId) => compareLayoutNodes(nodeById.get(leftId), nodeById.get(rightId)));
    const radius = communityNodeRadius(nodeIds.length);

    for (const [index, nodeId] of nodeIds.entries()) {
      const node = nodeById.get(nodeId);
      if (!node) {
        continue;
      }

      const offset = placeNodeInCommunity(index, nodeIds.length, radius);
      const basePosition = {
        x: center.x + offset.x,
        y: center.y + offset.y
      };
      positions.set(
        nodeId,
        applyBridgePull(node, basePosition, communityCenters, edgesByNode, nodeById, radius)
      );
    }
  }

  return nodes.map((node) => ({
    ...node,
    ...(positions.get(node.id) ?? { x: node.x, y: node.y })
  }));
}

function detectCommunities(
  vectors: ConversationVector[],
  edges: ConversationGraphEdge[]
): {
  communityByNode: Map<string, string>;
  communities: ConversationGraphCommunity[];
} {
  const graph = new UndirectedGraph();
  for (const vector of vectors) {
    graph.addNode(vector.conversation.id);
  }

  for (const edge of edges) {
    graph.addUndirectedEdgeWithKey(edge.id, edge.source, edge.target, { weight: edge.weight });
  }

  const rawCommunities = graph.size > 0
    ? louvain(graph, { getEdgeWeight: "weight", randomWalk: false })
    : Object.fromEntries(vectors.map((vector, index) => [vector.conversation.id, index]));
  const grouped = new Map<number, string[]>();
  for (const vector of vectors) {
    const communityNumber = rawCommunities[vector.conversation.id] ?? grouped.size;
    const nodeIds = grouped.get(communityNumber) ?? [];
    nodeIds.push(vector.conversation.id);
    grouped.set(communityNumber, nodeIds);
  }

  const groups = [...grouped.values()].map((nodeIds) => [...nodeIds].sort());
  groups.sort((left, right) => right.length - left.length || left[0].localeCompare(right[0]));

  const communityByNode = new Map<string, string>();
  const communities = groups.map((nodeIds, index): ConversationGraphCommunity => {
    const id = `community-${index + 1}`;
    for (const nodeId of nodeIds) {
      communityByNode.set(nodeId, id);
    }

    return {
      id,
      nodeIds,
      color: COMMUNITY_COLORS[index % COMMUNITY_COLORS.length]
    };
  });

  return { communityByNode, communities };
}

function countDegrees(edges: ConversationGraphEdge[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const edge of edges) {
    counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
    counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
  }
  return counts;
}

function placeCommunityCenters(
  communities: ConversationGraphCommunity[],
  nodeCount: number
): Map<string, { x: number; y: number }> {
  if (communities.length === 0) {
    return new Map();
  }

  if (communities.length === 1) {
    return new Map([[communities[0].id, { x: 0, y: 0 }]]);
  }

  const radius = Math.max(
    MIN_COMMUNITY_CENTER_RADIUS,
    communities.length * 9 + Math.sqrt(Math.max(nodeCount, 1)) * 4
  );
  const angleOffset = -Math.PI / 2;

  return new Map(
    communities.map((community, index) => {
      const angle = angleOffset + (index / communities.length) * Math.PI * 2;
      return [
        community.id,
        {
          x: Math.cos(angle) * radius,
          y: Math.sin(angle) * radius
        }
      ];
    })
  );
}

function communityNodeRadius(nodeCount: number): number {
  if (nodeCount <= 1) {
    return 0;
  }

  return 7 + Math.sqrt(nodeCount) * 5 + Math.min(18, nodeCount * 0.55);
}

function placeNodeInCommunity(index: number, nodeCount: number, radius: number): { x: number; y: number } {
  if (nodeCount <= 1 || index === 0) {
    return { x: 0, y: 0 };
  }

  const angle = (index - 1) * GOLDEN_ANGLE;
  const distance = Math.min(radius, 5 + Math.sqrt(index) * 5.2);

  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance
  };
}

function applyBridgePull(
  node: ConversationGraphNode,
  position: { x: number; y: number },
  communityCenters: Map<string, { x: number; y: number }>,
  edgesByNode: Map<string, ConversationGraphEdge[]>,
  nodeById: Map<string, ConversationGraphNode>,
  communityRadius: number
): { x: number; y: number } {
  const crossCommunityEdges = (edgesByNode.get(node.id) ?? []).filter((edge) => {
    const other = nodeById.get(edge.source === node.id ? edge.target : edge.source);
    return other && other.communityId !== node.communityId;
  });

  if (crossCommunityEdges.length === 0) {
    return position;
  }

  let targetX = 0;
  let targetY = 0;
  let totalWeight = 0;

  for (const edge of crossCommunityEdges) {
    const other = nodeById.get(edge.source === node.id ? edge.target : edge.source);
    const center = other ? communityCenters.get(other.communityId) : undefined;
    if (!center) {
      continue;
    }

    const weight = Math.max(edge.weight, 0.01);
    targetX += center.x * weight;
    targetY += center.y * weight;
    totalWeight += weight;
  }

  if (totalWeight === 0) {
    return position;
  }

  const target = {
    x: targetX / totalWeight,
    y: targetY / totalWeight
  };
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance === 0) {
    return position;
  }

  const pullRatio = Math.min(0.3, 0.11 + crossCommunityEdges.length * 0.045);
  const maxPull = Math.max(6, communityRadius * 0.48);
  const pullDistance = Math.min(distance * pullRatio, maxPull);

  return {
    x: position.x + (dx / distance) * pullDistance,
    y: position.y + (dy / distance) * pullDistance
  };
}

function groupEdgesByNode(edges: ConversationGraphEdge[]): Map<string, ConversationGraphEdge[]> {
  const grouped = new Map<string, ConversationGraphEdge[]>();
  for (const edge of edges) {
    grouped.set(edge.source, [...(grouped.get(edge.source) ?? []), edge]);
    grouped.set(edge.target, [...(grouped.get(edge.target) ?? []), edge]);
  }
  return grouped;
}

function compareLayoutNodes(
  left: ConversationGraphNode | undefined,
  right: ConversationGraphNode | undefined
): number {
  if (!left || !right) {
    return left ? -1 : right ? 1 : 0;
  }

  return right.degree - left.degree || left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
}

function bestSnippetPair(
  source: ConversationVector,
  target: ConversationVector
): Partial<ConversationGraphEdge> {
  const sourceChunks = topRepresentativeChunks(source.chunks);
  const targetChunks = topRepresentativeChunks(target.chunks);
  let best:
    | {
        source: RagEmbeddedChunk;
        target: RagEmbeddedChunk;
        score: number;
      }
    | undefined;

  for (const sourceChunk of sourceChunks) {
    for (const targetChunk of targetChunks) {
      const score = cosineSimilarity(sourceChunk.vector, targetChunk.vector);
      if (!best || score > best.score) {
        best = {
          source: sourceChunk,
          target: targetChunk,
          score
        };
      }
    }
  }

  if (!best) {
    return {};
  }

  return {
    sourceSnippet: createPreview(best.source.text, 180),
    targetSnippet: createPreview(best.target.text, 180),
    sourceChunkId: best.source.id,
    targetChunkId: best.target.id,
    sourceMessageId: best.source.messageId,
    targetMessageId: best.target.messageId
  };
}

function topRepresentativeChunks(chunks: RagEmbeddedChunk[]): RagEmbeddedChunk[] {
  return [...chunks]
    .sort((left, right) => (right.tokenCount ?? 0) - (left.tokenCount ?? 0) || left.id.localeCompare(right.id))
    .slice(0, 6);
}

function buildCommunityLabelPrompt(
  communities: ConversationGraphCommunity[],
  nodes: ConversationGraphNode[],
  vectorsByConversationId: Map<string, ConversationVector>
): string {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const payload = communities.map((community) => ({
    communityId: community.id,
    conversations: community.nodeIds.slice(0, 8).map((nodeId) => {
      const node = nodesById.get(nodeId);
      const vector = vectorsByConversationId.get(nodeId);
      return {
        title: node?.title ?? "Untitled",
        messages: node?.messageCount ?? 0,
        snippet: createPreview(vector?.chunks[0]?.text ?? node?.preview ?? "", 180)
      };
    })
  }));

  return `You name semantic similarity clusters in a local AI conversation graph.
Return only strict JSON in this exact shape:
{"communities":[{"communityId":"community-1","label":"2-5 word label","summary":"one sentence summary"}]}

Use concise, specific labels. Do not mention that these are conversations unless needed.

Clusters:
${JSON.stringify(payload, null, 2)}`;
}

function compareNeighborCandidates(
  nodeId: string,
  left: ConversationEdgeCandidate,
  right: ConversationEdgeCandidate
): number {
  const leftNeighborId = otherConversationId(left, nodeId);
  const rightNeighborId = otherConversationId(right, nodeId);
  return right.similarity - left.similarity || leftNeighborId.localeCompare(rightNeighborId);
}

function otherConversationId(candidate: ConversationEdgeCandidate, nodeId: string): string {
  return candidate.source.conversation.id === nodeId
    ? candidate.target.conversation.id
    : candidate.source.conversation.id;
}

function dominantDimension(chunks: RagEmbeddedChunk[]): number | undefined {
  const counts = new Map<number, number>();
  for (const chunk of chunks) {
    if (chunk.vector.length > 0 && chunk.dimensions === chunk.vector.length) {
      counts.set(chunk.vector.length, (counts.get(chunk.vector.length) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0] - right[0])[0]?.[0];
}

function normalizeVector(vector: number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((total, value) => total + value * value, 0));
  if (magnitude === 0) {
    return [];
  }

  return vector.map((value) => value / magnitude);
}

function edgeId(left: string, right: string): string {
  const [source, target] = [left, right].sort();
  return `edge_${stableHash(`${source}\u001f${target}`)}`;
}

function extractJsonObject(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  if (fenced) {
    return fenced;
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return trimmed;
}

function cleanLabelText(text: string, maxLength: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
}

function clampNumber(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, value));
}
