'use strict';
function renderNotificationsPage() {
const notifs = DB.getNotifications(currentUser.id);
// تعليم مقروءة: محلياً فوراً + على الخادم عبر RPC (fire-and-forget)
try { (DB.data.notifications||[]).forEach(n => { if (n.user_id === currentUser.id) n.is_read = true; }); } catch(_){}
if (window.sb && window.sb.rpc) { try { window.sb.rpc('mark_notifications_read', { p_session_token: (window.getSessionToken ? window.getSessionToken() : null) }).then(function(){},function(){}); } catch(_){} }
else { DB.markAllRead(currentUser.id); }

return `
<div class="page-header">
<div><div class="page-title">الإشعارات</div><div class="page-subtitle">${notifs.length} إشعار</div></div>
</div>
<div class="card">
${notifs.length ? notifs.map(n => `
<div style="padding:14px 18px;border-bottom:1px solid var(--border);${n.is_read?'':'background:#fefce8'}">
<div style="display:flex;justify-content:space-between;align-items:start;gap:14px">
<div style="flex:1"><div style="font-weight:700;margin-bottom:4px">${Utils.escape(Utils.withoutEmoji(n.title))}</div><div style="color:var(--muted);font-size:14px">${Utils.escape(Utils.withoutEmoji(n.message))}</div></div>
<div style="font-size:12px;color:var(--muted);white-space:nowrap">${Utils.timeAgo(n.created_at)}</div>
</div>
</div>`).join('') : '<div style="padding:30px;text-align:center;color:var(--muted)">لا توجد إشعارات</div>'}
</div>`;
}
