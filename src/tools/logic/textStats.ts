// Text statistics, ported from Muse's TextStats view.

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "with",
  "by",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "shall",
  "can",
  "this",
  "that",
  "these",
  "those",
  "it",
  "its",
  "i",
  "you",
  "he",
  "she",
  "we",
  "they",
  "my",
  "your",
  "his",
  "her",
  "our",
  "their",
  "not",
  "no",
  "from",
  "as",
  "if",
  "then",
  "than",
  "so",
  "up",
  "out",
  "about",
  "into",
  "through",
  "during",
  "before",
  "after",
  "between",
  "each",
  "other",
  "such",
  "when",
  "which",
  "who",
  "what",
  "how",
  "all",
  "both",
  "few",
  "more",
  "most",
  "some",
  "also",
  "just",
  "very",
  "only",
  "even",
  "here",
  "there",
  "too",
  "s",
  "t",
  "don",
  "now",
]);

export interface TextStats {
  charCount: number;
  charNoSpaces: number;
  lines: number;
  paragraphs: number;
  sentences: number;
  chineseChars: number;
  wordCount: number;
  uniqueWords: number;
  avgWordLen: string;
  avgSentLen: string;
  longestWord: string;
  readingTimeStr: string;
  punctuation: number;
  digits: number;
  topWords: [string, number][];
  lexicalDensity: number;
}

export function computeTextStats(s: string): TextStats | null {
  if (!s) return null;

  const charCount = s.length;
  const charNoSpaces = s.replace(/\s/g, "").length;
  const lines = s.split("\n").length;
  const paragraphs = Math.max(s.split(/\n\s*\n/).filter((p) => p.trim()).length, 1);

  // CJK characters count as words of their own.
  const chineseChars = (s.match(/[一-鿿㐀-䶿]/g) || []).length;
  const latinWords = (s.match(/\b[a-zA-Z'-]+\b/g) || []).filter(
    (w) => w.replace(/^'-|'-$/g, "").length > 0,
  );
  const wordCount = latinWords.length + chineseChars;
  const sentences = Math.max(s.split(/[.!?。！？]+/).filter((p) => p.trim()).length, 1);

  const wordFreq: Record<string, number> = {};
  latinWords.forEach((w) => {
    const lower = w.toLowerCase().replace(/^'+|'+$/g, "");
    if (lower.length > 1) wordFreq[lower] = (wordFreq[lower] || 0) + 1;
  });
  const uniqueWords = Object.keys(wordFreq).length;
  const topWords = Object.entries(wordFreq)
    .filter(([w]) => !STOP_WORDS.has(w))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10) as [string, number][];

  const avgWordLen =
    latinWords.length > 0
      ? (latinWords.reduce((acc, w) => acc + w.length, 0) / latinWords.length).toFixed(1)
      : "0";
  const avgSentLen = (wordCount / sentences).toFixed(1);
  const longestWord = latinWords.reduce((a, b) => (b.length > a.length ? b : a), "");

  // Lexical density = unique content words / total words.
  const contentWords = Object.keys(wordFreq).filter((w) => !STOP_WORDS.has(w)).length;
  const lexicalDensity = wordCount > 0 ? Math.round((contentWords / wordCount) * 100) : 0;

  // Reading time: 250 WPM for Latin text, 300 CPM for Chinese.
  const totalMin = latinWords.length / 250 + chineseChars / 300;
  const readingTimeStr = totalMin < 1 ? "< 1 分钟" : `约 ${Math.round(totalMin)} 分钟`;

  const punctuation = (s.match(/[.,!?;:'"()[\]{}\-—–…。，、！？；：“”‘’（）【】]/g) || []).length;
  const digits = (s.match(/\d/g) || []).length;

  return {
    charCount,
    charNoSpaces,
    lines,
    paragraphs,
    sentences,
    chineseChars,
    wordCount,
    uniqueWords,
    avgWordLen,
    avgSentLen,
    longestWord,
    readingTimeStr,
    punctuation,
    digits,
    topWords,
    lexicalDensity,
  };
}

export function statsSummary(s: TextStats): string {
  return [
    `字符数：${s.charCount}`,
    `字符数（不含空格）：${s.charNoSpaces}`,
    `词数：${s.wordCount}`,
    s.chineseChars > 0 ? `汉字数：${s.chineseChars}` : "",
    `句子数：${s.sentences}`,
    `段落数：${s.paragraphs}`,
    `行数：${s.lines}`,
    `独特词汇：${s.uniqueWords}`,
    `平均词长：${s.avgWordLen} 字符`,
    `句均词数：${s.avgSentLen}`,
    `阅读时间：${s.readingTimeStr}`,
    `词汇密度：${s.lexicalDensity}%`,
  ]
    .filter(Boolean)
    .join("\n");
}
