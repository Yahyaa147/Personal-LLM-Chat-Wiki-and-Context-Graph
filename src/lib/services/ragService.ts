import { createPreview } from "../parsers/claudeParser";
import type { ContextGraphRepository, RagEmbeddedChunk, RagKeywordChunkHit } from "../db/types";
import { loadAppSettings } from "../settings";
import type {
  CitationClaimRow,
  ChunkEmbeddingRecord,
  CitationQuality,
  RagAskHistoryTurn,
  RagAnswer,
  RagAnswerModel,
  RagAnswerDiagnostics,
  RagIndexProgress,
  RagIndexReceipt,
  RagIndexStatus,
  RagRerankMode,
  RagSource,
  SemanticSearchResult
} from "../types";
import {
  DEFAULT_RAG_ANSWER_MODEL,
  GEMINI_EMBEDDING_MODEL,
  createRagAiProvider,
  type RagAiProvider
} from "./ragProvider";

const EMBEDDING_BATCH_SIZE = 4;
const GEMINI_EMBEDDING_BATCH_TOKEN_BUDGET = 6000;
const GEMINI_EMBEDDING_BATCH_DELAY_MS = 15000;
const SEMANTIC_RESULT_LIMIT = 20;
const ASK_SOURCE_LIMIT = 6;
const VECTOR_CANDIDATE_LIMIT = 40;
const KEYWORD_CANDIDATE_LIMIT = 40;
const RERANK_CANDIDATE_LIMIT = 30;
const SEMANTIC_MIN_SCORE = 0.35;
const ASK_MIN_SCORE = 0.5;
const ASK_HISTORY_LIMIT = 3;
const ASK_HISTORY_ANSWER_PREVIEW_LENGTH = 360;
const ASK_HISTORY_SOURCE_PREVIEW_LENGTH = 220;
const RETRIEVAL_QUERY_LIMIT = 5;

const RETRIEVAL_EXPANSION_GROUPS = [
  {
    triggers: [
      "valuation",
      "valution",
      "value",
      "values",
      "asset",
      "assets",
      "property",
      "land",
      "inheritance",
      "share",
      "distribution",
      "cash",
      "deger",
      "değer",
      "degerleme",
      "değerleme",
      "varlik",
      "varlık",
      "miras",
      "arsa",
      "tarla",
      "nakit",
      "paylasim",
      "paylaşım",
      "dagitim",
      "dağıtım"
    ],
    expansion: "valuation value asset property land inheritance distribution cash değer değerleme varlık miras arsa tarla nakit paylaşım dağıtım"
  },
  {
    triggers: ["exam", "study", "school", "homework", "sınav", "sinav", "ders", "ödev", "odev", "matris", "integral"],
    expansion: "exam study school homework sınav ders ödev matris integral çalışma konu anlatımı"
  },
  {
    triggers: ["travel", "trip", "roadtrip", "route", "gezi", "seyahat", "avrupa", "paris", "amsterdam", "köln", "koln"],
    expansion: "travel trip roadtrip route gezi seyahat avrupa paris amsterdam köln brüksel stuttgart plan"
  },
  {
    triggers: ["react", "typescript", "code", "software", "web", "app", "component", "frontend", "kod", "yazılım"],
    expansion: "react typescript code software web app component frontend kod yazılım proje"
  }
] as const;

type RetrievalPurpose = "semantic" | "ask";

export type RagIndexBuildOptions = {
  conversationIds?: string[];
};

type HybridCandidate = {
  chunk: RagEmbeddedChunk | RagKeywordChunkHit;
  vectorScore: number;
  keywordScore: number;
  exactMatch: boolean;
  titleMatch: boolean;
  lexicalScore: number;
  recencyScore: number;
  localScore: number;
  rerankScore: number;
  rerankReason?: string;
};

type RerankResult = {
  candidates: HybridCandidate[];
  modeUsed: RagRerankMode;
  fallbackReason?: string;
};

export class RagService {
  constructor(
    private readonly repository: ContextGraphRepository,
    private readonly provider: RagAiProvider = createRagAiProvider()
  ) {}

  async getIndexStatus(conversationIds?: string[]): Promise<RagIndexStatus> {
    return this.repository.getRagIndexStatus(
      this.provider.name,
      GEMINI_EMBEDDING_MODEL,
      await this.getAnswerModel(),
      await this.provider.hasApiKey(),
      normalizeConversationScope(conversationIds)
    );
  }

  async buildIndex(
    onProgress?: (progress: RagIndexProgress) => void,
    options: RagIndexBuildOptions = {}
  ): Promise<RagIndexReceipt> {
    await this.requireProviderReady();

    const startedAt = new Date().toISOString();
    const conversationIds = normalizeConversationScope(options.conversationIds);
    const initialStatus = await this.getIndexStatus(conversationIds);
    let embeddedChunks = 0;
    let currentBatch = 0;
    const totalToEmbed = initialStatus.missingChunks + initialStatus.staleChunks;
    const totalBatches = Math.ceil(totalToEmbed / EMBEDDING_BATCH_SIZE);

    while (true) {
      const chunks = await this.repository.listChunksNeedingEmbedding(
        this.provider.name,
        GEMINI_EMBEDDING_MODEL,
        EMBEDDING_BATCH_SIZE,
        conversationIds
      );

      if (chunks.length === 0) {
        break;
      }

      currentBatch += 1;
      const batch = this.provider.name === "Gemini"
        ? selectEmbeddingBatch(chunks, GEMINI_EMBEDDING_BATCH_TOKEN_BUDGET)
        : chunks;
      const vectors = await this.provider.embedTexts(batch.map((chunk) => chunk.text));
      const embeddedAt = new Date().toISOString();

      await this.repository.saveChunkEmbeddings(
        batch.map((chunk, index): ChunkEmbeddingRecord => {
          const vector = vectors[index] ?? [];
          return {
            chunkId: chunk.id,
            provider: this.provider.name,
            model: GEMINI_EMBEDDING_MODEL,
            dimensions: vector.length,
            vector,
            contentHash: chunk.contentHash,
            embeddedAt
          };
        })
      );

      embeddedChunks += batch.length;
      onProgress?.({
        embeddedChunks,
        totalChunks: totalToEmbed,
        currentBatch,
        totalBatches
      });

      if (this.provider.name === "Gemini" && embeddedChunks < totalToEmbed) {
        await delay(GEMINI_EMBEDDING_BATCH_DELAY_MS);
      }
    }

    const finalStatus = await this.getIndexStatus(conversationIds);
    return {
      totalChunks: finalStatus.totalChunks,
      embeddedChunks,
      missingChunks: finalStatus.missingChunks,
      staleChunks: finalStatus.staleChunks,
      startedAt,
      completedAt: new Date().toISOString()
    };
  }

  async semanticSearch(query: string, limit = SEMANTIC_RESULT_LIMIT): Promise<SemanticSearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }

    await this.requireProviderReady();
    return (await this.retrieveSources(trimmed, limit, "semantic")).sources;
  }

  async askArchive(question: string, history: RagAskHistoryTurn[] = []): Promise<RagAnswer> {
    const trimmed = question.trim();
    const generatedAt = new Date().toISOString();
    const model = await this.getAnswerModel();
    const normalizedHistory = normalizeAskHistory(history);

    if (!trimmed) {
      return {
        question,
        answer: "Ask a question first.",
        sources: [],
        status: "not_ready",
        provider: this.provider.name,
        model,
        generatedAt,
        diagnostics: emptyDiagnostics()
      };
    }

    await this.requireProviderReady();
    const retrievalQuery = buildAskRetrievalQuery(trimmed, normalizedHistory);
    const retrieval = await this.retrieveSources(retrievalQuery, ASK_SOURCE_LIMIT, "ask", model);
    const sources = retrieval.sources;
    if (sources.length === 0) {
      return {
        question: trimmed,
        answer: "I do not have enough indexed archive context to answer that yet.",
        sources: [],
        status: "insufficient_context",
        provider: this.provider.name,
        model,
        generatedAt,
        diagnostics: {
          ...retrieval.diagnostics,
          hasEnoughEvidence: false,
          evidenceStatus: "missing",
          evidenceReason: "No indexed chunks matched this question strongly enough.",
          usageType: "unavailable"
        }
      };
    }

    const prompt = buildGroundedPrompt(trimmed, sources, normalizedHistory);
    const generated = await this.provider.generateAnswer(prompt, model);
    const answer = generated.text.trim();
    const usage = generated.usage ?? estimateUsage(prompt, answer);
    const answerLooksLikeRefusal = isInsufficientContextAnswer(answer);
    const citationQuality = answerLooksLikeRefusal
      ? emptyCitationQuality()
      : checkCitationQuality(answer, sources, answer ? "answered" : "insufficient_context");
    const hasValidCitation = citationQuality.citedSourceNumbers.length > 0;
    const status: RagAnswer["status"] =
      answer && !answerLooksLikeRefusal && hasValidCitation ? "answered" : "insufficient_context";
    const evidenceStatus = resolveEvidenceStatus(status, citationQuality);
    const evidenceReason = resolveEvidenceReason(status, citationQuality, answerLooksLikeRefusal);

    return {
      question: trimmed,
      answer: answer || "I do not have enough source evidence to answer that.",
      sources,
      status,
      provider: this.provider.name,
      model,
      generatedAt,
      usage,
      diagnostics: {
        ...retrieval.diagnostics,
        hasEnoughEvidence: evidenceStatus === "supported",
        evidenceStatus,
        evidenceReason,
        usageType: generated.usage ? "provider" : "estimated",
        citationQuality
      }
    };
  }

  private async retrieveSources(
    query: string,
    limit: number,
    purpose: RetrievalPurpose,
    model?: RagAnswerModel
  ): Promise<{ sources: RagSource[]; diagnostics: RagAnswerDiagnostics }> {
    const retrievalQueries = buildRetrievalQueries(query);
    const retrievalText = retrievalQueries.join("\n");
    const [embeddedChunks, keywordHits] = await Promise.all([
      this.repository.listEmbeddedChunks(this.provider.name, GEMINI_EMBEDDING_MODEL),
      this.searchKeywordVariants(retrievalQueries)
    ]);

    if (embeddedChunks.length === 0 && keywordHits.length === 0) {
      return {
        sources: [],
        diagnostics: emptyDiagnostics()
      };
    }

    const [queryVector] = embeddedChunks.length > 0 ? await this.provider.embedTexts([retrievalText]) : [[]];
    const vectorCandidates = rankVectorCandidates(queryVector, embeddedChunks, VECTOR_CANDIDATE_LIMIT);
    const localCandidates = mergeHybridCandidates(retrievalText, vectorCandidates, keywordHits)
      .sort(compareHybridCandidates)
      .slice(0, RERANK_CANDIDATE_LIMIT);
    const requestedRerankMode = await this.getRerankMode();
    const reranked = await this.rerankCandidates(query, localCandidates, requestedRerankMode, model ?? (await this.getAnswerModel()));
    const threshold = purpose === "ask" ? ASK_MIN_SCORE : SEMANTIC_MIN_SCORE;
    const acceptedCandidates = reranked.candidates
      .filter((candidate) => candidate.rerankScore >= threshold)
      .sort(compareHybridCandidates)
      .slice(0, limit);
    const sources = acceptedCandidates.map(toRagSource);
    const rejectedCandidateCount = Math.max(0, reranked.candidates.length - acceptedCandidates.length);

    return {
      sources,
      diagnostics: {
        chunksSearched: embeddedChunks.length,
        candidateCount: reranked.candidates.length,
        rejectedCandidateCount,
        sourcesReturned: sources.length,
        hasEnoughEvidence: false,
        evidenceStatus: sources.length > 0 ? "weak" : "missing",
        evidenceReason: sources.length > 0
          ? "Retrieved chunks are candidate leads until an answer is supported by citations."
          : "No hybrid retrieval candidate passed the evidence threshold.",
        rerankModeUsed: reranked.modeUsed,
        rerankFallbackReason: reranked.fallbackReason,
        topScore: sources[0]?.score,
        topScores: sources.map(sourceScoreBreakdown),
        usageType: "unavailable",
        citationQuality: emptyCitationQuality()
      }
    };
  }

  private async rerankCandidates(
    query: string,
    candidates: HybridCandidate[],
    mode: RagRerankMode,
    model: RagAnswerModel
  ): Promise<RerankResult> {
    if (mode !== "gemini" || candidates.length === 0) {
      return { candidates, modeUsed: "local" };
    }

    try {
      const prompt = buildRerankPrompt(query, candidates);
      const generated = await this.provider.generateAnswer(prompt, model);
      const relevanceByChunk = parseRerankJson(generated.text);
      if (relevanceByChunk.size === 0) {
        return {
          candidates,
          modeUsed: "local",
          fallbackReason: "Gemini reranker returned no usable relevance scores."
        };
      }

      const reranked = candidates
        .map((candidate) => {
          const relevance = relevanceByChunk.get(candidate.chunk.id);
          if (!relevance) {
            return candidate;
          }

          const rerankScore = clamp01(0.75 * relevance.score + 0.25 * candidate.localScore);
          return {
            ...candidate,
            rerankScore,
            rerankReason: relevance.reason
          };
        })
        .sort(compareHybridCandidates);

      return { candidates: reranked, modeUsed: "gemini" };
    } catch (error) {
      return {
        candidates,
        modeUsed: "local",
        fallbackReason: error instanceof Error ? error.message : "Gemini reranker failed."
      };
    }
  }

  private async searchKeywordVariants(queries: string[]): Promise<RagKeywordChunkHit[]> {
    const querySet = uniqueNonEmpty(queries).slice(0, RETRIEVAL_QUERY_LIMIT);
    const hitGroups = await Promise.all(
      querySet.map((variant) => this.repository.searchChunksByKeyword(variant, KEYWORD_CANDIDATE_LIMIT))
    );
    const bestByChunk = new Map<string, RagKeywordChunkHit>();

    for (const hits of hitGroups) {
      for (const hit of hits) {
        const current = bestByChunk.get(hit.id);
        if (!current || hit.keywordRank < current.keywordRank) {
          bestByChunk.set(hit.id, hit);
        }
      }
    }

    return [...bestByChunk.values()]
      .sort((left, right) => left.keywordRank - right.keywordRank || left.id.localeCompare(right.id))
      .slice(0, KEYWORD_CANDIDATE_LIMIT);
  }

  private async getAnswerModel(): Promise<RagAnswerModel> {
    try {
      return (await loadAppSettings()).ragAnswerModel;
    } catch {
      return DEFAULT_RAG_ANSWER_MODEL;
    }
  }

  private async getRerankMode(): Promise<RagRerankMode> {
    try {
      return (await loadAppSettings()).ragRerankMode;
    } catch {
      return "local";
    }
  }

  private async requireProviderReady(): Promise<void> {
    const hasApiKey = await this.provider.hasApiKey();
    if (!hasApiKey) {
      throw new Error("Add a Gemini API key in Settings before using RAG.");
    }
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, milliseconds));
}

function selectEmbeddingBatch<T extends { text: string; tokenCount?: number }>(chunks: T[], tokenBudget: number): T[] {
  const selected: T[] = [];
  let totalTokens = 0;

  for (const chunk of chunks) {
    const chunkTokens = estimateChunkTokens(chunk);
    if (selected.length > 0 && totalTokens + chunkTokens > tokenBudget) {
      break;
    }

    selected.push(chunk);
    totalTokens += chunkTokens;
  }

  return selected.length > 0 ? selected : chunks.slice(0, 1);
}

function estimateChunkTokens(chunk: { text: string; tokenCount?: number }): number {
  if (typeof chunk.tokenCount === "number" && Number.isFinite(chunk.tokenCount) && chunk.tokenCount > 0) {
    return chunk.tokenCount;
  }

  return Math.max(1, Math.ceil(chunk.text.length / 4));
}

function emptyDiagnostics(): RagAnswerDiagnostics {
  return {
    chunksSearched: 0,
    candidateCount: 0,
    rejectedCandidateCount: 0,
    sourcesReturned: 0,
    hasEnoughEvidence: false,
    evidenceStatus: "missing",
    evidenceReason: "No indexed chunks were available for retrieval.",
    rerankModeUsed: "local",
    topScores: [],
    usageType: "unavailable",
    citationQuality: emptyCitationQuality()
  };
}

function emptyCitationQuality(): CitationQuality {
  return {
    status: "pass",
    citedSourceNumbers: [],
    invalidCitations: [],
    uncitedSourceNumbers: [],
    uncitedClaimCount: 0,
    checkedSentenceCount: 0,
    claimRows: []
  };
}

function rankVectorCandidates(queryVector: number[], chunks: RagEmbeddedChunk[], limit: number): HybridCandidate[] {
  return chunks
    .map((chunk) => ({
      chunk,
      vectorScore: clamp01(cosineSimilarity(queryVector, chunk.vector))
    }))
    .filter((candidate) => candidate.vectorScore > 0)
    .sort((left, right) => right.vectorScore - left.vectorScore || left.chunk.id.localeCompare(right.chunk.id))
    .slice(0, limit)
    .map(({ chunk, vectorScore }) => createHybridCandidate(chunk, { vectorScore }));
}

function mergeHybridCandidates(
  query: string,
  vectorCandidates: HybridCandidate[],
  keywordHits: RagKeywordChunkHit[]
): HybridCandidate[] {
  const candidatesByChunk = new Map<string, HybridCandidate>();

  for (const candidate of vectorCandidates) {
    candidatesByChunk.set(candidate.chunk.id, candidate);
  }

  keywordHits.forEach((hit, index) => {
    const existing = candidatesByChunk.get(hit.id);
    const keywordScore = keywordScoreForIndex(index, keywordHits.length);
    if (existing) {
      candidatesByChunk.set(hit.id, {
        ...existing,
        chunk: existing.chunk,
        keywordScore: Math.max(existing.keywordScore, keywordScore)
      });
    } else {
      candidatesByChunk.set(hit.id, createHybridCandidate(hit, { keywordScore }));
    }
  });

  const candidates = [...candidatesByChunk.values()];
  const dated = candidates
    .map((candidate) => ({ candidate, time: candidate.chunk.date ? Date.parse(candidate.chunk.date) : Number.NaN }))
    .filter((item) => !Number.isNaN(item.time));
  const minTime = Math.min(...dated.map((item) => item.time));
  const maxTime = Math.max(...dated.map((item) => item.time));

  return candidates.map((candidate) => {
    const exactMatch = hasExactMatch(query, candidate.chunk);
    const titleMatch = hasTitleMatch(query, candidate.chunk);
    const lexicalScore = lexicalOverlapScore(query, `${candidate.chunk.conversationTitle} ${candidate.chunk.text}`);
    const parsedTime = candidate.chunk.date ? Date.parse(candidate.chunk.date) : Number.NaN;
    const recencyScore = Number.isNaN(parsedTime)
      ? 0
      : minTime === maxTime
        ? 0.5
        : clamp01((parsedTime - minTime) / (maxTime - minTime));
    const localScore = localRerankScore({
      vectorScore: candidate.vectorScore,
      keywordScore: candidate.keywordScore,
      exactMatch,
      titleMatch,
      lexicalScore,
      recencyScore
    });

    return {
      ...candidate,
      exactMatch,
      titleMatch,
      lexicalScore,
      recencyScore,
      localScore,
      rerankScore: localScore
    };
  });
}

function createHybridCandidate(
  chunk: RagEmbeddedChunk | RagKeywordChunkHit,
  scores: { vectorScore?: number; keywordScore?: number }
): HybridCandidate {
  return {
    chunk,
    vectorScore: scores.vectorScore ?? 0,
    keywordScore: scores.keywordScore ?? 0,
    exactMatch: false,
    titleMatch: false,
    lexicalScore: 0,
    recencyScore: 0,
    localScore: 0,
    rerankScore: 0
  };
}

function keywordScoreForIndex(index: number, total: number): number {
  if (total <= 1) {
    return 1;
  }

  return clamp01(1 - (index / (total - 1)) * 0.5);
}

function localRerankScore({
  vectorScore,
  keywordScore,
  exactMatch,
  titleMatch,
  lexicalScore,
  recencyScore
}: {
  vectorScore: number;
  keywordScore: number;
  exactMatch: boolean;
  titleMatch: boolean;
  lexicalScore: number;
  recencyScore: number;
}): number {
  return clamp01(
    vectorScore * 0.35 +
      keywordScore * 0.3 +
      (exactMatch ? 0.15 : 0) +
      (titleMatch ? 0.1 : 0) +
      lexicalScore * 0.07 +
      recencyScore * 0.03
  );
}

function hasExactMatch(query: string, chunk: RagEmbeddedChunk | RagKeywordChunkHit): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return false;
  }

  return normalizeSearchText(`${chunk.conversationTitle} ${chunk.text}`).includes(normalizedQuery);
}

function hasTitleMatch(query: string, chunk: RagEmbeddedChunk | RagKeywordChunkHit): boolean {
  const title = normalizeSearchText(chunk.conversationTitle);
  if (!title) {
    return false;
  }

  const queryTerms = [...normalizedTerms(query)];
  return queryTerms.some((term) => title.includes(term));
}

function compareHybridCandidates(left: HybridCandidate, right: HybridCandidate): number {
  return right.rerankScore - left.rerankScore || right.localScore - left.localScore || left.chunk.id.localeCompare(right.chunk.id);
}

function toRagSource(candidate: HybridCandidate, index: number): RagSource {
  return {
    id: `S${index + 1}`,
    sourceNumber: index + 1,
    chunkId: candidate.chunk.id,
    conversationId: candidate.chunk.conversationId,
    conversationTitle: candidate.chunk.conversationTitle,
    messageId: candidate.chunk.messageId,
    role: candidate.chunk.role,
    date: candidate.chunk.date,
    snippet: createPreview(candidate.chunk.text, 260),
    text: candidate.chunk.text,
    score: candidate.rerankScore,
    vectorScore: candidate.vectorScore,
    keywordScore: candidate.keywordScore,
    rerankScore: candidate.rerankScore,
    exactMatch: candidate.exactMatch,
    titleMatch: candidate.titleMatch,
    rerankReason: candidate.rerankReason
  };
}

function sourceScoreBreakdown(source: RagSource): RagAnswerDiagnostics["topScores"][number] {
  return {
    sourceNumber: source.sourceNumber,
    score: source.score,
    vectorScore: source.vectorScore,
    keywordScore: source.keywordScore,
    rerankScore: source.rerankScore,
    exactMatch: source.exactMatch,
    titleMatch: source.titleMatch,
    conversationTitle: source.conversationTitle,
    chunkId: source.chunkId,
    rerankReason: source.rerankReason
  };
}

function normalizeAskHistory(history: RagAskHistoryTurn[]): RagAskHistoryTurn[] {
  return history
    .slice(-ASK_HISTORY_LIMIT)
    .map((turn) => ({
      question: previewText(turn.question, ASK_HISTORY_ANSWER_PREVIEW_LENGTH),
      answer: turn.status === "answered" ? previewText(turn.answer, ASK_HISTORY_ANSWER_PREVIEW_LENGTH) : "",
      status: turn.status,
      generatedAt: turn.generatedAt,
      sources: (turn.sources ?? []).slice(0, 3).map((source) => ({
        conversationTitle: previewText(source.conversationTitle, 120),
        snippet: previewText(source.snippet, ASK_HISTORY_SOURCE_PREVIEW_LENGTH),
        score: source.score
      }))
    }))
    .filter((turn) => turn.question.length > 0);
}

export function buildAskRetrievalQuery(question: string, history: RagAskHistoryTurn[] = []): string {
  const normalizedHistory = normalizeAskHistory(history);
  if (normalizedHistory.length === 0) {
    return question;
  }

  const historyText = normalizedHistory.flatMap((turn) => [
    turn.question,
    turn.answer,
    ...(turn.sources ?? []).map((source) => `${source.conversationTitle} ${source.snippet}`)
  ]);

  return [question, ...historyText].filter((part) => part.trim().length > 0).join("\n\n");
}

export function buildRetrievalQueries(query: string): string[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return [];
  }

  const variants = [query, normalizedQuery, spellingNormalizedQuery(normalizedQuery)];
  const matchedExpansions = RETRIEVAL_EXPANSION_GROUPS
    .filter((group) => group.triggers.some((trigger) => normalizedQuery.includes(trigger)))
    .map((group) => group.expansion);

  if (matchedExpansions.length > 0) {
    variants.push(`${query}\n${matchedExpansions.join("\n")}`);
    variants.push(...matchedExpansions);
  }

  return uniqueNonEmpty(variants);
}

function spellingNormalizedQuery(query: string): string {
  return query
    .replace(/\bvalution\b/g, "valuation")
    .replace(/\binfos\b/g, "information")
    .replace(/\binfo\b/g, "information")
    .replace(/\bdegerleme\b/g, "değerleme")
    .replace(/\bdeger\b/g, "değer")
    .replace(/\bvarlik\b/g, "varlık")
    .replace(/\bpaylasim\b/g, "paylaşım")
    .replace(/\bdagitim\b/g, "dağıtım");
}

function buildRerankPrompt(question: string, candidates: HybridCandidate[]): string {
  const payload = candidates.map((candidate, index) => ({
    rank: index + 1,
    chunkId: candidate.chunk.id,
    conversationTitle: candidate.chunk.conversationTitle,
    role: candidate.chunk.role,
    localScore: Number(candidate.localScore.toFixed(4)),
    vectorScore: Number(candidate.vectorScore.toFixed(4)),
    keywordScore: Number(candidate.keywordScore.toFixed(4)),
    exactMatch: candidate.exactMatch,
    titleMatch: candidate.titleMatch,
    text: createPreview(candidate.chunk.text, 900)
  }));

  return `You rerank RAG candidates for a local AI conversation archive.
Return JSON only, with this shape:
{"candidates":[{"chunkId":"chunk id","relevance":0.0,"reason":"short reason"}]}
Use relevance 0 when the candidate does not help answer the question, and 1 when it directly answers it.

Question:
${question}

Candidates:
${JSON.stringify(payload, null, 2)}`;
}

function parseRerankJson(text: string): Map<string, { score: number; reason?: string }> {
  const cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const parsed = JSON.parse(cleaned) as { candidates?: { chunkId?: unknown; relevance?: unknown; reason?: unknown }[] };
  const scores = new Map<string, { score: number; reason?: string }>();

  for (const item of parsed.candidates ?? []) {
    if (typeof item.chunkId !== "string" || typeof item.relevance !== "number") {
      continue;
    }

    scores.set(item.chunkId, {
      score: clamp01(item.relevance),
      reason: typeof item.reason === "string" ? item.reason : undefined
    });
  }

  return scores;
}

function normalizeSearchText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function uniqueNonEmpty(values: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const value of values) {
    const normalized = value.replace(/\s+/g, " ").trim();
    if (!normalized || seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    unique.push(value.trim());
  }

  return unique;
}

function normalizeConversationScope(conversationIds?: string[]): string[] | undefined {
  if (conversationIds === undefined) {
    return undefined;
  }

  return [...new Set(conversationIds.filter((id) => id.trim().length > 0))];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(0, Math.min(1, value));
}

function isInsufficientContextAnswer(answer: string): boolean {
  const normalized = answer.toLowerCase().replace(/\s+/g, " ").trim();
  if (!normalized) {
    return true;
  }

  return [
    "do not have enough information",
    "don't have enough information",
    "not enough information",
    "do not have enough context",
    "don't have enough context",
    "insufficient context",
    "cannot answer",
    "can't answer",
    "sources do not contain",
    "provided sources do not contain",
    "provided sources don't contain",
    "do not contain any record",
    "don't contain any record",
    "do not have enough source evidence",
    "not enough indexed archive context"
  ].some((phrase) => normalized.includes(phrase));
}

function resolveEvidenceStatus(
  status: RagAnswer["status"],
  citationQuality: CitationQuality
): RagAnswerDiagnostics["evidenceStatus"] {
  if (status !== "answered") {
    return "weak";
  }

  return citationQuality.status === "fail" ? "weak" : "supported";
}

function resolveEvidenceReason(
  status: RagAnswer["status"],
  citationQuality: CitationQuality,
  answerLooksLikeRefusal: boolean
): string | undefined {
  if (status === "answered" && citationQuality.status !== "fail") {
    return undefined;
  }

  if (answerLooksLikeRefusal) {
    return "The closest source chunks did not contain enough direct evidence to answer confidently.";
  }

  if (citationQuality.invalidCitations.length > 0) {
    return "The answer included citations that did not map to returned source cards.";
  }

  if (citationQuality.citedSourceNumbers.length === 0) {
    return "The generated answer did not cite any returned source card.";
  }

  return "The available source evidence was not strong enough for a supported answer.";
}

export function checkCitationQuality(
  answer: string,
  sources: RagSource[],
  status: RagAnswer["status"]
): CitationQuality {
  if (status !== "answered" || sources.length === 0) {
    return emptyCitationQuality();
  }

  const availableSourceNumbers = new Set(sources.map((source) => source.sourceNumber));
  const sourcesByNumber = new Map(sources.map((source) => [source.sourceNumber, source]));
  const citedSourceNumbers = new Set<number>();
  const invalidCitations = new Set<string>();
  for (const match of answer.matchAll(/\[S(\d+)\]/gi)) {
    const sourceNumber = Number(match[1]);
    if (availableSourceNumbers.has(sourceNumber)) {
      citedSourceNumbers.add(sourceNumber);
    } else {
      invalidCitations.add(match[0]);
    }
  }

  const sentences = splitAnswerSentences(answer).filter(isSubstantiveSentence);
  const claimRows = sentences.map((sentence, index) => {
    const row = buildClaimRow(sentence, index, availableSourceNumbers, sourcesByNumber);
    return row;
  });

  const uncitedSourceNumbers = sources
    .map((source) => source.sourceNumber)
    .filter((sourceNumber) => !citedSourceNumbers.has(sourceNumber));
  const uncitedClaimCount = claimRows.filter((claim) => claim.validSourceNumbers.length === 0).length;

  let citationStatus: CitationQuality["status"] = "pass";
  if (invalidCitations.size > 0 || citedSourceNumbers.size === 0) {
    citationStatus = "fail";
  } else if (uncitedClaimCount > 0 || uncitedSourceNumbers.length > 0) {
    citationStatus = "warning";
  }

  return {
    status: citationStatus,
    citedSourceNumbers: [...citedSourceNumbers].sort((left, right) => left - right),
    invalidCitations: [...invalidCitations],
    uncitedSourceNumbers,
    uncitedClaimCount,
    checkedSentenceCount: claimRows.length,
    claimRows
  };
}

function buildClaimRow(
  sentence: string,
  index: number,
  availableSourceNumbers: Set<number>,
  sourcesByNumber: Map<number, RagSource>
): CitationClaimRow {
  const claimText = normalizeClaimText(sentence);
  const citedSourceNumbers: number[] = [];
  const validSourceNumbers: number[] = [];
  const invalidCitations: string[] = [];

  for (const match of sentence.matchAll(/\[S(\d+)\]/gi)) {
    const sourceNumber = Number(match[1]);
    citedSourceNumbers.push(sourceNumber);
    if (availableSourceNumbers.has(sourceNumber)) {
      validSourceNumbers.push(sourceNumber);
    } else {
      invalidCitations.push(match[0]);
    }
  }

  const status: CitationClaimRow["status"] =
    invalidCitations.length > 0 ? "invalid" : validSourceNumbers.length > 0 ? "cited" : "uncited";

  return {
    id: `claim-${index + 1}`,
    claimText,
    status,
    citedSourceNumbers: uniqueSortedNumbers(citedSourceNumbers),
    validSourceNumbers: uniqueSortedNumbers(validSourceNumbers),
    invalidCitations: [...new Set(invalidCitations)],
    sourceSnippets: uniqueSortedNumbers(validSourceNumbers)
      .map((sourceNumber) => {
        const source = sourcesByNumber.get(sourceNumber);
        if (!source) {
          return undefined;
        }

        return {
          sourceNumber,
          conversationTitle: source.conversationTitle,
          snippet: source.snippet,
          overlapScore: lexicalOverlapScore(claimText, source.text)
        };
      })
      .filter((snippet): snippet is CitationClaimRow["sourceSnippets"][number] => Boolean(snippet))
  };
}

function splitAnswerSentences(answer: string): string[] {
  return answer
    .replace(/\s+/g, " ")
    .match(/[^.!?]+(?:[.!?]+|$)(?:\s*\[S\d+\])*/gi) ?? [];
}

function isSubstantiveSentence(sentence: string): boolean {
  const withoutCitations = sentence.replace(/\[S\d+\]/gi, "").trim();
  const wordCount = withoutCitations.split(/\s+/).filter(Boolean).length;
  return /[a-z]/i.test(withoutCitations) && wordCount >= 4;
}

function normalizeClaimText(sentence: string): string {
  return sentence.replace(/\[S\d+\]/gi, "").replace(/\s+/g, " ").trim();
}

function uniqueSortedNumbers(values: number[]): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

function lexicalOverlapScore(claimText: string, sourceText: string): number {
  const claimTerms = normalizedTerms(claimText);
  const sourceTerms = normalizedTerms(sourceText);
  if (claimTerms.size === 0) {
    return 0;
  }

  const overlapCount = [...claimTerms].filter((term) => sourceTerms.has(term)).length;
  return overlapCount / claimTerms.size;
}

function normalizedTerms(text: string): Set<string> {
  const stopWords = new Set([
    "about",
    "after",
    "also",
    "and",
    "are",
    "because",
    "been",
    "but",
    "can",
    "for",
    "from",
    "has",
    "have",
    "into",
    "not",
    "that",
    "the",
    "their",
    "this",
    "use",
    "was",
    "with",
    "you",
    "your"
  ]);

  return new Set(
    text
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((term) => term.length > 2 && !stopWords.has(term)) ?? []
  );
}

function estimateUsage(prompt: string, answer: string): RagAnswer["usage"] {
  const inputTokens = approximateTokenCount(prompt);
  const outputTokens = approximateTokenCount(answer);
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens
  };
}

function approximateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }

  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length === 0 || left.length !== right.length) {
    return 0;
  }

  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;

  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftMagnitude += left[index] * left[index];
    rightMagnitude += right[index] * right[index];
  }

  if (leftMagnitude === 0 || rightMagnitude === 0) {
    return 0;
  }

  return dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
}

export function rankChunks(queryVector: number[], chunks: RagEmbeddedChunk[], limit: number): RagSource[] {
  return chunks
    .map((chunk) => ({
      chunk,
      score: clamp01(cosineSimilarity(queryVector, chunk.vector))
    }))
    .filter((result) => result.score > 0)
    .sort((left, right) => right.score - left.score || left.chunk.id.localeCompare(right.chunk.id))
    .slice(0, limit)
    .map(({ chunk, score }, index) => ({
      id: `S${index + 1}`,
      sourceNumber: index + 1,
      chunkId: chunk.id,
      conversationId: chunk.conversationId,
      conversationTitle: chunk.conversationTitle,
      messageId: chunk.messageId,
      role: chunk.role,
      date: chunk.date,
      snippet: createPreview(chunk.text, 260),
      text: chunk.text,
      score,
      vectorScore: score,
      keywordScore: 0,
      rerankScore: score,
      exactMatch: false,
      titleMatch: false
    }));
}

function buildAskSessionContext(history: RagAskHistoryTurn[]): string {
  const normalizedHistory = normalizeAskHistory(history);
  if (normalizedHistory.length === 0) {
    return "None.";
  }

  return normalizedHistory
    .map((turn, index) => {
      const parts = [`Turn ${index + 1} question: ${turn.question}`, `Turn ${index + 1} status: ${turn.status}`];
      if (turn.answer) {
        parts.push(`Turn ${index + 1} answer summary: ${turn.answer}`);
      }
      if (turn.sources?.length) {
        parts.push(
          `Turn ${index + 1} prior source leads: ${turn.sources
            .map((source) => `${source.conversationTitle}: ${source.snippet}`)
            .join(" | ")}`
        );
      }

      return parts.join("\n");
    })
    .join("\n\n");
}

function previewText(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trim()}...`;
}

export function buildGroundedPrompt(question: string, sources: RagSource[], history: RagAskHistoryTurn[] = []): string {
  const sourceText = sources
    .map(
      (source) => `[S${source.sourceNumber}]
Conversation: ${source.conversationTitle}
Role: ${source.role}
Text:
${source.text}`
    )
    .join("\n\n");

  return `You answer questions about a local archive of AI conversations.
Use only the sources below. If the sources do not contain enough evidence, say you do not have enough information.
Cite claims with source IDs like [S1] and [S2]. Do not cite sources that were not provided.
Use recent Ask session context only to understand follow-up references. Do not treat prior Ask answers as source evidence.

Recent Ask session context:
${buildAskSessionContext(history)}

Question:
${question}

Sources:
${sourceText}

Answer:`;
}
