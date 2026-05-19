import { describe, expect, it } from "vitest";
import {
  CLAUDE_CONVERSATIONS_EXPORT_ERROR,
  CLAUDE_NO_VALID_CONVERSATIONS_ERROR,
  CLAUDE_USERS_EXPORT_ERROR,
  ClaudeParserError,
  parseClaudeExport,
  parseJsonText
} from "./claudeParser";

describe("parseClaudeExport", () => {
  it("parses a normal Claude conversation export", () => {
    const result = parseClaudeExport([
      {
        uuid: "conversation-1",
        name: "Planning a garden",
        created_at: "2024-01-01T10:00:00Z",
        updated_at: "2024-01-01T10:10:00Z",
        chat_messages: [
          {
            sender: "human",
            text: "Help me plan a small herb garden.",
            created_at: "2024-01-01T10:00:00Z"
          },
          {
            sender: "assistant",
            text: "Start with basil, mint, and parsley in separate pots.",
            created_at: "2024-01-01T10:01:00Z"
          }
        ]
      }
    ]);

    expect(result.conversations).toHaveLength(1);
    expect(result.conversations[0]).toMatchObject({
      externalId: "conversation-1",
      title: "Planning a garden",
      createdAt: "2024-01-01T10:00:00Z",
      updatedAt: "2024-01-01T10:10:00Z"
    });
    expect(result.conversations[0].messages).toEqual([
      {
        role: "user",
        content: "Help me plan a small herb garden.",
        createdAt: "2024-01-01T10:00:00Z",
        orderIndex: 0
      },
      {
        role: "assistant",
        content: "Start with basil, mint, and parsley in separate pots.",
        createdAt: "2024-01-01T10:01:00Z",
        orderIndex: 1
      }
    ]);
    expect(result.detectedMessageFields).toEqual(["created_at", "sender", "text"]);
    expect(result.skippedConversationCount).toBe(0);
    expect(result.skippedConversationReasons).toEqual([]);
  });

  it("generates a fallback title from the first user message", () => {
    const result = parseClaudeExport({
      conversations: [
        {
          id: "untitled",
          messages: [
            {
              role: "user",
              content: "Can you outline a lightweight reading list for distributed systems?"
            }
          ]
        }
      ]
    });

    expect(result.conversations[0].title).toBe(
      "Can you outline a lightweight reading list for distributed systems?"
    );
  });

  it("handles missing timestamps without crashing", () => {
    const result = parseClaudeExport([
      {
        uuid: "no-timestamps",
        name: "No timestamps",
        chat_messages: [{ sender: "assistant", text: "A timestamp-free response." }]
      }
    ]);

    expect(result.conversations[0].createdAt).toBeUndefined();
    expect(result.conversations[0].updatedAt).toBeUndefined();
    expect(result.conversations[0].messages[0].createdAt).toBeUndefined();
  });

  it("normalizes unknown roles safely", () => {
    const result = parseClaudeExport([
      {
        uuid: "unknown-role",
        title: "Odd role",
        messages: [{ role: "system-note", content: "Imported system note." }]
      }
    ]);

    expect(result.conversations[0].messages[0].role).toBe("unknown");
  });

  it("rejects an array when every entry has no messages", () => {
    expect(() =>
      parseClaudeExport([
        {
          uuid: "empty",
          title: "Empty conversation",
          chat_messages: []
        },
        {
          uuid: "metadata-only",
          title: "Metadata only"
        }
      ])
    ).toThrow(CLAUDE_NO_VALID_CONVERSATIONS_ERROR);
  });

  it("sorts messages chronologically when timestamps are available", () => {
    const result = parseClaudeExport([
      {
        uuid: "out-of-order",
        title: "Out of order",
        messages: [
          {
            role: "assistant",
            content: "Second message.",
            created_at: "2024-01-01T10:02:00Z"
          },
          {
            role: "user",
            content: "First message.",
            created_at: "2024-01-01T10:01:00Z"
          }
        ]
      }
    ]);

    expect(result.conversations[0].messages.map((message) => message.content)).toEqual([
      "First message.",
      "Second message."
    ]);
    expect(result.conversations[0].messages.map((message) => message.orderIndex)).toEqual([0, 1]);
  });

  it("handles content arrays from Claude-style message parts", () => {
    const result = parseClaudeExport([
      {
        uuid: "parts",
        title: "Message parts",
        chat_messages: [
          {
            sender: "assistant",
            content: [
              { type: "text", text: "First paragraph." },
              { type: "text", text: "Second paragraph." }
            ]
          }
        ]
      }
    ]);

    expect(result.conversations[0].messages[0].content).toBe("First paragraph.\nSecond paragraph.");
  });

  it("throws a clear error for unexpected structures", () => {
    expect(() => parseClaudeExport({ unrelated: true })).toThrow(ClaudeParserError);
    expect(() => parseClaudeExport({ unrelated: true })).toThrow(CLAUDE_CONVERSATIONS_EXPORT_ERROR);
  });

  it("throws a clear error for empty export containers", () => {
    expect(() => parseClaudeExport({ conversations: [] })).toThrow(CLAUDE_NO_VALID_CONVERSATIONS_ERROR);
    expect(() => parseClaudeExport([])).toThrow(CLAUDE_NO_VALID_CONVERSATIONS_ERROR);
  });

  it("rejects Claude users metadata with a specific error", () => {
    expect(() =>
      parseClaudeExport([
        {
          uuid: "user-1",
          email_address: "person@example.com",
          full_name: "Example Person",
          created_at: "2024-01-01T00:00:00Z"
        }
      ])
    ).toThrow(CLAUDE_USERS_EXPORT_ERROR);
  });

  it("skips malformed conversations inside an otherwise valid export", () => {
    const result = parseClaudeExport([
      {
        uuid: "valid",
        name: "Valid conversation",
        chat_messages: [
          {
            sender: "human",
            text: "Keep this conversation."
          }
        ]
      },
      {
        uuid: "empty",
        name: "Empty conversation",
        chat_messages: []
      },
      {
        name: "Missing ID",
        chat_messages: [{ sender: "assistant", text: "Missing an ID." }]
      }
    ]);

    expect(result.conversations).toHaveLength(1);
    expect(result.conversations[0].externalId).toBe("valid");
    expect(result.skippedConversationCount).toBe(2);
    expect(result.skippedConversationReasons).toEqual([
      "Skipped 1 conversation because it has 0 messages.",
      "Skipped 1 conversation because it has no recognizable conversation ID."
    ]);
  });
});

describe("parseJsonText", () => {
  it("throws a clear error for malformed JSON", () => {
    expect(() => parseJsonText("{not json")).toThrow(ClaudeParserError);
  });
});
