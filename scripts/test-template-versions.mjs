import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const file=p=>readFile(p,'utf8');
const sql=async prefix=>file('security-migration/'+(await readdir('security-migration')).find(n=>n.startsWith(prefix)));
export async function isolatedDB(){
 const db=new PGlite();
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE TABLE users(id bigint PRIMARY KEY, username text,email text,role text,department_id bigint,full_name text,job_role text,template_id bigint,supervisor_id bigint,deleted_at timestamptz,email_notifications_enabled boolean);
 CREATE TABLE departments(id bigint PRIMARY KEY,name text,code text);
 CREATE TABLE sessions(user_id bigint, role text, token text, expires_at timestamptz);
 CREATE FUNCTION verify_session(p_token text) RETURNS TABLE(user_id bigint,role text,is_valid boolean) LANGUAGE sql AS $$ SELECT s.user_id,u.role,s.expires_at>now() FROM public.sessions s JOIN public.users u ON u.id=s.user_id WHERE token=p_token $$;
 CREATE TABLE evaluation_templates(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,department_id bigint,job_role text,name text NOT NULL,template_type text,template_jsonb jsonb,version int,is_active boolean,status text,updated_by bigint,created_at timestamptz DEFAULT now(),updated_at timestamptz,unique(department_id,name),unique nulls not distinct(department_id,job_role));
 CREATE TABLE audit_logs(id bigserial,user_id bigint,user_name text,role text,action text,entity_type text,entity_id bigint,details text,"timestamp" timestamptz);
 CREATE TABLE evaluations(id bigserial PRIMARY KEY,employee_id bigint,percentage numeric,evaluation_date date,week_start date,week_end date,template_type text,template_snapshot jsonb,template_version int,items jsonb,section_scores jsonb,evaluation_notes text,observed_issue text,observed_issue_other text);
 CREATE TABLE creative_gene_objections(id bigint,evaluation_id bigint,employee_id bigint,status text);
 CREATE TABLE creative_gene_actions(id bigint,evaluation_id bigint,employee_id bigint,supervisor_id bigint,superseded_at timestamptz,action_type text);
 CREATE TABLE creative_gene_weekly_status(id bigint,employee_id bigint,week_start date,pdf_file_path text);
 `);
 const score=await sql('30_');
 await db.exec(score.slice(score.indexOf('CREATE OR REPLACE FUNCTION public.compute_evaluation_scores_v2'),score.indexOf('REVOKE ALL ON FUNCTION public.compute_evaluation_scores_v2')));
 // Minimal local insert adapter. Supabase acceptance runs the native create_evaluation RPC instead.
 await db.exec(`CREATE FUNCTION create_evaluation(tok text,emp bigint,day date,p_observed_issue text,p_items jsonb,p_communication_type text,p_communication_reference text)
 RETURNS TABLE(ok boolean,message text) LANGUAGE sql AS $$
 INSERT INTO evaluations(employee_id,evaluation_date,template_type,template_snapshot,template_version,percentage,items,observed_issue)
 SELECT emp,day,t.template_type,t.template_jsonb,t.version,(compute_evaluation_scores_v2(p_items,t.template_jsonb)->>'percentage')::numeric,p_items,p_observed_issue
 FROM users u JOIN evaluation_templates t ON t.id=u.template_id WHERE u.id=emp RETURNING true,'ok'::text $$;`);
 for(const prefix of ['42_','87_','88_'])await db.exec(await sql(prefix));
 return db;
}
if(process.argv[1].endsWith('test-template-versions.mjs')){
 const db=await isolatedDB();
 try{
  await db.exec(await file('scripts/verify-template-rollback.sql'));
  assert.equal((await db.query('select * from users')).rows.length,0);
  await db.exec('SET ROLE anon');
  await assert.rejects(db.query('SELECT * FROM miyar_private.template_versions'));
  await assert.rejects(db.query("SELECT list_template_versions('expired',1)"));
  assert.equal((await db.query("SELECT ok FROM create_template('expired',1,'denied','x','section_based','[]')")).rows[0].ok,false);
  console.log('PASS template history, actual scoring SQL, 95/100, Arabic, weekly, employee linkage, validation, role isolation and rollback');
 }finally{await db.close()}
}
