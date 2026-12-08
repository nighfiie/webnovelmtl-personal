import { useSiteSettings } from "@/hooks/use-site-settings";
import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { CatalogShell, CatalogError, CatalogNotFound, EmptyCatalog } from '@/components/catalog/CatalogShell';
import { NovelCard } from '@/components/catalog/NovelCard';
import { NovelShowcase } from '@/components/catalog/NovelShowcase';
import { selectShowcaseNovels } from '@/lib/novel-showcase';
import { ChapterFeed } from '@/components/catalog/ChapterFeed';
import { publicCatalogOptions, rankNovels, catalogLabels, catalogHead } from '@/lib/public-catalog';

export const Route = createFileRoute('/')({
  head: () => catalogHead('ReadNovel — Wuxia, Light & Korean Novels', 'Discover web novels, explore genres, and read the latest chapters on ReadNovel.'),
  staticData: { importedDocument: { html: { lang: 'en', 'data-theme': 'moonlit-pavilion' } } },
  loader: async ({ context }) => { await context.queryClient.ensureQueryData(publicCatalogOptions); },
  errorComponent: CatalogError, notFoundComponent: CatalogNotFound,
  component: HomePage,
});
function HomeHeading() {
  const { site_name, tagline } = useSiteSettings();
  return <><h1 className="font-display-font text-2xl" suppressHydrationWarning>{site_name}</h1>{tagline && <p className="mt-2 text-sm text-catalog-muted" suppressHydrationWarning>{tagline}</p>}</>;
}
function HomePage() {
  const { data: { novels, chapters } } = useSuspenseQuery(publicCatalogOptions);
  const showcase = selectShowcaseNovels(novels);
  return <CatalogShell>
    <HomeHeading />
    {!showcase.length ? <EmptyCatalog message="New novels are coming soon." /> : <NovelShowcase novels={showcase} chapters={chapters} />}
    <div className="mt-6 flex flex-wrap gap-2">{catalogLabels(novels).slice(0,16).map(g=><Button key={g.label} asChild variant="outline" size="sm"><Link to="/browse" search={{genre:g.label}}>{g.label}<span className="text-catalog-muted">{g.count}</span></Link></Button>)}</div>
    <section className="mt-10 grid min-w-0 grid-cols-1 gap-10 lg:grid-cols-2 [&>div]:min-w-0">
      <div><div className="flex items-center justify-between border-b border-catalog-border pb-3"><h2 className="font-display-font text-xl">Latest Updates</h2><Button asChild variant="link" size="sm"><Link to="/updates">View all</Link></Button></div><ChapterFeed chapters={chapters.slice(0,8)} novels={novels} /></div>
      <div><div className="flex items-center justify-between border-b border-catalog-border pb-3"><h2 className="font-display-font text-xl">Popular Novels</h2><Button asChild variant="link" size="sm"><Link to="/rankings">View all</Link></Button></div><div className="mt-4 grid gap-3">{rankNovels(novels,'popular').slice(0,4).map(n=><NovelCard key={n.id} novel={n} />)}</div></div>
    </section>
    <section className="mt-10"><h2 className="border-b border-catalog-border pb-3 font-display-font text-xl">Recently Added</h2><div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">{[...novels].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)).slice(0,6).map(n=><NovelCard key={n.id} novel={n} />)}</div></section>
  </CatalogShell>;
}
