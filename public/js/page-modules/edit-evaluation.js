'use strict';
function renderEditEvaluation(id) {
const ev = DB.getEvaluation(id);
if (!ev) return '<div class="alert alert-danger">التقييم غير موجود</div>';
const canEdit = Perms.can('edit_evaluation') || (currentUser.role === 'supervisor' && ev.evaluator_id === currentUser.id);
if (!canEdit) return '<div class="alert alert-danger">ليس لديك صلاحية لتعديل هذا التقييم</div>';

// م20-ب: تفرّع مسار التعديل بحسب نوع التقييم.
//  • pdf_based_weekly (كريتف جين) → نموذج تعديل CG مخصّص (renderCgEditEvaluation).
//  • task_based_weekly (الأسبوعي) → غير مدعوم بعد → حارس (يُبنى لاحقاً).
//  • section_based / فارغ (محزم، بما فيها القديمة) → المسار القطاعي أدناه.
if (ev.template_type === 'pdf_based_weekly') {
return renderCgEditEvaluation(ev);
}
if (ev.template_type && ev.template_type !== 'section_based') {
return `<div class="page-header">
<div><div class="page-title">تعديل تقييم #${ev.id}</div></div>
<button class="btn btn-secondary" data-nav="evaluations" data-navparams='${JSON.stringify(currentParams.section?{section:currentParams.section}:{})}'>← العودة إلى القائمة</button>
</div>
<div class="alert alert-warning" style="font-size:14px;line-height:1.9">
تعديل التقييمات الأسبوعية غير مدعوم من هنا بعد. مسار التعديل هنا للتقييمات القطاعية (محزم) فقط.
</div>`;
}

const employees = DB.getUsers({ role:'employee', active:true });
const empOpts = employees.map(e => `<option value="${e.id}" ${e.id === ev.employee_id ? 'selected' : ''}>${Utils.escape(e.full_name)}</option>`).join('');

const C = criteriaForEvaluation(ev);
const A = C.answers;
const sectionsHTML = C.sections.map(s => `
<div class="card">
<div class="card-header">
<div class="card-title">${Utils.escape(s.title)} ${s.type === 'critical' ? '<span class="badge badge-danger" style="margin-right:8px">حرج</span>' : ''}</div>
<div style="color:var(--muted);font-size:13px">${s.weight} نقطة</div>
</div>
<div class="card-body" style="padding:0">
${s.subsections.map(sub => `
${s.subsections.length > 1 || s.type === 'non-critical' ? `<div class="subsection-title">${Utils.escape(sub.title)} ${sub.weight ? `<span style="font-weight:400;font-size:12px">(${sub.weight} نقطة)</span>` : ''}</div>` : ''}
${sub.items.map(it => {
const cur = (ev.items && ev.items[it.key]) || A.OK;
return `<div class="eval-item">
<div class="eval-item-label">${Utils.escape(it.label)}</div>
<div class="eval-item-options">
<label><input type="radio" name="item-${it.key}" value="${A.OK}" ${cur===A.OK?'checked':''}> ✅ لا يوجد خطأ</label>
<label><input type="radio" name="item-${it.key}" value="${A.ERR}" ${cur===A.ERR?'checked':''}> ❌ يوجد خطأ</label>
<label><input type="radio" name="item-${it.key}" value="${A.NA}" ${cur===A.NA?'checked':''}> ⚪ لا ينطبق</label>
</div>
</div>`;
}).join('')}
`).join('')}
</div>
</div>`).join('');

return `
<div class="page-header">
<div><div class="page-title">تعديل تقييم #${ev.id}</div><div class="page-subtitle">تعديل بيانات التقييم وإعادة احتسابها</div></div>
<button class="btn btn-secondary" data-nav-eval="${ev.id}">← إلغاء</button>
</div>
<form id="edit-eval-form" data-eval-id="${ev.id}">
<div class="card">
<div class="card-header"><div class="card-title">📋 بيانات التقييم</div></div>
<div class="card-body">
<div class="grid grid-3">
<div class="form-group"><label class="form-label">الموظف *</label><select class="form-control" id="ef-employee" required>${empOpts}</select></div>
<div class="form-group"><label class="form-label">تاريخ التقييم *</label><input type="date" class="form-control" id="ef-date" min="2000-01-01" max="${new Date().toISOString().slice(0,10)}" required value="${ev.evaluation_date}"></div>
<div class="form-group"><label class="form-label">🔍 الملاحظة المرصودة *</label>${buildObservedIssueSelect(ev.observed_issue||'', ev.observed_issue_other||'')}</div>
</div>
${buildCommTypeField(ev)}
<div class="form-group"><label class="form-label">ملاحظات إضافية</label><textarea class="form-control" id="ef-notes" rows="2">${Utils.escape(ev.notes||'')}</textarea></div>
</div>
</div>
${sectionsHTML}
<div class="card" style="border:2px solid var(--warning);background:#fffbeb">
<div class="card-header" style="background:#fef3c7"><div class="card-title">⚖️ الإجراء المتخذ</div></div>
<div class="card-body">
<div class="alert alert-warning" style="margin-bottom:14px;font-size:13px">⚠️ تحديد الإجراء المتخذ إلزامي قبل اعتماد التقييم</div>
<div class="form-group"><label class="form-label">الإجراء المتخذ *</label>${buildActionTakenSelect(ev.action_taken||'', ev.action_taken_other||'')}</div>
</div>
</div>
<div class="card" style="position:sticky;bottom:0;z-index:10;border:2px solid var(--warning)">
<div class="card-body">
<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
<div>
<div style="font-size:13px;color:var(--muted)">الدرجة الإجمالية</div>
<div id="live-score" style="font-size:32px;font-weight:800;color:var(--warning)">${ev.total_score} / 100</div>
<div id="live-grade">${Utils.gradeBadge(ev.percentage, ev.pass_score_snapshot ?? 85)}</div>
</div>
<div style="display:flex;gap:10px">
<button type="button" class="btn btn-secondary" data-nav-eval="${ev.id}">إلغاء</button>
<button type="submit" class="btn btn-warning" style="padding:12px 26px;font-size:15px">💾 حفظ التعديلات</button>
</div>
</div>
</div>
</div>
</form>`;
}
