'use strict';
function renderViewEvaluation(id) {
const ev = DB.getEvaluation(id);
if (!ev) return '<div class="alert alert-danger">التقييم غير موجود أو لا تملك صلاحية عرضه</div>';
if (currentUser.role === 'employee' && ev.employee_id !== currentUser.id) {
return '<div class="alert alert-danger">ليس لديك صلاحية لعرض هذا التقييم</div>';
}

if (ev.template_type === 'task_based_weekly') return renderWeeklyView(ev);
if (ev.template_type === 'pdf_based_weekly') return renderPdfEvalView(ev);

const emp = DB.getUser(ev.employee_id);
const evr = DB.getUser(ev.evaluator_id);
const C = criteriaForEvaluation(ev);
const A = C.answers;

const sectionsHTML = C.sections.map(s => {
const score = (ev.section_scores && ev.section_scores[s.key] !== undefined) ? ev.section_scores[s.key] : 0;
return `
<div class="card">
<div class="card-header">
<div class="card-title">${Utils.escape(s.title)}</div>
<span class="badge ${score === s.weight ? 'badge-success' : score === 0 ? 'badge-danger' : 'badge-warning'}">${score} / ${s.weight}</span>
</div>
<div class="card-body" style="padding:0">
${s.subsections.map(sub => `
${s.subsections.length > 1 || s.type === 'non-critical' ? `<div class="subsection-title">${Utils.escape(sub.title)}</div>` : ''}
${sub.items.map(it => {
const ans = ev.items && ev.items[it.key];
let badge = '<span class="badge badge-warning">غير مسجّل</span>';
if (ans === A.OK) badge = '<span class="badge badge-success">✅ لا يوجد خطأ</span>';
if (ans === A.ERR) badge = '<span class="badge badge-danger">❌ يوجد خطأ</span>';
else if (ans === A.NA) badge = '<span class="badge badge-info">⚪ لا ينطبق</span>';
return `<div class="eval-item"><div class="eval-item-label">${Utils.escape(it.label)}</div><div>${badge}</div></div>`;
}).join('')}
`).join('')}
</div>
</div>`;
}).join('');

// تحقق من وجود اعتراض على هذا التقييم
const existingObj = DB.getObjections({ evaluation_id: ev.id }).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0];
const showObjButton = currentUser.role === 'employee' && ev.employee_id === currentUser.id && (!existingObj || (existingObj.status !== 'pending' && existingObj.status !== 'under_review'));
const showObjStatus = existingObj;

const _vDept = emp ? (window._departments||[]).find(d => d.id === emp.department_id) : null;
return `
<div class="page-header">
<div><div class="page-title">تقييم #${ev.id}</div><div class="page-subtitle">${Utils.escape(emp?emp.full_name:'-')} - ${Utils.formatDate(ev.evaluation_date)}</div></div>
<div style="display:flex;gap:10px;flex-wrap:wrap">
${Perms.can('edit_evaluation') || (currentUser.role === 'supervisor' && ev.evaluator_id === currentUser.id) ? `<button class="btn btn-warning" data-edit-eval="${ev.id}">✏️ تعديل</button>` : ''}
${Perms.can('approve_evaluation') && !ev.approved ? `<button class="btn btn-info" id="approve-eval-btn">✓ اعتماد التقييم</button>` : ''}
${ev.approved ? '<span class="badge badge-success" style="padding:8px 14px">✓ معتمد</span>' : ''}
${(currentUser.role === 'supervisor' && emp && emp.supervisor_name === currentUser.full_name) ? `<button class="btn btn-primary" id="sup-action-btn">⚖️ ${ev.supervisor_action?'تعديل إجراء المشرف':'تسجيل إجراء المشرف'}</button>` : ''}
${showObjButton ? `<button class="btn btn-warning" data-nav-newobj="${ev.id}">⚖️ تقديم اعتراض</button>` : ''}
${existingObj ? `<button class="btn btn-info" data-nav-obj="${existingObj.id}">⚖️ عرض الاعتراض (${Utils.escape(existingObj.ref_number)})</button>` : ''}
<button class="btn btn-success" id="single-xlsx">📊 Excel</button>
<button class="btn btn-danger" id="single-pdf">📄 PDF</button>
${_evalBackBtn(ev)}
</div>
</div>
<div class="card" style="margin-bottom:16px"><div class="card-body" style="padding:10px 14px;font-size:13px">المسمى: <strong>${jobTitleCell(emp)}</strong> &nbsp;|&nbsp; القسم: ${deptBadgeHTML(_vDept)} &nbsp;|&nbsp; النموذج المُستخدم: <strong>${usedTemplateLabel(ev)}</strong></div></div>
<div class="stats-grid">
<div class="stat-card"><div class="stat-icon" style="background:var(--primary)">👤</div><div class="stat-value" style="font-size:16px">${Utils.escape(emp?emp.full_name:'-')}</div><div class="stat-label">الموظف</div></div>
<div class="stat-card"><div class="stat-icon" style="background:var(--info)">👨‍💼</div><div class="stat-value" style="font-size:16px">${Utils.escape(evr?evr.full_name:'-')}</div><div class="stat-label">المقيِّم</div></div>
<div class="stat-card"><div class="stat-icon" style="background:var(--success)">⭐</div><div class="stat-value">${ev.percentage}%</div><div class="stat-label">${ev.total_score}/100 - ${Utils.gradeLabel(ev.percentage)}</div></div>
<div class="stat-card"><div class="stat-icon" style="background:${miyarGrade(ev.percentage).color}">${'▣'}</div><div class="stat-value" style="font-size:20px">${Utils.gradeLabel(ev.percentage)}</div><div class="stat-label">الحالة</div></div>
</div>
${renderCommDisplay(ev)}
${ev.notes ? `<div class="alert alert-info"><strong>ملاحظات إضافية:</strong> ${Utils.escape(ev.notes)}</div>` : ''}

${isPositiveObservation(ev) ? `
<div class="alert" style="background:linear-gradient(to left,#d1fae5,#ecfdf5);border:2px solid #10b981;color:#065f46;padding:14px 18px;margin-bottom:18px;border-radius:12px;display:flex;align-items:center;gap:14px">
<div style="font-size:36px">✅</div>
<div>
<div style="font-size:18px;font-weight:800;margin-bottom:4px">تقييم إيجابي - لا يوجد ملاحظات</div>
<div style="font-size:13px">تمت مراجعة أداء الموظف ولم يتم رصد أي ملاحظات أو أخطاء. الموظف أدى المهام المطلوبة بالشكل الصحيح.</div>
</div>
</div>` : ''}

<div class="grid grid-2" style="margin-bottom:20px">
<div class="card" style="border-right:4px solid ${isPositiveObservation(ev)?'var(--success)':'var(--info)'}">
<div class="card-header"><div class="card-title">🔍 الملاحظة المرصودة</div></div>
<div class="card-body">
<div style="font-size:16px;font-weight:700;color:${isPositiveObservation(ev)?'var(--success)':'var(--text)'}">${isPositiveObservation(ev) ? '✅ ' : ''}${Utils.escape(ev.observed_issue || ev.call_type || '-')}</div>
${ev.observed_issue === 'أخرى' && ev.observed_issue_other ? `<div style="margin-top:8px;color:var(--muted);background:#f1f5f9;padding:10px;border-radius:8px">${Utils.escape(ev.observed_issue_other)}</div>` : ''}
</div>
</div>
<div class="card" style="border-right:4px solid var(--warning)">
<div class="card-header"><div class="card-title">⚖️ الإجراء المتخذ (من قِبَل الجودة)</div></div>
<div class="card-body">
${ev.action_taken ? `
<div style="font-size:16px;font-weight:700;color:var(--text)">${Utils.escape(ev.action_taken)}</div>
${ev.action_taken === 'أخرى' && ev.action_taken_other ? `<div style="margin-top:8px;color:var(--muted);background:#f1f5f9;padding:10px;border-radius:8px">${Utils.escape(ev.action_taken_other)}</div>` : ''}
` : '<div style="color:var(--danger);font-weight:600">⚠️ لم يتم تحديد الإجراء بعد</div>'}
</div>
</div>
</div>

<div class="card" style="margin-bottom:20px;border-right:4px solid #1D5BD8">
<div class="card-header" style="background:linear-gradient(to left,#ede9fe,transparent)"><div class="card-title">👨‍💼 إجراء المشرف</div></div>
<div class="card-body">
${ev.supervisor_action ? `
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin-bottom:14px">
<div style="background:#f8fafc;padding:12px;border-radius:8px">
<div style="font-size:12px;color:var(--muted);margin-bottom:4px">الإجراء</div>
<div style="font-weight:700;color:#0E1A33">⚖️ ${Utils.escape(ev.supervisor_action === 'أخرى' ? (ev.supervisor_action_other||'أخرى') : ev.supervisor_action)}</div>
</div>
<div style="background:#f8fafc;padding:12px;border-radius:8px">
<div style="font-size:12px;color:var(--muted);margin-bottom:4px">المشرف</div>
<div style="font-weight:700">👤 ${Utils.escape(ev.supervisor_action_by_name||'-')}</div>
</div>
<div style="background:#f8fafc;padding:12px;border-radius:8px">
<div style="font-size:12px;color:var(--muted);margin-bottom:4px">التاريخ والوقت</div>
<div style="font-weight:700">📅 ${Utils.formatDateTime(ev.supervisor_action_at)}</div>
</div>
</div>
${ev.supervisor_notes ? `<div style="background:#fef3c7;border-right:3px solid var(--warning);padding:12px;border-radius:8px"><strong>ملاحظات / توصيات المشرف:</strong><br>${Utils.escape(ev.supervisor_notes).replace(/\n/g,'<br>')}</div>` : ''}
` : `<div style="text-align:center;padding:20px;color:var(--muted)">
<div style="font-size:32px;margin-bottom:8px">⏳</div>
لم يتم تسجيل إجراء المشرف بعد
${(currentUser.role === 'supervisor' && emp && emp.supervisor_name === currentUser.full_name) ? '<div style="margin-top:10px"><button class="btn btn-primary btn-sm" id="sup-action-empty-btn">⚖️ تسجيل الإجراء الآن</button></div>' : ''}
</div>`}
</div>
</div>

${sectionsHTML}`;
}
