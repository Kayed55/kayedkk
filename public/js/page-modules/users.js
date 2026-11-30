'use strict';
function renderUsersAdmin() {
if (!Perms.can('manage_users') && currentUser.role !== 'quality_officer') return '<div class="alert alert-danger">غير مصرح</div>';
const users = DB.data.users.filter(u => u.role !== 'employee');
const isQuality = currentUser.role === 'quality_officer';
const rows = users.map(u => { const lock = isQuality && u.role === 'admin';
const dis = lock ? `disabled title="لا يمكن تعديل حسابات الأدمن" style="opacity:.5;cursor:not-allowed"` : '';
const canDel = currentUser.role === 'admin' && u.id !== currentUser.id;
return `<tr>
<td>${u.id}</td>
<td><div style="display:flex;align-items:center;gap:10px"><div class="user-avatar">${Utils.getInitials(u.full_name)}</div>${Utils.escape(u.full_name)}</div></td>
<td>${Utils.escape(u.email||'-')}</td>
<td>${Utils.roleBadge(u.role)}</td>
<td>${Utils.escape(u.department||'-')}</td>
<td>${u.is_active ? '<span class="badge badge-success">نشط</span>' : '<span class="badge badge-danger">معطّل</span>'}</td>
<td>${Utils.formatDate(u.created_at)}</td>
<td>
<button class="btn btn-sm btn-warning" ${lock?dis:`data-edit-user="${u.id}"`}>تعديل</button>
${currentUser.role === 'admin' ? `<button class="btn btn-sm btn-info" ${lock?dis:`data-reset-pw="${u.id}" title="إعادة تعيين كلمة المرور"`}>🔑</button>` : ''}
${u.is_active
  ? `<button class="btn btn-sm btn-danger" ${lock?dis:`data-deact-user="${u.id}"`}>تعطيل</button>`
  : `<button class="btn btn-sm btn-success" ${lock?dis:`data-act-user="${u.id}"`}>تفعيل</button>`}
${canDel ? `<button class="btn btn-sm" data-delete-user="${u.id}" title="حذف نهائي — لا يمكن التراجع" style="background:#b91c1c;color:#fff">🗑 حذف</button>` : ''}
</td>
</tr>`; }).join('');

const counts = {
admin: users.filter(u => u.role === 'admin').length,
qo: users.filter(u => u.role === 'quality_officer').length,
sup: users.filter(u => u.role === 'supervisor').length
};

return `
<div class="page-header">
<div><div class="page-title">🛡️ إدارة المستخدمين</div><div class="page-subtitle">إدارة حسابات المديرين، موظفي الجودة، والمشرفين</div></div>
<button class="btn btn-primary" id="add-user-btn">➕ إضافة مستخدم</button>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👑</div><div class="stat-value" style="color:white">${counts.admin}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مدير النظام</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⚖️</div><div class="stat-value" style="color:white">${counts.qo}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">موظف الجودة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#0E1A33);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👨‍💼</div><div class="stat-value" style="color:white">${counts.sup}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مشرف</div></div>
</div>

<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<input type="text" class="form-control" id="user-search" placeholder="🔍 ابحث بالاسم، البريد، أو الدور...">
</div>
<div style="overflow-x:auto">
<table class="table" id="users-table">
<thead><tr><th>#</th><th>الاسم</th><th>البريد الإلكتروني</th><th>الدور</th><th>القسم</th><th>الحالة</th><th>تاريخ الإنشاء</th><th>إجراءات</th></tr></thead>
<tbody>${rows || '<tr><td colspan="8" style="text-align:center;padding:20px">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>
</div>`;
}
