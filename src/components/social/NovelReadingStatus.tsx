import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BookOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useReaderLibrary } from '@/hooks/use-reader-library';
import { PROGRESS_KEY, type ProgressEntry } from '@/lib/catalog';
import { readingPosition } from '@/lib/bookmark-categories';

type ChapterPosition = { id: string; number: number; display_number?: string | null; display_label?: string | null };

export function NovelReadingStatus({ novelId, slug, chapters, loading }: { novelId: string; slug: string; chapters: ChapterPosition[]; loading: boolean }) {
  const library = useReaderLibrary();
  const [guest, setGuest] = useState<ProgressEntry | null>(null);
  useEffect(() => { try { const data: unknown = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '[]'); if (Array.isArray(data)) setGuest(data.find(p => p?.slug === slug && Number.isFinite(p.chapter)) ?? null); } catch { /* optional guest history */ } }, [slug]);
  const progress = library.data?.progress.find(p => p.novel_id === novelId);
  const chapter = progress?.chapter_id
    ? chapters.find(item => item.id === progress.chapter_id)
    : chapters.find(item => item.number === progress?.chapter_number);
  const legacyNumber = progress?.chapter_number ?? guest?.chapter;
  const date = progress?.updated_at ?? (guest ? new Date(guest.at).toISOString() : null);
  if (library.user && library.isPending) return <p className="text-sm text-muted-foreground">Loading reading status…</p>;
  if (library.user && library.isError) return <div className="text-sm">Reading status unavailable.<Button variant="ghost" onClick={() => void library.refetch()}>Retry</Button></div>;
  if (legacyNumber == null) return <p className="text-sm text-muted-foreground">Not started</p>;
  const position = readingPosition(chapters.map(item => item.number), chapter?.number ?? legacyNumber);
  const label = chapter?.display_number ?? chapter?.display_label ?? String(legacyNumber);
  const target = chapter?.id ?? String(legacyNumber);
  return <div className="space-y-2 border-l-2 border-primary pl-3">
    <p className="text-sm font-medium">Last read: Chapter {label}{!loading && position.available ? ` · ${position.percent}% of available chapters` : ''}</p>
    {date && <p className="text-xs text-muted-foreground">Last opened {new Date(date).toLocaleDateString()}</p>}
    {chapter || position.available ? <Button asChild><Link to="/novel/$slug/chapter/$number" params={{ slug, number: target }}><BookOpen className="h-4 w-4" />Continue Reading (Ch. {label})</Link></Button> : !loading && <p className="text-xs text-muted-foreground">Your last-read chapter is no longer available.</p>}
  </div>;
}
