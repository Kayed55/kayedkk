/* The list reads one server page. Partial rows never enter the complete report cache. */
'use strict';
window.EvaluationList = (() => {
  const cache=new Map(), pending=new Map(), size=10;
  let revision=0, searchTimer=null, rows=[], exporting=false;
  const token=()=>window.getSessionToken?.();
  const generation=()=>window.SupabaseSync?._appliedSeq || 0;
  function query() {return {dept:Number(currentParams.dept)||null,q:String(currentParams.q||'').slice(0,200),page:Math.max(1,Number(currentParams.page)||1)};}
  async function read({dept=null,q='',offset=0,limit=size,ids=null}={}) {
    const session=token();if(!session)throw Error('انتهت الجلسة');
    const {data,error}=await window.sb.rpc('read_evaluation_list',{p_token:session,p_department_id:dept,p_search:q,p_offset:offset,p_limit:limit,p_ids:ids});
    if(error)throw Error(error.message);
    if(token()!==session)throw Error('انتهت الجلسة');
    if(!data || !Array.isArray(data.rows) || !Number.isSafeInteger(data.total) || data.total<0)throw Error('استجابة قائمة التقييمات غير مكتملة');
    return data;
  }
  function title(total) {
    const department=(window._departments||[]).find(d=>d.id===query().dept);
    return (department?'تقييمات '+department.name:'التقييمات')+(total==null?'':' ('+total+')');
  }
  function render() {
    const {dept,q}=query(); rows=[];
    const options=(window._departments||[]).filter(d=>d.is_active).map(d=>`<option value="${d.id}">${Utils.escape(d.name)}</option>`).join('');
    return `<div class="page-header"><div><div class="page-title" id="eval-list-title">${Utils.escape(title())}</div><div class="page-subtitle">سجل التقييمات</div></div><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-success" id="exp-xlsx">📊 Excel</button><button class="btn btn-danger" id="exp-pdf">📄 PDF</button>${Perms.can('create_evaluation')?pageLink('new-evaluation',dept?{dept}:{},'تقييم جديد','btn btn-primary'):''}</div></div>
    <div class="card"><div style="padding:14px;display:flex;gap:10px;flex-wrap:wrap"><input type="search" id="eval-search" class="form-control" placeholder="🔍 ابحث في التقييمات..." aria-label="البحث في التقييمات" maxlength="200" value="${Utils.escape(q)}" style="flex:1;min-width:180px">${!dept&&currentUser.role!=='employee'?`<select class="form-control" id="eval-dept-filter" aria-label="القسم" style="max-width:220px"><option value="">جميع الأقسام</option>${options}</select>`:''}</div><div id="eval-list-status" role="status" style="padding:0 14px"></div><div style="overflow-x:auto"><table class="table" id="eval-table"><thead><tr><th>#</th><th>الموظف</th><th>المسمى الوظيفي</th><th>القسم</th><th>التاريخ</th><th>المقيِّم</th><th>الدرجة</th><th>التقدير</th><th>إجراءات</th></tr></thead><tbody><tr><td colspan="9">جارٍ تحميل التقييمات…</td></tr></tbody></table></div><div id="eval-pagination"></div></div>`;
  }
  function current(seq,host,session) {return seq===revision && host.isConnected && currentPage==='evaluations' && session===token();}
  function paint(data) {
    rows=data.rows;
    document.getElementById('eval-list-title').textContent=title(data.total);
    document.querySelector('#eval-table tbody').innerHTML=rows.length?rows.map(evalRowHTML).join(''):'<tr><td colspan="9" style="padding:20px;text-align:center">لا توجد نتائج مطابقة</td></tr>';
    renderPagination(document.getElementById('eval-pagination'),{page:query().page,total:data.total,size,onChange:n=>{currentParams={...currentParams,page:n};MiyarRoutes.commit('evaluations',currentParams);load();}});
  }
  async function load(force=false) {
    const host=document.getElementById('eval-list-status');if(!host)return;
    const seq=++revision,session=token(),version=generation(),q=query();
    const key=JSON.stringify([session,version,q]);
    const cached=cache.get(key);
    if(!force&&cached&&Date.now()-cached.at<60000){paint(cached.data);host.textContent='';return;}
    host.textContent='جارٍ تحميل التقييمات…';
    try {
      let job=pending.get(key);
      if(!job){job=read({dept:q.dept,q:q.q,offset:(q.page-1)*size});pending.set(key,job);job.finally(()=>{if(pending.get(key)===job)pending.delete(key);}).catch(()=>{});}
      const data=await job;
      if(!current(seq,host,session))return;
      if(version!==generation())return load(true);
      if(q.page>1&&!data.rows.length){currentParams={...currentParams,page:Math.max(1,Math.ceil(data.total/size))};MiyarRoutes.commit('evaluations',currentParams,'replace');return load();}
      cache.set(key,{data,at:Date.now()});while(cache.size>24)cache.delete(cache.keys().next().value);
      paint(data);host.textContent='';
    } catch(error) {
      if(!current(seq,host,session))return;
      if(typeof handleSessionError==='function' && handleSessionError(error.message))return;
      host.innerHTML='<div class="alert alert-danger">تعذّر تحميل التقييمات. <button class="btn btn-secondary btn-sm" id="eval-list-retry">إعادة المحاولة</button></div>';
      if(!rows.length)document.querySelector('#eval-table tbody').innerHTML='<tr><td colspan="9">لم تُحمّل البيانات بعد.</td></tr>';
      document.getElementById('eval-list-retry').onclick=()=>load(true);
    }
  }
  function attach() {
    load();
    const input=document.getElementById('eval-search');
    input.addEventListener('input',()=>{
      ++revision;clearTimeout(searchTimer);
      searchTimer=setTimeout(()=>{if(!input.isConnected)return;currentParams={...currentParams,q:input.value.trim(),page:1};MiyarRoutes.commit('evaluations',currentParams,'replace');rows=[];document.querySelector('#eval-table tbody').innerHTML='';load();},250);
    });
    const dept=document.getElementById('eval-dept-filter');
    if(dept)dept.onchange=()=>navigateToSection('evaluations',dept.value?{dept:Number(dept.value)}:{});
    document.querySelector('#eval-table tbody').onclick=async event=>{
      const del=event.target.closest('[data-del-eval]');if(del){await handleDeleteEval(del,'evaluations',currentParams);return;}
      const edit=event.target.closest('[data-edit-eval]'),view=event.target.closest('[data-nav-eval]');
      if(edit||view)navigateToSection(edit?'edit-evaluation':'view-evaluation',{id:Number(edit?edit.dataset.editEval:view.dataset.navEval),section:currentParams.section});
    };
    document.getElementById('exp-xlsx').onclick=()=>exportAll('xlsx');
    document.getElementById('exp-pdf').onclick=()=>exportAll('pdf');
  }
  async function allRows(params) {
    let all=[],total=null;
    for(let offset=0;offset<100000;offset+=1000){
      const data=await read({...params,offset,limit:1000});
      if(total!=null && total!==data.total)throw Error('تغيّرت البيانات أثناء تجهيز التقرير. أعد المحاولة.');
      total=data.total;all.push(...data.rows);
      if(all.length===total){if(new Set(all.map(e=>e.id)).size!==total)throw Error('تغيّرت البيانات أثناء التصدير');return all;}
      if(!data.rows.length||all.length>total)throw Error('تعذّر تحميل التقرير كاملًا');
    }
    throw Error('التقرير كبير جدًا؛ حدد البحث لتقليل النتائج');
  }
  async function exportAll(kind) {
    if(exporting)return;exporting=true;
    const route=_routeVersion,host=document.getElementById('eval-list-status');
    if(host)host.textContent='جارٍ تجهيز جميع نتائج التقرير…';
    try {const data=await allRows(query());if(route!==_routeVersion)return;await (kind==='xlsx'?window.exportListXLSX(data):window.exportListPDF(data));}
    catch(error){Toast.error(error.message||'تعذّر التصدير');}
    finally{exporting=false;if(host?.isConnected)host.textContent='';}
  }
  async function byIds(ids) {
    const unique=[...new Set(ids.filter(Number.isSafeInteger))],all=[];
    for(let i=0;i<unique.length;i+=1000)all.push(...await allRows({ids:unique.slice(i,i+1000)}));
    return all;
  }
  return {render,attach,load,read,allRows,byIds,get rows(){return rows;}};
})();
