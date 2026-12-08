export type TranslationScope = "range" | "all" | "selected";
export type ExclusionMode = "lines" | "phrases";
export interface TranslationCleanup { exclusions: string; exclusionMode: ExclusionMode }
export const DEFAULT_TRANSLATION_CLEANUP: TranslationCleanup = { exclusions: "", exclusionMode: "lines" };
export interface TranslationCandidate {
  id: string;
  number: number;
  content_original?: string | null;
  content_translated?: string | null;
}

export function planTranslation<T extends TranslationCandidate>(chapters: T[], options: {
  scope: TranslationScope; from: string; to: string; selectedIds: string[]; overwrite: boolean;
}) {
  const from = Number(options.from);
  const to = Number(options.to);
  if (options.scope === "range" && (!options.from.trim() || !options.to.trim() || !Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < from)) {
    throw new Error("Enter a valid chapter range with the end at or after the start.");
  }
  const selected = new Set(options.selectedIds);
  const matched = chapters.filter(ch => options.scope === "all" || (options.scope === "selected" ? selected.has(ch.id) : ch.number >= from && ch.number <= to)).sort((a, b) => a.number - b.number);
  const empty = matched.filter(ch => "content_original" in ch && !ch.content_original?.trim());
  const translated = matched.filter(ch => "content_translated" in ch && ch.content_translated?.trim());
  const targets = matched.filter(ch => (!("content_original" in ch) || Boolean(ch.content_original?.trim())) && (options.overwrite || !("content_translated" in ch && ch.content_translated?.trim())));
  return { matched, targets, empty, skippedTranslated: options.overwrite ? 0 : translated.length };
}

function normalizeHeading(text: string): string {
  return text.normalize("NFKC").replace(/<[^>]+>/g, "").replace(/[\p{P}\p{S}\s]/gu, "").toLowerCase();
}
function headingParts(text: string) {
  const plain = text.normalize("NFKC").replace(/^\s*#{1,6}\s*/, "").trim();
  const match = plain.match(/^(?:chapter|ch\.)\s*(\d+(?:\.\d+)?)(?:\s*[:.\-–—]\s*|\s+|$)(.*)$/i)
    ?? plain.match(/^第\s*([\d零〇一二三四五六七八九十百千万两]+)\s*[章节回話话]\s*[:：\-–—]?\s*(.*)$/);
  return match ? { number: match[1], name: normalizeHeading(match[2] ?? "") } : null;
}

/** Only remove standalone leading headings, never matches inside story paragraphs. */
export function stripLeadingTitle(content: string, titles: string[]): string {
  const known = titles.map(title => ({ normalized: normalizeHeading(title), parts: headingParts(title) })).filter(title => title.normalized);
  const lines = content.replace(/\r\n?/g, "\n").trim().split("\n");
  let removed = 0;
  while (lines.length && removed < 4) {
    const line = lines[0]?.trim() ?? "";
    if (!line) { lines.shift(); continue; }
    const normalized = normalizeHeading(line);
    const parts = headingParts(line);
    const duplicate = known.some(title => normalized === title.normalized || (parts && title.parts && parts.number === title.parts.number) || (parts && parts.name === title.normalized) || (title.parts?.name && normalized === title.parts.name));
    if (!duplicate) break;
    lines.shift();
    removed++;
  }
  return lines.join("\n").trim();
}

export function cleanTranslationBody(content: string, titles: string[], cleanup: TranslationCleanup): string {
  const phrases = cleanup.exclusions.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  let result = content;
  if (cleanup.exclusionMode === "lines") {
    result = result.split(/\r?\n/).filter(line => !phrases.some(phrase => line.toLowerCase().includes(phrase.toLowerCase()))).join("\n");
  } else {
    for (const phrase of phrases) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      result = result.replace(new RegExp(escaped, "gi"), "");
    }
  }
  return stripLeadingTitle(result, titles).replace(/\n{3,}/g, "\n\n").trim();
}