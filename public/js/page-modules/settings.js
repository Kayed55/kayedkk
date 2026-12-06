'use strict';
function renderSettings(activeTab) {
// حارس: الإعدادات لـ admin و quality_officer فقط
if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'quality_officer')) {
return '<div class="alert alert-danger"> غير مصرح لك بالوصول لهذه الصفحة</div>';
}
const isAdmin = currentUser.role === 'admin';
// تبويب "تعديل التقييمات" (يحوي الحذف) للأدمن فقط
const tabs = [
{ key:'form', label:' نموذج محزم', icon:"task_alt" },
{ key:'weights', label:' النقاط والأوزان', icon:"target" },
{ key:'cg', label:' نموذج Creative Gene', icon:"palette" }
];
if (isAdmin) tabs.push({ key:'evals', label:' تعديل التقييمات', icon:"edit" });
// موظف الجودة لا يصل لتبويب evals — حوّله لـ form
if (activeTab === 'evals' && !isAdmin) activeTab = 'form';
const tabsHTML = tabs.map(t => `
<a class="btn ${activeTab === t.key ? 'btn-primary' : 'btn-secondary'}" href="${MiyarRoutes.url('settings',{tab:t.key})}" data-nav="settings" data-navparams='{"tab":"${t.key}"}'>${t.label}</a>
`).join('');

let body = '';
if (activeTab === 'form') body = renderSettingsForm();
else if (activeTab === 'weights') body = renderSettingsWeights();
else if (activeTab === 'cg') body = renderSettingsCg();
else if (activeTab === 'evals' && isAdmin) body = renderSettingsEvals();

return `
<div class="page-header">
<div><div class="page-title"> الإعدادات</div><div class="page-subtitle">تخصيص نموذج التقييم وإدارته</div></div>
${activeTab === 'cg' ? '' : '<button class="btn btn-danger" id="reset-criteria-btn"> استعادة الإعدادات الافتراضية</button>'}
</div>
<div style="display:flex;gap:10px;margin-bottom:20px;flex-wrap:wrap">${tabsHTML}</div>
${body}`;
}
