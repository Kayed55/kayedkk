'use strict';
function renderNewObjection(evaluationId) {
if (!Perms.can('submit_objection')) return '<div class="alert alert-danger">غير مصرح لك بتقديم اعتراض</div>';
const ev = DB.getEvaluation(evaluationId);
if (!ev) return '<div class="alert alert-danger">التقييم غير موجود</div>';
if (ev.employee_id !== currentUser.id) return '<div class="alert alert-danger">لا يمكنك الاعتراض على تقييم موظف آخر</div>';

// تحقق من اعتراض قائم
const existing = DB.getObjections({ evaluation_id: evaluationId, employee_id: currentUser.id }).find(o => o.status==='pending' || o.status==='under_review');
if (existing) return `<div class="alert alert-warning">يوجد اعتراض مفتوح على هذا التقييم (${existing.ref_number}). <a href="#" data-nav-obj="${existing.id}">عرض الاعتراض</a></div>`;

return `
<div class="page-header">
<div><div class="page-title">⚖️ تقديم اعتراض</div><div class="page-subtitle">اعتراض على التقييم #${ev.id} - ${ev.percentage}%</div></div>
<button class="btn btn-secondary" data-nav-eval="${evaluationId}">← رجوع</button>
</div>

<div class="card">
<div class="card-body">
<div class="alert alert-info" style="margin-bottom:18px">
<strong>ℹ️ معلومات التقييم:</strong><br>
التاريخ: ${Utils.formatDate(ev.evaluation_date)} | النسبة: ${ev.percentage}% | التقدير: ${Utils.gradeLabel(ev.percentage)}
</div>

<form id="obj-form">
<div class="form-group">
<label class="form-label">سبب الاعتراض <span style="color:var(--danger)">*</span></label>
<textarea class="form-control" id="obj-reason" rows="6" required placeholder="اكتب سبب اعتراضك بالتفصيل..."></textarea>
</div>

<div class="form-group">
<label class="form-label">إرفاق ملفات (اختياري - حد أقصى 5MB لكل ملف)</label>
<input type="file" class="form-control" id="obj-files" multiple accept="image/*,.pdf,.doc,.docx">
<div id="obj-files-preview" style="margin-top:10px;font-size:13px"></div>
</div>

<div style="display:flex;gap:10px;margin-top:20px">
<button type="button" class="btn btn-primary" id="obj-submit">📤 تقديم الاعتراض</button>
<button type="button" class="btn btn-secondary" data-nav-eval="${evaluationId}">إلغاء</button>
</div>
</form>
</div>
</div>`;
}
