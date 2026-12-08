import { useEffect } from 'react';
import { BookOpen } from 'lucide-react';
import { useSiteSettings } from '@/hooks/use-site-settings';
import { brandTitle, donationLinks } from '@/lib/site-settings';

export function SiteLogo({ className, iconClassName }: { className?: string | undefined; iconClassName?: string | undefined }) {
  const { logo_src } = useSiteSettings(); className ??= "size-6"; iconClassName ??= "text-catalog-primary";
  return logo_src
    ? <img src={logo_src} alt="" className={`${className} shrink-0 rounded object-contain`} />
    : <BookOpen className={`${className} shrink-0 ${iconClassName}`} aria-hidden />;
}
export function SiteName() { return <span suppressHydrationWarning>{useSiteSettings().site_name}</span>; }
export function SiteBrand({ logoClassName, iconClassName }: { logoClassName?: string | undefined; iconClassName?: string | undefined }) {
  return <span className="inline-flex min-w-0 items-center gap-2"><SiteLogo className={logoClassName} iconClassName={iconClassName} /><span className="truncate"><SiteName /></span></span>;
}
export function DonationLinks({ className = '' }: { className?: string }) {
  const links = donationLinks(useSiteSettings());
  if (!links.length) return null;
  return <span className={`inline-flex flex-wrap gap-3 ${className}`}>{links.map(l => <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" className="hover:underline">Support on {l.label}</a>)}</span>;
}
/** Keeps the browser tab title and favicon in sync with the configured brand. */
export function SiteBrandSync() {
  const { site_name, logo_src } = useSiteSettings();
  useEffect(() => {
    const apply = () => { const next = brandTitle(document.title, site_name); if (next !== document.title) document.title = next; };
    apply();
    const titleEl = document.querySelector('title');
    const observer = new MutationObserver(apply);
    observer.observe(titleEl ?? document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [site_name]);
  useEffect(() => {
    if (!logo_src) return;
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    const prev = link.href; const prevType = link.type;
    link.href = logo_src; link.removeAttribute('type');
    return () => { link.href = prev; link.type = prevType; };
  }, [logo_src]);
  return null;
}
