import { describe, expect, it } from "vitest";
import { chapterPageCount, chapterPageRange } from "@/lib/admin-chapters";
import { planTranslation } from "@/lib/translation-job";

describe("admin chapter pagination", () => {
  it("creates bounded 100-row windows", () => {
    expect(chapterPageRange(0)).toEqual({ from: 0, to: 99 });
    expect(chapterPageRange(20)).toEqual({ from: 2000, to: 2099 });
    expect(chapterPageRange(-1)).toEqual({ from: 0, to: 99 });
  });

  it("calculates page counts for empty, partial and exact pages", () => {
    expect(chapterPageCount(0)).toBe(1);
    expect(chapterPageCount(101)).toBe(2);
    expect(chapterPageCount(200)).toBe(2);
  });

  it("plans jobs from metadata without requiring chapter bodies", () => {
    const rows = [
      { id: "a", number: 1, title: "One" },
      { id: "b", number: 2, title: "Two" },
      { id: "c", number: 3, title: "Three" },
    ];
    expect(planTranslation(rows, { scope: "range", from: "2", to: "3", selectedIds: [], overwrite: false }).targets.map(ch => ch.id)).toEqual(["b", "c"]);
    expect(planTranslation(rows, { scope: "selected", from: "1", to: "3", selectedIds: ["a", "c"], overwrite: false }).targets.map(ch => ch.id)).toEqual(["a", "c"]);
  });
});
