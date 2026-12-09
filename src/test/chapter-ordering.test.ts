import { describe, expect, it } from "vitest";
import { cascadeDisplayLabels, mapAppendImport, nextReadingOrder, resolveChapterRoute, sortByReadingOrder } from "@/lib/chapter-ordering";

describe("chapter ordering and labels", () => {
  it("allocates append positions independently from missing source numbering", () => {
    const rows = mapAppendImport([{ value: "one", sourceNumber: 8 }, { value: "two" }], [{ id: "x", reading_order: 2000 }]);
    expect(rows.map(({ readingOrder, sourceNumber, displayNumber }) => [readingOrder, sourceNumber, displayNumber])).toEqual([[3000, "8", "8"], [4000, null, null]]);
  });

  it("sorts by stable reading order and preserves distinct text labels", () => {
    expect(sortByReadingOrder([{ id: "b", reading_order: 2000, display_number: "50.2" }, { id: "a", reading_order: 1000, display_number: "Special" }]).map((chapter) => chapter.display_number)).toEqual(["Special", "50.2"]);
  });

  it("cascades display labels without altering ordering fields", () => {
    expect(cascadeDisplayLabels([{ display_number: "50" }, { display_number: "stale" }], 1, 50)).toEqual([{ display_number: "50" }, { display_number: "50" }]);
  });

  it("resolves stable IDs and legacy number routes", () => {
    const chapters = [{ id: "uuid-1", number: 12 }];
    expect(resolveChapterRoute(chapters, "uuid-1")).toBe(chapters[0]);
    expect(resolveChapterRoute(chapters, "12")).toBe(chapters[0]);
    expect(nextReadingOrder([{ id: "x", reading_order: 2000 }])).toBe(3000);
  });
});
