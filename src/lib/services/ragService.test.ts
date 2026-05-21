import { beforeEach, describe, expect, it } from "vitest";
import { MemoryContextGraphRepository } from "../db/memoryRepository";
import type { RagAiProvider, RagGenerateResult } from "./ragProvider";
import {
  RagService,
  buildAskRetrievalQuery,
  buildGroundedPrompt,
  buildRetrievalQueries,
  checkCitationQuality,
  cosineSimilarity,
  rankChunks
} from "./ragService";

describe("RagService utilities", () => {
  it("ranks chunks by cosine similarity", () => {
    const results = rankChunks(
      [1, 0],
      [
        {
          id: "chunk-low",
          conversationId: "conv-low",
          text: "Less relevant",
          tokenCount: 2,
          contentHash: "hash-low",
          conversationTitle: "Low",
          role: "assistant",
          vector: [0, 1],
          dimensions: 2,
          embeddedAt: "2024-01-01T00:00:00.000Z"
        },
        {
          id: "chunk-high",
          conversationId: "conv-high",
          text: "Most relevant",
          tokenCount: 2,
          contentHash: "hash-high",
          conversationTitle: "High",
          role: "user",
          vector: [1, 0],
          dimensions: 2,
          embeddedAt: "2024-01-01T00:00:00.000Z"
        }
      ],
      2
    );

    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
    expect(results.map((result) => result.chunkId)).toEqual(["chunk-high"]);
    expect(results[0]).toMatchObject({
      id: "S1",
      sourceNumber: 1,
      conversationTitle: "High"
    });
  });

  it("constructs a grounded prompt with source ids", () => {
    const prompt = buildGroundedPrompt("What was decided?", [
      {
        id: "S1",
        sourceNumber: 1,
        chunkId: "chunk-1",
        conversationId: "conv-1",
        conversationTitle: "Planning",
        messageId: "msg-1",
        role: "assistant",
        snippet: "Use Gemini.",
        text: "Use Gemini for demo-safe RAG.",
        score: 0.9,
        vectorScore: 0.9,
        keywordScore: 0,
        rerankScore: 0.9,
        exactMatch: false,
        titleMatch: false
      }
    ]);

    expect(prompt).toContain("Use only the sources below");
    expect(prompt).toContain("[S1]");
    expect(prompt).toContain("What was decided?");
    expect(prompt).toContain("Use Gemini for demo-safe RAG.");
  });

  it("constructs a contextual Ask retrieval query from recent turns", () => {
    const query = buildAskRetrievalQuery("What about that?", [
      {
        question: "Old question",
        answer: "Old answer",
        status: "answered",
        sources: [{ conversationTitle: "Old title", snippet: "Old snippet", score: 0.8 }]
      },
      {
        question: "Why keep indexing manual?",
        answer: "Manual indexing avoids surprise API calls. [S1]",
        status: "answered",
        sources: [{ conversationTitle: "RAG planning", snippet: "Manual indexing avoids surprise API calls.", score: 0.9 }]
      },
      {
        question: "Was there any anger?",
        answer: "I do not have enough indexed archive context to answer that yet.",
        status: "insufficient_context",
        sources: [{ conversationTitle: "Mood notes", snippet: "No direct anger evidence.", score: 0.51 }]
      },
      {
        question: "What provider won?",
        answer: "Gemini was selected. [S1]",
        status: "answered",
        sources: [{ conversationTitle: "Provider choice", snippet: "Use Gemini for demo-safe RAG.", score: 0.95 }]
      }
    ]);

    expect(query).toContain("What about that?");
    expect(query).toContain("Why keep indexing manual?");
    expect(query).toContain("What provider won?");
    expect(query).toContain("Provider choice Use Gemini for demo-safe RAG.");
    expect(query).not.toContain("Old question");
    expect(query).not.toContain("I do not have enough indexed archive context");
    expect(query).not.toContain("Previous question");
  });

  it("expands typo-heavy valuation questions into domain retrieval terms", () => {
    const queries = buildRetrievalQueries("I would like to see my valution text infos");
    const combined = queries.join(" ");

    expect(combined).toContain("valuation");
    expect(combined).toContain("değerleme");
    expect(combined).toContain("miras");
    expect(combined).toContain("tarla");
    expect(combined).toContain("information");
  });

  it("includes Ask session context in grounded prompts without making it evidence", () => {
    const prompt = buildGroundedPrompt(
      "What about that?",
      [sourceFixture(1)],
      [
        {
          question: "What provider won?",
          answer: "Gemini was selected. [S1]",
          status: "answered",
          sources: [{ conversationTitle: "Provider choice", snippet: "Use Gemini for demo-safe RAG.", score: 0.95 }]
        }
      ]
    );

    expect(prompt).toContain("Recent Ask session context:");
    expect(prompt).toContain("Turn 1 question: What provider won?");
    expect(prompt).toContain("Do not treat prior Ask answers as source evidence.");
    expect(prompt).toContain("Use only the sources below");
  });

  it("passes when citations map to returned sources", () => {
    const quality = checkCitationQuality("Use Gemini for demo-safe RAG. [S1]", [sourceFixture(1)], "answered");

    expect(quality).toMatchObject({
      status: "pass",
      citedSourceNumbers: [1],
      invalidCitations: [],
      uncitedClaimCount: 0
    });
    expect(quality.claimRows).toEqual([
      expect.objectContaining({
        claimText: "Use Gemini for demo-safe RAG.",
        status: "cited",
        citedSourceNumbers: [1],
        validSourceNumbers: [1],
        invalidCitations: [],
        sourceSnippets: [
          expect.objectContaining({
            sourceNumber: 1,
            conversationTitle: "Source 1",
            snippet: "Use Gemini."
          })
        ]
      })
    ]);
    expect(quality.claimRows[0]?.sourceSnippets[0]?.overlapScore).toBeGreaterThan(0);
  });

  it("fails when an answer cites a source that was not returned", () => {
    const quality = checkCitationQuality("Use Gemini for demo-safe RAG. [S99]", [sourceFixture(1)], "answered");

    expect(quality).toMatchObject({
      status: "fail",
      citedSourceNumbers: [],
      invalidCitations: ["[S99]"],
      uncitedClaimCount: 1
    });
    expect(quality.claimRows).toEqual([
      expect.objectContaining({
        status: "invalid",
        citedSourceNumbers: [99],
        validSourceNumbers: [],
        invalidCitations: ["[S99]"],
        sourceSnippets: []
      })
    ]);
  });

  it("does not count a claim with both valid and invalid citations as uncited", () => {
    const quality = checkCitationQuality("Use Gemini for demo-safe RAG. [S1] [S99]", [sourceFixture(1)], "answered");

    expect(quality).toMatchObject({
      status: "fail",
      citedSourceNumbers: [1],
      invalidCitations: ["[S99]"],
      uncitedClaimCount: 0
    });
    expect(quality.claimRows[0]).toMatchObject({
      status: "invalid",
      citedSourceNumbers: [1, 99],
      validSourceNumbers: [1],
      invalidCitations: ["[S99]"]
    });
  });

  it("keeps aggregate citation mechanics for short cited answers", () => {
    const quality = checkCitationQuality("Yes. [S1]", [sourceFixture(1)], "answered");

    expect(quality).toMatchObject({
      status: "pass",
      citedSourceNumbers: [1],
      invalidCitations: [],
      uncitedSourceNumbers: [],
      uncitedClaimCount: 0,
      checkedSentenceCount: 0,
      claimRows: []
    });
  });

  it("fails when returned sources exist but the answer has no citations", () => {
    const quality = checkCitationQuality("Use Gemini for demo-safe RAG.", [sourceFixture(1)], "answered");

    expect(quality).toMatchObject({
      status: "fail",
      citedSourceNumbers: [],
      uncitedSourceNumbers: [1],
      uncitedClaimCount: 1
    });
    expect(quality.claimRows).toEqual([
      expect.objectContaining({
        status: "uncited",
        claimText: "Use Gemini for demo-safe RAG.",
        citedSourceNumbers: [],
        validSourceNumbers: [],
        sourceSnippets: []
      })
    ]);
  });

  it("warns when one answer claim has no citation", () => {
    expect(
      checkCitationQuality(
        "Use Gemini for demo-safe RAG. [S1] Manual indexing avoids surprise API calls.",
        [sourceFixture(1)],
        "answered"
      )
    ).toMatchObject({
      status: "warning",
      citedSourceNumbers: [1],
      uncitedClaimCount: 1,
      checkedSentenceCount: 2
    });
  });

  it("builds cited, uncited, and invalid claim rows for mixed answers", () => {
    const quality = checkCitationQuality(
      "Use Gemini for demo-safe RAG. [S1] Manual indexing avoids surprise API calls. Unknown source was used. [S99]",
      [sourceFixture(1), sourceFixture(2)],
      "answered"
    );

    expect(quality.status).toBe("fail");
    expect(quality.claimRows.map((claim) => claim.status)).toEqual(["cited", "uncited", "invalid"]);
    expect(quality.claimRows[0]).toMatchObject({
      claimText: "Use Gemini for demo-safe RAG.",
      validSourceNumbers: [1]
    });
    expect(quality.claimRows[1]).toMatchObject({
      claimText: "Manual indexing avoids surprise API calls.",
      validSourceNumbers: []
    });
    expect(quality.claimRows[2]).toMatchObject({
      claimText: "Unknown source was used.",
      invalidCitations: ["[S99]"]
    });
  });

  it("reports returned sources that were not cited", () => {
    expect(
      checkCitationQuality("Use Gemini for demo-safe RAG. [S1]", [sourceFixture(1), sourceFixture(2)], "answered")
    ).toMatchObject({
      status: "warning",
      citedSourceNumbers: [1],
      uncitedSourceNumbers: [2]
    });
  });

  it("does not warn on insufficient-context answers", () => {
    expect(checkCitationQuality("I do not have enough context.", [], "insufficient_context")).toEqual({
      status: "pass",
      citedSourceNumbers: [],
      invalidCitations: [],
      uncitedSourceNumbers: [],
      uncitedClaimCount: 0,
      checkedSentenceCount: 0,
      claimRows: []
    });
  });
});

describe("RagService", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("builds an index and answers with cited sources", async () => {
    const repository = await buildRepository();
    const provider = new TestProvider();
    const service = new RagService(repository, provider);

    const receipt = await service.buildIndex();
    const status = await service.getIndexStatus();
    const answer = await service.askArchive("What provider should we use?");

    expect(receipt.embeddedChunks).toBe(1);
    expect(status).toMatchObject({
      totalChunks: 1,
      embeddedChunks: 1,
      missingChunks: 0,
      staleChunks: 0,
      ready: true
    });
    expect(answer.status).toBe("answered");
    expect(answer.answer).toContain("[S1]");
    expect(answer.usage).toEqual({
      inputTokens: 10,
      outputTokens: 8,
      totalTokens: 18
    });
    expect(answer.diagnostics).toMatchObject({
      chunksSearched: 1,
      sourcesReturned: 1,
      hasEnoughEvidence: true,
      evidenceStatus: "supported",
      usageType: "provider"
    });
    expect(answer.diagnostics.topScore).toBeCloseTo(0.64, 2);
    expect(answer.diagnostics.topScores).toEqual([
      expect.objectContaining({
        sourceNumber: 1,
        conversationTitle: "RAG plan",
        chunkId: "chunk-1",
        keywordScore: 1
      })
    ]);
    expect(answer.diagnostics.topScores[0]?.score).toBeCloseTo(0.64, 2);
    expect(answer.diagnostics.topScores[0]?.vectorScore).toBeCloseTo(0.97, 2);
    expect(answer.sources[0]).toMatchObject({
      conversationTitle: "RAG plan",
      chunkId: "chunk-1"
    });
  });

  it("can build only a scoped set of conversations", async () => {
    const repository = await buildRepository();
    await repository.saveConversation({
      id: "conv-2",
      sourceImportId: "import-1",
      source: "Claude",
      title: "Outside graph cap",
      messageCount: 1,
      importedAt: "2024-01-02T00:00:00.000Z"
    });
    await repository.saveMessages([
      {
        id: "msg-2",
        conversationId: "conv-2",
        role: "assistant",
        content: "This conversation is outside the current graph scope.",
        orderIndex: 0,
        contentHash: "message-hash-2"
      }
    ]);
    await repository.saveChunks([
      {
        id: "chunk-2",
        conversationId: "conv-2",
        messageId: "msg-2",
        chunkIndex: 0,
        text: "assistant: This conversation is outside the current graph scope.",
        tokenCount: 8,
        contentHash: "chunk-hash-2",
        startMessageOrder: 0,
        endMessageOrder: 0,
        createdAt: "2024-01-02T00:00:00.000Z"
      }
    ]);

    const service = new RagService(repository, new TestProvider());
    const receipt = await service.buildIndex(undefined, { conversationIds: ["conv-1"] });
    const scopedStatus = await service.getIndexStatus(["conv-1"]);
    const globalStatus = await service.getIndexStatus();

    expect(receipt).toMatchObject({
      totalChunks: 1,
      embeddedChunks: 1,
      missingChunks: 0,
      staleChunks: 0
    });
    expect(scopedStatus.ready).toBe(true);
    expect(globalStatus).toMatchObject({
      totalChunks: 2,
      embeddedChunks: 1,
      missingChunks: 1,
      ready: false
    });
  });

  it("returns insufficient context when no indexed chunks exist", async () => {
    const repository = new MemoryContextGraphRepository();
    await repository.initialize();
    const service = new RagService(repository, new TestProvider());

    const answer = await service.askArchive("Anything here?");

    expect(answer.status).toBe("insufficient_context");
    expect(answer.sources).toEqual([]);
    expect(answer.diagnostics).toMatchObject({
      chunksSearched: 0,
      sourcesReturned: 0,
      hasEnoughEvidence: false,
      evidenceStatus: "missing",
      topScores: [],
      usageType: "unavailable"
    });
  });

  it("treats provider refusal answers as insufficient context with source leads", async () => {
    const repository = await buildRepository();
    const service = new RagService(repository, new RefusalProvider());

    await service.buildIndex();
    const answer = await service.askArchive("What provider should use Gemini?");

    expect(answer.status).toBe("insufficient_context");
    expect(answer.sources).toHaveLength(1);
    expect(answer.answer).toContain("do not have enough information");
    expect(answer.diagnostics).toMatchObject({
      hasEnoughEvidence: false,
      evidenceStatus: "weak",
      evidenceReason: "The closest source chunks did not contain enough direct evidence to answer confidently.",
      citationQuality: {
        status: "pass",
        citedSourceNumbers: [],
        invalidCitations: [],
        uncitedClaimCount: 0
      }
    });
  });

  it("treats uncited factual answers as insufficient while keeping citation failure diagnostics", async () => {
    const repository = await buildRepository();
    const service = new RagService(repository, new NoCitationProvider());

    await service.buildIndex();
    const answer = await service.askArchive("What provider should we use?");

    expect(answer.status).toBe("insufficient_context");
    expect(answer.diagnostics).toMatchObject({
      hasEnoughEvidence: false,
      evidenceStatus: "weak",
      evidenceReason: "The generated answer did not cite any returned source card.",
      citationQuality: {
        status: "fail",
        citedSourceNumbers: [],
        uncitedSourceNumbers: [1],
        uncitedClaimCount: 1
      }
    });
  });

  it("estimates token usage when the provider does not return metadata", async () => {
    const repository = await buildRepository();
    const service = new RagService(repository, new NoUsageProvider());

    await service.buildIndex();
    const answer = await service.askArchive("What provider should we use?");

    expect(answer.status).toBe("answered");
    expect(answer.usage?.inputTokens).toBeGreaterThan(0);
    expect(answer.usage?.outputTokens).toBeGreaterThan(0);
    expect(answer.usage?.totalTokens).toBe((answer.usage?.inputTokens ?? 0) + (answer.usage?.outputTokens ?? 0));
    expect(answer.diagnostics.usageType).toBe("estimated");
  });

  it("lets exact keyword evidence beat a weak vector-only candidate", async () => {
    const repository = await buildHybridRepository();
    const service = new RagService(repository, new HybridProvider());

    const answer = await service.askArchive("alpha decision");

    expect(answer.status).toBe("answered");
    expect(answer.sources[0]).toMatchObject({
      chunkId: "chunk-keyword",
      exactMatch: true,
      titleMatch: true
    });
    expect(answer.sources[0]?.keywordScore).toBeGreaterThan(answer.sources[0]?.vectorScore ?? 0);
  });

  it("rejects weak vector-only candidates before generation", async () => {
    const repository = await buildRepository();
    const provider = new CountingProvider();
    const service = new RagService(repository, provider);

    await service.buildIndex();
    const answer = await service.askArchive("unrelated anger timeline");

    expect(answer.status).toBe("insufficient_context");
    expect(answer.sources).toEqual([]);
    expect(answer.diagnostics).toMatchObject({
      candidateCount: 1,
      rejectedCandidateCount: 1,
      evidenceStatus: "missing"
    });
    expect(provider.answerCalls).toBe(0);
  });

  it("falls back to local reranking when Gemini reranker output is unusable", async () => {
    localStorage.setItem(
      "context-graph-settings",
      JSON.stringify({
        theme: "system",
        ragAnswerModel: "gemini-3.1-flash-lite",
        ragRerankMode: "gemini",
        hasGeminiApiKey: true
      })
    );
    const repository = await buildRepository();
    const service = new RagService(repository, new BadRerankProvider());

    await service.buildIndex();
    const answer = await service.askArchive("What provider should use Gemini?");

    expect(answer.status).toBe("answered");
    expect(answer.diagnostics.rerankModeUsed).toBe("local");
    expect(answer.diagnostics.rerankFallbackReason).toContain("no usable relevance scores");
  });

  it("uses recent Ask history to retrieve follow-up evidence without an extra generation call", async () => {
    const repository = await buildHybridRepository();
    const provider = new CountingHybridProvider();
    const service = new RagService(repository, provider);

    const answer = await service.askArchive("What about that?", [
      {
        question: "Tell me about the alpha decision.",
        answer: "The alpha decision was to keep indexing manual. [S1]",
        status: "answered",
        sources: [
          {
            conversationTitle: "Alpha decision",
            snippet: "The alpha decision was to keep indexing manual.",
            score: 0.9
          }
        ]
      }
    ]);

    expect(answer.status).toBe("answered");
    expect(answer.sources[0]).toMatchObject({ chunkId: "chunk-keyword" });
    expect(provider.answerCalls).toBe(1);
    expect(provider.prompts[0]).toContain("Recent Ask session context:");
    expect(provider.prompts[0]).toContain("Tell me about the alpha decision.");
  });
});

class TestProvider implements RagAiProvider {
  readonly name = "Mock" as const;

  async hasApiKey() {
    return true;
  }

  async embedTexts(texts: string[]) {
    return texts.map((text) => (text.toLowerCase().includes("gemini") ? [1, 0] : [0.8, 0.2]));
  }

  async generateAnswer(): Promise<RagGenerateResult> {
    return {
      text: "Use Gemini for the RAG demo. [S1]",
      usage: {
        inputTokens: 10,
        outputTokens: 8,
        totalTokens: 18
      }
    };
  }

  async testConnection() {
    return;
  }
}

class NoUsageProvider extends TestProvider {
  async generateAnswer(): Promise<RagGenerateResult> {
    return {
      text: "Use Gemini for the RAG demo. [S1]"
    };
  }
}

class RefusalProvider extends TestProvider {
  async generateAnswer(): Promise<RagGenerateResult> {
    return {
      text: "I do not have enough information to answer your question, as the provided sources do not contain any record of you getting angry.",
      usage: {
        inputTokens: 10,
        outputTokens: 8,
        totalTokens: 18
      }
    };
  }
}

class NoCitationProvider extends TestProvider {
  async generateAnswer(): Promise<RagGenerateResult> {
    return {
      text: "Use Gemini for the RAG demo.",
      usage: {
        inputTokens: 10,
        outputTokens: 8,
        totalTokens: 18
      }
    };
  }
}

class CountingProvider extends TestProvider {
  answerCalls = 0;

  async generateAnswer(): Promise<RagGenerateResult> {
    this.answerCalls += 1;
    return super.generateAnswer();
  }
}

class BadRerankProvider extends TestProvider {
  async generateAnswer(prompt?: string): Promise<RagGenerateResult> {
    if (prompt?.includes("You rerank RAG candidates")) {
      return { text: JSON.stringify({ candidates: [] }) };
    }

    return super.generateAnswer();
  }
}

class HybridProvider extends TestProvider {
  async embedTexts(texts: string[]) {
    return texts.map((text) => {
      const normalized = text.toLowerCase();
      if (normalized === "alpha decision") {
        return [1, 0];
      }

      if (normalized.includes("vector bait")) {
        return [1, 0];
      }

      if (normalized.includes("alpha decision")) {
        return [0, 1];
      }

      return [1, 0];
    });
  }

  async generateAnswer(): Promise<RagGenerateResult> {
    return {
      text: "The alpha decision is documented here. [S1]"
    };
  }
}

class CountingHybridProvider extends HybridProvider {
  answerCalls = 0;
  prompts: string[] = [];

  async generateAnswer(prompt?: string): Promise<RagGenerateResult> {
    this.answerCalls += 1;
    if (prompt) {
      this.prompts.push(prompt);
    }

    return super.generateAnswer();
  }
}

async function buildRepository() {
  const repository = new MemoryContextGraphRepository();
  await repository.initialize();
  await repository.createSourceImport({
    id: "import-1",
    source: "Claude",
    fileName: "demo.json",
    fileHash: "hash-1",
    status: "imported",
    importedAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.saveConversation({
    id: "conv-1",
    sourceImportId: "import-1",
    source: "Claude",
    title: "RAG plan",
    messageCount: 1,
    importedAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.saveMessages([
    {
      id: "msg-1",
      conversationId: "conv-1",
      role: "assistant",
      content: "Use Gemini for demo-safe RAG.",
      orderIndex: 0,
      contentHash: "message-hash-1"
    }
  ]);
  await repository.saveChunks([
    {
      id: "chunk-1",
      conversationId: "conv-1",
      messageId: "msg-1",
      chunkIndex: 0,
      text: "assistant: Use Gemini for demo-safe RAG.",
      tokenCount: 8,
      contentHash: "chunk-hash-1",
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: "2024-01-01T00:00:00.000Z"
    }
  ]);
  return repository;
}

async function buildHybridRepository() {
  const repository = new MemoryContextGraphRepository();
  await repository.initialize();
  await repository.createSourceImport({
    id: "import-hybrid",
    source: "Claude",
    fileName: "hybrid.json",
    fileHash: "hash-hybrid",
    status: "imported",
    importedAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.saveConversation({
    id: "conv-vector",
    sourceImportId: "import-hybrid",
    source: "Claude",
    title: "Vector bait",
    messageCount: 1,
    importedAt: "2024-01-01T00:00:00.000Z"
  });
  await repository.saveConversation({
    id: "conv-keyword",
    sourceImportId: "import-hybrid",
    source: "Claude",
    title: "Alpha decision",
    messageCount: 1,
    importedAt: "2024-01-02T00:00:00.000Z"
  });
  await repository.saveMessages([
    {
      id: "msg-vector",
      conversationId: "conv-vector",
      role: "assistant",
      content: "Vector bait unrelated material.",
      orderIndex: 0,
      contentHash: "message-vector"
    },
    {
      id: "msg-keyword",
      conversationId: "conv-keyword",
      role: "assistant",
      content: "The alpha decision was to keep indexing manual.",
      orderIndex: 0,
      contentHash: "message-keyword"
    }
  ]);
  await repository.saveChunks([
    {
      id: "chunk-vector",
      conversationId: "conv-vector",
      messageId: "msg-vector",
      chunkIndex: 0,
      text: "assistant: Vector bait unrelated material.",
      tokenCount: 5,
      contentHash: "chunk-vector-hash",
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: "2024-01-01T00:00:00.000Z"
    },
    {
      id: "chunk-keyword",
      conversationId: "conv-keyword",
      messageId: "msg-keyword",
      chunkIndex: 0,
      text: "assistant: The alpha decision was to keep indexing manual.",
      tokenCount: 8,
      contentHash: "chunk-keyword-hash",
      startMessageOrder: 0,
      endMessageOrder: 0,
      createdAt: "2024-01-02T00:00:00.000Z"
    }
  ]);
  await repository.saveChunkEmbeddings([
    {
      chunkId: "chunk-vector",
      provider: "Mock",
      model: "gemini-embedding-001",
      dimensions: 2,
      vector: [1, 0],
      contentHash: "chunk-vector-hash",
      embeddedAt: "2024-01-01T00:00:00.000Z"
    },
    {
      chunkId: "chunk-keyword",
      provider: "Mock",
      model: "gemini-embedding-001",
      dimensions: 2,
      vector: [0, 1],
      contentHash: "chunk-keyword-hash",
      embeddedAt: "2024-01-02T00:00:00.000Z"
    }
  ]);
  return repository;
}

function sourceFixture(sourceNumber: number) {
  return {
    id: `S${sourceNumber}`,
    sourceNumber,
    chunkId: `chunk-${sourceNumber}`,
    conversationId: `conv-${sourceNumber}`,
    conversationTitle: `Source ${sourceNumber}`,
    messageId: `msg-${sourceNumber}`,
    role: "assistant" as const,
    snippet: "Use Gemini.",
    text: "Use Gemini for demo-safe RAG.",
    score: 0.9,
    vectorScore: 0.9,
    keywordScore: 0,
    rerankScore: 0.9,
    exactMatch: false,
    titleMatch: false
  };
}
