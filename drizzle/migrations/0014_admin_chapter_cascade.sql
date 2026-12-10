CREATE OR REPLACE FUNCTION public.admin_delete_chapters_cascade(p_novel_id uuid, p_chapter_ids uuid[], p_compact boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  deleted_rows jsonb;
  selected_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  IF p_chapter_ids IS NULL OR cardinality(p_chapter_ids) = 0 THEN
    RAISE EXCEPTION 'At least one chapter must be selected';
  END IF;
  IF cardinality(p_chapter_ids) <> (SELECT count(DISTINCT id) FROM unnest(p_chapter_ids) id) THEN
    RAISE EXCEPTION 'Chapter IDs must be unique';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_novel_id::text, 0));
  PERFORM 1 FROM public.novels WHERE id = p_novel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Novel not found'; END IF;
  SELECT count(*) INTO selected_count FROM public.chapters WHERE novel_id = p_novel_id AND id = ANY(p_chapter_ids);
  IF selected_count <> cardinality(p_chapter_ids) THEN
    RAISE EXCEPTION 'Chapter IDs must belong to the requested novel';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'novel_id', novel_id, 'content_storage_path', content_storage_path, 'content_storage_status', content_storage_status)), '[]'::jsonb)
  INTO deleted_rows FROM public.chapters WHERE novel_id = p_novel_id AND id = ANY(p_chapter_ids);
  DELETE FROM public.chapters WHERE novel_id = p_novel_id AND id = ANY(p_chapter_ids);

  IF p_compact THEN
    UPDATE public.chapters SET number = -number - 1000000000000000000
    WHERE novel_id = p_novel_id;
    WITH ordered AS (
      SELECT id, row_number() OVER (ORDER BY reading_order, id) AS sequence_number
      FROM public.chapters WHERE novel_id = p_novel_id
    )
    UPDATE public.chapters c
    SET number = ordered.sequence_number,
        display_number = ordered.sequence_number::text
    FROM ordered WHERE c.id = ordered.id;
  END IF;
  RETURN deleted_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_chapters_cascade(uuid, uuid[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_chapters_cascade(uuid, uuid[], boolean) TO authenticated;
