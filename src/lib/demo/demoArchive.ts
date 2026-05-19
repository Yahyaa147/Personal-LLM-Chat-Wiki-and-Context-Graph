import demoArchive from "./context-graph-demo-archive.json";
import type { PickedImportFile } from "../types";

export const DEMO_ARCHIVE_FILENAME = "context-graph-demo-archive.json";
export const DEMO_ARCHIVE_CONVERSATION_COUNT = 60;
export const DEMO_ARCHIVE_MESSAGE_COUNT = 240;

export const contextGraphDemoArchive = demoArchive;

export function createDemoArchiveFile(): PickedImportFile {
  return {
    filename: DEMO_ARCHIVE_FILENAME,
    text: JSON.stringify(demoArchive, null, 2)
  };
}
