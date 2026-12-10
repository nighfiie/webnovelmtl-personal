ALTER TABLE public.reading_progress
  ADD COLUMN chapter_id uuid REFERENCES public.chapters(id) ON DELETE SET NULL;

UPDATE public.reading_progress AS progress
SET chapter_id = chapter.id
FROM public.chapters AS chapter
WHERE chapter.novel_id = progress.novel_id
  AND chapter.number = progress.chapter_number
  AND progress.chapter_id IS NULL;

CREATE INDEX reading_progress_chapter_id_idx ON public.reading_progress (chapter_id);
