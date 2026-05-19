import type { ClaudeParseResult, ImportPreview, MessageRole, ParsedConversation } from "../types";

type UnknownRecord = Record<string, unknown>;
type SkipReason = "not-object" | "missing-id" | "missing-messages" | "empty-messages";

export const CLAUDE_PARSER_VERSION = "claude-json-v1";
export const CLAUDE_CONVERSATIONS_EXPORT_ERROR =
  "This file doesn't look like a Claude conversations export. Please select conversations.json from your Claude export.";
export const CLAUDE_USERS_EXPORT_ERROR =
  "This appears to be a Claude users.json metadata file, not a conversations export. Please select conversations.json instead.";
export const CLAUDE_NO_VALID_CONVERSATIONS_ERROR = "No valid conversations were found in this file.";

export class ClaudeParserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeParserError";
  }
}

export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown JSON parse error";
    throw new ClaudeParserError(`The selected file is not valid JSON. ${detail}`);
  }
}

export function parseClaudeExport(root: unknown): ClaudeParseResult {
  const topLevelKeys = getTopLevelKeys(root);

  if (looksLikeClaudeUsersMetadata(root)) {
    throw new ClaudeParserError(CLAUDE_USERS_EXPORT_ERROR);
  }

  const candidates = findConversationCandidates(root);

  if (!candidates) {
    throw new ClaudeParserError(CLAUDE_CONVERSATIONS_EXPORT_ERROR);
  }

  if (candidates.length === 0) {
    throw new ClaudeParserError(CLAUDE_NO_VALID_CONVERSATIONS_ERROR);
  }

  const skipCounts = new Map<SkipReason, number>();
  const conversations = candidates
    .map((candidate, index) => parseConversation(candidate, index, skipCounts))
    .filter((conversation): conversation is ParsedConversation => conversation !== undefined);

  if (conversations.length === 0) {
    throw new ClaudeParserError(CLAUDE_NO_VALID_CONVERSATIONS_ERROR);
  }

  const skippedConversationReasons = formatSkipReasons(skipCounts);

  return {
    conversations,
    topLevelKeys,
    detectedMessageFields: detectMessageFields(candidates),
    warnings: skippedConversationReasons,
    skippedConversationCount: totalSkipped(skipCounts),
    skippedConversationReasons,
    parserVersion: CLAUDE_PARSER_VERSION
  };
}

export function buildImportPreview(result: ClaudeParseResult): ImportPreview {
  const firstConversation = result.conversations[0];

  return {
    topLevelKeys: result.topLevelKeys,
    detectedConversationCount: result.conversations.length,
    firstConversation: firstConversation
      ? {
          title: firstConversation.title,
          externalId: firstConversation.externalId,
          messageCount: firstConversation.messages.length,
          preview: createPreview(firstConversation.messages.map((message) => message.content).join("\n"))
        }
      : undefined,
    detectedMessageFields: result.detectedMessageFields,
    warnings: result.warnings
  };
}

export function canParseClaudeExport(root: unknown): boolean {
  if (looksLikeClaudeUsersMetadata(root)) {
    return false;
  }

  const candidates = findConversationCandidates(root);
  return Boolean(candidates?.some(isConversationShapedCandidate));
}

function parseConversation(
  candidate: unknown,
  index: number,
  skipCounts: Map<SkipReason, number>
): ParsedConversation | undefined {
  if (!isRecord(candidate)) {
    addSkip(skipCounts, "not-object");
    return undefined;
  }

  const externalId = firstString(candidate, ["uuid", "id", "conversation_id", "external_id"]);
  if (!externalId) {
    addSkip(skipCounts, "missing-id");
    return undefined;
  }

  const messageArray = firstArray(candidate, ["chat_messages", "messages", "turns", "items"]);
  if (!messageArray) {
    addSkip(skipCounts, "missing-messages");
    return undefined;
  }

  if (messageArray.length === 0) {
    addSkip(skipCounts, "empty-messages");
    return undefined;
  }

  const messages = extractMessages(messageArray);
  const title =
    firstString(candidate, ["name", "title", "conversation_title", "summary"]) ??
    fallbackTitle(messages) ??
    `Untitled conversation ${index + 1}`;

  return {
    source: "Claude",
    externalId,
    title,
    createdAt: firstTimestamp(candidate, ["created_at", "createdAt", "created", "start_time"]),
    updatedAt: firstTimestamp(candidate, ["updated_at", "updatedAt", "modified_at", "last_updated_at"]),
    rawJson: candidate,
    messages
  };
}

function extractMessages(messageArray: unknown[]): ParsedConversation["messages"] {
  return messageArray
    .map((message, originalIndex) => ({
      role: normalizeRole(isRecord(message) ? firstString(message, ["sender", "role", "author", "from", "type"]) : undefined),
      content: contentToText(message).trim(),
      createdAt: isRecord(message)
        ? firstTimestamp(message, ["created_at", "createdAt", "timestamp", "sent_at"])
        : undefined,
      originalIndex
    }))
    .sort((left, right) => compareMessageOrder(left, right))
    .map(({ originalIndex: _originalIndex, ...message }, orderIndex) => ({
      ...message,
      orderIndex
    }));
}

function compareMessageOrder(
  left: { createdAt?: string; originalIndex: number },
  right: { createdAt?: string; originalIndex: number }
): number {
  const leftTime = timestampValue(left.createdAt);
  const rightTime = timestampValue(right.createdAt);

  if (leftTime !== undefined && rightTime !== undefined && leftTime !== rightTime) {
    return leftTime - rightTime;
  }

  return left.originalIndex - right.originalIndex;
}

function findConversationCandidates(root: unknown): unknown[] | undefined {
  if (Array.isArray(root)) {
    return root;
  }

  if (!isRecord(root)) {
    return undefined;
  }

  for (const key of ["conversations", "chats"]) {
    const value = root[key];
    if (Array.isArray(value)) {
      return value;
    }
  }

  if (isConversationShapedCandidate(root)) {
    return [root];
  }

  return undefined;
}

function isConversationShapedCandidate(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  return (
    firstString(value, ["uuid", "id", "conversation_id", "external_id"]) !== undefined &&
    firstArray(value, ["chat_messages", "messages", "turns", "items"]) !== undefined
  );
}

function detectMessageFields(candidates: unknown[]): string[] {
  for (const candidate of candidates) {
    if (!isRecord(candidate)) {
      continue;
    }

    const messages = firstArray(candidate, ["chat_messages", "messages", "turns", "items"]);
    const firstMessage = messages?.find(isRecord);

    if (firstMessage) {
      return Object.keys(firstMessage).sort();
    }
  }

  return [];
}

function getTopLevelKeys(root: unknown): string[] {
  if (Array.isArray(root)) {
    return ["[array]"];
  }

  if (isRecord(root)) {
    return Object.keys(root).sort();
  }

  return [`[${typeof root}]`];
}

function addSkip(skipCounts: Map<SkipReason, number>, reason: SkipReason): void {
  skipCounts.set(reason, (skipCounts.get(reason) ?? 0) + 1);
}

function totalSkipped(skipCounts: Map<SkipReason, number>): number {
  return [...skipCounts.values()].reduce((total, count) => total + count, 0);
}

function formatSkipReasons(skipCounts: Map<SkipReason, number>): string[] {
  return [...skipCounts.entries()].map(([reason, count]) => {
    const noun = count === 1 ? "conversation" : "conversations";
    return `Skipped ${count} ${noun} because ${skipReasonText(reason)}.`;
  });
}

function skipReasonText(reason: SkipReason): string {
  switch (reason) {
    case "not-object":
      return "the entry is not an object";
    case "missing-id":
      return "it has no recognizable conversation ID";
    case "missing-messages":
      return "it has no messages array";
    case "empty-messages":
      return "it has 0 messages";
  }
}

function looksLikeClaudeUsersMetadata(root: unknown): boolean {
  const records = userMetadataRecords(root);
  if (!records || records.length === 0) {
    return false;
  }

  return records.every((record) => !hasConversationMessages(record)) && records.some(hasUserMetadataFields);
}

function userMetadataRecords(root: unknown): UnknownRecord[] | undefined {
  const candidates = Array.isArray(root)
    ? root
    : isRecord(root) && Array.isArray(root.users)
      ? root.users
      : undefined;

  if (!candidates) {
    return undefined;
  }

  const records = candidates.filter(isRecord);
  return records.length === candidates.length ? records : undefined;
}

function hasConversationMessages(record: UnknownRecord): boolean {
  return firstArray(record, ["chat_messages", "messages", "turns", "items"]) !== undefined;
}

function hasUserMetadataFields(record: UnknownRecord): boolean {
  return ["email", "email_address", "full_name", "given_name", "family_name", "display_name"].some(
    (key) => typeof record[key] === "string" && record[key].trim().length > 0
  );
}

function fallbackTitle(messages: ParsedConversation["messages"]): string | undefined {
  const firstUserMessage = messages.find((message) => message.role === "user" && message.content.length > 0);
  const firstMessage = firstUserMessage ?? messages.find((message) => message.content.length > 0);
  return firstMessage ? createPreview(firstMessage.content, 72) : undefined;
}

export function createPreview(content: string, maxLength = 160): string {
  const squashed = content.replace(/\s+/g, " ").trim();
  if (squashed.length <= maxLength) {
    return squashed;
  }

  return `${squashed.slice(0, maxLength - 1).trim()}...`;
}

function normalizeRole(role: string | undefined): MessageRole {
  const normalized = role?.trim().toLowerCase();

  if (["human", "user", "customer", "me"].includes(normalized ?? "")) {
    return "user";
  }

  if (["assistant", "claude", "bot", "model", "ai"].includes(normalized ?? "")) {
    return "assistant";
  }

  if (["system", "developer"].includes(normalized ?? "")) {
    return "system";
  }

  if (["tool", "function"].includes(normalized ?? "")) {
    return "tool";
  }

  return "unknown";
}

function contentToText(value: unknown, depth = 0): string {
  if (depth > 4 || value === null || value === undefined) {
    return "";
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => contentToText(item, depth + 1))
      .filter(Boolean)
      .join("\n");
  }

  if (!isRecord(value)) {
    return "";
  }

  for (const key of ["text", "content", "message", "body"]) {
    const field = value[key];
    const text = contentToText(field, depth + 1);
    if (text.trim().length > 0) {
      return text;
    }
  }

  if (Array.isArray(value.parts)) {
    return contentToText(value.parts, depth + 1);
  }

  return "";
}

function firstString(record: UnknownRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }

    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }

  return undefined;
}

function firstTimestamp(record: UnknownRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = normalizeTimestamp(record[key]);
    if (value) {
      return value;
    }
  }

  return undefined;
}

function normalizeTimestamp(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const milliseconds = value < 10_000_000_000 ? value * 1000 : value;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }

  return undefined;
}

function timestampValue(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function firstArray(record: UnknownRecord, keys: string[]): unknown[] | undefined {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value;
    }
  }

  return undefined;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
