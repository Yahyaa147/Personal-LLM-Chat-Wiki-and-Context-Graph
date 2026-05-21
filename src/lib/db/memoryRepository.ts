import { createPreview } from "../parsers/claudeParser";
import type {
  ArchiveStats,
  ChunkEmbeddingRecord,
  ConversationGraphLabel,
  ConversationDetail,
  ConversationSummary,
  ImportSummary,
  MessageRole,
  MlTopicSnapshot,
  RagAnswerModel,
  RagIndexStatus,
  SearchResult,
  StoredMessage
} from "../types";
import type { ChunkRecordInput } from "../services/chunkService";
import type {
  ContextGraphRepository,
  ConversationRecordInput,
  MessageRecordInput,
  ProcessingJobInput,
  RagChunkForEmbedding,
  RagEmbeddedChunk,
  RagKeywordChunkHit,
  RechunkConversation,
  SourceImportRecord,
  SourceImportStats,
  SourceImportStatus
} from "./types";

type StoredConversation = ConversationRecordInput & { filename: string; isFavorite?: boolean };

export class MemoryContextGraphRepository implements ContextGraphRepository {
  private sourceImports: SourceImportRecord[] = [];
  private conversations: StoredConversation[] = [];
  private messages: MessageRecordInput[] = [];
  private chunks: ChunkRecordInput[] = [];
  private chunkEmbeddings: ChunkEmbeddingRecord[] = [];
  private graphLabels: ConversationGraphLabel[] = [];
  private processingJobs: ProcessingJobInput[] = [];
  private metadata: Record<string, string> = {};

  constructor(private readonly storageKey?: string) {}

  async initialize(): Promise<void> {
    if (!this.storageKey || typeof localStorage === "undefined") {
      return;
    }

    const stored = localStorage.getItem(this.storageKey);
    if (!stored) {
      return;
    }

    try {
      const parsed = JSON.parse(stored) as {
        sourceImports?: SourceImportRecord[];
        conversations?: StoredConversation[];
        messages?: MessageRecordInput[];
        chunks?: ChunkRecordInput[];
        chunkEmbeddings?: ChunkEmbeddingRecord[];
        graphLabels?: ConversationGraphLabel[];
        processingJobs?: ProcessingJobInput[];
        metadata?: Record<string, string>;
      };
      this.sourceImports = parsed.sourceImports ?? [];
      this.conversations = parsed.conversations ?? [];
      this.messages = parsed.messages ?? [];
      this.chunks = parsed.chunks ?? [];
      this.chunkEmbeddings = parsed.chunkEmbeddings ?? [];
      this.graphLabels = parsed.graphLabels ?? [];
      this.processingJobs = parsed.processingJobs ?? [];
      this.metadata = parsed.metadata ?? {};
    } catch {
      this.sourceImports = [];
      this.conversations = [];
      this.messages = [];
      this.chunks = [];
      this.chunkEmbeddings = [];
      this.graphLabels = [];
      this.processingJobs = [];
      this.metadata = {};
    }
  }

  async runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
    const snapshot = {
      sourceImports: [...this.sourceImports],
      conversations: [...this.conversations],
      messages: [...this.messages],
      chunks: [...this.chunks],
      chunkEmbeddings: [...this.chunkEmbeddings],
      graphLabels: [...this.graphLabels],
      processingJobs: [...this.processingJobs],
      metadata: { ...this.metadata }
    };

    try {
      return await fn();
    } catch (error) {
      this.sourceImports = snapshot.sourceImports;
      this.conversations = snapshot.conversations;
      this.messages = snapshot.messages;
      this.chunks = snapshot.chunks;
      this.chunkEmbeddings = snapshot.chunkEmbeddings;
      this.graphLabels = snapshot.graphLabels;
      this.processingJobs = snapshot.processingJobs;
      this.metadata = snapshot.metadata;
      this.persist();
      throw error;
    }
  }

  async findSourceImportByHash(fileHash: string): Promise<SourceImportStats | undefined> {
    const sourceImport = this.sourceImports.find((record) => record.fileHash === fileHash);
    if (!sourceImport) {
      return undefined;
    }

    return this.getSourceImportStats(sourceImport);
  }

  async createSourceImport(record: SourceImportRecord): Promise<void> {
    this.sourceImports.push(record);
    this.persist();
  }

  async updateSourceImportStatus(id: string, status: SourceImportStatus, errorMessage?: string): Promise<void> {
    this.sourceImports = this.sourceImports.map((record) =>
      record.id === id ? { ...record, status, errorMessage } : record
    );
    this.persist();
  }

  async deleteSourceImport(id: string): Promise<void> {
    const conversationIds = new Set(
      this.conversations.filter((conversation) => conversation.sourceImportId === id).map((conversation) => conversation.id)
    );
    this.chunkEmbeddings = this.chunkEmbeddings.filter((embedding) =>
      this.chunks.some((chunk) => chunk.id === embedding.chunkId && !conversationIds.has(chunk.conversationId))
    );
    this.chunks = this.chunks.filter((chunk) => !conversationIds.has(chunk.conversationId));
    this.messages = this.messages.filter((message) => !conversationIds.has(message.conversationId));
    this.conversations = this.conversations.filter((conversation) => conversation.sourceImportId !== id);
    this.processingJobs = this.processingJobs.filter((job) => job.targetId !== id);
    this.sourceImports = this.sourceImports.filter((record) => record.id !== id);
    this.persist();
  }

  async saveConversation(record: ConversationRecordInput): Promise<void> {
    const sourceImport = this.sourceImports.find((item) => item.id === record.sourceImportId);
    this.conversations.push({
      ...record,
      filename: sourceImport?.fileName ?? "Unknown file",
      isFavorite: false
    });
    this.persist();
  }

  async saveMessages(records: MessageRecordInput[]): Promise<void> {
    this.messages.push(...records);
    this.persist();
  }

  async saveChunks(records: ChunkRecordInput[]): Promise<void> {
    this.chunks.push(...records);
    this.persist();
  }

  async createProcessingJob(record: ProcessingJobInput): Promise<void> {
    this.processingJobs.push(record);
    this.persist();
  }

  async getArchiveStats(): Promise<ArchiveStats> {
    const importedSourceIds = new Set(
      this.sourceImports.filter((sourceImport) => sourceImport.status === "imported").map((sourceImport) => sourceImport.id)
    );
    const importedConversations = this.conversations.filter((conversation) =>
      importedSourceIds.has(conversation.sourceImportId)
    );
    const importedConversationIds = new Set(importedConversations.map((conversation) => conversation.id));
    const importedMessages = this.messages.filter((message) => importedConversationIds.has(message.conversationId));
    const importedChunks = this.chunks.filter((chunk) => importedConversationIds.has(chunk.conversationId));

    const sourceCounts = countBy(importedConversations, (conversation) => conversation.source);
    const roleCounts = countBy(importedMessages, (message) =>
      statsRole(message.role)
    );

    return {
      overview: {
        importCount: importedSourceIds.size,
        conversationCount: importedConversations.length,
        messageCount: importedMessages.length,
        chunkCount: importedChunks.length,
        favoriteConversationCount: importedConversations.filter((conversation) => conversation.isFavorite).length
      },
      sourceBreakdown: [...sourceCounts.entries()]
        .map(([source, conversationCount]) => ({ source, conversationCount }))
        .sort((left, right) => right.conversationCount - left.conversationCount || left.source.localeCompare(right.source)),
      messagesByRole: [...roleCounts.entries()]
        .map(([role, messageCount]) => ({
          role: statsRole(role),
          messageCount
        }))
        .sort((left, right) => right.messageCount - left.messageCount || left.role.localeCompare(right.role)),
      topConversations: importedConversations
        .map((conversation) => ({
          id: conversation.id,
          title: conversation.title.trim() || "Untitled",
          sourceType: conversation.source,
          messageCount: this.messages.filter((message) => message.conversationId === conversation.id).length,
          sortDate: sortDate(conversation.updatedAt ?? conversation.createdAt ?? conversation.importedAt)
        }))
        .sort((left, right) => right.messageCount - left.messageCount || right.sortDate - left.sortDate)
        .slice(0, 10)
        .map(({ sortDate: _sortDate, ...conversation }) => conversation),
      recentImports: (await this.listImports()).slice(0, 10),
      dataQuality: {
        emptyConversationCount: importedConversations.filter(
          (conversation) => !this.messages.some((message) => message.conversationId === conversation.id)
        ).length,
        emptyImportCount: [...importedSourceIds].filter(
          (sourceImportId) => !this.conversations.some((conversation) => conversation.sourceImportId === sourceImportId)
        ).length,
        zeroMessageImportCount: [...importedSourceIds].filter((sourceImportId) => {
          const conversationIds = new Set(
            this.conversations
              .filter((conversation) => conversation.sourceImportId === sourceImportId)
              .map((conversation) => conversation.id)
          );
          return !this.messages.some((message) => conversationIds.has(message.conversationId));
        }).length,
        noPreviewConversationCount: importedConversations.filter(
          (conversation) =>
            !this.messages.some(
              (message) => message.conversationId === conversation.id && message.content.trim().length > 0
            )
        ).length,
        untitledConversationCount: importedConversations.filter((conversation) => {
          const title = conversation.title.trim();
          return title.length === 0 || title === "Untitled conversation";
        }).length,
        invalidImportRecordCount: this.sourceImports.filter(
          (sourceImport) =>
            sourceImport.status === "imported" &&
            (sourceImport.fileHash.trim().length === 0 ||
              !["Claude", "ChatGPT", "Gemini"].includes(sourceImport.source))
        ).length
      }
    };
  }

  async getMlTopicSnapshot(): Promise<MlTopicSnapshot> {
    return {
      predictions: [],
      labelCounts: [],
      predictedConversationCount: 0,
      totalConversationCount: this.importedConversations().length
    };
  }

  async listImports(): Promise<ImportSummary[]> {
    return this.sourceImports
      .filter((sourceImport) => sourceImport.status === "imported")
      .map((sourceImport) => this.summarizeImport(sourceImport))
      .sort((left, right) => sortDate(right.importedAt) - sortDate(left.importedAt));
  }

  async getImportDetails(importId: string): Promise<ImportSummary | undefined> {
    const sourceImport = this.sourceImports.find((record) => record.id === importId && record.status === "imported");
    return sourceImport ? this.summarizeImport(sourceImport) : undefined;
  }

  async deleteImport(importId: string): Promise<void> {
    await this.runInTransaction(async () => {
      const conversationIds = new Set(
        this.conversations
          .filter((conversation) => conversation.sourceImportId === importId)
          .map((conversation) => conversation.id)
      );
      const messageIds = new Set(
        this.messages
          .filter((message) => conversationIds.has(message.conversationId))
          .map((message) => message.id)
      );
      const chunkIds = new Set(
        this.chunks
          .filter((chunk) => conversationIds.has(chunk.conversationId))
          .map((chunk) => chunk.id)
      );

      this.processingJobs = this.processingJobs.filter((job) => {
        if (job.targetType === "source_import" && job.targetId === importId) {
          return false;
        }

        if (job.targetType === "conversation" && conversationIds.has(job.targetId)) {
          return false;
        }

        if (job.targetType === "message" && messageIds.has(job.targetId)) {
          return false;
        }

        if (job.targetType === "chunk" && chunkIds.has(job.targetId)) {
          return false;
        }

        return true;
      });

      this.chunkEmbeddings = this.chunkEmbeddings.filter((embedding) => !chunkIds.has(embedding.chunkId));
      await this.deleteSourceImport(importId);
      this.persist();
    });
  }

  async listConversations(): Promise<ConversationSummary[]> {
    return this.conversations
      .filter((conversation) => this.isImportedSource(conversation.sourceImportId))
      .map((conversation) => ({
        id: conversation.id,
        sourceType: conversation.source,
        filename: conversation.filename,
        title: conversation.title,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messageCount: conversation.messageCount,
        isFavorite: Boolean(conversation.isFavorite),
        preview: createPreview(
          this.messages
            .filter((message) => message.conversationId === conversation.id)
            .sort((left, right) => left.orderIndex - right.orderIndex)
            .find((message) => message.content.trim().length > 0)?.content ?? ""
        )
      }))
      .sort((left, right) => sortDate(right.updatedAt ?? right.createdAt) - sortDate(left.updatedAt ?? left.createdAt));
  }

  async getConversationsByImport(importId: string): Promise<ConversationSummary[]> {
    if (!this.sourceImports.some((record) => record.id === importId && record.status === "imported")) {
      return [];
    }

    return this.conversations
      .filter((conversation) => conversation.sourceImportId === importId)
      .map((conversation) => this.summarizeConversation(conversation))
      .sort((left, right) => sortDate(right.updatedAt ?? right.createdAt) - sortDate(left.updatedAt ?? left.createdAt));
  }

  async getConversation(id: string): Promise<ConversationDetail | undefined> {
    const conversation = this.conversations.find((item) => item.id === id);
    if (!conversation || !this.isImportedSource(conversation.sourceImportId)) {
      return undefined;
    }

    return {
      id: conversation.id,
      sourceType: conversation.source,
      filename: conversation.filename,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messageCount: conversation.messageCount,
      isFavorite: Boolean(conversation.isFavorite),
      preview: createPreview(this.messages.find((message) => message.conversationId === id)?.content ?? ""),
      externalId: conversation.externalId,
      importedAt: conversation.importedAt,
      messages: this.messages
        .filter((message) => message.conversationId === id)
        .sort((left, right) => left.orderIndex - right.orderIndex)
        .map(mapMessage)
    };
  }

  async toggleConversationFavorite(conversationId: string, isFavorite: boolean): Promise<void> {
    this.conversations = this.conversations.map((conversation) =>
      conversation.id === conversationId ? { ...conversation, isFavorite } : conversation
    );
    this.persist();
  }

  async deleteConversation(conversationId: string): Promise<void> {
    await this.runInTransaction(async () => {
      const messageIds = new Set(
        this.messages.filter((message) => message.conversationId === conversationId).map((message) => message.id)
      );
      const chunkIds = new Set(
        this.chunks.filter((chunk) => chunk.conversationId === conversationId).map((chunk) => chunk.id)
      );

      this.processingJobs = this.processingJobs.filter((job) => {
        if (job.targetType === "conversation" && job.targetId === conversationId) {
          return false;
        }

        if (job.targetType === "message" && messageIds.has(job.targetId)) {
          return false;
        }

        if (job.targetType === "chunk" && chunkIds.has(job.targetId)) {
          return false;
        }

        return true;
      });

      this.chunkEmbeddings = this.chunkEmbeddings.filter((embedding) => !chunkIds.has(embedding.chunkId));
      this.chunks = this.chunks.filter((chunk) => chunk.conversationId !== conversationId);
      this.messages = this.messages.filter((message) => message.conversationId !== conversationId);
      this.conversations = this.conversations.filter((conversation) => conversation.id !== conversationId);
      this.persist();
    });
  }

  async searchMessages(query: string): Promise<SearchResult[]> {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return [];
    }

    const importedConversations = this.conversations.filter((conversation) =>
      this.isImportedSource(conversation.sourceImportId)
    );

    const titleResults = importedConversations.flatMap((conversation) => {
      if (!conversation.title.toLowerCase().includes(trimmed)) {
        return [];
      }

      const firstMessage = this.firstMessageForConversation(conversation.id);
      if (!firstMessage) {
        return [];
      }

      return [
        {
          conversationId: conversation.id,
          conversationTitle: conversation.title,
          messageId: firstMessage.id,
          role: toMessageRole(firstMessage.role),
          matchedField: "title" as const,
          date: firstMessage.createdAt,
          snippet: makeMatchedSnippet(firstMessage.content, query),
          sortDate: sortDate(firstMessage.createdAt ?? conversation.updatedAt ?? conversation.createdAt)
        }
      ];
    });

    const contentResults = this.messages.flatMap((message) => {
      if (!message.content.toLowerCase().includes(trimmed)) {
        return [];
      }

      const conversation = importedConversations.find((item) => item.id === message.conversationId);
      if (!conversation) {
        return [];
      }

      const firstMessage = this.firstMessageForConversation(conversation.id);
      if (conversation.title.toLowerCase().includes(trimmed) && firstMessage?.id === message.id) {
        return [];
      }

      return [
        {
          conversationId: message.conversationId,
          conversationTitle: conversation.title,
          messageId: message.id,
          role: toMessageRole(message.role),
          matchedField: "content" as const,
          date: message.createdAt,
          snippet: makeMatchedSnippet(message.content, query),
          sortDate: sortDate(message.createdAt ?? conversation.updatedAt ?? conversation.createdAt)
        }
      ];
    });

    return [...titleResults, ...contentResults]
      .sort((left, right) => {
        if (left.matchedField !== right.matchedField) {
          return left.matchedField === "title" ? -1 : 1;
        }

        return right.sortDate - left.sortDate;
      })
      .slice(0, 50)
      .map(({ sortDate: _sortDate, ...result }) => result);
  }

  async getRagIndexStatus(
    provider: ChunkEmbeddingRecord["provider"],
    model: string,
    answerModel: RagAnswerModel,
    hasApiKey: boolean,
    conversationIds?: string[]
  ): Promise<RagIndexStatus> {
    const scope = conversationIds === undefined ? undefined : new Set(conversationIds);
    const indexedChunks = this.importedChunks().filter((chunk) => !scope || scope.has(chunk.conversationId));
    const matchingEmbeddings = this.chunkEmbeddings.filter(
      (embedding) => embedding.provider === provider && embedding.model === model
    );
    const matchingByChunk = new Map(matchingEmbeddings.map((embedding) => [embedding.chunkId, embedding]));
    const staleChunks = indexedChunks.filter((chunk) => {
      const embedding = matchingByChunk.get(chunk.id);
      return embedding ? embedding.contentHash !== chunk.contentHash : false;
    }).length;
    const embeddedChunks = indexedChunks.filter((chunk) => {
      const embedding = matchingByChunk.get(chunk.id);
      return embedding && embedding.contentHash === chunk.contentHash;
    }).length;
    const embeddedDates = matchingEmbeddings
      .map((embedding) => embedding.embeddedAt)
      .sort();
    const lastEmbeddedAt = embeddedDates[embeddedDates.length - 1];

    return {
      provider,
      embeddingModel: model,
      answerModel,
      hasApiKey,
      totalChunks: indexedChunks.length,
      embeddedChunks,
      missingChunks: indexedChunks.length - embeddedChunks - staleChunks,
      staleChunks,
      ready: hasApiKey && indexedChunks.length > 0 && indexedChunks.length - embeddedChunks - staleChunks === 0 && staleChunks === 0,
      lastEmbeddedAt
    };
  }

  async listChunksNeedingEmbedding(
    provider: ChunkEmbeddingRecord["provider"],
    model: string,
    limit: number,
    conversationIds?: string[]
  ): Promise<RagChunkForEmbedding[]> {
    const scope = conversationIds === undefined ? undefined : new Set(conversationIds);
    const matchingByChunk = new Map(
      this.chunkEmbeddings
        .filter((embedding) => embedding.provider === provider && embedding.model === model)
        .map((embedding) => [embedding.chunkId, embedding])
    );

    return this.importedChunks()
      .filter((chunk) => !scope || scope.has(chunk.conversationId))
      .filter((chunk) => matchingByChunk.get(chunk.id)?.contentHash !== chunk.contentHash)
      .slice(0, limit)
      .map((chunk) => ({
        id: chunk.id,
        conversationId: chunk.conversationId,
        messageId: chunk.messageId,
        text: chunk.text,
        tokenCount: chunk.tokenCount,
        contentHash: chunk.contentHash
      }));
  }

  async saveChunkEmbeddings(records: ChunkEmbeddingRecord[]): Promise<void> {
    const incomingIds = new Set(records.map((record) => record.chunkId));
    this.chunkEmbeddings = this.chunkEmbeddings.filter((embedding) => !incomingIds.has(embedding.chunkId));
    this.chunkEmbeddings.push(...records);
    this.persist();
  }

  async listEmbeddedChunks(provider: ChunkEmbeddingRecord["provider"], model: string): Promise<RagEmbeddedChunk[]> {
    const importedConversationIds = new Set(this.importedConversations().map((conversation) => conversation.id));
    const chunksById = new Map(
      this.chunks
        .filter((chunk) => importedConversationIds.has(chunk.conversationId))
        .map((chunk) => [chunk.id, chunk])
    );

    return this.chunkEmbeddings
      .filter((embedding) => embedding.provider === provider && embedding.model === model)
      .flatMap((embedding) => {
        const chunk = chunksById.get(embedding.chunkId);
        if (!chunk || chunk.contentHash !== embedding.contentHash) {
          return [];
        }

        const conversation = this.conversations.find((item) => item.id === chunk.conversationId);
        const message = chunk.messageId ? this.messages.find((item) => item.id === chunk.messageId) : undefined;
        if (!conversation) {
          return [];
        }

        return [
          {
            id: chunk.id,
            conversationId: chunk.conversationId,
            messageId: chunk.messageId,
            text: chunk.text,
            tokenCount: chunk.tokenCount,
            contentHash: chunk.contentHash,
            conversationTitle: conversation.title,
            role: toMessageRole(message?.role ?? "unknown"),
            date: message?.createdAt ?? conversation.updatedAt ?? conversation.createdAt,
            vector: embedding.vector,
            dimensions: embedding.dimensions,
            embeddedAt: embedding.embeddedAt
          }
        ];
      });
  }

  async searchChunksByKeyword(query: string, limit: number): Promise<RagKeywordChunkHit[]> {
    const terms = normalizedTerms(query);
    if (terms.length === 0) {
      return [];
    }

    const importedConversationIds = new Set(this.importedConversations().map((conversation) => conversation.id));
    return this.chunks
      .filter((chunk) => importedConversationIds.has(chunk.conversationId))
      .flatMap((chunk) => {
        const conversation = this.conversations.find((item) => item.id === chunk.conversationId);
        const message = chunk.messageId ? this.messages.find((item) => item.id === chunk.messageId) : undefined;
        if (!conversation) {
          return [];
        }

        const haystack = `${conversation.title} ${chunk.text}`.toLowerCase();
        const matchedTerms = terms.filter((term) => haystack.includes(term));
        if (matchedTerms.length === 0) {
          return [];
        }

        return [
          {
            id: chunk.id,
            conversationId: chunk.conversationId,
            messageId: chunk.messageId,
            text: chunk.text,
            tokenCount: chunk.tokenCount,
            contentHash: chunk.contentHash,
            conversationTitle: conversation.title,
            role: toMessageRole(message?.role ?? "unknown"),
            date: message?.createdAt ?? conversation.updatedAt ?? conversation.createdAt,
            keywordRank: 1 / matchedTerms.length
          }
        ];
      })
      .sort((left, right) => left.keywordRank - right.keywordRank || sortDate(right.date) - sortDate(left.date))
      .slice(0, limit);
  }

  async getChunkerVersion(): Promise<string | undefined> {
    return this.metadata.chunker_version;
  }

  async listConversationsForRechunk(): Promise<RechunkConversation[]> {
    return this.importedConversations()
      .slice()
      .sort((left, right) => sortDate(left.importedAt) - sortDate(right.importedAt) || left.id.localeCompare(right.id))
      .map((conversation) => ({
        id: conversation.id,
        title: conversation.title,
        importedAt: conversation.importedAt,
        messages: this.messages
          .filter((message) => message.conversationId === conversation.id)
          .sort((left, right) => left.orderIndex - right.orderIndex || left.id.localeCompare(right.id))
          .map((message) => ({
            id: message.id,
            role: toMessageRole(message.role),
            content: message.content,
            orderIndex: message.orderIndex
          }))
      }));
  }

  async replaceAllChunks(records: ChunkRecordInput[], chunkerVersion: string): Promise<void> {
    await this.runInTransaction(async () => {
      this.processingJobs = this.processingJobs.filter((job) => job.targetType !== "chunk");
      this.graphLabels = [];
      this.chunkEmbeddings = [];
      this.chunks = [...records];
      this.metadata.chunker_version = chunkerVersion;
      this.persist();
    });
  }

  async getConversationGraphLabels(
    fingerprint: string,
    provider: ChunkEmbeddingRecord["provider"],
    model: ConversationGraphLabel["model"]
  ): Promise<ConversationGraphLabel[]> {
    return this.graphLabels
      .filter((label) => label.fingerprint === fingerprint && label.provider === provider && label.model === model)
      .sort((left, right) => left.communityId.localeCompare(right.communityId));
  }

  async saveConversationGraphLabels(records: ConversationGraphLabel[]): Promise<void> {
    const incomingKeys = new Set(records.map(graphLabelKey));
    this.graphLabels = this.graphLabels.filter((label) => !incomingKeys.has(graphLabelKey(label)));
    this.graphLabels.push(...records);
    this.persist();
  }

  getChunkCount(): number {
    return this.chunks.length;
  }

  getProcessingJobCount(): number {
    return this.processingJobs.length;
  }

  getRecordCounts(): {
    sourceImports: number;
    conversations: number;
    messages: number;
    chunks: number;
    processingJobs: number;
  } {
    return {
      sourceImports: this.sourceImports.length,
      conversations: this.conversations.length,
      messages: this.messages.length,
      chunks: this.chunks.length,
      processingJobs: this.processingJobs.length
    };
  }

  getEmbeddingCount(): number {
    return this.chunkEmbeddings.length;
  }

  private getSourceImportStats(sourceImport: SourceImportRecord): SourceImportStats {
    const conversationIds = new Set(
      this.conversations
        .filter((conversation) => conversation.sourceImportId === sourceImport.id)
        .map((conversation) => conversation.id)
    );

    return {
      id: sourceImport.id,
      source: sourceImport.source,
      fileHash: sourceImport.fileHash,
      status: sourceImport.status,
      conversationCount: conversationIds.size,
      messageCount: this.messages.filter((message) => conversationIds.has(message.conversationId)).length,
      chunkCount: this.chunks.filter((chunk) => conversationIds.has(chunk.conversationId)).length
    };
  }

  private summarizeImport(sourceImport: SourceImportRecord): ImportSummary {
    const conversationIds = new Set(
      this.conversations
        .filter((conversation) => conversation.sourceImportId === sourceImport.id)
        .map((conversation) => conversation.id)
    );

    return {
      id: sourceImport.id,
      source: sourceImport.source,
      filename: sourceImport.fileName ?? "Unknown file",
      importedAt: sourceImport.importedAt,
      conversationCount: conversationIds.size,
      messageCount: this.messages.filter((message) => conversationIds.has(message.conversationId)).length,
      chunkCount: this.chunks.filter((chunk) => conversationIds.has(chunk.conversationId)).length
    };
  }

  private summarizeConversation(conversation: StoredConversation): ConversationSummary {
    return {
      id: conversation.id,
      sourceType: conversation.source,
      filename: conversation.filename,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messageCount: conversation.messageCount,
      isFavorite: Boolean(conversation.isFavorite),
      preview: createPreview(
        this.messages
          .filter((message) => message.conversationId === conversation.id)
          .sort((left, right) => left.orderIndex - right.orderIndex)
          .find((message) => message.content.trim().length > 0)?.content ?? ""
      )
    };
  }

  private firstMessageForConversation(conversationId: string): MessageRecordInput | undefined {
    return this.messages
      .filter((message) => message.conversationId === conversationId)
      .sort((left, right) => left.orderIndex - right.orderIndex || left.id.localeCompare(right.id))[0];
  }

  private importedConversations(): StoredConversation[] {
    return this.conversations.filter((conversation) => this.isImportedSource(conversation.sourceImportId));
  }

  private importedChunks(): ChunkRecordInput[] {
    const importedConversationIds = new Set(this.importedConversations().map((conversation) => conversation.id));
    return this.chunks.filter((chunk) => importedConversationIds.has(chunk.conversationId));
  }

  private persist(): void {
    if (!this.storageKey || typeof localStorage === "undefined") {
      return;
    }

    localStorage.setItem(
      this.storageKey,
      JSON.stringify({
        sourceImports: this.sourceImports,
        conversations: this.conversations,
        messages: this.messages,
        chunks: this.chunks,
        chunkEmbeddings: this.chunkEmbeddings,
        graphLabels: this.graphLabels,
        processingJobs: this.processingJobs,
        metadata: this.metadata
      })
    );
  }

  private isImportedSource(sourceImportId: string): boolean {
    return this.sourceImports.some((record) => record.id === sourceImportId && record.status === "imported");
  }
}

function mapMessage(row: MessageRecordInput): StoredMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: toMessageRole(row.role),
    content: row.content,
    createdAt: row.createdAt,
    orderIndex: row.orderIndex
  };
}

function toMessageRole(value: string): MessageRole {
  if (value === "user" || value === "assistant" || value === "system" || value === "tool") {
    return value;
  }

  return "unknown";
}

function makeMatchedSnippet(content: string, query: string): string {
  const normalizedContent = content.replace(/\s+/g, " ").trim();
  const index = normalizedContent.toLowerCase().indexOf(query.trim().toLowerCase());

  if (index < 0) {
    return createPreview(normalizedContent, 220);
  }

  const start = Math.max(0, index - 80);
  const end = Math.min(normalizedContent.length, index + query.length + 120);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < normalizedContent.length ? "..." : "";

  return `${prefix}${normalizedContent.slice(start, end)}${suffix}`;
}

function normalizedTerms(query: string): string[] {
  return [
    ...new Set(
      query
        .toLowerCase()
        .match(/[\p{L}\p{N}_]+/gu)
        ?.filter((term) => term.length > 1) ?? []
    )
  ];
}

function countBy<T>(items: T[], getKey: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();

  for (const item of items) {
    const key = getKey(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return counts;
}

function statsRole(role: string): ArchiveStats["messagesByRole"][number]["role"] {
  return role === "user" || role === "assistant" ? role : "other";
}

function graphLabelKey(label: ConversationGraphLabel): string {
  return `${label.fingerprint}\u001f${label.provider}\u001f${label.model}\u001f${label.communityId}`;
}

function sortDate(value?: string): number {
  if (!value) {
    return 0;
  }

  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}
