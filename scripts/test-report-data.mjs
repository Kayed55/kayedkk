import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
await db.exec(`
CREATE ROLE anon;CREATE ROLE authenticated;
CREATE TABLE users(id bigint primary key,role text,department_id bigint,supervisor_id bigint,is_active boolean);
INSERT INTO users VALUES(1,'admin',2,null,true),(2,'quality_officer',2,null,true),(3,'supervisor',2,null,true),(4,'employee',2,3,true),(5,'employee',2,3,true),(6,'supervisor',3,null,true),(7,'employee',3,6,true),(8,'supervisor',2,null,false),(9,'employee',2,3,true);
CREATE FUNCTION verify_session(token text) RETURNS TABLE(user_id bigint,role text,is_valid boolean) LANGUAGE sql AS $$ SELECT id,role,is_active FROM users WHERE id::text=token $$;
CREATE TABLE evaluations(id bigint,employee_id bigint,percentage numeric,evaluation_date date,week_start date,week_end date,template_type text,template_snapshot jsonb,items jsonb,section_scores jsonb,evaluation_notes text);
INSERT INTO evaluations VALUES(1,4,100,'2026-11-01',null,null,'section_based','{"secret":"large rubric"}','{}','{}',null),(2,4,80,'2026-11-30',null,null,'section_based','{}','{}','{}',null),(3,5,60,'2026-12-01',null,null,'section_based','{}','{}','{}',null),(4,7,70,'2026-12-01','2026-11-28','2026-12-03','pdf_based_weekly','{"criteria":[{"id":"a","weight":100}]}','{"a":70}','{}','fixture');
CREATE TABLE creative_gene_objections(id bigint,evaluation_id bigint,employee_id bigint,status text);
INSERT INTO creative_gene_objections VALUES(1,4,7,'pending'),(2,4,4,'pending');
CREATE TABLE creative_gene_actions(id bigint,evaluation_id bigint,employee_id bigint,supervisor_id bigint,superseded_at timestamptz,action_type text);
INSERT INTO creative_gene_actions VALUES(1,4,7,6,null,'training'),(2,4,7,null,null,'recommendation'),(3,4,4,3,null,'foreign');
CREATE TABLE creative_gene_weekly_status(id bigint,employee_id bigint,week_start date,pdf_file_path text);
INSERT INTO creative_gene_weekly_status VALUES(1,7,'2026-11-28','a'),(2,7,'2026-12-05','b');
`);
await db.exec(await readFile('security-migration/85_report_data.sql','utf8'));
await db.exec(await readFile('security-migration/86_report_consistency.sql','utf8'));
await db.exec(`ALTER TABLE evaluations ADD COLUMN observed_issue text, ADD COLUMN observed_issue_other text;
UPDATE evaluations SET observed_issue='أخرى',observed_issue_other='خطأ تجريبي' WHERE employee_id=4;`);
await db.exec(await readFile('security-migration/88_monthly_trends.sql','utf8'));
const read=async(token,dept=null,kind='summary',from=null,to=null)=>(await db.query('SELECT read_report_data($1,$2,$3,$4,$5) AS d',[token,dept,kind,from,to])).rows[0].d;
eq((await read('3',2,'summary','2026-11-01','2026-11-30')).monthly,[{employee_id:4,month:'2026-11',n:2,points:180,observed_issue:'خطأ تجريبي'}]);
eq((await read('3',3)).monthly,[]);
eq((await read('6',3,'cg')).monthly,[]);
for(const role of ['1','2']){
 const all=await read(role,2);eq(all.rows.map(r=>[r.employee_id,r.count,r.avg]),[[4,2,90],[5,1,60],[9,0,null]]);eq(all.groups,[]);eq(all.months,['2026-12','2026-11']);assert(!JSON.stringify(all).includes('large rubric'));checks++;
 const nov=await read(role,2,'summary','2026-11-01','2026-11-30');eq(nov.rows.map(r=>r.count),[2,0,0]);eq(nov.rows[0].high,100);eq(nov.rows[0].low,80);
 const since=await read(role,2,'summary','2026-11-30');eq(since.rows.map(r=>r.count),[1,1,0]);
}
eq((await read('3')).rows.map(r=>r.employee_id),[4,5,9]);eq((await read('3',3)).rows,[]);
const cg=await read('6',3,'cg','2026-11-01','2026-11-30');eq(cg.rows[0].avg,70);eq(cg.groups.flatMap(g=>g.rows).map(e=>e.id),[4]);eq(cg.objections.length,1);eq(cg.actions.length,2);eq(cg.uploads.length,1);eq(cg.uploads[0].has_file,true);assert(!JSON.stringify(cg).includes('pdf_file_path'));checks++;
eq((await read('3',3,'cg')).groups,[]);eq((await read('3',3,'cg')).objections,[]);eq((await read('6',3,'cg','2026-12-01')).groups,[]);
for(const role of ['1','2','6']){
 const monthly=await read(role,3,'cg_summary','2026-11-01','2026-11-30');
 eq(monthly.rows,cg.rows);eq(monthly.months,cg.months);
 for(const field of ['groups','actions','objections','uploads'])eq(monthly[field],[]);
 assert(!JSON.stringify(monthly).includes('criteria'));checks++;
}
eq((await read('3',3,'cg_summary')).rows,[]);
eq((await read('6',3,'cg_summary','2026-12-01','2026-12-31')).rows[0].count,0);
await db.exec(`INSERT INTO evaluations VALUES(5,7,90,'2026-11-20',null,null,'pdf_based_weekly','{}','{}','{}',null),(6,7,10,'2026-11-20',null,null,'section_based','{}','{}','{}',null)`);
const monthly=await read('6',3,'cg_summary','2026-11-01','2026-11-30');
eq(monthly.rows[0].count,2);eq(monthly.rows[0].avg,80);
eq(monthly.rows,(await read('6',3,'cg','2026-11-01','2026-11-30')).rows);
await assert.rejects(read('7',3,'cg_summary'));checks++;
for(const args of [['bad'],['4'],['8'],['1',2,'unknown'],['1',2,'summary','2026-12-02','2026-12-01']]){await assert.rejects(read(...args));checks++;}
await db.exec('SET ROLE anon');await assert.rejects(db.query('SELECT * FROM evaluations'));checks++;
eq((await read('3',2)).rows.length,3);await assert.rejects(read('bad'));checks++;
await db.close();console.log(`Report SQL: ${checks} checks passed (roles, department/team isolation, periods, empty teams, exact aggregates, grouped rubrics, workflow scope and grants)`);
