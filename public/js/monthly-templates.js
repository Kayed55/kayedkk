'use strict';
function monthlyPerformance(rows,params,employees,weekly=false){
  const {p_from:from,p_to:to}=ReportData.spec('reports',params);
  const allowed=new Set(employees.map(e=>String(e.id))), months=new Map();
  function bucket(month){
    if(!months.has(month))months.set(month,{month,count:0,sum:0,issues:new Map()});
    return months.get(month);
  }
  for(const e of rows){
    const day=String((weekly?e.week_start||e.evaluation_date:e.evaluation_date)||'').slice(0,10);
    if(!allowed.has(String(e.employee_id))||!/^\d{4}-\d\d-\d\d$/.test(day)||(from&&day<from)||(to&&day>to))continue;
    if(e.percentage==null||!Number.isFinite(+e.percentage))continue;
    const b=bucket(day.slice(0,7));
    b.count++; b.sum+=Number(e.percentage);
    const hits=new Set();
    if(weekly){
      const scores=e.section_scores||e.items||{};
      for(const c of e.template_snapshot?.criteria||[]){
        if(scores[c.id]!=null&&Number(scores[c.id])<Number(c.weight))hits.add(c.name);
      }
    }else if(!isPositiveObservation(e)){
      const name=String(e.observed_issue==='أخرى'?e.observed_issue_other||'أخرى':e.observed_issue||'').trim();
      if(name&&name!==NO_ISSUE_LABEL)hits.add(name);
    }
    for(const name of hits)if(name)b.issues.set(name,(b.issues.get(name)||0)+1);
  }
  const keys=[...months.keys()].sort();
  const index=m=>m?Number(m.slice(0,4))*12+Number(m.slice(5,7))-1:NaN;
  const start=index(from||keys[0]),end=index(to||keys.at(-1));
  if(end-start<600)for(let i=start;i<=end;i++)bucket(Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0'));
  return [...months.values()].sort((a,b)=>b.month.localeCompare(a.month)).map(b=>({
    month:b.month,count:b.count,avg:b.count?Math.round(b.sum*10/b.count)/10:null,
    repeated:[...b.issues].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1])
  }));
}

function monthlyPerformanceHTML(rows,weekly=false){
  const body=rows.map(r=>'<tr><td>'+arabicMonthName(r.month)+'</td><td>'+r.count+'</td><td><strong>'+
    (r.avg==null?'—':r.avg+'%')+'</strong></td><td>'+
    (r.repeated.map(([name,n])=>'<span class="badge badge-warning">'+Utils.escape(name)+' × '+n+'</span>').join(' ')||
    (r.count?'لا يوجد تكرار':'لا توجد تقييمات'))+'</td></tr>').join('');
  return '<div class="card" style="margin-bottom:20px"><div class="card-header"><div><div class="card-title">نسبة التقييم والأخطاء المتكررة شهريًا</div>'+
    '<div class="page-subtitle">متوسط درجات التقييمات داخل الفترة المحددة. '+(weekly?'تظهر المعايير التي نقصت درجتها مرتين فأكثر حسب شهر بداية الأسبوع.':'تظهر الملاحظة إذا تكررت مرتين فأكثر في الشهر نفسه.')+'</div></div></div>'+
    '<div style="overflow:auto;max-height:420px"><table class="table"><thead><tr><th>الشهر</th><th>عدد التقييمات</th><th>نسبة التقييم</th><th>الأخطاء وعدد مرات التكرار</th></tr></thead><tbody>'+
    (body||'<tr><td colspan="4">لا توجد تقييمات ضمن الفترة</td></tr>')+'</tbody></table></div></div>';
}

async function loadMonthlyPerformance(){
  const host=document.getElementById('monthly-performance');
  if(!host)return;
  const params={...currentParams,dept:_reportDeptId()},token=window.getSessionToken?.();
  try{
    const employees=reportEmployees(params.dept,params);
    const rows=window.sb?await window.SupabaseSync.readSectionRows('evaluation_list',token):evaluationSummaries();
    if(host!==document.getElementById('monthly-performance')||token!==window.getSessionToken?.())return;
    host.innerHTML=monthlyPerformanceHTML(monthlyPerformance(rows,params,employees));
  }catch{
    host.textContent='تعذّر تحميل التفاصيل الشهرية. أعد فتح التقرير للمحاولة مرة أخرى.';
  }
}

// Legacy RPCs require a 2–50 character slug. Keep display names reversible
// without a separate lookup or browser-local state.
const teAlphabet=' ابتثجحخدذرزسشصضطظعغفقكلمنهويءأإآةؤئى0123456789٠١٢٣٤٥٦٧٨٩_-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function teEncode(value){
  if(/^[a-z][a-z0-9_]{1,49}$/.test(value)&&!value.startsWith('mq1_'))return value;
  let n=1n;
  for(const ch of value){
    const pos=teAlphabet.indexOf(ch);
    if(pos<0)return '';
    n=n*BigInt(teAlphabet.length)+BigInt(pos);
  }
  const key='mq1_'+n.toString(36);
  return value&&key.length<=50?key:'';
}
function teDisplay(key){
  if(!/^mq1_[0-9a-z]+$/.test(key))return key;
  let n=0n,label='';
  for(const c of key.slice(4))n=n*36n+BigInt(parseInt(c,36));
  const base=BigInt(teAlphabet.length);
  while(n>1n){label=teAlphabet[Number(n%base)]+label;n/=base;}
  return n===1n&&teEncode(label)===key?label:key;
}
function teUniqueKey(value,fallback,seen){
  const base=teValidKey(value,fallback);
  let key=base,i=1;
  while(seen.has(key)||key in Object.prototype)key=base.slice(0,42)+'_'+(++i);
  seen.add(key);
  return key;
}
function teResize(s,weight){
  const subs=s.subsections||[],total=subs.reduce((n,b)=>n+Number(b.weight||0),0);
  s.weight=weight;
  let left=weight,remaining=total;
  subs.forEach((b,i)=>{
    const old=Number(b.weight||0);
    b.weight=i===subs.length-1?left:teRound(remaining?left*old/remaining:left/(subs.length-i));
    remaining=teRound(remaining-old);left=teRound(left-b.weight);
  });
}
function teInvalidate(){
  window._mahzamTpls={}; window._efTpls={}; window._templates={}; window._jrCache={};
  window.SupabaseSync?.invalidateTTL('evaluation_templates');
}

// Extend the existing global page handlers after core.js, before app startup.
const basePerformanceRender=renderMahzamReports;
renderMahzamReports=function(){
  const html=basePerformanceRender();
  return html.replace('<div class="card" id="supervisor-report"', '<div id="monthly-performance" aria-live="polite">جارٍ تحميل التفاصيل الشهرية…</div><div class="card" id="supervisor-report"');
};
const baseWeeklyReport=loadCgReports;
loadCgReports=async function(){
  const host=document.getElementById('cg-reports-body'),params={...currentParams};
  const pending=baseWeeklyReport(),request=window._cgReportRequest;
  await pending;
  if(!host||host!==document.getElementById('cg-reports-body')||request!==window._cgReportRequest)return;
  const anchor=host.querySelector('#supervisor-report');
  const report=ReportData.get('reports',params,true);
  if(anchor&&report){
    const rows=report.groups.flatMap(g=>g.rows.map(e=>({...e,items:g.items,template_snapshot:g.template_snapshot})));
    anchor.insertAdjacentHTML('beforebegin',monthlyPerformanceHTML(monthlyPerformance(rows,params,reportEmployeeRows('reports',params),true),true));
  }
};
const basePageHandlers=attachPageHandlers;
attachPageHandlers=function(page,...args){
  const result=basePageHandlers(page,...args);
  if(page!=='reports')return result;
  if(window._reportTab!=='cg')loadMonthlyPerformance();
  const select=document.getElementById('rep-period');
  if(select&&!select.querySelector('[value="last3"]')){
    select.add(new Option('آخر ٣ أشهر حتى اليوم','last3'));
    select.add(new Option('آخر ٦ أشهر حتى اليوم','last6'));
    select.addEventListener('change',event=>{
      if(!['last3','last6'].includes(select.value))return;
      event.stopImmediatePropagation();
      const today=new Date(Date.now()+3*3600000),to=today.toISOString().slice(0,10);
      today.setUTCMonth(today.getUTCMonth()-(select.value==='last3'?2:5),1);
      navigate('reports',{...currentParams,reportTab:window._reportTab,period:'custom',from:today.toISOString().slice(0,10),to});
    },true);
  }
  return result;
};

const baseTemplateCards=renderTemplatesCardsFiltered;
renderTemplatesCardsFiltered=function(){
  for(const t of window._tmCache||[]){
    if(t.template_type!=='section_based')continue;
    t.name=teDisplay(t.name);
    if(/^model_[0-9a-f]{32}$/.test(t.job_role))t.job_role=null;
    else t.job_role=teDisplay(t.job_role);
  }
  return baseTemplateCards();
};
const baseTemplateOptions=loadTemplatesForSelect;
loadTemplatesForSelect=async function(...args){
  const rows=await baseTemplateOptions(...args);
  return rows?.map(t=>({...t,name:teDisplay(t.name)}))??rows;
};
const baseTemplateLookup=_tplById;
_tplById=function(id){
  const t=baseTemplateLookup(id);
  return t?.template_type==='section_based'?{...t,name:teDisplay(t.name)}:t;
};
async function templateEditorModal(existing, forceType) {
const isEdit = !!existing;
// حارس: pdf → cgWiz (لا يُحرَّر هنا — يحفظ حقول CG الغنية عبر upsert)
const typeGuess = isEdit ? (existing.template_type||'') : (forceType||'');
if (typeGuess === 'pdf_based_weekly') { if (isEdit) openCgWizard('edit', existing.job_role||''); else openCgWizard('new', null); return; }
let deptId='', name='', jobRole='', sections=null,version,originalName;
if (isEdit) {
let tpl=null;
try { const { data } = await window.secureRead('evaluation_templates').select('*').eq('id', existing.id).maybeSingle(); tpl=data; } catch(_){}
if (!tpl) { Toast.error('تعذّر جلب النموذج'); return; }
if (tpl.template_type === 'pdf_based_weekly') { openCgWizard('edit', tpl.job_role||''); return; }
deptId=tpl.department_id; originalName=tpl.name; version=tpl.version; name=teDisplay(tpl.name)||''; jobRole=tpl.job_role||'';
sections=JSON.parse(JSON.stringify((tpl.template_jsonb||{}).sections||[]));
if(!sections.length) sections=[teNewSection(0)];
} else {
sections=[teNewSection(0)]; sections[0].weight=100; sections[0].subsections[0].weight=100;
}
window._teState = { isEdit, id:isEdit?existing.id:null, deptId, name, jobRole, version, originalName, originalRole:jobRole, sections, dirty:false };
teShowModal();
}

function teShowModal(){
const st=window._teState;
const depts=(window._departments||[]).filter(d=>d.is_active!==false);
const deptOpts=depts.map(d=>`<option value="${d.id}" ${d.id==st.deptId?'selected':''}>${Utils.escape(d.name)}</option>`).join('');
const body=`<style>.modal{max-width:1100px !important;width:min(95vw,1100px) !important}</style>
<div id="te-root"><p class="page-subtitle">تسري تعديلات البنود والأوزان على التقييمات الجديدة فقط. يحتفظ كل تقييم سابق بنموذجه ودرجته.</p>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">
<div class="form-group"><label class="form-label">اسم النموذج *</label><input class="form-control" id="te-name" value="${Utils.escape(st.name)}" placeholder="تقييم المبيعات" dir="auto"></div>
<div class="form-group"><label class="form-label">الدور الوظيفي (اختياري)</label><input class="form-control" id="te-jr" ${st.isEdit?"readonly":""} value="${Utils.escape(/^model_[0-9a-f]{32}$/.test(st.jobRole)?"":teDisplay(st.jobRole))}" placeholder="تلقائي" dir="auto"></div>
<div class="form-group"><label class="form-label">القسم *</label><select class="form-control" id="te-dept" ${st.isEdit?'disabled':''}><option value="">-- اختر --</option>${deptOpts}</select></div>
<div class="form-group"><label class="form-label">النوع</label><input class="form-control" value="محزم (بنود)" disabled style="background:#f1f5f9"></div>
</div>
<div style="display:flex;justify-content:space-between;align-items:center;margin:6px 0 10px;padding:10px;border-radius:8px;background:#f8fafc"><strong>مجموع أوزان الأقسام</strong><strong id="te-secsum">—</strong></div>
<div id="te-tree"></div>
<div style="display:flex;gap:8px;margin-top:10px">
<button class="btn btn-secondary btn-sm" data-act="add-section" type="button"> إضافة قسم</button>
<button class="btn btn-secondary btn-sm" data-act="redist-sections" type="button"> إعادة توزيع أوزان الأقسام</button>
</div>
</div>`;
const footer=`<button class="btn btn-secondary" id="te-cancel">إلغاء</button><button class="btn btn-primary" id="te-save">${st.isEdit?'حفظ':'إنشاء'}</button>`;
Modal.show(st.isEdit?' تعديل نموذج (محزم)':' إضافة نموذج (محزم)', body, footer);
const root=document.getElementById('te-root');
root.addEventListener('input', teOnInput);
root.addEventListener('click', teOnClick);
document.getElementById('te-cancel').addEventListener('click', teClose);
document.getElementById('te-save').addEventListener('click', teSave);
teRenderTree();
}

function teOnInput(e){
const st=window._teState; if(!st) return; const t=e.target;
if(t.id==='te-name'){ st.name=t.value; st.dirty=true; return; }
if(t.id==='te-jr'){ st.jobRole=t.value; st.dirty=true; return; }
if(t.id==='te-dept'){ st.deptId=t.value; st.dirty=true; return; }
const f=t.dataset.f; if(!f) return;
const si=+t.dataset.s; const subi=t.dataset.sub!=null?+t.dataset.sub:null; const iti=t.dataset.it!=null?+t.dataset.it:null;
const sec=st.sections[si]; if(!sec) return;
st.dirty=true;
if(iti!=null){ if(sec.subsections[subi]&&sec.subsections[subi].items[iti]) sec.subsections[subi].items[iti][f]=t.value; }
else if(subi!=null){ const sub=sec.subsections[subi]; if(sub){ sub[f]= f==='weight'?teRound(t.value):t.value; if(f==='weight') teRecalc(); } }
else if(f==='weight'){
  teResize(sec,teRound(t.value));
  sec.subsections.forEach((b,i)=>{const input=document.querySelector('#te-tree [data-s="'+si+'"][data-sub="'+i+'"][data-f="weight"]');if(input)input.value=b.weight;});
  teRecalc();
}else sec[f]=t.value;
}

function teRedistSections(){ const st=window._teState; const w=teEqualWeights(st.sections.length); st.sections.forEach((s,i)=>teResize(s,w[i])); }
async function teSave(){
const st=window._teState; if(!st) return;
const label=(st.name||'').trim();
const nm=st.isEdit&&teDisplay(st.originalName)===label?st.originalName:teEncode(label),jr=st.isEdit?st.originalRole:teEncode((st.jobRole||'').trim());
if(!nm||(st.jobRole.trim()&&!jr)){ Toast.error('تحقق من الاسم والدور. استخدم حروفًا وأرقامًا ومسافات واختصر الاسم إلى ٣٤ حرفًا.'); return; }
const secKeys=new Set(),subKeys=new Set(),itemKeys=new Set();
if(!st.isEdit && !st.deptId){ Toast.error('القسم مطلوب'); return; }
if(!st.sections.length){ Toast.error('أضف قسماً واحداً على الأقل'); return; }
// بناء نسخة نظيفة + تحقق عميلي + ملء/تصحيح المفاتيح (بلا حقول انتقالية مثل _open)
const clean=[];
for(let si=0; si<st.sections.length; si++){ const s=st.sections[si];
if(!(s.title||'').trim()){ Toast.error('القسم '+(si+1)+': العنوان مطلوب'); return; }
if(!(s.subsections||[]).length){ Toast.error('القسم «'+s.title+'» بلا أقسام فرعية'); return; }
const subs=[];
for(let bi=0; bi<s.subsections.length; bi++){ const sub=s.subsections[bi];
if(!(sub.items||[]).length){ Toast.error('الفرعي '+(bi+1)+' في «'+s.title+'» بلا بنود'); return; }
const items=[];
for(let ii=0; ii<sub.items.length; ii++){ const it=sub.items[ii];
if(!(it.label||'').trim()){ Toast.error('بند بلا نص في «'+s.title+'»'); return; }
items.push({ key:teUniqueKey(it.key,'item_'+(ii+1),itemKeys), label:it.label.trim() }); }
subs.push({ key:teUniqueKey(sub.key,'sub_'+(bi+1),subKeys), title:(sub.title||'').trim(), weight:teRound(sub.weight), items }); }
clean.push({ key:teUniqueKey(s.key,'section_'+(si+1),secKeys), title:s.title.trim(), type:(s.type==='critical'?'critical':'non-critical'), weight:teRound(s.weight), subsections:subs }); }
if(clean.some(s=>s.weight<0||s.subsections.some(b=>b.weight<0))){Toast.error('الأوزان السالبة غير مسموحة');return;}
const secSum=teRound(clean.reduce((a,s)=>a+s.weight,0));
if(secSum!==100){ Toast.error('مجموع أوزان الأقسام = '+secSum+'% (يجب أن يكون 100%)'); return; }
for(const s of clean){ const ss=teRound(s.subsections.reduce((a,x)=>a+x.weight,0)); const sw=teRound(s.weight); if(ss!==sw){ Toast.error('مجموع أوزان الفرعية في «'+s.title+'» = '+ss+'% (يجب أن يساوي وزن القسم = '+sw+'%)'); return; } }
const btn=document.getElementById('te-save');
await submitWithFeedback(btn, 'جارٍ الحفظ...', null, async ()=>{
// Validate the complete tree locally. Creation also validates in SQL.
const tok=window.getSessionToken?.();
if(!tok){ Toast.error('انتهت الجلسة'); return false; }
let data,error;
if(st.isEdit){
  const fresh=await fetchTemplateById(st.id);
  if(!fresh||fresh.template_type!=='section_based'||fresh.department_id!==st.deptId||
     fresh.version!==st.version||(fresh.job_role||'')!==st.originalRole||fresh.name!==st.originalName){
    Toast.error('تعذّر تأكيد إصدار النموذج. أعد فتحه قبل التعديل.');return false;
  }
  if(nm===fresh.name&&(jr||null)===(fresh.job_role||null)){
    // Same department / role identity used by the criteria editor. Never
    // switch to a different role or replace another template.
    const {data:matches,error:readError}=await window.secureRead('evaluation_templates').eq('department_id',st.deptId);
    const same=matches?.filter(t=>(t.job_role||null)===(fresh.job_role||null));
    if(readError||same?.length!==1||same[0].id!==fresh.id){Toast.error('تعذّر تحديد النموذج بشكل فريد');return false;}
    ({data,error}=await window.sb.rpc('upsert_evaluation_template',{
      p_session_token:tok,p_department_id:st.deptId,p_job_role:fresh.job_role||null,
      p_template_type:'section_based',p_template:{...fresh.template_jsonb,sections:clean}
    }));
    if(data?.ok&&String(data.id)!==String(st.id)){Toast.error('تحقق من الإصدار المحفوظ قبل المتابعة');return false;}
  }else{
    ({data,error}=await window.sb.rpc('update_template',{p_session_token:tok,p_id:st.id,p_name:nm,p_job_role:jr||null,p_sections:clean}));
  }
}else{
  ({data,error}=await window.sb.rpc('create_template',{p_session_token:tok,p_department_id:parseInt(st.deptId),p_name:nm,p_job_role:jr||('model_'+crypto.randomUUID().replaceAll('-','')),p_template_type:'section_based',p_sections:clean}));
}
const r=(!error&&Array.isArray(data)&&data[0])?data[0]:(data||null);
if(!r||!r.ok){ const m=(r&&r.message)||(error&&error.message)||'تعذّر الحفظ'; if(!handleSessionError(m)) Toast.error(m); return false; }
teInvalidate();
st.dirty=false;
Modal.close(); Toast.success('تم حفظ النموذج «'+label+'» للتقييمات الجديدة'); loadTemplatesCards(); return true;
});
}
