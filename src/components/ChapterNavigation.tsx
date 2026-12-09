import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { chapterRangeStart, chapterRanges, chaptersInRange, CHAPTER_RANGE_SIZE, type ChapterSummary } from "@/lib/chapter-navigation";
import { formatChapterLabel, presentChapters, type ChapterOrganization } from "@/lib/chapter-organization";

function RangeSelect({ ranges, value, onChange }: { ranges: number[]; value: number; onChange: (value: number) => void }) {
  return <Select value={String(value)} onValueChange={(next) => onChange(Number(next))}><SelectTrigger aria-label="Chapter range" className="w-36 shrink-0 bg-background text-foreground"><SelectValue /></SelectTrigger><SelectContent className="bg-background text-foreground">{ranges.map((start) => <SelectItem key={start} value={String(start)}>{start}–{start + CHAPTER_RANGE_SIZE - 1}</SelectItem>)}</SelectContent></Select>;
}

type ChapterMeta = ChapterSummary & { classification?: string | null; display_label?: string | null };
type OrganizationProp = ChapterOrganization | null | undefined;

export function NovelChapterList({ chapters, slug, organization }: { chapters: ChapterMeta[]; slug: string; organization?: OrganizationProp }) {
  const [search, setSearch] = useState("");
  const [selectedRange, setSelectedRange] = useState<string | number | null>(null);
  const [order, setOrder] = useState("oldest");
  const [jump, setJump] = useState("");
  const [jumpError, setJumpError] = useState("");
  const navigate = useNavigate();
  const config = organization ?? { mode: "flat" as const, groups: [] };
  const presented = useMemo(() => presentChapters(chapters, config), [chapters, config]);
  const query = search.trim().toLowerCase();
  const matching = presented.filter((chapter) => !query || `${chapter.title} ${chapter.label} ${chapter.classification ?? ""} ${chapter.number}`.toLowerCase().includes(query));
  const grouped = config.mode !== "flat";
  const selections: (number | string)[] = grouped ? [...new Set(matching.map((chapter) => chapter.groupName ?? "Ungrouped"))] : chapterRanges(matching);
  if (order === "newest") selections.reverse();
  const active = selectedRange !== null && selections.includes(selectedRange) ? selectedRange : selections[0];
  const visible = matching.filter((chapter) => !selections.length || (active === "Ungrouped" ? !chapter.groupName : grouped ? chapter.groupName === active : chapterRangeStart(chapter.number) === active)).sort((a, b) => order === "newest" ? b.number - a.number : a.number - b.number);
  const chapterLabel = (chapter: typeof presented[number]) => formatChapterLabel(chapter, config.mode);
  return <div className="mt-4 space-y-4"><div className="flex flex-wrap items-center gap-2"><div className="relative min-w-0 flex-1 basis-48"><Search className="absolute left-3 top-3 h-3.5 w-3.5 text-muted-foreground" /><Input aria-label="Search chapters" placeholder="Search chapters" value={search} onChange={(event) => { setSearch(event.target.value); setSelectedRange(null); }} className="pl-9" /></div>
    {selections.length > 0 && <Select value={String(active)} onValueChange={(value) => setSelectedRange(grouped ? value : Number(value))}><SelectTrigger aria-label={grouped ? "Chapter group" : "Chapter range"} className="w-40"><SelectValue /></SelectTrigger><SelectContent>{selections.map((item) => <SelectItem key={item} value={String(item)}>{grouped ? item : `${item}–${Number(item) + CHAPTER_RANGE_SIZE - 1}`}</SelectItem>)}</SelectContent></Select>}
    <Select value={order} onValueChange={(value) => { setOrder(value); setSelectedRange(null); }}><SelectTrigger aria-label="Chapter order" className="w-36"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="oldest">Oldest first</SelectItem><SelectItem value="newest">Newest first</SelectItem></SelectContent></Select>
    <form className="flex items-center gap-1" onSubmit={(event) => { event.preventDefault(); const target = chapters.find((chapter) => chapter.number === Number(jump)); if (!jump.trim() || !target) { setJumpError("That chapter is not available."); return; } setJumpError(""); void navigate({ to: "/novel/$slug/chapter/$number", params: { slug, number: String(target.number) } }); }}><Input aria-label="Jump to chapter number" type="number" step="any" placeholder="Chapter #" value={jump} onChange={(event) => { setJump(event.target.value); setJumpError(""); }} className="w-28" /><Button type="submit" variant="outline" size="icon" aria-label="Go to chapter"><ArrowRight /></Button></form></div>
    {jumpError && <p role="alert" className="text-sm text-destructive">{jumpError}</p>}<p className="text-xs text-muted-foreground">{visible.length} of {matching.length} {query ? "matching " : ""}chapters</p>
    {!visible.length ? <p className="text-sm text-muted-foreground">No matching chapters.</p> : <div className="space-y-4">{grouped && <h3 className="font-semibold">{active}</h3>}<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{visible.map((chapter) => <Button asChild variant="outline" key={chapter.id} className="h-auto min-h-12 min-w-0 justify-start px-3 py-3"><Link to="/novel/$slug/chapter/$number" params={{ slug, number: String(chapter.number) }} title={chapterLabel(chapter)}><span className="truncate">{chapterLabel(chapter)}</span></Link></Button>)}</div></div>}
  </div>;
}

export function ReaderChapterNavigation({ chapters, slug, currentNumber, organization }: { chapters: ChapterMeta[]; slug: string; currentNumber: number; organization?: OrganizationProp }) {
  const [range, setRange] = useState(chapterRangeStart(currentNumber));
  const navigate = useNavigate();
  const config = organization ?? { mode: "flat" as const, groups: [] };
  const presented = presentChapters(chapters, config);
  const grouped = config.mode !== "flat";
  const groups = grouped ? [...new Set(presented.map((chapter) => chapter.groupName ?? "Ungrouped"))] : [];
  const current = presented.find((chapter) => chapter.number === currentNumber);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const activeGroup = selectedGroup ?? current?.groupName ?? "Ungrouped";
  const ranges = chapterRanges(chapters);
  const visible = grouped ? presented.filter((chapter) => (chapter.groupName ?? "Ungrouped") === activeGroup) : chaptersInRange(presented, range);
  if (!chapters.length) return null;
  const selected = visible.some((chapter) => chapter.number === currentNumber) ? String(currentNumber) : "";
  return <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">{grouped ? <Select value={activeGroup} onValueChange={(name) => { setSelectedGroup(name); const first = presented.find((chapter) => (chapter.groupName ?? "Ungrouped") === name); if (first) void navigate({ to: "/novel/$slug/chapter/$number", params: { slug, number: String(first.number) } }); }}><SelectTrigger aria-label="Chapter group" className="w-36"><SelectValue /></SelectTrigger><SelectContent>{groups.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}</SelectContent></Select> : ranges.length > 0 && <RangeSelect ranges={ranges} value={range} onChange={setRange} />}<Select value={selected} onValueChange={(number) => { void navigate({ to: "/novel/$slug/chapter/$number", params: { slug, number } }); }}><SelectTrigger aria-label="Jump to chapter" className="w-44 min-w-0 flex-1"><SelectValue placeholder="Choose chapter" /></SelectTrigger><SelectContent className="max-w-[calc(100vw-2rem)]">{visible.map((chapter) => <SelectItem key={chapter.id} value={String(chapter.number)}>{formatChapterLabel(chapter, config.mode)}</SelectItem>)}</SelectContent></Select></div>;
}
