'use strict';
function renderCgRequests() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
const sel = currentParams.state || 'pending_quality';
return `<div class="page-header"><div><div class="page-title">📥 طلبات التقييم — Creative Gene</div><div class="page-subtitle">استقبال طلبات الموظفين ومتابعة دورة التقييم</div></div></div>
<div class="card"><div class="card-body"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end">
<div class="form-group" style="margin:0;min-width:220px"><label class="form-label">الحالة</label><select class="form-control" id="cgr-state">${wfFilterOptions(sel)}</select></div>
<div class="form-group" style="margin:0;flex:1;min-width:200px"><label class="form-label">بحث باسم الموظف</label><input type="text" class="form-control" id="cgr-search" placeholder="اكتب اسم الموظف..."></div>
</div></div></div>
<div id="cgr-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
