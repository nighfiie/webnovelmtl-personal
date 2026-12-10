import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ImageUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ThemePicker } from "@/components/SiteTheme";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { SITE_ASSETS_BUCKET, siteSettingsKey, siteSettingsOptions, validateLogoFile, validateSiteSettings, type SiteSettingsInput } from "@/lib/site-settings";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  head: () => ({
    meta: [
      { title: "Site Settings — ReadNovel Admin" },
      { name: "description", content: "Change the website name, logo, tagline and creator support links." },
      { property: "og:title", content: "Site Settings — ReadNovel Admin" },
      { property: "og:description", content: "Change the website name, logo, tagline and creator support links." },
    ],
  }),
  component: SiteSettingsPage,
});

function SiteSettingsPage() {
  const isAdmin = useIsAdmin();
  const queryClient = useQueryClient();
  const { data: settings, isLoading } = useQuery(siteSettingsOptions);
  const [form, setForm] = useState<SiteSettingsInput>({ site_name: "", tagline: "", logo_url: "", kofi_username: "", patreon_username: "", admin_chapter_navigation_autosave: false });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [removeUpload, setRemoveUpload] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setForm({ site_name: settings.site_name, tagline: settings.tagline, logo_url: settings.logo_url ?? "", kofi_username: settings.kofi_username ?? "", patreon_username: settings.patreon_username ?? "", admin_chapter_navigation_autosave: settings.admin_chapter_navigation_autosave ?? false });
  }, [settings]);
  useEffect(() => {
    if (!logoFile) { setPreview(null); return; }
    const url = URL.createObjectURL(logoFile); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  const save = useMutation({
    mutationFn: async () => {
      const result = validateSiteSettings(form);
      if (!result.ok) throw new Error(result.error);
      let logo_path = removeUpload ? null : settings?.logo_path ?? null;
      if (logoFile) {
        const err = validateLogoFile(logoFile);
        if (err) throw new Error(err);
        const ext = logoFile.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
        const path = `logo/${Date.now()}.${ext}`;
        const { error } = await supabase.storage.from(SITE_ASSETS_BUCKET).upload(path, logoFile, { contentType: logoFile.type, upsert: false });
        if (error) throw new Error("Logo upload failed. Please try again.");
        logo_path = path;
      }
      const { error } = await supabase.from("site_settings").update({ ...result.value, logo_path, updated_at: new Date().toISOString() }).eq("id", 1);
      if (error) throw new Error("Settings could not be saved.");
      const old = settings?.logo_path;
      if (old && old !== logo_path) await supabase.storage.from(SITE_ASSETS_BUCKET).remove([old]);
    },
    onSuccess: async () => {
      setLogoFile(null); setRemoveUpload(false);
      await queryClient.invalidateQueries({ queryKey: siteSettingsKey });
      toast.success("Site settings saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isAdmin === false) return <div className="p-8 text-center text-foreground">You need the admin role to change site settings.</div>;
  const shownLogo = preview ?? (removeUpload ? (form.logo_url || null) : settings?.logo_src ?? null);
  const set = (k: keyof SiteSettingsInput) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/admin" className="inline-flex items-center gap-1.5 text-sm"><ArrowLeft className="h-4 w-4" /> Admin Studio</Link>
          <ThemePicker />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="text-2xl font-bold">Site Settings</h1>
        <p className="text-sm text-muted-foreground">Branding and creator support links shown across the whole website.</p>
        {isLoading ? <p className="mt-6 text-sm text-muted-foreground">Loading…</p> :
        <form className="mt-6 grid gap-6" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
          <section className="grid gap-4 rounded-xl border border-border bg-card p-5">
            <h2 className="font-semibold">Branding</h2>
            <div className="grid gap-1.5"><Label htmlFor="site-name">Website name</Label><Input id="site-name" maxLength={60} required value={form.site_name} onChange={set("site_name")} /></div>
            <div className="grid gap-1.5"><Label htmlFor="tagline">Tagline</Label><Input id="tagline" maxLength={120} value={form.tagline} onChange={set("tagline")} placeholder="Shown under the name on the homepage" /></div>
            <div className="grid gap-3">
              <Label>Website logo</Label>
              <div className="flex flex-wrap items-center gap-4">
                <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-background">
                  {shownLogo ? <img src={shownLogo} alt="Logo preview" className="size-full object-contain" /> : <span className="text-xs text-muted-foreground">No logo</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" asChild><label className="cursor-pointer"><ImageUp className="h-4 w-4" /> Upload logo<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" className="sr-only" aria-label="Upload logo" onChange={e => { const f = e.target.files?.[0] ?? null; if (f) { const err = validateLogoFile(f); if (err) { toast.error(err); return; } } setLogoFile(f); setRemoveUpload(false); }} /></label></Button>
                  {(logoFile || (settings?.logo_path && !removeUpload)) && <Button type="button" variant="ghost" onClick={() => { setLogoFile(null); setRemoveUpload(true); }}><Trash2 className="h-4 w-4" /> Remove uploaded logo</Button>}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">PNG, JPG, WebP, SVG or GIF up to 2 MB. Square images look best. It is also used as the browser tab icon.</p>
              <div className="grid gap-1.5"><Label htmlFor="logo-url">Or logo link (used when no file is uploaded)</Label><Input id="logo-url" type="url" value={form.logo_url} onChange={set("logo_url")} placeholder="https://…" /></div>
            </div>
          </section>
          <section className="grid gap-4 rounded-xl border border-border bg-card p-5">
            <h2 className="font-semibold">Chapter editor navigation</h2>
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={form.admin_chapter_navigation_autosave} onChange={e => setForm(f => ({ ...f, admin_chapter_navigation_autosave: e.target.checked }))} /><span><strong>Save edits before navigating</strong><span className="block text-xs text-muted-foreground">When off (default), changing chapters navigates immediately and discards unsaved edits.</span></span></label>
          </section>
          <section className="grid gap-4 rounded-xl border border-border bg-card p-5">
            <h2 className="font-semibold">Creator support</h2>
            <p className="text-xs text-muted-foreground">Leave blank to hide. Links appear in the site footer.</p>
            <div className="grid gap-1.5"><Label htmlFor="kofi">Ko-fi username</Label><Input id="kofi" value={form.kofi_username} onChange={set("kofi_username")} placeholder="yourname or ko-fi.com/yourname" /></div>
            <div className="grid gap-1.5"><Label htmlFor="patreon">Patreon username</Label><Input id="patreon" value={form.patreon_username} onChange={set("patreon_username")} placeholder="yourname or patreon.com/yourname" /></div>
          </section>
          <div><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save settings"}</Button></div>
        </form>}
      </main>
    </div>
  );
}
