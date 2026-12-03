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
const withEvals = data.filter(d => d.count > 0);
const totalEvals = data.reduce((s,d) => s+d.count, 0);
const avgOverall = withEvals.length ? Math.round(withEvals.reduce((s,d)=>s+d.avg,0)/withEvals.length*10)/10 : 0;
const topEmp = withEvals.length ? [...withEvals].sort((a,b)=>b.avg-a.avg)[0] : null;
const needCount = withEvals.filter(d => d.avg < 90).length;

const rows = data.map(d => `<tr>
<td><strong>${Utils.escape(d.employee_number)}</strong></td>
<td><div style="display:flex;align-items:center;gap:10px"><div class="user-avatar">${Utils.getInitials(d.name)}</div>${Utils.escape(d.name)}</div></td>
<td>${d.job_title?Utils.escape(d.job_title):'<span style="color:var(--muted)">—</span>'}</td>
<td>${Utils.escape(d.supervisor)}</td>
<td style="text-align:center">${d.count}</td>
<td style="text-align:center">${d.count>0?'<strong>'+d.avg+'%</strong>':'<span class="badge badge-info">لا يوجد</span>'}</td>
<td style="text-align:center;color:var(--success);font-weight:600">${d.count>0?d.high+'%':'-'}</td>
<td style="text-align:center;color:var(--danger);font-weight:600">${d.count>0?d.low+'%':'-'}</td>
<td>${d.count>0?Utils.gradeBadge(d.avg):'<span class="badge badge-info">لم يقيّم</span>'}</td>
</tr>`).join('');

return `
<div class="page-header">
<div><div class="page-title">📅 التقرير الشهري${deptObj?' — '+Utils.escape(deptObj.name):''}</div><div class="page-subtitle">${deptObj?'قسم '+Utils.escape(deptObj.name)+' — ':''}عرض النتائج النهائية للموظفين خلال الشهر</div></div>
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

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👥</div><div class="stat-value" style="color:white">${data.length}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجمالي الموظفين</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📋</div><div class="stat-value" style="color:white">${totalEvals}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">تقييمات هذا الشهر</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⭐</div><div class="stat-value" style="color:white">${avgOverall}%</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">متوسط الأداء</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🏆</div><div class="stat-value" style="color:white;font-size:14px;line-height:1.2">${topEmp?Utils.escape(topEmp.name):'-'}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">أفضل أداء${topEmp?' ('+topEmp.avg+'%)':''}</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⚠️</div><div class="stat-value" style="color:white">${needCount}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">يحتاجون متابعة</div></div>
</div>

${(()=>{
const oe = getOverallEval(data);
if (!oe.employees.length) return '';
const gc = miyarGrade(oe.finalAvg).color;
const gl = Utils.gradeLabel(oe.finalAvg);
return `
<div style="background:linear-gradient(135deg,#1B202C 0%,#202E4D 50%,#1D5BD8 100%);color:white;margin-bottom:20px;display:flex;align-items:center;padding:22px 28px;gap:22px;border-radius:14px;box-shadow:0 8px 25px rgba(27,32,44,0.3);flex-wrap:wrap">
<div style="font-size:54px">📊</div>
<div style="flex:1;min-width:200px">
<div style="font-size:13px;opacity:0.95;font-weight:600">مؤشر رئيسي لملخص التقرير الشهري للإدارة</div>
<div style="font-size:22px;font-weight:800;color:white;margin:4px 0">التقييم النهائي العام للموظفين</div>
<div style="font-size:13px;opacity:0.9">متوسط نتائج <strong>${oe.employees.length}</strong> موظف مقيم خلال ${arabicMonthName(currentMonth)} • <strong>${oe.totalEvals}</strong> تقييم</div>
</div>
<div style="text-align:center;background:rgba(255,255,255,0.18);padding:18px 30px;border-radius:14px;border:2px solid rgba(255,255,255,0.25)">
<div style="font-size:46px;font-weight:800;color:white;line-height:1">${oe.finalAvg}%</div>
<div style="font-size:12px;color:rgba(255,255,255,0.95);margin-top:6px;font-weight:700">${gl}</div>
</div>
</div>

<div class="card" style="margin-bottom:20px;border:2px solid #1B202C;background:linear-gradient(to bottom,#f8fafc,white)">
<div class="card-header" style="background:linear-gradient(135deg,#1B202C,#1D5BD8);color:white">
<div class="card-title" style="color:white">📊 التقييم العام للموظفين</div>
</div>
<div class="card-body" style="padding:14px 18px;background:#f1f5f9;border-bottom:1px solid var(--border);font-size:13px">
${miyarDistributionHTML(oe.distribution)}
${oe.deptSummary.length>1?`<div style="margin-top:10px"><strong>حسب القسم:</strong> ${oe.deptSummary.map(d => `${d.dept}: ${d.avg}% (${d.count})`).join(' • ')}</div>`:''}
</div>
<div style="overflow-x:auto">
<table class="table" style="margin:0">
<thead style="background:#f8fafc"><tr><th style="text-align:center">#</th><th>الرقم</th><th>الموظف</th><th>القسم</th><th>المشرف</th><th style="text-align:center">التقييمات</th><th style="text-align:center">المتوسط</th><th>التقدير</th></tr></thead>
<tbody>${oe.employees.map((e,i)=>`<tr>
<td style="text-align:center"><strong>${i+1}</strong></td>
<td><strong>${Utils.escape(e.employee_number)}</strong></td>
<td>${Utils.escape(e.name)}</td>
<td>${Utils.escape(e.department||'-')}</td>
<td>${Utils.escape(e.supervisor)}</td>
<td style="text-align:center">${e.count}</td>
<td style="text-align:center"><strong style="color:${miyarGrade(e.avg).color}">${e.avg}%</strong></td>
<td>${Utils.gradeBadge(e.avg)}</td>
</tr>`).join('')}</tbody>
<tfoot style="background:linear-gradient(to left,#e0e7ff,#f1f5f9);border-top:2px solid #1B202C">
<tr>
<td colspan="6" style="text-align:left;padding:14px 18px;font-weight:800;color:#1B202C">📊 التقييم النهائي العام (متوسط جميع الموظفين)</td>
<td style="text-align:center"><strong style="font-size:18px;color:${gc}">${oe.finalAvg}%</strong></td>
<td>${Utils.gradeBadge(oe.finalAvg)}</td>
</tr>
</tfoot>
</table>
</div>
</div>`;
})()}

${reportSupervisorTable(data)}
<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div class="grid grid-3" style="gap:12px">
<input type="text" class="form-control mr-filter" id="mr-search-name" placeholder="🔍 ابحث باسم الموظف...">
<input type="text" class="form-control mr-filter" id="mr-search-num" placeholder="🔢 ابحث بالرقم الوظيفي...">
<input type="text" class="form-control mr-filter" id="mr-search-sup" placeholder="👤 ابحث باسم المشرف...">
</div>
</div>
<div style="overflow-x:auto">
<table class="table" id="mr-table">
<thead><tr><th>الرقم الوظيفي</th><th>الموظف</th><th>المسمى</th><th>المشرف</th><th style="text-align:center">عدد التقييمات</th><th style="text-align:center">المتوسط الشهري</th><th style="text-align:center">أعلى</th><th style="text-align:center">أدنى</th><th>التقدير</th></tr></thead>
<tbody>${rows || '<tr><td colspan="9" style="text-align:center;padding:20px">لا يوجد موظفون</td></tr>'}</tbody>
</table>
</div>
</div>`;
}
