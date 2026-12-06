'use strict';
function renderAuditLog() {
if (!Perms.can('view_audit_log')) return '<div class="alert alert-danger">غير مصرح بالعرض</div>';
const sc = (id,g1,g2,icon,label)=>`<div class="stat-card" style="background:linear-gradient(135deg,${g1},${g2});color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">${uiIcon(icon)}</div><div class="stat-value" id="${id}" style="color:white">…</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">${label}</div></div>`;
return `
<div class="page-header">
<div><div class="page-title"> سجل العمليات</div><div class="page-subtitle">سجل كامل بجميع العمليات داخل النظام</div></div>
<button class="btn btn-success" id="audit-export"> تصدير Excel</button>
</div>

<div class="stats-grid">
${sc('audit-stat-total','#1D5BD8','#2378c4',"fact_check",'إجمالي العمليات')}
${sc('audit-stat-today','#10b981','#059669',"calendar_month",'عمليات اليوم')}
${sc('audit-stat-users','#06b6d4','#0891b2',"groups",'مستخدمين نشطين')}
</div>

<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<input type="text" class="form-control" id="audit-search" placeholder=" ابحث في السجل (المستخدم، العملية، التفاصيل)...">
</div>
<div style="overflow-x:auto">
<table class="table" id="audit-table">
<thead><tr><th>التاريخ والوقت</th><th>المستخدم</th><th>الدور</th><th>العملية</th><th>العنصر</th><th>التفاصيل</th></tr></thead>
<tbody id="audit-tbody"><tr><td colspan="6" style="text-align:center;padding:30px;color:var(--muted)"> جارٍ تحميل السجل…</td></tr></tbody>
</table>
</div>
</div>`;
}
