import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const ADMIN_CHAPTER_PAGE_SIZE = 100;
export type AdminChapterFilter = "all" | "translated" | "untranslated";
export type AdminChapterRow = { id: string; novel_id: string; number: number; title: string };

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
      let query = supabase.from("chapters").select("id, novel_id, number, title", { count: "exact" }).eq("novel_id", novelId);
      const expression = searchExpression(search);
      if (expression) query = query.or(expression);
      if (filter === "translated") query = query.not("content_translated", "is", null).neq("content_translated", "");
      if (filter === "untranslated") query = query.is("content_translated", null);
      const { data, error, count } = await query.order("number", { ascending: true }).range(from, to);
      if (error) throw error;
      return { rows: (data ?? []) as AdminChapterRow[], total: count ?? 0 };
    },
  });
}

export async function loadChapterMetadata(novelId: string, selectedIds?: string[]) {
  if (selectedIds) {
    if (!selectedIds.length) return [];
    const { data, error } = await supabase.from("chapters").select("id, novel_id, number, title").eq("novel_id", novelId).in("id", selectedIds).order("number", { ascending: true });
    if (error) throw error;
    return (data ?? []) as AdminChapterRow[];
  }
  const rows: AdminChapterRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("chapters").select("id, novel_id, number, title").eq("novel_id", novelId).order("number", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    rows.push(...(data ?? []) as AdminChapterRow[]);
    if ((data?.length ?? 0) < 1000) return rows;
  }
}
