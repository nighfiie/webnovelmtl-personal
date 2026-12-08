import { describe, expect, it } from "vitest";
import { EMPTY_OFFLOAD_RESUME, parseOffloadResume, summarizeOffloadProgress } from "@/lib/all-novels-offload";

describe("all-novels offload resume state", () => {
  it("rejects missing, malformed, and incompatible records", () => {
    expect(parseOffloadResume(null)).toBeNull();
    expect(parseOffloadResume("{" )).toBeNull();
    expect(parseOffloadResume(JSON.stringify({ ...EMPTY_OFFLOAD_RESUME, version: 2 }))).toBeNull();
  });

  it("parses and summarizes saved progress", () => {
    const state = { ...EMPTY_OFFLOAD_RESUME, novelCursor: "n1", currentNovelId: "n2", processedChapters: 3, failed: [{ novelId: "n2", chapterId: "c1", title: "Chapter 1", error: "Upload failed" }] };
    expect(parseOffloadResume(JSON.stringify(state))).toEqual(state);
    expect(summarizeOffloadProgress(state, 10)).toBe("0/10 novels · 3 chapters processed · 1 failed");
  });
});
