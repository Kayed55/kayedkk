'use strict';
function renderViewObjection(id) {
const o = DB.getObjection(parseInt(id));
if (!o) return '<div class="alert alert-danger">الاعتراض غير موجود</div>';
const emp = DB.getUser(o.employee_id);
const ev = evaluationSummaries().find(e => e.id === o.evaluation_id);
const isOwner = currentUser.id === o.employee_id;
const canManage = Perms.can('manage_objections');
const supName = emp ? emp.supervisor_name : '';
const canSupervisorView = currentUser.role === 'supervisor' && currentUser.full_name === supName;

if (!isOwner && !canManage && !canSupervisorView) return '<div class="alert alert-danger">غير مصرح لك بعرض هذا الاعتراض</div>';

const isOpen = o.status === 'pending' || o.status === 'under_review';
const commentsHTML = (o.comments || []).map(c => `
<div style="background:${c.is_resolution?'#fef3c7':'#f8fafc'};padding:12px 16px;border-right:3px solid ${c.is_resolution?'var(--warning)':'var(--primary)'};border-radius:6px;margin-bottom:10px">
<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
<div><strong>${Utils.escape(c.user_name)}</strong> <span style="font-size:12px;color:var(--muted)">${Utils.roleLabel(c.role)}</span></div>
<div style="font-size:12px;color:var(--muted)">${Utils.formatDateTime(c.created_at)}</div>
</div>
<div>${Utils.escape(c.text)}</div>
${c.is_resolution ? '<div style="margin-top:6px"><span class="badge badge-warning">قرار البت</span></div>' : ''}
</div>`).join('');

const attachHTML = (o.attachments || []).map((a, i) => `
<button type="button" class="btn btn-secondary" data-objection-file="${i}">📎 ${Utils.escape(a.name)} (${Utils.formatBytes(a.size)})</button>
`).join('');

const resolveButtons = (canManage && isOpen) ? `
<div class="card" style="margin-top:20px;border:2px solid var(--warning)">
<div class="card-header" style="background:#fef3c7"><div class="card-title">⚖️ البت في الاعتراض</div></div>
<div class="card-body">
<div class="form-group">
<label class="form-label">رد موظف الجودة <span style="color:var(--danger)">*</span></label>
<textarea class="form-control" id="obj-response" rows="4" placeholder="اكتب الرد على الاعتراض..."></textarea>
</div>
${o.status === 'pending' ? `<button class="btn btn-info" id="obj-mark-review" style="margin-left:8px">🔍 تحت المراجعة</button>` : ''}
<button class="btn btn-success" id="obj-accept">✓ قبول الاعتراض</button>
<button class="btn btn-danger" id="obj-reject">✗ رفض الاعتراض</button>
</div>
</div>` : '';

const addCommentArea = (isOpen && (canManage || isOwner || canSupervisorView)) ? `
<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">💬 إضافة تعليق</div></div>
<div class="card-body">
<div class="form-group">
<textarea class="form-control" id="obj-comment" rows="3" placeholder="اكتب تعليقك..."></textarea>
</div>
<button class="btn btn-primary" id="obj-add-comment">إضافة تعليق</button>
</div>
</div>` : '';

return `
<div class="page-header">
<div>
<div class="page-title">⚖️ ${Utils.escape(o.ref_number)}</div>
<div class="page-subtitle">اعتراض على التقييم #${o.evaluation_id} - ${Utils.formatDate(o.created_at)}</div>
</div>
<button class="btn btn-secondary" data-nav="objections">← رجوع</button>
</div>

<div class="grid grid-2">
<div class="card">
<div class="card-header"><div class="card-title">📋 معلومات الاعتراض</div></div>
<div class="card-body">
<div style="margin-bottom:14px"><strong>الرقم المرجعي:</strong> <span style="color:var(--primary);font-weight:800">${Utils.escape(o.ref_number)}</span></div>
<div style="margin-bottom:14px"><strong>الموظف:</strong> ${Utils.escape(emp?emp.full_name:'-')} (${Utils.escape(emp?emp.employee_number:'-')})</div>
<div style="margin-bottom:14px"><strong>المشرف:</strong> ${Utils.escape(emp?emp.supervisor_name:'-')}</div>
<div style="margin-bottom:14px"><strong>التقييم:</strong> #${o.evaluation_id} - ${ev?ev.percentage+'%':'-'}</div>
<div style="margin-bottom:14px"><strong>الحالة:</strong> ${Utils.objectionStatus(o.status)}</div>
<div style="margin-bottom:14px"><strong>تاريخ التقديم:</strong> ${Utils.formatDateTime(o.created_at)}</div>
${o.resolved_at ? `<div style="margin-bottom:14px"><strong>تاريخ البت:</strong> ${Utils.formatDateTime(o.resolved_at)}</div>` : ''}
${o.resolved_by ? `<div style="margin-bottom:14px"><strong>تم البت بواسطة:</strong> ${Utils.escape((DB.getUser(o.resolved_by)||{}).full_name||'-')}</div>` : ''}
</div>
</div>

<div class="card">
<div class="card-header"><div class="card-title">📝 سبب الاعتراض</div></div>
<div class="card-body">
<div style="background:#f8fafc;padding:14px;border-radius:8px;line-height:1.8;white-space:pre-wrap">${Utils.escape(o.reason)}</div>
${attachHTML ? `<div style="margin-top:14px"><strong>المرفقات:</strong><div style="margin-top:8px">${attachHTML}</div></div>` : ''}
</div>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">💬 سجل التعليقات والإجراءات (${(o.comments||[]).length})</div></div>
<div class="card-body">
${commentsHTML || '<div style="text-align:center;color:var(--muted);padding:14px">لا توجد تعليقات بعد</div>'}
</div>
</div>

${resolveButtons}
${addCommentArea}
`;
}
