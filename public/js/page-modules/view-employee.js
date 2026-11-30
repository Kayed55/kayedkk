'use strict';
function renderViewEmployee(id) {
const emp = DB.getUser(id);
if (!emp) return '<div class="alert alert-danger">الموظف غير موجود</div>';
const evals = evaluationSummaries().filter(e=>e.employee_id===id).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
const avg = evals.length ? Math.round(evals.reduce((sum,e)=>sum+Number(e.percentage||0),0)/evals.length*10)/10 : 0;

const rows = evals.map(e => {
const evr = DB.getUser(e.evaluator_id);
return `<tr style="cursor:pointer" data-nav-eval="${e.id}">
<td>#${e.id}</td>
<td>${Utils.formatDate(e.evaluation_date)}</td>
<td>${Utils.escape(evr ? evr.full_name : '-')}</td>
<td>${e.total_score}/100</td>
<td>${Utils.gradeBadge(e.percentage, e.pass_score_snapshot ?? 85)}</td>
</tr>`;
}).join('');

// أخطاء هذا الشهر vs الشهر السابق
const now = new Date();
const thisY = now.getFullYear(), thisM = now.getMonth();
const prevDate = new Date(thisY, thisM-1, 1);
const prevY = prevDate.getFullYear(), prevM = prevDate.getMonth();

const inMonth = (ev, y, m) => { const d = new Date(ev.evaluation_date); return d.getFullYear()===y && d.getMonth()===m; };
const thisMonthEvals = evals.filter(e => inMonth(e, thisY, thisM));
const prevMonthEvals = evals.filter(e => inMonth(e, prevY, prevM));

const collectErrors = (list) => {
const counts = {};
list.forEach(e => {
if (isPositiveObservation(e)) return;
const k = e.observed_issue === 'أخرى' ? (e.observed_issue_other || 'أخرى') : (e.observed_issue || e.call_type);
if (k) counts[k] = (counts[k]||0)+1;
});
return counts;
};
const thisErrors = collectErrors(thisMonthEvals);
const prevErrors = collectErrors(prevMonthEvals);
const thisTotal = Object.values(thisErrors).reduce((a,b)=>a+b, 0);
const prevTotal = Object.values(prevErrors).reduce((a,b)=>a+b, 0);
const sortedErrors = Object.entries(thisErrors).sort((a,b)=>b[1]-a[1]);

// إجراءات المشرف
const supActions = thisMonthEvals.filter(e => e.supervisor_action).map(e => ({
eval_id: e.id, action: e.supervisor_action === 'أخرى' ? (e.supervisor_action_other||'أخرى') : e.supervisor_action,
notes: e.supervisor_notes, by: e.supervisor_action_by_name, at: e.supervisor_action_at,
percentage: e.percentage
}));

// نسبة التحسن مقارنة بالشهر السابق
const thisAvg = thisMonthEvals.length ? Math.round(thisMonthEvals.reduce((s,x)=>s+x.percentage,0)/thisMonthEvals.length*10)/10 : 0;
const prevAvg = prevMonthEvals.length ? Math.round(prevMonthEvals.reduce((s,x)=>s+x.percentage,0)/prevMonthEvals.length*10)/10 : 0;
const change = thisAvg - prevAvg;

const errorsRows = sortedErrors.map(([k, count], i) => {
const pct = thisTotal ? Math.round((count/thisTotal)*100*10)/10 : 0;
const prevCount = prevErrors[k] || 0;
const diff = count - prevCount;
return `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:${i<3?(i===0?'#ef4444':i===1?'#f59e0b':'#06b6d4'):'#e2e8f0'};color:white;font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(k)}</strong></td>
<td style="text-align:center"><span class="badge badge-warning">${count}</span></td>
<td style="text-align:center">${pct}%</td>
<td style="text-align:center">${prevCount > 0 ? (diff > 0 ? `<span style="color:var(--danger)">▲ +${diff}</span>` : diff < 0 ? `<span style="color:var(--success)">▼ ${diff}</span>` : '<span style="color:var(--muted)">— ثابت</span>') : '<span style="color:var(--info)">جديد</span>'}</td>
</tr>`;
}).join('');

const supActionsHTML = supActions.length ? supActions.map(a => `<tr>
<td><strong>#${a.eval_id}</strong> (${a.percentage}%)</td>
<td><strong style="color:#0E1A33">${Utils.escape(a.action)}</strong></td>
<td>${Utils.escape(a.by||'-')}</td>
<td>${Utils.formatDateTime(a.at)}</td>
<td style="max-width:280px">${Utils.escape((a.notes||'').slice(0,120))}${(a.notes||'').length>120?'...':''}</td>
</tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:14px;color:var(--muted)">لا توجد إجراءات مشرف هذا الشهر</td></tr>';

return `
<div class="page-header">
<div><div class="page-title">${Utils.escape(emp.full_name)}</div><div class="page-subtitle">المسمى: ${empRoleDisplay(emp)} | القسم: ${(() => { const d=(window._departments||[]).find(x=>x.id===emp.department_id); return d?Utils.escape(d.name):Utils.escape(emp.department||'—'); })()} | المشرف: ${Utils.escape(emp.supervisor_name||'-')}${(['admin','quality_officer','supervisor'].includes(currentUser.role) && isMahzamDept(emp.department_id)) ? ' | النموذج المُسنَد: '+Utils.escape((()=>{ const t=_tplById(emp.template_id); return t ? (t.name||t.job_role||'النموذج الافتراضي') : 'النموذج الافتراضي'; })()) : ''}</div></div>
<button class="btn btn-secondary" data-nav="employees">← رجوع</button>
</div>
<div class="stats-grid">
<div class="stat-card"><div class="stat-icon" style="background:var(--primary)">📋</div><div class="stat-value">${evals.length}</div><div class="stat-label">إجمالي التقييمات</div></div>
<div class="stat-card"><div class="stat-icon" style="background:var(--success)">⭐</div><div class="stat-value">${avg}%</div><div class="stat-label">متوسط الأداء العام</div></div>
<div class="stat-card"><div class="stat-icon" style="background:var(--info)">📅</div><div class="stat-value">${thisAvg}%</div><div class="stat-label">متوسط الشهر الحالي</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,${change>=0?'#10b981':'#ef4444'},${change>=0?'#059669':'#dc2626'});color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">${change>=0?'📈':'📉'}</div><div class="stat-value" style="color:white">${change>=0?'+':''}${change.toFixed(1)}%</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مقارنة بالشهر السابق</div></div>
</div>

<div class="card" style="margin-bottom:20px;border-right:4px solid #ef4444">
<div class="card-header" style="background:linear-gradient(to left,#fee2e2,transparent)"><div class="card-title">❌ أكثر الأخطاء تكراراً هذا الشهر</div></div>
<div style="padding:14px;background:#fff7ed;font-size:13px;color:var(--muted)">
الشهر الحالي: <strong>${thisTotal}</strong> خطأ في <strong>${thisMonthEvals.length}</strong> تقييم | الشهر السابق: <strong>${prevTotal}</strong> خطأ في <strong>${prevMonthEvals.length}</strong> تقييم
</div>
<table class="table">
<thead><tr><th>الترتيب</th><th>الملاحظة</th><th style="text-align:center">التكرار</th><th style="text-align:center">النسبة</th><th style="text-align:center">مقارنة بالشهر السابق</th></tr></thead>
<tbody>${errorsRows || '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">لا توجد أخطاء مرصودة هذا الشهر</td></tr>'}</tbody>
</table>
</div>

<div class="card" style="margin-bottom:20px;border-right:4px solid #1D5BD8">
<div class="card-header" style="background:linear-gradient(to left,#ede9fe,transparent)"><div class="card-title">👨‍💼 إجراءات المشرف لمعالجة الأخطاء (${supActions.length})</div></div>
<table class="table">
<thead><tr><th>التقييم</th><th>الإجراء</th><th>المشرف</th><th>التاريخ</th><th>الملاحظات</th></tr></thead>
<tbody>${supActionsHTML}</tbody>
</table>
</div>

<div class="card">
<div class="card-header"><div class="card-title">📋 سجل التقييمات (${evals.length})</div></div>
<table class="table">
<thead><tr><th>#</th><th>التاريخ</th><th>المقيِّم</th><th>الدرجة</th><th>التقدير</th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" style="text-align:center;padding:20px">لا توجد تقييمات</td></tr>'}</tbody>
</table>
</div>`;
}
