-- Stable template IDs. Capture the current definition, never rewrite an evaluation.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
CREATE SCHEMA IF NOT EXISTS miyar_private;
REVOKE ALL ON SCHEMA miyar_private FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS miyar_private.template_versions (
 template_id bigint NOT NULL, version integer NOT NULL, name text NOT NULL,
 template_type text NOT NULL, definition jsonb NOT NULL, changed_at timestamptz,
 actor_id bigint, actor_name text, baseline boolean NOT NULL DEFAULT false,
 PRIMARY KEY(template_id,version)
);
ALTER TABLE miyar_private.template_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON miyar_private.template_versions FROM PUBLIC,anon,authenticated;
LOCK TABLE public.evaluation_templates IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO miyar_private.template_versions
SELECT t.id, coalesce(t.version,1),t.name,t.template_type,t.template_jsonb,coalesce(t.updated_at,t.created_at),
       t.updated_by,u.full_name,true
FROM public.evaluation_templates t LEFT JOIN public.users u ON u.id=t.updated_by
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION miyar_private.capture_template() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF (NEW.name,NEW.template_jsonb,NEW.template_type) IS NOT DISTINCT FROM
      (OLD.name,OLD.template_jsonb,OLD.template_type) THEN
     NEW.version:=OLD.version;
     RETURN NEW;
   END IF;
   NEW.version:=coalesce(OLD.version,1)+1;
 ELSE
   NEW.version:=coalesce(NEW.version,1);
 END IF;
 NEW.updated_at:=clock_timestamp();
 INSERT INTO miyar_private.template_versions(template_id,version,name,template_type,definition,changed_at,actor_id,actor_name)
 VALUES(NEW.id,NEW.version,NEW.name,NEW.template_type,NEW.template_jsonb,NEW.updated_at,NEW.updated_by,
        (SELECT full_name FROM public.users WHERE id=NEW.updated_by));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION miyar_private.capture_template() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE TRIGGER miyar_capture_template BEFORE INSERT OR UPDATE ON public.evaluation_templates
FOR EACH ROW EXECUTE FUNCTION miyar_private.capture_template();

CREATE OR REPLACE FUNCTION public.list_template_versions(p_session_token text,p_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s record;
BEGIN
 SELECT * INTO s FROM public.verify_session(p_session_token);
 IF NOT coalesce(s.is_valid,false) OR coalesce(s.role,'') NOT IN ('admin','quality_officer') THEN
    RAISE EXCEPTION 'غير مصرح أو انتهت الجلسة' USING ERRCODE='42501';
 END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.version DESC)
                  FROM miyar_private.template_versions v WHERE v.template_id=p_id),'[]');
END $$;

-- Check exact decimal sums, nonnegative weights and key uniqueness in addition to the legacy shape checks.
CREATE OR REPLACE FUNCTION miyar_private.check_rubric(kind text, nodes jsonb)
RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE problem text; sec jsonb; sub jsonb; item jsonb; total numeric:=0; parts numeric;
 sk text[]:='{}'; ik text[]:='{}';
BEGIN
 problem:=public._validate_template_sections(kind,nodes);
 IF problem IS NOT NULL THEN RETURN problem; END IF;
 FOR sec IN SELECT value FROM jsonb_array_elements(nodes) LOOP
   IF coalesce(sec->>'weight','') !~ '^[0-9]+([.][0-9]{1,2})?$' THEN RETURN 'وزن غير صالح'; END IF;
   total:=total+(sec->>'weight')::numeric;
   IF kind='pdf_based_weekly' THEN CONTINUE; END IF;
   IF sec->>'type' IS NULL OR sec->>'key'=ANY(sk) OR jsonb_typeof(sec->'subsections') IS DISTINCT FROM 'array'
      THEN RETURN 'تحقق من نوع القسم ومفتاحه وأقسامه الفرعية'; END IF;
   sk:=array_append(sk,sec->>'key'); parts:=0;
   FOR sub IN SELECT value FROM jsonb_array_elements(sec->'subsections') LOOP
     IF coalesce(sub->>'weight','') !~ '^[0-9]+([.][0-9]{1,2})?$' OR jsonb_typeof(sub->'items') IS DISTINCT FROM 'array'
       THEN RETURN 'تحقق من وزن الفرع وبنوده'; END IF;
     parts:=parts+(sub->>'weight')::numeric;
     FOR item IN SELECT value FROM jsonb_array_elements(sub->'items') LOOP
       IF item->>'key'=ANY(ik) THEN RETURN 'مفتاح بند مكرر'; END IF;
       ik:=array_append(ik,item->>'key');
     END LOOP;
   END LOOP;
   IF parts<>(sec->>'weight')::numeric THEN RETURN 'يجب أن يساوي مجموع أوزان الفروع وزن القسم'; END IF;
 END LOOP;
 IF total<>100 THEN RETURN 'يجب أن يساوي مجموع الأوزان 100%'; END IF;
 RETURN NULL;
EXCEPTION WHEN data_exception THEN RETURN 'بنية البنود أو أوزانها غير صالحة';
END $$;

-- All entry points authorize the custom session here. Lock the row before comparing versions.
CREATE OR REPLACE FUNCTION miyar_private.save_model(
 token text, op text, tid bigint, dept bigint, label text, jr text, kind text,
 nodes jsonb, payload jsonb, expected text, expected_id text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE s record; t public.evaluation_templates%ROWTYPE; problem text; doc jsonb;
 answers constant jsonb:='{"OK":"لا يوجد خطأ","ERR":"يوجد خطأ","NA":"لا ينطبق"}';
BEGIN
 SELECT * INTO s FROM public.verify_session(token);
 IF NOT coalesce(s.is_valid,false) THEN RETURN jsonb_build_object('ok',false,'message','انتهت الجلسة'); END IF;
 IF coalesce(s.role,'') NOT IN ('admin','quality_officer') THEN RETURN jsonb_build_object('ok',false,'message','ليس لديك صلاحية'); END IF;
 jr:=nullif(btrim(jr),'');
 IF op='edit' THEN
   SELECT * INTO t FROM public.evaluation_templates WHERE id=tid FOR UPDATE;
   IF t.id IS NULL THEN RETURN jsonb_build_object('ok',false,'message','النموذج غير موجود'); END IF;
   dept:=t.department_id; kind:=t.template_type;
   IF jr IS DISTINCT FROM t.job_role THEN RETURN jsonb_build_object('ok',false,'message','لا يمكن تغيير معرّف الربط'); END IF;
 ELSIF op='upsert' THEN
   SELECT * INTO t FROM public.evaluation_templates WHERE department_id=dept AND job_role IS NOT DISTINCT FROM jr FOR UPDATE;
   IF t.id IS NOT NULL AND kind IS DISTINCT FROM t.template_type THEN
     RETURN jsonb_build_object('ok',false,'message','نوع النموذج مختلف');
   END IF;
   label:=coalesce(nullif(btrim(payload->>'name'),''),t.name,jr,'النموذج الافتراضي');
 END IF;
 IF (expected IS NOT NULL AND expected IS DISTINCT FROM t.version::text)
    OR (expected_id IS NOT NULL AND expected_id IS DISTINCT FROM t.id::text) THEN
   RETURN jsonb_build_object('ok',false,'message','تغيّر إصدار النموذج. أعد فتحه قبل الحفظ');
 END IF;
 label:=btrim(label);
 IF coalesce(length(label),0) NOT BETWEEN 1 AND 150 OR label ~ '[[:cntrl:]]' THEN
   RETURN jsonb_build_object('ok',false,'message','اكتب اسم النموذج من ١ إلى ١٥٠ حرفًا');
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.departments WHERE id=dept) THEN RETURN jsonb_build_object('ok',false,'message','القسم غير موجود'); END IF;
 IF kind IS NULL OR kind NOT IN ('section_based','pdf_based_weekly','task_based_weekly') OR
    (kind='task_based_weekly' AND op<>'upsert') OR jsonb_typeof(payload) IS DISTINCT FROM 'object' THEN
   RETURN jsonb_build_object('ok',false,'message','نوع النموذج أو بنيته غير صالح');
 END IF;
 IF t.id IS NULL AND jr IS NOT NULL AND jr !~ '^[a-z0-9_]{1,80}$' THEN RETURN jsonb_build_object('ok',false,'message','المعرّف التقني غير صالح'); END IF;
 IF kind<>'task_based_weekly' THEN
   problem:=miyar_private.check_rubric(kind,nodes);
   IF problem IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'message',problem); END IF;
 END IF;
 doc:=coalesce(t.template_jsonb,'{}'::jsonb) || (payload-'_expected_version'-'_expected_id') || jsonb_build_object('name',label);
 IF kind='section_based' THEN doc:=doc || jsonb_build_object('answers',coalesce(t.template_jsonb->'answers',answers),'sections',nodes);
 ELSIF kind='pdf_based_weekly' THEN doc:=doc || jsonb_build_object('job_role',jr,'criteria',nodes); END IF;
 IF t.id IS NULL THEN
    INSERT INTO public.evaluation_templates(department_id,job_role,name,template_type,template_jsonb,is_active,status,version,updated_by)
    VALUES(dept,jr,label,kind,doc,true,'active',1,s.user_id) RETURNING * INTO t;
 ELSE
    IF t.name=label AND t.template_jsonb=doc THEN RETURN jsonb_build_object('ok',true,'id',t.id,'version',t.version,'message','لا توجد تغييرات'); END IF;
    UPDATE public.evaluation_templates SET name=label,template_jsonb=doc,updated_by=s.user_id WHERE id=t.id RETURNING * INTO t;
 END IF;
 INSERT INTO public.audit_logs(id,user_id,user_name,role,action,entity_type,entity_id,details,"timestamp")
 VALUES(nextval('public.audit_logs_id_seq'::regclass),s.user_id,(SELECT full_name FROM public.users WHERE id=s.user_id),
 s.role,CASE WHEN t.version=1 THEN 'create_template' ELSE 'upsert_template' END,'evaluation_template',t.id,'حفظ إصدار النموذج '||t.version,now());
 RETURN jsonb_build_object('ok',true,'id',t.id,'version',t.version,'message','تم حفظ النموذج');
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('ok',false,'message','الاسم أو معرّف الدور مستخدم في هذا القسم');
END $$;

REVOKE ALL ON FUNCTION miyar_private.check_rubric(text,jsonb),miyar_private.save_model(text,text,bigint,bigint,text,text,text,jsonb,jsonb,text,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.create_template(p_session_token text,p_department_id bigint,p_name text,p_job_role text,
 p_template_type text,p_sections jsonb,p_meta jsonb DEFAULT '{}')
RETURNS TABLE(ok boolean,template_id bigint,message text) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (r->>'ok')::boolean,(r->>'id')::bigint,r->>'message'
 FROM miyar_private.save_model(p_session_token,'create',NULL,p_department_id,p_name,p_job_role,p_template_type,p_sections,'{}',NULL,NULL) r
$$;

CREATE OR REPLACE FUNCTION public.update_template(p_session_token text,p_id bigint,p_name text,p_job_role text,
 p_sections jsonb,p_meta jsonb DEFAULT '{}')
RETURNS TABLE(ok boolean,message text) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (r->>'ok')::boolean,r->>'message'
 FROM miyar_private.save_model(p_session_token,'edit',p_id,NULL,p_name,p_job_role,NULL,p_sections,'{}',p_meta->>'expected_version',NULL) r
$$;

CREATE OR REPLACE FUNCTION public.upsert_evaluation_template(p_session_token text,p_department_id bigint,p_template jsonb,
 p_template_type text DEFAULT 'section_based',p_job_role text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT miyar_private.save_model(p_session_token,'upsert',NULL,p_department_id,NULL,p_job_role,p_template_type,
 p_template->(CASE WHEN p_template_type='pdf_based_weekly' THEN 'criteria' ELSE 'sections' END),
 p_template,p_template->>'_expected_version',p_template->>'_expected_id')
$$;

CREATE OR REPLACE FUNCTION public.create_cg_template(p_session_token text,p_department_id bigint,p_job_role text,p_template jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT miyar_private.save_model(p_session_token,'create',NULL,p_department_id,p_template->>'name',p_job_role,
 'pdf_based_weekly',p_template->'criteria',p_template,NULL,NULL)
$$;

CREATE OR REPLACE FUNCTION public.list_templates(p_session_token text,p_department_id bigint)
RETURNS TABLE(id bigint,name text,job_role text,template_type text,status text,is_active boolean,version integer,
 updated_at timestamptz,item_count integer,employee_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s record;
BEGIN
 SELECT * INTO s FROM public.verify_session(p_session_token);
 IF NOT coalesce(s.is_valid,false) OR coalesce(s.role,'') NOT IN ('admin','quality_officer') THEN RETURN; END IF;
 RETURN QUERY SELECT t.id,t.name,t.job_role,t.template_type,t.status,t.is_active,t.version,t.updated_at,
 CASE WHEN t.template_type='pdf_based_weekly' THEN jsonb_array_length(t.template_jsonb->'criteria')
 WHEN t.template_type='section_based' THEN coalesce((SELECT sum(jsonb_array_length(b->'items'))::int
 FROM jsonb_array_elements(t.template_jsonb->'sections') a, jsonb_array_elements(a->'subsections') b),0) ELSE 0 END,
 (SELECT count(*)::int FROM public.users u WHERE u.role='employee' AND u.deleted_at IS NULL AND
 (u.template_id=t.id OR (u.template_id IS NULL AND u.department_id=t.department_id AND u.job_role IS NOT DISTINCT FROM t.job_role)))
 FROM public.evaluation_templates t WHERE t.department_id=p_department_id AND t.status<>'archived' ORDER BY t.id;
END $$;

REVOKE ALL ON FUNCTION public.list_template_versions(text,bigint),public.create_template(text,bigint,text,text,text,jsonb,jsonb),
 public.update_template(text,bigint,text,text,jsonb,jsonb),public.upsert_evaluation_template(text,bigint,jsonb,text,text),
 public.create_cg_template(text,bigint,text,jsonb),public.list_templates(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_template_versions(text,bigint),public.create_template(text,bigint,text,text,text,jsonb,jsonb),
 public.update_template(text,bigint,text,text,jsonb,jsonb),public.upsert_evaluation_template(text,bigint,jsonb,text,text),
 public.create_cg_template(text,bigint,text,jsonb),public.list_templates(text,bigint) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
