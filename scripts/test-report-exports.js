'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const sheets=[],charts=[],pdfs=[];
const ctx={console,window:{addEventListener(){}},document:{addEventListener(){},getElementById(){return {};}},localStorage:{getItem(){return null;}},setTimeout(){},setInterval(){},URL,Date,Chart:function(el,config){charts.push(config)},XLSX:{utils:{book_new:()=>({}),book_append_sheet(){},json_to_sheet:rows=>(sheets.push(rows),{})},writeFile(){}}};
vm.createContext(ctx);for(const f of ['01-constants.js','03-core.js','report-data.js','04-pages.js'])vm.runInContext(fs.readFileSync('public/js/'+f,'utf8'),ctx);ctx.ReportData=ctx.window.ReportData;ctx.capture=x=>pdfs.push(x);
vm.runInContext(`
currentUser={id:1,role:'admin'};currentParams={dept:2,period:'month',month:'2026-11',sup:'3'};
const people=[{id:4,department_id:2,supervisor_id:3,full_name:'INCLUDED',job_title:'Writer'},{id:5,department_id:2,supervisor_id:6,full_name:'EXCLUDED_SUPERVISOR'},{id:7,department_id:4,supervisor_id:3,full_name:'EXCLUDED_DEPARTMENT'}];
const evals=[{id:1,employee_id:4,percentage:80,evaluation_date:'2026-11-01'},{id:2,employee_id:4,percentage:100,evaluation_date:'2026-11-30'},{id:3,employee_id:4,percentage:10,evaluation_date:'2026-12-01'},{id:4,employee_id:5,percentage:20,evaluation_date:'2026-11-01'}];
DB={data:{evaluations:evals},getUsers:()=>people,getUser:id=>({id,full_name:'Supervisor '+id})};
_reportDeptId=()=>2;htmlToPDF=async html=>capture(html);Toast.success=()=>{};Toast.error=e=>{throw Error(e);};
`,ctx);
(async()=>{
 vm.runInContext('renderReportsCharts();exportReportsXLSX()',ctx);await vm.runInContext('exportReportsPDF()',ctx);
 assert.equal(sheets[0].length,1);assert.equal(sheets[0][0]['اسم الموظف'],'INCLUDED');assert.equal(sheets[0][0]['المتوسط %'],90);assert.equal(sheets[0][0]['عدد التقييمات'],2);
 assert.equal(sheets[1][0]['متوسط أداء الفريق %'],90);assert.deepEqual(Array.from(charts[0].data.datasets[0].data),[90]);
 assert(pdfs[0].includes('INCLUDED'));assert(!pdfs[0].includes('EXCLUDED'));assert(pdfs[0].includes('90%'));
 assert.equal(sheets[2][0]['المشرف'],'Supervisor 3');assert.equal(sheets[3][0]['نسبة التقييم %'],90);
 assert(pdfs[0].includes('تطور الأداء الشهري'));assert(pdfs[0].includes('2026-11'));
 vm.runInContext("currentParams={dept:2,month:'2026-11',sup:'3'};exportMonthlyReportXLSX()",ctx);assert.equal(sheets[5].length,1);assert.equal(sheets[5][0]['المتوسط الشهري %'],90);assert.equal(sheets[5][0]['المسمى الوظيفي'],'Writer');
 console.log('Report exports/charts: actual renderers respect department, supervisor, dates, totals and the same team percentages');
})().catch(e=>{console.error(e);process.exitCode=1;});
