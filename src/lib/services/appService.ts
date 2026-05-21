import type { ContextGraphRepository } from "../db/types";
import type {
  ArchiveStats,
  ConversationGraphOptions,
  ConversationGraphSnapshot,
  ConversationDetail,
  ConversationSummary,
  ImportReceipt,
  ImportSummary,
  MlTopicSnapshot,
  PickedImportFile,
  PreparedImport,
  RagAnswer,
  RagAskHistoryTurn,
  RagIndexProgress,
  RagIndexReceipt,
  RagIndexStatus,
  SearchResult,
  SemanticSearchResult
} from "../types";
import { ImportService } from "./importService";
import { GraphService } from "./graphService";
import { RagService } from "./ragService";

export interface AppStorage {
  previewImport(file: PickedImportFile): Promise<PreparedImport>;
  confirmImport(preparedImport: PreparedImport): Promise<ImportReceipt>;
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
  getConversationGraph(options?: ConversationGraphOptions): Promise<ConversationGraphSnapshot>;
  getRagIndexStatus(): Promise<RagIndexStatus>;
  buildRagIndex(onProgress?: (progress: RagIndexProgress) => void): Promise<RagIndexReceipt>;
  buildGraphRagIndex(options?: ConversationGraphOptions, onProgress?: (progress: RagIndexProgress) => void): Promise<RagIndexReceipt>;
  semanticSearch(query: string): Promise<SemanticSearchResult[]>;
  askArchive(question: string, history?: RagAskHistoryTurn[]): Promise<RagAnswer>;
}

export class AppService implements AppStorage {
  private readonly importService: ImportService;
  private readonly graphService: GraphService;
  private readonly ragService: RagService;

  constructor(private readonly repository: ContextGraphRepository) {
    this.importService = new ImportService(repository);
    this.graphService = new GraphService(repository);
    this.ragService = new RagService(repository);
  }

  previewImport(file: PickedImportFile): Promise<PreparedImport> {
    return this.importService.previewFile(file);
  }

  confirmImport(preparedImport: PreparedImport): Promise<ImportReceipt> {
    return this.importService.confirmImport(preparedImport);
  }

  getArchiveStats(): Promise<ArchiveStats> {
    return this.repository.getArchiveStats();
  }

  getMlTopicSnapshot(): Promise<MlTopicSnapshot> {
    return this.repository.getMlTopicSnapshot();
  }

  listImports(): Promise<ImportSummary[]> {
    return this.repository.listImports();
  }

  getImportDetails(importId: string): Promise<ImportSummary | undefined> {
    return this.repository.getImportDetails(importId);
  }

  deleteImport(importId: string): Promise<void> {
    return this.repository.deleteImport(importId);
  }

  listConversations(): Promise<ConversationSummary[]> {
    return this.repository.listConversations();
  }

  getConversationsByImport(importId: string): Promise<ConversationSummary[]> {
    return this.repository.getConversationsByImport(importId);
  }

  getConversation(id: string): Promise<ConversationDetail | undefined> {
    return this.repository.getConversation(id);
  }

  toggleConversationFavorite(conversationId: string, isFavorite: boolean): Promise<void> {
    return this.repository.toggleConversationFavorite(conversationId, isFavorite);
  }

  deleteConversation(conversationId: string): Promise<void> {
    return this.repository.deleteConversation(conversationId);
  }

  searchMessages(query: string): Promise<SearchResult[]> {
    return this.repository.searchMessages(query);
  }

  getConversationGraph(options?: ConversationGraphOptions): Promise<ConversationGraphSnapshot> {
    return this.graphService.getConversationGraph(options);
  }

  getRagIndexStatus(): Promise<RagIndexStatus> {
    return this.ragService.getIndexStatus();
  }

  buildRagIndex(onProgress?: (progress: RagIndexProgress) => void): Promise<RagIndexReceipt> {
    return this.ragService.buildIndex(onProgress);
  }

  async buildGraphRagIndex(
    options?: ConversationGraphOptions,
    onProgress?: (progress: RagIndexProgress) => void
  ): Promise<RagIndexReceipt> {
    const conversations = await this.graphService.getConversationScope(options);
    if (conversations.length === 0) {
      const completedAt = new Date().toISOString();
      return {
        totalChunks: 0,
        embeddedChunks: 0,
        missingChunks: 0,
        staleChunks: 0,
        startedAt: completedAt,
        completedAt
      };
    }

    return this.ragService.buildIndex(onProgress, {
      conversationIds: conversations.map((conversation) => conversation.id)
    });
  }

  semanticSearch(query: string): Promise<SemanticSearchResult[]> {
    return this.ragService.semanticSearch(query);
  }

  askArchive(question: string, history?: RagAskHistoryTurn[]): Promise<RagAnswer> {
    return this.ragService.askArchive(question, history);
  }
}
