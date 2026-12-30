/* Bookmarkable routes; session and row authorization remain on the server. */
'use strict';
window.MiyarRoutes = (() => {
  const sections = {mahzam:{slug:'mahzam',code:'mahzam',name:'محزم'},azwa:{slug:'azwa',code:'azwa',name:'عزوة'},cg:{slug:'creative-gene',code:'creative_gen',name:'كريتف جين'}};
  const staticPaths = {dashboard:'/',login:'/login',employees:'/admin/employees',users:'/admin/users','deleted-users':'/admin/users/deleted','audit-log':'/admin/audit-log','quality-report':'/admin/quality-report',profile:'/account',notifications:'/notifications'};
  const departmentPages = {evaluations:'evaluations','new-evaluation':'evaluations/new',objections:'objections',reports:'reports','monthly-report':'reports/monthly','actions-report':'reports/actions','errors-report':'reports/errors'};
  const cgPaths = {'cg-requests':'requests','cg-upload':'upload','cg-pending-approval':'pending-approval','cg-my-team':'team','cg-objections':'objections/review','cg-frequent-errors':'reports/criteria','cg-actions-report':'reports/supervisor-actions'};
  const keys = ['dept','deptName','emp','evaluation_id','from','id','month','page','q','qname','qnum','qsup','period','reportTab','role','state','sup','tab','to','unit','week','year'];
  const numeric = new Set(['dept','emp','evaluation_id','id','year','page']);
  let index = 0, lastURL = null, restoring = false;
  const dept = key => (window._departments || []).find(d=>d.code===sections[key]?.code)?.id ?? null;
  const keyForDept = id => Object.keys(sections).find(k=>dept(k)!=null && Number(dept(k))===Number(id)) || null;
  function clean(input) {
    const out = {};
    for (const k of keys) {
      const value = input[k];
      if (value == null || value === '' || !['string','number'].includes(typeof value)) continue;
      if (numeric.has(k)) { if (/^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value))) out[k]=Number(value); }
      else if (String(value).length <= 200) out[k]=String(value);
    }
    if (sections[input.section]) out.section=input.section;
    return out;
  }
  function sectionFor(page, params={}, useCurrent=true) {
    if (page.startsWith('cg-')) return 'cg';
    if (['view-evaluation','edit-evaluation','new-objection'].includes(page) && typeof DB!=='undefined' && DB.data) {
      const id=params.id || params.evaluation_id;
      const e=(DB.data.evaluations||[]).find(e=>e.id===Number(id)) || (DB.data.evaluation_list||[]).find(e=>e.id===Number(id));
      const key=e && keyForDept(DB.getUser(e.employee_id)?.department_id);
      if(key) return key;
    }
    if (page==='view-objection' && typeof DB!=='undefined' && DB.data) {
      const o=(DB.data.objections||[]).find(o=>o.id===Number(params.id));
      const key=o && keyForDept(DB.getUser(o.employee_id)?.department_id); if(key)return key;
    }
    if (sections[params.section]) return params.section;
    if (params.dept) return keyForDept(params.dept);
    if (page==='reports' && sections[params.reportTab]) return params.reportTab;
    if (useCurrent && ['view-evaluation','edit-evaluation','view-objection','new-objection'].includes(page)) { const current=read(location.pathname+location.search).params.section; if(current)return current; }
    if (['evaluations','objections'].includes(page) && typeof currentUser!=='undefined' && currentUser?.role==='employee') return keyForDept(currentUser.department_id);
    return null;
  }
  function normalize(page, input={}) {
    const params=clean(input), key=sectionFor(page,params);
    if(key && (departmentPages[page] || ['section-home','view-evaluation','edit-evaluation','view-objection','new-objection'].includes(page) || page.startsWith('cg-'))) {
      params.section=key;
      if (departmentPages[page] && dept(key)!=null) params.dept=dept(key);
      if(page==='reports') params.reportTab=key;
    }
    return params;
  }
  function url(page,input={}) {
    const p=normalize(page,input), key=sectionFor(page,p), prefix=key?'/'+sections[key].slug:'';
    let path=staticPaths[page], used=new Set(['section']);
    if(page==='admin-home')path='/';
    else if(page==='section-home') path=prefix || '/';
    else if(cgPaths[page]) path='/creative-gene/'+cgPaths[page];
    else if(departmentPages[page]) path=prefix+'/'+departmentPages[page];
    else if(page==='view-evaluation' || page==='edit-evaluation') {path=prefix+'/evaluations/'+p.id+(page==='edit-evaluation'?'/edit':'');used.add('id');}
    else if(page==='view-objection') {path=prefix+'/objections/'+p.id;used.add('id');}
    else if(page==='new-objection') {path=prefix+'/evaluations/'+p.evaluation_id+'/objections/new';used.add('evaluation_id');}
    else if(page==='view-employee') {path='/admin/employees/'+p.id;used.add('id');}
    else if(page==='cg-eval') {path='/creative-gene/evaluations/'+p.id+'/workflow';used.add('id');}
    else if(page==='cg-week') {path='/creative-gene/weeks'+(p.week?'/'+encodeURIComponent(p.week):'');used.add('week');}
    else if(page==='departments') {path=p.tab==='templates'?'/admin/templates':'/admin/departments';used.add('tab');}
    else if(page==='settings') {path='/admin/settings/'+encodeURIComponent(p.tab||'form');used.add('tab');}
    else if(page==='not-found') return location.pathname+location.search;
    if(!path) return '/';
    if(key && path.startsWith('/'+sections[key].slug)){used.add('dept');used.add('reportTab');}
    const q=new URLSearchParams();for(const k of keys)if(p[k]!=null&&!used.has(k))q.set(k,String(p[k]));
    return path+(q.size?'?'+q.toString():'');
  }
  function read(raw) {
    const invalid={page:'not-found',params:{}};
    if(typeof raw!=='string'||!raw.startsWith('/')||raw.startsWith('//')||raw.includes('\\'))return invalid;
    let u;try{u=new URL(raw,'https://miyar.invalid');}catch{return invalid;}
    const path=u.pathname.replace(/\/+$/,'')||'/';let p=clean(Object.fromEntries(u.searchParams));
    if(path==='/admin')return {page:'dashboard',params:{}};
    for(const [page,route] of Object.entries(staticPaths))if(path===route)return {page,params:p};
    if(path==='/admin/departments'||path==='/admin/templates')return {page:'departments',params:{...p,tab:path.endsWith('templates')?'templates':'depts'}};
    let m=path.match(/^\/admin\/settings(?:\/([a-z-]+))?$/);if(m)return {page:'settings',params:{...p,tab:m[1]||'form'}};
    m=path.match(/^\/admin\/employees\/([1-9]\d*)$/);if(m)return {page:'view-employee',params:{...p,id:Number(m[1])}};
    let rest=path, key=Object.keys(sections).find(k=>path==='/'+sections[k].slug||path.startsWith('/'+sections[k].slug+'/'));
    if(key){rest=path.slice(sections[key].slug.length+1)||'/';p.section=key;if(dept(key)!=null)p.dept=dept(key);else delete p.dept;if(rest==='/')return {page:'section-home',params:p};}
    if(key==='cg'){
      for(const [page,suffix] of Object.entries(cgPaths))if(rest==='/'+suffix)return {page,params:p};
      m=rest.match(/^\/weeks(?:\/(\d{4}-\d{2}-\d{2}))?$/);if(m)return {page:'cg-week',params:{...p,...(m[1]?{week:m[1]}:{})}};
      m=rest.match(/^\/evaluations\/([1-9]\d*)\/workflow$/);if(m)return {page:'cg-eval',params:{...p,id:Number(m[1])}};
    }
    for(const [page,suffix] of Object.entries(departmentPages))if(rest==='/'+suffix)return {page,params:{...p,...(page==='reports'&&key?{reportTab:key}:{})}};
    m=rest.match(/^\/evaluations\/([1-9]\d*)(\/edit|\/objections\/new)?$/);
    if(m)return {page:m[2]==='/edit'?'edit-evaluation':m[2]?'new-objection':'view-evaluation',params:{...p,...(m[2]==='/objections/new'?{evaluation_id:Number(m[1])}:{id:Number(m[1])})}};
    m=rest.match(/^\/objections\/([1-9]\d*)$/);if(m)return {page:'view-objection',params:{...p,id:Number(m[1])}};
    return invalid;
  }
  function loginTarget(){
    const raw=new URLSearchParams(location.search).get('next');
    if(!raw||read(raw).page==='not-found'||read(raw).page==='login')return null;
    return raw;
  }
  function commit(page,params,mode) {
    if(typeof history==='undefined')return;
    let next=url(page,params);
    if(page==='login'){
      const requested=location.pathname==='/login'?loginTarget():location.pathname+location.search;
      if(requested&&requested!=='/'&&read(requested).page!=='not-found')next+='?next='+encodeURIComponent(requested);
    }
    if(lastURL===null){index=Number(history.state?.miyarIndex)||0;mode='replace';}
    if(mode==='none'){index=Number(history.state?.miyarIndex)||0;lastURL=location.pathname+location.search;return;}
    if(next!==location.pathname+location.search && mode!=='replace') {index++;history.pushState({miyarIndex:index},'',next);}
    else history.replaceState({miyarIndex:index},'',next);
    lastURL=next;
  }
  function initial(){const next=location.pathname==='/login'?loginTarget():null;return read(next || (location.pathname==='/login'?'/':location.pathname+location.search));}
  window.addEventListener('popstate',event=>{
    if(restoring){restoring=false;return;}
    const nextIndex=Number(event.state?.miyarIndex);
    if(typeof hasUnsavedWork==='function' && hasUnsavedWork() && !confirm('لديك تعديلات لم تُحفظ. هل تريد المغادرة دون حفظ؟')) {
      if(Number.isFinite(nextIndex)&&nextIndex!==index){restoring=true;history.go(index-nextIndex);}
      else history.pushState({miyarIndex:index},'',lastURL||'/');
      return;
    }
    const route=read(location.pathname+location.search);
    navigate(route.page,route.params,{history:'none'});
  });
  return {sections,dept,keyForDept,read,url,normalize,sectionFor,commit,initial};
})();
