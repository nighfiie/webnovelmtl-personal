import { describe, expect, it } from "vitest";
import { chapterOrganizationSchema, formatChapterLabel, presentChapters } from "@/lib/chapter-organization";

const chapters = [{ id: "a", number: 1, title: "Start" }, { id: "b", number: 8, title: "Eight" }, { id: "c", number: 22, title: "Note", classification: "Author’s Note" }];

describe("chapter organization", () => {
  it("rejects overlapping and invalid group ranges", () => {
    expect(chapterOrganizationSchema.safeParse({ mode: "reset", groups: [{ name: "One", start: 1, end: 10, order: 0 }, { name: "Two", start: 9, end: 20, order: 1 }] }).success).toBe(false);
    expect(chapterOrganizationSchema.safeParse({ mode: "reset", groups: [{ name: "Bad", start: 4, end: 3, order: 0 }] }).success).toBe(false);
  });
  it("preserves flat numbering and derives reset labels across sparse ranges", () => {
    expect(presentChapters(chapters)[1]?.number).toBe(8);
    const result = presentChapters(chapters, { mode: "reset", groups: [{ name: "Volume I", start: 1, end: 10, order: 0 }, { name: "Volume II", start: 11, end: 30, order: 1 }] });
    expect(result.map((item) => item.displayNumber)).toEqual([1, 2, 1]);
    expect(formatChapterLabel(result[2]!, "reset")).toContain("Volume II · Author’s Note · Ch. 1");
  });
  it("uses stored custom labels", () => {
    const item = presentChapters([{ ...chapters[0]!, display_label: "Opening" }])[0]!;
    expect(item.label).toBe("Opening");
  });
});
