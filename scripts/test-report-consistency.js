'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const sheets=[],pdfs=[],navigations=[],commits=[];
const control=(id,value='')=>({id,value,innerHTML:'',addEventListener(name,fn){this[name]=fn;}});
const controls=Object.fromEntries(['mr-search-name','mr-search-num','mr-search-sup','mr-month','mr-clear-search','monthly-report-results','rep-period','rep-sup','rep-emp'].map(id=>[id,control(id)]));
const ctx={console,window:{_departments:[],addEventListener(){},MiyarRoutes:{dept:()=>3,keyForDept:id=>Number(id)===3?'cg':'mahzam',commit:(...args)=>commits.push(args)}},document:{addEventListener(){},getElementById:id=>controls[id]||null,querySelectorAll:q=>q==='.mr-filter'?['mr-search-name','mr-search-num','mr-search-sup'].map(id=>controls[id]):q==='.rep-filter'?['rep-period','rep-sup','rep-emp'].map(id=>controls[id]):[]},localStorage:{getItem(){return null;}},setTimeout(){},setInterval(){},URL,Date,XLSX:{utils:{book_new:()=>({}),book_append_sheet(){},json_to_sheet:rows=>(sheets.push(rows),{})},writeFile(){}}};
vm.createContext(ctx);for(const f of ['01-constants.js','03-core.js','report-data.js','04-pages.js'])vm.runInContext(fs.readFileSync('public/js/'+f,'utf8'),ctx);
ctx.ReportData=ctx.window.ReportData;ctx.capture=x=>pdfs.push(x);ctx.nav=(...args)=>navigations.push(args);
vm.runInContext(`
currentUser={id:1,role:'admin'};currentParams={dept:2,month:'2026-11'};
const people=[{id:4,role:'employee',department_id:2,supervisor_id:3,employee_number:'001',full_name:'Alpha'},{id:5,role:'employee',department_id:2,supervisor_id:6,employee_number:'002',full_name:'Beta'}];
DB={data:{evaluations:[{id:1,employee_id:4,percentage:100,evaluation_date:'2026-11-01'},{id:2,employee_id:5,percentage:80,evaluation_date:'2026-11-01'}]},getUsers:()=>people,getUser:id=>({id,full_name:id===3?'Supervisor A':'Supervisor B'})};
htmlToPDF=async html=>capture(html);Toast.success=()=>{};navigate=(...args)=>nav(...args);renderReportsCharts=()=>{};loadCgReports=()=>{};
`,ctx);
(async()=>{
 ctx.attachPageHandlers('monthly-report');
 controls['mr-search-name'].value='Alpha';controls['mr-search-name'].input();
 assert(controls['monthly-report-results'].innerHTML.includes('Alpha'));assert(!controls['monthly-report-results'].innerHTML.includes('Beta'));
 assert.equal(commits.at(-1)[2],'replace');assert.equal(vm.runInContext('currentParams.qname',ctx),'Alpha');
 vm.runInContext('exportMonthlyReportXLSX()',ctx);await vm.runInContext('exportMonthlyReportPDF()',ctx);
 assert.equal(sheets[0].length,1);assert.equal(sheets[0][0]['اسم الموظف'],'Alpha');assert(!pdfs[0].includes('Beta'));
 assert.equal(sheets[1].length,1);assert.equal(sheets[1][0]['متوسط أداء الفريق %'],100);
 controls['mr-month'].value='2026-12';controls['mr-month'].change();assert.equal(navigations.at(-1)[1].qname,'Alpha');
 controls['mr-search-name'].value='No match';controls['mr-search-name'].input();assert(controls['monthly-report-results'].innerHTML.includes('لا توجد نتائج مطابقة'));
 vm.runInContext('exportMonthlyReportXLSX()',ctx);assert.equal(sheets[2].length,0);
 controls['mr-clear-search'].click();assert.equal(vm.runInContext('getMonthlyData("2026-11",2).length',ctx),2);
 controls['mr-search-num'].value='002';controls['mr-search-num'].input();assert(!controls['monthly-report-results'].innerHTML.includes('Alpha'));
 controls['mr-search-sup'].value='Supervisor A';controls['mr-search-sup'].input();assert.equal(vm.runInContext('getMonthlyData("2026-11",2).length',ctx),0);
 controls['mr-clear-search'].click();
 vm.runInContext("window._reportTab='cg';currentParams={dept:2,sup:'3',emp:4};",ctx);
 controls['rep-period'].value='all';controls['rep-sup'].value='6';controls['rep-emp'].value='4';ctx.attachPageHandlers('reports');
 controls['rep-sup'].change({target:controls['rep-sup']});assert.equal(navigations.at(-1)[1].sup,'6');assert.equal(navigations.at(-1)[1].emp,undefined);
 assert.equal(ctx.normalizeReportEmployee({dept:2,sup:'6',emp:4}).emp,undefined,'Direct stale links are normalized too');
 assert.equal(ctx.normalizeReportEmployee({dept:2,sup:'3',emp:4}).emp,4,'Valid employee filters stay selected');
 assert.equal(ctx.ReportData.spec('monthly-report',{dept:3,month:'2026-11'}).p_kind,'cg_summary');
 assert.equal(ctx.ReportData.spec('reports',{dept:3,period:'month',month:'2026-11'}).p_kind,'cg');
 assert.equal(ctx.ReportData.spec('monthly-report',{dept:2,month:'2026-11'}).p_kind,'summary');
 vm.runInContext(`people[0].department_id=3;DB.data.evaluations=[{employee_id:4,template_type:'pdf_based_weekly',week_start:'2026-11-28',evaluation_date:'2026-12-01',percentage:90}];`,ctx);
 const p={dept:3,month:'2026-11',period:'month'};
 assert.equal(ctx.reportEmployeeRows('monthly-report',p)[0].count,1);assert.equal(ctx.reportEmployeeRows('reports',p)[0].count,1);
 vm.runInContext(`DB.data.evaluations=[
 {template_type:'pdf_based_weekly',template_id:1,template_snapshot:{name:'Template A',criteria:[{id:'a',name:'Shared',weight:10}]},section_scores:{a:10}},
 {template_type:'pdf_based_weekly',template_id:1,template_snapshot:{name:'Template A',criteria:[{id:'a',name:'Shared',weight:20}]},section_scores:{a:20}},
 {template_type:'pdf_based_weekly',template_id:2,template_snapshot:{name:'Template B',criteria:[{id:'a',name:'Shared',weight:10}]},section_scores:{a:0}}]`,ctx);
 const html=ctx.renderCgFrequentErrors();assert(html.includes('10 / 10'));assert(html.includes('20 / 20'));assert(html.includes('0 / 10'));assert(!html.includes('15 / 10'));assert.equal((html.match(/<strong>Shared<\/strong>/g)||[]).length,3);
 console.log('Report consistency: live filter handlers, totals/Excel/PDF parity, empty/clear/search persistence, supervisor switching, stale links, weekly month basis and distinct rubric weights passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
