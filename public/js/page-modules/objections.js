'use strict';
function renderObjections() {
const role = currentUser.role;
let objections = [];
if (role === 'employee') {
objections = DB.getObjections({ employee_id: currentUser.id });
} else if (role === 'supervisor') {
objections = DB.getObjections({ supervisor_name: currentUser.full_name });
} else {
objections = DB.getObjections();
}
// ★ PR#73: عزل الاعتراضات حسب القسم (للأدمن/الجودة) إن مُرّر dept — join الموظف→department_id يمنع اختلاط محزم/عزوة
const _objDept = currentParams.dept ? parseInt(currentParams.dept) : null;
if (_objDept != null) objections = objections.filter(o => { const u = DB.getUser(o.employee_id); return u && u.department_id === _objDept; });

const counts = {
pending: objections.filter(o => o.status === 'pending').length,
under_review: objections.filter(o => o.status === 'under_review').length,
accepted: objections.filter(o => o.status === 'accepted').length,
rejected: objections.filter(o => o.status === 'rejected').length
};
const open = counts.pending + counts.under_review;
const closed = counts.accepted + counts.rejected;

const rows = objections.map(o => {
const emp = DB.getUser(o.employee_id);
const ev = evaluationSummaries().find(e => e.id === o.evaluation_id);
return `<tr style="cursor:pointer" data-view-obj="${o.id}">
<td><strong style="color:var(--primary)">${Utils.escape(o.ref_number)}</strong></td>
<td><div style="display:flex;align-items:center;gap:8px"><div class="user-avatar">${Utils.getInitials(emp?emp.full_name:'-')}</div>${Utils.escape(emp?emp.full_name:'-')}</div></td>
<td>${ev ? '#'+ev.id+' ('+ev.percentage+'%)' : '-'}</td>
<td>${Utils.escape((o.reason||'').slice(0,60)) + ((o.reason||'').length>60?'...':'')}</td>
<td>${Utils.objectionStatus(o.status)}</td>
<td>${Utils.formatDate(o.created_at)}</td>
<td>${(o.attachments||[]).length>0?'<span class="badge badge-info">📎 '+o.attachments.length+'</span>':'-'}</td>
</tr>`;
}).join('');

return `
<div class="page-header">
<div><div class="page-title">⚖️ الاعتراضات</div><div class="page-subtitle">${role==='employee'?'اعتراضاتك على التقييمات':'إدارة اعتراضات الموظفين'}</div></div>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⏳</div><div class="stat-value" style="color:white">${counts.pending}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">قيد الانتظار</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🔍</div><div class="stat-value" style="color:white">${counts.under_review}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">قيد المراجعة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">✓</div><div class="stat-value" style="color:white">${counts.accepted}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مقبول</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">✗</div><div class="stat-value" style="color:white">${counts.rejected}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مرفوض</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📊</div><div class="stat-value" style="color:white">${open}/${closed}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مفتوحة/مغلقة</div></div>
</div>

<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div class="grid grid-3" style="gap:12px">
<select class="form-control obj-filter" id="obj-filter-status">
<option value="">جميع الحالات</option>
<option value="pending">قيد الانتظار</option>
<option value="under_review">قيد المراجعة</option>
<option value="accepted">مقبول</option>
<option value="rejected">مرفوض</option>
</select>
<input type="text" class="form-control obj-filter" id="obj-filter-ref" placeholder="🔎 ابحث برقم الاعتراض...">
<input type="text" class="form-control obj-filter" id="obj-filter-name" placeholder="🔍 ابحث باسم الموظف...">
</div>
</div>
<table class="table" id="obj-table">
<thead><tr><th>الرقم المرجعي</th><th>الموظف</th><th>التقييم</th><th>السبب</th><th>الحالة</th><th>التاريخ</th><th>المرفقات</th></tr></thead>
<tbody>${rows || '<tr><td colspan="7" style="text-align:center;padding:30px;color:var(--muted)">لا توجد اعتراضات</td></tr>'}</tbody>
</table>
</div>`;
}
