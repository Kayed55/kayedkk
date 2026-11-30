'use strict';
function renderCgWeek(weekParam) {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
const ws = weekStartSaturdayJS(weekParam || null);  // #33: تطبيع إلى السبت
return `<div class="page-header"><div><div class="page-title">📄 أسبوع Creative Gene</div><div class="page-subtitle">حالة رفع وتقييم الملفات الأسبوعية</div></div></div>
<div class="card"><div class="card-body"><div class="grid grid-2">
<div class="form-group"><label class="form-label">بداية الأسبوع (السبت)</label><input type="date" class="form-control" id="cgw-date" value="${ws}"></div>
<div class="form-group"><label class="form-label">نهاية الأسبوع</label><input type="date" class="form-control" value="${weekEndStr(ws)}" disabled></div>
</div></div></div>
<div id="cgw-table"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>
<div class="page-header" style="margin-top:24px"><div><div class="page-title" style="font-size:18px">📊 سجل تقييمات Creative Gene</div><div class="page-subtitle">جميع التقييمات الأسبوعية السابقة</div></div></div>
${cgHistoryHTML()}`;
}
