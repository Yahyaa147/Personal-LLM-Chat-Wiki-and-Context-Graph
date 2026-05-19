import { Fragment } from "react";

export type HighlightSegment = {
  text: string;
  isMatch: boolean;
};

export function splitHighlightedText(text: string, query: string): HighlightSegment[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return [{ text, isMatch: false }];
  }

  const normalizedText = text.toLowerCase();
  const normalizedQuery = trimmed.toLowerCase();
  const segments: HighlightSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const matchIndex = normalizedText.indexOf(normalizedQuery, cursor);
    if (matchIndex < 0) {
      break;
    }

    if (matchIndex > cursor) {
      segments.push({
        text: text.slice(cursor, matchIndex),
        isMatch: false
      });
    }

    segments.push({
      text: text.slice(matchIndex, matchIndex + trimmed.length),
      isMatch: true
    });
    cursor = matchIndex + trimmed.length;
  }

  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      isMatch: false
    });
  }

  return segments.length > 0 ? segments : [{ text, isMatch: false }];
}

export function HighlightedText({ text, query }: { text: string; query: string }) {
  return (
    <>
      {splitHighlightedText(text, query).map((segment, index) =>
        segment.isMatch ? (
          <mark key={`${segment.text}-${index}`} className="rounded bg-amber-100 px-0.5 font-semibold text-slate-950">
            {segment.text}
          </mark>
        ) : (
          <Fragment key={`${segment.text}-${index}`}>{segment.text}</Fragment>
        )
      )}
    </>
  );
}
