import { z } from "zod";

export const chapterLabelSchema = z.string().trim().max(80).nullable();
export const bulkChapterUpdateSchema = z.object({
  chapters: z.array(z.object({ id: z.string().uuid(), reading_order: z.number().int().nonnegative(), display_label: chapterLabelSchema, source_number: z.string().trim().max(120).nullable() })).min(1),
}).superRefine(({ chapters }, ctx) => {
  if (new Set(chapters.map((chapter) => chapter.id)).size !== chapters.length) ctx.addIssue({ code: "custom", message: "Chapter IDs must be unique", path: ["chapters"] });
  if (new Set(chapters.map((chapter) => chapter.reading_order)).size !== chapters.length) ctx.addIssue({ code: "custom", message: "Reading orders must be unique", path: ["chapters"] });
});

export type OrderedChapter = { id: string; reading_order: number };

export function sortByReadingOrder<T extends OrderedChapter>(chapters: readonly T[]): T[] {
  return [...chapters].sort((a, b) => a.reading_order - b.reading_order || a.id.localeCompare(b.id));
}

export function nextReadingOrder(chapters: readonly OrderedChapter[]): number {
  return chapters.reduce((highest, chapter) => Math.max(highest, chapter.reading_order), 0) + 1000;
}

export function insertReadingOrder(before: number, after: number): number | null {
  return after - before > 1 ? Math.floor((before + after) / 2) : null;
}

export function parseSourceNumber(source: string | number | null | undefined): string | null {
  if (source == null) return null;
  const normalized = String(source).trim();
  return normalized || null;
}

export function suggestDisplayLabel(sourceNumber: string | number | null | undefined, fallback: number): string {
  return parseSourceNumber(sourceNumber) ?? String(fallback);
}

export function cascadeDisplayLabels<T extends { display_number: string | null }>(chapters: readonly T[], start: number, firstLabel: number): T[] {
  return chapters.map((chapter, index) => index < start ? { ...chapter } : { ...chapter, display_number: String(firstLabel + index - start) });
}

export function resolveChapterRoute<T extends { id: string; number: number }>(chapters: readonly T[], routeKey: string): T | undefined {
  return chapters.find((chapter) => chapter.id === routeKey) ?? chapters.find((chapter) => String(chapter.number) === routeKey);
}

export type ImportChapterRow<T> = { value: T; sourceNumber: string | null; displayNumber: string | null; readingOrder: number };

export function mapAppendImport<T>(rows: readonly { value: T; sourceNumber?: string | number | null; displayNumber?: string | null }[], existing: readonly OrderedChapter[]): ImportChapterRow<T>[] {
  const start = nextReadingOrder(existing);
  return rows.map((row, index) => {
    const sourceNumber = parseSourceNumber(row.sourceNumber);
    return { value: row.value, sourceNumber, displayNumber: row.displayNumber ?? sourceNumber, readingOrder: start + index * 1000 };
  });
}

export function resolveLegacyProgress<T extends { id: string; number: number }>(chapters: readonly T[], chapterId?: string | null, chapterNumber?: number | null): T | undefined {
  return (chapterId ? chapters.find((chapter) => chapter.id === chapterId) : undefined)
    ?? (chapterNumber == null ? undefined : chapters.find((chapter) => chapter.number === chapterNumber));
}

export function previousAndNext<T extends OrderedChapter>(chapters: readonly T[], currentId: string): { previous: T | undefined; next: T | undefined } {
  const ordered = sortByReadingOrder(chapters);
  const index = ordered.findIndex((chapter) => chapter.id === currentId);
  return { previous: index > 0 ? ordered[index - 1] : undefined, next: index >= 0 ? ordered[index + 1] : undefined };
}
