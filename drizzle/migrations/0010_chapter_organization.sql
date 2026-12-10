ALTER TABLE public.novels
  ADD COLUMN chapter_organization jsonb NOT NULL DEFAULT '{"mode":"flat","groups":[]}'::jsonb;

ALTER TABLE public.chapters
  ADD COLUMN classification text,
  ADD COLUMN display_label text;
