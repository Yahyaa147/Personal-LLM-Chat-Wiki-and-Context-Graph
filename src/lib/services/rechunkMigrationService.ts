import type { ContextGraphRepository } from "../db/types";
import { ChunkService, type ChunkRecordInput } from "./chunkService";

export const CURRENT_CHUNKER_VERSION = "chunker_v2";

export class RechunkMigrationService {
  constructor(
    private readonly repository: ContextGraphRepository,
    private readonly chunkService: ChunkService = new ChunkService()
  ) {}

  async migrateIfNeeded(): Promise<void> {
    const currentVersion = await this.repository.getChunkerVersion();
    if (currentVersion === CURRENT_CHUNKER_VERSION) {
      return;
    }

    const conversations = await this.repository.listConversationsForRechunk();
    const chunks: ChunkRecordInput[] = conversations.flatMap((conversation) =>
      this.chunkService.chunkConversation(
        { id: conversation.id, title: conversation.title },
        conversation.messages,
        conversation.importedAt
      )
    );

    await this.repository.replaceAllChunks(chunks, CURRENT_CHUNKER_VERSION);
  }
}
