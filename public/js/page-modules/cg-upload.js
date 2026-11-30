'use strict';
function renderCgUpload() {
if (currentUser.role !== 'employee') return '<div class="alert alert-danger">غير مصرح</div>';
// بوّابة القسم: صفحة رفع التقييم لموظفي Creative Gene فقط (بناءً على department_id لا الاسم)
if (!(isCreativeGeneDept(currentUser.department_id) || currentUser.department_id === cgDeptId()))
return '<div class="alert alert-danger">غير مصرح — صفحة رفع التقييم مخصّصة لموظفي Creative Gene فقط.</div>';
const today = new Date().toISOString().substring(0, 10);
return `<div class="page-header"><div><div class="page-title">📤 رفع تقييم جديد</div><div class="page-subtitle">ارفع ملف تقييمك الأسبوعي (PDF) لإرساله إلى موظفة الجودة</div></div><button class="btn btn-secondary" data-nav="dashboard">← رجوع</button></div>
<form id="cgup-form"><div class="card"><div class="card-body">
<div class="grid grid-2">
<div class="form-group"><label class="form-label">من تاريخ *</label><input type="date" class="form-control" id="cgup-start" max="${today}"></div>
<div class="form-group"><label class="form-label">إلى تاريخ *</label><input type="date" class="form-control" id="cgup-end" max="${today}"></div>
</div>
<div id="cgup-daysnote" style="font-size:13px;margin:-4px 0 10px;min-height:18px"></div>
<div class="form-group"><label class="form-label">ملف PDF * <span style="color:var(--muted);font-size:12px">(الحد الأقصى 20 ميجابايت)</span></label><input type="file" class="form-control" id="cgup-file" accept="application/pdf"></div>
<div class="form-group"><label class="form-label">ملاحظات (اختياري)</label><textarea class="form-control" id="cgup-notes" rows="3" placeholder="أي ملاحظات ترغب بإضافتها للجودة..."></textarea></div>
<div style="display:flex;justify-content:flex-end;gap:10px"><button type="submit" class="btn btn-success" id="cgup-submit" style="padding:11px 24px">📤 إرسال الطلب</button></div>
</div></div></form>
<div class="page-header" style="margin-top:22px"><div class="page-title" style="font-size:16px">📋 طلباتي</div></div>
<div id="cgup-mylist"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
