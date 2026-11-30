'use strict';
function renderDashboard() {
const greeting = (() => {
const h = new Date().getHours();
if (h < 12) return 'صباح الخير';
if (h < 17) return 'مساء الخير';
return 'مساء الخير';
})();

const welcomeBanner = `<div class="dashboard-heading"><div><div class="page-subtitle">${new Date().toLocaleDateString('ar-SA',{weekday:'long',year:'numeric',month:'long',day:'numeric'})}</div><h1>${greeting}، ${Utils.escape(currentUser.full_name)}</h1></div>${dashQuickAction()}</div>`;

return `
${welcomeBanner}
${sectionCardsHTML()}
${currentUser.role === 'admin' ? cgNoSupervisorCardHTML() : ''}
<div id="dash-body"><div class="card"><div class="card-body" style="text-align:center;padding:44px"><div class="spinner"></div><div style="margin-top:12px;color:var(--muted)">جارٍ تحميل الإحصائيات…</div></div></div></div>`;
}
