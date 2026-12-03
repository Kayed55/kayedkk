'use strict';
function renderMonthlyReport() {
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'monthly-report') navigate('monthly-report', currentParams); });
const deptId = currentParams.dept ? parseInt(currentParams.dept) : null;
const deptObj = deptId ? (window._departments||[]).find(d => d.id === deptId) : null;
const months = reportMonthsFor('monthly-report',currentParams);
const now = new Date();
const currentMonth = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
const monthOpts = months.map(m => `<option value="${m}" ${m===currentMonth?'selected':''}>${arabicMonthName(m)}</option>`).join('');

const data = getMonthlyData(currentMonth, deptId);
return `
<div class="page-header">
<div><div class="page-title">📅 التقرير الشهري${deptObj?' — '+Utils.escape(deptObj.name):''}</div><div class="page-subtitle">${deptObj?'قسم '+Utils.escape(deptObj.name)+' — ':''}عرض النتائج النهائية للموظفين خلال الشهر${reportUsesWeeklyDates(currentParams)?' — حسب بداية أسبوع التقييم':''}</div></div>
<div style="display:flex;gap:8px">
<button class="btn btn-success" id="mr-export-xlsx">📊 تصدير Excel</button>
<button class="btn btn-danger" id="mr-export-pdf">📄 تصدير PDF</button>
</div>
</div>

<div class="card" style="margin-bottom:20px">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div class="grid grid-2" style="gap:14px;align-items:end">
<div class="form-group" style="margin:0">
<label class="form-label">اختر الشهر</label>
<select class="form-control" id="mr-month">${monthOpts}</select>
</div>
<div class="form-group" style="margin:0"><label class="form-label">المشرف</label><select class="form-control" id="mr-sup"><option value="">الكل</option>${reportSupervisorOptions(deptId,currentParams.sup)}</select></div>
<div style="font-size:14px;color:var(--muted);background:white;padding:10px 14px;border-radius:8px;border:1px solid var(--border)">
الشهر المعروض: <strong style="color:var(--primary)">${arabicMonthName(currentMonth)}</strong>
</div>
</div>
</div>
</div>

<div class="card" style="margin-bottom:20px"><div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div class="grid grid-3" style="gap:12px">
<input type="text" class="form-control mr-filter" id="mr-search-name" maxlength="200" value="${Utils.escape(currentParams.qname||'')}" placeholder="🔍 ابحث باسم الموظف...">
<input type="text" class="form-control mr-filter" id="mr-search-num" maxlength="200" value="${Utils.escape(currentParams.qnum||'')}" placeholder="🔢 ابحث بالرقم الوظيفي...">
<input type="text" class="form-control mr-filter" id="mr-search-sup" maxlength="200" value="${Utils.escape(currentParams.qsup||'')}" placeholder="👤 ابحث باسم المشرف...">
</div>
</div>
<button class="btn btn-secondary" id="mr-clear-search" style="margin:0 16px 12px">مسح البحث</button>
</div>
<div id="monthly-report-results">${monthlyReportResults(data,currentMonth)}</div>`;
}
