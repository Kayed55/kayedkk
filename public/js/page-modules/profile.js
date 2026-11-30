'use strict';
function renderProfile() {
const u = DB.getUser(currentUser.id);
return `
<div class="page-header">
<div><div class="page-title">الملف الشخصي</div><div class="page-subtitle">إدارة بياناتك الشخصية</div></div>
</div>
<div class="grid grid-2">
<div class="card">
<div class="card-header"><div class="card-title">👤 البيانات الشخصية</div></div>
<div class="card-body">
<form id="profile-form">
<div class="form-group"><label class="form-label">الاسم الكامل</label><input class="form-control" id="pf-name" value="${Utils.escape(u.full_name)}"></div>
<div class="form-group"><label class="form-label">البريد الإلكتروني</label><input type="email" class="form-control" id="pf-email" value="${Utils.escape(u.email||'')}"></div>
<div class="form-group"><label class="form-label">رقم الجوال</label><input class="form-control" id="pf-phone" value="${Utils.escape(u.phone||'')}"></div>
<div class="form-group"><label class="form-label">القسم</label><input class="form-control" value="${Utils.escape(u.department||'')}" disabled></div>
<div class="form-group"><label class="form-label">الدور</label><input class="form-control" value="${Utils.roleLabel(u.role)}" disabled></div>
<button type="submit" class="btn btn-primary">💾 حفظ التعديلات</button>
</form>
</div>
</div>
<div class="card">
<div class="card-header"><div class="card-title">🔒 تغيير كلمة المرور</div></div>
<div class="card-body">
${u.must_change_password ? '<div class="alert alert-warning" style="margin-bottom:14px">⚠️ يجب تغيير كلمة المرور المؤقتة قبل المتابعة</div>' : ''}
<form id="pw-form">
<div class="form-group"><label class="form-label">كلمة المرور الحالية</label><input type="password" class="form-control" id="pw-cur" required autocomplete="current-password"></div>
<div class="form-group"><label class="form-label">كلمة المرور الجديدة</label><input type="password" class="form-control" id="pw-new" required autocomplete="new-password"></div>
<div class="form-group"><label class="form-label">تأكيد كلمة المرور</label><input type="password" class="form-control" id="pw-conf" required autocomplete="new-password"></div>
<div style="background:#f1f5f9;padding:12px;border-radius:8px;font-size:13px;color:var(--muted);margin-bottom:14px;border-right:3px solid var(--primary)">
<strong style="color:var(--text)">سياسة كلمة المرور:</strong>
<ul style="margin:6px 0 0 18px;padding:0;list-style:disc inside">
<li>8 أحرف على الأقل</li>
<li>حرف واحد على الأقل (A-Z, a-z)</li>
<li>رقم واحد على الأقل (0-9)</li>
<li>رمز خاص واحد على الأقل (@!#$%^&*)</li>
</ul>
</div>
<button type="submit" class="btn btn-warning">🔑 تغيير كلمة المرور</button>
</form>
</div>
</div>
<div class="card">
<div class="card-header"><div class="card-title">🔔 إشعارات البريد الإلكتروني</div></div>
<div class="card-body">
<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
<div><div style="font-weight:600">استقبال الإشعارات عبر البريد</div><div style="font-size:12px;color:var(--muted)">إشعار عند اعتماد تقييمك + تذكير أسبوعي إن لم ترفع تقييمك.</div></div>
<label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="pf-email-notif" ${u.email_notifications_enabled!==false?'checked':''} style="width:20px;height:20px"> <span id="pf-email-notif-lbl" style="font-weight:700;color:${u.email_notifications_enabled!==false?'var(--success)':'var(--muted)'}">${u.email_notifications_enabled!==false?'مُفعّلة':'معطّلة'}</span></label>
</div>
</div>
</div>
</div>`;
}
