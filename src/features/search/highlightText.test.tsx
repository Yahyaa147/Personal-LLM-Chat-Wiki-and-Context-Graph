import { describe, expect, it } from "vitest";
import { splitHighlightedText } from "./highlightText";

describe("splitHighlightedText", () => {
  it("splits repeated query matches into text and match segments", () => {
    const segments = splitHighlightedText("I love finance and finances", "finance");

    expect(segments.filter((segment) => !segment.isMatch)).toHaveLength(3);
    expect(segments.filter((segment) => segment.isMatch)).toEqual([
      { text: "finance", isMatch: true },
      { text: "finance", isMatch: true }
    ]);
  });

  it("returns one plain text segment when there is no match", () => {
    expect(splitHighlightedText("no match here", "xyz")).toEqual([
      { text: "no match here", isMatch: false }
    ]);
  });

  it("matches case-insensitively while preserving original text", () => {
    expect(splitHighlightedText("Finance finance FINANCE", "finance")).toEqual([
      { text: "Finance", isMatch: true },
      { text: " ", isMatch: false },
      { text: "finance", isMatch: true },
      { text: " ", isMatch: false },
      { text: "FINANCE", isMatch: true }
    ]);
  });
});
