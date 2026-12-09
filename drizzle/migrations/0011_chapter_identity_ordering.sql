ALTER TABLE public.chapters
  ADD COLUMN reading_order bigint,
  ADD COLUMN source_number text,
  ADD COLUMN display_number text;

WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY novel_id ORDER BY number, id) * 1000 AS position
  FROM public.chapters
)
UPDATE public.chapters AS chapter
SET reading_order = ranked.position,
    display_number = chapter.number::text
FROM ranked
WHERE chapter.id = ranked.id;

ALTER TABLE public.chapters
  ALTER COLUMN reading_order SET NOT NULL,
  ALTER COLUMN reading_order SET DEFAULT 1000;

CREATE UNIQUE INDEX chapters_novel_reading_order_idx
  ON public.chapters (novel_id, reading_order);
