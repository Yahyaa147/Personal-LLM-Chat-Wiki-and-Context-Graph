import { buildImportPreview, parseClaudeExport, parseJsonText } from "../parsers/claudeParser";
import { normalizeClaudeParseResult } from "../normalizers/claudeNormalizer";
import type { ContextGraphRepository, MessageRecordInput } from "../db/types";
import type { ImportReceipt, NormalizedConversation, PickedImportFile, PreparedImport } from "../types";
import { createId, sha256Hex, stableHash } from "../utils/hash";
import { ChunkService, type ChunkRecordInput } from "./chunkService";
import { ApproximateTokenCounter } from "./tokenCounter";
import { createCompletedChunkingJob } from "./processingService";

export class ImportService {
  private readonly tokenCounter = new ApproximateTokenCounter();

  constructor(
    private readonly repository: ContextGraphRepository,
    private readonly chunkService: ChunkService = new ChunkService()
  ) {}

  async previewFile(file: PickedImportFile): Promise<PreparedImport> {
    const fileHash = await sha256Hex(file.text);
    await yieldToUi();

    const root = parseJsonText(file.text);
    const parseResult = parseClaudeExport(root);
    const conversations = normalizeClaudeParseResult(parseResult);

    return {
      source: "Claude",
      fileName: file.filename,
      rawFilePath: file.path,
      rawContent: file.text,
      fileHash,
      parserVersion: parseResult.parserVersion,
      conversations,
      skippedConversationCount: parseResult.skippedConversationCount,
      skippedConversationReasons: parseResult.skippedConversationReasons,
      preview: buildImportPreview(parseResult)
    };
  }

  async confirmImport(preparedImport: PreparedImport): Promise<ImportReceipt> {
    const importedAt = new Date().toISOString();
    const sourceImportId = sourceImportIdForHash(preparedImport.fileHash);
    const expectedConversationCount = preparedImport.conversations.length;
    const expectedMessageCount = preparedImport.conversations.reduce(
      (total, conversation) => total + conversation.messages.length,
      0
    );

    if (expectedConversationCount === 0) {
      throw new Error("No valid conversations were found in this file.");
    }

    const duplicate = await this.repository.findSourceImportByHash(preparedImport.fileHash);

    if (duplicate) {
      const completeDuplicate =
        duplicate.status === "imported" &&
        duplicate.conversationCount === expectedConversationCount &&
        duplicate.messageCount === expectedMessageCount;

      if (completeDuplicate) {
        return {
          sourceId: duplicate.id,
          conversationCount: 0,
          messageCount: 0,
          chunkCount: duplicate.chunkCount,
          skippedConversationCount: expectedConversationCount,
          skippedMessageCount: expectedMessageCount,
          skippedConversationReasons: preparedImport.skippedConversationReasons,
          duplicateSourceId: duplicate.id
        };
      }
    }

    try {
      return await this.repository.runInTransaction(async () => {
        const replacedIncompleteDuplicate = Boolean(duplicate);
        const allChunks: ChunkRecordInput[] = [];

        if (duplicate) {
          await this.repository.deleteSourceImport(duplicate.id);
        }

        await this.repository.createSourceImport({
          id: sourceImportId,
          source: preparedImport.source,
          fileName: preparedImport.fileName,
          fileHash: preparedImport.fileHash,
          rawFilePath: preparedImport.rawFilePath,
          rawContent: preparedImport.rawContent,
          parserVersion: preparedImport.parserVersion,
          status: "importing",
          importedAt
        });

        for (const [conversationIndex, conversation] of preparedImport.conversations.entries()) {
          const conversationId = conversationIdFor(sourceImportId, conversation, conversationIndex);
          const messageRecords = conversation.messages.map((message): MessageRecordInput => {
            const contentHash = stableHash(message.content);
            return {
              id: createId("msg", [conversationId, message.orderIndex, message.role, contentHash]),
              conversationId,
              role: message.role,
              content: message.content,
              orderIndex: message.orderIndex,
              createdAt: message.createdAt,
              tokenCount: this.tokenCounter.count(message.content),
              contentHash
            };
          });

          await this.repository.saveConversation({
            id: conversationId,
            sourceImportId,
            source: conversation.source,
            externalId: conversation.externalId,
            title: conversation.title,
            createdAt: conversation.createdAt,
            updatedAt: conversation.updatedAt,
            messageCount: messageRecords.length,
            importedAt
          });
          await this.repository.saveMessages(messageRecords);

          const chunks = this.chunkService.chunkConversation(
            { ...conversation, id: conversationId },
            messageRecords.map((message) => ({
              id: message.id,
              role: message.role,
              content: message.content,
              orderIndex: message.orderIndex
            })),
            importedAt
          );
          await this.repository.saveChunks(chunks);
          allChunks.push(...chunks);
        }

        await this.repository.createProcessingJob(
          createCompletedChunkingJob({
            sourceImportId,
            conversationCount: expectedConversationCount,
            messageCount: expectedMessageCount,
            chunkCount: allChunks.length,
            createdAt: importedAt
          })
        );

        await this.repository.updateSourceImportStatus(sourceImportId, "imported");

        return {
          sourceId: sourceImportId,
          conversationCount: expectedConversationCount,
          messageCount: expectedMessageCount,
          chunkCount: allChunks.length,
          skippedConversationCount: preparedImport.skippedConversationCount,
          skippedMessageCount: 0,
          skippedConversationReasons: preparedImport.skippedConversationReasons,
          replacedIncompleteDuplicate
        };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Database write failed. The import was rolled back. ${message}`);
    }
  }
}

function sourceImportIdForHash(fileHash: string): string {
  return `src_${fileHash.slice(0, 24)}`;
}

function conversationIdFor(
  sourceImportId: string,
  conversation: NormalizedConversation,
  conversationIndex: number
): string {
  return createId("conv", [
    sourceImportId,
    conversation.source,
    conversation.externalId ?? conversationIndex,
    conversation.title
  ]);
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}
