import { z } from "zod";

export const chapterLabelSchema = z.string().trim().max(80).nullable();

export type OrderedChapter = { id: string; reading_order: number };

export function sortByReadingOrder<T extends OrderedChapter>(chapters: readonly T[]): T[] {
  return [...chapters].sort((a, b) => a.reading_order - b.reading_order || a.id.localeCompare(b.id));
}

export function nextReadingOrder(chapters: readonly OrderedChapter[]): number {
  return chapters.reduce((highest, chapter) => Math.max(highest, chapter.reading_order), 0) + 1000;
}

export function cascadeDisplayLabels<T extends { display_number: string | null }>(
  chapters: readonly T[],
  start: number,
  firstLabel: number,
): T[] {
  return chapters.map((chapter, index) => index < start
    ? { ...chapter }
    : { ...chapter, display_number: String(firstLabel + index - start) });
}

export function resolveChapterRoute<T extends { id: string; number: number }>(
  chapters: readonly T[],
  routeKey: string,
): T | undefined {
  return chapters.find((chapter) => chapter.id === routeKey)
    ?? chapters.find((chapter) => String(chapter.number) === routeKey);
}

export type ImportChapterRow<T> = { value: T; sourceNumber: string | null; displayNumber: string | null; readingOrder: number };

export function mapAppendImport<T>(rows: readonly { value: T; sourceNumber?: string | number | null; displayNumber?: string | null }[], existing: readonly OrderedChapter[]): ImportChapterRow<T>[] {
  const start = nextReadingOrder(existing);
  return rows.map((row, index) => ({
    value: row.value,
    sourceNumber: row.sourceNumber == null ? null : String(row.sourceNumber),
    displayNumber: row.displayNumber ?? (row.sourceNumber == null ? null : String(row.sourceNumber)),
    readingOrder: start + index * 1000,
  }));
}
