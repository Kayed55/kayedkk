'use strict';
window.ReportData = (() => {
  const cache=new Map(),pending=new Map();let epoch=0;
  const todayMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');};
  const supported=page=>['reports','monthly-report'].includes(page);
  function spec(page,params) {
    const p={...params},kind=reportUsesWeeklyDates(p)?(page==='monthly-report'?'cg_summary':'cg'):'summary';
    const dept=Number(p.dept)||(p.reportTab?window.MiyarRoutes?.dept(p.reportTab):null)||null;
    let from=null,to=null;
    if(page==='monthly-report'||p.period==='month'){
      const month=p.month||todayMonth();if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('الشهر غير صالح');
      from=month+'-01';to=month+'-'+new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate();
    } else if(p.period==='year') {const year=Number(p.year)||new Date().getFullYear();from=year+'-01-01';to=year+'-12-31';}
    else if(p.period==='custom'){from=p.from||null;to=p.to||null;}
    if(from&&to&&from>to)throw Error('تاريخ البداية يجب أن يسبق تاريخ النهاية');
    return {p_department_id:dept,p_kind:kind,p_from:from,p_to:to};
  }
  const session=()=>window.getSessionToken?.();
  const key=(page,p)=>JSON.stringify([session(),epoch,spec(page,p)]);
  function get(page,p,stale=false){try{const hit=cache.get(key(page,p));return hit&&(stale||Date.now()-hit.at<60000)?hit.data:null;}catch{return null;}}
  async function load(page,p,force=false){
    const token=session(),version=epoch,k=key(page,p);if(!token)throw Error('انتهت الجلسة');
    if(!force&&get(page,p))return true;
    if(pending.has(k))return pending.get(k);
    const job=(async()=>{
      const {data,error}=await window.sb.rpc('read_report_data',{p_token:token,...spec(page,p)});
      if(error)throw Error(error.message);
      if(!data||!Array.isArray(data.rows)||!Array.isArray(data.months)||!Array.isArray(data.groups))throw Error('استجابة التقرير غير مكتملة');
      if(session()!==token||version!==epoch)return false;
      cache.set(k,{at:Date.now(),data});while(cache.size>16)cache.delete(cache.keys().next().value);return true;
    })();pending.set(k,job);
    try{return await job;}finally{if(pending.get(k)===job)pending.delete(k);}
  }
  function invalidate(){epoch++;cache.clear();}
  return {supported,spec,get,load,invalidate,todayMonth};
})();

function reportUsesWeeklyDates(params) {
  return (params.section||params.reportTab||window.MiyarRoutes?.keyForDept?.(params.dept))==='cg';
}
function normalizeReportEmployee(params) {
  const p={...params},dept=Number(p.dept)||(p.reportTab?window.MiyarRoutes?.dept(p.reportTab):null)||null;
  if(p.emp&&!reportEmployees(dept,{sup:p.sup}).some(e=>e.id===Number(p.emp)))delete p.emp;
  return p;
}
function reportSupervisor(employee) {
  const supervisor=employee.supervisor_id!=null?DB.getUser(Number(employee.supervisor_id)):null;
  return {key:employee.supervisor_id!=null?String(employee.supervisor_id):(employee.supervisor_name||''),name:supervisor?.full_name||employee.supervisor_name||'بدون مشرف'};
}
function reportEmployees(dept,params={}) {
  return DB.getUsers({role:'employee'}).filter(e=>(!dept||e.department_id===Number(dept))&&
    (currentUser.role!=='supervisor'||e.supervisor_id===currentUser.id)&&
    (!params.sup||reportSupervisor(e).key===String(params.sup)||reportSupervisor(e).name===String(params.sup))&&
    (!params.emp||e.id===Number(params.emp))&&
    (!params.qname||String(e.full_name||'').toLowerCase().includes(String(params.qname).trim().toLowerCase()))&&
    (!params.qnum||String(e.employee_number||'').toLowerCase().includes(String(params.qnum).trim().toLowerCase()))&&
    (!params.qsup||reportSupervisor(e).name.toLowerCase().includes(String(params.qsup).trim().toLowerCase())));
}
function reportEmployeeRows(page,params) {
  const dept=Number(params.dept)||(params.reportTab?window.MiyarRoutes?.dept(params.reportTab):null)||null;
  const employees=reportEmployees(dept,params),snapshot=window.ReportData.get(page,params,true);
  const summaries=new Map((snapshot?.rows||[]).map(r=>[r.employee_id,r]));
  if(!snapshot){
    const spec=ReportData.spec(page,params),ids=new Set(employees.map(e=>e.id));
    evaluationSummaries().forEach(e=>{const weekly=spec.p_kind!=='summary',day=String((weekly?e.week_start||e.evaluation_date:e.evaluation_date)||'').slice(0,10);if((weekly&&e.template_type!=='pdf_based_weekly')||!ids.has(e.employee_id)||(spec.p_from&&day<spec.p_from)||(spec.p_to&&day>spec.p_to))return;
      let r=summaries.get(e.employee_id);if(!r){r={count:0,sum:0,high:0,low:100};summaries.set(e.employee_id,r);}r.count++;r.sum+=Number(e.percentage);r.high=Math.max(r.high,Number(e.percentage));r.low=Math.min(r.low,Number(e.percentage));r.avg=Math.round(r.sum/r.count*10)/10;});
  }
  return employees.map(e=>{const r=summaries.get(e.id)||{},sup=reportSupervisor(e);return {id:e.id,employee_number:e.employee_number||'-',name:e.full_name,job_title:e.job_title||'',position:e.job_title||e.position||'-',department:e.department||'-',supervisor:sup.name,supervisorKey:sup.key,count:Number(r.count)||0,avg:r.avg==null?0:Number(r.avg),high:r.high==null?0:Number(r.high),low:r.low==null?0:Number(r.low)};});
}
function reportSupervisorRows(employees) {
  const map=new Map();
  employees.forEach(e=>{const k=e.supervisorKey??e.supervisor;let s=map.get(k);if(!s){s={name:e.supervisor||'بدون مشرف',employees:0,evaluated:0,count:0,sum:0};map.set(k,s);}s.employees++;s.count+=e.count;if(e.count){s.evaluated++;s.sum+=e.avg;}});
  return [...map.values()].map(s=>({...s,avg:s.evaluated?Math.round(s.sum/s.evaluated*10)/10:null,coverage:s.employees?Math.round(s.evaluated/s.employees*1000)/10:0})).sort((a,b)=>(b.avg??-1)-(a.avg??-1));
}
function reportSupervisorTable(employees) {
  const rows=reportSupervisorRows(employees);
  return `<div class="card" id="supervisor-report"><div class="card-header"><div><div class="card-title">نسب المشرفين — أداء الفريق</div><div class="page-subtitle">متوسط أداء الفريق = متوسط نتائج الموظفين الذين جرى تقييمهم. التغطية = نسبة الموظفين الذين لديهم تقييم خلال الفترة.</div></div></div><div style="overflow-x:auto"><table class="table"><thead><tr><th>المشرف</th><th>موظفو الفريق</th><th>المقيّمون</th><th>التقييمات</th><th>متوسط أداء الفريق</th><th>تغطية التقييم</th></tr></thead><tbody>${rows.map(s=>`<tr><td>${Utils.escape(s.name)}</td><td>${s.employees}</td><td>${s.evaluated}</td><td>${s.count}</td><td>${s.avg==null?'لا توجد تقييمات':s.avg+'%'}</td><td>${s.coverage}%</td></tr>`).join('')||'<tr><td colspan="6">لا توجد بيانات ضمن الفلاتر المحددة</td></tr>'}</tbody></table></div></div>`;
}
function reportSupervisorExportRows(employees){return reportSupervisorRows(employees).map(s=>({'المشرف':s.name,'موظفو الفريق':s.employees,'المقيّمون':s.evaluated,'عدد التقييمات':s.count,'متوسط أداء الفريق %':s.avg??'','تغطية التقييم %':s.coverage}));}

function reportMonthsFor(page,params){
  const snapshot=window.ReportData.get(page,params,true);
  const months=snapshot?.months||evaluationSummaries().map(e=>String(e.evaluation_date||'').slice(0,7));
  return [...new Set([...months,ReportData.todayMonth(),params.month].filter(m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m||'')))].sort().reverse();
}
function reportSupervisorOptions(dept,selected){
  const choices=new Map();reportEmployees(dept).forEach(e=>{const s=reportSupervisor(e);if(s.key)choices.set(s.key,s.name);});
  return [...choices].sort((a,b)=>a[1].localeCompare(b[1],'ar')).map(([id,name])=>`<option value="${Utils.escape(id)}" ${String(selected)===id||selected===name?'selected':''}>${Utils.escape(name)}</option>`).join('');
}
function reportPeriodLabel(params){
  if(params.period==='month')return arabicMonthName(params.month||ReportData.todayMonth());
  if(params.period==='year')return 'سنة '+(params.year||new Date().getFullYear());
  if(params.period==='custom')return (params.from||'البداية')+' — '+(params.to||'اليوم');
  return 'كل البيانات';
}
