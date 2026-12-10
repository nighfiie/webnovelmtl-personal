import { z } from "zod";
import type { ChapterSummary } from "@/lib/chapter-navigation";

export const ORGANIZATION_MODES = ["flat", "continuous", "reset"] as const;
export const CHAPTER_CLASSIFICATIONS = ["Prologue", "Interlude", "Author’s Note", "Illustration", "Epilogue", "Bonus"] as const;

export const chapterGroupSchema = z.object({ name: z.string().trim().min(1).max(100), start: z.number().finite().min(0), end: z.number().finite().min(0), order: z.number().int().min(0) }).refine((group) => group.end >= group.start, { message: "Group end must be greater than or equal to its start" });
export const chapterOrganizationSchema = z.object({ mode: z.enum(ORGANIZATION_MODES), groups: z.array(chapterGroupSchema) }).superRefine(({ groups }, ctx) => {
  const sorted = [...groups].sort((a, b) => a.start - b.start);
  sorted.forEach((group, index) => {
    if (index && group.start <= sorted[index - 1]!.end) ctx.addIssue({ code: "custom", message: "Group ranges must not overlap", path: ["groups", index, "start"] });
  });
  if (new Set(groups.map((group) => group.order)).size !== groups.length) ctx.addIssue({ code: "custom", message: "Group order must be unique", path: ["groups"] });
});
export type ChapterOrganization = z.infer<typeof chapterOrganizationSchema>;
export type ChapterDisplay = ChapterSummary & { position: number; groupName: string | null; displayNumber: number; classification: string | null; label: string };

export function presentChapters<T extends ChapterSummary & { classification?: string | null; display_label?: string | null }>(chapters: readonly T[], organization?: ChapterOrganization | null): (T & ChapterDisplay)[] {
  const config = organization ?? { mode: "flat" as const, groups: [] };
  const sorted = [...chapters].sort(
    (a, b) => (a.reading_order ?? a.number) - (b.reading_order ?? b.number) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const orderedGroups = config.mode === "flat" ? [] : [...config.groups].sort((a, b) => a.order - b.order);
  const counters = new Map<string, number>();
  return sorted.map((chapter, index) => {
    const position = index + 1;
    const group = orderedGroups.find((item) => position >= item.start && position <= item.end);
    const key = group?.name ?? "";
    counters.set(key, (counters.get(key) ?? 0) + 1);
    const displayNumber = config.mode === "reset" ? counters.get(key)! : chapter.number;
    const classification = chapter.classification?.trim() || null;
    const label = chapter.display_label?.trim() || (classification ? `${classification}: ${chapter.title}` : chapter.title);
    return { ...chapter, position, groupName: group?.name ?? null, displayNumber, classification, label };
  });
}

export function formatChapterLabel(chapter: ChapterDisplay, mode: ChapterOrganization["mode"]): string {
  return `${chapter.groupName ? `${chapter.groupName} · ` : ""}${chapter.classification ? `${chapter.classification} · ` : ""}Ch. ${mode === "reset" ? chapter.displayNumber : chapter.number}: ${chapter.label}`;
}
