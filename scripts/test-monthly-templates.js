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
 {month:'2026-10',count:3,avg:90,repeated:[['x',2]],errors:2,improvement:null},
 {month:'2026-11',count:0,avg:null,repeated:[],errors:0,improvement:null},
 {month:'2026-12',count:1,avg:0,repeated:[],errors:0,improvement:null}]);
assert.equal(ctx.teDisplay(ctx.teEncode('تقييم المبيعات ١')),'تقييم المبيعات ١');
const trends=ctx.monthlyPerformance([50,60,70].flatMap((n,i)=>{
 const month='2026-'+(10+i),bad=12-4*i,score=85+i*5;
 return [{employee_id:1,month,n:bad,points:bad*score,observed_issue:'تأخر الرد'},
 {employee_id:1,month,n:n-bad,points:(n-bad)*score,observed_issue:'لا يوجد ملاحظات'},
 {employee_id:2,month,n:10,points:0,observed_issue:'خارج القسم'}];
}),{period:'custom',from:'2026-10-01',to:'2026-12-31'},[{id:1}]);
assert.deepEqual(Array.from(trends,r=>[r.count,r.avg,r.errors,r.improvement]),[[50,85,12,null],[60,90,8,5],[70,95,4,5]]);
const clock=Date.now;try{
 Date.now=()=>Date.parse('2027-01-01T00:15:00+03:00');
 for(const [period,from,to] of [['current','2027-01-01','2027-01-01'],['previous','2026-12-01','2026-12-31'],['last3','2026-11-01','2027-01-01'],['last6','2026-08-01','2027-01-01'],['year','2027-01-01','2027-12-31']]){
  const spec=ctx.ReportData.spec('reports',{period});assert.equal(spec.p_from,from);assert.equal(spec.p_to,to);
 }
}finally{Date.now=clock;}
const weekly=ctx.monthlyPerformance([85,90].map(x=>({employee_id:1,percentage:x,week_start:'2026-10-31',evaluation_date:'2026-11-01',items:{a:x},section_scores:{},template_snapshot:{criteria:[{id:'a',name:'جودة',weight:100}]}})),{period:'month',month:'2026-10'},[{id:1}],true);
assert.equal(weekly[0].errors,2);assert.equal(weekly[0].avg,87.5);
const legacy=[{weight:27.5,subsections:[{weight:6},{weight:4}]},{weight:72.5,subsections:[{weight:72.5}]}];
assert(ctx.teBalanceDraft(legacy));assert.equal(legacy[0].subsections[0].weight,16.5);assert(!ctx.teBalanceDraft(legacy));
const groups=[1,2,3];assert(ctx.teMove(groups,0,1));assert.deepEqual(groups,[2,1,3]);assert(!ctx.teMove(groups,2,1));
const v1={version:1,name:'أ',definition:{criteria:[{id:'a',name:'أول',weight:80},{id:'b',name:'ثان',weight:20}]}};
const v2={version:2,name:'ب',definition:{criteria:[{id:'a',name:'أول',weight:100}]}};
const history=ctx.templateHistoryHTML([v2,v1]);
for(const text of ['تغيير الاسم','حذف المعيار','تغيير وزن','80%','100%','ثان'])assert(history.includes(text));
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
  assert.equal(p.p_name,'تقييم المبيعات');current={id:8,department_id:4,name:p.p_name,version:1,template_type:p.p_template_type,job_role:p.p_job_role,template_jsonb:{sections:p.p_sections}};
  return {data:[{ok:true,template_id:8}]};
 }
 assert.equal(name,'update_template');assert.equal(p.p_job_role,current.job_role);assert.equal(p.p_meta.expected_version,1);
 current={...current,template_jsonb:{sections:p.p_sections},version:2};return {data:{ok:true,id:8}};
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
 assert.deepEqual(calls,['create_template','update_template']);
 console.log('PASS monthly boundaries, gaps, repeat counts, Arabic names, unique keys, version edits, snapshots and stale saves');
})().catch(e=>{console.error(e);process.exitCode=1;});
