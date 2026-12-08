import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { textLength } from "@/lib/catalog";

export type ChapterLengthUnit = "characters" | "words";
export type ChapterSummaryCache = {
  content_original_present: boolean;
  content_original_length: number;
  content_original_length_unit: ChapterLengthUnit;
  content_translated_present: boolean;
  content_translated_length: number;
  content_translated_length_unit: ChapterLengthUnit;
  summary_updated_at: string;
};

export function summarizeChapter(original: string | null | undefined, translated: string | null | undefined, updatedAt = new Date().toISOString()): ChapterSummaryCache {
  const originalLength = textLength(original);
  const translatedLength = textLength(translated);
  return {
    content_original_present: Boolean(original?.trim()),
    content_original_length: originalLength.value,
    content_original_length_unit: originalLength.unit,
    content_translated_present: Boolean(translated?.trim()),
    content_translated_length: translatedLength.value,
    content_translated_length_unit: translatedLength.unit,
    summary_updated_at: updatedAt,
  };
}

export function formatCachedLength(value: number | null, unit: ChapterLengthUnit | null, known: boolean) {
  if (!known || value == null || !unit) return "Unknown";
  return `${value.toLocaleString()} ${unit}`;
}

export function withChapterSummary<T extends object>(row: T, original: string | null | undefined, translated: string | null | undefined) {
  return { ...row, ...summarizeChapter(original, translated) };
}

const summaryDb = supabase as unknown as SupabaseClient;

export async function updateChapterSummary(chapterId: string, summary: ChapterSummaryCache) {
  const { error } = await summaryDb.from("chapters").update(summary).eq("id", chapterId);
  if (error) throw error;
}

export type ChapterSummarySource = { id: string; number: number; title: string; content_original: string | null; content_translated: string | null };

export async function countUnscannedSummaries(novelId: string) {
  const { count, error } = await summaryDb.from("chapters").select("id", { count: "exact", head: true }).eq("novel_id", novelId).is("summary_updated_at", null);
  if (error) throw error;
  return count ?? 0;
}

export async function loadUnscannedSummaryBatch(novelId: string, afterId: string | null, limit: number): Promise<ChapterSummarySource[]> {
  let query = summaryDb.from("chapters").select("id, number, title, content_original, content_translated").eq("novel_id", novelId).is("summary_updated_at", null);
  if (afterId) query = query.gt("id", afterId);
  const { data, error } = await query.order("id", { ascending: true }).range(0, limit - 1);
  if (error) throw error;
  return (data ?? []) as ChapterSummarySource[];
}
