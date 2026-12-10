CREATE OR REPLACE FUNCTION public.append_chapter_reading_order()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  highest_order bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.novel_id::text, 0));
  SELECT COALESCE(MAX(reading_order), 0)
    INTO highest_order
    FROM public.chapters
    WHERE novel_id = NEW.novel_id;
  IF NEW.reading_order IS NULL OR NEW.reading_order <= highest_order THEN
    NEW.reading_order := highest_order + 1000;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chapters_append_reading_order_trigger ON public.chapters;
CREATE TRIGGER chapters_append_reading_order_trigger
  BEFORE INSERT ON public.chapters
  FOR EACH ROW
  EXECUTE FUNCTION public.append_chapter_reading_order();

CREATE OR REPLACE FUNCTION public.bulk_update_chapters(p_novel_id uuid, p_chapters jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  chapter_count integer;
  payload_count integer;
  id_count integer;
  order_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_chapters) <> 'array' OR jsonb_array_length(p_chapters) = 0 THEN
    RAISE EXCEPTION 'Chapters must be a non-empty array';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_novel_id::text, 0));
  SELECT count(*), count(DISTINCT item->>'id'), count(DISTINCT (item->>'reading_order')::bigint)
    INTO payload_count, id_count, order_count
    FROM jsonb_array_elements(p_chapters) AS item;
  IF payload_count <> id_count OR payload_count <> order_count THEN
    RAISE EXCEPTION 'Chapter IDs and reading orders must be unique';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_chapters) item
    WHERE (item->>'id') IS NULL OR (item->>'reading_order') !~ '^[0-9]+$'
       OR jsonb_typeof(item->'display_label') NOT IN ('string', 'null')
       OR jsonb_typeof(item->'display_number') NOT IN ('string', 'null')
       OR length(btrim(COALESCE(item->>'display_label', ''))) > 80
       OR length(btrim(COALESCE(item->>'display_number', ''))) > 80
       OR (item->>'source_number') IS NOT NULL AND length(btrim(item->>'source_number')) > 120
  ) THEN
    RAISE EXCEPTION 'Invalid chapter update payload';
  END IF;

  SELECT count(*) INTO chapter_count
  FROM public.chapters c
  JOIN jsonb_array_elements(p_chapters) item ON c.id = (item->>'id')::uuid
  WHERE c.novel_id = p_novel_id;
  IF chapter_count <> payload_count THEN
    RAISE EXCEPTION 'Chapter IDs must belong to the requested novel';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_chapters) item
    JOIN public.chapters existing ON existing.novel_id = p_novel_id
      AND existing.reading_order = (item->>'reading_order')::bigint
    WHERE existing.id NOT IN (SELECT (selected->>'id')::uuid FROM jsonb_array_elements(p_chapters) selected)
  ) THEN
    RAISE EXCEPTION 'Reading order conflicts with an unselected chapter';
  END IF;

  UPDATE public.chapters SET reading_order = -reading_order - 1
  WHERE novel_id = p_novel_id
    AND id IN (SELECT (item->>'id')::uuid FROM jsonb_array_elements(p_chapters) item);

  UPDATE public.chapters c
  SET reading_order = (item->>'reading_order')::bigint,
      display_label = NULLIF(btrim(item->>'display_label'), ''),
      display_number = NULLIF(btrim(item->>'display_number'), ''),
      source_number = NULLIF(btrim(item->>'source_number'), '')
  FROM jsonb_array_elements(p_chapters) item
  WHERE c.id = (item->>'id')::uuid AND c.novel_id = p_novel_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_update_chapters(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_chapters(uuid, jsonb) TO authenticated;
