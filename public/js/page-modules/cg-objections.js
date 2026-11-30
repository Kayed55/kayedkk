'use strict';
function renderCgObjections() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">⚖️ اعتراضات Creative Gene</div><div class="page-subtitle">مراجعة اعتراضات الموظفين على تقييماتهم</div></div></div>
<div id="cgobj-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
