'use strict';
function renderReports() {
if (currentUser.role === 'employee') return '<div class="alert alert-danger"> غير مصرح لك بعرض التقارير</div>';
const mId = mahzamDeptId(), cId = cgDeptId(), aId = azwaDeptId();
const isSup = currentUser.role === 'supervisor';
const supEmps = isSup ? DB.getUsers({ role:'employee' }).filter(e => e.supervisor_id === currentUser.id || e.supervisor_name === currentUser.full_name) : [];
const supDepts = new Set(supEmps.map(e => e.department_id));
let tabs = [];
if (!isSup) { tabs = [{k:'mahzam',l:' تقارير محزم'},{k:'cg',l:' تقارير Creative Gene'}]; if (aId!=null) tabs.push({k:'azwa',l:' تقارير عزوة'}); }
else { if (supDepts.has(mId)) tabs.push({k:'mahzam',l:' تقارير محزم'}); if (supDepts.has(cId)) tabs.push({k:'cg',l:' تقارير Creative Gene'}); if (aId!=null && supDepts.has(aId)) tabs.push({k:'azwa',l:' تقارير عزوة'}); }
if (!tabs.length) tabs = [{k:'mahzam',l:' تقارير محزم'}];
let tab = currentParams.reportTab;
if (!tab || !tabs.some(t => t.k === tab)) {
tab = (isSup && supDepts.has(cId) && !supDepts.has(mId)) ? 'cg' : 'mahzam';
if (!tabs.some(t => t.k === tab)) tab = tabs[0].k;
}
window._reportTab = tab;
const tabBar = tabs.length > 1 ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:16px"><strong>الشركة</strong>${tabs.map(t => `<button class="btn ${tab===t.k?'btn-primary':'btn-secondary'}" onclick="changeReportCompany('${t.k}')">${t.l}</button>`).join('')}</div>` : '';
return tabBar + (tab === 'cg' ? renderCgReports() : renderMahzamReports());
}
