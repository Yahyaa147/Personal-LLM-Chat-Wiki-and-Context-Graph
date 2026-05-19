import demoArchive from "./context-graph-demo-archive.json";
import type { PickedImportFile } from "../types";

export const DEMO_ARCHIVE_FILENAME = "context-graph-demo-archive.json";
export const DEMO_ARCHIVE_CONVERSATION_COUNT = demoArchive.length;
export const DEMO_ARCHIVE_MESSAGE_COUNT = demoArchive.reduce(
  (total, conversation) => total + conversation.chat_messages.length,
  0
);

export const contextGraphDemoArchive = demoArchive;

export function createDemoArchiveFile(): PickedImportFile {
  return {
    filename: DEMO_ARCHIVE_FILENAME,
    text: JSON.stringify(demoArchive, null, 2)
  };
}
