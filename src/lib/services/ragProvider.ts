import { isTauriRuntime } from "../environment";
import type { RagAnswer, RagAnswerModel } from "../types";

export const GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";
export const DEFAULT_RAG_ANSWER_MODEL: RagAnswerModel = "gemini-3.1-flash-lite";

export type RagProviderName = "Gemini" | "Mock";

export type RagGenerateResult = {
  text: string;
  usage?: RagAnswer["usage"];
};

export interface RagAiProvider {
  readonly name: RagProviderName;
  hasApiKey(): Promise<boolean>;
  embedTexts(texts: string[]): Promise<number[][]>;
  generateAnswer(prompt: string, model: RagAnswerModel): Promise<RagGenerateResult>;
  testConnection(): Promise<void>;
}

export function createRagAiProvider(): RagAiProvider {
  return isTauriRuntime() ? new TauriGeminiProvider() : new MockRagProvider();
}

class TauriGeminiProvider implements RagAiProvider {
  readonly name = "Gemini" as const;

  async hasApiKey(): Promise<boolean> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<boolean>("gemini_has_api_key");
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<number[][]>("gemini_embed_texts", { texts });
  }

  async generateAnswer(prompt: string, model: RagAnswerModel): Promise<RagGenerateResult> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<RagGenerateResult>("gemini_generate_answer", { prompt, model });
  }

  async testConnection(): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke("gemini_test_connection");
  }
}

class MockRagProvider implements RagAiProvider {
  readonly name = "Mock" as const;

  async hasApiKey(): Promise<boolean> {
    return true;
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    return texts.map((text) => deterministicEmbedding(text));
  }

  async generateAnswer(prompt: string, model: RagAnswerModel): Promise<RagGenerateResult> {
    void model;
    if (prompt.includes("You name semantic similarity clusters")) {
      const communityIds = [...new Set([...prompt.matchAll(/"communityId":\s*"([^"]+)"/g)].map((match) => match[1]))];
      return {
        text: JSON.stringify({
          communities: communityIds.map((communityId, index) => ({
            communityId,
            label: index === 0 ? "RAG Evidence" : "Semantic Cluster",
            summary: index === 0
              ? "Conversations about indexing, retrieval, and answer evidence."
              : "Related conversations grouped by semantic similarity."
          }))
        }),
        usage: {
          inputTokens: Math.ceil(prompt.length / 4),
          outputTokens: 24 + communityIds.length * 12,
          totalTokens: Math.ceil(prompt.length / 4) + 24 + communityIds.length * 12
        }
      };
    }

    if (prompt.includes("You rerank RAG candidates")) {
      const chunkIds = [...new Set([...prompt.matchAll(/"chunkId":\s*"([^"]+)"/g)].map((match) => match[1]))];
      return {
        text: JSON.stringify({
          candidates: chunkIds.map((chunkId, index) => ({
            chunkId,
            relevance: Math.max(0.1, 1 - index * 0.08),
            reason: index === 0 ? "Closest mock candidate." : "Related mock candidate."
          }))
        }),
        usage: {
          inputTokens: Math.ceil(prompt.length / 4),
          outputTokens: 20 + chunkIds.length * 10,
          totalTokens: Math.ceil(prompt.length / 4) + 20 + chunkIds.length * 10
        }
      };
    }

    const sourceIds = [...prompt.matchAll(/\[S(\d+)\]/g)].map((match) => Number(match[1]));
    const uniqueSourceIds = [...new Set(sourceIds)].slice(0, 3);
    const citations = uniqueSourceIds.length > 0 ? uniqueSourceIds.map((id) => `[S${id}]`).join(" ") : "[S1]";

    return {
      text: `Mock RAG answer: the archive contains relevant source material for this question. ${citations}`,
      usage: {
        inputTokens: Math.ceil(prompt.length / 4),
        outputTokens: 18,
        totalTokens: Math.ceil(prompt.length / 4) + 18
      }
    };
  }

  async testConnection(): Promise<void> {
    return;
  }
}

function deterministicEmbedding(text: string): number[] {
  const dimensions = 32;
  const vector = Array.from({ length: dimensions }, () => 0);
  const normalized = text.toLowerCase();

  for (let index = 0; index < normalized.length; index += 1) {
    const code = normalized.charCodeAt(index);
    vector[index % dimensions] += ((code % 37) + 1) / 37;
    vector[(index * 7) % dimensions] += code % 2 === 0 ? 0.35 : -0.2;
  }

  return normalizeVector(vector);
}

function normalizeVector(vector: number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((total, value) => total + value * value, 0));
  if (magnitude === 0) {
    return vector;
  }

  return vector.map((value) => Number((value / magnitude).toFixed(8)));
}
