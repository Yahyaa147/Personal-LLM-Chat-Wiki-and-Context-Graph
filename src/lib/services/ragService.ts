import { createPreview } from "../parsers/claudeParser";
import type { ContextGraphRepository, RagEmbeddedChunk } from "../db/types";
import { loadAppSettings } from "../settings";
import type {
  ChunkEmbeddingRecord,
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
          usageType: "unavailable"
        }
      };
    }

    const prompt = buildGroundedPrompt(trimmed, sources);
    const generated = await this.provider.generateAnswer(prompt, model);
    const answer = generated.text.trim();
    const status = answer ? "answered" : "insufficient_context";
    const usage = generated.usage ?? estimateUsage(prompt, answer);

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
        hasEnoughEvidence: status === "answered" && sources.length > 0,
        usageType: generated.usage ? "provider" : "estimated"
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
        topScore: sources[0]?.score,
        topScores: sources.map((source) => ({
          sourceNumber: source.sourceNumber,
          score: source.score,
          conversationTitle: source.conversationTitle,
          chunkId: source.chunkId
        })),
        usageType: "unavailable"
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
    topScores: [],
    usageType: "unavailable"
  };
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
