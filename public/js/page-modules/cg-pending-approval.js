'use strict';
function renderCgPending() {
if (!(currentUser.role === 'supervisor' || currentUser.role === 'admin')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">✅ بانتظار الاعتماد — Creative Gene</div><div class="page-subtitle">تقييمات موظفيك المكتملة بانتظار اعتمادك واتخاذ الإجراء</div></div></div>
<div id="cgpend-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
