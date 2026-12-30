'use strict';
window.ReportData = (() => {
  const cache=new Map(),pending=new Map();let epoch=0;
  const todayMonth=()=>new Date(Date.now()+10800000).toISOString().slice(0,7);
  const supported=page=>['reports','monthly-report'].includes(page);
  function spec(page,params) {
    const p={...params},kind=reportUsesWeeklyDates(p)?(page==='monthly-report'?'cg_summary':'cg'):'summary';
    const dept=Number(p.dept)||(p.reportTab?window.MiyarRoutes?.dept(p.reportTab):null)||null;
    let from=null,to=null;
    if(page==='monthly-report'||p.period==='month'){
      const month=p.month||todayMonth();if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('الشهر غير صالح');
      from=month+'-01';to=month+'-'+new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate();
    } else if(['current','previous','last3','last6'].includes(p.period)){
      const now=new Date(Date.now()+10800000), year=now.getUTCFullYear(), m=now.getUTCMonth();
      const start={current:0,previous:1,last3:2,last6:5}[p.period];
      from=new Date(Date.UTC(year,m-start,1)).toISOString().slice(0,10);
      to=(p.period==='previous'?new Date(Date.UTC(year,m,0)):now).toISOString().slice(0,10);
    } else if(p.period==='year') {const year=Number(p.year)||Number(todayMonth().slice(0,4));from=year+'-01-01';to=year+'-12-31';}
    else if(p.period==='custom'){from=p.from||null;to=p.to||null;}
    if([from,to].some(x=>x&&(!/^\d{4}-\d{2}-\d{2}$/.test(x)||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x)))throw Error('حدّد تاريخًا صالحًا');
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
  if(p.emp&&!reportEmployees(dept,{sup:p.sup,unit:p.unit}).some(e=>e.id===Number(p.emp)))delete p.emp;
  return p;
}
function reportSupervisor(employee) {
  const supervisor=employee.supervisor_id!=null?DB.getUser(Number(employee.supervisor_id)):null;
  return {key:employee.supervisor_id!=null?String(employee.supervisor_id):(employee.supervisor_name||''),name:supervisor?.full_name||employee.supervisor_name||'بدون مشرف'};
}
function reportEmployees(dept,params={}) {
  return DB.getUsers({role:'employee'}).filter(e=>(!dept||e.department_id===Number(dept))&&
    (currentUser.role!=='supervisor'||e.supervisor_id===currentUser.id)&&
    (!params.unit||reportUnit(e)===params.unit)&&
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
function reportSupervisorOptions(dept,selected,unit){
  const choices=new Map();reportEmployees(dept,{unit}).forEach(e=>{const s=reportSupervisor(e);if(s.key)choices.set(s.key,s.name);});
  return [...choices].sort((a,b)=>a[1].localeCompare(b[1],'ar')).map(([id,name])=>`<option value="${Utils.escape(id)}" ${String(selected)===id||selected===name?'selected':''}>${Utils.escape(name)}</option>`).join('');
}
function reportPeriodLabel(params){
  if(['current','previous','last3','last6'].includes(params.period)){
    const {p_from,p_to}=ReportData.spec('reports',params);
    return reportPeriods[params.period]+' ('+p_from+' — '+p_to+')';
  }
  if(params.period==='month')return arabicMonthName(params.month||ReportData.todayMonth());
  if(params.period==='year')return 'سنة '+(Number(params.year)||ReportData.todayMonth().slice(0,4));
  if(params.period==='custom'){const {p_from,p_to}=ReportData.spec('reports',params);return (p_from||'البداية')+' — '+(p_to||'اليوم');}
  return 'كل البيانات';
}

const reportPeriods={all:'كل البيانات',current:'الشهر الحالي',previous:'الشهر السابق',last3:'آخر ٣ أشهر',last6:'آخر ٦ أشهر',year:'السنة كاملة',month:'شهر محدد',custom:'من تاريخ إلى تاريخ'};
function reportUnit(e){return String(e.department||'').trim()||'غير محدد';}
function changeReportCompany(reportTab){
  const {period,year,month,from,to}=currentParams;
  navigate('reports',{reportTab,period,year,month,from,to});
}
function reportFiltersHTML(dept,p){
  const period=p.period||'all',month=p.month||ReportData.todayMonth(),year=Number(p.year)||Number(ReportData.todayMonth().slice(0,4));
  const options=(pairs,selected)=>pairs.map(([key,text])=>`<option value="${Utils.escape(String(key))}" ${String(selected)===String(key)?'selected':''}>${Utils.escape(text)}</option>`).join('');
  const all='<option value="">الكل</option>';
  const field=(id,label,values,type='select',show=true)=>`<div class="form-group" style="margin:0;${show?'':'display:none'}" id="rep-${id}-wrap">
    <label class="form-label" for="rep-${id}">${label}</label>
    ${type==='select'?`<select class="form-control rep-filter" id="rep-${id}">${values}</select>`:
    `<input type="date" class="form-control rep-filter" id="rep-${id}" value="${Utils.escape(values||'')}">`}</div>`;
  const months=reportMonthsFor('reports',p);
  const years=[...new Set([year,Number(ReportData.todayMonth().slice(0,4))-1,...months.map(m=>Number(m.slice(0,4)))])].sort((a,b)=>b-a);
  const units=[...new Set(reportEmployees(dept).map(reportUnit))].sort();
  const people=reportEmployees(dept,{sup:p.sup,unit:p.unit}).map(e=>[e.id,e.full_name+(e.employee_number?' · '+e.employee_number:'')]);
  return `<div class="card" style="margin-bottom:20px"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:12px;align-items:end;padding:16px">
    ${field('period','الفترة الزمنية',options(Object.entries(reportPeriods),period))}
    ${field('year','السنة',options(years.map(y=>[y,String(y)]),year),'select',period==='year')}
    ${field('month','الشهر',options(months.map(m=>[m,arabicMonthName(m)]),month),'select',period==='month')}
    ${field('from','من تاريخ',p.from,'date',period==='custom')}
    ${field('to','إلى تاريخ',p.to,'date',period==='custom')}
    ${field('unit','القسم',all+options(units.map(u=>[u,u]),p.unit))}
    ${field('sup','المشرف',all+reportSupervisorOptions(dept,p.sup,p.unit))}
    ${field('emp','الموظف',all+options(people,p.emp))}
    <button class="btn btn-secondary" id="rep-clear">إعادة تعيين</button>
  </div></div>`;
}

function monthlyPerformance(rows,params,employees,weekly=false){
  const {p_from:from,p_to:to}=ReportData.spec('reports',params);
  const allowed=new Set(employees.map(e=>String(e.id))), months=new Map();
  function bucket(month){
    if(!months.has(month))months.set(month,{month,count:0,sum:0,issues:new Map()});
    return months.get(month);
  }
  for(const e of rows){
    if(!allowed.has(String(e.employee_id)))continue;
    // Pre-aggregated server rows already have the exact day boundaries applied.
    const grouped=e.month!=null&&e.n!=null;
    const day=String((weekly?e.week_start||e.evaluation_date:e.evaluation_date)||'').slice(0,10);
    if(!grouped&&(!/^\d{4}-\d\d-\d\d$/.test(day)||(from&&day<from)||(to&&day>to)))continue;
    const value=grouped?e.points:e.percentage, n=grouped?Number(e.n):1;
    if(value==null||!Number.isFinite(+value)||!Number.isSafeInteger(n)||n<1)continue;
    const b=bucket(grouped?e.month:day.slice(0,7));
    b.count+=n;b.sum+=Number(value);
    const hits=new Set();
    if(weekly){
      for(const c of e.template_snapshot?.criteria||[]){
        const score=e.section_scores?.[c.id]??e.items?.[c.id];
        if(score!=null&&Number(score)<Number(c.weight))hits.add(c.name);
      }
    }else{
      const name=String(e.observed_issue==='أخرى'?e.observed_issue_other||'أخرى':e.observed_issue||'').trim();
      if(name&&name!==NO_ISSUE_LABEL)hits.add(name);
    }
    for(const name of hits)if(name)b.issues.set(name,(b.issues.get(name)||0)+n);
  }
  const keys=[...months.keys()].sort();
  const index=m=>m?Number(m.slice(0,4))*12+Number(m.slice(5,7))-1:NaN;
  const start=index(from||keys[0]),end=index(to||keys.at(-1));
  if(end-start<600)for(let i=start;i<=end;i++)bucket(Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0'));
  let previous=null;
  return [...months.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(b=>{
    const avg=b.count?Math.round(b.sum*10/b.count)/10:null;
    const repeated=[...b.issues].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ar'));
    const improvement=previous?.avg!=null&&avg!=null&&index(b.month)-index(previous.month)===1?Math.round((avg-previous.avg)*10)/10:null;
    previous={month:b.month,avg};
    return {month:b.month,count:b.count,avg,repeated,errors:repeated.reduce((a,x)=>a+x[1],0),improvement};
  });
}

function trendModel(weekly){
  const dept=weekly?cgDeptId():_reportDeptId(),p={...currentParams,dept},snapshot=ReportData.get('reports',p,true);
  const people=reportEmployees(dept,p),emp=people[0];
  const rows=snapshot?(weekly?snapshot.groups.flatMap(g=>g.rows.map(e=>({...e,items:g.items,template_snapshot:g.template_snapshot}))):snapshot.monthly):evaluationSummaries();
  const company=(window._departments||[]).find(d=>d.id===dept)?.name||({mahzam:'محزم',azwa:'عزوة',cg:'Creative Gene'})[p.reportTab]||'محزم';
  const {p_from,p_to}=ReportData.spec('reports',p);
  const filters={'الشركة':company,'القسم':p.unit||'الكل','المشرف':p.sup?(emp?reportSupervisor(emp).name:p.sup):'الكل',
    'الموظف':p.emp?(emp?.full_name||'غير متاح'):'الكل','الفترة':reportPeriodLabel(p),'من':p_from||'البداية','إلى':p_to||'اليوم'};
  return {filters,rows:rows?monthlyPerformance(rows,p,people,weekly):null};
}
function appendTrendSheets(wb,weekly){
  const {filters,rows}=trendModel(weekly);
  if(!rows)throw Error('تفاصيل الأشهر غير جاهزة. حدّث التقرير.');
  const sheet=(title,data,widths)=>{
    const ws=XLSX.utils.json_to_sheet(data);
    ws['!cols']=widths.map(wch=>({wch}));
    XLSX.utils.book_append_sheet(wb,ws,title);
  };
  sheet('الفلاتر',[filters],[26,25,28,30,45,17,17]);
  sheet('التطور الشهري',rows.map(r=>({'الشهر':arabicMonthName(r.month),'عدد التقييمات':r.count,'نسبة التقييم %':r.avg??'—','الأخطاء المتكررة':r.errors,'التحسن بالنقاط المئوية':r.improvement??'—'})),[22,20,20,22,28]);
  const issues=rows.flatMap(r=>r.repeated.map(([name,n])=>({'الشهر':arabicMonthName(r.month),'الخطأ':name,'عدد مرات التكرار':n})));
  sheet('الأخطاء المتكررة',issues.length?issues:[{'الخطأ':'لا توجد أخطاء متكررة'}],[22,55,23]);
}

function trendChart(rows){
  if(!rows.some(r=>r.count))return '';
  const max=Math.max(1,...rows.map(r=>r.errors)),width=700,step=(width-80)/rows.length;
  const x=i=>40+(i+.5)*step,y=v=>158-v*1.35;
  let marks='',path='',last=false;
  rows.forEach((r,i)=>{
    const cx=x(i),bar=Math.min(42,step*.45),h=135*r.errors/max;
    marks+=`<rect x="${cx-bar/2}" y="${158-h}" width="${bar}" height="${h}" fill="#f9ae47" rx="3"/>`;
    if(r.avg!=null){
      path+=`${last?'L':'M'}${cx} ${y(r.avg)} `;
      marks+=`<circle cx="${cx}" cy="${y(r.avg)}" r="3.7" stroke="white" stroke-width="1.5" fill="#1d55c6"/>`;
    }
    last=r.avg!=null;
    if(i%Math.ceil(rows.length/10)===0)marks+=`<text x="${cx}" y="181">${r.month}</text>`;
  });
  const grid=[0,50,100].map(v=>`<path d="M40 ${y(v)} H660" stroke="#dbe3ef"/><text x="18" y="${y(v)+4}" fill="#1d55c6">${v}%</text>`).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="700" height="196" font-family="Arial,sans-serif" font-size="12" fill="#455675" text-anchor="middle">${grid}<text x="682" y="27" fill="#995600">${max}</text><text x="682" y="162">0</text><path d="${path}" stroke="#1d55c6" fill="none" stroke-width="2.5"/>${marks}</svg>`;
  return `<div style="text-align:center;margin-top:12px"><strong style="color:#1d55c6">خط نسبة التقييم</strong> · <strong style="color:#955304">أعمدة تكرار الأخطاء</strong></div>
    <div style="overflow-x:auto"><img alt="تطور نسبة التقييم وتكرار الأخطاء بحسب الشهر" style="display:block;width:100%;min-width:540px;max-width:960px;margin:auto" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}"></div>`;
}
function reportTrendHTML(weekly,print=false){
  const {filters,rows}=trendModel(weekly);
  if(!rows)return '<div class="alert alert-warning">لم تكتمل بيانات الأشهر. حدّث التقرير قبل التصدير.</div>';
  const summary=Object.entries(filters).slice(0,5).map(([k,v])=>k+' '+Utils.escape(String(v))).join(' · ');
  const content=rows.map(r=>{
    const diff=r.improvement==null?'—':(r.improvement>0?'+':'')+r.improvement+'%';
    const details=r.repeated.map(([n,c])=>`<div>${Utils.escape(n)} × ${c}</div>`).join('');
    return `<tr><td>${arabicMonthName(r.month)}</td><td>${r.count}</td><td><strong>${r.avg==null?'—':r.avg+'%'}</strong></td>
      <td>${r.errors}${details?(print?details:`<details><summary style="cursor:pointer;color:#1d55c6">تفاصيل الأخطاء</summary>${details}</details>`):''}</td>
      <td style="color:${r.improvement>0?'#047857':r.improvement<0?'#b42318':'inherit'}"><bdi dir="ltr">${diff}</bdi></td></tr>`;
  }).join('');
  return `<section class="card" id="monthly-performance" style="margin-bottom:20px;padding:16px">
    <div class="card-title">تطور الأداء الشهري</div><p class="page-subtitle">${summary}</p>
    ${trendChart(rows)}
    <div style="overflow-x:auto"><table class="table" style="width:100%"><thead><tr><th>الشهر</th><th>عدد التقييمات</th><th>نسبة التقييم</th><th>الأخطاء المتكررة</th><th>نسبة التحسن</th></tr></thead>
    <tbody>${content||'<tr><td colspan="5">لا توجد تقييمات ضمن الفترة</td></tr>'}</tbody></table></div>
    <p class="page-subtitle" style="margin-top:10px">التحسن هو فرق المتوسط عن الشهر السابق بالنقاط المئوية. تظهر الشرطة عند غياب أحد المتوسطين. ${weekly?'يُحسب نقص درجة المعيار حسب شهر بداية الأسبوع.':'تُحسب الملاحظة مرة لكل تقييم.'} يعرض العدد مجموع مرات ظهور الأخطاء التي تكررت مرتين فأكثر في الشهر.</p></section>`;
}
