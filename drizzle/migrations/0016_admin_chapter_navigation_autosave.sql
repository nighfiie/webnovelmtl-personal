ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS admin_chapter_navigation_autosave boolean NOT NULL DEFAULT false;
