'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const ctx={window:{addEventListener(){},getSessionToken:()=> 'mock'},document:{addEventListener(){},getElementById:()=>null},console,crypto,URL,Date,setTimeout(){},setInterval(){}};
vm.createContext(ctx);
for(const f of ['01-constants','03-core','report-data','page-modules/core','monthly-templates'])vm.runInContext(fs.readFileSync('public/js/'+f+'.js','utf8'),ctx);
ctx.ReportData=ctx.window.ReportData;
ctx.window.getSessionToken=()=>"mock";
vm.runInContext("currentUser={role:'admin'};currentParams={dept:2,period:'month',month:'2026-10'};DB={data:{evaluations:[]},getUsers:()=>[]};",ctx);
assert.match(ctx.renderMahzamReports(),/id="monthly-performance"/);
const rows=[
 ['2026-10-09',20,'x'],['2026-10-10',80,'x'],['2026-10-11',100,'x'],['2026-10-13',90,'لا يوجد ملاحظات'],
 ['2026-12-01',0,'x'],['2026-12-02',50,'x'],['2026-12-01',40,'x',2]
].map(([evaluation_date,percentage,observed_issue,employee_id=1])=>({employee_id,evaluation_date,percentage,observed_issue}));
const result=ctx.monthlyPerformance(rows,{period:'custom',from:'2026-10-10',to:'2026-12-01'},[{id:1}]);
assert.deepEqual(JSON.parse(JSON.stringify(result)),[
 {month:'2026-12',count:1,avg:0,repeated:[]},{month:'2026-11',count:0,avg:null,repeated:[]},
 {month:'2026-10',count:3,avg:90,repeated:[['x',2]]}]);
assert.equal(ctx.teDisplay(ctx.teEncode('تقييم المبيعات ١')),'تقييم المبيعات ١');
const sections=[0,1].map(i=>ctx.teNewSection(i));
sections.forEach(s=>{s.title='قسم';s.subsections[0].items[0].label='بند';ctx.teResize(s,50);assert.equal(s.subsections[0].weight,50);});
const calls=[],errors=[];
ctx.error=m=>errors.push(m);
vm.runInContext('Toast.error=error;Toast.success=()=>{};Modal.close=()=>{};submitWithFeedback=async(b,s,t,fn)=>fn();loadTemplatesCards=()=>{};',ctx);
const st=ctx.window._teState={sections,deptId:4,name:'تقييم المبيعات',jobRole:'',isEdit:false};
let current;
ctx.window.sb={async rpc(name,p){
 calls.push(name);
 if(name==='create_template'){
  current={id:8,department_id:4,name:p.p_name,version:1,template_type:p.p_template_type,job_role:p.p_job_role,template_jsonb:{sections:p.p_sections}};
  return {data:[{ok:true,template_id:8}]};
 }
 assert.equal(name,'upsert_evaluation_template');assert.equal(p.p_job_role,current.job_role);
 current={...current,template_jsonb:p.p_template,version:2};return {data:{ok:true,id:8}};
}};
ctx.window.secureRead=()=>({select(){return this;},eq(){return this;},limit(){return this;},then(resolve){resolve({data:[current]});}});
(async()=>{
 await ctx.teSave();
 assert.deepEqual(errors,[]);
 const frozen=current.template_jsonb;
 assert.notEqual(...frozen.sections.map(s=>s.subsections[0].items[0].key));
 Object.assign(st,{isEdit:true,version:1,id:8,originalName:current.name,originalRole:current.job_role,jobRole:current.job_role});
 st.sections[0].title='جديد';
 await ctx.teSave();assert.deepEqual(errors,[]);
 assert.equal(current.template_jsonb.sections[0].title,'جديد');assert.equal(frozen.sections[0].title,'قسم');
 await ctx.teSave();assert.equal(errors.length,1);
 assert.deepEqual(calls,['create_template','upsert_evaluation_template']);
 console.log('PASS monthly boundaries, gaps, repeat counts, Arabic names, unique keys, version edits, snapshots and stale saves');
})().catch(e=>{console.error(e);process.exitCode=1;});
