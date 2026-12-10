import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { ChapterSummaryCache } from "@/lib/chapter-summary";
import { bulkChapterUpdateSchema } from "@/lib/chapter-ordering";

export async function updateChaptersInBulk(novelId: string, input: unknown) {
  const payload = bulkChapterUpdateSchema.parse(input);
  const db = supabase as unknown as SupabaseClient;
  const { error } = await db.rpc("bulk_update_chapters", { p_novel_id: novelId, p_chapters: payload.chapters });
  if (error) throw error;
}

export const ADMIN_CHAPTER_PAGE_SIZE = 100;
export type AdminChapterFilter = "all" | "translated" | "untranslated";
export type ChapterMetadata = { id: string; novel_id: string; number: number; reading_order: number; source_number: string | null; display_number: string | null; display_label?: string | null; title: string };
export type AdminChapterRow = ChapterMetadata & ChapterSummaryCache;

const summaryDb = supabase as unknown as SupabaseClient;

export function chapterPageRange(page: number, pageSize = ADMIN_CHAPTER_PAGE_SIZE) {
  const safePage = Math.max(0, Math.floor(page));
  return { from: safePage * pageSize, to: (safePage + 1) * pageSize - 1 };
}

export function chapterPageCount(total: number, pageSize = ADMIN_CHAPTER_PAGE_SIZE) {
  return Math.max(1, Math.ceil(total / pageSize));
}

function searchExpression(search: string) {
  const value = search.trim().replace(/[\\%_*,()\"']/g, " ").trim();
  if (!value) return null;
  const number = Number(value);
  const title = `title.ilike.%${value}%`;
  return Number.isFinite(number) ? `${title},number.eq.${number}` : title;
}

export function adminChapterPageOptions(novelId: string, page: number, search: string, filter: AdminChapterFilter) {
  const { from, to } = chapterPageRange(page);
  return queryOptions({
    queryKey: ["admin-chapters", novelId, page, search.trim(), filter],
    enabled: Boolean(novelId),
    queryFn: async () => {
      let query = summaryDb.from("chapters").select("id, novel_id, number, reading_order, source_number, display_number, display_label, title, content_original_present, content_original_length, content_original_length_unit, content_translated_present, content_translated_length, content_translated_length_unit, summary_updated_at", { count: "exact" }).eq("novel_id", novelId);
      const expression = searchExpression(search);
      if (expression) query = query.or(expression);
      if (filter === "translated") query = query.eq("content_translated_present", true);
      if (filter === "untranslated") query = query.eq("content_translated_present", false);
      const { data, error, count } = await query.order("reading_order", { ascending: true }).range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as AdminChapterRow[], total: count ?? 0 };
    },
  });
}

export async function loadChapterMetadata(novelId: string, selectedIds?: string[]): Promise<ChapterMetadata[]> {
  if (selectedIds) {
    if (!selectedIds.length) return [];
    const { data, error } = await supabase.from("chapters").select("id, novel_id, number, reading_order, source_number, display_number, display_label, title").eq("novel_id", novelId).in("id", selectedIds).order("reading_order", { ascending: true });
    if (error) throw error;
    return (data ?? []) as ChapterMetadata[];
  }
  const rows: ChapterMetadata[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("chapters").select("id, novel_id, number, reading_order, source_number, display_number, display_label, title").eq("novel_id", novelId).order("reading_order", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    rows.push(...(data ?? []) as ChapterMetadata[]);
    if ((data?.length ?? 0) < 1000) return rows;
  }
}
