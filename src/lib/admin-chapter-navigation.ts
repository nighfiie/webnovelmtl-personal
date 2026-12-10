export type ChapterNavigationItem = {
  id: string;
  number: number;
  reading_order: number;
  title: string;
  display_number: string | null;
};

export function orderChapterNavigation<T extends ChapterNavigationItem>(chapters: readonly T[]): T[] {
  return [...chapters].sort((a, b) => a.reading_order - b.reading_order || a.id.localeCompare(b.id));
}

export function chapterNavigationNeighbors<T extends ChapterNavigationItem>(chapters: readonly T[], id: string) {
  const ordered = orderChapterNavigation(chapters);
  const index = ordered.findIndex((chapter) => chapter.id === id);
  return { previous: index > 0 ? ordered[index - 1] : null, next: index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null, index };
}

export function searchChapterNavigation<T extends ChapterNavigationItem>(chapters: readonly T[], query: string): T[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  return orderChapterNavigation(chapters).filter((chapter) =>
    [String(chapter.number), chapter.display_number ?? "", chapter.title].some((label) => label.toLocaleLowerCase().includes(needle)),
  );
}
