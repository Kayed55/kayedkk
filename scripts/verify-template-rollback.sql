-- Isolated acceptance check. Always run the entire script, including ROLLBACK.
BEGIN;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='3s';
DO $verify$
DECLARE
 d bigint:=-870088; a bigint:=-870089; e bigint:=-870090;
 tok text:=gen_random_uuid()::text; denied text:=gen_random_uuid()::text;
 first_model jsonb:='[{"key":"s","title":"خدمة","weight":100,"type":"non-critical","subsections":[
 {"key":"b","title":"الدقة","weight":95,"items":[{"key":"keep","label":"المعلومات"}]},
 {"key":"c","title":"الإغلاق","weight":5,"items":[{"key":"remove","label":"الوداع"}]}]}]';
 next_model jsonb:='[{"key":"s","title":"الخدمة الجديدة","weight":100,"type":"non-critical","subsections":[
 {"key":"b","title":"الدقة","weight":100,"items":[{"key":"keep","label":"البيانات"}]}]}]';
 r record; t bigint; old_id bigint; old_row jsonb; j jsonb; v jsonb; day date:=(now() AT TIME ZONE 'Asia/Riyadh')::date;
BEGIN
 INSERT INTO public.departments(id,name,code) VALUES(d,'قسم اختباري معزول','t870088');
 INSERT INTO public.users(id,username,email,role,department_id,full_name,job_role,email_notifications_enabled)
 VALUES(a,'test870089','test870089@example.invalid','quality_officer',d,'فاحص تجريبي',null,false),
 (e,'test870090','test870090@example.invalid','employee',d,'موظفة تجريبية','test_role',false);
 INSERT INTO public.sessions(user_id,role,token,expires_at) VALUES(a,'quality_officer',tok,now()+interval '1 minute'),(e,'employee',denied,now()+interval '1 minute');
 SELECT * INTO r FROM public.create_template(denied,d,'مرفوض','test_role','section_based',first_model);
 IF r.ok IS DISTINCT FROM false THEN RAISE EXCEPTION 'unauthorized create'; END IF;
 SELECT * INTO r FROM public.create_template(tok,d,'تقييم تجريبي – ١','test_role','section_based',first_model);
 IF NOT coalesce(r.ok,false) THEN RAISE EXCEPTION 'create %',r.message; END IF;
 t:=r.template_id;
 UPDATE public.users SET template_id=t WHERE id=e;
 SELECT * INTO r FROM public.create_evaluation(tok,e,day,p_observed_issue=>'خطأ تجريبي',p_items=>'{"keep":"لا يوجد خطأ","remove":"يوجد خطأ"}',p_communication_type=>'call',p_communication_reference=>'test870090-a');
 IF NOT coalesce(r.ok,false) THEN RAISE EXCEPTION 'first evaluation %',r.message; END IF;
 SELECT x.id,to_jsonb(x) INTO old_id,old_row FROM public.evaluations x WHERE employee_id=e;
 IF (old_row->>'percentage')::numeric IS DISTINCT FROM 95 OR old_row->'template_snapshot'->'sections' IS DISTINCT FROM first_model THEN RAISE EXCEPTION 'expected original 95'; END IF;
 SELECT * INTO r FROM public.update_template(tok,t,'معدّل','test_role',next_model,'{"expected_version":1}');
 IF NOT coalesce(r.ok,false) THEN RAISE EXCEPTION 'update %',r.message; END IF;
 SELECT * INTO r FROM public.update_template(tok,t,'قديم','test_role',first_model,'{"expected_version":1}');
 IF r.ok IS DISTINCT FROM false THEN RAISE EXCEPTION 'stale update'; END IF;
 SELECT * INTO r FROM public.update_template(tok,t,'مرفوض','test_role',jsonb_set(next_model,'{0,subsections,0,weight}','99.9'));
 IF r.ok IS DISTINCT FROM false THEN RAISE EXCEPTION 'invalid total'; END IF;
 SELECT * INTO r FROM public.create_evaluation(tok,e,day,p_observed_issue=>'خطأ تجريبي',p_items=>'{"keep":"لا يوجد خطأ"}',p_communication_type=>'call',p_communication_reference=>'test870090-b');
 IF NOT coalesce(r.ok,false) THEN RAISE EXCEPTION 'second evaluation %',r.message; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.evaluations WHERE employee_id=e AND template_version=2 AND percentage=100 AND template_snapshot->'sections'=next_model) THEN RAISE EXCEPTION 'expected updated 100'; END IF;
 j:=public.upsert_evaluation_template(tok,d,jsonb_build_object('sections',next_model,'name','تعديل ثالث','_expected_version',2,'_expected_id',t),'section_based','test_role');
 IF (j->>'id')::bigint IS DISTINCT FROM t OR (j->>'version')::int IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'upsert %',j; END IF;
 IF (SELECT template_id FROM public.users WHERE id=e) IS DISTINCT FROM t OR
   (SELECT to_jsonb(x) FROM public.evaluations x WHERE id=old_id) IS DISTINCT FROM old_row THEN RAISE EXCEPTION 'historical record changed'; END IF;
 v:=public.list_template_versions(tok,t);
 IF jsonb_array_length(v)<>3 OR v->2->'definition'->'sections' IS DISTINCT FROM first_model OR v->0->>'actor_name' IS DISTINCT FROM 'فاحص تجريبي' THEN RAISE EXCEPTION 'history mismatch'; END IF;
 IF (SELECT employee_count FROM public.list_templates(tok,d) WHERE id=t) IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'link count'; END IF;
 BEGIN
   PERFORM public.list_template_versions(denied,t);
   RAISE EXCEPTION 'history access';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 j:=public.create_cg_template(tok,d,'test_cg','{"name":"معايير أسبوعية","criteria":[{"id":"c","name":"الدقة","weight":100}]}');
 IF (j->>'ok')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'weekly create %',j; END IF;
 j:=public.upsert_evaluation_template(tok,d,'{"name":"أسبوعي معدّل","criteria":[{"id":"c","name":"الجودة","weight":100}],"_expected_version":1}','pdf_based_weekly','test_cg');
 IF (j->>'version')::int IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'weekly edit %',j; END IF;
 j:=public.read_report_data(tok,d,'summary',day,day);
 IF (j->'monthly'->0->>'n')::int IS DISTINCT FROM 2 OR (j->'monthly'->0->>'points')::numeric IS DISTINCT FROM 195 THEN RAISE EXCEPTION 'report totals'; END IF;
END $verify$;
SELECT 'PASS 95 preserved, 100 on v2, v3 linked, weekly, grants, history, report 195/2' AS result;
ROLLBACK;
