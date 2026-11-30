'use strict';
function renderNewEvaluation(deptFilter) {
if (!deptFilter) return renderEvalHub();
deptFilter = parseInt(deptFilter);
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'new-evaluation') navigate('new-evaluation', { dept: deptFilter }); });
const dept = (window._departments||[]).find(d => d.id === deptFilter);
const deptName = dept ? dept.name : '';
let employees = DB.getUsers({ role:'employee', active:true }).filter(e => e.department_id == deptFilter);
const empOpts = employees.map(e => `<option value="${e.id}">${Utils.escape(e.full_name)}</option>`).join('');
return `
<div class="page-header">
<div><div class="page-title">تقييم جديد — ${Utils.escape(deptName)}</div><div class="page-subtitle">اختر الموظف لبدء التقييم</div></div>
<button class="btn btn-secondary" onclick="navigate('new-evaluation',{})">← رجوع</button>
</div>
<div class="card">
<div class="card-header"><div class="card-title">📋 بيانات التقييم</div></div>
<div class="card-body">
<div class="grid grid-2">
<div class="form-group"><label class="form-label">الموظف *</label><select class="form-control" id="ef-employee" required><option value="">-- اختر --</option>${empOpts}</select></div>
<div class="form-group"><label class="form-label">تاريخ التقييم *</label><input type="date" class="form-control" id="ef-date" min="2000-01-01" max="${new Date().toISOString().slice(0,10)}" required value="${new Date().toISOString().substring(0,10)}"></div>
</div>
${employees.length ? '' : '<div class="alert alert-info" style="margin-top:10px">لا يوجد موظفون في هذا القسم.</div>'}
</div>
</div>
<div id="neval-body"><div class="alert alert-info">اختر الموظف لعرض نموذج التقييم.</div></div>`;
}
