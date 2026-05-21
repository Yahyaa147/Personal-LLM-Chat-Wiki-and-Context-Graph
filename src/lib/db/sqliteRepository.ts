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
import { initializeSqliteSchema } from "./schema";
import type {
  ContextGraphRepository,
  ConversationRecordInput,
  DatabaseLike,
  MessageRecordInput,
  ProcessingJobInput,
  RagChunkForEmbedding,
  RagEmbeddedChunk,
  RagKeywordChunkHit,
  RechunkConversation,
  SourceImportRecord,
  SourceImportStats,
  SourceImportStatus,
  TransactionStatementInput
} from "./types";
import type { ChunkRecordInput } from "../services/chunkService";

export class SqliteContextGraphRepository implements ContextGraphRepository {
  private transactionStatements?: TransactionStatementInput[];

  constructor(private readonly db: DatabaseLike) {}

  async initialize(): Promise<void> {
    await initializeSqliteSchema({
      execute: (query, bindValues) => this.execute(query, bindValues),
      select: (query, bindValues) => this.select(query, bindValues)
    });
  }

  async runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.db.executeTransaction) {
      throw new Error("SQLite transaction executor is unavailable.");
    }

    if (this.transactionStatements) {
      throw new Error("Nested repository transactions are not supported.");
    }

    this.transactionStatements = [];

    try {
      const result = await fn();
      const statements = this.transactionStatements;
      this.transactionStatements = undefined;
      await retryDatabaseLock(() => this.db.executeTransaction?.(statements) ?? Promise.resolve());
      return result;
    } catch (error) {
      this.transactionStatements = undefined;
      throw error;
    }
  }

  async findSourceImportByHash(fileHash: string): Promise<SourceImportStats | undefined> {
    const rows = await this.select<SourceImportStatsRow>(
      `
      SELECT
        si.id,
        si.source,
        si.file_hash AS fileHash,
        si.status,
        COUNT(DISTINCT c.id) AS conversationCount,
        COUNT(DISTINCT m.id) AS messageCount,
        COUNT(DISTINCT ch.id) AS chunkCount
      FROM source_imports si
      LEFT JOIN conversations c ON c.source_import_id = si.id
      LEFT JOIN messages m ON m.conversation_id = c.id
      LEFT JOIN chunks ch ON ch.conversation_id = c.id
      WHERE si.file_hash = ?
      GROUP BY si.id
      LIMIT 1
    `,
      [fileHash]
    );

    return rows[0] ? mapSourceImportStats(rows[0]) : undefined;
  }

  async createSourceImport(record: SourceImportRecord): Promise<void> {
    await this.execute(
      `
      INSERT INTO source_imports (
        id, source, file_name, file_hash, raw_file_path, raw_content, parser_version, status, error_message, imported_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        record.id,
        record.source,
        record.fileName ?? null,
        record.fileHash,
        record.rawFilePath ?? null,
        record.rawContent ?? null,
        record.parserVersion ?? null,
        record.status,
        record.errorMessage ?? null,
        record.importedAt
      ]
    );
  }

  async updateSourceImportStatus(id: string, status: SourceImportStatus, errorMessage?: string): Promise<void> {
    await this.execute("UPDATE source_imports SET status = ?, error_message = ? WHERE id = ?", [
      status,
      errorMessage ?? null,
      id
    ]);
  }

  async deleteSourceImport(id: string): Promise<void> {
    await this.execute(
      `
      DELETE FROM chunks_fts
      WHERE conversation_id IN (
        SELECT id FROM conversations WHERE source_import_id = ?
      )
    `,
      [id]
    );
    await this.execute("DELETE FROM processing_jobs WHERE target_id = ?", [id]);
    await this.execute("DELETE FROM source_imports WHERE id = ?", [id]);
  }

  async saveConversation(record: ConversationRecordInput): Promise<void> {
    await this.execute(
      `
      INSERT INTO conversations (
        id, source_import_id, source, external_id, title, created_at, updated_at, message_count, imported_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        record.id,
        record.sourceImportId,
        record.source,
        record.externalId ?? null,
        record.title,
        record.createdAt ?? null,
        record.updatedAt ?? null,
        record.messageCount,
        record.importedAt
      ]
    );
  }

  async saveMessages(records: MessageRecordInput[]): Promise<void> {
    for (const record of records) {
      await this.execute(
        `
        INSERT INTO messages (
          id, conversation_id, role, content, order_index, created_at, token_count, content_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          record.id,
          record.conversationId,
          record.role,
          record.content,
          record.orderIndex,
          record.createdAt ?? null,
          record.tokenCount ?? null,
          record.contentHash
        ]
      );
      await this.execute("DELETE FROM chunks_fts WHERE chunk_id = ?", [record.id]);
      await this.execute(
        `
        INSERT INTO chunks_fts (chunk_id, conversation_id, message_id, conversation_title, role, text)
        SELECT
          ch.id,
          ch.conversation_id,
          COALESCE(ch.message_id, ''),
          COALESCE(c.title, 'Untitled conversation'),
          COALESCE(m.role, 'unknown'),
          ch.text
        FROM chunks ch
        JOIN conversations c ON c.id = ch.conversation_id
        LEFT JOIN messages m ON m.id = ch.message_id
        WHERE ch.id = ?
      `,
        [record.id]
      );
    }
  }

  async saveChunks(records: ChunkRecordInput[]): Promise<void> {
    for (const record of records) {
      await this.execute(
        `
        INSERT INTO chunks (
          id, conversation_id, message_id, chunk_index, text, token_count, content_hash,
          start_message_order, end_message_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          record.id,
          record.conversationId,
          record.messageId ?? null,
          record.chunkIndex,
          record.text,
          record.tokenCount,
          record.contentHash,
          record.startMessageOrder ?? null,
          record.endMessageOrder ?? null,
          record.createdAt
        ]
      );
    }
  }

  async createProcessingJob(record: ProcessingJobInput): Promise<void> {
    await this.execute(
      `
      INSERT INTO processing_jobs (
        id, job_type, target_type, target_id, status, input_json, output_json,
        error_message, created_at, started_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        record.id,
        record.jobType,
        record.targetType,
        record.targetId,
        record.status,
        record.inputJson ?? null,
        record.outputJson ?? null,
        record.errorMessage ?? null,
        record.createdAt,
        record.startedAt ?? null,
        record.completedAt ?? null
      ]
    );
  }

  async getArchiveStats(): Promise<ArchiveStats> {
    const [overviewRows, sourceRows, roleRows, topConversations, recentImports, dataQualityRows] =
      await Promise.all([
        this.select<ArchiveOverviewRow>(
          `
          SELECT
            (SELECT COUNT(*) FROM source_imports WHERE status = 'imported') AS importCount,
            (SELECT COUNT(*)
             FROM conversations c
             JOIN source_imports si ON si.id = c.source_import_id
             WHERE si.status = 'imported') AS conversationCount,
            (SELECT COUNT(*)
             FROM messages m
             JOIN conversations c ON c.id = m.conversation_id
             JOIN source_imports si ON si.id = c.source_import_id
             WHERE si.status = 'imported') AS messageCount,
            (SELECT COUNT(*)
             FROM chunks ch
             JOIN conversations c ON c.id = ch.conversation_id
             JOIN source_imports si ON si.id = c.source_import_id
             WHERE si.status = 'imported') AS chunkCount,
            (SELECT COUNT(*)
             FROM conversations c
             JOIN source_imports si ON si.id = c.source_import_id
             WHERE si.status = 'imported' AND c.is_favorite = 1) AS favoriteConversationCount
        `
        ),
        this.select<SourceBreakdownRow>(
          `
          SELECT c.source, COUNT(*) AS conversationCount
          FROM conversations c
          JOIN source_imports si ON si.id = c.source_import_id
          WHERE si.status = 'imported'
          GROUP BY c.source
          ORDER BY conversationCount DESC, c.source ASC
        `
        ),
        this.select<MessageRoleCountRow>(
          `
          SELECT
            CASE WHEN m.role IN ('user', 'assistant') THEN m.role ELSE 'other' END AS role,
            COUNT(*) AS messageCount
          FROM messages m
          JOIN conversations c ON c.id = m.conversation_id
          JOIN source_imports si ON si.id = c.source_import_id
          WHERE si.status = 'imported'
          GROUP BY CASE WHEN m.role IN ('user', 'assistant') THEN m.role ELSE 'other' END
          ORDER BY messageCount DESC, role ASC
        `
        ),
        this.select<TopConversationRow>(
          `
          SELECT
            c.id,
            COALESCE(NULLIF(TRIM(c.title), ''), 'Untitled') AS title,
            c.source AS sourceType,
            COUNT(m.id) AS messageCount
          FROM conversations c
          JOIN source_imports si ON si.id = c.source_import_id
          LEFT JOIN messages m ON m.conversation_id = c.id
          WHERE si.status = 'imported'
          GROUP BY c.id, c.title, c.source
          ORDER BY messageCount DESC, COALESCE(c.updated_at, c.created_at, c.imported_at) DESC, c.id DESC
          LIMIT 10
        `
        ),
        this.listImports(),
        this.select<DataQualityRow>(
          `
          SELECT
            (SELECT COUNT(*)
             FROM (
               SELECT c.id
               FROM conversations c
               JOIN source_imports si ON si.id = c.source_import_id
               LEFT JOIN messages m ON m.conversation_id = c.id
               WHERE si.status = 'imported'
               GROUP BY c.id
               HAVING COUNT(m.id) = 0
             )) AS emptyConversationCount,
            (SELECT COUNT(*)
             FROM (
               SELECT si.id
               FROM source_imports si
               LEFT JOIN conversations c ON c.source_import_id = si.id
               WHERE si.status = 'imported'
               GROUP BY si.id
               HAVING COUNT(c.id) = 0
             )) AS emptyImportCount,
            (SELECT COUNT(*)
             FROM (
               SELECT si.id
               FROM source_imports si
               LEFT JOIN conversations c ON c.source_import_id = si.id
               LEFT JOIN messages m ON m.conversation_id = c.id
               WHERE si.status = 'imported'
               GROUP BY si.id
               HAVING COUNT(m.id) = 0
             )) AS zeroMessageImportCount,
            (SELECT COUNT(*)
             FROM (
               SELECT c.id
               FROM conversations c
               JOIN source_imports si ON si.id = c.source_import_id
               LEFT JOIN messages m ON m.conversation_id = c.id AND LENGTH(TRIM(m.content)) > 0
               WHERE si.status = 'imported'
               GROUP BY c.id
               HAVING COUNT(m.id) = 0
             )) AS noPreviewConversationCount,
            (SELECT COUNT(*)
             FROM conversations c
             JOIN source_imports si ON si.id = c.source_import_id
             WHERE si.status = 'imported'
               AND (c.title IS NULL OR TRIM(c.title) = '' OR TRIM(c.title) = 'Untitled conversation')) AS untitledConversationCount,
            (SELECT COUNT(*)
             FROM source_imports si
             WHERE si.status = 'imported'
               AND (si.file_hash IS NULL OR TRIM(si.file_hash) = '' OR si.source NOT IN ('Claude', 'ChatGPT', 'Gemini'))) AS invalidImportRecordCount
        `
        )
      ]);

    const overview = overviewRows[0];
    const dataQuality = dataQualityRows[0];

    return {
      overview: {
        importCount: Number(overview?.importCount ?? 0),
        conversationCount: Number(overview?.conversationCount ?? 0),
        messageCount: Number(overview?.messageCount ?? 0),
        chunkCount: Number(overview?.chunkCount ?? 0),
        favoriteConversationCount: Number(overview?.favoriteConversationCount ?? 0)
      },
      sourceBreakdown: sourceRows.map((row) => ({
        source: row.source,
        conversationCount: Number(row.conversationCount)
      })),
      messagesByRole: roleRows.map((row) => ({
        role: toStatsRole(row.role),
        messageCount: Number(row.messageCount)
      })),
      topConversations: topConversations.map((row) => ({
        id: row.id,
        title: row.title,
        sourceType: row.sourceType,
        messageCount: Number(row.messageCount)
      })),
      recentImports: recentImports.slice(0, 10),
      dataQuality: {
        emptyConversationCount: Number(dataQuality?.emptyConversationCount ?? 0),
        emptyImportCount: Number(dataQuality?.emptyImportCount ?? 0),
        zeroMessageImportCount: Number(dataQuality?.zeroMessageImportCount ?? 0),
        noPreviewConversationCount: Number(dataQuality?.noPreviewConversationCount ?? 0),
        untitledConversationCount: Number(dataQuality?.untitledConversationCount ?? 0),
        invalidImportRecordCount: Number(dataQuality?.invalidImportRecordCount ?? 0)
      }
    };
  }

  async getMlTopicSnapshot(): Promise<MlTopicSnapshot> {
    const [totalRows, predictionRows] = await Promise.all([
      this.select<{ conversationCount: number }>(
        `
        SELECT COUNT(*) AS conversationCount
        FROM conversations c
        JOIN source_imports si ON si.id = c.source_import_id
        WHERE si.status = 'imported'
      `
      ),
      this.select<MlTopicPredictionRow>(
        `
        SELECT
          c.id AS conversationId,
          COALESCE(c.title, 'Untitled conversation') AS title,
          p.predicted_label AS predictedLabel,
          p.confidence,
          p.model_name AS modelName,
          p.predicted_at AS predictedAt
        FROM ml_topic_predictions p
        JOIN conversations c ON c.id = p.conversation_id
        JOIN source_imports si ON si.id = c.source_import_id
        WHERE si.status = 'imported'
        ORDER BY p.predicted_label ASC, p.confidence DESC, c.title ASC
      `
      )
    ]);

    const predictions = predictionRows.map((row) => ({
      conversationId: row.conversationId,
      title: row.title,
      predictedLabel: row.predictedLabel,
      confidence: Number(row.confidence),
      modelName: row.modelName,
      predictedAt: row.predictedAt
    }));
    const grouped = new Map<string, { count: number; confidenceTotal: number }>();
    for (const prediction of predictions) {
      const current = grouped.get(prediction.predictedLabel) ?? { count: 0, confidenceTotal: 0 };
      current.count += 1;
      current.confidenceTotal += prediction.confidence;
      grouped.set(prediction.predictedLabel, current);
    }

    const predictionDates = predictions.map((prediction) => prediction.predictedAt).sort();

    return {
      predictions,
      labelCounts: [...grouped.entries()]
        .map(([label, value]) => ({
          label,
          count: value.count,
          averageConfidence: value.count > 0 ? value.confidenceTotal / value.count : 0
        }))
        .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label)),
      predictedConversationCount: predictions.length,
      totalConversationCount: Number(totalRows[0]?.conversationCount ?? 0),
      modelName: predictions[0]?.modelName,
      lastPredictedAt: predictionDates[predictionDates.length - 1]
    };
  }

  async listImports(): Promise<ImportSummary[]> {
    const rows = await this.select<ImportSummaryRow>(
      `
      SELECT
        si.id,
        si.source,
        COALESCE(si.file_name, 'Unknown file') AS filename,
        si.imported_at AS importedAt,
        COUNT(DISTINCT c.id) AS conversationCount,
        COUNT(DISTINCT m.id) AS messageCount,
        COUNT(DISTINCT ch.id) AS chunkCount
      FROM source_imports si
      LEFT JOIN conversations c ON c.source_import_id = si.id
      LEFT JOIN messages m ON m.conversation_id = c.id
      LEFT JOIN chunks ch ON ch.conversation_id = c.id
      WHERE si.status = 'imported'
      GROUP BY si.id, si.source, si.file_name, si.imported_at
      ORDER BY si.imported_at DESC, si.id DESC
    `
    );

    return rows.map(mapImportSummary);
  }

  async getImportDetails(importId: string): Promise<ImportSummary | undefined> {
    const rows = await this.select<ImportSummaryRow>(
      `
      SELECT
        si.id,
        si.source,
        COALESCE(si.file_name, 'Unknown file') AS filename,
        si.imported_at AS importedAt,
        COUNT(DISTINCT c.id) AS conversationCount,
        COUNT(DISTINCT m.id) AS messageCount,
        COUNT(DISTINCT ch.id) AS chunkCount
      FROM source_imports si
      LEFT JOIN conversations c ON c.source_import_id = si.id
      LEFT JOIN messages m ON m.conversation_id = c.id
      LEFT JOIN chunks ch ON ch.conversation_id = c.id
      WHERE si.id = ?
        AND si.status = 'imported'
      GROUP BY si.id, si.source, si.file_name, si.imported_at
      LIMIT 1
    `,
      [importId]
    );

    return rows[0] ? mapImportSummary(rows[0]) : undefined;
  }

  async deleteImport(importId: string): Promise<void> {
    await this.runInTransaction(async () => {
      const conversationRows = await this.select<{ id: string }>(
        "SELECT id FROM conversations WHERE source_import_id = ?",
        [importId]
      );
      const conversationIds = conversationRows.map((row) => row.id);
      const messageIds = await this.selectChildIds("messages", "conversation_id", conversationIds);
      const chunkIds = await this.selectChildIds("chunks", "conversation_id", conversationIds);

      await this.deleteProcessingJobsForTargets("source_import", [importId]);
      await this.deleteProcessingJobsForTargets("conversation", conversationIds);
      await this.deleteProcessingJobsForTargets("message", messageIds);
      await this.deleteProcessingJobsForTargets("chunk", chunkIds);
      await this.deleteEmbeddingsForChunks(chunkIds);
      await this.deleteChunkFtsRows(chunkIds);
      await this.execute("DELETE FROM source_imports WHERE id = ?", [importId]);
    });
  }

  async listConversations(): Promise<ConversationSummary[]> {
    const rows = await this.select<ConversationSummaryRow>(
      `
      SELECT
        c.id,
        c.source AS sourceType,
        COALESCE(si.file_name, 'Unknown file') AS filename,
        COALESCE(c.title, 'Untitled conversation') AS title,
        c.created_at AS createdAt,
        c.updated_at AS updatedAt,
        c.message_count AS messageCount,
        c.is_favorite AS isFavorite,
        COALESCE((
          SELECT m.content
          FROM messages m
          WHERE m.conversation_id = c.id AND LENGTH(TRIM(m.content)) > 0
          ORDER BY m.order_index ASC
          LIMIT 1
        ), '') AS preview
      FROM conversations c
      JOIN source_imports si ON si.id = c.source_import_id
      WHERE si.status = 'imported'
      ORDER BY COALESCE(c.updated_at, c.created_at, c.imported_at) DESC, c.id DESC
    `
    );

    return rows.map(mapConversationSummary);
  }

  async getConversationsByImport(importId: string): Promise<ConversationSummary[]> {
    const rows = await this.select<ConversationSummaryRow>(
      `
      SELECT
        c.id,
        c.source AS sourceType,
        COALESCE(si.file_name, 'Unknown file') AS filename,
        COALESCE(c.title, 'Untitled conversation') AS title,
        c.created_at AS createdAt,
        c.updated_at AS updatedAt,
        c.message_count AS messageCount,
        c.is_favorite AS isFavorite,
        COALESCE((
          SELECT m.content
          FROM messages m
          WHERE m.conversation_id = c.id AND LENGTH(TRIM(m.content)) > 0
          ORDER BY m.order_index ASC
          LIMIT 1
        ), '') AS preview
      FROM conversations c
      JOIN source_imports si ON si.id = c.source_import_id
      WHERE si.status = 'imported'
        AND c.source_import_id = ?
      ORDER BY COALESCE(c.updated_at, c.created_at, c.imported_at) DESC, c.id DESC
    `,
      [importId]
    );

    return rows.map(mapConversationSummary);
  }

  async getConversation(id: string): Promise<ConversationDetail | undefined> {
    const rows = await this.select<ConversationDetailRow>(
      `
      SELECT
        c.id,
        c.external_id AS externalId,
        c.source AS sourceType,
        COALESCE(si.file_name, 'Unknown file') AS filename,
        c.imported_at AS importedAt,
        COALESCE(c.title, 'Untitled conversation') AS title,
        c.created_at AS createdAt,
        c.updated_at AS updatedAt,
        c.message_count AS messageCount,
        c.is_favorite AS isFavorite,
        COALESCE((
          SELECT m.content
          FROM messages m
          WHERE m.conversation_id = c.id AND LENGTH(TRIM(m.content)) > 0
          ORDER BY m.order_index ASC
          LIMIT 1
        ), '') AS preview
      FROM conversations c
      JOIN source_imports si ON si.id = c.source_import_id
      WHERE c.id = ? AND si.status = 'imported'
    `,
      [id]
    );

    const row = rows[0];
    if (!row) {
      return undefined;
    }

    const messageRows = await this.select<MessageRow>(
      `
      SELECT id, conversation_id AS conversationId, role, content, created_at AS createdAt, order_index AS orderIndex
      FROM messages
      WHERE conversation_id = ?
      ORDER BY order_index ASC, id ASC
    `,
      [id]
    );

    return {
      ...mapConversationSummary(row),
      externalId: row.externalId ?? undefined,
      importedAt: row.importedAt,
      messages: messageRows.map(mapMessage)
    };
  }

  async toggleConversationFavorite(conversationId: string, isFavorite: boolean): Promise<void> {
    await this.execute("UPDATE conversations SET is_favorite = ? WHERE id = ?", [isFavorite ? 1 : 0, conversationId]);
  }

  async deleteConversation(conversationId: string): Promise<void> {
    await this.runInTransaction(async () => {
      const messageIds = await this.selectChildIds("messages", "conversation_id", [conversationId]);
      const chunkIds = await this.selectChildIds("chunks", "conversation_id", [conversationId]);

      await this.deleteProcessingJobsForTargets("conversation", [conversationId]);
      await this.deleteProcessingJobsForTargets("message", messageIds);
      await this.deleteProcessingJobsForTargets("chunk", chunkIds);
      await this.deleteEmbeddingsForChunks(chunkIds);
      await this.deleteChunkFtsRows(chunkIds);
      await this.execute("DELETE FROM conversations WHERE id = ?", [conversationId]);
    });
  }

  async searchMessages(query: string): Promise<SearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }

    const rows = await this.select<SearchLikeRow>(
      `
      WITH first_messages AS (
        SELECT m.*
        FROM messages m
        WHERE m.id = (
          SELECT first_m.id
          FROM messages first_m
          WHERE first_m.conversation_id = m.conversation_id
          ORDER BY first_m.order_index ASC, first_m.id ASC
          LIMIT 1
        )
      )
      SELECT
        c.id AS conversationId,
        COALESCE(c.title, 'Untitled conversation') AS conversationTitle,
        fm.id AS messageId,
        fm.role,
        'title' AS matchedField,
        fm.created_at AS date,
        fm.content,
        0 AS matchRank,
        COALESCE(fm.created_at, c.updated_at, c.created_at, c.imported_at) AS sortDate
      FROM conversations c
      JOIN source_imports si ON si.id = c.source_import_id
      JOIN first_messages fm ON fm.conversation_id = c.id
      WHERE c.title LIKE ?
        AND si.status = 'imported'

      UNION ALL

      SELECT
        c.id AS conversationId,
        COALESCE(c.title, 'Untitled conversation') AS conversationTitle,
        m.id AS messageId,
        m.role,
        'content' AS matchedField,
        m.created_at AS date,
        m.content,
        1 AS matchRank,
        COALESCE(m.created_at, c.updated_at, c.created_at, c.imported_at) AS sortDate
      FROM messages m
      JOIN conversations c ON c.id = m.conversation_id
      JOIN source_imports si ON si.id = c.source_import_id
      WHERE m.content LIKE ?
        AND si.status = 'imported'
        AND NOT (
          c.title LIKE ?
          AND m.id = (
            SELECT first_m.id
            FROM messages first_m
            WHERE first_m.conversation_id = c.id
            ORDER BY first_m.order_index ASC, first_m.id ASC
            LIMIT 1
          )
        )
      ORDER BY matchRank ASC, sortDate DESC
      LIMIT 50
    `,
      [`%${trimmed}%`, `%${trimmed}%`, `%${trimmed}%`]
    );

    return rows.map((row) => ({
      conversationId: row.conversationId,
      conversationTitle: row.conversationTitle,
      messageId: row.messageId,
      role: toMessageRole(row.role),
      matchedField: toMatchedField(row.matchedField),
      date: row.date ?? undefined,
      snippet: makeMatchedSnippet(row.content, trimmed)
    }));
  }

  async getRagIndexStatus(
    provider: ChunkEmbeddingRecord["provider"],
    model: string,
    answerModel: RagAnswerModel,
    hasApiKey: boolean,
    conversationIds?: string[]
  ): Promise<RagIndexStatus> {
    const scope = scopedConversationClause(conversationIds);
    const rows = await this.select<RagIndexStatusRow>(
      `
      SELECT
        COUNT(ch.id) AS totalChunks,
        COALESCE(SUM(
          CASE
            WHEN ce.chunk_id IS NOT NULL AND ce.content_hash = ch.content_hash THEN 1
            ELSE 0
          END
        ), 0) AS embeddedChunks,
        COALESCE(SUM(
          CASE
            WHEN ce.chunk_id IS NOT NULL AND ce.content_hash != ch.content_hash THEN 1
            ELSE 0
          END
        ), 0) AS staleChunks,
        MAX(ce.embedded_at) AS lastEmbeddedAt
      FROM chunks ch
      JOIN conversations c ON c.id = ch.conversation_id
      JOIN source_imports si ON si.id = c.source_import_id
      LEFT JOIN chunk_embeddings ce ON ce.chunk_id = ch.id AND ce.provider = ? AND ce.model = ?
      WHERE si.status = 'imported'
        ${scope.sql}
    `,
      [provider, model, ...scope.bindValues]
    );
    const row = rows[0];
    const totalChunks = Number(row?.totalChunks ?? 0);
    const embeddedChunks = Number(row?.embeddedChunks ?? 0);
    const staleChunks = Number(row?.staleChunks ?? 0);

    return {
      provider,
      embeddingModel: model,
      answerModel,
      hasApiKey,
      totalChunks,
      embeddedChunks,
      missingChunks: totalChunks - embeddedChunks - staleChunks,
      staleChunks,
      ready: hasApiKey && totalChunks > 0 && totalChunks - embeddedChunks - staleChunks === 0 && staleChunks === 0,
      lastEmbeddedAt: row?.lastEmbeddedAt ?? undefined
    };
  }

  async listChunksNeedingEmbedding(
    provider: ChunkEmbeddingRecord["provider"],
    model: string,
    limit: number,
    conversationIds?: string[]
  ): Promise<RagChunkForEmbedding[]> {
    const scope = scopedConversationClause(conversationIds);
    const rows = await this.select<RagChunkRow>(
      `
      SELECT
        ch.id,
        ch.conversation_id AS conversationId,
        ch.message_id AS messageId,
        ch.text,
        ch.token_count AS tokenCount,
        ch.content_hash AS contentHash
      FROM chunks ch
      JOIN conversations c ON c.id = ch.conversation_id
      JOIN source_imports si ON si.id = c.source_import_id
      LEFT JOIN chunk_embeddings ce ON ce.chunk_id = ch.id AND ce.provider = ? AND ce.model = ?
      WHERE si.status = 'imported'
        ${scope.sql}
        AND (ce.chunk_id IS NULL OR ce.content_hash != ch.content_hash)
      ORDER BY c.imported_at ASC, ch.conversation_id ASC, ch.chunk_index ASC
      LIMIT ?
    `,
      [provider, model, ...scope.bindValues, limit]
    );

    return rows.map(mapRagChunk);
  }

  async saveChunkEmbeddings(records: ChunkEmbeddingRecord[]): Promise<void> {
    for (const record of records) {
      await this.execute(
        `
        INSERT INTO chunk_embeddings (
          chunk_id, provider, model, dimensions, vector_json, content_hash, embedded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(chunk_id) DO UPDATE SET
          provider = excluded.provider,
          model = excluded.model,
          dimensions = excluded.dimensions,
          vector_json = excluded.vector_json,
          content_hash = excluded.content_hash,
          embedded_at = excluded.embedded_at
      `,
        [
          record.chunkId,
          record.provider,
          record.model,
          record.dimensions,
          JSON.stringify(record.vector),
          record.contentHash,
          record.embeddedAt
        ]
      );
    }
  }

  async listEmbeddedChunks(provider: ChunkEmbeddingRecord["provider"], model: string): Promise<RagEmbeddedChunk[]> {
    const rows = await this.select<RagEmbeddedChunkRow>(
      `
      SELECT
        ch.id,
        ch.conversation_id AS conversationId,
        ch.message_id AS messageId,
        ch.text,
        ch.token_count AS tokenCount,
        ch.content_hash AS contentHash,
        COALESCE(c.title, 'Untitled conversation') AS conversationTitle,
        COALESCE(m.role, 'unknown') AS role,
        COALESCE(m.created_at, c.updated_at, c.created_at, c.imported_at) AS date,
        ce.vector_json AS vectorJson,
        ce.dimensions,
        ce.embedded_at AS embeddedAt
      FROM chunk_embeddings ce
      JOIN chunks ch ON ch.id = ce.chunk_id
      JOIN conversations c ON c.id = ch.conversation_id
      JOIN source_imports si ON si.id = c.source_import_id
      LEFT JOIN messages m ON m.id = ch.message_id
      WHERE si.status = 'imported'
        AND ce.provider = ?
        AND ce.model = ?
        AND ce.content_hash = ch.content_hash
      ORDER BY c.imported_at DESC, ch.conversation_id ASC, ch.chunk_index ASC
    `,
      [provider, model]
    );

    return rows.flatMap(mapRagEmbeddedChunk);
  }

  async searchChunksByKeyword(query: string, limit: number): Promise<RagKeywordChunkHit[]> {
    const ftsQuery = toFtsQuery(query);
    if (!ftsQuery) {
      return [];
    }

    const rows = await this.select<RagKeywordChunkHitRow>(
      `
      SELECT
        ch.id,
        ch.conversation_id AS conversationId,
        ch.message_id AS messageId,
        ch.text,
        ch.token_count AS tokenCount,
        ch.content_hash AS contentHash,
        COALESCE(c.title, 'Untitled conversation') AS conversationTitle,
        COALESCE(m.role, 'unknown') AS role,
        COALESCE(m.created_at, c.updated_at, c.created_at, c.imported_at) AS date,
        bm25(chunks_fts) AS keywordRank
      FROM chunks_fts
      JOIN chunks ch ON ch.id = chunks_fts.chunk_id
      JOIN conversations c ON c.id = ch.conversation_id
      JOIN source_imports si ON si.id = c.source_import_id
      LEFT JOIN messages m ON m.id = ch.message_id
      WHERE chunks_fts MATCH ?
        AND si.status = 'imported'
      ORDER BY keywordRank ASC, c.imported_at DESC, ch.conversation_id ASC, ch.chunk_index ASC
      LIMIT ?
    `,
      [ftsQuery, limit]
    );

    return rows.map(mapRagKeywordChunkHit);
  }

  async getChunkerVersion(): Promise<string | undefined> {
    const rows = await this.select<{ value: string }>(
      "SELECT value FROM app_metadata WHERE key = 'chunker_version' LIMIT 1"
    );
    return rows[0]?.value;
  }

  async listConversationsForRechunk(): Promise<RechunkConversation[]> {
    const conversationRows = await this.select<RechunkConversationRow>(
      `
      SELECT
        c.id,
        COALESCE(c.title, 'Untitled conversation') AS title,
        c.imported_at AS importedAt
      FROM conversations c
      JOIN source_imports si ON si.id = c.source_import_id
      WHERE si.status = 'imported'
      ORDER BY c.imported_at ASC, c.id ASC
    `
    );

    const conversations: RechunkConversation[] = [];
    for (const conversation of conversationRows) {
      const messageRows = await this.select<MessageRow>(
        `
        SELECT id, conversation_id AS conversationId, role, content, created_at AS createdAt, order_index AS orderIndex
        FROM messages
        WHERE conversation_id = ?
        ORDER BY order_index ASC, id ASC
      `,
        [conversation.id]
      );

      conversations.push({
        id: conversation.id,
        title: conversation.title,
        importedAt: conversation.importedAt,
        messages: messageRows.map((message) => ({
          id: message.id,
          role: toMessageRole(message.role),
          content: message.content,
          orderIndex: Number(message.orderIndex)
        }))
      });
    }

    return conversations;
  }

  async replaceAllChunks(records: ChunkRecordInput[], chunkerVersion: string): Promise<void> {
    await this.runInTransaction(async () => {
      await this.execute("DELETE FROM processing_jobs WHERE target_type = 'chunk'");
      await this.execute("DELETE FROM graph_label_cache");
      await this.execute("DELETE FROM chunk_embeddings");
      await this.execute("DELETE FROM chunks_fts");
      await this.execute("DELETE FROM chunks");
      await this.saveChunks(records);
      await this.execute(
        `
        INSERT INTO app_metadata (key, value, updated_at)
        VALUES ('chunker_version', ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at
      `,
        [chunkerVersion, new Date().toISOString()]
      );
    });
  }

  async getConversationGraphLabels(
    fingerprint: string,
    provider: ChunkEmbeddingRecord["provider"],
    model: ConversationGraphLabel["model"]
  ): Promise<ConversationGraphLabel[]> {
    const rows = await this.select<ConversationGraphLabelRow>(
      `
      SELECT
        fingerprint,
        provider,
        model,
        community_id AS communityId,
        label,
        summary,
        generated_at AS generatedAt
      FROM graph_label_cache
      WHERE fingerprint = ?
        AND provider = ?
        AND model = ?
      ORDER BY community_id ASC
    `,
      [fingerprint, provider, model]
    );

    return rows.map(mapConversationGraphLabel);
  }

  async saveConversationGraphLabels(records: ConversationGraphLabel[]): Promise<void> {
    for (const record of records) {
      await this.execute(
        `
        INSERT INTO graph_label_cache (
          fingerprint, provider, model, community_id, label, summary, generated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(fingerprint, provider, model, community_id) DO UPDATE SET
          label = excluded.label,
          summary = excluded.summary,
          generated_at = excluded.generated_at
      `,
        [
          record.fingerprint,
          record.provider,
          record.model,
          record.communityId,
          record.label,
          record.summary,
          record.generatedAt
        ]
      );
    }
  }

  private async execute(
    query: string,
    bindValues?: unknown[]
  ): Promise<{ lastInsertId?: number; rowsAffected?: number }> {
    if (this.transactionStatements) {
      this.transactionStatements.push({
        query,
        bindValues: bindValues ?? []
      });
      return {};
    }

    return retryDatabaseLock(() => this.db.execute(query, bindValues));
  }

  private async select<T>(query: string, bindValues?: unknown[]): Promise<T[]> {
    return retryDatabaseLock(() => this.db.select<T>(query, bindValues));
  }

  private async selectChildIds(tableName: "messages" | "chunks", parentColumn: string, parentIds: string[]): Promise<string[]> {
    if (parentIds.length === 0) {
      return [];
    }

    const placeholders = parentIds.map(() => "?").join(", ");
    const rows = await this.select<{ id: string }>(
      `SELECT id FROM ${tableName} WHERE ${parentColumn} IN (${placeholders})`,
      parentIds
    );
    return rows.map((row) => row.id);
  }

  private async deleteProcessingJobsForTargets(targetType: string, targetIds: string[]): Promise<void> {
    if (targetIds.length === 0) {
      return;
    }

    const placeholders = targetIds.map(() => "?").join(", ");
    await this.execute(
      `DELETE FROM processing_jobs WHERE target_type = ? AND target_id IN (${placeholders})`,
      [targetType, ...targetIds]
    );
  }

  private async deleteEmbeddingsForChunks(chunkIds: string[]): Promise<void> {
    if (chunkIds.length === 0) {
      return;
    }

    const placeholders = chunkIds.map(() => "?").join(", ");
    await this.execute(`DELETE FROM chunk_embeddings WHERE chunk_id IN (${placeholders})`, chunkIds);
  }

  private async deleteChunkFtsRows(chunkIds: string[]): Promise<void> {
    if (chunkIds.length === 0) {
      return;
    }

    const placeholders = chunkIds.map(() => "?").join(", ");
    await this.execute(`DELETE FROM chunks_fts WHERE chunk_id IN (${placeholders})`, chunkIds);
  }
}

type SourceImportStatsRow = {
  id: string;
  source: string;
  fileHash: string;
  status: string;
  conversationCount: number;
  messageCount: number;
  chunkCount: number;
};

type ImportSummaryRow = {
  id: string;
  source: string;
  filename: string;
  importedAt: string;
  conversationCount: number;
  messageCount: number;
  chunkCount: number;
};

type ArchiveOverviewRow = {
  importCount: number;
  conversationCount: number;
  messageCount: number;
  chunkCount: number;
  favoriteConversationCount: number;
};

type SourceBreakdownRow = {
  source: string;
  conversationCount: number;
};

type MessageRoleCountRow = {
  role: string;
  messageCount: number;
};

type TopConversationRow = {
  id: string;
  title: string;
  sourceType: string;
  messageCount: number;
};

type DataQualityRow = {
  emptyConversationCount: number;
  emptyImportCount: number;
  zeroMessageImportCount: number;
  noPreviewConversationCount: number;
  untitledConversationCount: number;
  invalidImportRecordCount: number;
};

type MlTopicPredictionRow = {
  conversationId: string;
  title: string;
  predictedLabel: string;
  confidence: number;
  modelName: string;
  predictedAt: string;
};

type RagIndexStatusRow = {
  totalChunks: number;
  embeddedChunks: number;
  staleChunks: number;
  lastEmbeddedAt?: string | null;
};

type RagChunkRow = {
  id: string;
  conversationId: string;
  messageId?: string | null;
  text: string;
  tokenCount?: number | null;
  contentHash: string;
};

type RagEmbeddedChunkRow = RagChunkRow & {
  conversationTitle: string;
  role: string;
  date?: string | null;
  vectorJson: string;
  dimensions: number;
  embeddedAt: string;
};

type RagKeywordChunkHitRow = RagChunkRow & {
  conversationTitle: string;
  role: string;
  date?: string | null;
  keywordRank: number;
};

type RechunkConversationRow = {
  id: string;
  title: string;
  importedAt: string;
};

type ConversationGraphLabelRow = {
  fingerprint: string;
  provider: string;
  model: string;
  communityId: string;
  label: string;
  summary: string;
  generatedAt: string;
};

type ConversationSummaryRow = {
  id: string;
  sourceType: string;
  filename: string;
  title: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  messageCount: number;
  isFavorite: number;
  preview: string;
};

type ConversationDetailRow = ConversationSummaryRow & {
  externalId?: string | null;
  importedAt: string;
};

type MessageRow = {
  id: string;
  conversationId: string;
  role: string;
  content: string;
  createdAt?: string | null;
  orderIndex: number;
};

type SearchLikeRow = {
  conversationId: string;
  conversationTitle: string;
  messageId: string;
  role: string;
  matchedField: string;
  date?: string | null;
  content: string;
};

function mapSourceImportStats(row: SourceImportStatsRow): SourceImportStats {
  return {
    id: row.id,
    source: row.source === "Claude" || row.source === "ChatGPT" || row.source === "Gemini" ? row.source : "Claude",
    fileHash: row.fileHash,
    status: row.status === "imported" || row.status === "failed" || row.status === "skipped" ? row.status : "importing",
    conversationCount: Number(row.conversationCount),
    messageCount: Number(row.messageCount),
    chunkCount: Number(row.chunkCount)
  };
}

function mapImportSummary(row: ImportSummaryRow): ImportSummary {
  return {
    id: row.id,
    source: toChatSource(row.source),
    filename: row.filename,
    importedAt: row.importedAt,
    conversationCount: Number(row.conversationCount),
    messageCount: Number(row.messageCount),
    chunkCount: Number(row.chunkCount)
  };
}

function mapConversationSummary(row: ConversationSummaryRow): ConversationSummary {
  return {
    id: row.id,
    sourceType: row.sourceType,
    filename: row.filename,
    title: row.title,
    createdAt: row.createdAt ?? undefined,
    updatedAt: row.updatedAt ?? undefined,
    messageCount: Number(row.messageCount),
    isFavorite: Number(row.isFavorite) === 1,
    preview: createPreview(row.preview)
  };
}

function mapMessage(row: MessageRow): StoredMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: toMessageRole(row.role),
    content: row.content,
    createdAt: row.createdAt ?? undefined,
    orderIndex: Number(row.orderIndex)
  };
}

function mapRagChunk(row: RagChunkRow): RagChunkForEmbedding {
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId ?? undefined,
    text: row.text,
    tokenCount: row.tokenCount === null || row.tokenCount === undefined ? undefined : Number(row.tokenCount),
    contentHash: row.contentHash
  };
}

function scopedConversationClause(conversationIds?: string[]): { sql: string; bindValues: string[] } {
  if (conversationIds === undefined) {
    return { sql: "", bindValues: [] };
  }

  const ids = [...new Set(conversationIds)];
  if (ids.length === 0) {
    return { sql: "AND 1 = 0", bindValues: [] };
  }

  return {
    sql: `AND ch.conversation_id IN (${ids.map(() => "?").join(", ")})`,
    bindValues: ids
  };
}

function mapRagEmbeddedChunk(row: RagEmbeddedChunkRow): RagEmbeddedChunk[] {
  try {
    const vector = JSON.parse(row.vectorJson);
    if (!Array.isArray(vector) || !vector.every((value) => typeof value === "number")) {
      return [];
    }

    return [
      {
        ...mapRagChunk(row),
        conversationTitle: row.conversationTitle,
        role: toMessageRole(row.role),
        date: row.date ?? undefined,
        vector,
        dimensions: Number(row.dimensions),
        embeddedAt: row.embeddedAt
      }
    ];
  } catch {
    return [];
  }
}

function mapRagKeywordChunkHit(row: RagKeywordChunkHitRow): RagKeywordChunkHit {
  return {
    ...mapRagChunk(row),
    conversationTitle: row.conversationTitle,
    role: toMessageRole(row.role),
    date: row.date ?? undefined,
    keywordRank: Number(row.keywordRank)
  };
}

function mapConversationGraphLabel(row: ConversationGraphLabelRow): ConversationGraphLabel {
  return {
    fingerprint: row.fingerprint,
    provider: row.provider === "Mock" ? "Mock" : "Gemini",
    model: row.model === "gemini-2.5-flash" ? "gemini-2.5-flash" : "gemini-3.1-flash-lite",
    communityId: row.communityId,
    label: row.label,
    summary: row.summary,
    generatedAt: row.generatedAt
  };
}

function toMessageRole(value: string): MessageRole {
  if (value === "user" || value === "assistant" || value === "system" || value === "tool") {
    return value;
  }

  return "unknown";
}

function toChatSource(value: string): ImportSummary["source"] {
  return value === "ChatGPT" || value === "Gemini" ? value : "Claude";
}

function toMatchedField(value: string): SearchResult["matchedField"] {
  return value === "title" ? "title" : "content";
}

function toStatsRole(value: string): ArchiveStats["messagesByRole"][number]["role"] {
  return value === "user" || value === "assistant" ? value : "other";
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

function toFtsQuery(query: string): string {
  const terms = query
    .toLowerCase()
    .match(/[\p{L}\p{N}_]+/gu)
    ?.filter((term) => term.length > 1) ?? [];

  return [...new Set(terms)].map((term) => `${term}*`).join(" OR ");
}

async function retryDatabaseLock<T>(operation: () => Promise<T>, maxAttempts = 8): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (!isDatabaseLocked(error) || attempt === maxAttempts - 1) {
        throw error;
      }

      await sleep(Math.min(150 * 2 ** attempt, 1500));
    }
  }

  throw lastError;
}

function isDatabaseLocked(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes("database is locked") || message.includes("code: 5");
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}
