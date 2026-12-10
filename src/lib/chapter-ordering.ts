import { z } from "zod";

export const chapterLabelSchema = z.string().trim().max(80).nullable();
export const bulkChapterUpdateSchema = z.object({
  chapters: z.array(z.object({ id: z.string().uuid(), reading_order: z.number().int().nonnegative(), display_label: chapterLabelSchema, display_number: chapterLabelSchema, source_number: z.string().trim().max(120).nullable() })).min(1),
}).superRefine(({ chapters }, ctx) => {
  if (new Set(chapters.map((chapter) => chapter.id)).size !== chapters.length) ctx.addIssue({ code: "custom", message: "Chapter IDs must be unique", path: ["chapters"] });
  if (new Set(chapters.map((chapter) => chapter.reading_order)).size !== chapters.length) ctx.addIssue({ code: "custom", message: "Reading orders must be unique", path: ["chapters"] });
});

export type OrderedChapter = { id: string; reading_order: number };
export type CascadeChapter = OrderedChapter & { number: number; display_number: string | null; source_number: string | null };

export function validateChapterSelection(chapters: readonly { id: string }[], selectedIds: readonly string[]) {
  if (!selectedIds.length || new Set(selectedIds).size !== selectedIds.length || selectedIds.some(id => !chapters.some(chapter => chapter.id === id))) throw new Error("Chapter selection is invalid");
}

export function buildReadingOrderCascade<T extends CascadeChapter>(chapters: readonly T[], selectedIds: readonly string[]) {
  validateChapterSelection(chapters, selectedIds);
  const removed = new Set(selectedIds);
  const remaining = sortByReadingOrder(chapters.filter(chapter => !removed.has(chapter.id)));
  return { remaining: remaining.map((chapter, index) => ({ ...chapter, number: index + 1, display_number: String(index + 1) })), affectedCount: remaining.filter(chapter => chapter.number !== remaining.indexOf(chapter) + 1 || chapter.display_number !== String(remaining.indexOf(chapter) + 1)).length };
}

export function sortByReadingOrder<T extends OrderedChapter>(chapters: readonly T[]): T[] {
  return [...chapters].sort((a, b) => a.reading_order - b.reading_order || a.id.localeCompare(b.id));
}

export function nextReadingOrder(chapters: readonly OrderedChapter[]): number {
  return chapters.reduce((highest, chapter) => Math.max(highest, chapter.reading_order), 0) + 1000;
}

export function allocateAppendOrders<T>(rows: readonly T[], existing: readonly OrderedChapter[]): Array<{ value: T; reading_order: number }> {
  const first = nextReadingOrder(existing);
  return rows.map((value, index) => ({ value, reading_order: first + index * 1000 }));
}

export function buildBulkUpdatePayload<T extends { id: string; reading_order: number; display_label?: string | null; display_number?: string | null; source_number?: string | null }>(chapters: readonly T[], orderedIds: readonly string[]) {
  const byId = new Map(chapters.map((chapter) => [chapter.id, chapter]));
  if (new Set(orderedIds).size !== orderedIds.length || orderedIds.some((id) => !byId.has(id))) throw new Error("Selected chapter order is invalid");
  if (orderedIds.length !== chapters.length) throw new Error("Every selected chapter must appear in the proposed order");
  return bulkChapterUpdateSchema.parse({ chapters: orderedIds.map((id, index) => {
    const chapter = byId.get(id)!;
    return { id, reading_order: (index + 1) * 1000, display_label: chapter.display_label ?? null, display_number: chapter.display_number ?? null, source_number: chapter.source_number ?? null };
  }) });
}

export function insertReadingOrder(before: number, after: number): number | null { return after - before > 1 ? Math.floor((before + after) / 2) : null; }
export function parseSourceNumber(source: string | number | null | undefined): string | null { if (source == null) return null; const normalized = String(source).trim(); return normalized || null; }
export function suggestDisplayLabel(sourceNumber: string | number | null | undefined, fallback: number): string { return parseSourceNumber(sourceNumber) ?? String(fallback); }
export function detectSourceNumber(title: string): string | null { const match = title.match(/(?:chapter|chap\.?|ch\.?|第)\s*([\d]+(?:\.[\d]+)?(?:[-–][\d]+)?)/i); return match?.[1] ?? null; }
export function cascadeDisplayLabels<T extends { display_number: string | null }>(chapters: readonly T[], start: number, firstLabel: number): T[] { return chapters.map((chapter, index) => index < start ? { ...chapter } : { ...chapter, display_number: String(firstLabel + index - start) }); }
export function resolveChapterRoute<T extends { id: string; number: number }>(chapters: readonly T[], routeKey: string): T | undefined { return chapters.find((chapter) => chapter.id === routeKey) ?? chapters.find((chapter) => String(chapter.number) === routeKey); }
export type ImportChapterRow<T> = { value: T; sourceNumber: string | null; displayNumber: string | null; readingOrder: number };
export function mapAppendImport<T>(rows: readonly { value: T; sourceNumber?: string | number | null; displayNumber?: string | null }[], existing: readonly OrderedChapter[]): ImportChapterRow<T>[] {
 const start = nextReadingOrder(existing); return rows.map((row, index) => { const sourceNumber = parseSourceNumber(row.sourceNumber); return { value: row.value, sourceNumber, displayNumber: row.displayNumber ?? sourceNumber, readingOrder: start + index * 1000 }; });
}
export function resolveLegacyProgress<T extends { id: string; number: number }>(chapters: readonly T[], chapterId?: string | null, chapterNumber?: number | null): T | undefined { return (chapterId ? chapters.find((chapter) => chapter.id === chapterId) : undefined) ?? (chapterNumber == null ? undefined : chapters.find((chapter) => chapter.number === chapterNumber)); }
export function previousAndNext<T extends OrderedChapter>(chapters: readonly T[], currentId: string): { previous: T | undefined; next: T | undefined } { const ordered = sortByReadingOrder(chapters); const index = ordered.findIndex((chapter) => chapter.id === currentId); return { previous: index > 0 ? ordered[index - 1] : undefined, next: index >= 0 ? ordered[index + 1] : undefined }; }
