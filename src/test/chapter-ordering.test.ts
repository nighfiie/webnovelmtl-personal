import { describe, expect, it } from "vitest";
import { allocateAppendOrders, buildBulkUpdatePayload, buildReadingOrderCascade, bulkChapterUpdateSchema, cascadeDisplayLabels, detectSourceNumber, insertReadingOrder, mapAppendImport, nextReadingOrder, previousAndNext, resolveChapterRoute, resolveLegacyProgress, sortByReadingOrder, suggestDisplayLabel, validateChapterSelection } from "@/lib/chapter-ordering";

describe("chapter ordering and labels", () => {
  it("allocates append positions irrespective of sparse source numbering", () => {
    const rows = mapAppendImport([{ value: "one", sourceNumber: 8 }, { value: "two", sourceNumber: "" }], [{ id: "x", reading_order: 2000 }]);
    expect(rows.map(({ readingOrder, sourceNumber, displayNumber }) => [readingOrder, sourceNumber, displayNumber])).toEqual([[3000, "8", "8"], [4000, null, null]]);
  });
  it("plans compact numbering by reading order and preserves stable/source metadata", () => {
    const chapters = [{ id: "b", reading_order: 2000, number: 47, display_number: "47-note", source_number: "source-b", title: "B" }, { id: "a", reading_order: 1000, number: 2, display_number: "old", source_number: "source-a", title: "A" }, { id: "c", reading_order: 3000, number: 48, display_number: "48", source_number: "source-c", title: "C" }];
    const plan = buildReadingOrderCascade(chapters, ["b"]);
    expect(plan.remaining.map(chapter => [chapter.id, chapter.reading_order, chapter.number, chapter.display_number, chapter.source_number])).toEqual([["a", 1000, 1, "1", "source-a"], ["c", 3000, 2, "2", "source-c"]]);
    expect(plan.affectedCount).toBe(2);
  });
  it("rejects invalid selections", () => {
    expect(() => validateChapterSelection([{ id: "a" }], ["missing"])).toThrow();
    expect(() => validateChapterSelection([{ id: "a" }], ["a", "a"])).toThrow();
  });
  it("sorts by persisted order, not display/source labels", () => {
    expect(sortByReadingOrder([{ id: "b", reading_order: 2000, display_number: "50.2" }, { id: "a", reading_order: 1000, display_number: "Special" }]).map((chapter) => chapter.display_number)).toEqual(["Special", "50.2"]);
  });
  it("detects chapter labels from scraped titles without requiring numeric ordering", () => { expect([detectSourceNumber("Chapter 50.2 - After the storm"), detectSourceNumber("Ch. 8: Return"), detectSourceNumber("A Special Interlude")]).toEqual(["50.2", "8", null]); });
  it("handles multipart/text labels and blank source suggestions", () => { expect([suggestDisplayLabel("50.1", 1), suggestDisplayLabel("50.2", 2), suggestDisplayLabel("Special", 3), suggestDisplayLabel("", 4)]).toEqual(["50.1", "50.2", "Special", "4"]); });
  it("cascades labels without modifying identity or order", () => { expect(cascadeDisplayLabels([{ id: "x", reading_order: 20, display_number: "50" }, { id: "y", reading_order: 30, display_number: "stale" }], 1, 51)).toEqual([{ id: "x", reading_order: 20, display_number: "50" }, { id: "y", reading_order: 30, display_number: "51" }]); });
  it("resolves stable/legacy references and neighbors in reading order", () => {
    const chapters = [{ id: "uuid-1", number: 12, reading_order: 2000 }, { id: "uuid-2", number: 9, reading_order: 3000 }];
    expect(resolveChapterRoute(chapters, "uuid-1")).toBe(chapters[0]); expect(resolveChapterRoute(chapters, "12")).toBe(chapters[0]); expect(resolveLegacyProgress(chapters, null, 9)).toBe(chapters[1]); expect(previousAndNext(chapters, "uuid-2").previous).toBe(chapters[0]); expect(nextReadingOrder(chapters)).toBe(4000); expect(insertReadingOrder(1000, 2000)).toBe(1500); expect(insertReadingOrder(1000, 1001)).toBeNull();
  });
  it("allocates successful imports contiguously after failures are excluded", () => { expect(allocateAppendOrders(["saved-a", "saved-b"], [{ id: "old", reading_order: 1000 }])).toEqual([{ value: "saved-a", reading_order: 2000 }, { value: "saved-b", reading_order: 3000 }]); });
  it("builds a validated order payload", () => {
    const payload = buildBulkUpdatePayload([{ id: "a", reading_order: 1000, display_label: null, display_number: "1", source_number: null }, { id: "b", reading_order: 2000, display_label: null, display_number: "2", source_number: "2" }], ["b", "a"]);
    expect(payload.chapters.map((chapter) => [chapter.id, chapter.reading_order])).toEqual([["b", 1000], ["a", 2000]]);
  });
  it("rejects duplicate bulk IDs and order keys", () => { expect(bulkChapterUpdateSchema.safeParse({ chapters: [{ id: "00000000-0000-4000-8000-000000000001", reading_order: 1, display_label: "50", display_number: "50", source_number: null }, { id: "00000000-0000-4000-8000-000000000001", reading_order: 1, display_label: "50.1", display_number: "50.1", source_number: null }] }).success).toBe(false); });
});
