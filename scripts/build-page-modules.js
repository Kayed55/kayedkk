'use strict';
// 04-pages.js remains the reviewed source. Split page renderers without changing
// their global scope, frozen rubric logic, or shared event handlers.
const fs=require('node:fs'),path=require('node:path'),{parse}=require('acorn');
const root=path.resolve(__dirname,'..'),source=fs.readFileSync(path.join(root,'public/js/04-pages.js'),'utf8');
const routes={dashboard:'renderDashboard',employees:'renderEmployees','view-employee':'renderViewEmployee',evaluations:'renderEvaluations','new-evaluation':'renderNewEvaluation','view-evaluation':'renderViewEvaluation','edit-evaluation':'renderEditEvaluation',reports:'renderReports','monthly-report':'renderMonthlyReport','actions-report':'renderActionsReport','errors-report':'renderErrorsReport',objections:'renderObjections','new-objection':'renderNewObjection','view-objection':'renderViewObjection','audit-log':'renderAuditLog','quality-report':'renderQualityReport',users:'renderUsersAdmin','deleted-users':'renderDeletedUsers',departments:'renderDepartments',profile:'renderProfile',notifications:'renderNotificationsPage',settings:'renderSettings','cg-week':'renderCgWeek','cg-eval':'renderCgEvaluation','cg-objections':'renderCgObjections','cg-my-team':'renderCgMyTeam','cg-frequent-errors':'renderCgFrequentErrors','cg-actions-report':'renderCgActionsReport','cg-upload':'renderCgUpload','cg-requests':'renderCgRequests','cg-pending-approval':'renderCgPending'};
const ast=parse(source,{ecmaVersion:'latest'}),bodies={},spans=[];
for(const [page,name] of Object.entries(routes)){
 const node=ast.body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);if(!node)throw Error('Missing renderer '+name);
 bodies[page]=source.slice(node.start,node.end);spans.push([node.start,node.end]);
}
let core=source;for(const [start,end] of spans.sort((a,b)=>b[0]-a[0]))core=core.slice(0,start)+'/* Page renderer loaded on demand. */'+core.slice(end);
const manifest=Object.fromEntries(Object.entries(routes).map(([page,name])=>[page,{name,dependencies:Object.entries(routes).filter(([other,fn])=>other!==page&&new RegExp('\\b'+fn+'\\b').test(bodies[page])).map(([p])=>p)}]));
const dir=path.join(root,'public/js/page-modules');fs.mkdirSync(dir,{recursive:true});
const files={'core.js':core,'manifest.js':"'use strict';\nwindow.MIYAR_PAGE_MANIFEST = "+JSON.stringify(manifest)+';\n'};
for(const [page,body] of Object.entries(bodies))files[page+'.js']="'use strict';\n"+body+'\n';
for(const [name,text] of Object.entries(files)){
 const file=path.join(dir,name);
 if(process.argv.includes('--check')){if(!fs.existsSync(file)||fs.readFileSync(file,'utf8')!==text)throw Error('Run npm run build:pages: '+name);}
 else fs.writeFileSync(file,text);
}
console.log(`Page modules: ${Object.keys(routes).length} lazy renderers; ${Buffer.byteLength(core)} bytes shared`);
