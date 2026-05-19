import type { MessageRole, NormalizedConversation } from "../types";
import { createId, stableHash } from "../utils/hash";
import { ApproximateTokenCounter, type TokenCounter } from "./tokenCounter";

export type ChunkConfig = {
  targetTokens: number;
  overlapTokens: number;
  minChunkTokens: number;
};

export type ChunkRecordInput = {
  id: string;
  conversationId: string;
  messageId?: string;
  chunkIndex: number;
  text: string;
  tokenCount: number;
  contentHash: string;
  startMessageOrder?: number;
  endMessageOrder?: number;
  createdAt: string;
};

type ChunkMessage = {
  id: string;
  role: MessageRole;
  content: string;
  orderIndex: number;
};

type Segment = {
  messageId: string;
  role: MessageRole;
  text: string;
  tokenCount: number;
  orderIndex: number;
};

const DEFAULT_CHUNK_CONFIG: ChunkConfig = {
  targetTokens: 700,
  overlapTokens: 100,
  minChunkTokens: 80
};

export class ChunkService {
  constructor(
    private readonly tokenCounter: TokenCounter = new ApproximateTokenCounter(),
    private readonly config: ChunkConfig = DEFAULT_CHUNK_CONFIG
  ) {}

  chunkConversation(
    conversation: Pick<NormalizedConversation, "title"> & { id: string },
    messages: ChunkMessage[],
    createdAt = new Date().toISOString()
  ): ChunkRecordInput[] {
    const segments = messages.flatMap((message) => this.messageToSegments(message));
    if (segments.length === 0) {
      return [];
    }

    const draftChunks: Segment[][] = [];
    let current: Segment[] = [];
    let currentTokens = 0;

    for (const segment of segments) {
      const wouldExceedTarget = currentTokens > 0 && currentTokens + segment.tokenCount > this.config.targetTokens;

      if (wouldExceedTarget && currentTokens >= this.config.minChunkTokens) {
        draftChunks.push(current);
        current = this.overlapSegments(current);
        currentTokens = sumTokens(current);
      }

      current.push(segment);
      currentTokens += segment.tokenCount;
    }

    if (current.length > 0) {
      draftChunks.push(current);
    }

    const mergedChunks = this.mergeTinyFinalChunk(draftChunks);

    return mergedChunks.map((chunkSegments, chunkIndex) => {
      const text = chunkSegments.map((segment) => segment.text).join("\n\n").trim();
      const contentHash = stableHash(text);
      const first = chunkSegments[0];
      const last = chunkSegments[chunkSegments.length - 1];
      const messageIds = new Set(chunkSegments.map((segment) => segment.messageId));

      return {
        id: createId("chunk", [conversation.id, chunkIndex, contentHash]),
        conversationId: conversation.id,
        messageId: messageIds.size === 1 ? first.messageId : undefined,
        chunkIndex,
        text,
        tokenCount: this.tokenCounter.count(text),
        contentHash,
        startMessageOrder: first.orderIndex,
        endMessageOrder: last.orderIndex,
        createdAt
      };
    });
  }

  private messageToSegments(message: ChunkMessage): Segment[] {
    const rolePrefix = `${message.role}: `;
    const fullText = `${rolePrefix}${message.content}`.trim();
    const tokenCount = this.tokenCounter.count(fullText);

    if (tokenCount <= this.config.targetTokens) {
      return [
        {
          messageId: message.id,
          role: message.role,
          text: fullText,
          tokenCount,
          orderIndex: message.orderIndex
        }
      ];
    }

    // TODO: Replace this approximate tokenizer with a model-aware tokenizer before embeddings ship.
    const words = message.content.split(/\s+/).filter(Boolean);
    const wordsPerSegment = Math.max(1, Math.floor(words.length * (this.config.targetTokens / tokenCount)));
    const segments: Segment[] = [];

    for (let start = 0; start < words.length; start += wordsPerSegment) {
      const text = `${rolePrefix}${words.slice(start, start + wordsPerSegment).join(" ")}`.trim();
      segments.push({
        messageId: message.id,
        role: message.role,
        text,
        tokenCount: this.tokenCounter.count(text),
        orderIndex: message.orderIndex
      });
    }

    return segments;
  }

  private overlapSegments(segments: Segment[]): Segment[] {
    const overlap: Segment[] = [];
    let tokens = 0;

    for (let index = segments.length - 1; index >= 0; index -= 1) {
      const segment = segments[index];
      if (tokens + segment.tokenCount > this.config.overlapTokens && overlap.length > 0) {
        break;
      }

      overlap.unshift(segment);
      tokens += segment.tokenCount;
    }

    return overlap;
  }

  private mergeTinyFinalChunk(chunks: Segment[][]): Segment[][] {
    if (chunks.length < 2) {
      return chunks;
    }

    const finalChunk = chunks[chunks.length - 1];
    if (sumTokens(finalChunk) >= this.config.minChunkTokens) {
      return chunks;
    }

    const merged = chunks.slice(0, -2);
    const previous = chunks[chunks.length - 2];
    merged.push([...previous, ...finalChunk]);
    return merged;
  }
}

function sumTokens(segments: Segment[]): number {
  return segments.reduce((total, segment) => total + segment.tokenCount, 0);
}
