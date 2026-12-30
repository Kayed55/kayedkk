BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
-- Monthly rows are grouped in the same scoped query as the report. Weekly details
-- already contain the snapshot and per-criterion scores, so do not duplicate them.
CREATE OR REPLACE FUNCTION public.read_report_data(p_token text, p_department_id bigint DEFAULT NULL,
  p_kind text DEFAULT 'summary', p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE account record; result jsonb;
BEGIN
  SELECT * INTO account FROM public.verify_session(p_token);
  IF NOT coalesce(account.is_valid,false) OR account.role IS NULL OR account.role NOT IN ('admin','quality_officer','supervisor') THEN
    RAISE EXCEPTION 'غير مصرح أو انتهت الجلسة' USING ERRCODE='42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('summary','cg','cg_summary') OR p_from>p_to THEN RAISE EXCEPTION 'invalid_report_filter'; END IF;
  WITH employees AS MATERIALIZED (
    SELECT u.id FROM public.users u WHERE u.role='employee'
      AND (p_department_id IS NULL OR u.department_id=p_department_id)
      AND (account.role IN ('admin','quality_officer') OR u.supervisor_id=account.user_id)
  ), dated AS MATERIALIZED (
    SELECT e.id,e.employee_id,e.percentage,e.evaluation_date,e.week_start,e.week_end,e.template_type,
      CASE WHEN p_kind IN ('cg','cg_summary') THEN coalesce(e.week_start,e.evaluation_date) ELSE e.evaluation_date END AS report_day,
      CASE WHEN p_kind='summary' THEN CASE WHEN e.observed_issue='أخرى' THEN
       coalesce(nullif(btrim(e.observed_issue_other),''),'أخرى') ELSE e.observed_issue END END AS issue,
      CASE WHEN p_kind='cg' THEN e.template_snapshot END AS template_snapshot,
      CASE WHEN p_kind='cg' THEN e.items END AS items,
      CASE WHEN p_kind='cg' THEN e.section_scores END AS section_scores,
      CASE WHEN p_kind='cg' THEN e.evaluation_notes END AS evaluation_notes
    FROM public.evaluations e JOIN employees u ON u.id=e.employee_id
    WHERE p_kind='summary' OR e.template_type='pdf_based_weekly'
  ), filtered AS MATERIALIZED (
    SELECT * FROM dated WHERE (p_from IS NULL OR report_day>=p_from) AND (p_to IS NULL OR report_day<=p_to)
  ), summaries AS (
    SELECT u.id AS employee_id,count(e.id) AS count,
      round(avg(e.percentage),1) AS avg,min(e.percentage) AS low,max(e.percentage) AS high
    FROM employees u LEFT JOIN filtered e ON e.employee_id=u.id GROUP BY u.id
  ), monthly AS (
    SELECT employee_id,to_char(report_day,'YYYY-MM') AS month,issue AS observed_issue,
           count(*) AS n,sum(percentage) AS points
    FROM filtered WHERE p_kind='summary' AND percentage IS NOT NULL GROUP BY 1,2,3
  ), groups AS (
    SELECT template_snapshot,items,jsonb_agg(to_jsonb(e)-'issue'-'template_snapshot'-'items'-'report_day' ORDER BY e.id) AS rows
    FROM filtered e WHERE p_kind='cg' GROUP BY template_snapshot,items
  ) SELECT jsonb_build_object(
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY employee_id) FROM summaries s),'[]'),
    'months',coalesce((SELECT jsonb_agg(m ORDER BY m DESC) FROM (SELECT DISTINCT to_char(report_day,'YYYY-MM') m FROM dated WHERE report_day IS NOT NULL) x),'[]'),
    'monthly',coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM monthly m),'[]'),
    'groups',coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM groups g),'[]'),
    'objections',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id,'evaluation_id',o.evaluation_id,'employee_id',o.employee_id,'status',o.status) ORDER BY o.id)
      FROM public.creative_gene_objections o JOIN filtered e ON e.id=o.evaluation_id AND e.employee_id=o.employee_id WHERE p_kind='cg'),'[]'),
    'actions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'evaluation_id',a.evaluation_id,'employee_id',a.employee_id,'supervisor_id',a.supervisor_id,'superseded_at',a.superseded_at,'action_type',a.action_type) ORDER BY a.id)
      FROM public.creative_gene_actions a JOIN filtered e ON e.id=a.evaluation_id AND e.employee_id=a.employee_id WHERE p_kind='cg'),'[]'),
    'uploads',coalesce((SELECT jsonb_agg(jsonb_build_object('id',w.id,'employee_id',w.employee_id,'week_start',w.week_start,'has_file',w.pdf_file_path IS NOT NULL AND w.pdf_file_path<>'') ORDER BY w.id)
      FROM public.creative_gene_weekly_status w JOIN employees u ON u.id=w.employee_id WHERE p_kind='cg'
      AND (p_from IS NULL OR w.week_start>=p_from) AND (p_to IS NULL OR w.week_start<=p_to)),'[]')
  ) INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.read_report_data(text,bigint,text,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_report_data(text,bigint,text,date,date) TO anon,authenticated;
COMMIT;
