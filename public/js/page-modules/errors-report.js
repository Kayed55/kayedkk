'use strict';
function renderErrorsReport() {
// ★ Bug#113: قائمة القسم (er-dept) تُبنى من window._departments — لو لم تُحمَّل بعد تظهر «الكل» فقط. حمّلها ثم أعِد الرسم.
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'errors-report') navigate('errors-report', currentParams); });
const months = getMonthOptions();
const now = new Date();
const currentMonth = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
// ★ عزل القسم = currentParams.dept (رقمي) يُطبَّق داخل getErrorsReportData عبر _reportDeptId.
//   فلتر القائمة أدناه اسم قسم نصّي منفصل (deptName) — لا يُخلط بالمعرّف الرقمي وإلّا انهار العزل.
const filterDept = currentParams.deptName || '';
const filterSup = currentParams.sup || '';

const monthOpts = months.map(m => `<option value="${m}" ${m===currentMonth?'selected':''}>${arabicMonthName(m)}</option>`).join('');

// ★ Bug#112: قائمة القسم تُبنى من departments (is_visible_in_ui) لا من أقسام الموظفين الموجودين —
//   وإلّا لا يظهر قسم بلا موظفين (عزوة). يظهر تلقائياً أي قسم مستقبلي. (نفس نمط qr-dept في تقرير الجودة)
const deptOpts = (window._departments||[]).filter(d => d.is_visible_in_ui !== false && d.code)
.map(d => `<option value="${Utils.escape(d.name)}" ${d.name===filterDept?'selected':''}>${Utils.escape(d.name)}</option>`).join('');

const supSet = new Set();
DB.getUsers({role:'employee'}).forEach(u => { if (u.supervisor_name && u.supervisor_name !== '-') supSet.add(u.supervisor_name); });
const supOpts = Array.from(supSet).map(s => `<option value="${s}" ${s===filterSup?'selected':''}>${s}</option>`).join('');

const data = getErrorsReportData(currentMonth, { department: filterDept, supervisor: filterSup });

// Compare with previous month
const prev = new Date(parseInt(currentMonth.split('-')[0]), parseInt(currentMonth.split('-')[1])-2, 1);
const prevKey = `${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,'0')}`;
const prevData = getErrorsReportData(prevKey, { department: filterDept, supervisor: filterSup });

const rows = data.sorted.map(([obs, count], i) => {
const pct = data.total ? Math.round((count/data.total)*100*10)/10 : 0;
const prevCount = prevData.obsCounts[obs] || 0;
const diff = count - prevCount;
const diffHTML = prevCount > 0 ?
(diff > 0 ? `<span style="color:var(--danger)">▲ +${diff}</span>` :
diff < 0 ? `<span style="color:var(--success)">▼ ${diff}</span>` :
`<span style="color:var(--muted)">— ثابت</span>`)
: '<span style="color:var(--info)">جديد</span>';
return `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:${i<3?(i===0?'#ef4444':i===1?'#f59e0b':'#06b6d4'):'#e2e8f0'};color:white;font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(obs)}</strong></td>
<td style="text-align:center"><span class="badge badge-info" style="font-size:14px;padding:6px 12px">${count}</span></td>
<td style="text-align:center"><strong>${pct}%</strong></td>
<td style="text-align:center">
<div style="display:flex;align-items:center;gap:8px;justify-content:center">
<div style="width:120px;background:#e2e8f0;border-radius:4px;height:10px;overflow:hidden">
<div style="width:${pct}%;height:100%;background:linear-gradient(to left,#ef4444,#f59e0b)"></div>
</div>
</div>
</td>
<td style="text-align:center">${diffHTML} <small style="color:var(--muted)">(الشهر السابق: ${prevCount})</small></td>
</tr>`;
}).join('');

const totalEmps = DB.getUsers({role:'employee'}).filter(e => {
if (filterDept && e.department !== filterDept) return false;
if (filterSup && e.supervisor_name !== filterSup) return false;
return true;
}).length;

return `
<div class="page-header">
<div><div class="page-title">❌ تقرير الأخطاء المتكررة - ${arabicMonthName(currentMonth)}</div><div class="page-subtitle">أكثر الملاحظات المرصودة تكراراً خلال الشهر</div></div>
<div style="display:flex;gap:8px">
<button class="btn btn-success" id="er-export-xlsx">📊 تصدير Excel</button>
<button class="btn btn-danger" id="er-export-pdf">📄 تصدير PDF</button>
</div>
</div>

<div class="card" style="margin-bottom:20px">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">الشهر</label>
<select class="form-control er-filter" id="er-month">${monthOpts}</select>
</div>
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">الإدارة/القسم</label>
<select class="form-control er-filter" id="er-dept"><option value="">الكل</option>${deptOpts}</select>
</div>
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">المشرف</label>
<select class="form-control er-filter" id="er-sup"><option value="">الكل</option>${supOpts}</select>
</div>
<button class="btn btn-secondary" id="er-clear" style="height:42px;margin-top:20px">🔄 إعادة تعيين</button>
</div>
</div>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">❌</div><div class="stat-value" style="color:white">${data.total}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجمالي الأخطاء</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">✅</div><div class="stat-value" style="color:white">${data.positiveCount||0}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">تقييمات إيجابية</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📋</div><div class="stat-value" style="color:white">${data.evals.length}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">تقييمات الشهر</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🔍</div><div class="stat-value" style="color:white">${data.sorted.length}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">أنواع الأخطاء</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👥</div><div class="stat-value" style="color:white">${totalEmps}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">موظفون مشمولون</div></div>
</div>

<div class="card">
<div class="card-header"><div class="card-title">📊 ترتيب الأخطاء (من الأعلى للأقل)</div></div>
<div class="card-body"><div class="chart-container" style="height:380px"><canvas id="er-chart"></canvas></div></div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">🔝 جدول الأخطاء المتكررة</div></div>
<div style="overflow-x:auto">
<table class="table">
<thead><tr><th>الترتيب</th><th>الملاحظة المرصودة</th><th style="text-align:center">عدد التكرار</th><th style="text-align:center">النسبة</th><th style="text-align:center">المؤشر</th><th>مقارنة مع الشهر السابق</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--muted)">لا توجد أخطاء مرصودة في هذا الشهر</td></tr>'}</tbody>
</table>
</div>
</div>`;
}
