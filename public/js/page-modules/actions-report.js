'use strict';
function renderActionsReport() {
const data = getActionsReportData();

// Employee rows
const empRows = data.perEmployee.map(e => `<tr>
<td><strong>${Utils.escape(e.employee_number)}</strong></td>
<td><div style="display:flex;align-items:center;gap:8px"><div class="user-avatar">${Utils.getInitials(e.name)}</div>${Utils.escape(e.name)}</div></td>
<td>${Utils.escape(e.supervisor)}</td>
<td style="text-align:center"><strong>${e.total}</strong></td>
<td>${e.top_obs ? Utils.escape(e.top_obs[0]) + ' <span class="badge badge-info">'+e.top_obs[1]+'</span>' : '-'}</td>
<td>${e.top_act ? Utils.escape(e.top_act[0]) + ' <span class="badge badge-warning">'+e.top_act[1]+'</span>' : '-'}</td>
</tr>`).join('');

// Top observations rows
const obsRows = data.topObservations.map(([obs, count], i) => {
const actions = data.actionsByObs[obs] || {};
const actionsHTML = Object.entries(actions).sort((a,b)=>b[1]-a[1]).map(([a, n]) => `<span class="badge badge-warning" style="margin:2px">${Utils.escape(a)}: ${n}</span>`).join('');
return `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:${i===0?'#fbbf24':i===1?'#94a3b8':i===2?'#cd7f32':'#e2e8f0'};color:white;font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(obs)}</strong></td>
<td style="text-align:center"><span class="badge badge-info" style="font-size:14px;padding:6px 12px">${count}</span></td>
<td>${actionsHTML || '-'}</td>
</tr>`;
}).join('');

// Improvement table
const impRows = Object.entries(data.improvementByAction).sort((a,b)=>b[1].improvementRate-a[1].improvementRate).map(([action, m]) => `<tr>
<td><strong>${Utils.escape(action)}</strong></td>
<td style="text-align:center">${m.count}</td>
<td style="text-align:center;color:var(--success);font-weight:700">${m.improved}</td>
<td style="text-align:center;color:var(--danger);font-weight:700">${m.worsened}</td>
<td style="text-align:center"><strong style="color:${m.avgChange>=0?'var(--success)':'var(--danger)'}">${m.avgChange>=0?'+':''}${m.avgChange}%</strong></td>
<td style="text-align:center">
<div style="display:flex;align-items:center;gap:8px;justify-content:center">
<div style="width:80px;background:#e2e8f0;border-radius:4px;height:8px;overflow:hidden">
<div style="width:${m.improvementRate}%;height:100%;background:${m.improvementRate>=70?'var(--success)':m.improvementRate>=40?'var(--warning)':'var(--danger)'}"></div>
</div>
<strong>${m.improvementRate}%</strong>
</div>
</td>
</tr>`).join('');

// ★ Bug#112: بطاقات الإحصاء تُحصر بقسم الصفحة (data.evals) — كانت تقرأ evaluationSummaries() العام فتُظهر أرقام محزم داخل عزوة
const totalEvals = data.evals.length;
const totalWithAction = data.evals.filter(e => e.action_taken && e.action_taken !== 'لا يوجد إجراء').length;
const totalObs = data.topObservations.reduce((s,[,n]) => s+n, 0);
const improved = data.improvements.filter(im => im.change > 0).length;
const overallImpRate = data.improvements.length ? Math.round((improved/data.improvements.length)*100) : 0;

return `
<div class="page-header">
<div><div class="page-title">⚖️ تقرير الإجراءات المتخذة</div><div class="page-subtitle">تحليل الملاحظات المرصودة والإجراءات ونسبة التحسن</div></div>
<div style="display:flex;gap:8px">
<button class="btn btn-success" id="ar-export-xlsx">📊 تصدير Excel</button>
<button class="btn btn-danger" id="ar-export-pdf">📄 تصدير PDF</button>
</div>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📋</div><div class="stat-value" style="color:white">${totalEvals}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجمالي التقييمات</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🔍</div><div class="stat-value" style="color:white">${totalObs}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">ملاحظات مرصودة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⚖️</div><div class="stat-value" style="color:white">${totalWithAction}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجراءات متخذة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📈</div><div class="stat-value" style="color:white">${overallImpRate}%</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">نسبة التحسن العامة</div></div>
</div>

<div class="grid grid-2">
<div class="card">
<div class="card-header"><div class="card-title">📊 أنواع الملاحظات الأكثر تكراراً</div></div>
<div class="card-body"><div class="chart-container" style="height:340px"><canvas id="ar-obs-chart"></canvas></div></div>
</div>
<div class="card">
<div class="card-header"><div class="card-title">⚖️ توزيع الإجراءات المتخذة</div></div>
<div class="card-body"><div class="chart-container" style="height:340px"><canvas id="ar-act-chart"></canvas></div></div>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">🔝 الملاحظات الأكثر تكراراً والإجراءات المرتبطة بها</div></div>
<div style="overflow-x:auto">
<table class="table">
<thead><tr><th>الترتيب</th><th>الملاحظة المرصودة</th><th style="text-align:center">عدد التكرار</th><th>الإجراءات المتخذة</th></tr></thead>
<tbody>${obsRows || '<tr><td colspan="4" style="text-align:center;padding:20px;color:var(--muted)">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">📈 نسبة التحسن بعد الإجراءات</div></div>
<div style="padding:14px;background:#f8fafc;font-size:13px;color:var(--muted)">
يقارن هذا الجدول النتيجة قبل اتخاذ الإجراء بالنتيجة في التقييم التالي للموظف نفسه.
</div>
<div style="overflow-x:auto">
<table class="table">
<thead><tr><th>الإجراء</th><th style="text-align:center">عدد الحالات</th><th style="text-align:center">تحسن</th><th style="text-align:center">تراجع</th><th style="text-align:center">متوسط التغير</th><th style="text-align:center">نسبة التحسن</th></tr></thead>
<tbody>${impRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--muted)">لا توجد بيانات كافية لقياس التحسن</td></tr>'}</tbody>
</table>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">👥 الملاحظات والإجراءات حسب الموظف</div></div>
<div style="padding:14px;background:#f8fafc;border-bottom:1px solid var(--border)">
<input type="text" class="form-control" id="ar-search" placeholder="🔍 ابحث عن موظف...">
</div>
<div style="overflow-x:auto">
<table class="table" id="ar-table">
<thead><tr><th>الرقم الوظيفي</th><th>الموظف</th><th>المشرف</th><th style="text-align:center">إجمالي الملاحظات</th><th>أكثر ملاحظة</th><th>أكثر إجراء</th></tr></thead>
<tbody>${empRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--muted)">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>
</div>`;
}
