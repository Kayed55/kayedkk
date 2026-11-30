'use strict';
function renderDeletedUsers() {
  if (currentUser.role !== 'admin') return '<div class="alert alert-danger">هذه الشاشة للمدير فقط</div>';
  return `<div class="page-header"><div><div class="page-title">🗑 سجل المحذوفين نهائياً</div><div class="page-subtitle">أرشيف للسجل فقط — البيانات حُذفت نهائياً ولا يمكن استعادتها</div></div>
  <button class="btn btn-secondary" onclick="navigate('users')">← رجوع للمستخدمين</button></div>
  <div class="card"><div style="overflow-x:auto"><table class="table" id="deleted-users-table">
  <thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>القسم</th><th>تقييمات</th><th>ملفات</th><th>تاريخ الحذف</th><th>حذفه</th><th>السبب</th></tr></thead>
  <tbody><tr><td colspan="9" style="text-align:center;padding:20px">…جارٍ التحميل</td></tr></tbody></table></div></div>`;
}
