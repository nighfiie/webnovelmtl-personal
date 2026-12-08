import { describe, expect, it } from "vitest";
import { formatCachedLength, summarizeChapter } from "@/lib/chapter-summary";

describe("chapter summary metadata", () => {
  it("distinguishes a known-empty chapter from an unscanned chapter", () => {
    const summary = summarizeChapter(null, "  ", "2025-01-01T00:00:00.000Z");
    expect(summary.content_original_present).toBe(false);
    expect(summary.content_translated_present).toBe(false);
    expect(summary.content_original_length).toBe(0);
    expect(summary.summary_updated_at).toBe("2025-01-01T00:00:00.000Z");
    expect(formatCachedLength(null, null, false)).toBe("Unknown");
    expect(formatCachedLength(summary.content_original_length, summary.content_original_length_unit, true)).toBe("0 words");
  });

  it("uses the existing CJK character and Latin word measurements", () => {
    const summary = summarizeChapter("中文内容", "A translated chapter with five words", "stamp");
    expect(summary.content_original_length_unit).toBe("characters");
    expect(summary.content_original_length).toBe(4);
    expect(summary.content_translated_length_unit).toBe("words");
    expect(summary.content_translated_length).toBe(6);
    expect(summary.content_original_present).toBe(true);
    expect(summary.content_translated_present).toBe(true);
  });
});
