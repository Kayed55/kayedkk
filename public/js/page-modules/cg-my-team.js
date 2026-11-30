'use strict';
function renderCgMyTeam() {
if (!(currentUser.role === 'supervisor' || currentUser.role === 'admin')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">👥 موظفوني — Creative Gene</div><div class="page-subtitle">اتخاذ الإجراءات على تقييمات موظفيك</div></div></div>
<div id="cgteam-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
