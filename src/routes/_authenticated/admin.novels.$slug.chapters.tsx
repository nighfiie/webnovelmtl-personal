import { ThemePicker } from "@/components/SiteTheme";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, Edit3, ExternalLink, Languages, Plus, RotateCcw, Settings2, Square, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { formatTextLength } from "@/lib/catalog";
import { cleanChapterText, type ChapterRecord, type NovelRecord } from "@/lib/novels";
import { parseCsv } from "@/lib/migration-csv";
import { fetchChapterContent, type ScraperEngine } from "@/lib/scraper.functions";
import { ContentPlacementSelect } from "@/components/ContentPlacementSelect";
import { placeChapterContent, type ContentPlacement } from "@/lib/chapter-language";
import { crawlDelayBefore } from "@/lib/crawl-utils";
import { SelectorProfiles, useSelectorProfiles } from "@/components/admin/SelectorProfiles";
import { JobActivity, JobLog } from "@/components/admin/JobActivity";
import { matchProfile } from "@/lib/scraper-profiles";
import { stitchChapterPages } from "@/lib/chapter-stitching";
import { prependJobLog, type JobLogEntry } from "@/lib/job-log";
import { BulkTranslationDialog, type BulkTranslationOptions } from "@/components/admin/BulkTranslationDialog";
import { useTranslationCleanup } from "@/hooks/use-translation-cleanup";
import { cleanTranslationBody, planTranslation } from "@/lib/translation-job";
import { collectChapterPages } from "@/lib/chapter-navigation";
import { GENRE_PRESETS, type GenrePreset } from "@/lib/translation-prompts";
import type { AiProvider } from "@/lib/ai-translate.functions";
import {
  loadLocalLlmConfig,
  saveLocalLlmConfig,
  translateChapterText,
  ENGINE_LABELS,
  loadAiSettings,
  saveAiSettings,
  type AiTranslationSettings,
  type LocalLlmConfig,
  type TranslationEngine,
} from "@/lib/translator";

export const Route = createFileRoute("/_authenticated/admin/novels/$slug/chapters")({
  head: () => ({
    meta: [
      { title: "Manage Chapters — ReadNovel Admin" },
      { name: "description", content: "Import, bulk edit, delete, and translate novel chapters." },
      { property: "og:title", content: "Manage Chapters — ReadNovel Admin" },
      { property: "og:description", content: "Import, bulk edit, delete, and translate novel chapters." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminChaptersPage,
});

function AdminChaptersPage() {
  const { slug } = Route.useParams();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "translated" | "untranslated">("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNumber, setEditNumber] = useState("");
  const [editTitle, setEditTitle] = useState("");

  // Add Chapter Modal
  const [addOpen, setAddOpen] = useState(false);
  const [newNum, setNewNum] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newOriginal, setNewOriginal] = useState("");

  // Importer Modal
  const [placement, setPlacement] = useState<ContentPlacement>("auto");
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<"url" | "crawl" | "csv">("url");
  const [crawlStartUrl, setCrawlStartUrl] = useState("");
  const [crawlMax, setCrawlMax] = useState("50");
  const [crawlDelay, setCrawlDelay] = useState("2.5");
  const [crawlPauseEvery, setCrawlPauseEvery] = useState("10");
  const [crawlPauseSecs, setCrawlPauseSecs] = useState("10");
  const [crawlNextText, setCrawlNextText] = useState("");
  const [crawlRemove, setCrawlRemove] = useState("");
  const crawlAbortRef = useRef(false);
  const [scraperEngine, setScraperEngine] = useState<ScraperEngine>("fallback");
  const [firecrawlKey, setFirecrawlKey] = useState("");
  const [importUrls, setImportUrls] = useState("");
  const [startChapterNum, setStartChapterNum] = useState("1");
  const [importing, setImporting] = useState(false);
  const profileSettings = useSelectorProfiles();
  const [stitchPages, setStitchPages] = useState(true);
  const [importLogs, setImportLogs] = useState<JobLogEntry[]>([]);
  const [translateLogs, setTranslateLogs] = useState<JobLogEntry[]>([]);
  const logId = useRef(0);
  const logImport = (message: string, status: JobLogEntry["status"] = "info") => { const entry = { id: ++logId.current, message, status }; setImportLogs(prev => prependJobLog(prev, entry)); };
  const logTranslate = (message: string, status: JobLogEntry["status"] = "info") => { const entry = { id: ++logId.current, message, status }; setTranslateLogs(prev => prependJobLog(prev, entry)); };
  const chapterLengths = (fields: { content_original?: string | null; content_translated?: string | null }) => [fields.content_original ? `Original: ${formatTextLength(fields.content_original)}` : "", fields.content_translated ? `Translated: ${formatTextLength(fields.content_translated)}` : ""].filter(Boolean).join(" · ") || "Empty";
  const scrapeChapter = (url: string, crawl = false) => stitchChapterPages(url, async pageUrl => {
    const profile = matchProfile(pageUrl, profileSettings.profiles);
    return fetchChapterContent({ data: { url: pageUrl, engine: scraperEngine,
      ...(profile ? { profile } : {}),
      ...(firecrawlKey.trim() ? { firecrawlApiKey: firecrawlKey.trim() } : {}),
      ...(crawl && crawlNextText.trim() ? { nextLinkText: crawlNextText.trim() } : {}),
      removePhrases: crawlRemove.split(/\r?\n/).map(l => l.trim()).filter(Boolean),
    } });
  }, { enabled: stitchPages, stopped: () => crawlAbortRef.current, delayMs: Math.max(0, Number(crawlDelay) || 0) * 1000,
    onPage: (pageUrl, page, number) => logImport(`Fetched page ${number}: ${page.title} · ${formatTextLength(page.content)} · ${pageUrl}`),
  });
  const [importProgress, setImportProgress] = useState<string | null>(null);

  // Translation & LM Studio Settings
  const [translateEngine, setTranslateEngine] = useState<TranslationEngine>("google");
  const [llmOpen, setLlmOpen] = useState(false);
  const [llmConfig, setLlmConfig] = useState<LocalLlmConfig>(() => loadLocalLlmConfig());
  const [aiSettings, setAiSettings] = useState<AiTranslationSettings>(() => loadAiSettings());
  const [bulkTranslating, setBulkTranslating] = useState(false);
  const [translateProgress, setTranslateProgress] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [translateOpen, setTranslateOpen] = useState(false);
  const [translateOptions, setTranslateOptions] = useState<BulkTranslationOptions>({ scope: "range", from: "1", to: "1000", selectedIds: [], overwrite: false, stopOnError: false });
  const { cleanup, setCleanup } = useTranslationCleanup(slug);
  const [failedIds, setFailedIds] = useState<string[]>([]);
  const [translationPaused, setTranslationPaused] = useState(false);
  const pausedRef = useRef(false);
  const toggleTranslationPause = () => { pausedRef.current = !pausedRef.current; setTranslationPaused(pausedRef.current); };
  const openTranslation = (scope: BulkTranslationOptions["scope"] = "range") => {
    setTranslateOptions(prev => ({ ...prev, scope, selectedIds }));
    setTranslateOpen(true);
  };

  const { data: novel } = useQuery({
    queryKey: ["novel", slug],
    queryFn: async () => {
      const { data, error } = await supabase.from("novels").select("*").eq("slug", slug).maybeSingle();
      if (error) throw error;
      return data as NovelRecord | null;
    },
  });

  const { data: chapters = [], isLoading } = useQuery({
    queryKey: ["admin-chapters", novel?.id],
    enabled: Boolean(novel?.id),
    queryFn: async () => {
      return collectChapterPages(async (from, to) => {
      const { data, error } = await supabase
        .from("chapters")
        .select("id, novel_id, number, title, content_translated, content_original, source_url, created_at, updated_at")
        .eq("novel_id", novel?.id ?? "")
        .order("number", { ascending: true })
        .range(from, to);
      if (error) throw error;
      return (data ?? []) as ChapterRecord[];
      }, 100);
    },
  });

  const addChapterMutation = useMutation({
    mutationFn: async () => {
      if (!novel) throw new Error("Novel not loaded");
      const num = Number(newNum || (chapters.length ? Math.max(...chapters.map((c) => Number(c.number))) + 1 : 1));
      const { error } = await supabase.from("chapters").insert({
        novel_id: novel.id,
        number: num,
        title: newTitle.trim() || `Chapter ${num}`,
        content_original: newOriginal.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Chapter added");
      setAddOpen(false);
      setNewNum("");
      setNewTitle("");
      setNewOriginal("");
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to add chapter"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("chapters").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Deleted selected chapter(s)");
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  const quickEditMutation = useMutation({
    mutationFn: async ({ ch, num, title }: { ch: ChapterRecord; num: number; title: string }) => {
      if (!novel) throw new Error("Novel not loaded");
      const existing = chapters.find((c) => c.id !== ch.id && c.number === num);
      if (existing) {
        await renumberSubsequentChapters(novel.id, num, ch.id);
      }
      const { error } = await supabase
        .from("chapters")
        .update({ number: num, title, updated_at: new Date().toISOString() })
        .eq("id", ch.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Chapter updated");
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update chapter"),
  });

  const startEditing = (ch: ChapterRecord) => {
    setEditingId(ch.id);
    setEditNumber(String(ch.number));
    setEditTitle(ch.title);
  };

  const handleQuickCancel = () => {
    setEditingId(null);
    setEditNumber("");
    setEditTitle("");
  };

  const renumberSubsequentChapters = async (novelId: string, newNumber: number, excludeId: string) => {
    const { data: conflicting, error } = await supabase
      .from("chapters")
      .select("id, number")
      .eq("novel_id", novelId)
      .gte("number", newNumber)
      .neq("id", excludeId)
      .order("number", { ascending: true });
    if (error) throw error;
    if (!conflicting?.length) return;
    const updates = conflicting.map((ch, index) => ({
      id: ch.id,
      number: newNumber + 1 + index,
    }));
    const { error: updateError } = await supabase.from("chapters").upsert(updates);
    if (updateError) throw updateError;
  };

  const handleQuickSave = async (ch: ChapterRecord) => {
    if (!novel) return;
    const num = Number(editNumber);
    if (!Number.isFinite(num) || num < 1) {
      toast.error("Invalid chapter number");
      return;
    }
    const title = editTitle.trim() || `Chapter ${num}`;
    await quickEditMutation.mutateAsync({ ch, num, title });
  };

  const handleUrlImport = async () => {
    if (!novel) return;
    const urls = importUrls
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter((u) => u.startsWith("http://") || u.startsWith("https://"));
    if (urls.length === 0) {
      toast.error("Paste at least one valid http(s) URL (one per line)");
      return;
    }

    crawlAbortRef.current = false;
    setImportLogs([]);
    setImporting(true);
    let currentNum = Number(startChapterNum) || 1;
    let successCount = 0;

    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      if (crawlAbortRef.current) break;
      if (!url) continue;
      setImportProgress(`Fetching ${i + 1} / ${urls.length}...`);
      try {
        logImport(`Importing Ch. ${currentNum} · ${url}`);
        const scraped = await scrapeChapter(url);
        const fields = placeChapterContent(scraped.content, placement, novel.original_language, novel.translated_language, novel.language_mode);
        const { error } = await supabase.from("chapters").upsert(
          {
            novel_id: novel.id,
            number: currentNum,
            title: scraped.title || `Chapter ${currentNum}`,
            ...fields,
            source_url: url,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "novel_id,number" },
        );
        if (error) throw error;
        logImport(`Ch. ${currentNum}: ${scraped.title} · ${chapterLengths(fields)} · ${scraped.pageCount} page(s)`, "success");
        successCount++;
        currentNum++;
      } catch (err) {
        logImport(`Ch. ${currentNum} · ${url}: ${err instanceof Error ? err.message : "Unknown error"}`, "error");
        toast.error(`Failed URL #${i + 1}: ${err instanceof Error ? err.message : "Unknown error"}`);
      }
    }

    setImporting(false);
    setImportProgress(`${crawlAbortRef.current ? "Stopped" : "Finished"} · ${successCount} chapter(s) imported`);
    if (successCount > 0) {
      toast.success(`Imported ${successCount} chapter(s)`);
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
      setImportOpen(false);
      setImportUrls("");
    }
  };

  const handleAutoCrawl = async () => {
    if (!novel) return;
    let url: string | null = crawlStartUrl.trim();
    if (!url.startsWith("http")) {
      toast.error("Enter the URL of the first chapter to crawl");
      return;
    }
    const max = Math.max(1, Number(crawlMax) || 1);
    const delayMs = Math.max(0, Number(crawlDelay) || 0) * 1000;
    const pauseEvery = Math.max(0, Number(crawlPauseEvery) || 0);
    const pauseMs = Math.max(0, Number(crawlPauseSecs) || 0) * 1000;
    const removePhrases = crawlRemove.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const seen = new Set<string>();
    crawlAbortRef.current = false;
    crawlAbortRef.current = false;
    setImportLogs([]);
    setImporting(true);
    let num = Number(startChapterNum) || 1;
    let ok = 0;
    for (let i = 0; i < max && url; i++) {
      if (crawlAbortRef.current) break;
      if (seen.has(url)) { logImport(`Repeated chapter link: ${url}`, "error"); break; }
      seen.add(url);
      const wait = crawlDelayBefore(i, delayMs, pauseEvery, pauseMs);
      if (wait > 0) {
        setImportProgress(`Waiting ${(wait / 1000).toFixed(1)}s before chapter ${i + 1}...`);
        await new Promise((r) => setTimeout(r, wait));
        if (crawlAbortRef.current) break;
      }
      setImportProgress(`Crawling chapter ${i + 1} / ${max} (Ch. ${num})...`);
      let scraped: Awaited<ReturnType<typeof scrapeChapter>> | null = null;
      for (let attempt = 0; attempt < 2 && !scraped; attempt++) {
        try {
          logImport(`Crawling Ch. ${num} · ${url}`);
          scraped = await scrapeChapter(url, true);
        } catch (err) {
          logImport(`Ch. ${num} · ${attempt === 0 ? "Retry" : "Failed"}: ${err instanceof Error ? err.message : "Fetch error"}`, "error");
          if (attempt === 1) toast.error(`Stopped at ${url}: ${err instanceof Error ? err.message : "error"}`);
          else await new Promise((r) => setTimeout(r, Math.max(delayMs, 3000)));
        }
      }
      if (!scraped) break;
      let contentFields: ReturnType<typeof placeChapterContent>;
      try {
        contentFields = placeChapterContent(scraped.content, placement, novel.original_language, novel.translated_language, novel.language_mode);
      } catch (err) {
        logImport(`Ch. ${num}: ${err instanceof Error ? err.message : "Language detection failed"}`, "error");
        toast.error(err instanceof Error ? err.message : "Language detection failed");
        break;
      }
      const { error } = await supabase.from("chapters").upsert(
        {
          novel_id: novel.id,
          number: num,
          title: scraped.title || `Chapter ${num}`,
          ...contentFields,
          source_url: url,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "novel_id,number" },
      );
      if (error) {
        logImport(`Ch. ${num}: ${error.message}`, "error");
        toast.error(error.message);
        break;
      }
      logImport(`Ch. ${num}: ${scraped.title} · ${chapterLengths(contentFields)} · ${scraped.pageCount} page(s)`, "success");
      ok++;
      num++;
      url = scraped.nextUrl;
      if (!url) toast.info("No next-chapter link found — crawl finished.");
    }
    setImporting(false);
    setImportProgress(`${crawlAbortRef.current ? "Stopped" : "Finished"} · ${ok} chapter(s) imported`);
    if (ok > 0) {
      toast.success(`Crawled ${ok} chapter(s)`);
      setStartChapterNum(String(num));
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
    }
  };

  const handleCsvUpload = async (file: File) => {
    if (!novel) return;
    crawlAbortRef.current = false;
    setImportLogs([]);
    setImporting(true);
    setImportProgress("Parsing CSV...");
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length === 0) throw new Error("No valid rows found in CSV");

      const batchSize = 50;
      let imported = 0;
      for (let i = 0; i < rows.length; i += batchSize) {
        if (crawlAbortRef.current) break;
        setImportProgress(`Uploading chapters ${i + 1}–${Math.min(i + batchSize, rows.length)} of ${rows.length}...`);
        const batch = rows.slice(i, i + batchSize).map((r) => ({
          novel_id: novel.id,
          number: Number(r["number"] || 0),
          title: (r["title"] || `Chapter ${r["number"]}`).trim(),
          content_original: r["content_original"] ? cleanChapterText(r["content_original"]) : null,
          content_translated: r["content_translated"]?.trim() || null,
          updated_at: new Date().toISOString(),
        }));
        const { error } = await supabase.from("chapters").upsert(batch, { onConflict: "novel_id,number" });
        if (error) throw error;
        for (const ch of batch) logImport(`Ch. ${ch.number}: ${ch.title} · ${chapterLengths(ch)}`, "success");
        imported += batch.length;
        setImportProgress(`${imported} / ${rows.length} chapters saved`);
      }
      toast.success(`Imported ${imported} chapters from CSV`);
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
      setImportOpen(false);
    } catch (err) {
      logImport(err instanceof Error ? err.message : "CSV import failed", "error");
      toast.error(err instanceof Error ? err.message : "CSV import failed");
    } finally {
      setImporting(false);
      logImport(crawlAbortRef.current ? "CSV import stopped" : "CSV import finished");
    }
  };

  let translationError: string | null = null;
  let translationPlan: ReturnType<typeof planTranslation<ChapterRecord>> | null = null;
  try { translationPlan = planTranslation(chapters, translateOptions); }
  catch (err) { translationError = err instanceof Error ? err.message : "Invalid chapter range"; }

  const handleBulkTranslate = async (retryIds?: string[]) => {
    if (bulkTranslating || !novel) return;
    const plan = retryIds ? planTranslation(chapters, { ...translateOptions, scope: "selected", selectedIds: retryIds }) : translationPlan;
    if (!plan || !plan.targets.length) return;
    if (translateOptions.overwrite && !window.confirm(`Replace translations for ${plan.targets.length} chapter(s)?`)) return;
    const targets = plan.targets;
    const controller = new AbortController();
    abortRef.current = controller;
    pausedRef.current = false;
    setTranslationPaused(false);
    setTranslateOpen(false);
    setTranslateLogs([]);
    setFailedIds([]);
    setBulkTranslating(true);
    let done = 0;
    let skipped = plan.skippedTranslated + plan.empty.length;
    const failed: string[] = [];
    let stoppedOnError = false;
    logTranslate(`${targets.length} queued · ${plan.skippedTranslated} already translated skipped · ${plan.empty.length} without original text skipped`);
    const waitForResume = async () => {
      while (pausedRef.current && !controller.signal.aborted) await new Promise(resolve => setTimeout(resolve, 200));
      if (controller.signal.aborted) throw new Error("Stopped");
    };
    try {
      for (let i = 0; i < targets.length; i++) {
        if (controller.signal.aborted) break;
        const queued = targets[i];
        if (!queued) continue;
        try {
          await waitForResume();
          // Check current saved state, not a snapshot taken before a long-running job.
          const { data: ch, error: readError } = await supabase.from("chapters").select("id, title, number, content_original, content_translated").eq("novel_id", novel.id).eq("id", queued.id).single();
          if (readError) throw readError;
          if (!translateOptions.overwrite && ch.content_translated?.trim()) { skipped++; logTranslate(`Ch. ${ch.number}: skipped, already translated`); continue; }
          const originalText = cleanTranslationBody(ch.content_original ?? "", [ch.title], cleanup);
          if (!originalText) { skipped++; logTranslate(`Ch. ${ch.number}: skipped, no original text after exclusions`); continue; }
          logTranslate(`Translating Ch. ${ch.number}: ${ch.title} · ${formatTextLength(originalText)}`);
          setTranslateProgress(`Translating Ch. ${ch.number} (${i + 1} / ${targets.length})...`);
          const run = async () => {
            await waitForResume();
            return translateChapterText({ text: originalText, engine: translateEngine, localLlmConfig: llmConfig, aiSettings, signal: controller.signal });
          };
          let translated: string;
          try { translated = await run(); }
          catch (err) {
            if (controller.signal.aborted) throw err;
            logTranslate(`Retrying Ch. ${ch.number} · ${formatTextLength(originalText)}`, "error");
            await new Promise(resolve => setTimeout(resolve, 3000));
            translated = await run();
          }
          let newTitle = ch.title;
          if (ch.title?.trim()) {
            await waitForResume();
            const t = await translateChapterText({ text: ch.title, engine: translateEngine, localLlmConfig: llmConfig, aiSettings, signal: controller.signal });
            newTitle = t.trim().split("\n")[0]?.trim() || ch.title;
          }
          translated = cleanTranslationBody(translated, [ch.title, newTitle], cleanup);
          if (!translated.trim()) throw new Error("Translation is empty after exclusions; existing text was kept");
          await waitForResume();
          const update = { title: newTitle, content_translated: translated, updated_at: new Date().toISOString() };
          const { error } = await supabase.from("chapters").update(update).eq("novel_id", novel.id).eq("id", ch.id);
          if (error) throw error;
          queryClient.setQueryData<ChapterRecord[]>(["admin-chapters", novel.id], prev => prev?.map(row => row.id === ch.id ? { ...row, ...update } : row));
          queryClient.invalidateQueries({ queryKey: ["admin-chapter", ch.id] });
          logTranslate(`Ch. ${ch.number}: ${newTitle} · Original: ${formatTextLength(originalText)} · Translated: ${formatTextLength(translated)}`, "success");
          done++;
        } catch (err) {
          if (controller.signal.aborted) break;
          failed.push(queued.id);
          setFailedIds([...failed]);
          logTranslate(`Ch. ${queued.number}: ${err instanceof Error ? err.message : "Translation error"}`, "error");
          if (translateOptions.stopOnError) { stoppedOnError = true; break; }
        }
      }
    } finally {
      const state = controller.signal.aborted || stoppedOnError ? "Stopped" : "Finished";
      const summary = `${state} · ${done} translated · ${skipped} skipped · ${failed.length} failed`;
      setTranslateProgress(summary);
      logTranslate(summary);
      setBulkTranslating(false);
      pausedRef.current = false;
      setTranslationPaused(false);
      abortRef.current = null;
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
      if (failed.length) toast.error(`${failed.length} chapter(s) failed. Successful translations were saved.`);
      else if (done) toast.success(`Translated ${done} chapter(s)`);
    }
  };

  const filtered = chapters.filter((c) => {
    if (filter === "translated" && !c.content_translated) return false;
    if (filter === "untranslated" && c.content_translated) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return c.title.toLowerCase().includes(q) || String(c.number).includes(q);
    }
    return true;
  });

  const PAGE_SIZE = 100;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const allSelected = visible.length > 0 && visible.every((c) => selectedIds.includes(c.id));

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3 max-w-6xl px-4 py-3">
          <ThemePicker />
          <div className="flex items-center gap-3">
            <Link to="/admin" className="inline-flex items-center gap-1.5 text-sm text-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4" /> Novels
            </Link>
            <span className="text-muted-foreground">/</span>
            <span className="text-sm font-medium text-foreground truncate max-w-xs">{novel?.title ?? slug}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setLlmOpen(true)} className="border-border gap-1.5 text-xs">
              <Settings2 className="h-3.5 w-3.5" /> Translation Settings
            </Button>
            <Button size="sm" variant="outline" disabled={bulkTranslating || isLoading || !chapters.length} onClick={() => openTranslation()} className="gap-1.5 text-xs"><Languages className="h-3.5 w-3.5" />Bulk Translate</Button>
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)} className="border-border gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Import Chapters
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5 text-xs">
              <Plus className="h-3.5 w-3.5" /> Add Chapter
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => (setSearch(e.target.value), setPage(0))}
              placeholder="Search chapter # or title..."
              className="w-56 bg-background border-border text-sm"
            />
            <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
              {(["all", "translated", "untranslated"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`rounded-md px-2.5 py-1 capitalize ${
                    filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-muted-foreground">
            Showing {visible.length ? safePage * PAGE_SIZE + 1 : 0}–{safePage * PAGE_SIZE + visible.length} of {filtered.length} ({chapters.length} total)
            {pageCount > 1 && (
              <span className="ml-3 inline-flex items-center gap-1">
                <button type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">Prev</button>
                <select aria-label="Chapter range" value={safePage} onChange={(e) => setPage(Number(e.target.value))} className="rounded border border-border bg-background px-1.5 py-0.5 text-foreground">
                  {Array.from({ length: pageCount }, (_, i) => {
                    const a = filtered[i * PAGE_SIZE]?.number; const b = filtered[Math.min(filtered.length, (i + 1) * PAGE_SIZE) - 1]?.number;
                    return <option key={i} value={i}>Ch. {a}–{b}</option>;
                  })}
                </select>
                <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">Next</button>
              </span>
            )}
          </div>
        </div>

        {/* Bulk Actions + Bulk Translate Bar */}
        {(selectedIds.length > 0 || bulkTranslating) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/10 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-primary">{selectedIds.length} selected</span>
              <select
                value={translateEngine}
                onChange={(e) => setTranslateEngine(e.target.value as TranslationEngine)}
                disabled={bulkTranslating}
                className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
              >
                {(Object.keys(ENGINE_LABELS) as TranslationEngine[]).map((k) => (
                  <option key={k} value={k}>{ENGINE_LABELS[k]}</option>
                ))}
              </select>

              {bulkTranslating ? (
                <Button size="sm" variant="destructive" onClick={() => abortRef.current?.abort()} className="h-7 gap-1 text-xs">
                  <Square className="h-3 w-3" /> Stop
                </Button>
              ) : (
                <Button size="sm" onClick={() => openTranslation("selected")} className="h-7 bg-success hover:bg-success/90 text-success-foreground gap-1 text-xs">
                  <Languages className="h-3.5 w-3.5" /> Bulk Translate
                </Button>
              )}
            </div>

            <Button
              size="sm"
              variant="destructive"
              disabled={bulkTranslating}
              className="h-7 text-xs gap-1"
              onClick={() => {
                if (window.confirm(`Delete ${selectedIds.length} selected chapter(s)?`)) {
                  deleteMutation.mutate(selectedIds);
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Bulk Delete
            </Button>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-background/60 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => setSelectedIds(e.target.checked ? [...new Set([...selectedIds, ...visible.map((c) => c.id)])] : selectedIds.filter((id) => !visible.some((c) => c.id === id)))}
                  />
                </th>
                <th className="p-3 w-20">#</th>
                <th className="p-3">Title</th>
                <th className="p-3">Translation</th>
                <th className="p-3">Length</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/80">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Loading chapters...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No chapters found.</td></tr>
              ) : (
                visible.map((ch) => {
                  const isEditing = editingId === ch.id;
                  return (
                    <tr key={ch.id} className="hover:bg-background/40">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(ch.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, ch.id] : prev.filter((id) => id !== ch.id),
                            )
                          }
                        />
                      </td>
                      {isEditing ? (
                        <td className="p-3">
                          <Input
                            type="number"
                            step="any"
                            value={editNumber}
                            onChange={(e) => setEditNumber(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleQuickSave(ch);
                              if (e.key === "Escape") handleQuickCancel();
                            }}
                            autoFocus
                            className="mt-1 bg-background border-border text-sm w-full"
                          />
                        </td>
                      ) : (
                        <td
                          className="p-3 tabular-nums text-foreground cursor-pointer hover:text-primary"
                          onClick={() => startEditing(ch)}
                        >
                          {ch.number}
                        </td>
                      )}
                      {isEditing ? (
                        <td className="p-3">
                          <Input
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleQuickSave(ch);
                              if (e.key === "Escape") handleQuickCancel();
                            }}
                            autoFocus
                            className="mt-1 bg-background border-border text-sm w-full"
                          />
                        </td>
                      ) : (
                        <td
                          className="p-3 font-medium text-foreground cursor-pointer hover:text-primary"
                          onClick={() => startEditing(ch)}
                        >
                          {ch.title}
                        </td>
                      )}
                      <td className="p-3">
                        {ch.content_translated ? (
                          <span className="rounded-full bg-success/15 px-2 py-0.5 text-xs text-success">Translated</span>
                        ) : (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Original only</span>
                        )}
                      </td>
                      <td className="p-3 text-xs tabular-nums text-muted-foreground">
                        {ch.content_original && <div>Orig: {formatTextLength(ch.content_original)}</div>}
                        {ch.content_translated && <div>Trans: {formatTextLength(ch.content_translated)}</div>}
                        {!ch.content_original && !ch.content_translated && <span className="text-destructive">Empty</span>}
                      </td>
                      <td className="p-3 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handleQuickSave(ch)}
                              disabled={quickEditMutation.isPending}
                              className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
                            >
                              {quickEditMutation.isPending ? "Saving..." : "Save"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleQuickCancel}
                              className="border-border gap-1.5"
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              to="/admin/novels/$slug/chapters/$chapterId"
                              params={{ slug, chapterId: ch.id }}
                              className="inline-flex items-center gap-1 rounded-md bg-primary/20 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/30"
                            >
                              <Edit3 className="h-3.5 w-3.5" /> Edit / Fetch / Translate
                            </Link>
                            <Link
                              to="/novel/$slug/chapter/$number"
                              params={{ slug, number: String(ch.number) }}
                              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="Read chapter"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Delete Chapter ${ch.number}?`)) {
                                  deleteMutation.mutate([ch.id]);
                                }
                              }}
                              className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              title="Delete chapter"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </main>

      <div className="admin-tools-shell fixed bottom-3 right-3 z-40 flex max-h-[70vh] w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2 overflow-y-auto">
        {!importOpen && (importing || importLogs.length > 0) && <JobActivity title="Chapter import" active={importing} progress={importProgress} entries={importLogs} onStop={() => { crawlAbortRef.current = true; }} onDismiss={() => setImportLogs([])} />}
        {(bulkTranslating || translateLogs.length > 0) && <>
          <JobActivity title="Bulk translation" active={bulkTranslating} progress={translationPaused ? `Paused · ${translateProgress ?? ""}` : translateProgress} entries={translateLogs} onStop={() => abortRef.current?.abort()} onDismiss={() => { setTranslateLogs([]); setFailedIds([]); }} paused={translationPaused} onPause={toggleTranslationPause} />
          {!bulkTranslating && failedIds.length > 0 && <Button variant="outline" onClick={() => void handleBulkTranslate(failedIds)}><RotateCcw className="mr-2 h-4 w-4" />Retry {failedIds.length} failed chapter(s)</Button>}
        </>}
      </div>

      <BulkTranslationDialog open={translateOpen} onOpenChange={setTranslateOpen} options={translateOptions} onOptionsChange={setTranslateOptions} engine={translateEngine} onEngineChange={setTranslateEngine} cleanup={cleanup} onCleanupChange={setCleanup}
        matched={translationPlan?.matched.length ?? 0} targets={translationPlan?.targets.length ?? 0} skipped={translationPlan?.skippedTranslated ?? 0} empty={translationPlan?.empty.length ?? 0} error={translationError} loading={isLoading || bulkTranslating}
        onStart={() => void handleBulkTranslate()} onSettings={() => { setTranslateOpen(false); setLlmOpen(true); }} />

      {/* Add Chapter Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="bg-card border-border text-foreground">
          <DialogHeader><DialogTitle>Add Chapter</DialogTitle></DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addChapterMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-[110px_1fr] gap-3">
              <div>
                <Label>Number</Label>
                <Input
                  type="number"
                  step="any"
                  value={newNum}
                  onChange={(e) => setNewNum(e.target.value)}
                  placeholder={String(chapters.length + 1)}
                  className="mt-1 bg-background border-border"
                />
              </div>
              <div>
                <Label>Title</Label>
                <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="mt-1 bg-background border-border" required />
              </div>
            </div>
            <div>
              <Label>Original Content</Label>
              <Textarea value={newOriginal} onChange={(e) => setNewOriginal(e.target.value)} rows={8} className="mt-1 bg-background border-border" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)} className="border-border">Cancel</Button>
              <Button type="submit" disabled={addChapterMutation.isPending} className="bg-primary hover:bg-primary/90 text-primary-foreground">Add Chapter</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Chapter Importer Modal */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="admin-tools-shell max-h-[90vh] overflow-y-auto max-w-xl bg-admin-surface border-admin-border text-admin-foreground">
          <DialogHeader><DialogTitle>Chapter Importer</DialogTitle></DialogHeader>
          <div className="flex gap-2 border-b border-border pb-3 text-xs">
            <button
              type="button"
              onClick={() => setImportTab("url")}
              className={`rounded-md px-3 py-1.5 font-medium ${importTab === "url" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}
            >
              Fetch from URL(s)
            </button>
            <button
              type="button"
              onClick={() => setImportTab("crawl")}
              className={`rounded-md px-3 py-1.5 font-medium ${importTab === "crawl" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}
            >
              Auto-Crawl
            </button>
            <button
              type="button"
              onClick={() => setImportTab("csv")}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 font-medium ${importTab === "csv" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}
            >
              <Upload className="h-3.5 w-3.5" /> Import CSV Export
            </button>
          </div>

          {importTab !== "csv" && <ContentPlacementSelect value={placement} onChange={setPlacement} disabled={importing} />}

          {importTab !== "csv" && <>
            <SelectorProfiles {...profileSettings} disabled={importing}/>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={stitchPages} disabled={importing} onChange={e => setStitchPages(e.target.checked)}/>Merge continuation pages</label>
          </>}
          {importTab === "crawl" ? (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Starts at the first chapter and keeps following the &quot;Next Chapter&quot; link until it reaches the limit or the last chapter.
              </p>
              <div>
                <Label>First chapter URL</Label>
                <Input value={crawlStartUrl} onChange={(e) => setCrawlStartUrl(e.target.value)} placeholder="https://example.com/novel/chapter-1" className="mt-1 bg-background border-border" />
              </div>
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-3">
                <div>
                  <Label>Crawler Engine</Label>
                  <select value={scraperEngine} onChange={(e) => setScraperEngine(e.target.value as ScraperEngine)} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground">
                    <option value="fallback">Built-in</option>
                    <option value="firecrawl">Firecrawl</option>
                  </select>
                </div>
                <div><Label>Start at Ch. #</Label><Input type="number" value={startChapterNum} onChange={(e) => setStartChapterNum(e.target.value)} className="mt-1 bg-background border-border" /></div>
                <div><Label>Max chapters</Label><Input type="number" value={crawlMax} onChange={(e) => setCrawlMax(e.target.value)} className="mt-1 bg-background border-border" /></div>
                <div><Label>Delay (seconds)</Label><Input type="number" step="0.5" value={crawlDelay} onChange={(e) => setCrawlDelay(e.target.value)} className="mt-1 bg-background border-border" /></div>
                <div><Label>Long pause every</Label><Input type="number" value={crawlPauseEvery} onChange={(e) => setCrawlPauseEvery(e.target.value)} className="mt-1 bg-background border-border" /></div>
                <div><Label>Long pause (sec)</Label><Input type="number" value={crawlPauseSecs} onChange={(e) => setCrawlPauseSecs(e.target.value)} className="mt-1 bg-background border-border" /></div>
              </div>
              {scraperEngine === "firecrawl" && (
                <div><Label>Firecrawl API Key (optional)</Label><Input type="password" value={firecrawlKey} onChange={(e) => setFirecrawlKey(e.target.value)} placeholder="fc-..." className="mt-1 bg-background border-border" /></div>
              )}
              <div>
                <Label>&quot;Next&quot; button text (optional, auto-detected if empty)</Label>
                <Input value={crawlNextText} onChange={(e) => setCrawlNextText(e.target.value)} placeholder="下一章 / Next Chapter" className="mt-1 bg-background border-border" />
              </div>
              <div>
                <Label>Remove lines containing (one per line: ads, watermarks, notes)</Label>
                <Textarea value={crawlRemove} onChange={(e) => setCrawlRemove(e.target.value)} rows={3} className="mt-1 bg-background border-border font-mono text-xs" />
              </div>
              {importProgress && <p className="text-xs text-primary">{importProgress}</p>}
              <div className="flex justify-end gap-2">
                {importing ? (
                  <Button type="button" variant="outline" onClick={() => { crawlAbortRef.current = true; }} className="border-border">Stop</Button>
                ) : (
                  <Button type="button" variant="outline" onClick={() => setImportOpen(false)} className="border-border">Close</Button>
                )}
                <Button type="button" disabled={importing} onClick={handleAutoCrawl} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                  {importing ? "Crawling..." : "Start Crawl"}
                </Button>
              </div>
            </div>
          ) : importTab === "url" ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Crawler Engine</Label>
                  <select
                    value={scraperEngine}
                    onChange={(e) => setScraperEngine(e.target.value as ScraperEngine)}
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground"
                  >
                    <option value="fallback">Built-in Fallback (No 3rd-party)</option>
                    <option value="firecrawl">Firecrawl Service</option>
                  </select>
                </div>
                <div>
                  <Label>Starting Chapter #</Label>
                  <Input
                    type="number"
                    value={startChapterNum}
                    onChange={(e) => setStartChapterNum(e.target.value)}
                    className="mt-1 bg-background border-border"
                  />
                </div>
              </div>

              {scraperEngine === "firecrawl" && (
                <div>
                  <Label>Firecrawl API Key (optional if configured on server)</Label>
                  <Input
                    type="password"
                    value={firecrawlKey}
                    onChange={(e) => setFirecrawlKey(e.target.value)}
                    placeholder="fc-..."
                    className="mt-1 bg-background border-border"
                  />
                </div>
              )}

              <div>
                <Label>Chapter URLs (one URL per line for single or bulk import)</Label>
                <Textarea
                  value={importUrls}
                  onChange={(e) => setImportUrls(e.target.value)}
                  rows={6}
                  placeholder={"https://example.com/chapter-1\nhttps://example.com/chapter-2"}
                  className="mt-1 bg-background border-border font-mono text-xs"
                />
              </div>

              {importProgress && <p className="text-xs text-primary">{importProgress}</p>}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setImportOpen(false)} className="border-border">Cancel</Button>
                <Button type="button" disabled={importing} onClick={handleUrlImport} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                  {importing ? "Importing..." : "Start Import"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Chapters CSV: comma or semicolon delimiters, with quoted multiline content.
              </p>
              <Input
                type="file"
                accept=".csv"
                disabled={importing}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleCsvUpload(file);
                }}
                className="bg-background border-border text-xs"
              />
              {importProgress && <p className="text-xs text-primary">{importProgress}</p>}
            </div>
          )}
          <JobLog entries={importLogs}/>
          {importing && <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => { crawlAbortRef.current = true; }}>Stop</Button><Button variant="outline" onClick={() => setImportOpen(false)}>Minimize</Button></div>}
        </DialogContent>
      </Dialog>

      {/* LM Studio Local LLM Settings Modal */}
      <Dialog open={llmOpen} onOpenChange={setLlmOpen}>
        <DialogContent className="bg-card border-border text-foreground">
          <DialogHeader><DialogTitle>Translation Settings</DialogTitle></DialogHeader>
          <div className="space-y-3 border-b border-border pb-4 max-h-[45vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Novel style</Label>
                <select value={aiSettings.genre} onChange={(e) => setAiSettings((s) => ({ ...s, genre: e.target.value as GenrePreset }))} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground">
                  {(Object.keys(GENRE_PRESETS) as GenrePreset[]).map((g) => <option key={g} value={g}>{GENRE_PRESETS[g].label}</option>)}
                </select>
              </div>
              <div>
                <Label>Translate into</Label>
                <Input value={aiSettings.targetLanguage} onChange={(e) => setAiSettings((s) => ({ ...s, targetLanguage: e.target.value }))} className="mt-1 bg-background border-border" />
              </div>
            </div>
            <div>
              <Label>Glossary (one per line: original = translation)</Label>
              <Textarea value={aiSettings.glossary} onChange={(e) => setAiSettings((s) => ({ ...s, glossary: e.target.value }))} rows={3} placeholder={"林动 = Lin Dong\n筑基 = Foundation Establishment"} className="mt-1 bg-background border-border font-mono text-xs" />
            </div>
            <div>
              <Label>Extra instructions (optional)</Label>
              <Textarea value={aiSettings.customInstructions} onChange={(e) => setAiSettings((s) => ({ ...s, customInstructions: e.target.value }))} rows={2} className="mt-1 bg-background border-border text-xs" />
            </div>
            <p className="text-xs text-muted-foreground">Your own provider keys are saved only in this browser.</p>
            {(["deepl", "openai", "anthropic", "gemini", "deepseek", "groq", "openrouter"] as AiProvider[]).map((p) => (
              <div key={p} className="grid grid-cols-2 gap-2">
                <Input type="password" value={aiSettings.keys[p] ?? ""} onChange={(e) => setAiSettings((s) => ({ ...s, keys: { ...s.keys, [p]: e.target.value } }))} placeholder={`${ENGINE_LABELS[p].replace(" (your key)", "")} API key`} className="bg-background border-border text-xs" />
                {p !== "deepl" && (
                  <Input value={aiSettings.models[p] ?? ""} onChange={(e) => setAiSettings((s) => ({ ...s, models: { ...s.models, [p]: e.target.value } }))} placeholder="Model (optional)" className="bg-background border-border text-xs" />
                )}
              </div>
            ))}
          </div>
          <p className="text-xs font-semibold text-foreground">Local LLM (LM Studio / Ollama)</p>
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Requests are sent directly from your browser to your local server. Make sure <strong>Enable CORS</strong> is turned on in LM Studio&apos;s Server settings.
            </p>
            <div>
              <Label>Base URL</Label>
              <Input
                value={llmConfig.baseUrl}
                onChange={(e) => setLlmConfig((c) => ({ ...c, baseUrl: e.target.value }))}
                placeholder="http://localhost:1234/v1"
                className="mt-1 bg-background border-border"
              />
            </div>
            <div>
              <Label>Model Name</Label>
              <Input
                value={llmConfig.model}
                onChange={(e) => setLlmConfig((c) => ({ ...c, model: e.target.value }))}
                placeholder="qwen2.5-7b-instruct"
                className="mt-1 bg-background border-border"
              />
            </div>
            <div>
              <Label>System Prompt</Label>
              <Textarea
                value={llmConfig.systemPrompt}
                onChange={(e) => setLlmConfig((c) => ({ ...c, systemPrompt: e.target.value }))}
                rows={4}
                className="mt-1 bg-background border-border text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setLlmOpen(false)} className="border-border">Cancel</Button>
              <Button
                type="button"
                onClick={() => {
                  saveLocalLlmConfig(llmConfig);
                  saveAiSettings(aiSettings);
                  toast.success("Translation settings saved");
                  setLlmOpen(false);
                }}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                Save Settings
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}