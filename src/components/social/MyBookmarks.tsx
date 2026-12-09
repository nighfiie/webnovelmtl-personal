import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Plus, Pencil, Search } from 'lucide-react';
import { useReaderLibrary } from '@/hooks/use-reader-library';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CategoryDialog } from './CategoryDialog';
import { BookmarkButton } from './BookmarkButton';

export function MyBookmarks() {
  const library = useReaderLibrary();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  if (!library.user) return null;
  const { categories = [], bookmarks = [], progress = [] } = library.data ?? {};
  const active = filter === 'all' || filter === 'reading' || categories.some(c => c.id === filter) ? filter : 'all';
  const options = [{ id: 'all', name: 'All' }, { id: 'reading', name: 'Reading' }, ...categories];
  const matches = (id: string | null, category: string) => category === 'all' || (category === 'reading' ? id === null : id === category);
  const results = bookmarks.filter(b => matches(b.category_id, active) && b.novels?.title.toLowerCase().includes(search.toLowerCase()));
  const pages = Math.max(1, Math.ceil(results.length / 24));
  const currentPage = Math.min(page, pages);
  const editing = categories.find(c => c.id === edit);
  return <section className="mb-8 border-b border-border pb-8">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">My Bookmarks</h2><Button variant="outline" size="sm" onClick={() => setEdit('new')}><Plus className="h-4 w-4" />New category</Button></div>
    <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Bookmark categories">
      {options.map(c => <Button key={c.id} role="tab" aria-selected={active === c.id} variant={active === c.id ? 'default' : 'outline'} size="sm" className="max-w-full" onClick={() => { setFilter(c.id); setPage(1); }}><span className="truncate">{c.name}</span><span>{bookmarks.filter(b => matches(b.category_id, c.id)).length}</span></Button>)}
      {categories.some(c => c.id === active) && <Button variant="ghost" size="icon" aria-label="Edit selected category" title="Edit category" onClick={() => setEdit(active)}><Pencil className="h-4 w-4" /></Button>}
    </div>
    <div className="relative my-4 max-w-sm"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input aria-label="Search bookmarks" placeholder="Search bookmarks" className="pl-9" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></div>
    {library.isPending ? <p className="text-sm text-muted-foreground">Loading bookmarks…</p> : library.isError ? <div className="flex items-center gap-2 text-sm">Could not load bookmarks.<Button variant="outline" onClick={() => void library.refetch()}>Retry</Button></div> : !results.length ? <p className="text-sm text-muted-foreground">{search ? 'No matching bookmarks.' : 'No bookmarks in this category.'}</p> :
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {results.slice((currentPage - 1) * 24, currentPage * 24).map(b => {
          const n = b.novels;
          if (!n) return null;
          const p = progress.find(p => p.novel_id === b.novel_id);
          return <article key={b.id} className="flex min-w-0 gap-3 border-b border-border pb-4">
            <Link to="/novel/$slug" params={{ slug: n.slug }} className="w-20 shrink-0">{n.cover_url ? <img src={n.cover_url} alt={n.title} className="aspect-[2/3] w-full rounded-md object-cover" /> : <div className="aspect-[2/3] rounded-md bg-muted" />}</Link>
            <div className="min-w-0 flex-1 space-y-2"><Link to="/novel/$slug" params={{ slug: n.slug }} className="line-clamp-2 text-sm font-medium hover:text-primary">{n.title}</Link>
              {p ? <Link to="/novel/$slug/chapter/$number" params={{ slug: n.slug, number: p.chapter_id ?? String(p.chapter_number) }} className="block text-xs text-primary">Continue · Ch. {p.chapter_number}</Link> : <p className="text-xs text-muted-foreground">Not started</p>}
              <BookmarkButton novelId={b.novel_id} />
            </div>
          </article>;
        })}
      </div>}
    {pages > 1 && <div className="mt-4 flex items-center justify-center gap-3"><Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</Button><span className="text-sm">{currentPage} / {pages}</span><Button variant="outline" size="sm" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</Button></div>}
    {edit && <CategoryDialog key={edit} open onOpenChange={open => { if (!open) setEdit(null); }} {...(editing ? { initialName: editing.name, onDelete: () => library.deleteCategory(editing.id) } : {})} onSave={name => editing ? library.renameCategory(editing.id, name) : library.createCategory(name)} />}
  </section>;
}
