import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { chapterR2Storage } from "@/lib/chapter-r2-s3.server";
import { chapterObjectKey, isChapterObjectKey, parseStoredChapterContent, verifyStoredChapterContent, type StoredChapterContent } from "@/lib/chapter-content.r2";

interface ChapterContentInput { novelId: string; chapterId: string; storagePath: string }
interface StoreChapterContentInput extends Omit<ChapterContentInput, "storagePath"> { original: string | null; translated: string | null; updatedAt?: string }


export const readChapterContentFromR2 = createServerFn({ method: "GET" })
  .inputValidator((input: ChapterContentInput) => {
    if (!isChapterObjectKey(input.storagePath, input.novelId, input.chapterId)) throw new Error("Invalid R2 chapter path");
    return input;
  })
  .handler(async ({ data }) => {
    const object = await chapterR2Storage().get(data.storagePath);
    if (object === null) throw new Error("Chapter content was not found in R2");
    return parseStoredChapterContent(JSON.parse(object));
  });

export const storeChapterContentInR2 = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: StoreChapterContentInput) => {
    chapterObjectKey(input.novelId, input.chapterId);
    if (input.original !== null && typeof input.original !== "string") throw new Error("Invalid original chapter content");
    if (input.translated !== null && typeof input.translated !== "string") throw new Error("Invalid translated chapter content");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (roleError || !isAdmin) throw new Error("Admin access required");
    const key = chapterObjectKey(data.novelId, data.chapterId);
    const storage = chapterR2Storage();
    const content: StoredChapterContent = { original: data.original, translated: data.translated, updated_at: data.updatedAt ?? new Date().toISOString() };
    await storage.put(key, JSON.stringify(content));
    const verification = await storage.get(key);
    if (verification === null) throw new Error("R2 upload could not be verified");
    if (!verifyStoredChapterContent(content, parseStoredChapterContent(JSON.parse(verification)))) {
      throw new Error("R2 upload verification did not match the chapter content");
    }
    return { key, content };
  });

export const deleteChapterContentFromR2 = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: ChapterContentInput) => {
    if (!isChapterObjectKey(input.storagePath, input.novelId, input.chapterId)) throw new Error("Invalid R2 chapter path");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (roleError || !isAdmin) throw new Error("Admin access required");
    await chapterR2Storage().delete(data.storagePath);
    return { deleted: true };
  });
