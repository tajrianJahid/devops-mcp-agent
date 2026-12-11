/**
 * Basic retrieval over Markdown runbooks (a small, dependency-free RAG step).
 * Runbooks are split into sections by heading and ranked with TF-IDF scoring,
 * so the agent can ground its answers in the team's own procedures.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, basename } from "node:path";

export interface RunbookChunk {
  source: string;
  heading: string;
  text: string;
}

export interface SearchHit extends RunbookChunk {
  score: number;
}

const STOPWORDS = new Set(
  "a an and are as at be by for from how i in is it my of on or our the this to what when why with we you your do does".split(" "),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Split a Markdown document into one chunk per heading. */
export function chunkMarkdown(source: string, markdown: string): RunbookChunk[] {
  const chunks: RunbookChunk[] = [];
  let heading = basename(source);
  let lines: string[] = [];

  const flush = () => {
    const text = lines.join("\n").trim();
    if (text) chunks.push({ source, heading, text });
    lines = [];
  };

  for (const line of markdown.split(/\r?\n/)) {
    const match = /^#{1,6}\s+(.*)$/.exec(line);
    if (match) {
      flush();
      heading = match[1].trim();
    } else {
      lines.push(line);
    }
  }
  flush();
  return chunks;
}

/** Load every .md file in a folder and chunk it. */
export function loadRunbooks(dir: string): RunbookChunk[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return [];
  }
  return files.flatMap((f) => chunkMarkdown(f, readFileSync(join(dir, f), "utf8")));
}

/** Rank chunks against a query with TF-IDF and return the top matches. */
export function searchRunbooks(chunks: RunbookChunk[], query: string, limit = 3): SearchHit[] {
  const queryTerms = [...new Set(tokenize(query))];
  if (queryTerms.length === 0 || chunks.length === 0) return [];

  const docs = chunks.map((c) => tokenize(`${c.heading} ${c.heading} ${c.text}`));
  const docFreq = new Map<string, number>();
  for (const terms of docs) {
    for (const term of new Set(terms)) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
  }

  const hits: SearchHit[] = chunks.map((chunk, i) => {
    const terms = docs[i];
    let score = 0;
    for (const q of queryTerms) {
      const tf = terms.filter((t) => t === q).length;
      if (tf === 0) continue;
      const idf = Math.log(1 + chunks.length / (docFreq.get(q) ?? 1));
      score += (tf / Math.sqrt(terms.length)) * idf;
    }
    return { ...chunk, score: Number(score.toFixed(4)) };
  });

  return hits
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
