export const CHAPTER_RANGE_SIZE = 100;

export type ChapterSummary = { id: string; number: number; title: string; reading_order?: number; display_number?: string | null; source_number?: string | null };

export function chapterRangeStart(position: number): number {
  return Math.max(1, Math.floor((position - 1) / CHAPTER_RANGE_SIZE) * CHAPTER_RANGE_SIZE + 1);
}

export function chapterRanges<T extends { number: number }>(
  chapters: readonly T[],
  positionOf: (chapter: T) => number = (chapter) => chapter.number,
): number[] {
  return [...new Set(chapters.map((chapter) => chapterRangeStart(positionOf(chapter))))].sort((a, b) => a - b);
}

export function chaptersInRange<T extends { number: number }>(
  chapters: readonly T[],
  start: number,
  positionOf: (chapter: T) => number = (chapter) => chapter.number,
): T[] {
  return chapters.filter((chapter) => chapterRangeStart(positionOf(chapter)) === start);
}

const CHAPTER_SELECTOR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isChapterSelectorUuid(value: string): boolean {
  return CHAPTER_SELECTOR_UUID.test(value.trim());
}

export type ChapterSelectorLookup = { column: "id"; value: string } | { column: "number"; value: number };

export function resolveChapterSelector(selector: string): ChapterSelectorLookup | null {
  const trimmed = selector.trim();
  if (!trimmed) return null;
  if (isChapterSelectorUuid(trimmed)) return { column: "id", value: trimmed };
  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? { column: "number", value: numeric } : null;
}

// A page smaller than the requested size ends the scan; never raise the API row cap.
export async function collectChapterPages<T>(
  fetchPage: (from: number, to: number) => Promise<readonly T[]>,
  pageSize = 1000,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}