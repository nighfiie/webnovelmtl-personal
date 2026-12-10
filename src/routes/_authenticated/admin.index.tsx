import { SiteBrand } from "@/components/SiteBrand";
import { ThemePicker } from "@/components/SiteTheme";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Settings, BookOpen, Edit3, ExternalLink, LogOut, Plus, ShieldAlert, Trash2, Upload, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { JobActivity } from "@/components/admin/JobActivity";
import type { JobLogEntry } from "@/lib/job-log";
import { countLegacyChapters, loadLegacyChapterBatch, markChapterOffloaded } from "@/lib/chapter-storage";
import { storeChapterContentInR2 } from "@/lib/chapter-content.functions";
import { EMPTY_OFFLOAD_RESUME, parseOffloadResume, summarizeOffloadProgress, type OffloadResume } from "@/lib/all-novels-offload";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { SiteImportDialog } from "@/components/admin/SiteImportDialog";
import { TagEditor } from "@/components/TagEditor";
import { normalizeTags } from "@/lib/tags";
import { NOVEL_GENRES, NOVEL_STATUSES, slugifyTitle, type NovelRecord } from "@/lib/novels";
import { chapterOrganizationSchema, presentChapters, type ChapterOrganization } from "@/lib/chapter-organization";
import { chapterListOptions } from "@/lib/chapter-list";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({
    meta: [
      { title: "Admin Dashboard — ReadNovel" },
      { name: "description", content: "Manage novels, chapters, imports, and translations." },
      { property: "og:title", content: "Admin Dashboard — ReadNovel" },
      { property: "og:description", content: "Manage novels, chapters, imports, and translations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { edit?: string } =>
    typeof search["edit"] === "string" ? { edit: search["edit"] } : {},
  component: AdminNovelsPage,
});

interface NovelFormState {
  id?: string;
  title: string;
  slug: string;
  original_title: string;
  original_author: string;
  category: string;
  genres: string[];
  tags: string[];
  status: string;
  language_mode: string;
  original_language: string;
  translated_language: string;
  cover_url: string;
  synopsis: string;
}

const EMPTY_FORM: NovelFormState = {
  title: "",
  slug: "",
  original_title: "",
  original_author: "",
  category: "Xianxia",
  genres: ["Xianxia"],
  tags: [],
  status: "ongoing",
  language_mode: "dual",
  original_language: "Chinese",
  translated_language: "English",
  cover_url: "",
  synopsis: "",
};

function AdminNovelsPage() {
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [novelPage, setNovelPage] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<NovelFormState>(EMPTY_FORM);
  const [organization, setOrganization] = useState<ChapterOrganization>({ mode: "flat", groups: [] });
  const [tagDraft, setTagDraft] = useState("");
  const [siteImportOpen, setSiteImportOpen] = useState(false);
  const offloadKey = "rn-all-novels-r2-offload:v1";
  const [offloadState, setOffloadState] = useState<OffloadResume>(() => typeof window === "undefined" ? EMPTY_OFFLOAD_RESUME : parseOffloadResume(window.localStorage.getItem(offloadKey)) ?? EMPTY_OFFLOAD_RESUME);
  const [offloadActive, setOffloadActive] = useState(false);
  const [offloadProgress, setOffloadProgress] = useState<string | null>(null);
  const [offloadLogs, setOffloadLogs] = useState<JobLogEntry[]>([]);
  const offloadStopRef = useRef(false);
  const offloadRunningRef = useRef(false);
  const appendOffloadLog = (message: string, status: JobLogEntry["status"] = "info") => setOffloadLogs((entries) => [{ id: Date.now() + Math.random(), message, status }, ...entries].slice(0, 200));
  const persistOffload = (next: OffloadResume) => { setOffloadState(next); localStorage.setItem(offloadKey, JSON.stringify(next)); };

  const { data: isAdmin, isLoading: roleLoading } = useQuery({
    queryKey: ["is-admin", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("has_role", {
        _user_id: user.id,
        _role: "admin",
      });
      if (error) throw error;
      return Boolean(data);
    },
  });

  const { data: novels = [], isLoading: novelsLoading } = useQuery({
    queryKey: ["admin-novels"],
    enabled: Boolean(isAdmin),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("novels")
        .select("*")
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as NovelRecord[];
    },
  });
  const { data: formChapters = [] } = useQuery({ ...chapterListOptions(form.id ?? ""), enabled: Boolean(form.id) });
  const previewChapters = presentChapters(formChapters, organization);

  const saveMutation = useMutation({
    mutationFn: async (payload: NovelFormState) => {
      const parsedOrganization = chapterOrganizationSchema.safeParse(organization);
      if (!parsedOrganization.success) throw new Error(parsedOrganization.error.issues[0]?.message ?? "Invalid chapter groups");
      const slug = payload.slug.trim() || slugifyTitle(payload.title);
      const record = {
        title: payload.title.trim(),
        slug,
        original_title: payload.original_title.trim() || null,
        original_author: payload.original_author.trim() || null,
        category: payload.category,
        genres: payload.genres,
        tags: normalizeTags(payload.tags),
        status: payload.status,
        language_mode: payload.language_mode,
        original_language: payload.original_language.trim() || "Chinese",
        translated_language: payload.translated_language.trim() || "English",
        cover_url: payload.cover_url.trim() || null,
        synopsis: payload.synopsis.trim() || null,
        chapter_organization: organization,
        owner_id: user.id,
        updated_at: new Date().toISOString(),
      };
      if (payload.id) {
        const { error } = await supabase.from("novels").update(record).eq("id", payload.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("novels").insert(record);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(form.id ? "Novel updated" : "Novel created");
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin-novels"] });
      queryClient.invalidateQueries({ queryKey: ["catalog", "public"] });
      queryClient.invalidateQueries({ queryKey: ["novel"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to save novel"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("novels").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Deleted selected novel(s)");
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ["admin-novels"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
  });

  const bulkUpdateMutation = useMutation({
    mutationFn: async ({ ids, patch }: { ids: string[]; patch: Partial<NovelRecord> }) => {
      const { error } = await supabase
        .from("novels")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Bulk update applied");
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ["admin-novels"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Bulk update failed"),
  });

  const runAllNovelsOffload = async (resume: boolean) => {
    if (offloadRunningRef.current) return;
    if (!resume && !window.confirm("Upload and verify legacy chapter bodies in private R2, then clear their Supabase text? Keep this admin page open; closing or sleeping the browser pauses the work.")) return;
    offloadRunningRef.current = true;
    offloadStopRef.current = false;
    setOffloadActive(true);
    let state = resume ? offloadState : { ...EMPTY_OFFLOAD_RESUME };
    if (!resume) persistOffload(state);
    const persist = (next: OffloadResume) => { state = next; persistOffload(next); };
    try {
      const totalResult = await supabase.from("novels").select("id", { count: "exact", head: true });
      if (totalResult.error) throw totalResult.error;
      const totalNovels = totalResult.count ?? 0;
      appendOffloadLog(`Starting ordered scan of ${totalNovels} novels`);
      let novelCursor = state.novelCursor;
      let currentNovelId = state.currentNovelId;
      let chapterCursor = state.chapterCursor;
      while (!offloadStopRef.current) {
        let query = supabase.from("novels").select("id, title").order("id", { ascending: true }).limit(50);
        if (novelCursor) query = query.gt("id", novelCursor);
        const { data: page, error } = await query;
        if (error) throw error;
        if (!page?.length) break;
        for (const novel of page as Array<{ id: string; title: string }>) {
          if (offloadStopRef.current) break;
          if (currentNovelId && novel.id !== currentNovelId) continue;
          currentNovelId = novel.id;
          const total = await countLegacyChapters(novel.id);
          appendOffloadLog(`${novel.title}: ${total} legacy chapter(s)`, "info");
          try {
            while (!offloadStopRef.current) {
              const batch = await loadLegacyChapterBatch(novel.id, chapterCursor, 25);
              if (!batch.length) break;
              for (const chapter of batch) {
                if (offloadStopRef.current) break;
                let failure: string | null = null;
                try {
                  const stored = await storeChapterContentInR2({ data: { novelId: novel.id, chapterId: chapter.id, original: chapter.content_original, translated: chapter.content_translated, updatedAt: chapter.updated_at } });
                  await markChapterOffloaded(chapter, stored.key);
                  appendOffloadLog(`${novel.title} · Ch. ${chapter.number}: uploaded, verified, and cleared`, "success");
                } catch (cause) {
                  failure = cause instanceof Error ? cause.message : "Offload failed";
                  appendOffloadLog(`${novel.title} · Ch. ${chapter.number}: ${failure}`, "error");
                }
                chapterCursor = chapter.id;
                const failed = failure ? [...state.failed.filter((item) => item.chapterId !== chapter.id), { novelId: novel.id, chapterId: chapter.id, title: `${novel.title} · Ch. ${chapter.number}`, error: failure }] : state.failed;
                persist({ ...state, novelCursor, currentNovelId, chapterCursor, processedChapters: state.processedChapters + 1, failed });
                setOffloadProgress(`${novel.title} · ${state.processedChapters} chapters · ${state.failed.length} failed`);
              }
            }
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : "Could not load chapter batch";
            appendOffloadLog(`${novel.title}: ${message}`, "error");
            persist({ ...state, novelCursor, currentNovelId, chapterCursor, failed: [...state.failed, { novelId: novel.id, chapterId: "batch", title: novel.title, error: message }] });
          }
          if (offloadStopRef.current) break;
          novelCursor = novel.id;
          chapterCursor = null;
          currentNovelId = null;
          persist({ ...state, novelCursor, chapterCursor, currentNovelId, completedNovels: state.completedNovels + 1 });
          queryClient.invalidateQueries({ queryKey: ["admin-chapters", novel.id] });
        }
      }
      setOffloadProgress(offloadStopRef.current ? `Stopped · ${summarizeOffloadProgress(state, totalNovels)}` : `Finished · ${summarizeOffloadProgress(state, totalNovels)}`);
      appendOffloadLog(offloadStopRef.current ? "Stopped. Resume to continue; failed chapters remain listed for follow-up." : `Complete · ${summarizeOffloadProgress(state, totalNovels)}`, offloadStopRef.current ? "info" : "success");
      queryClient.invalidateQueries({ queryKey: ["admin-novels"] });
      queryClient.invalidateQueries({ queryKey: ["catalog", "public"] });
      if (!offloadStopRef.current && state.failed.length === 0) { localStorage.removeItem(offloadKey); persistOffload(EMPTY_OFFLOAD_RESUME); }
    } catch (cause) {
      appendOffloadLog(cause instanceof Error ? cause.message : "All-novels offload paused", "error");
      setOffloadProgress("Paused by an error. Resume to continue.");
    } finally { offloadRunningRef.current = false; setOffloadActive(false); }
  };

  const { edit: editSlug } = Route.useSearch();
  useEffect(() => {
    if (!editSlug || !novels.length) return;
    const target = novels.find((n) => n.slug === editSlug);
    if (target) openEdit(target);
    navigate({ to: "/admin", search: {}, replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editSlug, novels]);

  const handleSignOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", search: { redirect: "/admin" }, replace: true });
  };

  const openEdit = (n: NovelRecord) => {
    setForm({
      id: n.id,
      title: n.title,
      slug: n.slug,
      original_title: n.original_title ?? "",
      original_author: n.original_author ?? "",
      category: n.category,
      genres: n.genres ?? [],
      tags: n.tags ?? [],
      status: n.status,
      language_mode: n.language_mode,
      original_language: n.original_language ?? "Chinese",
      translated_language: n.translated_language ?? "English",
      cover_url: n.cover_url ?? "",
      synopsis: n.synopsis ?? "",
    });
    setOrganization(n.chapter_organization ?? { mode: "flat", groups: [] });
    setModalOpen(true);
    setTagDraft("");
  };

  if (roleLoading) {
    return <div className="min-h-screen bg-background text-foreground flex items-center justify-center">Checking permissions...</div>;
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
        <div className="max-w-md rounded-xl border border-border bg-card p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-warning" />
          <h1 className="mt-4 text-xl font-bold">Admin access required</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account ({user.email}) does not have the admin role yet.
          </p>
          <p className="mt-3 rounded-lg bg-background p-2 font-mono text-xs text-foreground break-all">
            User ID: {user.id}
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link to="/" className="rounded-lg border border-border px-4 py-2 text-sm text-foreground hover:bg-muted">
              Go Home
            </Link>
            <Button variant="outline" onClick={handleSignOut} className="border-border text-foreground">
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const filtered = novels.filter(
    (n) =>
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      (n.original_title ?? "").toLowerCase().includes(search.toLowerCase()),
  );
  const NOVELS_PER_PAGE = 50;
  const novelPages = Math.max(1, Math.ceil(filtered.length / NOVELS_PER_PAGE));
  const curPage = Math.min(novelPage, novelPages - 1);
  const visibleNovels = filtered.slice(curPage * NOVELS_PER_PAGE, (curPage + 1) * NOVELS_PER_PAGE);
  const allSelected = visibleNovels.length > 0 && visibleNovels.every((n) => selectedIds.includes(n.id));

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <ThemePicker />
          <div className="flex items-center gap-4">
            <Link to="/" className="text-lg font-bold text-primary"><SiteBrand iconClassName="text-primary" /></Link>
            <span className="text-sm text-muted-foreground">/ Admin Novels</span>
          </div>
          <div className="flex items-center gap-3">
            <Button asChild variant="outline" size="sm" className="gap-1.5"><Link to="/admin/settings"><Settings className="h-4 w-4" /> Site Settings</Link></Button>
            <span className="hidden sm:inline text-xs text-muted-foreground">{user.email}</span>
            <Button variant="ghost" size="sm" onClick={handleSignOut} className="text-foreground hover:text-foreground gap-1.5">
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Novels ({novels.length})</h1>
            <p className="text-sm text-muted-foreground">Add, edit, bulk-update, or manage chapters for your novels.</p>
          </div>
          <div className="flex gap-2">
          <Button variant="outline" onClick={() => setSiteImportOpen(true)} className="border-border text-foreground gap-1.5">
            <Upload className="h-4 w-4" /> Site Import
          </Button>
          <Button
            onClick={() => {
              setForm(EMPTY_FORM);
              setOrganization({ mode: "flat", groups: [] });
              setTagDraft("");
              setModalOpen(true);
            }}
            className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
          >
            <Plus className="h-4 w-4" /> Add Novel
          </Button>
          </div>
        </div>
        <SiteImportDialog open={siteImportOpen} onOpenChange={setSiteImportOpen} />
        <section className="mt-5 rounded-xl border border-destructive/40 bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold">Offload all novels to R2</h2><p className="mt-1 text-xs text-muted-foreground">Sequentially uploads legacy chapter bodies, verifies them, then clears Supabase text. Keep this page open; closing or sleeping the browser pauses processing.</p></div>
            <div className="flex gap-2">
              {!offloadActive && <Button variant="destructive" onClick={() => void runAllNovelsOffload(Boolean(offloadState.novelCursor || offloadState.currentNovelId))} className="gap-1.5"><Database className="h-4 w-4" />{offloadState.novelCursor || offloadState.currentNovelId ? "Resume offload" : "Offload all novels"}</Button>}
              {offloadActive && <Button variant="outline" onClick={() => { offloadStopRef.current = true; }}>Stop</Button>}
            </div>
          </div>
          {(offloadActive || offloadLogs.length > 0 || offloadState.failed.length > 0) && <div className="mt-4 space-y-3">
            <JobActivity title="All-novels R2 offload" active={offloadActive} progress={offloadProgress ?? summarizeOffloadProgress(offloadState, novels.length)} entries={offloadLogs} onStop={() => { offloadStopRef.current = true; }} onDismiss={() => setOffloadLogs([])} />
            {offloadState.failed.length > 0 && <div className="max-h-36 overflow-y-auto rounded-md border border-destructive/30 p-2 text-xs"><strong>{offloadState.failed.length} failed item(s) need follow-up</strong>{offloadState.failed.map((item) => <p key={`${item.novelId}:${item.chapterId}`} className="mt-1 text-destructive">{item.title}: {item.error}</p>)}</div>}
          </div>}
        </section>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Input
            value={search}
            onChange={(e) => (setSearch(e.target.value), setNovelPage(0))}
            placeholder="Search novels by title..."
            className="max-w-xs bg-background border-border text-foreground"
          />

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs">
              <span className="font-medium text-primary">{selectedIds.length} selected</span>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-border text-xs"
                onClick={() => bulkUpdateMutation.mutate({ ids: selectedIds, patch: { status: "completed" } })}
              >
                Mark Completed
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-border text-xs"
                onClick={() => bulkUpdateMutation.mutate({ ids: selectedIds, patch: { status: "ongoing" } })}
              >
                Mark Ongoing
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-border text-xs"
                onClick={() => bulkUpdateMutation.mutate({ ids: selectedIds, patch: { language_mode: "dual" } })}
              >
                Set Dual Lang
              </Button>
              <Button
                size="sm"
                variant="destructive"
                className="h-7 text-xs gap-1"
                onClick={() => {
                  if (window.confirm(`Delete ${selectedIds.length} selected novel(s) and all their chapters?`)) {
                    deleteMutation.mutate(selectedIds);
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            </div>
          )}
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-background/60 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => setSelectedIds(e.target.checked ? visibleNovels.map((n) => n.id) : [])}
                  />
                </th>
                <th className="p-3">Novel</th>
                <th className="p-3">Mode</th>
                <th className="p-3">Status</th>
                <th className="p-3">Chapters</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/80">
              {novelsLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Loading novels...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No novels found.</td></tr>
              ) : (
                visibleNovels.map((n) => (
                  <tr key={n.id} className="hover:bg-background/40">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(n.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, n.id] : prev.filter((id) => id !== n.id),
                          )
                        }
                      />
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-foreground">{n.title}</div>
                      {n.original_title && <div className="text-xs text-muted-foreground">{n.original_title}</div>}
                    </td>
                    <td className="p-3">
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize text-foreground">
                        {n.language_mode}
                      </span>
                    </td>
                    <td className="p-3 capitalize text-foreground">{n.status}</td>
                    <td className="p-3 tabular-nums text-foreground">{n.total_chapters}</td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to="/admin/novels/$slug/chapters"
                          params={{ slug: n.slug }}
                          className="inline-flex items-center gap-1 rounded-md bg-primary/20 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/30"
                        >
                          <BookOpen className="h-3.5 w-3.5" /> Chapters
                        </Link>
                        <Link
                          to="/novel/$slug"
                          params={{ slug: n.slug }}
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="View public page"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(n)}
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="Edit novel"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete "${n.title}" and all its chapters?`)) {
                              deleteMutation.mutate([n.id]);
                            }
                          }}
                          className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          title="Delete novel"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {novelPages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2 text-xs text-muted-foreground">
            <button type="button" disabled={curPage === 0} onClick={() => setNovelPage(curPage - 1)} className="rounded border border-border px-2 py-1 disabled:opacity-40">Prev</button>
            <span>Page {curPage + 1} of {novelPages} · {filtered.length} novels</span>
            <button type="button" disabled={curPage >= novelPages - 1} onClick={() => setNovelPage(curPage + 1)} className="rounded border border-border px-2 py-1 disabled:opacity-40">Next</button>
          </div>
        )}
      </main>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-card border-border text-foreground">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit Novel" : "Add Novel"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!form.title.trim()) {
                toast.error("Title is required");
                return;
              }
              saveMutation.mutate({ ...form, tags: normalizeTags([...form.tags, tagDraft]) });
            }}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Title</Label>
                <Input
                  value={form.title}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      title: e.target.value,
                      slug: f.id ? f.slug : slugifyTitle(e.target.value),
                    }))
                  }
                  className="mt-1 bg-background border-border"
                  required
                />
              </div>
              <div>
                <Label>URL Slug</Label>
                <Input
                  value={form.slug}
                  onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                  className="mt-1 bg-background border-border"
                  required
                />
              </div>
              <div>
                <Label>Original Title</Label>
                <Input
                  value={form.original_title}
                  onChange={(e) => setForm((f) => ({ ...f, original_title: e.target.value }))}
                  className="mt-1 bg-background border-border"
                />
              </div>
              <div>
                <Label>Original Author</Label>
                <Input
                  value={form.original_author}
                  onChange={(e) => setForm((f) => ({ ...f, original_author: e.target.value }))}
                  className="mt-1 bg-background border-border"
                />
              </div>
              <div>
                <Label>Status</Label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  {NOVEL_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Language Mode</Label>
                <select
                  value={form.language_mode}
                  onChange={(e) => setForm((f) => ({ ...f, language_mode: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="dual">Dual Language (Original + Translated)</option>
                  <option value="single">Single Language</option>
                </select>
              </div>
              <div>
                <Label>Primary Category</Label>
                <select
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  {NOVEL_GENRES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Cover Image URL</Label>
                <Input
                  value={form.cover_url}
                  onChange={(e) => setForm((f) => ({ ...f, cover_url: e.target.value }))}
                  placeholder="https://..."
                  className="mt-1 bg-background border-border"
                />
              </div>
            </div>

            <div>
              <Label>Genres</Label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {NOVEL_GENRES.map((g) => {
                  const active = form.genres.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          genres: active ? f.genres.filter((x) => x !== g) : [...f.genres, g],
                        }))
                      }
                      className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                        active
                          ? "border-primary bg-primary/20 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <Label htmlFor="novel-tags">Tags</Label>
              <TagEditor tags={form.tags} draft={tagDraft} onDraftChange={setTagDraft} onChange={tags => setForm(f => ({ ...f, tags }))} suggestions={normalizeTags([...novels.flatMap(n => n.tags), "Cultivation", "Overpowered Protagonist", "System", "Reincarnation", "Weak to Strong", "Fast Paced", "Swordsmanship", "Alchemy"])} />
            </div>

            <section className="space-y-3 rounded-md border border-border p-3">
              <Label>Chapter organization</Label>
              <select aria-label="Chapter organization mode" className="w-full rounded-md border border-border bg-background p-2 text-sm" value={organization.mode} onChange={(event) => setOrganization((value) => ({ ...value, mode: event.target.value as ChapterOrganization["mode"] }))}>
                <option value="flat">Flat list</option><option value="continuous">Groups, continuous numbering</option><option value="reset">Groups, restart display numbering</option>
              </select>
              {organization.mode !== "flat" && <p className="text-xs text-muted-foreground">Positions count chapters in reading order — 1 is the first chapter, so 1–100 means the first 100 chapters.</p>}
              {organization.groups.map((group, index) => {
                const captured = previewChapters.filter((chapter) => chapter.position >= group.start && chapter.position <= group.end);
                const preview = captured.length ? `Captures ${captured.length} chapters (Ch. ${captured[0]!.position}–${captured[captured.length - 1]!.position})` : "Captures 0 chapters";
                return <div key={`${group.order}-${index}`} className="grid grid-cols-2 gap-2 rounded border border-border p-2 sm:grid-cols-5">
                  <Input aria-label="Group name" placeholder="Volume name" value={group.name} onChange={(event) => setOrganization((value) => ({ ...value, groups: value.groups.map((item, i) => i === index ? { ...item, name: event.target.value } : item) }))} />
                  <Input aria-label="From (position)" type="number" placeholder="From (position)" value={group.start} onChange={(event) => setOrganization((value) => ({ ...value, groups: value.groups.map((item, i) => i === index ? { ...item, start: Number(event.target.value) } : item) }))} />
                  <Input aria-label="Through (position)" type="number" placeholder="Through (position)" value={group.end} onChange={(event) => setOrganization((value) => ({ ...value, groups: value.groups.map((item, i) => i === index ? { ...item, end: Number(event.target.value) } : item) }))} />
                  <div className="flex gap-1"><Button type="button" variant="outline" disabled={!index} onClick={() => setOrganization((value) => { const groups = [...value.groups]; [groups[index - 1], groups[index]] = [groups[index]!, groups[index - 1]!]; return { ...value, groups: groups.map((g, order) => ({ ...g, order })) }; })}>↑</Button><Button type="button" variant="outline" disabled={index === organization.groups.length - 1} onClick={() => setOrganization((value) => { const groups = [...value.groups]; [groups[index], groups[index + 1]] = [groups[index + 1]!, groups[index]!]; return { ...value, groups: groups.map((g, order) => ({ ...g, order })) }; })}>↓</Button></div>
                  <Button type="button" variant="outline" onClick={() => setOrganization((value) => ({ ...value, groups: value.groups.filter((_, i) => i !== index).map((g, order) => ({ ...g, order })) }))}>Remove</Button>
                  <p className="col-span-2 text-xs text-muted-foreground sm:col-span-5">{preview}</p>
                </div>;
              })}
              {organization.mode !== "flat" && <Button type="button" variant="outline" onClick={() => setOrganization((value) => ({ ...value, groups: [...value.groups, { name: `Volume ${value.groups.length + 1}`, start: 1, end: 100, order: value.groups.length }] }))}>Add group</Button>}
            </section>
            <div>
              <Label>Synopsis</Label>
              <Textarea
                value={form.synopsis}
                onChange={(e) => setForm((f) => ({ ...f, synopsis: e.target.value }))}
                rows={4}
                className="mt-1 bg-background border-border"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)} className="border-border">
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                {saveMutation.isPending ? "Saving..." : "Save Novel"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}