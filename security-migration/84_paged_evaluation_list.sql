BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
CREATE OR REPLACE FUNCTION public.read_evaluation_list(
  p_token text, p_department_id bigint DEFAULT NULL, p_search text DEFAULT '',
  p_offset integer DEFAULT 0, p_limit integer DEFAULT 10, p_ids bigint[] DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE account record; allowed_ids bigint[]; result jsonb;
BEGIN
  SELECT * INTO account FROM public.verify_session(p_token);
  IF NOT coalesce(account.is_valid,false) OR account.role IS NULL OR account.role NOT IN ('admin','quality_officer','supervisor','employee') THEN
    RAISE EXCEPTION 'انتهت الجلسة' USING ERRCODE='42501';
  END IF;
  IF p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000
     OR length(coalesce(p_search,''))>200 OR cardinality(p_ids)>1000 THEN
    RAISE EXCEPTION 'invalid_pagination';
  END IF;
  IF account.role NOT IN ('admin','quality_officer') THEN
    SELECT ARRAY(SELECT u.id FROM public.users u WHERE u.id=account.user_id OR
      (account.role='supervisor' AND u.supervisor_id=account.user_id)) INTO allowed_ids;
  END IF;
  WITH filtered AS MATERIALIZED (
    SELECT e.id,e.employee_id,e.evaluator_id,e.created_at,e.evaluation_date,e.total_score,e.percentage,
      e.template_type,e.communication_type,e.pass_score_snapshot,e.observed_issue,e.observed_issue_other,
      e.call_type,e.action_taken,e.action_taken_other,e.notes,
      e.week_start,e.week_end,e.supervisor_action,e.supervisor_action_other,e.supervisor_notes,
      e.supervisor_action_at,e.supervisor_action_by_name,e.approved,e.approved_at,e.approved_by
    FROM public.evaluations e
    LEFT JOIN public.users u ON u.id=e.employee_id
    LEFT JOIN public.users evaluator ON evaluator.id=e.evaluator_id
    LEFT JOIN public.departments d ON d.id=u.department_id
    WHERE (allowed_ids IS NULL OR e.employee_id=ANY(allowed_ids))
      AND (p_department_id IS NULL OR u.department_id=p_department_id)
      AND (p_ids IS NULL OR e.id=ANY(p_ids))
      AND (coalesce(trim(p_search),'')='' OR strpos(lower(concat_ws(' ',
        '#'||e.id,u.full_name,u.job_title,d.name,to_char(e.evaluation_date,'DD/MM/YYYY'),
        evaluator.full_name,e.total_score||'/100',e.percentage||'%',
        CASE WHEN e.percentage=100 THEN 'متميز' WHEN e.percentage>=90 THEN 'مطابق للمعيار'
          WHEN e.percentage>=80 THEN 'قريب من المعيار' ELSE 'دون المعيار' END)),lower(trim(p_search)))>0)
  ), page AS (SELECT * FROM filtered ORDER BY created_at DESC NULLS LAST,id DESC OFFSET p_offset LIMIT p_limit)
  SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),'rows',
    coalesce((SELECT jsonb_agg(jsonb_strip_nulls(to_jsonb(p)) ORDER BY created_at DESC NULLS LAST,id DESC) FROM page p),'[]')) INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.read_evaluation_list(text,bigint,text,integer,integer,bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_evaluation_list(text,bigint,text,integer,integer,bigint[]) TO anon,authenticated;
COMMIT;
