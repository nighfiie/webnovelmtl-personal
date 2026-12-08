export type OffloadResume = {
  version: 1;
  novelCursor: string | null;
  chapterCursor: string | null;
  currentNovelId: string | null;
  completedNovels: number;
  processedChapters: number;
  failed: Array<{ novelId: string; chapterId: string; title: string; error: string }>;
};

export const EMPTY_OFFLOAD_RESUME: OffloadResume = {
  version: 1,
  novelCursor: null,
  chapterCursor: null,
  currentNovelId: null,
  completedNovels: 0,
  processedChapters: 0,
  failed: [],
};

export function parseOffloadResume(value: string | null): OffloadResume | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return null;
    const data = parsed as Record<string, unknown>;
    if (data["version"] !== 1 || !(data["novelCursor"] === null || typeof data["novelCursor"] === "string") || !(data["chapterCursor"] === null || typeof data["chapterCursor"] === "string") || !(data["currentNovelId"] === null || typeof data["currentNovelId"] === "string") || !Number.isInteger(data["completedNovels"]) || !Number.isInteger(data["processedChapters"]) || !Array.isArray(data["failed"])) return null;
    if (!(data["failed"] as unknown[]).every((item) => {
      if (!item || typeof item !== "object") return false;
      const entry = item as Record<string, unknown>;
      return typeof entry["novelId"] === "string" && typeof entry["chapterId"] === "string" && typeof entry["title"] === "string" && typeof entry["error"] === "string";
    })) return null;
    return data as OffloadResume;
  } catch { return null; }
}

export function summarizeOffloadProgress(state: OffloadResume, totalNovels: number) {
  return `${state.completedNovels}/${totalNovels} novels · ${state.processedChapters} chapters processed · ${state.failed.length} failed`;
}
