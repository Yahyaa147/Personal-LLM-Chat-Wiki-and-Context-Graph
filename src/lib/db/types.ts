import type {
  ChatSource,
  ArchiveStats,
  ChunkEmbeddingRecord,
  ConversationGraphLabel,
  ConversationDetail,
  ConversationSummary,
  ImportSummary,
  MessageRole,
  MlTopicSnapshot,
  RagIndexStatus,
  SearchResult
} from "../types";
import type { ChunkRecordInput } from "../services/chunkService";

export type DatabaseLike = {
  execute(query: string, bindValues?: unknown[]): Promise<{ lastInsertId?: number; rowsAffected?: number }>;
  select<T>(query: string, bindValues?: unknown[]): Promise<T[]>;
  executeTransaction?(statements: TransactionStatementInput[]): Promise<void>;
};

export type TransactionStatementInput = {
  query: string;
  bindValues: unknown[];
};

export type SourceImportStatus = "importing" | "imported" | "failed" | "skipped";

export type SourceImportRecord = {
  id: string;
  source: ChatSource;
  fileName?: string;
  fileHash: string;
  rawFilePath?: string;
  rawContent?: string;
  parserVersion?: string;
  status: SourceImportStatus;
  errorMessage?: string;
  importedAt: string;
};

export type SourceImportStats = {
  id: string;
  source: ChatSource;
  fileHash: string;
  status: SourceImportStatus;
  conversationCount: number;
  messageCount: number;
  chunkCount: number;
};

export type ConversationRecordInput = {
  id: string;
  sourceImportId: string;
  source: ChatSource;
  externalId?: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  messageCount: number;
  importedAt: string;
};

export type MessageRecordInput = {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  orderIndex: number;
  createdAt?: string;
  tokenCount?: number;
  contentHash: string;
};

export type ProcessingJobInput = {
  id: string;
  jobType: string;
  targetType: string;
  targetId: string;
  status: "pending" | "running" | "completed" | "failed";
  inputJson?: string;
  outputJson?: string;
  errorMessage?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
};

export type RagChunkForEmbedding = {
  id: string;
  conversationId: string;
  messageId?: string;
  text: string;
  tokenCount?: number;
  contentHash: string;
};

export type RagEmbeddedChunk = RagChunkForEmbedding & {
  conversationTitle: string;
  role: MessageRole;
  date?: string;
  vector: number[];
  dimensions: number;
  embeddedAt: string;
};

export type RagKeywordChunkHit = RagChunkForEmbedding & {
  conversationTitle: string;
  role: MessageRole;
  date?: string;
  keywordRank: number;
};

export type RechunkConversation = {
  id: string;
  title: string;
  importedAt: string;
  messages: {
    id: string;
    role: MessageRole;
    content: string;
    orderIndex: number;
  }[];
};

export interface ContextGraphRepository {
  initialize(): Promise<void>;
  runInTransaction<T>(fn: () => Promise<T>): Promise<T>;
  findSourceImportByHash(fileHash: string): Promise<SourceImportStats | undefined>;
  createSourceImport(record: SourceImportRecord): Promise<void>;
  updateSourceImportStatus(id: string, status: SourceImportStatus, errorMessage?: string): Promise<void>;
  deleteSourceImport(id: string): Promise<void>;
  saveConversation(record: ConversationRecordInput): Promise<void>;
  saveMessages(records: MessageRecordInput[]): Promise<void>;
  saveChunks(records: ChunkRecordInput[]): Promise<void>;
  createProcessingJob(record: ProcessingJobInput): Promise<void>;
  getArchiveStats(): Promise<ArchiveStats>;
  getMlTopicSnapshot(): Promise<MlTopicSnapshot>;
  listImports(): Promise<ImportSummary[]>;
  getImportDetails(importId: string): Promise<ImportSummary | undefined>;
  deleteImport(importId: string): Promise<void>;
  listConversations(): Promise<ConversationSummary[]>;
  getConversationsByImport(importId: string): Promise<ConversationSummary[]>;
  getConversation(id: string): Promise<ConversationDetail | undefined>;
  toggleConversationFavorite(conversationId: string, isFavorite: boolean): Promise<void>;
  deleteConversation(conversationId: string): Promise<void>;
  searchMessages(query: string): Promise<SearchResult[]>;
  getRagIndexStatus(
    provider: ChunkEmbeddingRecord["provider"],
    model: string,
    answerModel: RagIndexStatus["answerModel"],
    hasApiKey: boolean,
    conversationIds?: string[]
  ): Promise<RagIndexStatus>;
  listChunksNeedingEmbedding(
    provider: ChunkEmbeddingRecord["provider"],
    model: string,
    limit: number,
    conversationIds?: string[]
  ): Promise<RagChunkForEmbedding[]>;
  saveChunkEmbeddings(records: ChunkEmbeddingRecord[]): Promise<void>;
  listEmbeddedChunks(provider: ChunkEmbeddingRecord["provider"], model: string): Promise<RagEmbeddedChunk[]>;
  searchChunksByKeyword(query: string, limit: number): Promise<RagKeywordChunkHit[]>;
  getChunkerVersion(): Promise<string | undefined>;
  listConversationsForRechunk(): Promise<RechunkConversation[]>;
  replaceAllChunks(records: ChunkRecordInput[], chunkerVersion: string): Promise<void>;
  getConversationGraphLabels(
    fingerprint: string,
    provider: ChunkEmbeddingRecord["provider"],
    model: ConversationGraphLabel["model"]
  ): Promise<ConversationGraphLabel[]>;
  saveConversationGraphLabels(records: ConversationGraphLabel[]): Promise<void>;
}
