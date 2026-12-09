import { SiteName } from "@/components/SiteBrand";
import { ThemePicker } from "@/components/SiteTheme";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ArrowLeft, Globe, Layers, Settings, Pencil } from "lucide-react";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { supabase } from "@/integrations/supabase/client";
import { NovelReadingStatus } from "@/components/social/NovelReadingStatus";
import { BookmarkButton } from "@/components/social/BookmarkButton";
import { NovelRating } from "@/components/NovelRating";
import { Reviews } from "@/components/social/Reviews";
import type { NovelRecord } from "@/lib/novels";
import { chapterListOptions } from "@/lib/chapter-list";
import { NovelChapterList } from "@/components/ChapterNavigation";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/novel/$slug")({
  head: ({ params }) => ({
    meta: [
      { title: `${params.slug.replace(/-/g, " ")} — ReadNovel` },
      { name: "description", content: "Read chapters and dual-language translations on ReadNovel." },
      { property: "og:title", content: `${params.slug.replace(/-/g, " ")} — ReadNovel` },
      { property: "og:description", content: "Read chapters and dual-language translations on ReadNovel." },
      { property: "og:type", content: "book" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: NovelDetailPage,
});

function NovelDetailPage() {
  const { slug } = Route.useParams();
  const isAdmin = useIsAdmin();

  const { data: novel, isLoading: novelLoading } = useQuery({
    queryKey: ["novel", slug],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("novels")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      return data as NovelRecord | null;
    },
  });

  const { data: chapters = [], isLoading: chaptersLoading, isError: chaptersError, refetch: refetchChapters } = useQuery(chapterListOptions(novel?.id ?? ""));

  if (novelLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        Loading novel...
      </div>
    );
  }

  if (!novel) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center px-4 text-center">
        <h1 className="text-2xl font-bold">Novel not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">This novel does not exist or has been removed.</p>
        <Link to="/" className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary">
          Back to Home
        </Link>
      </div>
    );
  }

  const firstChapter = chapters[0];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <ThemePicker />
          <div className="flex items-center gap-3">
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4" /> <SiteName />
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/browse" className="text-sm text-foreground hover:text-foreground">Browse</Link>
            {isAdmin && (
              <>
                <Link
                  to="/admin"
                  search={{ edit: novel.slug }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit Novel
                </Link>
                <Link
                  to="/admin/novels/$slug/chapters"
                  params={{ slug: novel.slug }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  <Settings className="h-3.5 w-3.5" /> Chapters
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        <div className="grid gap-8 md:grid-cols-[220px_1fr]">
          <div className="mx-auto w-52 md:w-full">
            {novel.cover_url ? (
              <img
                src={novel.cover_url}
                alt={novel.title}
                className="aspect-[2/3] w-full rounded-xl border border-border object-cover shadow-lg"
              />
            ) : (
              <div className="flex aspect-[2/3] w-full items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
                <BookOpen className="h-10 w-10" />
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-primary/15 px-2.5 py-0.5 font-medium text-primary">
                  {novel.category}
                </span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 capitalize text-foreground">
                  {novel.status}
                </span>
                {novel.language_mode === "dual" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2.5 py-0.5 font-medium text-success">
                    <Globe className="h-3 w-3" /> Dual Language ({novel.original_language} / {novel.translated_language})
                  </span>
                )}
              </div>
              <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground md:text-3xl">
                {novel.title}
              </h1>
              {novel.original_title && (
                <p className="mt-1 text-base text-muted-foreground">{novel.original_title}</p>
              )}
              {novel.original_author && (
                <p className="mt-1 text-sm text-muted-foreground">Author: {novel.original_author}</p>
              )}
            </div>

            {novel.genres.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {novel.genres.map((g) => (
                  <span key={g} className="rounded-md border border-border bg-background/70 px-2 py-0.5 text-xs text-foreground">
                    {g}
                  </span>
                ))}
              </div>
            )}

            {(novel.tags ?? []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {novel.tags.map((t) => (
                  <Link key={t} to="/browse" search={{ tag: t } as never} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs text-primary hover:bg-primary/20">
                    #{t}
                  </Link>
                ))}
              </div>
            )}

            {novel.synopsis && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">
                {novel.synopsis}
              </p>
            )}

            <NovelReadingStatus novelId={novel.id} slug={novel.slug} numbers={chapters.map(c => c.number)} loading={chaptersLoading || chaptersError} />

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {firstChapter && (
                <Link
                  to="/novel/$slug/chapter/$number"
                  params={{ slug: novel.slug, number: firstChapter.id }}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary"
                >
                  <BookOpen className="h-4 w-4" /> Start Reading (Ch. {firstChapter.display_number ?? firstChapter.display_label ?? firstChapter.number})
                </Link>
              )}
              <BookmarkButton novelId={novel.id} />
              <NovelRating novel={novel} showCount />
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <Layers className="h-4 w-4" /> {novel.total_chapters} Chapters
              </span>
            </div>
          </div>
        </div>

        <section className="mt-10 border-t border-border pt-8">
          <h2 className="text-lg font-semibold text-foreground">Chapters</h2>
          {chaptersError ? (
            <div className="mt-4 flex items-center gap-3 text-sm text-muted-foreground">Chapters could not be loaded.<Button variant="outline" size="sm" onClick={() => void refetchChapters()}>Retry</Button></div>
          ) : chaptersLoading ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading chapters...</p>
          ) : chapters.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No chapters available yet.</p>
          ) : (
            <NovelChapterList key={novel.id} chapters={chapters} slug={novel.slug} organization={novel.chapter_organization} />
          )}
        </section>
        <Reviews novelId={novel.id} aggregate={novel} />
      </main>
    </div>
  );
}