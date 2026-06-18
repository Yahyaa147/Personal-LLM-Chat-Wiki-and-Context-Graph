# Context Graph as a RAG-Wiki Prototype

This project adapts the `rag-wiki` idea into a local-first desktop application for asking grounded questions over a personal AI conversation archive.

The original pattern argues that high-precision question answering should not behave like a generic chatbot over arbitrary chunks. It should work inside a narrow domain, retrieve from curated knowledge, cite its sources, check the answer against operating rules, and refuse or escalate when the evidence is weak.

Context Graph already has a useful base for that pattern:

- local import and storage of chat archives;
- deterministic chunk generation;
- Gemini-backed embeddings;
- source-grounded question answering;
- citation/evidence diagnostics;
- semantic graph visualization;
- local-first storage with no account or cloud sync.

For this assignment, the project is framed as a micro-wiki RAG assistant. The current archive acts as the raw source layer. The RAG index and graph act as the retrieval layer. The Ask workflow acts as the runtime. The operational schema and eval files in this repository describe the next step toward a stricter guideline-in-the-loop system.

## Core Idea

The application should answer only when it has enough local evidence. When it cannot find enough evidence, it should say so instead of inventing an answer.

The important shift is:

```text
generic RAG:
retrieve chunks -> generate answer

rag-wiki direction:
select micro-wiki -> retrieve grounded pages/chunks -> generate draft -> verify against schema -> answer or refuse/escalate
```

This project currently implements the first half of that pipeline and exposes enough diagnostics to make the second half concrete.

## Narrow Domain

The initial micro-wiki is:

```text
context-graph
```

It covers questions about the imported archive, saved conversations, RAG indexing, semantic search, and graph relationships.

It does not try to answer arbitrary medical, legal, financial, or general world-knowledge questions. Those should be treated as out of scope unless the imported archive contains explicit source evidence.

## Assignment Fit

The assignment asks for an agent-produced application based on the RAG-wiki idea. This repo demonstrates that by combining:

- a working Tauri/React desktop app;
- local SQLite persistence;
- Gemini embedding and answer generation;
- source cards and citation quality checks;
- a semantic graph of related conversations;
- `AGENT.md` instructions for future coding-agent work;
- `substrate/micro-wikis/context-graph/schema.yaml` as an operational schema;
- `eval/rag-eval.jsonl` as a small ratchet/evaluation seed.

## What Is Implemented Now

- Import Claude-compatible JSON exports.
- Store imports, conversations, messages, chunks, embeddings, graph labels, and settings locally.
- Build a manual RAG index with Gemini embeddings.
- Ask grounded questions over indexed archive chunks.
- Show answer sources and evidence diagnostics.
- Visualize conversation similarity as a graph.
- Configure Gemini API key and RAG model settings.

## What Is Intentionally Scoped As Future Work

- Automatic wiki-page compilation from raw archive sources.
- Full guideline verification as a separate model/tool step.
- Human escalation queue.
- Writeback UI for turning accepted answers into durable wiki pages.
- Larger expert-authored ratchet eval sets.

The point of the prototype is not to claim that every part of rag-wiki is finished. The point is to show a real, running foundation and a clear path from generic RAG toward a safer, narrower, source-disciplined assistant.
