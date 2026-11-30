'use strict';
function renderDepartments(activeTab, deptId) {
if (currentUser.role !== 'admin' && currentUser.role !== 'quality_officer') return '<div class="alert alert-danger">غير مصرح</div>';
if (!window._departments) { loadDepartments(true).then(() => { if (currentPage === 'departments') navigate('departments', { tab: activeTab, dept: deptId }); }); return '<div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div>'; }
const isAdmin = currentUser.role === 'admin' || currentUser.role === 'quality_officer';
const tab = activeTab || 'depts';
const tabsBar = `<div style="display:flex;gap:8px;margin-bottom:16px">
<button class="btn btn-sm ${tab==='depts'?'btn-primary':'btn-secondary'}" onclick="navigate('departments',{tab:'depts'})">🗂️ الأقسام</button>
<button class="btn btn-sm ${tab==='templates'?'btn-primary':'btn-secondary'}" onclick="navigate('departments',{tab:'templates',dept:${deptId||'null'}})">📋 نماذج التقييم</button></div>`;
const header = `<div class="page-header"><div><div class="page-title">🗂️ الأقسام والنماذج</div><div class="page-subtitle">إدارة الأقسام ونماذج تقييمها</div></div>
${isAdmin && tab==='depts' ? '<button class="btn btn-primary" onclick="departmentModal()">➕ إضافة قسم</button>' : ''}</div>`;
return header + tabsBar + (tab === 'templates' ? renderTemplatesTab(deptId) : renderDeptsTab(isAdmin));
}
