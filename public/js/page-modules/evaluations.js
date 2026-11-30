'use strict';
function renderEvaluations() {
if(window.sb && window.EvaluationList)return window.EvaluationList.render();
const isEmp = currentUser.role === 'employee';
const isSup = currentUser.role === 'supervisor';
let evals = listEvaluations();
const deptF = currentParams.dept ? parseInt(currentParams.dept) : null;
if (deptF) evals = evals.filter(e => { const u = DB.getUser(e.employee_id); return u && u.department_id == deptF; });
if (!window._departments && !isEmp) loadDepartments(true).then(() => { if (currentPage === 'evaluations') navigate('evaluations', currentParams); });
let deptFilterHTML = '';
if (!isEmp) {
let depts = (window._departments||[]).filter(d => d.is_active);
if (isSup) { const myD = new Set(DB.getUsers({role:'employee'}).filter(e => e.supervisor_id===currentUser.id || e.supervisor_name===currentUser.full_name).map(e => e.department_id)); depts = depts.filter(d => myD.has(d.id)); }
const opts = depts.map(d => `<option value="${d.id}" ${deptF===d.id?'selected':''}>${Utils.escape(d.name)}</option>`).join('');
deptFilterHTML = `<select class="form-control" id="eval-dept-filter" style="max-width:220px"><option value="">جميع الأقسام</option>${opts}</select>`;
}
// ★ #61: بناء _evalBase مع _haystack مرة واحدة (O(n)) + عرض الصفحة الأولى فقط (10 صفوف)
_evalBase = evals.map(e => Object.assign({}, e, { _haystack: evalHaystack(e) }));
_evalFiltered = _evalBase;
_evalPage = 1;
const rows = _evalFiltered.slice(0, EVAL_PAGE_SIZE).map(evalRowHTML).join('');

const _deptObj = deptF ? (window._departments||[]).find(d => d.id === deptF) : null;
const _title = _deptObj ? `تقييمات ${Utils.escape(_deptObj.name)} (${evals.length})` : `التقييمات (${evals.length})`;
const _newEvalBtn = (currentUser.role === 'admin' || currentUser.role === 'quality_officer') ? `<button class="btn btn-primary" data-nav="new-evaluation" ${deptF?`data-navparams='{"dept":${deptF}}'`:''}>➕ تقييم جديد</button>` : '';
return `
<div class="page-header">
<div><div class="page-title">${_title}</div><div class="page-subtitle">${_deptObj?'قسم '+Utils.escape(_deptObj.name):'سجل كامل لجميع التقييمات'}</div></div>
<div style="display:flex;gap:10px;flex-wrap:wrap">
<button class="btn btn-success" id="exp-xlsx">📊 Excel</button>
<button class="btn btn-danger" id="exp-pdf">📄 PDF</button>
${_newEvalBtn}
</div>
</div>
<div class="card">
<div style="padding:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
<input type="text" class="form-control" id="eval-search" placeholder="🔍 ابحث في التقييمات..." style="flex:1;min-width:200px">
${deptF ? '' : deptFilterHTML}
</div>
<div style="overflow-x:auto">
<table class="table" id="eval-table">
<thead><tr><th>#</th><th>الموظف</th><th>المسمى الوظيفي</th><th>القسم</th><th>التاريخ</th><th>المقيِّم</th><th>الدرجة</th><th>التقدير</th><th>إجراءات</th></tr></thead>
<tbody>${rows || `<tr><td colspan="9" style="text-align:center;padding:20px">${evaluationEmptyMessage()}</td></tr>`}</tbody>
</table>
</div>
<div id="eval-pagination"></div>
</div>`;
}
