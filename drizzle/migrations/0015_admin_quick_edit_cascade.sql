CREATE OR REPLACE FUNCTION public.admin_update_chapter_number(p_novel_id uuid, p_chapter_id uuid, p_number numeric, p_title text, p_shift boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  target_order bigint;
  collision_order bigint;
  collision_count integer;
  stage_offset numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  IF p_number < 1 OR p_title IS NULL OR length(btrim(p_title)) = 0 THEN
    RAISE EXCEPTION 'Invalid chapter number or title';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_novel_id::text, 0));
  PERFORM 1 FROM public.novels WHERE id = p_novel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Novel not found'; END IF;
  SELECT reading_order INTO target_order FROM public.chapters WHERE novel_id = p_novel_id AND id = p_chapter_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chapter does not belong to the requested novel'; END IF;
  SELECT reading_order, count(*) OVER () INTO collision_order, collision_count
  FROM public.chapters WHERE novel_id = p_novel_id AND number = p_number AND id <> p_chapter_id;
  IF collision_count > 0 AND NOT p_shift THEN RAISE EXCEPTION 'Chapter number is occupied; no changes were made'; END IF;
  IF collision_count > 0 THEN
    IF target_order >= collision_order THEN RAISE EXCEPTION 'Cannot shift a conflicting chapter sequence backward in reading order'; END IF;
    SELECT COALESCE(MAX(abs(number)), 0) + 1000000000000000000 INTO stage_offset FROM public.chapters WHERE novel_id = p_novel_id;
    UPDATE public.chapters SET number = number + stage_offset WHERE novel_id = p_novel_id AND reading_order >= collision_order;
    WITH shifted AS (
      SELECT id, row_number() OVER (ORDER BY reading_order, id) AS position
      FROM public.chapters WHERE novel_id = p_novel_id AND number > stage_offset
    )
    UPDATE public.chapters c SET number = p_number + shifted.position, display_number = (p_number + shifted.position)::text
    FROM shifted WHERE c.id = shifted.id;
  END IF;
  UPDATE public.chapters SET number = p_number, display_number = p_number::text, title = p_title, updated_at = now()
  WHERE id = p_chapter_id AND novel_id = p_novel_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_chapter_number(uuid, uuid, numeric, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_chapter_number(uuid, uuid, numeric, text, boolean) TO authenticated;
