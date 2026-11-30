'use strict';
function renderQualityReport() {
if (!(currentUser.role==='admin'||currentUser.role==='quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
// ★ Bug#113: قائمة القسم (qr-dept) تُبنى من window._departments — لو لم تُحمَّل بعد تظهر «الكل» فقط. حمّلها ثم أعِد الرسم.
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'quality-report') navigate('quality-report', currentParams); });
const qos = (DB.getUsers({role:'quality_officer'})||[]);
const qoOpts = qos.map(q=>`<option value="${q.id}">${Utils.escape(q.full_name)}</option>`).join('');
return `<div class="page-header"><div><div class="page-title">📊 تقرير الجودة</div><div class="page-subtitle">الأداء العام لموظفي الجودة ونتائج التقييمات حسب القسم</div></div>
<div style="display:flex;gap:8px"><button class="btn btn-danger btn-sm" id="qr-pdf">📄 PDF</button><button class="btn btn-success btn-sm" id="qr-xlsx">📊 Excel</button></div></div>
<div class="card"><div class="card-body"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end">
<div class="form-group" style="margin:0;min-width:160px"><label class="form-label">الفترة</label><select class="form-control" id="qr-period"><option value="month">هذا الشهر</option><option value="last">الشهر الماضي</option><option value="3m" selected>آخر 3 أشهر</option><option value="custom">مخصّص</option></select></div>
<div class="form-group qr-custom" style="margin:0;display:none"><label class="form-label">من</label><input type="date" class="form-control" id="qr-from"></div>
<div class="form-group qr-custom" style="margin:0;display:none"><label class="form-label">إلى</label><input type="date" class="form-control" id="qr-to"></div>
<div class="form-group" style="margin:0;min-width:150px"><label class="form-label">القسم</label><select class="form-control" id="qr-dept"><option value="">الكل</option>${(window._departments||[]).filter(d=>d.is_visible_in_ui !== false && d.code).map(d=>`<option value="${d.id}">${Utils.escape(d.name)}</option>`).join('')}</select></div>
<div class="form-group" style="margin:0;min-width:160px"><label class="form-label">موظف الجودة</label><select class="form-control" id="qr-qo"><option value="">الكل</option>${qoOpts}</select></div>
<button class="btn btn-primary" id="qr-apply">تطبيق</button>
</div></div></div>
<div id="qr-body"><div class="card"><div class="card-body" style="text-align:center;padding:44px"><div class="spinner"></div></div></div></div>`;
}
