import { z } from "zod";

export const MAX_INGEST_BYTES = 1_000_000;
export const chapterIngestionSchema = z.object({
  novelSlug: z.string().trim().min(1).max(160).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  chapterNumber: z.number().int().positive().max(1_000_000),
  title: z.string().trim().min(1).max(300),
  content: z.string().trim().min(1).max(900_000),
  language: z.enum(["original", "translated"]),
  sourceUrl: z.string().url().max(2048).optional(),
});
export type ChapterIngestionInput = z.infer<typeof chapterIngestionSchema>;

export function safeSecretEqual(expected: string, provided: string) {
  const encoder = new TextEncoder();
  const a = encoder.encode(expected);
  const b = encoder.encode(provided);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}
