# Data Pipeline

## Overview

The current data pipeline imports a local Claude JSON export and converts it into stored source import, conversation, message, chunk, and processing job records.

```mermaid
flowchart LR
  A["Select local JSON"] --> B["Read file locally"]
  B --> C["Hash raw text"]
  C --> D["Parse JSON"]
  D --> E["Detect source"]
  E --> F["Parse Claude export"]
  F --> G["Normalize"]
  G --> H["Preview"]
  H --> I["Confirm import"]
  I --> J["Check duplicate hash"]
  J --> K["Save source import"]
  K --> L["Save conversations"]
  L --> M["Save messages"]
  M --> N["Generate chunks"]
  N --> O["Save processing job"]
  O --> P["Mark imported"]
  P --> Q["Manual RAG index"]
  Q --> R["Semantic search / Ask Archive"]
```

## File Picking

Implemented in `src/lib/filePicker.ts`.

In Tauri:

1. Uses `@tauri-apps/plugin-dialog` `open()` with a JSON file filter.
2. Receives a local file path.
3. Calls `invoke("read_local_text_file", { path })`.
4. Returns `{ filename, path, text }`.

In browser fallback:

1. Creates a hidden `<input type="file">`.
2. Accepts `.json`.
3. Reads the selected file with `file.text()`.
4. Returns `{ filename, text }`.

## JSON Parsing

Implemented in `src/lib/parsers/claudeParser.ts`.

`parseJsonText(text)`:

- wraps `JSON.parse`;
- throws `ClaudeParserError` with a user-readable message for invalid JSON.

## Source Detection

Implemented in `src/lib/parsers/sourceDetection.ts`.

Current behavior:

- checks whether the parsed root looks like a Claude export using `canParseClaudeExport`;
- returns `"Claude"` if supported;
- throws an unsupported source error otherwise.

ChatGPT and Gemini detection are not implemented.

## Claude Export Parsing

Implemented in `src/lib/parsers/claudeParser.ts`.

The parser:

- accepts an array of conversations;
- accepts objects with `conversations`, `chats`, `data`, or `items` arrays;
- accepts a single object that looks like one conversation;
- detects message arrays from `chat_messages`, `messages`, `turns`, or `items`;
- extracts title from `name`, `title`, `conversation_title`, or `summary`;
- falls back to the first user message for missing titles;
- extracts external IDs from `uuid`, `id`, `conversation_id`, or `external_id`;
- normalizes timestamps from common fields;
- sorts messages chronologically when timestamps are available;
- falls back to original order when timestamps are absent or equal;
- normalizes roles to `user`, `assistant`, `system`, `tool`, or `unknown`;
- extracts message text from common fields and nested arrays;
- preserves parser warnings;
- includes the raw conversation object in the parsed in-memory object.

The parser does not write to the database.

## Normalization Logic

Implemented in `src/lib/normalizers/claudeNormalizer.ts`.

Current behavior:

- maps Claude parse results to `NormalizedConversation[]`;
- ensures source is `"Claude"`;
- reassigns message `orderIndex` values in array order.

Canonical types are defined in `src/lib/types.ts`:

- `NormalizedConversation`
- `NormalizedMessage`
- `MessageRole`
- `ChatSource`

## Preview Generation

Implemented in `buildImportPreview` in `src/lib/parsers/claudeParser.ts`.

Preview includes:

- top-level keys;
- detected conversation count;
- first conversation title/external ID/message count/preview text;
- detected message fields;
- parser warnings.

## Storage Process

Implemented in `src/lib/services/importService.ts`.

`previewFile(file)`:

1. computes SHA-256 file hash when available;
2. yields once to the UI;
3. parses JSON text;
4. detects source;
5. parses Claude export;
6. normalizes parsed conversations;
7. returns `PreparedImport`.

`confirmImport(preparedImport)`:

1. computes stable source import ID from file hash;
2. counts expected conversations and messages;
3. checks for duplicate file hash;
4. skips complete duplicates;
5. deletes incomplete duplicates inside the import transaction before retrying;
6. creates a `source_imports` row with status `importing`;
7. saves each conversation;
8. saves each conversation's messages;
9. generates and saves chunks;
10. creates a completed `chunk_import` processing job;
11. marks the source import as `imported`;
12. returns an `ImportReceipt`.

## Chunking

Implemented in `src/lib/services/chunkService.ts`.

Current chunking behavior:

- processes messages in order;
- prefixes chunk text segments with the message role;
- targets about 700 tokens per chunk;
- uses about 100 tokens of overlap;
- tries to avoid final chunks smaller than 80 tokens;
- splits very long messages approximately by words;
- generates stable content hashes;
- generates stable chunk IDs from conversation ID, chunk index, and content hash.

Token counting is approximate. `src/lib/services/tokenCounter.ts` includes a TODO to replace it with a model-aware tokenizer before embeddings ship.

## RAG Indexing And Asking

Implemented in `src/lib/services/ragService.ts` with Gemini calls exposed through Tauri commands.

Current behavior:

- the user adds a Gemini API key in Settings;
- `load_app_settings` returns only `hasGeminiApiKey`, not the plaintext key;
- the Ask screen builds the index only when the user clicks `Build RAG Index`;
- missing or stale chunks are embedded with `gemini-embedding-001`;
- embeddings are saved in `chunk_embeddings` with provider, model, dimensions, vector JSON, chunk hash, and timestamp;
- semantic search embeds the query and ranks current chunk vectors with cosine similarity;
- Ask Archive retrieves top chunks, sends a source-grounded prompt to Gemini, and renders the answer with source cards.

Browser/test mode uses a deterministic mock provider so UI tests do not need network access or paid API usage.

## Error Handling

User-visible errors:

- invalid JSON;
- unsupported export structure/source;
- no conversations detected;
- database write failure;
- startup storage failure.

Import failure behavior:

- import writes run inside a repository transaction;
- if saving fails, source import, conversation, message, chunk, and processing job writes are rolled back;
- list/search queries only show imports with status `imported`;
- retrying the same file can replace an older incomplete duplicate.

## Duplicate Handling

Duplicate detection uses `source_imports.file_hash`.

If a duplicate is complete:

- no second import is created;
- the UI shows "Duplicate import skipped";
- skipped conversation/message counts are returned.

If a duplicate is incomplete:

- the existing source import is deleted;
- the import is retried;
- the receipt marks `replacedIncompleteDuplicate`.

## Current Weaknesses

- The full file is read into memory as a string.
- JSON parsing is not streaming.
- Raw content is stored in SQLite, increasing database size.
- Transaction rollback has unit coverage in the memory repository, but native SQLite rollback should still be manually verified.
- Search uses `LIKE` instead of FTS.
- Semantic ranking is in-app cosine ranking over SQLite-stored vectors, not a native vector index.
- There is no import progress indicator for very large files.
- There is no cancellation flow for an in-progress import.
- Source detection supports Claude only.
- Parser support is defensive but not exhaustive across every real Claude export variant.

## Needs Before Larger Vector Search

Before treating vector search as production-scale:

- benchmark import with large fake JSON fixtures;
- decide whether raw file text should remain in SQLite or move to managed local files;
- add a robust migration/versioning system;
- consider FTS5 for keyword search;
- add a real tokenizer or tokenizer adapter;
- consider `sqlite-vec` or another local vector index if archives become large;
- keep embeddings rebuildable derived data, not source-of-truth.

## Unclear / Needs Verification

- Whether all current real Claude export structures are covered by `parseClaudeExport`.
- How long large imports block the renderer in native builds.
- How the app behaves if the selected file is very large but valid JSON.
