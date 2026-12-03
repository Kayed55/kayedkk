'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const events={},entries=[{path:'/',state:null}];let at=0,allowLeave=true,dirty=false;const navigations=[];
const location={pathname:'/',search:''};
const setURL=p=>{const u=new URL(p,'https://miyar.invalid');location.pathname=u.pathname;location.search=u.search;};
const history={get state(){return entries[at].state;},replaceState(state,_,path){entries[at]={state,path};setURL(path);},pushState(state,_,path){entries.splice(at+1);entries.push({state,path});at++;setURL(path);},go(n){at+=n;setURL(entries[at].path);events.popstate({state:entries[at].state});}};
const ctx={window:{addEventListener:(n,fn)=>events[n]=fn,_departments:[{id:2,code:'mahzam'},{id:3,code:'creative_gen'},{id:4,code:'azwa'}]},location,history,URL,URLSearchParams,confirm:()=>allowLeave,hasUnsavedWork:()=>dirty,currentUser:{role:'admin'},DB:{data:{evaluations:[],evaluation_list:[],objections:[]},getUser:()=>({department_id:4})},navigate:(...args)=>navigations.push(args)};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('public/js/routes.js','utf8'),ctx);const routes=ctx.window.MiyarRoutes;
const cases=[['dashboard',{},'/'],['section-home',{section:'mahzam'},'/mahzam'],['section-home',{section:'azwa'},'/azwa'],['section-home',{section:'cg'},'/creative-gene'],['employees',{},'/admin/employees'],['view-employee',{id:9},'/admin/employees/9'],['users',{},'/admin/users'],['deleted-users',{},'/admin/users/deleted'],['audit-log',{},'/admin/audit-log'],['quality-report',{},'/admin/quality-report'],['profile',{},'/account'],['notifications',{},'/notifications'],['departments',{},'/admin/departments'],['departments',{tab:'templates',dept:4},'/admin/templates?dept=4'],['settings',{tab:'form'},'/admin/settings/form'],['cg-requests',{},'/creative-gene/requests'],['cg-upload',{},'/creative-gene/upload'],['cg-pending-approval',{},'/creative-gene/pending-approval'],['cg-my-team',{},'/creative-gene/team'],['cg-objections',{},'/creative-gene/objections/review'],['cg-actions-report',{},'/creative-gene/reports/supervisor-actions'],['cg-frequent-errors',{},'/creative-gene/reports/criteria'],['cg-week',{week:'2026-11-28'},'/creative-gene/weeks/2026-11-28'],['cg-eval',{id:5},'/creative-gene/evaluations/5/workflow']];
for(const [key,id] of [['mahzam',2],['azwa',4],['cg',3]]){
 const prefix=key==='cg'?'/creative-gene':'/'+key;
 for(const [page,suffix] of Object.entries({evaluations:'evaluations','new-evaluation':'evaluations/new',objections:'objections',reports:'reports','monthly-report':'reports/monthly','actions-report':'reports/actions','errors-report':'reports/errors'})) cases.push([page,{dept:id},prefix+'/'+suffix]);
 cases.push(['view-evaluation',{id:12,section:key},prefix+'/evaluations/12'],['edit-evaluation',{id:12,section:key},prefix+'/evaluations/12/edit'],['view-objection',{id:7,section:key},prefix+'/objections/7'],['new-objection',{evaluation_id:12,section:key},prefix+'/evaluations/12/objections/new']);
}
for(const [page,params,path] of cases){assert.equal(routes.url(page,params),path);const parsed=routes.read(path);assert.equal(parsed.page,page,path);assert.equal(routes.url(parsed.page,parsed.params),path,'round trip '+path);}
assert.equal(routes.read('/admin').page,'dashboard');assert.equal(routes.url('admin-home'),'/');
for(const sup of ['مشرف عربي','23']){const url=routes.url('reports',{dept:2,sup});assert.equal(routes.read(url).params.sup,sup);}
const filtered=routes.url('reports',{reportTab:'azwa',period:'custom',from:'2026-11-01',to:'2026-11-30',emp:9});assert.equal(routes.read(filtered).params.emp,9);assert.equal(routes.read(filtered).params.reportTab,'azwa');
const searched=routes.url('evaluations',{dept:2,page:3,q:'#123 محزم'});assert.equal(routes.read(searched).params.page,3);assert.equal(routes.read(searched).params.q,'#123 محزم');assert.equal(routes.url('evaluations',routes.read(searched).params),searched);
const monthlySearch=routes.url('monthly-report',{dept:3,month:'2026-11',qname:'موظف',qnum:'001',qsup:'مشرف'});
const monthlyParams=routes.read(monthlySearch).params;
assert.equal(monthlyParams.qname,'موظف');assert.equal(monthlyParams.qnum,'001');assert.equal(monthlyParams.qsup,'مشرف');
assert.equal(routes.url('monthly-report',monthlyParams),monthlySearch);
assert.equal(routes.read('/azwa/evaluations?dept=2&section=mahzam').params.dept,4,'path department takes precedence');
assert(!routes.url('evaluations',{dept:4,password:'x',token:'y'}).includes('password'));
for(const path of ['https://bad.invalid','//bad.invalid','/\\bad.invalid','/missing','/azwa/evaluations/nope','/admin/users/not-real'])assert.equal(routes.read(path).page,'not-found',path);
ctx.DB.data.evaluations=[{id:5,employee_id:8}];assert.equal(routes.url('view-evaluation',{id:5,section:'mahzam'}),'/azwa/evaluations/5','record determines canonical department');ctx.DB.data.evaluations=[];
setURL('/azwa/evaluations/12');routes.commit('login',{});assert(location.search.includes('next='));assert.equal(routes.initial().page,'view-evaluation');assert.equal(routes.initial().params.section,'azwa');
setURL('/login?next=https%3A%2F%2Fevil.invalid');assert.equal(routes.initial().page,'dashboard');
setURL('/');routes.commit('dashboard',{},'replace');routes.commit('evaluations',{dept:2});const before=entries.length;routes.commit('evaluations',{dept:2});assert.equal(entries.length,before,'refresh must not add history entries');
routes.commit('evaluations',{dept:4});history.go(-1);assert.equal(navigations.at(-1)[1].dept,2);routes.commit(...navigations.at(-1).slice(0,2),'none');
dirty=true;allowLeave=false;const original=location.pathname;history.go(-1);assert.equal(location.pathname,original,'cancel browser back preserves form and URL');dirty=false;
setURL('/azwa/evaluations/new');assert.equal(routes.url('evaluations'),'/evaluations','explicit all-department link remains unscoped');setURL('/');
// Retryable, deduplicated lazy module loading; unknown routes need no module.
const scripts=[],timers=[];const w={MIYAR_PAGE_MANIFEST:{evaluations:{name:'renderEvaluations',dependencies:[]}}};const loader={window:w,Map,Set,Promise,encodeURIComponent,setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},document:{querySelector:()=>({dataset:{pagesSource:'/js/04-pages.js?v=136'}}),createElement:()=>({remove(){}}),head:{appendChild:s=>scripts.push(s)}}};vm.createContext(loader);vm.runInContext(fs.readFileSync('public/js/page-loader.js','utf8'),loader);
(async()=>{
 assert(w.PageModules.ready('not-found'));const a=w.PageModules.load('evaluations'),b=w.PageModules.load('evaluations');assert.equal(scripts.length,1);w.renderEvaluations=()=>'';scripts[0].onload();await Promise.all([a,b]);assert(w.PageModules.ready('evaluations'));
 delete w.renderEvaluations;const fresh={...loader,window:{MIYAR_PAGE_MANIFEST:w.MIYAR_PAGE_MANIFEST}};vm.createContext(fresh);vm.runInContext(fs.readFileSync('public/js/page-loader.js','utf8'),fresh);const bad=fresh.window.PageModules.load('evaluations');scripts.at(-1).onerror();await assert.rejects(bad);const retry=fresh.window.PageModules.load('evaluations');fresh.window.renderEvaluations=()=>'';scripts.at(-1).onload();await retry;
 console.log(`PASS: ${cases.length} route round trips, filters, canonical sections, direct login return, safe URLs, browser history, dirty-form back guard, lazy loading and retry`);
})().catch(e=>{console.error(e);process.exitCode=1;});
