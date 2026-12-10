import { describe, expect, it } from "vitest";
import { chapterNavigationNeighbors, orderChapterNavigation, searchChapterNavigation, type ChapterNavigationItem } from "@/lib/admin-chapter-navigation";

const chapters: ChapterNavigationItem[] = [
  { id: "last", number: 2, reading_order: 20, title: "Second Dawn", display_number: "10" },
  { id: "first", number: 9, reading_order: 10, title: "Prelude", display_number: "Prologue" },
  { id: "middle", number: 1, reading_order: 15, title: "Dawn Returns", display_number: "1.5" },
];

describe("admin chapter navigation", () => {
  it("orders by reading_order and returns adjacent chapters by stable id", () => {
    expect(orderChapterNavigation(chapters).map((chapter) => chapter.id)).toEqual(["first", "middle", "last"]);
    expect(chapterNavigationNeighbors(chapters, "first")).toMatchObject({ previous: null, next: { id: "middle" }, index: 0 });
    expect(chapterNavigationNeighbors(chapters, "last")).toMatchObject({ previous: { id: "middle" }, next: null, index: 2 });
  });

  it("searches canonical number, display number, and title without hiding ambiguous matches", () => {
    expect(searchChapterNavigation(chapters, "9").map((chapter) => chapter.id)).toEqual(["first"]);
    expect(searchChapterNavigation(chapters, "1.5").map((chapter) => chapter.id)).toEqual(["middle"]);
    expect(searchChapterNavigation(chapters, "dawn").map((chapter) => chapter.id)).toEqual(["middle", "last"]);
    expect(searchChapterNavigation(chapters, " ")).toEqual([]);
  });
});
