import { createId } from "../utils/hash";
import type { ProcessingJobInput } from "../db/types";

export function createCompletedChunkingJob(input: {
  sourceImportId: string;
  conversationCount: number;
  messageCount: number;
  chunkCount: number;
  createdAt: string;
}): ProcessingJobInput {
  return {
    id: createId("job", [input.sourceImportId, "chunk_import"]),
    jobType: "chunk_import",
    targetType: "source_import",
    targetId: input.sourceImportId,
    status: "completed",
    inputJson: JSON.stringify({
      conversationCount: input.conversationCount,
      messageCount: input.messageCount
    }),
    outputJson: JSON.stringify({
      chunkCount: input.chunkCount
    }),
    createdAt: input.createdAt,
    startedAt: input.createdAt,
    completedAt: input.createdAt
  };
}
