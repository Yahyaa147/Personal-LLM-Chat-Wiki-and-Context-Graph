import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppStorage } from "../../lib/database";
import { AskScreen } from "./AskScreen";

describe("AskScreen", () => {
  it("shows setup state when no Gemini key is configured", async () => {
    const storage = {
      getRagIndexStatus: vi.fn().mockResolvedValue({
        provider: "Gemini",
        embeddingModel: "gemini-embedding-001",
        answerModel: "gemini-3.1-flash-lite",
        hasApiKey: false,
        totalChunks: 3,
        embeddedChunks: 0,
        missingChunks: 3,
        staleChunks: 0,
        ready: false
      })
    } as unknown as AppStorage;

    render(<AskScreen storage={storage} onOpenConversation={vi.fn()} />);

    expect(await screen.findByText("Needs API key")).toBeInTheDocument();
    expect(screen.getByText(/Add a Gemini API key/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Build RAG Index/i })).toBeDisabled();
  });

  it("builds the index and renders an answer with source cards", async () => {
    const storage = {
      getRagIndexStatus: vi
        .fn()
        .mockResolvedValueOnce({
          provider: "Gemini",
          embeddingModel: "gemini-embedding-001",
          answerModel: "gemini-3.1-flash-lite",
          hasApiKey: true,
          totalChunks: 1,
          embeddedChunks: 0,
          missingChunks: 1,
          staleChunks: 0,
          ready: false
        })
        .mockResolvedValue({
          provider: "Gemini",
          embeddingModel: "gemini-embedding-001",
          answerModel: "gemini-3.1-flash-lite",
          hasApiKey: true,
          totalChunks: 1,
          embeddedChunks: 1,
          missingChunks: 0,
          staleChunks: 0,
          ready: true
        }),
      buildRagIndex: vi.fn().mockResolvedValue({
        totalChunks: 1,
        embeddedChunks: 1,
        missingChunks: 0,
        staleChunks: 0,
        startedAt: "2024-01-01T00:00:00.000Z",
        completedAt: "2024-01-01T00:00:01.000Z"
      }),
      askArchive: vi.fn().mockResolvedValue({
        question: "What provider?",
        answer: "Use Gemini. [S1]",
        status: "answered",
        provider: "Gemini",
        model: "gemini-3.1-flash-lite",
        generatedAt: "2024-01-01T00:00:02.000Z",
        usage: {
          inputTokens: 100,
          outputTokens: 20,
          totalTokens: 120
        },
        diagnostics: {
          chunksSearched: 12,
          sourcesReturned: 1,
          hasEnoughEvidence: true,
          evidenceStatus: "supported",
          topScore: 0.95,
          topScores: [
            {
              sourceNumber: 1,
              score: 0.95,
              conversationTitle: "RAG planning",
              chunkId: "chunk-1"
            }
          ],
          usageType: "provider",
          citationQuality: {
            status: "pass",
            citedSourceNumbers: [1],
            invalidCitations: [],
            uncitedSourceNumbers: [],
            uncitedClaimCount: 0,
            checkedSentenceCount: 1,
            claimRows: [
              {
                id: "claim-1",
                claimText: "Use Gemini.",
                status: "cited",
                citedSourceNumbers: [1],
                validSourceNumbers: [1],
                invalidCitations: [],
                sourceSnippets: [
                  {
                    sourceNumber: 1,
                    conversationTitle: "RAG planning",
                    snippet: "Use Gemini.",
                    overlapScore: 1
                  }
                ]
              }
            ]
          }
        },
        sources: [
          {
            id: "S1",
            sourceNumber: 1,
            chunkId: "chunk-1",
            conversationId: "conv-1",
            conversationTitle: "RAG planning",
            messageId: "msg-1",
            role: "assistant",
            snippet: "Use Gemini.",
            text: "Use Gemini.",
            score: 0.95
          }
        ]
      })
    } as unknown as AppStorage;
    const onOpenConversation = vi.fn();

    render(<AskScreen storage={storage} onOpenConversation={onOpenConversation} />);

    fireEvent.click(await screen.findByRole("button", { name: /Build RAG Index/i }));
    await waitFor(() => expect(storage.buildRagIndex).toHaveBeenCalled());
    expect(await screen.findByText(/Indexed 1 chunks/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Ask what your archive says/i), {
      target: { value: "What provider?" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText("Use Gemini. [S1]")).toBeInTheDocument();
    expect(screen.getByText("Evidence Check")).toBeInTheDocument();
    expect(screen.getAllByText("Supported").length).toBeGreaterThan(0);
    expect(screen.getByText("pass")).toBeInTheDocument();
    expect(screen.queryByText("Provider usage")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Technical details"));
    fireEvent.click(screen.getByRole("button", { name: /Show Claim Audit/i }));
    expect(screen.getAllByText("Use Gemini.").length).toBeGreaterThan(0);
    expect(screen.getByText("[S1] RAG planning")).toBeInTheDocument();
    expect(screen.getByText("100% term overlap")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getAllByText("95%").length).toBeGreaterThan(0);
    expect(screen.getByText("120")).toBeInTheDocument();
    const source = screen.getByRole("button", { name: /rag planning/i });
    fireEvent.click(source);
    expect(onOpenConversation).toHaveBeenCalledWith("conv-1", "msg-1");
  });

  it("shows string errors from RAG index builds", async () => {
    const storage = {
      getRagIndexStatus: vi.fn().mockResolvedValue({
        provider: "Gemini",
        embeddingModel: "gemini-embedding-001",
        answerModel: "gemini-3.1-flash-lite",
        hasApiKey: true,
        totalChunks: 1,
        embeddedChunks: 0,
        missingChunks: 1,
        staleChunks: 0,
        ready: false
      }),
      buildRagIndex: vi.fn().mockRejectedValue("Gemini rejected the embedding request.")
    } as unknown as AppStorage;

    render(<AskScreen storage={storage} onOpenConversation={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: /Build RAG Index/i }));

    expect(await screen.findByText("Gemini rejected the embedding request.")).toBeInTheDocument();
    expect(screen.queryByText("Could not build the RAG index.")).not.toBeInTheDocument();
  });

  it("renders insufficient evidence diagnostics with closest source leads", async () => {
    const storage = {
      getRagIndexStatus: vi.fn().mockResolvedValue({
        provider: "Gemini",
        embeddingModel: "gemini-embedding-001",
        answerModel: "gemini-3.1-flash-lite",
        hasApiKey: true,
        totalChunks: 5,
        embeddedChunks: 5,
        missingChunks: 0,
        staleChunks: 0,
        ready: true
      }),
      askArchive: vi.fn().mockResolvedValue({
        question: "Unknown topic?",
        answer: "I do not have enough indexed archive context to answer that yet.",
        status: "insufficient_context",
        provider: "Gemini",
        model: "gemini-3.1-flash-lite",
        generatedAt: "2024-01-01T00:00:02.000Z",
        diagnostics: {
          chunksSearched: 5,
          sourcesReturned: 1,
          hasEnoughEvidence: false,
          evidenceStatus: "weak",
          evidenceReason: "The closest source chunks did not contain enough direct evidence to answer confidently.",
          topScore: 0.52,
          topScores: [
            {
              sourceNumber: 1,
              score: 0.52,
              conversationTitle: "Mood notes",
              chunkId: "chunk-1"
            }
          ],
          usageType: "unavailable",
          citationQuality: {
            status: "pass",
            citedSourceNumbers: [],
            invalidCitations: [],
            uncitedSourceNumbers: [],
            uncitedClaimCount: 0,
            checkedSentenceCount: 0,
            claimRows: []
          }
        },
        sources: [
          {
            id: "S1",
            sourceNumber: 1,
            chunkId: "chunk-1",
            conversationId: "conv-1",
            conversationTitle: "Mood notes",
            messageId: "msg-1",
            role: "user",
            snippet: "We discussed frustration, but no direct record of anger.",
            text: "We discussed frustration, but no direct record of anger.",
            score: 0.52
          }
        ]
      })
    } as unknown as AppStorage;
    const onOpenConversation = vi.fn();

    render(<AskScreen storage={storage} onOpenConversation={onOpenConversation} />);

    fireEvent.change(await screen.findByPlaceholderText(/Ask what your archive says/i), {
      target: { value: "Unknown topic?" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText("Evidence Check")).toBeInTheDocument();
    expect(screen.getByText("I could not answer confidently from the indexed archive.")).toBeInTheDocument();
    expect(screen.getAllByText("Weak evidence").length).toBeGreaterThan(0);
    expect(screen.getByText("Closest Source Leads")).toBeInTheDocument();
    expect(screen.getByText("Mood notes")).toBeInTheDocument();
    expect(screen.queryByText("Enough")).not.toBeInTheDocument();
    expect(screen.queryByText("Provider usage")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /mood notes/i }));
    expect(onOpenConversation).toHaveBeenCalledWith("conv-1", "msg-1");
  });

  it("renders citation quality warnings for invalid citations and uncited claims", async () => {
    const storage = {
      getRagIndexStatus: vi.fn().mockResolvedValue({
        provider: "Gemini",
        embeddingModel: "gemini-embedding-001",
        answerModel: "gemini-3.1-flash-lite",
        hasApiKey: true,
        totalChunks: 1,
        embeddedChunks: 1,
        missingChunks: 0,
        staleChunks: 0,
        ready: true
      }),
      askArchive: vi.fn().mockResolvedValue({
        question: "What provider?",
        answer: "Use Gemini for the demo. [S99] Manual indexing avoids surprise API calls.",
        status: "answered",
        provider: "Gemini",
        model: "gemini-3.1-flash-lite",
        generatedAt: "2024-01-01T00:00:02.000Z",
        diagnostics: {
          chunksSearched: 1,
          sourcesReturned: 1,
          hasEnoughEvidence: false,
          evidenceStatus: "weak",
          evidenceReason: "The answer included citations that did not map to returned source cards.",
          topScore: 0.91,
          topScores: [
            {
              sourceNumber: 1,
              score: 0.91,
              conversationTitle: "RAG planning",
              chunkId: "chunk-1"
            }
          ],
          usageType: "estimated",
          citationQuality: {
            status: "fail",
            citedSourceNumbers: [],
            invalidCitations: ["[S99]"],
            uncitedSourceNumbers: [1],
            uncitedClaimCount: 2,
            checkedSentenceCount: 2,
            claimRows: [
              {
                id: "claim-1",
                claimText: "Use Gemini for the demo.",
                status: "invalid",
                citedSourceNumbers: [99],
                validSourceNumbers: [],
                invalidCitations: ["[S99]"],
                sourceSnippets: []
              },
              {
                id: "claim-2",
                claimText: "Manual indexing avoids surprise API calls.",
                status: "uncited",
                citedSourceNumbers: [],
                validSourceNumbers: [],
                invalidCitations: [],
                sourceSnippets: []
              }
            ]
          }
        },
        sources: [
          {
            id: "S1",
            sourceNumber: 1,
            chunkId: "chunk-1",
            conversationId: "conv-1",
            conversationTitle: "RAG planning",
            messageId: "msg-1",
            role: "assistant",
            snippet: "Use Gemini.",
            text: "Use Gemini.",
            score: 0.91
          }
        ]
      })
    } as unknown as AppStorage;

    render(<AskScreen storage={storage} onOpenConversation={vi.fn()} />);

    fireEvent.change(await screen.findByPlaceholderText(/Ask what your archive says/i), {
      target: { value: "What provider?" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText("Evidence Check")).toBeInTheDocument();
    expect(screen.getByText("fail")).toBeInTheDocument();
    expect(screen.getByText("Invalid citations: [S99]")).toBeInTheDocument();
    expect(screen.getByText("2 of 2 checked claims lack a valid citation.")).toBeInTheDocument();
    expect(screen.getByText("Returned but not cited: [S1]")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Technical details"));
    fireEvent.click(screen.getByRole("button", { name: /Show Claim Audit/i }));
    expect(screen.getByText("Use Gemini for the demo.")).toBeInTheDocument();
    expect(screen.getByText("Manual indexing avoids surprise API calls.")).toBeInTheDocument();
    expect(screen.getByText("Invalid [S99]")).toBeInTheDocument();
    expect(screen.getByText("No valid citation")).toBeInTheDocument();
  });

  it("keeps Ask turns visible, sends compact history, and starts a new chat", async () => {
    const storage = {
      getRagIndexStatus: vi.fn().mockResolvedValue({
        provider: "Gemini",
        embeddingModel: "gemini-embedding-001",
        answerModel: "gemini-3.1-flash-lite",
        hasApiKey: true,
        totalChunks: 2,
        embeddedChunks: 2,
        missingChunks: 0,
        staleChunks: 0,
        ready: true
      }),
      askArchive: vi
        .fn()
        .mockResolvedValueOnce(makeAnswer("First topic?", "First answer. [S1]", "First plan", "First snippet"))
        .mockResolvedValueOnce(makeAnswer("What about it?", "Second answer. [S1]", "Second plan", "Second snippet"))
        .mockResolvedValueOnce(makeAnswer("Fresh topic?", "Fresh answer. [S1]", "Fresh plan", "Fresh snippet"))
    } as unknown as AppStorage;

    render(<AskScreen storage={storage} onOpenConversation={vi.fn()} />);
    const questionInput = await screen.findByPlaceholderText(/Ask what your archive says/i);

    fireEvent.change(questionInput, { target: { value: "First topic?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("First answer. [S1]")).toBeInTheDocument();
    expect(storage.askArchive).toHaveBeenNthCalledWith(1, "First topic?", []);

    fireEvent.change(questionInput, { target: { value: "What about it?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("Second answer. [S1]")).toBeInTheDocument();
    expect(screen.getByText("First answer. [S1]")).toBeInTheDocument();
    expect(storage.askArchive).toHaveBeenNthCalledWith(
      2,
      "What about it?",
      [
        expect.objectContaining({
          question: "First topic?",
          answer: "First answer. [S1]",
          status: "answered",
          sources: [
            expect.objectContaining({
              conversationTitle: "First plan",
              snippet: "First snippet",
              score: 0.91
            })
          ]
        })
      ]
    );

    fireEvent.click(screen.getByRole("button", { name: /New Chat/i }));
    expect(screen.queryByText("First answer. [S1]")).not.toBeInTheDocument();
    expect(screen.queryByText("Second answer. [S1]")).not.toBeInTheDocument();

    fireEvent.change(questionInput, { target: { value: "Fresh topic?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("Fresh answer. [S1]")).toBeInTheDocument();
    expect(storage.askArchive).toHaveBeenNthCalledWith(3, "Fresh topic?", []);
  });
});

function makeAnswer(question: string, answer: string, conversationTitle: string, snippet: string) {
  return {
    question,
    answer,
    status: "answered",
    provider: "Gemini",
    model: "gemini-3.1-flash-lite",
    generatedAt: "2024-01-01T00:00:02.000Z",
    usage: {
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120
    },
    diagnostics: {
      chunksSearched: 2,
      candidateCount: 1,
      rejectedCandidateCount: 0,
      sourcesReturned: 1,
      hasEnoughEvidence: true,
      evidenceStatus: "supported",
      topScore: 0.91,
      topScores: [
        {
          sourceNumber: 1,
          score: 0.91,
          vectorScore: 0.8,
          keywordScore: 0.9,
          rerankScore: 0.91,
          exactMatch: false,
          titleMatch: true,
          conversationTitle,
          chunkId: "chunk-1"
        }
      ],
      rerankModeUsed: "local",
      usageType: "provider",
      citationQuality: {
        status: "pass",
        citedSourceNumbers: [1],
        invalidCitations: [],
        uncitedSourceNumbers: [],
        uncitedClaimCount: 0,
        checkedSentenceCount: 1,
        claimRows: []
      }
    },
    sources: [
      {
        id: "S1",
        sourceNumber: 1,
        chunkId: "chunk-1",
        conversationId: "conv-1",
        conversationTitle,
        messageId: "msg-1",
        role: "assistant",
        snippet,
        text: snippet,
        score: 0.91,
        vectorScore: 0.8,
        keywordScore: 0.9,
        rerankScore: 0.91,
        exactMatch: false,
        titleMatch: true
      }
    ]
  };
}
