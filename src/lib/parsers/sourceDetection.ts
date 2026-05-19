import type { ChatSource } from "../types";
import { canParseClaudeExport } from "./claudeParser";

export function detectSource(root: unknown): ChatSource {
  if (canParseClaudeExport(root)) {
    return "Claude";
  }

  throw new Error("Unsupported export source. This MVP currently supports Claude JSON exports only.");
}
