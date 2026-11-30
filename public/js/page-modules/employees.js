'use strict';
function renderEmployees() {
let users = DB.data.users.filter(u => u.role === 'employee');
// Supervisor sees only their team
if (currentUser.role === 'supervisor') {
users = users.filter(u => u.supervisor_name === currentUser.full_name);
}

if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'employees') navigate('employees'); });
const supervisors = DB.getSupervisors();
const supOpts = supervisors.map(s => `<option value="${Utils.escape(s.full_name)}">${Utils.escape(s.full_name)}</option>`).join('');
const deptOpts = (window._departments||[]).filter(d => d.is_active).map(d => `<option value="${d.id}">${Utils.escape(d.name)}</option>`).join('');
// ★ #49-p4a: خيارات فلتر النموذج — من النماذج المُسنَدة فعلياً للموظفين المعروضين
const _empTplIds = [...new Set(users.map(u => u.template_id).filter(x => x != null))];
const tplFilterOpts = _empTplIds.map(id => { const t = _tplById(id); const lbl = t ? (t.name || t.job_role || ('نموذج #'+id)) : ('نموذج #'+id); return `<option value="${id}">${Utils.escape(lbl)}</option>`; }).join('');
const _hasNullTpl = users.some(u => u.template_id == null);

// ★ #62: الأساس بعد فلترة الوصول (المشرف يرى فريقه فقط) — يحفظ ترتيب DB.data.users؛ ثم عرض الصفحة الأولى (10)
_empBase = users; _empFiltered = _empBase; _empPage = 1;
const rows = paginate(_empFiltered, 1, EMP_PAGE_SIZE).items.map(empRowHTML).join('');

const subtitle = currentUser.role === 'supervisor' ? 'موظفو فريقك التابعون لإشرافك' : 'إدارة بيانات الموظفين لمتابعة تقييماتهم';
const noteIfNoSup = (currentUser.role === 'admin' || currentUser.role === 'quality_officer') && supervisors.length === 0
? `<div class="alert alert-warning" style="margin-bottom:14px">⚠️ لا يوجد حسابات مشرفين. أضف مشرفاً من <strong>صفحة إدارة المستخدمين</strong> قبل إضافة الموظفين.</div>`
: '';

return `
<div class="page-header">
<div><div class="page-title">الموظفون (${users.length})</div><div class="page-subtitle">${subtitle}</div></div>
${(currentUser.role === 'admin' || currentUser.role === 'quality_officer') ? '<button class="btn btn-primary" id="add-emp-btn">➕ إضافة موظف</button>' : ''}
</div>
${noteIfNoSup}
<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px">
<input type="text" class="form-control emp-filter" id="emp-search-name" placeholder="🔍 ابحث بالاسم...">
<input type="text" class="form-control emp-filter" id="emp-search-num" placeholder="🔢 ابحث بالرقم الوظيفي...">
<select class="form-control emp-filter" id="emp-search-sup">
<option value="">👨‍💼 جميع المشرفين</option>${supOpts}
</select>
<select class="form-control emp-filter" id="emp-search-dept">
<option value="">🏢 جميع الأقسام</option>${deptOpts}
</select>
<select class="form-control emp-filter" id="emp-search-template">
<option value="">📄 جميع النماذج</option>${tplFilterOpts}${_hasNullTpl ? '<option value="none">— بدون نموذج —</option>' : ''}
</select>
<select class="form-control emp-filter" id="emp-search-status">
<option value="">📋 الحالة (الكل)</option>
<option value="active">✓ نشط</option>
<option value="inactive">✗ غير نشط</option>
</select>
<button class="btn btn-secondary" id="emp-clear">🔄 إعادة تعيين</button>
</div>
</div>
<div style="overflow-x:auto">
<table class="table" id="emp-table">
<thead><tr><th>الرقم الوظيفي</th><th>اسم الموظف</th><th>البريد الإلكتروني</th><th>المسمى الوظيفي</th><th>القسم</th><th>اسم المشرف</th><th>حالة الحساب</th><th>تاريخ الإنشاء</th><th>متوسط الأداء</th><th>إجراءات</th></tr></thead>
<tbody>${rows || '<tr><td colspan="10" style="text-align:center;padding:30px;color:var(--muted)">لا يوجد موظفون</td></tr>'}</tbody>
</table>
</div>
<div id="emp-pagination"></div>
</div>`;
}
