import { ThemePicker } from "@/components/SiteTheme";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, Edit3, ExternalLink, Languages, Plus, RotateCcw, Settings2, Square, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { formatTextLength } from "@/lib/catalog";
import { cleanChapterText, type NovelRecord } from "@/lib/novels";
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
import { countUnscannedSummaries, formatCachedLength, loadUnscannedSummaryBatch, summarizeChapter, updateChapterSummary } from "@/lib/chapter-summary";
import { countLegacyChapters, deleteChaptersAndContent, loadChapterForProcessing, loadLegacyChapterBatch, markChapterOffloaded, saveChapterContentToR2, updateChapterNumberSafely } from "@/lib/chapter-storage";
import { deleteChapterContentFromR2, storeChapterContentInR2 } from "@/lib/chapter-content.functions";
import { adminChapterPageOptions, chapterPageCount, loadChapterMetadata, updateChaptersInBulk, ADMIN_CHAPTER_PAGE_SIZE, type AdminChapterRow, type ChapterMetadata } from "@/lib/admin-chapters";
import { detectSourceNumber, nextReadingOrder, suggestDisplayLabel } from "@/lib/chapter-ordering";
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
  const [bulkLabelOpen, setBulkLabelOpen] = useState(false);
  const [bulkOrderOpen, setBulkOrderOpen] = useState(false);
  const [bulkStartingLabel, setBulkStartingLabel] = useState("1");
  const [page, setPage] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNumber, setEditNumber] = useState("");
  const [editTitle, setEditTitle] = useState("");

  // Add Chapter Modal
  const [addOpen, setAddOpen] = useState(false);
  const [newNum, setNewNum] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newClassification, setNewClassification] = useState("");
  const [newDisplayLabel, setNewDisplayLabel] = useState("");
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
  const [summaryRefreshing, setSummaryRefreshing] = useState(false);
  const [summaryRefreshProgress, setSummaryRefreshProgress] = useState<string | null>(null);
  const [summaryRefreshLogs, setSummaryRefreshLogs] = useState<JobLogEntry[]>([]);
  const [hasSummaryResume, setHasSummaryResume] = useState(false);
  const [offloading, setOffloading] = useState(false);
  const [offloadProgress, setOffloadProgress] = useState<string | null>(null);
  const [offloadLogs, setOffloadLogs] = useState<JobLogEntry[]>([]);
  const [hasOffloadResume, setHasOffloadResume] = useState(false);
  const offloadAbortRef = useRef(false);
  const offloadLogId = useRef(0);
  const summaryAbortRef = useRef(false);
  const summaryLogId = useRef(0);
  const logId = useRef(0);
  const logImport = (message: string, status: JobLogEntry["status"] = "info") => { const entry = { id: ++logId.current, message, status }; setImportLogs(prev => prependJobLog(prev, entry)); };
  const logTranslate = (message: string, status: JobLogEntry["status"] = "info") => { const entry = { id: ++logId.current, message, status }; setTranslateLogs(prev => prependJobLog(prev, entry)); };
  const logSummaryRefresh = (message: string, status: JobLogEntry["status"] = "info") => { const entry = { id: ++summaryLogId.current, message, status }; setSummaryRefreshLogs(prev => prependJobLog(prev, entry)); };
  const logOffload = (message: string, status: JobLogEntry["status"] = "info") => { const entry = { id: ++offloadLogId.current, message, status }; setOffloadLogs(prev => prependJobLog(prev, entry)); };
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

  useEffect(() => {
    if (novel?.id) {
      setHasSummaryResume(Boolean(localStorage.getItem(`rn-chapter-summary-refresh:${novel.id}`)));
      setHasOffloadResume(Boolean(localStorage.getItem(`rn-chapter-r2-offload:${novel.id}`)));
    }
  }, [novel?.id]);

  const { data: chapterPage, isLoading } = useQuery({
    ...adminChapterPageOptions(novel?.id ?? "", page, search, filter),
  });
  const chapters = chapterPage?.rows ?? [];
  const { data: translationChapters = [], isLoading: translationPlanLoading } = useQuery({
    queryKey: ["admin-translation-metadata", novel?.id, translateOptions.scope, translateOptions.selectedIds],
    enabled: Boolean(novel?.id && translateOpen && (translateOptions.scope !== "selected" || translateOptions.selectedIds.length)),
    queryFn: () => loadChapterMetadata(novel!.id, translateOptions.scope === "selected" ? translateOptions.selectedIds : undefined),
  });

  const addChapterMutation = useMutation({
    mutationFn: async () => {
      if (!novel) throw new Error("Novel not loaded");
      let num = Number(newNum);
      if (!newNum) {
        const { data: latest, error: latestError } = await supabase.from("chapters").select("number").eq("novel_id", novel.id).order("number", { ascending: false }).limit(1).maybeSingle();
        if (latestError) throw latestError;
        num = Number(latest?.number ?? 0) + 1;
      }
      await saveChapterContentToR2({
        novelId: novel.id,
        number: num,
        title: newTitle.trim() || `Chapter ${num}`,
        original: newOriginal.trim() || null,
        translated: null,
      });
      const { error } = await supabase.from("chapters").update({ classification: newClassification.trim() || null, display_label: newDisplayLabel.trim() || null }).eq("novel_id", novel.id).eq("number", num);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Chapter added");
      setAddOpen(false);
      setNewNum("");
      setNewTitle("");
      setNewClassification("");
      setNewDisplayLabel("");
      setNewOriginal("");
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to add chapter"),
  });

  const deleteMutation = useMutation({
    mutationFn: async ({ ids, compact }: { ids: string[]; compact: boolean }) => {
      if (!novel) throw new Error("Novel not loaded");
      return deleteChaptersAndContent(ids, novel.id, compact);
    },
    onSuccess: (orphanedObjects) => {
      toast.success(orphanedObjects ? `Deleted chapters. ${orphanedObjects} R2 object(s) could not be cleaned up.` : "Deleted selected chapter(s)");
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  const bulkOrderingMutation = useMutation({
    mutationFn: async ({ mode, startingLabel }: { mode: "labels" | "order"; startingLabel?: number }) => {
      if (!novel) throw new Error("Novel not loaded");
      const chapters = await loadChapterMetadata(novel.id, selectedIds);
      if (!chapters.length || chapters.length !== selectedIds.length) throw new Error("Selection changed. Refresh the chapter list and try again.");
      const ordered = [...chapters].sort((a, b) => a.reading_order - b.reading_order);
      const firstOrder = mode === "order" ? nextReadingOrder(await loadChapterMetadata(novel.id)) : 0;
      const payload = ordered.map((chapter, index) => ({
        id: chapter.id,
        reading_order: mode === "order" ? firstOrder + index * 1000 : chapter.reading_order,
        display_label: chapter.display_label ?? null,
        display_number: mode === "labels" ? String(startingLabel! + index) : chapter.display_number ?? null,
        source_number: chapter.source_number,
      }));
      await updateChaptersInBulk(novel.id, { chapters: payload });
    },
    onSuccess: (_, variables) => {
      toast.success(variables.mode === "labels" ? "Display labels updated" : "Selected chapters moved to the end of reading order");
      setSelectedIds([]);
      setBulkLabelOpen(false);
      setBulkOrderOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Bulk chapter update failed; no rows were changed"),
  });

  const quickEditMutation = useMutation({
    mutationFn: async ({ ch, num, title, shift }: { ch: AdminChapterRow; num: number; title: string; shift: boolean }) => {
      if (!novel) throw new Error("Novel not loaded");
      await updateChapterNumberSafely({ novelId: novel.id, chapterId: ch.id, number: num, title, shift });
    },
    onSuccess: () => {
      toast.success("Chapter updated");
      setEditingId(null);
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update chapter"),
  });

  const startEditing = (ch: AdminChapterRow) => {
    setEditingId(ch.id);
    setEditNumber(String(ch.number));
    setEditTitle(ch.title);
  };

  const handleQuickCancel = () => {
    setEditingId(null);
    setEditNumber("");
    setEditTitle("");
  };


  const handleQuickSave = async (ch: AdminChapterRow) => {
    if (!novel) return;
    const num = Number(editNumber);
    if (!Number.isFinite(num) || num < 1) {
      toast.error("Invalid chapter number");
      return;
    }
    const title = editTitle.trim() || `Chapter ${num}`;
    const { data: collision, error } = await supabase.from("chapters").select("id, reading_order").eq("novel_id", novel.id).eq("number", num).neq("id", ch.id).maybeSingle();
    if (error) { toast.error(error.message); return; }
    let shift = false;
    if (collision) {
      const selected = window.confirm(`Chapter ${num} is already used. OK shifts the conflicting chapter sequence forward in reading order and normalizes its canonical/display numbers. Cancel leaves this chapter unchanged.`);
      if (!selected) return;
      if (ch.reading_order >= collision.reading_order) { toast.error("The occupied chapter is not later in reading order, so it cannot be shifted safely."); return; }
      shift = true;
    }
    await quickEditMutation.mutateAsync({ ch, num, title, shift });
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

    const firstLabel = Number(startChapterNum) || 1;
    const review = urls.slice(0, 20).map((url, index) => `Source suggestion: ${firstLabel + index} · ${url}`).join("\\n");
    if (!window.confirm(`Review import source and proposed labels for ${urls.length} URLs:\\n\\n${review}${urls.length > 20 ? "\\n…" : ""}\\n\\nContinue?`)) return;
    crawlAbortRef.current = false;
    setImportLogs([]);
    setImporting(true);
    let currentNum = firstLabel;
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
        await saveChapterContentToR2({
          novelId: novel.id,
          number: currentNum,
          title: scraped.title || `Chapter ${currentNum}`,
          sourceUrl: url,
          sourceNumber: detectSourceNumber(scraped.title) ?? String(currentNum),
          displayNumber: suggestDisplayLabel(detectSourceNumber(scraped.title), currentNum),
          original: fields.content_original ?? null,
          translated: fields.content_translated ?? null,
        });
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
      try {
        await saveChapterContentToR2({
          novelId: novel.id,
          number: num,
          title: scraped.title || `Chapter ${num}`,
          sourceUrl: url,
          sourceNumber: detectSourceNumber(scraped.title) ?? String(num),
          displayNumber: suggestDisplayLabel(detectSourceNumber(scraped.title), num),
          original: contentFields.content_original ?? null,
          translated: contentFields.content_translated ?? null,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "R2 save failed";
        logImport(`Ch. ${num}: ${message}`, "error");
        toast.error(message);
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

      const { data: latest, error: latestError } = await supabase.from("chapters").select("number").eq("novel_id", novel.id).order("number", { ascending: false }).limit(1).maybeSingle();
      if (latestError) throw latestError;
      const firstCanonicalNumber = Math.floor(Number(latest?.number ?? 0)) + 1;
      const batchSize = 10;
      let imported = 0;
      for (let i = 0; i < rows.length; i += batchSize) {
        if (crawlAbortRef.current) break;
        const batch = rows.slice(i, i + batchSize).map((r) => ({
          sourceNumber: String(r["number"] ?? "").trim() || null,
          title: (r["title"] || `Chapter ${r["number"]}`).trim(),
          original: r["content_original"] ? cleanChapterText(r["content_original"]) : null,
          translated: r["content_translated"]?.trim() || null,
        }));
        setImportProgress(`Saving chapters ${i + 1}–${Math.min(i + batch.length, rows.length)} of ${rows.length} to R2...`);
        for (const chapter of batch) {
          const canonicalNumber = firstCanonicalNumber + imported;
          await saveChapterContentToR2({ novelId: novel.id, number: canonicalNumber, title: chapter.title, sourceNumber: chapter.sourceNumber, displayNumber: suggestDisplayLabel(chapter.sourceNumber, canonicalNumber), original: chapter.original, translated: chapter.translated });
          logImport(`Ch. ${canonicalNumber} · source ${chapter.sourceNumber ?? "unknown"}: ${chapter.title} · ${chapterLengths({ content_original: chapter.original, content_translated: chapter.translated })}`, "success");
          imported++;
        }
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

  const handleSummaryRefresh = async () => {
    if (!novel || summaryRefreshing) return;
    const key = `rn-chapter-summary-refresh:${novel.id}`;
    let cursor = hasSummaryResume ? localStorage.getItem(key) : null;
    summaryAbortRef.current = false;
    setSummaryRefreshing(true);
    setSummaryRefreshLogs([]);
    try {
      const totalMissing = await countUnscannedSummaries(novel.id);
      let processed = 0;
      let failed = 0;
      logSummaryRefresh(`${totalMissing.toLocaleString()} chapters need summaries`);
      while (!summaryAbortRef.current) {
        const batch = await loadUnscannedSummaryBatch(novel.id, cursor, 25);
        if (!batch.length) break;
        for (const chapter of batch) {
          if (summaryAbortRef.current) break;
          try {
            await updateChapterSummary(chapter.id, summarizeChapter(chapter.content_original, chapter.content_translated));
            logSummaryRefresh(`Ch. ${chapter.number}: summary saved`, "success");
            processed++;
          } catch (err) {
            failed++;
            logSummaryRefresh(`Ch. ${chapter.number}: ${err instanceof Error ? err.message : "Summary update failed"}`, "error");
          }
          cursor = chapter.id;
          localStorage.setItem(key, cursor);
          setHasSummaryResume(true);
          setSummaryRefreshProgress(`${processed + failed} processed this run · ${failed} failed · ${totalMissing} missing at start`);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
      if (summaryAbortRef.current) {
        logSummaryRefresh("Stopped. Use Resume to continue from the saved cursor.");
        setHasSummaryResume(true);
      } else {
        localStorage.removeItem(key);
        setHasSummaryResume(false);
        const remaining = await countUnscannedSummaries(novel.id);
        setSummaryRefreshProgress(`Finished · ${processed} refreshed · ${failed} failed · ${remaining} still missing`);
        logSummaryRefresh(`Finished · ${processed} refreshed · ${failed} failed · ${remaining} still missing`);
      }
    } catch (err) {
      logSummaryRefresh(err instanceof Error ? err.message : "Summary refresh failed", "error");
      setSummaryRefreshProgress("Refresh paused by an error. Resume to continue.");
      setHasSummaryResume(true);
    } finally {
      setSummaryRefreshing(false);
    }
  };

  const handleOffloadToR2 = async () => {
    if (!novel || offloading) return;
    if (!hasOffloadResume && !window.confirm("Upload and verify each legacy chapter in R2, then clear its Supabase chapter text to reclaim database storage?")) return;
    const key = `rn-chapter-r2-offload:${novel.id}`;
    let cursor = hasOffloadResume ? localStorage.getItem(key) : null;
    offloadAbortRef.current = false;
    setOffloading(true);
    setOffloadLogs([]);
    try {
      const totalAtStart = await countLegacyChapters(novel.id);
      let completed = 0;
      let failed = 0;
      logOffload(`${totalAtStart.toLocaleString()} chapter(s) are stored in Supabase`);
      while (!offloadAbortRef.current) {
        const batch = await loadLegacyChapterBatch(novel.id, cursor, 25);
        if (!batch.length) break;
        for (const chapter of batch) {
          if (offloadAbortRef.current) break;
          try {
            const saved = await storeChapterContentInR2({ data: {
              novelId: novel.id,
              chapterId: chapter.id,
              original: chapter.content_original,
              translated: chapter.content_translated,
              updatedAt: chapter.updated_at,
            } });
            await markChapterOffloaded(chapter, saved.key);
            if (chapter.content_storage_path && chapter.content_storage_path !== saved.key) {
              try { await deleteChapterContentFromR2({ data: { novelId: novel.id, chapterId: chapter.id, storagePath: chapter.content_storage_path } }); }
              catch (error) { console.warn("Could not remove prior R2 chapter version", error); }
            }
            logOffload(`Ch. ${chapter.number}: uploaded, verified, and cleared from Supabase`, "success");
            completed++;
          } catch (err) {
            failed++;
            logOffload(`Ch. ${chapter.number}: ${err instanceof Error ? err.message : "Offload failed"}`, "error");
          }
          cursor = chapter.id;
          localStorage.setItem(key, cursor);
          setHasOffloadResume(true);
          setOffloadProgress(`${completed + failed} processed · ${failed} failed · ${totalAtStart} at start`);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
      if (offloadAbortRef.current) {
        setHasOffloadResume(true);
        logOffload("Stopped. Use Resume to continue from the saved cursor.");
      } else {
        localStorage.removeItem(key);
        setHasOffloadResume(false);
        const remaining = await countLegacyChapters(novel.id);
        setOffloadProgress(`Finished · ${completed} offloaded · ${failed} failed · ${remaining} still in Supabase`);
        logOffload(`Finished · ${completed} offloaded · ${failed} failed · ${remaining} still in Supabase`);
      }
    } catch (err) {
      logOffload(err instanceof Error ? err.message : "R2 offload failed", "error");
      setOffloadProgress("Offload paused by an error. Resume to continue.");
      setHasOffloadResume(true);
    } finally {
      setOffloading(false);
    }
  };

  let translationError: string | null = null;
  let translationPlan: ReturnType<typeof planTranslation<ChapterMetadata>> | null = null;
  try { translationPlan = planTranslation(translationChapters, translateOptions); }
  catch (err) { translationError = err instanceof Error ? err.message : "Invalid chapter range"; }

  const handleBulkTranslate = async (retryIds?: string[]) => {
    if (bulkTranslating || !novel) return;
    const metadata = retryIds ? await loadChapterMetadata(novel.id, retryIds) : translationChapters;
    const plan = planTranslation(metadata, retryIds ? { ...translateOptions, scope: "selected", selectedIds: retryIds } : translateOptions);
    if (!plan.targets.length) return;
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
          const ch = await loadChapterForProcessing(novel.id, queued.id);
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
          await saveChapterContentToR2({ novelId: novel.id, number: ch.number, title: newTitle, original: ch.content_original, translated });
          queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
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

  const PAGE_SIZE = ADMIN_CHAPTER_PAGE_SIZE;
  const total = chapterPage?.total ?? 0;
  const pageCount = chapterPageCount(total);
  const safePage = Math.min(page, pageCount - 1);
  const visible = chapters;
  const allSelected = visible.length > 0 && visible.every((c) => selectedIds.includes(c.id));
  useEffect(() => {
    if (page > pageCount - 1) setPage(pageCount - 1);
  }, [page, pageCount]);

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
            <Link to="/admin" search={{ edit: slug }} className="inline-flex items-center rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted">Edit Novel</Link>
            <Link to="/novel/$slug" params={{ slug }} className="inline-flex items-center rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted">Reader View</Link>
            <Button size="sm" variant="outline" onClick={() => setLlmOpen(true)} className="border-border gap-1.5 text-xs">
              <Settings2 className="h-3.5 w-3.5" /> Translation Settings
            </Button>
            <Button size="sm" variant="outline" disabled={bulkTranslating || isLoading || !novel} onClick={() => openTranslation()} className="gap-1.5 text-xs"><Languages className="h-3.5 w-3.5" />Bulk Translate</Button>
            <Button size="sm" variant="outline" disabled={!novel || importing} onClick={() => summaryRefreshing ? (summaryAbortRef.current = true) : void handleSummaryRefresh()} className="border-border gap-1.5 text-xs">
              {summaryRefreshing ? <Square className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}{summaryRefreshing ? "Stop refresh" : hasSummaryResume ? "Resume chapter info" : "Refresh chapter info"}
            </Button>
            <Button size="sm" variant="destructive" disabled={!novel || importing || summaryRefreshing} onClick={() => offloading ? (offloadAbortRef.current = true) : void handleOffloadToR2()} className="gap-1.5 text-xs">
              {offloading ? <Square className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}{offloading ? "Stop R2 offload" : hasOffloadResume ? "Resume R2 offload" : "Offload to R2"}
            </Button>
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
                  onClick={() => { setFilter(f); setPage(0); }}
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
            Showing {visible.length ? safePage * PAGE_SIZE + 1 : 0}–{safePage * PAGE_SIZE + visible.length} of {total} matching chapters
            {pageCount > 1 && (
              <span className="ml-3 inline-flex items-center gap-1">
                <button type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} className="rounded border border-border px-2 py-0.5 disabled:opacity-40">Prev</button>
                <select aria-label="Chapter page" value={safePage} onChange={(e) => setPage(Number(e.target.value))} className="rounded border border-border bg-background px-1.5 py-0.5 text-foreground">
                  {Array.from({ length: pageCount }, (_, i) => <option key={i} value={i}>Page {i + 1}</option>)}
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
              <Button size="sm" variant="outline" disabled={bulkTranslating || bulkOrderingMutation.isPending} onClick={() => setBulkLabelOpen(true)} className="h-7 text-xs">Set labels</Button>
              <Button size="sm" variant="outline" disabled={bulkTranslating || bulkOrderingMutation.isPending} onClick={() => setBulkOrderOpen(true)} className="h-7 text-xs">Move to end of reading order</Button>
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
                const choice = window.prompt(`Delete ${selectedIds.length} selected chapter(s)?\n\nType GAP to delete and leave numbering gaps, or CASCADE to delete and renumber all remaining chapters by reading order. Cascade updates canonical/display numbers; reading order and source metadata stay unchanged.`, "GAP");
                if (choice?.toUpperCase() === "GAP" || choice?.toUpperCase() === "CASCADE") {
                  deleteMutation.mutate({ ids: selectedIds, compact: choice.toUpperCase() === "CASCADE" });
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
              ) : visible.length === 0 ? (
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
                      <td className="p-3 text-xs">
                        {ch.summary_updated_at ? <div className="space-y-1"><div>Original: {ch.content_original_present ? "Available" : "Empty"}</div><div>Translated: {ch.content_translated_present ? "Available" : "Empty"}</div></div> : <span className="text-muted-foreground">Not scanned</span>}
                      </td>
                      <td className="p-3 text-xs tabular-nums text-muted-foreground">
                        <div>Orig: {formatCachedLength(ch.content_original_length, ch.content_original_length_unit, Boolean(ch.summary_updated_at))}</div>
                        <div>Trans: {formatCachedLength(ch.content_translated_length, ch.content_translated_length_unit, Boolean(ch.summary_updated_at))}</div>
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
                              params={{ slug, number: ch.id }}
                              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="Read chapter"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                const choice = window.prompt(`Delete Chapter ${ch.number}? Type GAP to preserve numbering gaps or CASCADE to normalize all remaining numbers by reading order. Reading order and source metadata remain unchanged.`, "GAP");
                                if (choice?.toUpperCase() === "GAP" || choice?.toUpperCase() === "CASCADE") deleteMutation.mutate({ ids: [ch.id], compact: choice.toUpperCase() === "CASCADE" });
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
        {(offloading || offloadLogs.length > 0) && <JobActivity title="R2 chapter offload" active={offloading} progress={offloadProgress} entries={offloadLogs} onStop={() => { offloadAbortRef.current = true; }} onDismiss={() => setOffloadLogs([])} />}
        {(summaryRefreshing || summaryRefreshLogs.length > 0) && <JobActivity title="Chapter info refresh" active={summaryRefreshing} progress={summaryRefreshProgress} entries={summaryRefreshLogs} onStop={() => { summaryAbortRef.current = true; }} onDismiss={() => setSummaryRefreshLogs([])} />}
        {!importOpen && (importing || importLogs.length > 0) && <JobActivity title="Chapter import" active={importing} progress={importProgress} entries={importLogs} onStop={() => { crawlAbortRef.current = true; }} onDismiss={() => setImportLogs([])} />}
        {(bulkTranslating || translateLogs.length > 0) && <>
          <JobActivity title="Bulk translation" active={bulkTranslating} progress={translationPaused ? `Paused · ${translateProgress ?? ""}` : translateProgress} entries={translateLogs} onStop={() => abortRef.current?.abort()} onDismiss={() => { setTranslateLogs([]); setFailedIds([]); }} paused={translationPaused} onPause={toggleTranslationPause} />
          {!bulkTranslating && failedIds.length > 0 && <Button variant="outline" onClick={() => void handleBulkTranslate(failedIds)}><RotateCcw className="mr-2 h-4 w-4" />Retry {failedIds.length} failed chapter(s)</Button>}
        </>}
      </div>

      <BulkTranslationDialog open={translateOpen} onOpenChange={setTranslateOpen} options={translateOptions} onOptionsChange={setTranslateOptions} engine={translateEngine} onEngineChange={setTranslateEngine} cleanup={cleanup} onCleanupChange={setCleanup}
        matched={translationPlan?.matched.length ?? 0} targets={translationPlan?.targets.length ?? 0} skipped={translationPlan?.skippedTranslated ?? 0} empty={translationPlan?.empty.length ?? 0} error={translationError} loading={isLoading || translationPlanLoading || bulkTranslating}
        onStart={() => void handleBulkTranslate()} onSettings={() => { setTranslateOpen(false); setLlmOpen(true); }} />

      <Dialog open={bulkLabelOpen} onOpenChange={setBulkLabelOpen}>
        <DialogContent className="bg-card text-foreground">
          <DialogHeader><DialogTitle>Set selected display labels</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); const start = Number(bulkStartingLabel); if (!Number.isSafeInteger(start) || start < 0) { toast.error("Enter a valid non-negative starting label"); return; } bulkOrderingMutation.mutate({ mode: "labels", startingLabel: start }); }}>
            <p className="text-sm text-muted-foreground">Labels will be assigned consecutively in the selected chapters’ current reading order. Legacy chapter numbers and routes will not change.</p>
            <Label htmlFor="bulk-label-start">Starting label</Label>
            <Input id="bulk-label-start" type="number" min="0" step="1" value={bulkStartingLabel} onChange={(event) => setBulkStartingLabel(event.target.value)} />
            <Button type="submit" disabled={bulkOrderingMutation.isPending}>Apply to {selectedIds.length} chapters</Button>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={bulkOrderOpen} onOpenChange={setBulkOrderOpen}>
        <DialogContent className="bg-card text-foreground">
          <DialogHeader><DialogTitle>Change selected reading order</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Selected chapters will be moved to the end, preserving their current relative order. This update is applied atomically.</p>
          <Button disabled={bulkOrderingMutation.isPending} onClick={() => bulkOrderingMutation.mutate({ mode: "order" })}>Move {selectedIds.length} chapters to end</Button>
        </DialogContent>
      </Dialog>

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
            <div className="grid gap-3 sm:grid-cols-2"><div><Label>Classification</Label><input list="new-chapter-classifications" value={newClassification} onChange={(event) => setNewClassification(event.target.value)} placeholder="Optional label" className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm" /><datalist id="new-chapter-classifications">{["Prologue", "Interlude", "Author’s Note", "Illustration", "Epilogue", "Bonus"].map((label) => <option key={label} value={label} />)}</datalist></div><div><Label>Custom display label</Label><Input value={newDisplayLabel} onChange={(event) => setNewDisplayLabel(event.target.value)} placeholder="Optional" /></div></div>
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