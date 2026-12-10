import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { deleteChapterContentFromR2, readChapterContentFromR2, storeChapterContentInR2 } from "@/lib/chapter-content.functions";
import { summarizeChapter } from "@/lib/chapter-summary";

export type ChapterContentFields = { content_original: string | null; content_translated: string | null };
export type ChapterStorageRow = ChapterContentFields & { id: string; novel_id: string; content_storage_path?: string | null; content_storage_status?: string | null };
type SaveChapterInput = { novelId: string; number: number; title: string; sourceUrl?: string | null; original: string | null; translated: string | null; readingOrder?: number; sourceNumber?: string | null; displayNumber?: string | null; updatedAt?: string };
const storageDb = supabase as unknown as SupabaseClient;

export async function loadChapterBody<T extends ChapterStorageRow>(chapter: T): Promise<T & ChapterContentFields> {
  if (chapter.content_storage_status !== "r2" || !chapter.content_storage_path) return chapter;
  try { const stored = await readChapterContentFromR2({ data: { novelId: chapter.novel_id, chapterId: chapter.id, storagePath: chapter.content_storage_path } }); return { ...chapter, content_original: stored.original, content_translated: stored.translated }; }
  catch (error) { if (chapter.content_original || chapter.content_translated) return chapter; throw error; }
}

export async function saveChapterContentToR2(input: SaveChapterInput) {
  const { data: current, error: lookupError } = await storageDb.from("chapters").select("id, source_url, content_storage_path, content_storage_status").eq("novel_id", input.novelId).eq("number", input.number).maybeSingle();
  if (lookupError) throw lookupError;
  let readingOrder = input.readingOrder;
  if (!current && readingOrder == null) { const { data: latest, error } = await storageDb.from("chapters").select("reading_order").eq("novel_id", input.novelId).order("reading_order", { ascending: false }).limit(1).maybeSingle(); if (error) throw error; readingOrder = (latest?.reading_order ?? 0) + 1000; }
  const id = current?.id ?? crypto.randomUUID(); const updatedAt = input.updatedAt ?? new Date().toISOString();
  const stored = await storeChapterContentInR2({ data: { novelId: input.novelId, chapterId: id, original: input.original, translated: input.translated, updatedAt } });
  const row = { novel_id: input.novelId, number: input.number, ...(current ? {} : { reading_order: readingOrder!, source_number: input.sourceNumber ?? String(input.number), display_number: input.displayNumber ?? String(input.number) }), ...(current && input.readingOrder != null ? { reading_order: input.readingOrder } : {}), ...(input.sourceNumber !== undefined ? { source_number: input.sourceNumber } : {}), ...(input.displayNumber !== undefined ? { display_number: input.displayNumber } : {}), title: input.title, source_url: input.sourceUrl !== undefined ? input.sourceUrl : current?.source_url ?? null, content_original: null, content_translated: null, content_storage_path: stored.key, content_storage_status: "r2", content_storage_updated_at: updatedAt, ...summarizeChapter(input.original, input.translated, updatedAt), updated_at: updatedAt };
  const result = current ? await storageDb.from("chapters").update(row).eq("id", id) : await storageDb.from("chapters").insert({ ...row, id });
  if (result.error) { try { await deleteChapterContentFromR2({ data: { novelId: input.novelId, chapterId: id, storagePath: stored.key } }); } catch (error) { console.warn("Could not remove unreferenced R2 chapter version", error); } throw result.error; }
  if (current?.content_storage_path && current.content_storage_path !== stored.key) { try { await deleteChapterContentFromR2({ data: { novelId: input.novelId, chapterId: id, storagePath: current.content_storage_path } }); } catch (error) { console.warn("Could not remove replaced R2 chapter version", error); } }
  return { id, storagePath: stored.key, updatedAt };
}

export async function updateChapterNumberSafely(input: { novelId: string; chapterId: string; number: number; title: string; shift: boolean }) {
  const { error } = await storageDb.rpc("admin_update_chapter_number", { p_novel_id: input.novelId, p_chapter_id: input.chapterId, p_number: input.number, p_title: input.title, p_shift: input.shift });
  if (error) throw error;
}

export async function loadChapterForProcessing(novelId: string, chapterId: string) {
  const { data, error } = await storageDb.from("chapters").select("id, novel_id, number, title, content_original, content_translated, content_storage_path, content_storage_status").eq("novel_id", novelId).eq("id", chapterId).maybeSingle();
  if (error) throw error; if (!data) throw new Error("Chapter no longer exists"); return loadChapterBody(data as ChapterStorageRow & { number: number; title: string });
}
export async function countLegacyChapters(novelId: string) { const { count, error } = await storageDb.from("chapters").select("id", { count: "exact", head: true }).eq("novel_id", novelId).or("content_storage_status.is.null,content_storage_status.eq.postgres"); if (error) throw error; return count ?? 0; }
export async function loadLegacyChapterBatch(novelId: string, afterId: string | null, limit: number) { let query = storageDb.from("chapters").select("id, novel_id, number, title, content_original, content_translated, content_storage_path, content_storage_status, updated_at").eq("novel_id", novelId).or("content_storage_status.is.null,content_storage_status.eq.postgres"); if (afterId) query = query.gt("id", afterId); const { data, error } = await query.order("id", { ascending: true }).range(0, limit - 1); if (error) throw error; return (data ?? []) as Array<ChapterStorageRow & { number: number; title: string; updated_at: string }>; }
export async function markChapterOffloaded(chapter: ChapterStorageRow & { updated_at: string }, storagePath: string) { const { data, error } = await storageDb.from("chapters").update({ content_storage_path: storagePath, content_storage_status: "r2", content_storage_updated_at: new Date().toISOString(), content_original: null, content_translated: null, ...summarizeChapter(chapter.content_original, chapter.content_translated) }).eq("id", chapter.id).eq("updated_at", chapter.updated_at).select("id").maybeSingle(); if (error) throw error; if (!data) throw new Error("Chapter changed during offload; its Supabase text was retained"); }
export async function restoreChapterBodyToPostgres(chapter: ChapterStorageRow) { if (!chapter.content_storage_path) throw new Error("This chapter has no R2 object to restore"); const stored = await readChapterContentFromR2({ data: { novelId: chapter.novel_id, chapterId: chapter.id, storagePath: chapter.content_storage_path } }); const { error } = await storageDb.from("chapters").update({ content_original: stored.original, content_translated: stored.translated, content_storage_status: "postgres", content_storage_updated_at: new Date().toISOString(), ...summarizeChapter(stored.original, stored.translated) }).eq("id", chapter.id); if (error) throw error; return stored; }
export async function deleteChaptersAndContent(ids: string[], novelId: string, compact = false) {
  const { data: rows, error } = await storageDb.rpc("admin_delete_chapters_cascade", { p_novel_id: novelId, p_chapter_ids: ids, p_compact: compact }); if (error) throw error;
  const cleanup = await Promise.allSettled(((rows ?? []) as Array<{ id: string; novel_id: string; content_storage_path: string | null; content_storage_status: string | null }>).filter(row => row.content_storage_status === "r2" && row.content_storage_path).map(row => deleteChapterContentFromR2({ data: { novelId: row.novel_id, chapterId: row.id, storagePath: row.content_storage_path! } })));
  return cleanup.filter(result => result.status === "rejected").length;
}
