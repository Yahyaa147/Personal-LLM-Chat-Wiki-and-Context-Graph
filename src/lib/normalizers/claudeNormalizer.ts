import type { ClaudeParseResult, NormalizedConversation } from "../types";

export function normalizeClaudeParseResult(result: ClaudeParseResult): NormalizedConversation[] {
  return result.conversations.map((conversation) => ({
    ...conversation,
    source: "Claude",
    messages: conversation.messages.map((message, orderIndex) => ({
      ...message,
      orderIndex
    }))
  }));
}
