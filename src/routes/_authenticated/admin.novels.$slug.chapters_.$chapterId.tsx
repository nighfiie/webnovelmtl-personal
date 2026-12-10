import { ThemePicker } from "@/components/SiteTheme";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, ExternalLink, Languages, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { ChapterRecord, NovelRecord } from "@/lib/novels";
import { ContentPlacementSelect } from "@/components/ContentPlacementSelect";
import { placeChapterContent, type ContentPlacement } from "@/lib/chapter-language";
import { fetchChapterContent, type ScraperEngine } from "@/lib/scraper.functions";
import { useSelectorProfiles, SelectorProfiles } from "@/components/admin/SelectorProfiles";
import { matchProfile } from "@/lib/scraper-profiles";
import { stitchChapterPages } from "@/lib/chapter-stitching";
import { TranslationCleanupFields } from "@/components/admin/TranslationCleanupFields";
import { useTranslationCleanup } from "@/hooks/use-translation-cleanup";
import { cleanTranslationBody } from "@/lib/translation-job";
import { summarizeChapter, updateChapterSummary } from "@/lib/chapter-summary";
import { loadChapterBody, restoreChapterBodyToPostgres, saveChapterContentToR2, type ChapterStorageRow } from "@/lib/chapter-storage";
import { translateChapterText, type TranslationEngine } from "@/lib/translator";
import { siteSettingsOptions } from "@/lib/site-settings";
import { chapterNavigationNeighbors, orderChapterNavigation, type ChapterNavigationItem } from "@/lib/admin-chapter-navigation";
import { useNavigate } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/novels/$slug/chapters_/$chapterId")({
  head: () => ({
    meta: [
      { title: "Edit Chapter — ReadNovel Admin" },
      { name: "description", content: "Edit, fetch, and translate a single chapter." },
      { property: "og:title", content: "Edit Chapter — ReadNovel Admin" },
      { property: "og:description", content: "Edit, fetch, and translate a single chapter." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminEditChapterPage,
});

function AdminEditChapterPage() {
  const { slug, chapterId } = Route.useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: siteSettings } = useQuery(siteSettingsOptions);
  const { data: navigationChapters = [] } = useQuery({
    queryKey: ["admin-chapter-navigation", slug],
    queryFn: async () => {
      const { data: novelRow, error: novelError } = await supabase.from("novels").select("id").eq("slug", slug).single();
      if (novelError) throw novelError;
      const rows: ChapterNavigationItem[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("chapters").select("id, number, reading_order, title, display_number").eq("novel_id", novelRow.id).order("reading_order", { ascending: true }).range(from, from + 999);
        if (error) throw error;
        rows.push(...(data ?? []) as ChapterNavigationItem[]);
        if (!data || data.length < 1000) return orderChapterNavigation(rows);
      }
    },
  });
  const [jumpQuery, setJumpQuery] = useState("");
  const [navigating, setNavigating] = useState(false);

  const [title, setTitle] = useState("");
  const [classification, setClassification] = useState("");
  const [displayLabel, setDisplayLabel] = useState("");
  const [displayNumber, setDisplayNumber] = useState("");
  const [sourceNumber, setSourceNumber] = useState("");
  const [readingOrder, setReadingOrder] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [contentOriginal, setContentOriginal] = useState("");
  const [contentTranslated, setContentTranslated] = useState("");

  const [scraperEngine, setScraperEngine] = useState<ScraperEngine>("fallback");
  const [translateEngine, setTranslateEngine] = useState<TranslationEngine>("google");
  const [placement, setPlacement] = useState<ContentPlacement>("auto");
  const profileSettings = useSelectorProfiles();
  const [stitchPages, setStitchPages] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [translating, setTranslating] = useState(false);
  const { cleanup, setCleanup } = useTranslationCleanup(slug);

  const { data: novel } = useQuery({
    queryKey: ["novel", slug],
    queryFn: async () => {
      const { data, error } = await supabase.from("novels").select("*").eq("slug", slug).maybeSingle();
      if (error) throw error;
      return data as NovelRecord | null;
    },
  });

  const { data: chapter, isLoading } = useQuery({
    queryKey: ["admin-chapter", chapterId],
    queryFn: async () => {
      const { data, error } = await supabase.from("chapters").select("*").eq("id", chapterId).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return await loadChapterBody(data as ChapterRecord & ChapterStorageRow) as ChapterRecord & ChapterStorageRow;
    },
  });

  useEffect(() => {
    if (chapter) {
      setTitle(chapter.title);
      setClassification(chapter.classification ?? "");
      setDisplayLabel(chapter.display_label ?? "");
      setDisplayNumber(chapter.display_number ?? "");
      setSourceNumber(chapter.source_number ?? "");
      setReadingOrder(String(chapter.reading_order ?? chapter.number * 1000));
      setSourceUrl(chapter.source_url ?? "");
      setContentOriginal(chapter.content_original ?? "");
      setContentTranslated(chapter.content_translated ?? "");
      void updateChapterSummary(chapter.id, summarizeChapter(chapter.content_original, chapter.content_translated))
        .then(() => queryClient.invalidateQueries({ queryKey: ["admin-chapters", chapter.novel_id] }))
        .catch((err: unknown) => toast.error(err instanceof Error ? err.message : "Could not refresh chapter summary"));
    }
  }, [chapter, queryClient]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const order = Number(readingOrder);
      if (!Number.isSafeInteger(order) || order < 1) throw new Error("Reading order must be a positive integer");
      if (!chapter) throw new Error("Chapter not loaded");
      await saveChapterContentToR2({
        novelId: chapter.novel_id,
        number: chapter.number,
        title: title.trim() || `Chapter ${chapter.number}`,
        sourceUrl: sourceUrl.trim() || null,
        original: contentOriginal || null,
        translated: contentTranslated || null,
      });
      const { error } = await supabase.from("chapters").update({ classification: classification.trim() || null, display_label: displayLabel.trim() || null, display_number: displayNumber.trim() || null, source_number: sourceNumber.trim() || null, reading_order: order }).eq("id", chapter.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Chapter saved");
      queryClient.invalidateQueries({ queryKey: ["admin-chapter", chapterId] });
      queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel?.id] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save chapter"),
  });

  const handleSingleFetch = async () => {
    if (!sourceUrl.trim()) {
      toast.error("Enter a Source URL first");
      return;
    }
    setFetching(true);
    try {
      const res = await stitchChapterPages(sourceUrl.trim(), async url => {
        const profile = matchProfile(url, profileSettings.profiles);
        return fetchChapterContent({ data: { url, engine: scraperEngine, ...(profile ? { profile } : {}) } });
      }, { enabled: stitchPages, delayMs: 2500 });
      const fields = placeChapterContent(res.content, placement, novel?.original_language, novel?.translated_language, novel?.language_mode);
      if (fields.content_original) setContentOriginal(fields.content_original);
      if (fields.content_translated) setContentTranslated(fields.content_translated);
      if (!title.trim() || title.startsWith("Chapter ")) {
        setTitle(res.title);
      }
      toast.success(`Fetched ${fields.content_original && fields.content_translated ? "both languages" : fields.content_translated ? "translated text" : "original text"}. Save to keep changes.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Fetch failed");
    } finally {
      setFetching(false);
    }
  };

  const handleSingleTranslate = async () => {
    if (!contentOriginal.trim()) {
      toast.error("No original text to translate");
      return;
    }
    setTranslating(true);
    try {
      const originalText = cleanTranslationBody(contentOriginal, [title], cleanup);
      if (!originalText) throw new Error("No original text remains after exclusions");
      const translated = await translateChapterText({
        text: originalText,
        engine: translateEngine,
      });
      let newTitle = title;
      if (title.trim()) {
        const t = await translateChapterText({ text: title, engine: translateEngine });
        newTitle = t.trim().split("\n")[0]?.trim() || title;
      }
      const cleaned = cleanTranslationBody(translated, [title, newTitle], cleanup);
      if (!cleaned) throw new Error("Translation is empty after exclusions; existing text was kept");
      setContentTranslated(cleaned);
      setTitle(newTitle);
      toast.success(
        translateEngine === "google"
          ? "Translated with Google Translate (0 credits)"
          : "Translated with LM Studio",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Translation failed");
    } finally {
      setTranslating(false);
    }
  };

  if (isLoading) {
    return <div className="min-h-screen bg-background text-foreground flex items-center justify-center">Loading chapter...</div>;
  }

  if (!chapter) {
    return <div className="min-h-screen bg-background text-foreground flex items-center justify-center">Chapter not found.</div>;
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card">
        <div className="mx-auto flex flex-wrap items-center justify-between gap-3 max-w-6xl px-4 py-3">
          <ThemePicker />
          <div className="flex items-center gap-3">
            <Link
              to="/admin/novels/$slug/chapters"
              params={{ slug }}
              className="inline-flex items-center gap-1.5 text-sm text-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" /> Chapters
            </Link>
            <span className="text-sm text-muted-foreground">/</span>
            <span className="text-sm font-medium text-foreground truncate max-w-xs">
              Edit Ch. {chapter?.display_number ?? chapter?.number}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {chapter.content_storage_path && chapter.content_storage_status === "r2" && <Button size="sm" variant="outline" onClick={async () => {
              try {
                const restored = await restoreChapterBodyToPostgres(chapter);
                setContentOriginal(restored.original ?? "");
                setContentTranslated(restored.translated ?? "");
                queryClient.invalidateQueries({ queryKey: ["admin-chapter", chapterId] });
                queryClient.invalidateQueries({ queryKey: ["admin-chapters", chapter.novel_id] });
                toast.success("Chapter restored to Supabase. The R2 backup was retained.");
              } catch (err) { toast.error(err instanceof Error ? err.message : "Could not restore chapter"); }
            }}>Restore Postgres copy</Button>}
            <Link
              to="/novel/$slug/chapter/$number"
              params={{ slug, number: chapter.id }}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-foreground hover:bg-muted"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Reader View
            </Link>
            <Button
              size="sm"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
            >
              <Save className="h-4 w-4" /> {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {(() => {
          const { previous, next, index } = chapterNavigationNeighbors(navigationChapters, chapter.id);
          const matches = navigationChapters.filter(item => [String(item.number), item.display_number ?? "", item.title].some(label => label.toLowerCase().includes(jumpQuery.trim().toLowerCase())));
          const go = async (target: ChapterNavigationItem) => {
            if (navigating || saveMutation.isPending) return;
            setNavigating(true);
            try {
              if (siteSettings?.admin_chapter_navigation_autosave) await saveMutation.mutateAsync();
              await navigate({ to: "/admin/novels/$slug/chapters/$chapterId", params: { slug, chapterId: target.id } });
            } catch { /* saveMutation displays the save error */ } finally { setNavigating(false); }
          };
          return <section className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3">
            <Button variant="outline" disabled={!previous || navigating} onClick={() => previous && void go(previous)}>Previous</Button>
            <span className="text-xs text-muted-foreground">{index >= 0 ? `${index + 1} of ${navigationChapters.length}` : ""}</span>
            <Button variant="outline" disabled={!next || navigating} onClick={() => next && void go(next)}>Next</Button>
            <div className="min-w-56 flex-1">
              <Input aria-label="Search chapters to jump to" value={jumpQuery} onChange={event => setJumpQuery(event.target.value)} placeholder="Jump by chapter number or title" />
              {jumpQuery.trim() && <div className="mt-1 max-h-48 overflow-auto rounded-md border border-border bg-popover">{matches.map(item => <button key={item.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => void go(item)}>{item.display_number ?? item.number} · {item.title} <span className="text-muted-foreground">(#{item.number})</span></button>)}</div>}
            </div>
            {!siteSettings?.admin_chapter_navigation_autosave && <span className="w-full text-xs text-muted-foreground">Navigate-only mode: unsaved edits will be discarded when you switch chapters.</span>}
          </section>;
        })()}
        <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
          <div>
            <Label>Reading order</Label>
            <Input type="number" step="1" value={readingOrder} onChange={(event) => setReadingOrder(event.target.value)} className="mt-1 bg-background border-border" />
            <p className="mt-1 text-xs text-muted-foreground">Legacy route number: {chapter.number} (unchanged)</p>
          </div>
          <div>
            <Label>Title</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 bg-background border-border"
            />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Classification</Label><input list="chapter-classifications" value={classification} onChange={(event) => setClassification(event.target.value)} placeholder="Choose or type a label" className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm" /><datalist id="chapter-classifications">{["Prologue", "Interlude", "Author’s Note", "Illustration", "Epilogue", "Bonus"].map((item) => <option key={item} value={item} />)}</datalist></div>
          <div><Label>Custom title label (optional)</Label><Input value={displayLabel} onChange={(event) => setDisplayLabel(event.target.value)} placeholder="Additional presentation text" /></div>
          <div><Label>Display number / label</Label><Input value={displayNumber} onChange={(event) => setDisplayNumber(event.target.value)} placeholder="50.1, Special, or other text" /></div>
          <div><Label>Source number</Label><Input value={sourceNumber} onChange={(event) => setSourceNumber(event.target.value)} placeholder="As provided by source" /></div>
        </div>

        {/* Single Fetch & Single Translate Toolbar */}
        <div className="grid gap-4 rounded-xl border border-border bg-card p-4 lg:grid-cols-2">
          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Single Chapter Fetch</Label>
            <ContentPlacementSelect value={placement} onChange={setPlacement} disabled={fetching} />
            <div className="admin-tools-shell"><SelectorProfiles {...profileSettings} disabled={fetching}/></div>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={stitchPages} disabled={fetching} onChange={e => setStitchPages(e.target.checked)}/>Merge continuation pages</label>
            <div className="flex flex-wrap gap-2">
              <Input
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://source-site.com/chapter-1"
                className="flex-1 min-w-[180px] bg-background border-border text-xs"
              />
              <select
                value={scraperEngine}
                onChange={(e) => setScraperEngine(e.target.value as ScraperEngine)}
                className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="fallback">Built-in Fallback</option>
                <option value="firecrawl">Firecrawl</option>
              </select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={fetching}
                onClick={handleSingleFetch}
                className="border-border gap-1.5"
              >
                <Download className="h-3.5 w-3.5" /> {fetching ? "Fetching..." : "Fetch"}
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Single Chapter Translate</Label>
            <TranslationCleanupFields value={cleanup} onChange={setCleanup} disabled={translating} />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={translateEngine}
                onChange={(e) => setTranslateEngine(e.target.value as TranslationEngine)}
                className="flex-1 rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground"
              >
                <option value="google">Google Translate (Free, 0 credits)</option>
                <option value="lmstudio">LM Studio / Local LLM (Browser CORS)</option>
              </select>
              <Button
                type="button"
                size="sm"
                disabled={translating}
                onClick={handleSingleTranslate}
                className="bg-success hover:bg-success/90 text-success-foreground gap-1.5"
              >
                <Languages className="h-3.5 w-3.5" /> {translating ? "Translating..." : "Translate"}
              </Button>
            </div>
          </div>
        </div>

        {/* Side-by-side Editors */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <Label className="mb-1.5 block text-foreground">
              Original Text ({novel?.original_language || "Original"})
            </Label>
            <Textarea
              value={contentOriginal}
              onChange={(e) => setContentOriginal(e.target.value)}
              rows={22}
              className="bg-background border-border font-sans text-sm leading-relaxed"
              placeholder="Paste or fetch original chapter text here..."
            />
          </div>
          <div>
            <Label className="mb-1.5 block text-foreground">
              Translated Text ({novel?.translated_language || "English"})
            </Label>
            <Textarea
              value={contentTranslated}
              onChange={(e) => setContentTranslated(e.target.value)}
              rows={22}
              className="bg-background border-border font-sans text-sm leading-relaxed"
              placeholder="Translated text will appear here..."
            />
          </div>
        </div>
      </main>
    </div>
  );
}