'use strict';
// Keep legacy encoded names readable and encode only optional technical roles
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

function teMove(list,i,direction){
  if(i<0||i>=list.length||i+direction<0||i+direction>=list.length)return false;
  [list[i],list[i+direction]]=[list[i+direction],list[i]];
  return true;
}
function teMoveButtons(i,n,attrs){
  if(n<2)return '';
  return ['up','down'].map((dir,j)=>{
    const title=j?'نقل لأسفل':'نقل لأعلى';
    return `<button type="button" class="btn btn-sm btn-secondary" aria-label="${title}" title="${title}" data-act="move-${dir}" ${attrs} ${i===(j?n-1:0)?'disabled':''}>${j?'↓':'↑'}</button>`;
  }).join('');
}
function teBalanceDraft(sections){
  const total=teRound(sections.reduce((n,s)=>n+Number(s.weight||0),0));
  const weights=teEqualWeights(sections.length);
  let changed=false;
  sections.forEach((s,i)=>{
    const weight=total===100?teRound(s.weight):weights[i];
    if(total!==100||teRound((s.subsections||[]).reduce((n,b)=>n+Number(b.weight||0),0))!==weight){
      teResize(s,weight);changed=true;
    }
  });
  return changed;
}

function versionChanges(current,previous){
  if(!previous)return [current.baseline?'النسخة الموجودة عند بدء سجل الإصدارات':'إنشاء النموذج'];
  const changes=[];
  const describe=(label,before,after)=>changes.push(label+' من «'+before+'» إلى «'+after+'»');
  if(current.name!==previous.name)describe('تغيير الاسم',teDisplay(previous.name),teDisplay(current.name));
  function compare(oldList=[],newList=[],level=0){
    const name=x=>x.title||x.label||x.name||x.key||x.id;
    const id=x=>x.key||x.id;
    const type=['القسم','الفرع','البند','المعيار'][level];
    const old=new Map(oldList.map(v=>[id(v),v])),next=new Map(newList.map(v=>[id(v),v]));
    for(const v of oldList)if(!next.has(id(v)))changes.push('حذف '+type+' «'+name(v)+'»');
    const before=oldList.filter(v=>next.has(id(v))).map(id),after=newList.filter(v=>old.has(id(v))).map(id);
    if(before.some((v,i)=>v!==after[i]))changes.push('تغيير ترتيب '+['الأقسام','الفروع','البنود','المعايير'][level]);
    for(const v of newList){
      const original=old.get(id(v));
      if(!original){changes.push('إضافة '+type+' «'+name(v)+'»');continue;}
      if(name(v)!==name(original))describe('تعديل '+type,name(original),name(v));
      if(v.weight!=null&&Number(v.weight)!==Number(original.weight))describe('تغيير وزن «'+name(v)+'»',original.weight+'%',v.weight+'%');
      if(v.type!==original.type)changes.push('تغيير نوع «'+name(v)+'»');
      if(level<2)compare(original.subsections||original.items,v.subsections||v.items,level+1);
    }
  }
  const prev=previous.definition,doc=current.definition;
  compare(prev.sections,doc.sections);
  compare(prev.criteria,doc.criteria,3);
  for(const [key,label] of Object.entries({job_title:'المسمى الوظيفي',allowed_action_types:'الإجراءات',objection_window_hours:'مهلة الاعتراض',pdf_max_size_mb:'حجم الملف'})){
    if(JSON.stringify(doc[key])!==JSON.stringify(prev[key]))describe(label,prev[key]??'—',doc[key]??'—');
  }
  return changes.length?changes:['تحديث إعدادات النموذج'];
}
function templateHistoryHTML(versions){
  const esc=x=>Utils.escape(String(x??''));
  const fmt=new Intl.DateTimeFormat('ar-SA-u-ca-gregory',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Riyadh'});
  function tree(nodes=[]){
    return '<ol>'+nodes.map(v=>`<li style="margin:6px 0">${esc(v.title||v.label||v.name||v.key||v.id)}
      ${v.weight==null?'':`<strong> · ${esc(v.weight)}%</strong>`}${v.type==='critical'?' · حرج':v.type==='non-critical'?' · غير حرج':''}
      ${v.subsections||v.items?tree(v.subsections||v.items):''}</li>`).join('')+'</ol>';
  }
  return versions.map((v,i)=>`<article style="padding:14px;border:1px solid var(--border);border-radius:12px;margin:10px 0">
    <strong>الإصدار ${Number(v.version)} · ${esc(teDisplay(v.name))}${i===0?' · الحالي':''}</strong>
    <div class="page-subtitle">${esc(v.actor_name||'غير مسجل')} · ${v.changed_at?fmt.format(new Date(v.changed_at)):'تاريخ غير مسجل'} بتوقيت الرياض</div>
    <ul style="padding-inline-start:20px">${versionChanges(v,versions[i+1]).map(c=>'<li>'+esc(c)+'</li>').join('')}</ul>
    <details><summary style="cursor:pointer;color:#1d55c6">عرض بنود وأوزان الإصدار ${Number(v.version)}</summary>
    ${tree(v.definition.sections||v.definition.criteria)}</details></article>`).join('');
}
async function showTemplateHistory(id){
  const token=window.getSessionToken?.();
  try{
    const {data,error}=await window.sb.rpc('list_template_versions',{p_session_token:token,p_id:id});
    if(token!==window.getSessionToken?.())return;
    if(error||!Array.isArray(data)||!data.length)throw Error(error?.message||'لا تتوفر إصدارات لهذا النموذج');
    Modal.show('سجل الإصدارات',templateHistoryHTML(data),'<button type="button" class="btn btn-secondary" id="history-close">إغلاق</button>');
    document.getElementById('history-close').addEventListener('click',()=>Modal.close());
  }catch(e){if(!handleSessionError(e.message))Toast.error(e.message||'تعذّر تحميل سجل الإصدارات');}
}

async function confirmEvaluationVersion(source){
  const current=await fetchTemplateById(source.id);
  if(current?.is_active&&current.version===source.version)return true;
  Toast.error('تغيّر النموذج أو تعذّر تأكيد نسخته. أعد اختيار الموظف لمراجعة البنود قبل الحفظ');
  return false;
}
