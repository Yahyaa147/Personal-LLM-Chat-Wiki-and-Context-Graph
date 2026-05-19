import { createPreview } from "../parsers/claudeParser";
import type { ContextGraphRepository, RagEmbeddedChunk } from "../db/types";
import { loadAppSettings } from "../settings";
import type {
  CitationClaimRow,
  ChunkEmbeddingRecord,
  CitationQuality,
  RagAnswer,
  RagAnswerModel,
  RagAnswerDiagnostics,
  RagIndexProgress,
  RagIndexReceipt,
  RagIndexStatus,
  RagSource,
  SemanticSearchResult
} from "../types";
import {
  DEFAULT_RAG_ANSWER_MODEL,
  GEMINI_EMBEDDING_MODEL,
  createRagAiProvider,
  type RagAiProvider
} from "./ragProvider";

const EMBEDDING_BATCH_SIZE = 8;
const SEMANTIC_RESULT_LIMIT = 20;
const ASK_SOURCE_LIMIT = 6;

export class RagService {
  constructor(
    private readonly repository: ContextGraphRepository,
    private readonly provider: RagAiProvider = createRagAiProvider()
  ) {}

  async getIndexStatus(): Promise<RagIndexStatus> {
    return this.repository.getRagIndexStatus(
      this.provider.name,
      GEMINI_EMBEDDING_MODEL,
      await this.getAnswerModel(),
      await this.provider.hasApiKey()
    );
  }

  async buildIndex(onProgress?: (progress: RagIndexProgress) => void): Promise<RagIndexReceipt> {
    await this.requireProviderReady();

    const startedAt = new Date().toISOString();
    const initialStatus = await this.getIndexStatus();
    let embeddedChunks = 0;
    let currentBatch = 0;
    const totalToEmbed = initialStatus.missingChunks + initialStatus.staleChunks;
    const totalBatches = Math.ceil(totalToEmbed / EMBEDDING_BATCH_SIZE);

    while (true) {
      const chunks = await this.repository.listChunksNeedingEmbedding(
        this.provider.name,
        GEMINI_EMBEDDING_MODEL,
        EMBEDDING_BATCH_SIZE
      );

      if (chunks.length === 0) {
        break;
      }

      currentBatch += 1;
      const vectors = await this.provider.embedTexts(chunks.map((chunk) => chunk.text));
      const embeddedAt = new Date().toISOString();

      await this.repository.saveChunkEmbeddings(
        chunks.map((chunk, index): ChunkEmbeddingRecord => {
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

      embeddedChunks += chunks.length;
      onProgress?.({
        embeddedChunks,
        totalChunks: initialStatus.totalChunks,
        currentBatch,
        totalBatches
      });
    }

    const finalStatus = await this.getIndexStatus();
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
    return (await this.retrieveSources(trimmed, limit)).sources;
  }

  async askArchive(question: string): Promise<RagAnswer> {
    const trimmed = question.trim();
    const generatedAt = new Date().toISOString();
    const model = await this.getAnswerModel();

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
    const retrieval = await this.retrieveSources(trimmed, ASK_SOURCE_LIMIT);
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

    const prompt = buildGroundedPrompt(trimmed, sources);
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
    limit: number
  ): Promise<{ sources: RagSource[]; diagnostics: RagAnswerDiagnostics }> {
    const chunks = await this.repository.listEmbeddedChunks(this.provider.name, GEMINI_EMBEDDING_MODEL);
    if (chunks.length === 0) {
      return {
        sources: [],
        diagnostics: emptyDiagnostics()
      };
    }

    const [queryVector] = await this.provider.embedTexts([query]);
    const sources = rankChunks(queryVector, chunks, limit);

    return {
      sources,
      diagnostics: {
        chunksSearched: chunks.length,
        sourcesReturned: sources.length,
        hasEnoughEvidence: false,
        evidenceStatus: "weak",
        evidenceReason: "Retrieved chunks are candidate leads until an answer is supported by citations.",
        topScore: sources[0]?.score,
        topScores: sources.map((source) => ({
          sourceNumber: source.sourceNumber,
          score: source.score,
          conversationTitle: source.conversationTitle,
          chunkId: source.chunkId
        })),
        usageType: "unavailable",
        citationQuality: emptyCitationQuality()
      }
    };
  }

  private async getAnswerModel(): Promise<RagAnswerModel> {
    try {
      return (await loadAppSettings()).ragAnswerModel;
    } catch {
      return DEFAULT_RAG_ANSWER_MODEL;
    }
  }

  private async requireProviderReady(): Promise<void> {
    const hasApiKey = await this.provider.hasApiKey();
    if (!hasApiKey) {
      throw new Error("Add a Gemini API key in Settings before using RAG.");
    }
  }
}

function emptyDiagnostics(): RagAnswerDiagnostics {
  return {
    chunksSearched: 0,
    sourcesReturned: 0,
    hasEnoughEvidence: false,
    evidenceStatus: "missing",
    evidenceReason: "No indexed chunks were available for retrieval.",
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
      score: cosineSimilarity(queryVector, chunk.vector)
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
      score
    }));
}

export function buildGroundedPrompt(question: string, sources: RagSource[]): string {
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

Question:
${question}

Sources:
${sourceText}

Answer:`;
}
