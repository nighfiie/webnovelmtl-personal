export type StoredChapterContent = { original: string | null; translated: string | null; updated_at: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function chapterObjectKey(novelId: string, chapterId: string, version = crypto.randomUUID()) {
  if (!UUID.test(novelId) || !UUID.test(chapterId) || !UUID.test(version)) throw new Error("Invalid novel, chapter, or version ID");
  return `novels/${novelId}/chapters/${chapterId}/${version}.json`;
}

export function isChapterObjectKey(key: string, novelId: string, chapterId: string) {
  if (!UUID.test(novelId) || !UUID.test(chapterId)) return false;
  return key.startsWith(`novels/${novelId}/chapters/${chapterId}/`) && /^novels\/[0-9a-f-]{36}\/chapters\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.json$/i.test(key);
}

export function parseStoredChapterContent(value: unknown): StoredChapterContent {
  if (!value || typeof value !== "object") throw new Error("Invalid R2 chapter object");
  const content = value as Record<string, unknown>;
  const original = content["original"];
  const translated = content["translated"];
  const updatedAt = content["updated_at"];
  if ((original !== null && typeof original !== "string") || (translated !== null && typeof translated !== "string") || typeof updatedAt !== "string") {
    throw new Error("Invalid R2 chapter object");
  }
  return { original: original as string | null, translated: translated as string | null, updated_at: updatedAt };
}

export function verifyStoredChapterContent(expected: StoredChapterContent, stored: StoredChapterContent) {
  return expected.original === stored.original && expected.translated === stored.translated && expected.updated_at === stored.updated_at;
}
