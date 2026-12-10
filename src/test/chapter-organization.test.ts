import { describe, expect, it } from "vitest";
import { chapterOrganizationSchema, formatChapterLabel, presentChapters } from "@/lib/chapter-organization";

const chapters = [{ id: "a", number: 1, title: "Start" }, { id: "b", number: 8, title: "Eight" }, { id: "c", number: 22, title: "Note", classification: "Author’s Note" }];

describe("chapter organization", () => {
  it("rejects overlapping and invalid group ranges", () => {
    expect(chapterOrganizationSchema.safeParse({ mode: "reset", groups: [{ name: "One", start: 1, end: 10, order: 0 }, { name: "Two", start: 9, end: 20, order: 1 }] }).success).toBe(false);
    expect(chapterOrganizationSchema.safeParse({ mode: "reset", groups: [{ name: "Bad", start: 4, end: 3, order: 0 }] }).success).toBe(false);
  });
  it("preserves flat numbering and derives reset labels from sequential positions", () => {
    expect(presentChapters(chapters)[1]?.number).toBe(8);
    const result = presentChapters(chapters, { mode: "reset", groups: [{ name: "Volume I", start: 1, end: 2, order: 0 }, { name: "Volume II", start: 3, end: 4, order: 1 }] });
    expect(result.map((item) => item.displayNumber)).toEqual([1, 2, 1]);
    expect(formatChapterLabel(result[2]!, "reset")).toContain("Volume II · Author’s Note · Ch. 1");
  });
  it("assigns sequential positions in reading order regardless of reading-order spacing", () => {
    const result = presentChapters([
      { id: "b", number: 2, title: "Second", reading_order: 2000 },
      { id: "a", number: 1, title: "First", reading_order: 1000 },
      { id: "c", number: 3, title: "Third", reading_order: 3000 },
    ]);
    expect(result.map((chapter) => chapter.id)).toEqual(["a", "b", "c"]);
    expect(result.map((chapter) => chapter.position)).toEqual([1, 2, 3]);
  });
  it("matches groups by sequential position rather than reading_order", () => {
    const result = presentChapters(
      Array.from({ length: 12 }, (_, index) => ({ id: `chapter-${index + 1}`, number: index + 1, title: `Chapter ${index + 1}`, reading_order: (index + 1) * 1000 })),
      { mode: "continuous", groups: [{ name: "First ten", start: 1, end: 10, order: 0 }] },
    );
    expect(result.slice(0, 10).every((chapter) => chapter.groupName === "First ten")).toBe(true);
    expect(result[10]?.groupName).toBeNull();
    expect(result[11]?.groupName).toBeNull();
  });
  it("uses stored custom labels", () => {
    const item = presentChapters([{ ...chapters[0]!, display_label: "Opening" }])[0]!;
    expect(item.label).toBe("Opening");
  });
});
