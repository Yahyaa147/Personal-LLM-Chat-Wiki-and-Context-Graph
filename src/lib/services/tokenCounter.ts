export interface TokenCounter {
  count(text: string): number;
}

export class ApproximateTokenCounter implements TokenCounter {
  count(text: string): number {
    const normalized = text.trim();
    if (!normalized) {
      return 0;
    }

    const wordsAndSymbols = normalized.match(/[\p{L}\p{N}_]+|[^\s]/gu) ?? [];
    return Math.max(wordsAndSymbols.length, Math.ceil(normalized.length / 5));
  }
}
