'use strict';
function renderCgActionsReport() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer' || currentUser.role === 'supervisor')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">📝 تقرير الإجراءات — Creative Gene</div><div class="page-subtitle">الإجراءات المتخذة على تقييمات Creative Gene</div></div></div>
<div id="cg-actions-body"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
