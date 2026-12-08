import { describe, expect, it } from "vitest";
import { chapterObjectKey, isChapterObjectKey, parseStoredChapterContent, verifyStoredChapterContent, type StoredChapterContent } from "@/lib/chapter-content.r2";

const novelId = "123e4567-e89b-42d3-a456-426614174000";
const chapterId = "123e4567-e89b-42d3-a456-426614174001";
const version = "123e4567-e89b-42d3-a456-426614174002";

describe("R2 chapter object helpers", () => {
  it("uses a stable novel/chapter prefix with a versioned object key", () => {
    const key = chapterObjectKey(novelId, chapterId, version);
    expect(key).toBe(`novels/${novelId}/chapters/${chapterId}/${version}.json`);
    expect(isChapterObjectKey(key, novelId, chapterId)).toBe(true);
    expect(isChapterObjectKey(key, novelId, version)).toBe(false);
  });

  it("rejects malformed ids and malformed chapter payloads", () => {
    expect(() => chapterObjectKey("bad", chapterId, version)).toThrow("Invalid");
    expect(() => parseStoredChapterContent({ original: 1, translated: null, updated_at: "stamp" })).toThrow("Invalid R2 chapter object");
  });

  it("verifies both chapter bodies and the stored timestamp", () => {
    const content: StoredChapterContent = { original: "原文", translated: "English", updated_at: "stamp" };
    expect(parseStoredChapterContent(content)).toEqual(content);
    expect(verifyStoredChapterContent(content, content)).toBe(true);
    expect(verifyStoredChapterContent(content, { ...content, translated: "different" })).toBe(false);
  });
});
