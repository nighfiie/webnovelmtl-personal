import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { chapterIngestionSchema, MAX_INGEST_BYTES, safeSecretEqual } from "@/lib/chapter-ingestion";
import { chapterObjectKey, type StoredChapterContent } from "@/lib/chapter-content.r2";
import { chapterR2Storage, getR2Config } from "@/lib/chapter-r2-s3.server";
import { summarizeChapter } from "@/lib/chapter-summary";

const db = supabaseAdmin as any;
const json = (body: object, status: number) => Response.json(body, { status });

export const Route = createFileRoute("/api/public/ingest-chapter")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const configuredSecret = process.env["CRAWL_SECRET"];
        if (!configuredSecret || configuredSecret.length < 32) return json({ success: false, error: "server_misconfigured", message: "Chapter ingestion is not configured." }, 503);
        const auth = request.headers.get("authorization") ?? "";
        const provided = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!provided || !safeSecretEqual(configuredSecret, provided)) return json({ success: false, error: "unauthorized", message: "Invalid ingestion credentials." }, 401);
        const length = Number(request.headers.get("content-length") ?? 0);
        if (length > MAX_INGEST_BYTES) return json({ success: false, error: "payload_too_large", message: "Request exceeds the 1 MB limit." }, 413);
        let raw: unknown;
        try {
          const text = await request.text();
          if (new TextEncoder().encode(text).byteLength > MAX_INGEST_BYTES) return json({ success: false, error: "payload_too_large", message: "Request exceeds the 1 MB limit." }, 413);
          raw = JSON.parse(text);
        } catch {
          return json({ success: false, error: "invalid_json", message: "Request body must be valid JSON." }, 400);
        }
        const parsed = chapterIngestionSchema.safeParse(raw);
        if (!parsed.success) return json({ success: false, error: "invalid_chapter", message: "Chapter fields are invalid.", details: parsed.error.flatten().fieldErrors }, 400);
        const input = parsed.data;
        try {
          const { data: novel, error: novelError } = await db.from("novels").select("id").eq("slug", input.novelSlug).maybeSingle();
          if (novelError) throw novelError;
          if (!novel) return json({ success: false, error: "unknown_novel", message: "No novel matches that slug." }, 404);
          const { data: current, error: lookupError } = await db.from("chapters").select("id, content_original, content_translated, content_storage_path, content_storage_status, source_url").eq("novel_id", novel.id).eq("number", input.chapterNumber).maybeSingle();
          if (lookupError) throw lookupError;
          const id = current?.id ?? crypto.randomUUID();
          const original = input.language === "original" ? input.content : current?.content_original ?? null;
          const translated = input.language === "translated" ? input.content : current?.content_translated ?? null;
          const updatedAt = new Date().toISOString();
          const rowBase = {
            novel_id: novel.id, number: input.chapterNumber, title: input.title,
            source_url: input.sourceUrl ?? current?.source_url ?? null,
            ...summarizeChapter(original, translated, updatedAt), updated_at: updatedAt,
          };
          let backend: "r2" | "postgres";
          let row: Record<string, any>;
          let key: string | null = null;
          try {
            getR2Config();
            key = chapterObjectKey(novel.id, id);
            const body: StoredChapterContent = { original, translated, updated_at: updatedAt };
            await chapterR2Storage().put(key, JSON.stringify(body));
            row = { ...rowBase, id, content_original: null, content_translated: null, content_storage_path: key, content_storage_status: "r2", content_storage_updated_at: updatedAt };
            backend = "r2";
          } catch (error) {
            if ((error instanceof Error) && error.message.startsWith("R2 storage is not configured.")) {
              row = { ...rowBase, id, content_original: original, content_translated: translated, content_storage_path: null, content_storage_status: "postgres", content_storage_updated_at: updatedAt };
              backend = "postgres";
            } else {
              throw error;
            }
          }
          const result = current
            ? await db.from("chapters").update(row).eq("id", id)
            : await db.from("chapters").insert(row);
          if (result.error) {
            if (key) await chapterR2Storage().delete(key).catch(() => undefined);
            throw new Error("Chapter metadata could not be saved.");
          }
          if (backend === "r2" && current?.content_storage_status === "r2" && current.content_storage_path && current.content_storage_path !== key) {
            await chapterR2Storage().delete(current.content_storage_path).catch(() => undefined);
          }
          return json({ success: true, chapterId: id, novelId: novel.id, chapterNumber: input.chapterNumber, storage: backend }, 200);
        } catch (error) {
          console.error("Authorized chapter ingestion failed", error);
          return json({ success: false, error: "storage_failure", message: error instanceof Error && error.message === "Chapter metadata could not be saved." ? error.message : "Chapter could not be stored. Check server storage configuration and try again." }, 500);
        }
      },
    },
  },
});
