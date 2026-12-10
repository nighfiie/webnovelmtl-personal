import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export const DEFAULT_SITE_NAME = 'ReadNovel';
export const DEFAULT_TAGLINE = 'Wuxia, Light and Korean Novels';
export const SITE_ASSETS_BUCKET = 'site-assets';
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif'];

export interface SiteSettings {
  site_name: string;
  tagline: string;
  logo_url: string | null;
  logo_path: string | null;
  kofi_username: string | null;
  patreon_username: string | null;
  admin_chapter_navigation_autosave: boolean;
}
export interface ResolvedSiteSettings extends SiteSettings { logo_src: string | null }

export const DEFAULT_SITE_SETTINGS: ResolvedSiteSettings = {
  site_name: DEFAULT_SITE_NAME, tagline: DEFAULT_TAGLINE, logo_url: null, logo_path: null,
  kofi_username: null, patreon_username: null, admin_chapter_navigation_autosave: false, logo_src: null,
};

const USERNAME = /^[A-Za-z0-9_-]{1,60}$/;

/** Accepts a bare username or a full Ko-fi/Patreon link and returns just the username. */
export function normalizeCreatorHandle(value: string, host: 'ko-fi.com' | 'patreon.com'): string {
  let v = value.trim().replace(/^@/, '');
  const match = v.match(new RegExp(`^(?:https?://)?(?:www\\.)?${host.replace('.', '\\.')}/(?:c/)?([^/?#]+)`, 'i'));
  if (match?.[1]) v = match[1];
  return v;
}

export type SiteSettingsInput = { site_name: string; tagline: string; logo_url: string; kofi_username: string; patreon_username: string; admin_chapter_navigation_autosave?: boolean };
export function validateSiteSettings(input: SiteSettingsInput):
  { ok: true; value: Omit<SiteSettings, 'logo_path'> } | { ok: false; error: string } {
  const site_name = input.site_name.trim().replace(/\s+/g, ' ');
  if (!site_name) return { ok: false, error: 'Website name is required.' };
  if (site_name.length > 60) return { ok: false, error: 'Website name must be 60 characters or fewer.' };
  const tagline = input.tagline.trim();
  if (tagline.length > 120) return { ok: false, error: 'Tagline must be 120 characters or fewer.' };
  const logo_url = input.logo_url.trim();
  if (logo_url && !/^https:\/\/\S+$/i.test(logo_url)) return { ok: false, error: 'Logo link must start with https://.' };
  const kofi = normalizeCreatorHandle(input.kofi_username, 'ko-fi.com');
  if (kofi && !USERNAME.test(kofi)) return { ok: false, error: 'Ko-fi username can only use letters, numbers, - and _.' };
  const patreon = normalizeCreatorHandle(input.patreon_username, 'patreon.com');
  if (patreon && !USERNAME.test(patreon)) return { ok: false, error: 'Patreon username can only use letters, numbers, - and _.' };
  return { ok: true, value: { site_name, tagline, logo_url: logo_url || null, kofi_username: kofi || null, patreon_username: patreon || null, admin_chapter_navigation_autosave: input.admin_chapter_navigation_autosave ?? false } };
}

export function validateLogoFile(file: { size: number; type: string }): string | null {
  if (!LOGO_TYPES.includes(file.type)) return 'Logo must be a PNG, JPG, WebP, SVG or GIF image.';
  if (file.size > MAX_LOGO_BYTES) return 'Logo must be 2 MB or smaller.';
  return null;
}

export function donationLinks(s: Pick<SiteSettings, 'kofi_username' | 'patreon_username'>) {
  const links: { label: string; href: string }[] = [];
  if (s.kofi_username) links.push({ label: 'Ko-fi', href: `https://ko-fi.com/${encodeURIComponent(s.kofi_username)}` });
  if (s.patreon_username) links.push({ label: 'Patreon', href: `https://www.patreon.com/${encodeURIComponent(s.patreon_username)}` });
  return links;
}

/** Replaces the default brand in a page title with the configured name. */
export function brandTitle(title: string, siteName: string): string {
  return siteName && siteName !== DEFAULT_SITE_NAME ? title.split(DEFAULT_SITE_NAME).join(siteName) : title;
}

export const siteSettingsKey = ['site-settings'] as const;
export const siteSettingsOptions = queryOptions({
  queryKey: siteSettingsKey,
  staleTime: 5 * 60_000,
  queryFn: async (): Promise<ResolvedSiteSettings> => {
    const { data, error } = await supabase.from('site_settings')
      .select('site_name, tagline, logo_url, logo_path, kofi_username, patreon_username, admin_chapter_navigation_autosave').eq('id', 1).maybeSingle();
    if (error || !data) return DEFAULT_SITE_SETTINGS;
    let logo_src = data.logo_url;
    if (data.logo_path) {
      const { data: signed } = await supabase.storage.from(SITE_ASSETS_BUCKET).createSignedUrl(data.logo_path, 60 * 60 * 24 * 7);
      logo_src = signed?.signedUrl ?? logo_src;
    }
    return { ...data, logo_src };
  },
});
