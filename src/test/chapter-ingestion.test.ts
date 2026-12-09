import { describe, expect, it } from "vitest";
import { chapterIngestionSchema, MAX_INGEST_BYTES, safeSecretEqual } from "@/lib/chapter-ingestion";

describe("chapter ingestion boundary", () => {
  const valid = { novelSlug: "sample-novel", chapterNumber: 1, title: "Chapter 1", content: "Text", language: "original" };
  it("accepts a valid request and optional URL", () => {
    expect(chapterIngestionSchema.parse({ ...valid, sourceUrl: "https://example.com/chapter/1" }).chapterNumber).toBe(1);
  });
  it("rejects invalid chapter numbers, empty/oversized content, and unsupported languages", () => {
    expect(chapterIngestionSchema.safeParse({ ...valid, chapterNumber: 0 }).success).toBe(false);
    expect(chapterIngestionSchema.safeParse({ ...valid, content: " " }).success).toBe(false);
    expect(chapterIngestionSchema.safeParse({ ...valid, content: "x".repeat(900_001) }).success).toBe(false);
    expect(chapterIngestionSchema.safeParse({ ...valid, language: "unknown" }).success).toBe(false);
    expect(MAX_INGEST_BYTES).toBe(1_000_000);
  });
  it("compares credentials without early length-based return", () => {
    expect(safeSecretEqual("a-strong-secret", "a-strong-secret")).toBe(true);
    expect(safeSecretEqual("a-strong-secret", "wrong")).toBe(false);
    expect(safeSecretEqual("x", "xx")).toBe(false);
  });
});
