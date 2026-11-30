/*!
 * نظام الجودة للتدريب والتقييم - شركة محزم
 *
 * Module: UI Pages & Exports
 * Contains: Routing, Login, Layout, Dashboard, Employees, Evaluations,
 *           Reports, Objections, Audit Log, Users, Profile, Settings,
 *           PDF & Excel export utilities
 *
 * @module pages
 * @copyright (c) 2026 Mahzam Co.
 */
'use strict';

// ============================================
// State + Router
// ============================================
let currentUser = null;
let currentPage = 'login';
let currentParams = {};
let charts = [];
// تنقّل الأقسام: تتبّع التعديلات غير المحفوظة + حارس "آخر طلب يفوز" + debounce
let _formDirty = false;
let _navToken = 0;
let _routeVersion = 0;
let _navDebounce = null;
const _FORM_PAGES = ['new-evaluation', 'edit-evaluation', 'cg-upload', 'cg-eval', 'new-objection', 'profile', 'settings', 'departments'];
function hasUnsavedWork() { return _formDirty || !!document.querySelector('#modal-container .modal-overlay'); }
window.addEventListener('beforeunload', e => { if (hasUnsavedWork()) { e.preventDefault(); e.returnValue=''; } });
// عناوين الأقسام — تُستخدم في الشريط العلوي وفي عنوان تبويب المتصفّح
const PAGE_TITLES = {dashboard:'لوحة التحكم', employees:'إدارة الموظفين', 'view-employee':'بيانات الموظف', evaluations:'التقييمات', 'new-evaluation':'تقييم جديد', 'cg-week':'أسبوع Creative Gene', 'cg-eval':'تفاصيل تقييم Creative Gene', 'cg-objections':'اعتراضات Creative Gene', 'cg-my-team':'موظفوني — Creative Gene', 'cg-frequent-errors':'المعايير الأدنى أداءً — Creative Gene', 'cg-actions-report':'تقرير الإجراءات — Creative Gene', 'cg-upload':'رفع تقييم جديد', 'cg-requests':'طلبات التقييم — Creative Gene', 'cg-pending-approval':'بانتظار الاعتماد — Creative Gene', 'view-evaluation':'تفاصيل التقييم', 'edit-evaluation':'تعديل التقييم', reports:'التقارير', 'monthly-report':'التقرير الشهري', 'actions-report':'تقرير الإجراءات المتخذة', 'errors-report':'الأخطاء المتكررة الشهرية', objections:'الاعتراضات', 'view-objection':'تفاصيل الاعتراض', 'new-objection':'تقديم اعتراض', 'audit-log':'سجل العمليات', 'quality-report':'تقرير الجودة', users:'إدارة المستخدمين', 'deleted-users':'المستخدمون المحذوفون', profile:'الملف الشخصي', notifications:'الإشعارات', settings:'الإعدادات', login:'تسجيل الدخول'};

function destroyCharts() {
charts.forEach(c => { try { c.destroy(); } catch(e){} });
charts = [];
}

function navigate(page, params={}, options={}) {
if(page==='settings' && params.tab==='evals'){page='evaluations';params={};}
const routes = window.MiyarRoutes;
if (routes) params = routes.normalize(page, params);
const routeVersion = ++_routeVersion;
destroyCharts();
_formDirty = false;   // صفحة جديدة = لا تعديلات معلّقة
currentPage = page;
currentParams = params;
// عنوان تبويب المتصفّح يتغيّر حسب القسم
document.title = (PAGE_TITLES[page] ? PAGE_TITLES[page] + ' | ' : '') + 'مِعيار — نظام الجودة';
if(page==='section-home')document.title='قسم '+(routes?.sections[params.section]?.name||'')+' | مِعيار';
if(page==='admin-home')document.title='الإدارة | مِعيار';
if(page==='not-found')document.title='الصفحة غير موجودة | مِعيار';
const app = document.getElementById('app');

if (page === 'login') { if(routes)routes.commit(page,params,options.history); app.innerHTML = renderLogin(); attachLogin(); return; }
if (!currentUser) { navigate('login'); return; }
if (routes) routes.commit(page,params,options.history);

if (params.section && routes && routes.dept(params.section)==null) {
  app.innerHTML=renderLayout('<div class="alert alert-danger">تعذّر العثور على بيانات القسم. أعد تحميل الصفحة للمحاولة مجددًا.</div>');
  attachLayoutHandlers();
  return;
}

if (window.PageModules && !PageModules.ready(page)) {
  app.innerHTML = renderLayout('<div class="card"><div class="card-body" id="page-loading" role="status">جاري فتح الصفحة…</div></div>');
  attachLayoutHandlers();
  const host = document.getElementById('page-loading');
  PageModules.load(page).then(() => { if(routeVersion===_routeVersion) navigate(page,params,{history:'replace'}); }).catch(() => {
    if(routeVersion!==_routeVersion || !host.isConnected)return;
    host.innerHTML='تعذّر فتح الصفحة. <button class="btn btn-secondary">إعادة المحاولة</button>';
    host.querySelector('button').onclick=()=>navigate(page,params,{history:'replace'});
  });
  return;
}

const sync = window.SupabaseSync;
let refreshTables = [];
if (window.sb && sync && getSessionToken()) {
  const required = sync.tablesForPage(page, params);
  const missing = required.filter(table => !sync._tableAppliedSeq[table]);
  refreshTables = required.filter(table => !missing.includes(table) && Date.now() - (sync._tableLoadedAt[table] || 0) > SUPABASE_CONFIG.syncInterval);
  const detailId = sync.detailIdForPage(page, params);
  const needsDetail = detailId && Date.now() - Math.max(sync._detailLoadedAt[detailId] || 0, sync._tableLoadedAt.evaluations || 0) > SUPABASE_CONFIG.syncInterval;
  if (missing.length || needsDetail) {
    app.innerHTML = renderLayout('<div class="card"><div class="card-body" role="status" id="section-loading">جاري تحميل بيانات القسم…</div></div>');
    attachLayoutHandlers();
    const status = document.getElementById('section-loading');
    const jobs = [];
    if (missing.length) jobs.push(sync.pullAll(false, missing));
    if (needsDetail) jobs.push(sync.loadEvaluation(detailId));
    Promise.all(jobs).then(results => {
      if (!status.isConnected || routeVersion !== _routeVersion) return;
      if (results.every(Boolean) && missing.every(table => sync._tableAppliedSeq[table])) {
        navigate(page, params, {history:'replace'});
      } else {
        status.innerHTML = 'تعذّر تحميل بيانات القسم. <button class="btn btn-secondary">إعادة المحاولة</button>';
        status.querySelector('button').onclick = () => navigate(page, params, {history:'replace'});
      }
    });
    return;
  }
}

const pages = {
'section-home': renderSectionHome,
'admin-home': renderAdminHome,
'not-found': renderNotFound,
'dashboard': () => renderDashboard(),
'employees': () => renderEmployees(),
'view-employee': () => renderViewEmployee(params.id),
'evaluations': () => renderEvaluations(),
'new-evaluation': () => renderNewEvaluation(params.dept),
'cg-week': () => renderCgWeek(params.week),
'cg-eval': () => renderCgEvaluation(params.id),   // ★ #70
'cg-objections': () => renderCgObjections(),
'cg-my-team': () => renderCgMyTeam(),
'cg-frequent-errors': () => renderCgFrequentErrors(),
'cg-actions-report': () => renderCgActionsReport(),
'cg-upload': () => renderCgUpload(),
'cg-requests': () => renderCgRequests(),
'cg-pending-approval': () => renderCgPending(),
'view-evaluation': () => renderViewEvaluation(params.id),
'edit-evaluation': () => renderEditEvaluation(params.id),
'reports': () => renderReports(),
'monthly-report': () => renderMonthlyReport(),
'actions-report': () => renderActionsReport(),
'errors-report': () => renderErrorsReport(),
'objections': () => renderObjections(),
'view-objection': () => renderViewObjection(params.id),
'new-objection': () => renderNewObjection(params.evaluation_id),
'audit-log': () => renderAuditLog(),
'quality-report': () => renderQualityReport(),
'users': () => renderUsersAdmin(),
'deleted-users': () => renderDeletedUsers(),
'departments': () => renderDepartments(params.tab || 'depts', params.dept),
'profile': () => renderProfile(),
'notifications': () => renderNotificationsPage(),
'settings': () => renderSettings(params.tab || 'form')
};
const fn = pages[page] || pages['dashboard'];
app.innerHTML = renderLayout(fn());
attachLayoutHandlers();
attachPageHandlers(page);
// Already-authorized list content stays interactive during background refresh.
// First loads and detail forms still wait for their required authoritative read.
if (refreshTables.length) {
  const content = document.querySelector('.content');
  const notice = document.createElement('div');
  notice.className = 'alert alert-info';
  notice.setAttribute('role', 'status');
  notice.textContent = 'جارٍ تحديث البيانات…';
  content.prepend(notice);
  const version = sync._dataVersion;
  sync.pullAll(false, refreshTables).then(ok => {
    if (routeVersion !== _routeVersion || !notice.isConnected) return;
    if (!ok) {
      notice.textContent = 'تعذّر التحديث؛ المعروض آخر بيانات محمّلة. ';
      const retry = document.createElement('button');
      retry.className = 'btn btn-secondary btn-sm';
      retry.textContent = 'إعادة المحاولة';
      retry.onclick = () => navigate(page, params, {history:'replace'});
      notice.append(retry);
      return;
    }
    notice.remove();
    if (version !== sync._dataVersion && !_FORM_PAGES.includes(page) && !hasUnsavedWork() &&
        !Array.from(document.querySelectorAll('.content input[type=search], .content input[id*=search]')).some(el => el.value)) navigate(page, params, {history:'replace'});
  });
}
}

// ============================================
// جلسة المصادقة (المرحلة 1): رمز الخادم في localStorage
// ============================================
// يُرجع رمز الجلسة الصالح، أو null إن لم يوجد/انتهى.
function getSessionToken() {
const token = localStorage.getItem('mahzam_session_token');
if (!token) return null;
const exp = localStorage.getItem('mahzam_session_expires_at');
if (exp && new Date(exp).getTime() <= Date.now()) { clearSession(); return null; }
return token;
}
// مسح بيانات الجلسة (عند الخروج اليدوي أو انتهاء الرمز / 401 مستقبلي).
function clearSession() {
localStorage.removeItem('mahzam_session_token');
localStorage.removeItem('mahzam_session_expires_at');
}
if (typeof window !== 'undefined') { window.getSessionToken = getSessionToken; window.clearSession = clearSession; }

async function logout() {
const token = getSessionToken();
if (window.SupabaseSync) {
  window.SupabaseSync.suspended = true;
  window.SupabaseSync._appliedSeq = ++window.SupabaseSync._pullSeq;
}
currentUser = null;
localStorage.removeItem('qe_current_user');
clearSession();
navigate('login');
const revoke = token && window.sb ? Promise.resolve(window.sb.rpc('logout_session', { p_token: token })).catch(error=>({error})) : Promise.resolve({error:null});
try { if (typeof DB !== 'undefined' && DB.clearPrivateCache) await DB.clearPrivateCache(); }
catch (_) { Toast.error('تعذر مسح ذاكرة الجهاز؛ أغلق المتصفح وامسح بيانات الموقع.'); }
try { const result = await revoke; if (result.error) throw result.error; }
catch (_) { Toast.error('تم الخروج من الجهاز، لكن تعذر إلغاء الجلسة على الخادم. اطلب من مسؤول النظام إبطال جلسات حسابك.'); }
}

// تسجيل حدث عميل في التدقيق عبر RPC (fire-and-forget) — بديل addAudit بعد سحب anon
function logEvent(action, details, entityType, entityId) {
try {
if (window.sb && window.sb.rpc) {
window.sb.rpc('log_event', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_action: action, p_entity_type: entityType || 'login',
p_entity_id: (entityId == null ? null : entityId), p_details: details || ''
}).then(function(){}, function(){});
} else if (typeof DB !== 'undefined' && DB.addAudit) {
DB.addAudit({ action: action, entity_type: entityType || 'login', entity_id: entityId || null, details: details });
}
} catch (_) {}
}

// ============================================
// تنقّل الأقسام (القائمة الجانبية): جلب طازج + مؤشّر تحميل + حُرّاس
// ============================================
// تتبّع وجود تعديلات غير محفوظة داخل صفحات النماذج فقط (يُربط مرّة واحدة)
if (!window.__dirtyTrackerBound) {
window.__dirtyTrackerBound = true;
const markDirty = e => {
if (e.target && e.target.closest && _FORM_PAGES.indexOf(currentPage) !== -1 && e.target.closest('.content')) {
_formDirty = true;
}
};
document.addEventListener('input', markDirty);
document.addEventListener('change', markDirty);
}

// نقطة الدخول الموحّدة من القائمة الجانبية — ★ #67-A: تنفيذ فوري (leading-edge) بدل تأخير 200ms
//   (الرسم صار رخيصاً — لا سحب حاجب — فلا داعي لتأخير كل تنقّل؛ نحرس فقط ضد النقر المزدوج السريع).
function navigateToSection(page, params) {
if (_navDebounce) return;                        // تجاهل نقرة مكرّرة خلال نافذة 150ms
_navDebounce = setTimeout(() => { _navDebounce = null; }, 150);
_doNavigateToSection(page, params || {});
}

// ★ #67-A (Blocker fix): رسم فوري من DB.data — أُزيل السحب الحاجب pullAll(true) + spinner «جاري تحميل أحدث البيانات» + _sectionError.
//   الطزاجة مغطّاة بطبقتين: Realtime (#65: evaluations/users/notifications/objections) + autosync كل 120s.
//   النتيجة: تنقّل فوري (<200ms، رسم من الذاكرة) + صفر حِمل DB لكل تنقّل (يحترم هدف #65: CPU ≤25%).
function _doNavigateToSection(page, params) {
// حارس التعديلات غير المحفوظة (يبقى)
if (_formDirty && !confirm('لديك تعديلات لم تُحفظ. هل تريد المغادرة دون حفظ؟')) return;
_formDirty = false;
navigate(page, params);   // رسم فوري من DB.data
}

function _sectionError(page, params) {
const c = document.querySelector('.content');
if (!c) return;
const err = (window.SupabaseSync && window.SupabaseSync._lastPullError) || null;
const detail = err
  ? `الجدول: ${err.table} · الرمز: ${err.status || '—'}\nالخطأ: ${err.message}\nالوقت: ${err.at}`
  : 'لا تفاصيل إضافية (قد يكون انقطاع اتصال مؤقت).';
const detailHtml = err
  ? `<div style="color:var(--muted);font-size:12px;margin-top:6px">الجدول المتعذّر: <b>${err.table}</b> · الرمز: <b>${err.status||'—'}</b></div>`
  : '';
c.innerHTML = `<div class="section-error"><div style="font-size:44px">⚠️</div>
<div style="font-weight:800;font-size:16px">تعذّر تحميل البيانات</div>
<div style="color:var(--muted);font-size:13px">تحقّق من اتصال الإنترنت ثم أعد المحاولة.</div>
${detailHtml}
<div style="display:flex;gap:8px;justify-content:center;margin-top:10px">
<button class="btn btn-primary" id="sec-retry">🔄 إعادة المحاولة</button>
<button class="btn btn-secondary" id="sec-copy">📋 نسخ تفاصيل الخطأ</button></div></div>`;
const r = document.getElementById('sec-retry');
if (r) r.addEventListener('click', () => navigateToSection(page, params));
const cp = document.getElementById('sec-copy');
if (cp) cp.addEventListener('click', () => {
  const txt = `[pullAll error]\n${detail}\nUA: ${(navigator&&navigator.userAgent)||''}`;
  try { navigator.clipboard.writeText(txt); if (window.Toast && Toast.success) Toast.success('نُسخت تفاصيل الخطأ'); }
  catch(_) { window.prompt('انسخ التفاصيل:', txt); }
});
}

// مربّع تأكيد خطر (زر تأكيد أحمر + إلغاء) — يُرجع Promise<boolean>
function confirmDanger(message, confirmLabel) {
return new Promise(resolve => {
const body = `<div style="font-size:15px;line-height:1.9;color:var(--text)">${message}</div>`;
const footer = `<button class="btn btn-secondary" id="cd-cancel">إلغاء</button><button class="btn btn-danger" id="cd-ok">${confirmLabel||'🗑️ حذف نهائي'}</button>`;
Modal.show('⚠️ تأكيد الحذف', body, footer);
let done = false;
const finish = v => { if (done) return; done = true; Modal.close(); resolve(v); };
const ok = document.getElementById('cd-ok');
const cancel = document.getElementById('cd-cancel');
if (ok) ok.addEventListener('click', () => finish(true));
if (cancel) cancel.addEventListener('click', () => finish(false));
// إغلاق المودال بأي طريقة أخرى (× / الخلفية / Escape) = إلغاء
const ov = document.querySelector('#modal-container .modal-overlay');
if (ov) ov.addEventListener('click', e => { if (e.target === ov) finish(false); });
});
}

// معالج حذف تقييم موحّد: صلاحية → تأكيد أحمر → حذف ذرّي → تنقّل لتحديث كل الأقسام
// معالجة موحّدة لنتائج RPC المرفوضة بسبب الجلسة/الصلاحية
// تُرجع 'expired' (سجّلت الخروج) أو 'forbidden' أو null (ليس خطأ مصادقة)
function handleSessionError(message) {
const m = message || '';
if (m.indexOf('انتهت الجلسة') !== -1 || m.indexOf('الرمز غير صالح') !== -1) {
clearSession();
Toast.error('انتهت جلستك، يرجى تسجيل الدخول مجدداً');
if (typeof navigate === 'function') navigate('login');
return 'expired';
}
if (m.indexOf('ليس لديك صلاحية') !== -1 || m.indexOf('للمدير فقط') !== -1) {
Toast.error('ليس لديك صلاحية لهذه العملية');
return 'forbidden';
}
return null;
}

// ★ PR#73 (عزوة): محدِّد مشترك لمعرّف القسم عبر code (موثوق) — أساس DRY لكل الأقسام (محزم/كريتف/عزوة).
//   يبحث في الأقسام المُحمّلة ثم كاش الإقلاع؛ يُرجع null إن لم يوجد القسم.
function deptIdByCode(code) {
  const list = window._departments || [];
  let d = list.find(x => x.code === code);
  if (d) return d.id;
  try {
    const raw = localStorage.getItem(_DEPT_CACHE_KEY);
    if (raw) { const c = JSON.parse(raw); const arr = (c && c.d) || []; d = arr.find(x => x.code === code); if (d) { window._departments = arr; return d.id; } }
  } catch (_) {}
  return null;
}
// معرّف قسم محزم — بالـcode أولاً (لا template_type، لأن عزوة أيضاً section_based فتخطفه) مع احتياط 2
function mahzamDeptId() { const id = deptIdByCode('mahzam'); return id != null ? id : 2; }
// ★ PR#73: معرّف قسم عزوة (section_based، مطابق لمحزم بالكامل) — بالـcode فقط؛ يُرجع null قبل إنشائه
function azwaDeptId() { return deptIdByCode('azwa'); }
// م23-ج: كشف قسم محزم (code موثوق) + جلب قوالبه المتعددة (list_mahzam_templates) مع كاش
function isMahzamDept(deptId){ const d=(window._departments||[]).find(x=>x.id===parseInt(deptId)); return !!(d && d.code==='mahzam'); }
// ★ #48-ui: أُزيلت loadMahzamTemplates + populateMahzamTemplates (dead بعد #46 — توحيد dropdown النماذج ef-template)
// حفظ نموذج بنود محزم عبر upsert_evaluation_template (المصدر الوحيد للحقيقة) — يُرجع true عند النجاح
async function saveCriteriaViaRPC() {
if (window.sb && window.sb.rpc) {
try { await loadDepartments(); } catch(_){}
const { data, error } = await window.sb.rpc('upsert_evaluation_template', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_department_id: mahzamDeptId(),
p_template: CRITERIA,
p_template_type: 'section_based'
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : (data || null);
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر حفظ المعايير'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
// مزامنة الحالة المحلية + إبطال كاش النموذج
try { DB.data.criteria = CRITERIA; localStorage.setItem(DB.KEY || 'qe_system_v6', JSON.stringify(DB.data)); } catch(_){}
try { if (window._templates) delete window._templates[mahzamDeptId()]; } catch(_){}
try { window._mahzamTpls = {}; } catch(_){}   // م23-ج: إبطال كاش قوالب محزم (تحضير لـم23-هـ)
return true;
}
DB.saveCriteria(CRITERIA); // مسار محلي احتياطي (بدون Supabase)
return true;
}

// حسم اعتراض عبر RPC مُصادَق (قبول/رفض) — يُرجع true عند النجاح
async function resolveObjectionViaRPC(oid, decision, resp) {
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('admin_resolve_objection', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_objection_id: oid, p_decision: decision, p_response: resp
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر حسم الاعتراض'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite(); }catch(_){} }
return true;
}
DB.resolveObjection(oid, decision, resp); // مسار محلي احتياطي
return true;
}

async function handleDeleteEval(btn, navTarget, navParams) {
if (!Perms.can('delete_evaluation')) { Toast.error('🚫 ليس لديك صلاحية لحذف التقييمات'); return; }
const id = parseInt(btn.dataset.delEval);
const ok = await confirmDanger('هل أنت متأكد من حذف هذا التقييم؟<br>سيُحذف <b>نهائياً</b> من جميع التقارير والإحصائيات ولوحة التحكم وملف الموظف والاعتراضات المرتبطة، <b>ولا يمكن التراجع</b>.');
if (!ok) return;
if (btn.dataset.busy === '1') return;
btn.dataset.busy = '1'; btn.disabled = true; const orig = btn.textContent; btn.textContent = 'جاري الحذف...';
const restore = () => { btn.disabled = false; btn.textContent = orig; btn.dataset.busy = '0'; };
try {
const res = await DB.deleteEvaluation(id);
if (!res || !res.ok) {
const handled = handleSessionError(res && res.message);
if (!handled) Toast.error((res && res.message) || 'تعذّر الحذف');
restore();
return;
}
Toast.success('✓ تم حذف التقييم نهائياً' + (res.deleted_objections ? ` (ومعه ${res.deleted_objections} اعتراض مرتبط)` : ''));
if (typeof navigate === 'function') navigate(navTarget || 'evaluations', navParams || {});
} catch (err) {
console.error('delete eval failed:', err);
Toast.error('تعذّر الحذف — حاول مجدداً');
restore();
}
}

// ============================================
// Login
// ============================================
// Presentation icons shared by the navigation and dashboard.
function uiIcon(icon) {
const names = {'🏠':'space_dashboard','📊':'insights','📋':'fact_check','⚖️':'gavel','⚠️':'report','📝':'task_alt','📈':'bar_chart','📅':'calendar_month','📥':'inbox','👥':'groups','⚙️':'account_tree','🛡️':'manage_accounts','🗑':'person_off','📜':'history','👤':'person','🚪':'logout','✅':'check_circle','❌':'cancel','⭐':'star','🔔':'notifications','🎨':'palette','📤':'upload_file','🏆':'emoji_events'};
return `<span class="ui-icon" aria-hidden="true">${names[icon] || 'description'}</span>`;
}

function renderLogin() {
return `
<div class="login-page login-redesign login-pattern-layout">
<div class="login-form-panel"><div class="login-card">
<div class="login-stacked-brand"><img class="login-symbol" src="/assets/miyar-icon.svg" alt=""><h1><img src="/assets/miyar-wordmark.svg" alt="مِعيار"></h1><p>نظام الجودة للتدريب والتقييم</p></div>
<form id="login-form" aria-label="تسجيل الدخول">
<div class="form-group"><label class="form-label" for="login-email">البريد الإلكتروني</label>
<div class="login-input-wrap"><span class="ui-icon" aria-hidden="true">mail</span><input type="email" class="form-control" id="login-email" required placeholder="name@company.sa" autocomplete="email"></div></div>
<div class="form-group"><label class="form-label" for="login-password">كلمة المرور</label>
<div class="login-input-wrap"><span class="ui-icon" aria-hidden="true">lock</span><input type="password" class="form-control" id="login-password" required placeholder="••••••••" autocomplete="current-password"><button type="button" id="login-toggle-password" class="login-password-toggle" aria-label="إظهار كلمة المرور" aria-pressed="false"><span class="ui-icon" aria-hidden="true">visibility</span></button></div></div>
<div class="login-options"><label class="login-remember" title="حفظ البريد الإلكتروني على هذا الجهاز"><input type="checkbox" id="login-remember-email" aria-label="تذكر بريدي على هذا الجهاز">تذكرني</label><a href="#" id="forgot-pw-link">نسيت كلمة المرور؟</a></div>
<button type="submit" class="btn btn-primary login-submit">تسجيل الدخول <span class="ui-icon" aria-hidden="true">arrow_back</span></button>
</form>
<div class="login-support">تواجه مشكلة؟ تواصل مع <button type="button" id="login-support-btn">مسؤول النظام</button></div>
</div></div>
<footer class="login-page-footer">© ${new Date().getFullYear()} مِعيار</footer>
<div class="login-connection" role="status"><span id="login-connection-dot"></span><span id="login-connection-text">جارٍ الاتصال…</span></div>
</div>`;
}

// State pending OTP verification (between step 1 and step 2)
let _pendingOTP = null; // { user_id, user_email, user_name, masked_email, expires_at, requested_at }
let _otpTimer = null;

function attachLogin() {
const form = document.getElementById('login-form');
if (!form) return;
// منع تكرار event listener عند إعادة الرسم
if (form.dataset.bound === '1') return;
form.dataset.bound = '1';
const emailInput = document.getElementById('login-email');
const rememberEmail = document.getElementById('login-remember-email');
try { const savedEmail = localStorage.getItem('miyar_remembered_email'); if (savedEmail) { emailInput.value = savedEmail; rememberEmail.checked = true; } } catch (_) {}
rememberEmail.addEventListener('change', () => { if (!rememberEmail.checked) { try { localStorage.removeItem('miyar_remembered_email'); } catch (_) {} } });
const togglePassword = document.getElementById('login-toggle-password');
togglePassword.addEventListener('click', () => {
 const input = document.getElementById('login-password');
 const visible = input.type === 'password';
 input.type = visible ? 'text' : 'password';
 togglePassword.setAttribute('aria-pressed', String(visible));
 togglePassword.setAttribute('aria-label', visible ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
 togglePassword.querySelector('.ui-icon').textContent = visible ? 'visibility_off' : 'visibility';
});
document.getElementById('login-support-btn').addEventListener('click', () => {
 Modal.show('مساعدة تسجيل الدخول', '<p>إذا نسيت كلمة المرور، استخدم رابط «نسيت كلمة المرور؟» في صفحة الدخول.</p><p style="margin-top:12px">للمساعدة في تفعيل حسابك أو تحديث بريدك المسجل، تواصل مع مسؤول النظام في شركتك عبر قنوات التواصل الداخلية.</p>', '<button class="btn btn-primary" onclick="Modal.close()">حسنًا</button>');
});
if (window.RealtimeService) window.RealtimeService._renderIndicator();

form.addEventListener('submit', async e => {
e.preventDefault();
const btn = form.querySelector('button[type=submit]');
const email = document.getElementById('login-email').value.trim();
const password = document.getElementById('login-password').value;
if (!Utils.validateEmail(email)) { Toast.error('البريد الإلكتروني غير صالح'); return; }
try { if (rememberEmail.checked) localStorage.setItem('miyar_remembered_email', email); else localStorage.removeItem('miyar_remembered_email'); } catch (_) {}
if (btn && btn.dataset.busy === '1') return;
if (btn) { btn.dataset.busy='1'; btn.disabled = true; btn.textContent = 'جاري التحقق...'; }

try {
// === الخطوة 1: طلب كود OTP من Supabase ===
let codeData = null;
if (window.sb && window.sb.rpc) {
try {
const { data, error } = await window.sb.rpc('request_login_code', { p_email: email, p_password: password });
if (error) { console.warn('RPC request_login_code error:', error.message); }
if (Array.isArray(data) && data.length) codeData = data[0];
} catch(e) { console.warn('RPC request_login_code failed:', e && e.message); }
}

// مسار احتياطي محلي (لو Supabase غير متاح)
if (!codeData) {
const local = DB.getUserByEmail(email);
if (local && local.password === password && local.is_active && local.email) {
const code = String(Math.floor(100000 + Math.random()*900000));
codeData = {
ok: true,
user_id: local.id,
user_email: local.email,
user_name: local.full_name,
masked_email: local.email.replace(/(.{2}).*(@.*)/, '$1***$2'),
code_to_send: code,
expires_at: new Date(Date.now() + 5*60*1000).toISOString(),
_local: true
};
}
}

if (!codeData || !codeData.ok) {
const msg = (codeData && codeData.message) || 'البريد الإلكتروني أو كلمة المرور غير صحيحة';
Toast.error(msg);
logEvent('failed_login', `محاولة دخول فاشلة - ${email}`);
if (btn) { btn.dataset.busy='0'; btn.disabled = false; btn.textContent = 'دخول'; }
return;
}

// === إرسال الكود عبر EmailJS ===
if (window.EmailService && typeof window.EmailService.sendLoginCodeEmail === 'function') {
try {
const sendRes = await window.EmailService.sendLoginCodeEmail(
{ email: codeData.user_email, full_name: codeData.user_name },
codeData.code_to_send, 5
);
if (sendRes && sendRes.ok) {
Toast.success('تم إرسال كود الدخول إلى بريدك');
} else {
const errMsg = (sendRes && sendRes.error) || 'تعذّر إرسال الكود';
Toast.error('⚠️ ' + errMsg + ' - تواصل مع الإدارة');
if (btn) { btn.dataset.busy='0'; btn.disabled = false; btn.textContent = 'دخول'; }
return;
}
} catch(em) {
console.error('Email send failed:', em);
Toast.error('⚠️ تعذّر إرسال الكود - تواصل مع الإدارة');
if (btn) { btn.dataset.busy='0'; btn.disabled = false; btn.textContent = 'دخول'; }
return;
}
} else {
Toast.error('⚠️ نظام البريد غير مهيّأ - راجع الإدارة');
if (btn) { btn.dataset.busy='0'; btn.disabled = false; btn.textContent = 'دخول'; }
return;
}

// تخزين بيانات OTP المعلّقة والانتقال لشاشة الإدخال
_pendingOTP = {
user_id: codeData.user_id,
user_email: codeData.user_email,
user_name: codeData.user_name,
masked_email: codeData.masked_email,
expires_at: codeData.expires_at,
requested_at: Date.now(),
_localCode: codeData._local ? codeData.code_to_send : null // للوضع المحلي فقط
};
showOTPScreen();
} catch(err) {
console.error('Login step1 error:', err);
Toast.error('حدث خطأ - حاول مرة أخرى');
if (btn) { btn.dataset.busy='0'; btn.disabled = false; btn.textContent = 'دخول'; }
}
});

// Forgot password link
const forgot = document.getElementById('forgot-pw-link');
if (forgot) forgot.addEventListener('click', e => { e.preventDefault(); showForgotPasswordModal(); });
}

// ============================================
// OTP Screen (Step 2)
// ============================================
function showOTPScreen() {
if (!_pendingOTP) { navigate('login'); return; }
const app = document.getElementById('app');
app.innerHTML = `
<main class="login-pattern-layout otp-layout">
<section class="otp-card" aria-labelledby="otp-title">
<div class="otp-emblem" aria-hidden="true"><svg viewBox="0 0 32 36" fill="none"><path d="M16 2 28 7v10c0 8-5 13-12 17C9 30 4 25 4 17V7Z" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round"/><rect x="11" y="15" width="10" height="9" rx="2" fill="currentColor"/><path d="M13 15v-3a3 3 0 0 1 6 0v3" stroke="currentColor" stroke-width="2"/></svg></div>
<h1 id="otp-title">التحقق الثنائي</h1>
<p class="otp-description">أرسلنا رمزًا من 6 أرقام إلى<br><strong dir="ltr">${Utils.escape(_pendingOTP.masked_email)}</strong></p>
<form id="otp-form" aria-label="التحقق الثنائي">
<div class="otp-label-row"><label id="otp-code-label" for="otp-digit-0">رمز التحقق</label><div id="otp-status" role="status"><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="1.7"/><path d="M10 5v5l3 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>صالح لمدة <b id="otp-countdown">5:00</b></div></div>
<input type="hidden" id="otp-code">
<div class="otp-digits" dir="ltr" role="group" aria-labelledby="otp-code-label">
${Array.from({length:6},(_,i)=>`<input id="otp-digit-${i}" class="otp-digit" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" aria-label="الرقم ${i+1} من رمز التحقق" autocomplete="${i===0?'one-time-code':'off'}">`).join('')}
</div>
<button type="submit" class="btn btn-primary otp-submit" disabled><span>تأكيد ودخول</span><span aria-hidden="true">←</span></button>
<button type="button" id="otp-resend" class="btn otp-resend" disabled><span aria-hidden="true">⟳</span><span>إعادة إرسال الرمز (<span id="resend-countdown">60</span> ث)</span></button>
<div class="otp-back"><button type="button" id="otp-cancel"><span aria-hidden="true">→</span> الرجوع لتسجيل الدخول</button></div>
</form>
</section>
<footer class="login-page-footer">© ${new Date().getFullYear()} مِعيار</footer>
</main>`;
attachOTPHandlers();
}

function attachOTPHandlers() {
const form = document.getElementById('otp-form');
const codeInput = document.getElementById('otp-code');
const countdownEl = document.getElementById('otp-countdown');
const statusEl = document.getElementById('otp-status');
const resendBtn = document.getElementById('otp-resend');
const resendCountEl = document.getElementById('resend-countdown');
const cancelBtn = document.getElementById('otp-cancel');

const digits = Array.from(form.querySelectorAll('.otp-digit'));
const submitBtn = form.querySelector('button[type=submit]');
const normalizeCode = value => String(value).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[^0-9]/g,'');
function syncDigits() {
  codeInput.value = digits.map(input=>input.value).join('');
  submitBtn.disabled = codeInput.value.length !== 6 || submitBtn.dataset.busy === '1';
}
function fillDigits(value, index) {
  const code = normalizeCode(value).slice(0,6);
  if (!code) { digits[index].value=''; syncDigits(); return; }
  const start = code.length === 6 ? 0 : index;
  for (let n=0;n<code.length && start+n<6;n++) digits[start+n].value=code[n];
  digits[Math.min(start+code.length,5)].focus();
  syncDigits();
}
digits.forEach((input,index)=>{
  input.addEventListener('focus',()=>input.select());
  input.addEventListener('input',()=>fillDigits(input.value,index));
  input.addEventListener('paste',event=>{ event.preventDefault(); fillDigits(event.clipboardData.getData('text'),index); });
  input.addEventListener('keydown',event=>{
    if (event.key==='Backspace' && !input.value && index>0) { event.preventDefault(); digits[index-1].value=''; digits[index-1].focus(); syncDigits(); }
    if (event.key==='ArrowLeft' && index>0) { event.preventDefault(); digits[index-1].focus(); }
    if (event.key==='ArrowRight' && index<5) { event.preventDefault(); digits[index+1].focus(); }
  });
});
digits[0].focus();

// Countdown timer
if (_otpTimer) clearInterval(_otpTimer);
let resendSec = 60;
_otpTimer = setInterval(() => {
const expires = new Date(_pendingOTP.expires_at).getTime();
const remain = Math.max(0, Math.floor((expires - Date.now()) / 1000));
const mins = Math.floor(remain / 60);
const secs = remain % 60;
if (countdownEl) countdownEl.textContent = mins + ':' + String(secs).padStart(2,'0');
if (remain === 0) {
clearInterval(_otpTimer); _otpTimer = null;
if (statusEl) statusEl.innerHTML = '<span style="color:var(--danger);font-weight:700">⏰ انتهت صلاحية الكود</span>';
}
// تفعيل زر إعادة الإرسال بعد 60ث
if (resendSec > 0) {
resendSec--;
if (resendCountEl) resendCountEl.textContent = resendSec;
if (resendSec === 0 && resendBtn) {
resendBtn.disabled = false;
resendBtn.innerHTML = 'إعادة إرسال الكود';
}
}
}, 1000);

// Submit
if (form) {
form.addEventListener('submit', async e => {
e.preventDefault();
const btn = form.querySelector('button[type=submit]');
const code = (codeInput.value || '').trim();
if (code.length !== 6) { Toast.error('الكود يجب أن يكون 6 أرقام'); return; }
if (btn.dataset.busy === '1') return;
btn.dataset.busy='1'; btn.disabled = true; btn.textContent = 'جاري التحقق...';

try {
let result = null;
// مسار Supabase
if (window.sb && window.sb.rpc && !_pendingOTP._localCode) {
const controller = new AbortController();
let timer;
try {
const request = window.sb.rpc('verify_login_code', {
p_user_id: _pendingOTP.user_id, p_code: code
}).abortSignal(controller.signal);
const timeout = new Promise((_, reject) => {
timer = setTimeout(() => {
controller.abort();
reject(new Error('verification timeout'));
}, 20000);
});
const { data, error } = await Promise.race([request, timeout]);
if (!form.isConnected) return;
if (error || !Array.isArray(data) || !data.length) throw new Error('Verification unavailable');
result = data[0];
if (result.ok && (!result.user_data || !result.session_token)) throw new Error('Incomplete verification');
} finally { clearTimeout(timer); }
}
// مسار محلي
if (!result && _pendingOTP._localCode) {
if (_pendingOTP._localCode === code &&
new Date(_pendingOTP.expires_at).getTime() > Date.now()) {
const u = DB.getUser(_pendingOTP.user_id);
result = { ok:true, user_data: u };
} else {
result = { ok:false, message:'كود غير صحيح أو منتهي' };
}
}

if (!result || !result.ok) {
const msg = (result && result.message) || 'كود غير صحيح';
Toast.error(msg);
logEvent('failed_otp', `فشل OTP - ${_pendingOTP.user_email}`, 'login', _pendingOTP.user_id);
digits.forEach(input=>input.value=''); digits[0].focus();
btn.dataset.busy='0'; syncDigits(); btn.innerHTML = '<span>تأكيد ودخول</span><span aria-hidden="true">←</span>';
return;
}

// نجاح
const u = result.user_data || {};
currentUser = { id:u.id, username:u.username, full_name:u.full_name, role:u.role, email:u.email, department_id:(u.department_id!=null?u.department_id:null), job_role:(u.job_role||null), supervisor_id:(u.supervisor_id!=null?u.supervisor_id:null) };
localStorage.setItem('qe_current_user', JSON.stringify(currentUser));
// المرحلة 1 (أمان): حفظ رمز الجلسة من الخادم — يُستخدم للتفويض في المرحلة 2.
if (result.session_token) {
localStorage.setItem('mahzam_session_token', result.session_token);
if (result.session_expires_at) localStorage.setItem('mahzam_session_expires_at', result.session_expires_at);
}
if (window.SupabaseSync) window.SupabaseSync.suspended = false;
logEvent('login', `دخول مع OTP: ${u.full_name} (${u.email})`, 'login', u.id);
Toast.success('مرحباً بك ' + u.full_name);
if (_otpTimer) { clearInterval(_otpTimer); _otpTimer = null; }
_pendingOTP = null;
if (u.must_change_password && Toast.info) Toast.info('يجب تغيير كلمة المرور');
if (result.session_token) {
form.remove();
await bootApp(u.must_change_password ? 'profile' : 'dashboard');
} else {
navigate(u.must_change_password ? 'profile' : 'dashboard');
}
} catch(err) {
if (!form.isConnected) return;
console.error('OTP verify error:', err);
Toast.error('تعذّر الاتصال للتحقق من الرمز. أعد المحاولة، أو اطلب رمزًا جديدًا إذا انتهت صلاحيته.');
btn.dataset.busy='0'; syncDigits(); btn.innerHTML = '<span>تأكيد ودخول</span><span aria-hidden="true">←</span>';
}
});
}

// Resend
if (resendBtn) {
resendBtn.addEventListener('click', async () => {
if (resendBtn.disabled) return;
resendBtn.disabled = true; resendBtn.textContent = 'جاري الإرسال...';
try {
// نطلب كوداً جديداً عبر RPC مرة أخرى — يحتاج كلمة المرور، لذا نعود لشاشة الدخول
Toast.info('للحصول على كود جديد، الرجاء الدخول مرة أخرى');
if (_otpTimer) { clearInterval(_otpTimer); _otpTimer = null; }
_pendingOTP = null;
navigate('login');
} catch(e) {
console.error(e);
resendBtn.disabled = false; resendBtn.textContent = 'إعادة إرسال الكود';
}
});
}

// Cancel
if (cancelBtn) {
cancelBtn.addEventListener('click', () => {
if (_otpTimer) { clearInterval(_otpTimer); _otpTimer = null; }
_pendingOTP = null;
navigate('login');
});
}
}

// نسيت كلمة المرور - محاكاة إرسال البريد
function showForgotPasswordModal() {
const body = `<div id="forgot-step1">
<div class="alert alert-info" style="margin-bottom:14px;font-size:13px">
📧 أدخل البريد الإلكتروني المسجل، وسيتم إنشاء كلمة مرور مؤقتة وعرضها لك (محاكاة لإرسال البريد).
<br><small style="color:var(--muted)">في الأنظمة الحقيقية، يتم إرسال الرمز عبر البريد الإلكتروني.</small>
</div>
<div class="form-group">
<label class="form-label">البريد الإلكتروني</label>
<input type="email" class="form-control" id="fp-email" placeholder="your@email.com" autocomplete="email">
</div>
</div>
<div id="forgot-step2" style="display:none">
<div class="alert alert-success" style="margin-bottom:14px">
✅ تم إنشاء كلمة مرور مؤقتة بنجاح. الرجاء استخدامها لتسجيل الدخول وتغييرها مباشرة.
</div>
<div class="form-group">
<label class="form-label">كلمة المرور المؤقتة</label>
<input class="form-control" id="fp-temp" readonly style="font-family:monospace;font-size:16px;font-weight:700;color:var(--primary);text-align:center;background:#f1f5f9">
</div>
<div style="text-align:center;font-size:13px;color:var(--muted)">انسخ كلمة المرور وسجّل الدخول بها، ثم قم بتغييرها من صفحة "الملف الشخصي"</div>
</div>`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إغلاق</button><button class="btn btn-primary" id="fp-send">إرسال</button>`;
Modal.show('🔑 استعادة كلمة المرور', body, footer);

document.getElementById('fp-send').addEventListener('click', async (e) => {
const btn = e.currentTarget;
if (btn.dataset.busy === '1') return;
const step1 = document.getElementById('forgot-step1');
if (!step1 || step1.style.display === 'none') return;
btn.dataset.busy = '1';
const orig = btn.textContent;
btn.disabled = true;
btn.textContent = 'جاري الإرسال...';
try {
const email = document.getElementById('fp-email').value.trim();
if (!Utils.validateEmail(email)) { Toast.error('بريد إلكتروني غير صالح'); btn.textContent = orig; btn.disabled = false; btn.dataset.busy='0'; return; }

// إعادة التعيين عبر Supabase RPC مباشرةً (يكتب في القاعدة وليس فقط localStorage)
let tempPw = null;
let resetMsg = null;
let resetUserData = null;
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('request_password_reset', { p_email: email });
if (error) { console.warn('request_password_reset error:', error.message); resetMsg = error.message; }
if (Array.isArray(data) && data.length) {
const row = data[0];
if (row.ok && row.temp_password) {
tempPw = row.temp_password;
resetUserData = { email: row.user_email, full_name: row.user_name };
} else if (row.ok) {
// المسار المؤمَّن: رسالة عامة موحّدة بلا كشف حساب ولا كلمة مرور — إعادة التعيين عبر مدير النظام
Toast.success(row.message || 'إذا كان البريد مسجّلًا فستصلك كلمة مرور مؤقتة. لإعادة التعيين فورًا تواصل مع مدير النظام.');
Modal.close();
return;
} else {
resetMsg = row.message || 'فشلت العملية';
}
}
}
// مسار محلي احتياطي (لو Supabase غير متاح)
if (!tempPw && (!window.sb || !window.sb.rpc)) {
const u = DB.getUserByEmail(email);
if (!u) { resetMsg = 'لا يوجد حساب بهذا البريد الإلكتروني'; }
else if (!u.is_active) { resetMsg = 'الحساب معطّل، تواصل مع المدير'; }
else { tempPw = DB.resetUserPassword(u.id); resetUserData = u; }
}
if (!tempPw) {
Toast.error(resetMsg || 'تعذّر إنشاء كلمة المرور');
btn.textContent = orig; btn.disabled = false; btn.dataset.busy='0';
return;
}

// إرسال الكلمة المؤقتة عبر البريد (fire-and-forget) إن أمكن
if (resetUserData && window.EmailService && typeof window.EmailService.sendNewUserEmail === 'function') {
try { window.EmailService.sendNewUserEmail({ ...resetUserData, username: resetUserData.username || resetUserData.email, role: 'reset' }, tempPw).catch(()=>{}); } catch(_){}
}

step1.style.display = 'none';
document.getElementById('forgot-step2').style.display = 'block';
document.getElementById('fp-temp').value = tempPw;
btn.textContent = 'تم';
Toast.success('تم إنشاء كلمة المرور المؤقتة');
logEvent('password_reset_request', `طلب إعادة تعيين كلمة المرور - ${email}`, 'user');
} catch(err) {
console.error(err);
Toast.error('فشلت العملية');
btn.textContent = orig;
btn.disabled = false;
btn.dataset.busy = '0';
}
});
}

// ============================================
// Layout (Sidebar + Topbar)
// ============================================
window._openSections = window._openSections || {};
function buildSidebarMenu() {
const role = currentUser.role;
const mId = mahzamDeptId(), cId = cgDeptId();
// مصدر القسم الموثوق: سجل المستخدم المُزامَن (users) ثم currentUser — لأن currentUser قد يُستعاد بلا department_id
const _me = (typeof DB !== 'undefined' && DB.getUser) ? DB.getUser(currentUser.id) : null;
const myDeptId = (_me && _me.department_id != null) ? _me.department_id : (currentUser.department_id != null ? currentUser.department_id : null);
if (myDeptId != null) currentUser.department_id = myDeptId; // ثبّته لبقية الجلسة (بطاقة الأسبوع...)
// قائمة مبسّطة للموظف
if (role === 'employee') {
const it = (page,icon,label) => `<div class="menu-item ${currentPage===page?'active':''}" data-nav="${page}">${uiIcon(icon)}<span>${label}</span></div>`;
// "رفع التقييم" لموظفي Creative Gene فقط (على أساس department_id لا الاسم)
const isCgEmp = (myDeptId != null) && (myDeptId === cId || isCreativeGeneDept(myDeptId));
const cgUp = isCgEmp ? it('cg-upload','📤','رفع تقييم') : '';
return it('dashboard','🏠','الرئيسية') + cgUp + it('evaluations','📋','تقييماتي') + it('objections','⚖️','اعتراضاتي') + it('notifications','🔔','الإشعارات') + it('profile','👤','حسابي');
}
const aId = azwaDeptId();
// ★ Bug#114: مشرف CG = supervisor لديه موظف واحد على الأقل في قسم CG (dept=cId) — يطابق فلتر loadCgMyTeam بالضبط
//   (supervisor_id فقط، لا الاسم) ليظهر «موظفوني — Creative Gene» فقط حين تكون للصفحة محتوى. لا يظهر لـadmin/QO/غير-CG.
const _isCgSup = (role === 'supervisor') && DB.getUsers({role:'employee'}).some(e => e.supervisor_id === currentUser.id && e.department_id === cId);
const sections = [
{ key:'mahzam', label:'محزم', icon:'📊', color:'#1976d2', dept:mId, items:[
{icon:'📋', label:'التقييمات', nav:'evaluations', params:{dept:mId}},
{icon:'⚖️', label:'الاعتراضات', nav:'objections', params:{dept:mId}},
// ★ PR#73: dept=mId صريح (لا params:{} الغامض) — يضمن عزل القسم عبر _reportDeptId + إبراز صحيح ومطابقة عزوة
{icon:'⚠️', label:'الأخطاء المتكررة', nav:'errors-report', params:{dept:mId}},
{icon:'📝', label:'تقرير الإجراءات', nav:'actions-report', params:{dept:mId}},
{icon:'📈', label:'التقارير', nav:'reports', params:{reportTab:'mahzam'}},
{icon:'📅', label:'التقرير الشهري', nav:'monthly-report', params:{dept:mId}} ]},
{ key:'cg', label:'Creative Gene', icon:'🎨', color:'#1D5BD8', dept:cId, items:[
// ★ PR #72: أُعيدت «طلبات التقييم» (cg-requests) — queue الجودة لاستقبال رفعات الموظفين (pending_quality → «فتح للتقييم»). cg-pending-approval تبقى مخفية (بوّابة المشرف أُلغيت في #71).
{icon:'📥', label:'طلبات التقييم', nav:'cg-requests', params:{}, roles:['admin','quality_officer']},
{icon:'📋', label:'التقييمات', nav:'evaluations', params:{dept:cId}},
// ★ Bug#114: استعادة رابط «موظفوني — Creative Gene» اليتيم — لمشرف CG فقط (roles + show)؛ شاشة اتخاذ الإجراء (take_action)
{icon:'👥', label:'موظفوني — Creative Gene', nav:'cg-my-team', params:{}, roles:['supervisor'], show:()=>_isCgSup},
{icon:'⚖️', label:'الاعتراضات', nav:'cg-objections', params:{}, roles:['admin','quality_officer']},
{icon:'⚠️', label:'المعايير الأدنى أداءً', nav:'cg-frequent-errors', params:{}},
{icon:'📝', label:'تقرير الإجراءات', nav:'cg-actions-report', params:{}},
{icon:'📈', label:'التقارير', nav:'reports', params:{reportTab:'cg'}},
{icon:'📅', label:'التقرير الشهري', nav:'monthly-report', params:{dept:cId}} ]}
];
// ★ PR#73: قسم عزوة (section_based، مطابق لمحزم) — يعيد استخدام نفس الصفحات المشتركة عبر params.dept؛ يظهر فقط بعد إنشاء القسم (aId != null)
if (aId != null) sections.push({ key:'azwa', label:'عزوة', icon:'📋', color:'#0f766e', dept:aId, items:[
{icon:'📋', label:'التقييمات', nav:'evaluations', params:{dept:aId}},
{icon:'⚖️', label:'الاعتراضات', nav:'objections', params:{dept:aId}},
{icon:'⚠️', label:'الأخطاء المتكررة', nav:'errors-report', params:{dept:aId}},
{icon:'📝', label:'تقرير الإجراءات', nav:'actions-report', params:{dept:aId}},
{icon:'📈', label:'التقارير', nav:'reports', params:{reportTab:'azwa'}},
{icon:'📅', label:'التقرير الشهري', nav:'monthly-report', params:{dept:aId}} ]});
const itemActive = (it) => {
if (currentPage !== it.nav) return false;
if (it.params.dept != null) return String(currentParams.dept) === String(it.params.dept);
if (it.params.reportTab) return (currentParams.reportTab||'mahzam') === it.params.reportTab;
return true;
};
let supDepts = null;
if (role === 'supervisor') supDepts = new Set(DB.getUsers({role:'employee'}).filter(e => e.supervisor_id===currentUser.id || e.supervisor_name===currentUser.full_name).map(e => e.department_id));
let html = `<div class="menu-item ${currentPage==='dashboard'?'active':''}" data-nav="dashboard">${uiIcon('🏠')}<span>الرئيسية</span></div>`;
html += `<div class="nav-label">الأقسام</div>`;
sections.forEach(sec => {
if (role === 'supervisor' && supDepts && !supDepts.has(sec.dept)) return;
if(Perms.can('create_evaluation'))sec.items.splice(1,0,{icon:'📝',label:'تقييم جديد',nav:'new-evaluation',params:{dept:sec.dept}});
if(sec.key==='cg')sec.items.push({icon:'📅',label:'متابعة الأسابيع',nav:'cg-week',params:{}});
const isOpen = currentParams.section===sec.key || sec.items.some(itemActive) || window._openSections[sec.key];
const itemsHTML = sec.items.filter(it => (!it.roles || it.roles.indexOf(role) !== -1) && (!it.show || it.show())).map(it => `<div class="menu-item ${itemActive(it)?'active':''}" data-nav="${it.nav}" data-navparams='${JSON.stringify(it.params)}' style="padding-right:38px;font-size:13px;${itemActive(it)?'background:'+sec.color+'22;border-right:3px solid '+sec.color:''}">${uiIcon(it.icon)}<span>${it.label}</span></div>`).join('');
html += `<div class="menu-section" data-section="${sec.key}">
<div style="display:flex;align-items:center"><a href="${MiyarRoutes.url('section-home',{section:sec.key})}" class="menu-item" data-nav="section-home" data-navparams='{"section":"${sec.key}"}' style="flex:1;font-weight:700">${sec.label}</a><div class="menu-item" data-section-toggle="${sec.key}" style="font-weight:700;border-right:3px solid ${sec.color};cursor:pointer"><span class="section-dot" style="background:${sec.color}"></span><span class="sec-caret" style="display:inline-block;transition:.2s;${isOpen?'':'transform:rotate(-90deg)'}">▾</span></div></div>
<div class="section-items" style="${isOpen?'':'display:none'}">${itemsHTML}</div>
</div>`;
});
const bottom = [];
if (role==='admin' || role==='quality_officer') bottom.push(['quality-report','📊','تقرير الجودة']);
if (role==='admin' || role==='quality_officer') bottom.push(['departments','⚙️','الأقسام والنماذج']);
bottom.push(['employees','👥','إدارة الموظفين']);
if (role==='admin' || role==='quality_officer') bottom.push(['users','🛡️','إدارة المستخدمين']);
if (role==='admin') bottom.push(['deleted-users','🗑','المستخدمون المحذوفون']);
if (Perms.can('view_audit_log')) bottom.push(['audit-log','📜','سجل العمليات']);
if(role==='admin' || role==='quality_officer') {
 bottom.push(['departments','📋','نماذج التقييم',{tab:'templates'}]);
 bottom.push(['settings','⚙️','الإعدادات']);
}
if(role==='admin')bottom.push(['evaluations','✏️','إدارة جميع التقييمات']);
bottom.push(['notifications','🔔','الإشعارات']);
bottom.push(['profile','👤','حسابي']);
html += `<div class="nav-label">الإدارة</div><div class="menu-item" data-nav="admin-home">${uiIcon('⚙️')}<span>صفحة الإدارة</span></div>`;
html += bottom.map(([k,ic,lb,p]) => `<div class="menu-item ${currentPage===k&&(k!=='evaluations'||!currentParams.dept)&&(p?currentParams.tab===p.tab:k!=='departments'||currentParams.tab!=='templates')?'active':''}" data-nav="${k}" data-navparams='${JSON.stringify(p||{})}'>${uiIcon(ic)}<span>${lb}</span></div>`).join('');
return html;
}
function availableSections() {
const sections=window.MiyarRoutes?.sections || {};
return Object.entries(sections).filter(([key])=>{
 const id=MiyarRoutes.dept(key); if(id==null)return false;
 if(['admin','quality_officer'].includes(currentUser.role))return true;
 if(currentUser.role==='employee')return Number(currentUser.department_id)===Number(id);
 return DB.getUsers({role:'employee'}).some(u=>u.department_id===id && (u.supervisor_id===currentUser.id || u.supervisor_name===currentUser.full_name));
});
}
function pageLink(page,params,label,cls='btn btn-secondary') {
return `<a class="${cls}" href="${Utils.escape(MiyarRoutes.url(page,params))}" data-nav="${page}" data-navparams='${Utils.escape(JSON.stringify(params))}'>${Utils.escape(label)}</a>`;
}
function renderSectionHome() {
const key=currentParams.section;
if(!availableSections().some(([k])=>k===key))return '<div class="alert alert-danger">هذا القسم غير متاح لحسابك</div>';
const cfg=MiyarRoutes.sections[key];
return `<div class="page-header"><div><div class="page-title">قسم ${cfg.name}</div><div class="page-subtitle">ملخص أداء القسم</div></div></div><div id="dash-body"><div class="card"><div class="card-body">جارٍ تحميل الإحصائيات…</div></div></div>`;
}
function renderAdminHome() {
if(!['admin','quality_officer','supervisor'].includes(currentUser.role))return '<div class="alert alert-danger">غير مصرح</div>';
return '<div class="page-header"><div><div class="page-title">الإدارة</div><div class="page-subtitle">اختر الصفحة من القائمة الجانبية.</div></div></div>';
}
function renderNotFound() {
return `<div class="card"><div class="card-body"><h1>الصفحة غير موجودة</h1><p>تحقق من الرابط أو اختر صفحة من القائمة.</p>${pageLink('dashboard',{},'العودة للرئيسية')}</div></div>`;
}
function renderLayout(content) {
const menuHTML = buildSidebarMenu();

const unread = DB.getNotifications(currentUser.id).filter(n => !n.is_read).length;

const titles = PAGE_TITLES;

return `
<div class="layout">
<aside class="sidebar">
<button class="sidebar-close" id="sidebar-close" aria-label="إغلاق القائمة">×</button>
<div class="sidebar-header">
<img class="sidebar-logo" src="/assets/miyar-logo-white.svg" alt="مِعيار"><div class="sidebar-brand-text"><div class="sidebar-title">نظام الجودة</div><div class="sidebar-subtitle">للتدريب والتقييم</div></div>
</div>
<nav class="sidebar-menu">${menuHTML}</nav>
<div style="padding:16px 12px;border-top:1px solid rgba(255,255,255,0.1)">
<div class="menu-item" id="logout-btn">${uiIcon('🚪')}<span>تسجيل الخروج</span></div>
</div>
</aside>
<div class="sidebar-backdrop" id="sidebar-backdrop"></div>
<div class="main-content">
<header class="topbar">
<div style="display:flex;align-items:center;gap:14px">
<button class="menu-toggle" id="menu-toggle" aria-label="فتح القائمة">☰</button>

<div>
<div class="topbar-title">${currentPage==='section-home' ? 'قسم '+(MiyarRoutes.sections[currentParams.section]?.name||'') : currentPage==='admin-home' ? 'الإدارة' : titles[currentPage] || ''}</div>
<div style="font-size:11px;color:var(--muted);font-weight:600">${SYSTEM_NAME} • ${COMPANY_NAME}</div>
</div>
</div>
<div class="topbar-actions">
<div aria-label="الإشعارات" style="position:relative;cursor:pointer;font-size:22px" data-nav="notifications">
${uiIcon('🔔')}${unread > 0 ? `<span style="position:absolute;top:-4px;left:-4px;background:var(--danger);color:#fff;border-radius:50%;min-width:18px;height:18px;font-size:11px;display:flex;align-items:center;justify-content:center;padding:0 4px;font-weight:700">${unread}</span>` : ''}
</div>
<div class="user-info">
<div class="user-avatar">${Utils.getInitials(currentUser.full_name)}</div>
<div>
<div style="font-weight:700;font-size:13px">${Utils.escape(currentUser.full_name)}</div>
<div style="font-size:11px;color:var(--muted)">${Utils.roleLabel(currentUser.role)}</div>
</div>
</div>
</div>
</header>
<div class="content">${content}</div>
</div>
</div>`;
}

function attachLayoutHandlers() {
const sectionSelect=document.getElementById('section-switcher');
if(sectionSelect && !sectionSelect.dataset.bound) { sectionSelect.dataset.bound='1'; sectionSelect.addEventListener('change',()=>{const section=sectionSelect.value;sectionSelect.value=currentParams.section||'';if(section)navigateToSection('section-home',{section});}); }
document.querySelectorAll('[data-nav]').forEach(el=>{
 if(el.tagName!=='DIV' || !el.classList.contains('menu-item'))return;
 const a=document.createElement('a');for(const attr of el.attributes)a.setAttribute(attr.name,attr.value);a.innerHTML=el.innerHTML;
 let params={};try{params=JSON.parse(el.dataset.navparams||'{}');}catch(_){}
 a.href=MiyarRoutes.url(el.dataset.nav,params);el.replaceWith(a);
});
// idempotent: عناصر العرض جديدة بعد كل navigate (innerHTML)، لكن نضع حارس dataset.bound
// كطبقة دفاع إضافية لمنع الربط المكرر إذا تم استدعاء الدالة مرتين على نفس الـ DOM.
document.querySelectorAll('[data-nav]').forEach(el => {
if (el.dataset.bound === '1') return;
el.dataset.bound = '1';
el.addEventListener('click', event => { if(el.tagName==='A' && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button!==0))return; event.preventDefault(); let p; try { p = el.dataset.navparams ? JSON.parse(el.dataset.navparams) : undefined; } catch(_){} navigateToSection(el.dataset.nav, p); });
});
// طيّ/فتح الأقسام الرئيسية (محزم / Creative Gene)
document.querySelectorAll('[data-section-toggle]').forEach(el => {
if (el.dataset.bound === '1') return;
el.dataset.bound = '1';
el.addEventListener('click', () => {
const key = el.dataset.sectionToggle;
const wrap = el.closest('.menu-section');
const items = wrap ? wrap.querySelector('.section-items') : null;
const caret = el.querySelector('.sec-caret');
const nowOpen = items && items.style.display === 'none';
if (items) items.style.display = nowOpen ? '' : 'none';
if (caret) caret.style.transform = nowOpen ? '' : 'rotate(-90deg)';
window._openSections[key] = nowOpen;
});
});
const lo = document.getElementById('logout-btn');
if (lo && lo.dataset.bound !== '1') {
lo.dataset.bound = '1';
lo.addEventListener('click', logout);
}

// === قائمة الجوال (هامبرغر + خلفية + زر إغلاق + Escape + قفل التمرير) ===
const sb = document.querySelector('.sidebar');
const bd = document.getElementById('sidebar-backdrop');
const openSidebar = () => {
if (sb) sb.classList.add('show');
if (bd) bd.classList.add('show');
document.body.classList.add('sidebar-open');
};
const closeSidebar = () => {
if (sb) sb.classList.remove('show');
if (bd) bd.classList.remove('show');
document.body.classList.remove('sidebar-open');
};
const mt = document.getElementById('menu-toggle');
if (mt && mt.dataset.bound !== '1') {
mt.dataset.bound = '1';
mt.addEventListener('click', e => {
e.stopPropagation();
(sb && sb.classList.contains('show')) ? closeSidebar() : openSidebar();
});
}
if (bd && bd.dataset.bound !== '1') {
bd.dataset.bound = '1';
bd.addEventListener('click', closeSidebar);
}
const sc = document.getElementById('sidebar-close');
if (sc && sc.dataset.bound !== '1') {
sc.dataset.bound = '1';
sc.addEventListener('click', closeSidebar);
}
// إغلاق القائمة عند اختيار عنصر تنقّل أو تسجيل الخروج (قبل إعادة الرسم)
document.querySelectorAll('.sidebar [data-nav], #logout-btn').forEach(el => {
if (el.dataset.boundClose === '1') return;
el.dataset.boundClose = '1';
el.addEventListener('click', closeSidebar);
});
// مفتاح Escape — يُربط مرّة واحدة على مستوى المستند (يعمل على عناصر اللحظة الحالية)
if (!window.__sidebarEscBound) {
window.__sidebarEscBound = true;
document.addEventListener('keydown', e => {
if (e.key === 'Escape') {
const s = document.querySelector('.sidebar');
if (s && s.classList.contains('show')) {
s.classList.remove('show');
const b = document.getElementById('sidebar-backdrop');
if (b) b.classList.remove('show');
document.body.classList.remove('sidebar-open');
}
}
});
}
}

// ============================================
// Dashboard
// ============================================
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

${currentUser.role === 'admin' ? cgNoSupervisorCardHTML() : ''}
<div id="dash-body"><div class="card"><div class="card-body" style="text-align:center;padding:44px"><div class="spinner"></div><div style="margin-top:12px;color:var(--muted)">جارٍ تحميل الإحصائيات…</div></div></div></div>`;
}

// زر سريع لأهم شاشة حسب الدور
function dashQuickAction() {
// ★ PR #72: أُعيد اختصار «طلبات التقييم» للجودة/الأدمن (queue رفعات الموظفين). المشرف/الموظف بلا اختصار (بوّابة الاعتماد أُلغيت في #71).
const role = currentUser.role;
if (role !== 'quality_officer' && role !== 'admin') return '';
const label = role === 'quality_officer' ? 'الطلبات المفتوحة' : 'طلبات التقييم';
return `<div class="dashboard-actions"><button class="btn btn-secondary" data-nav="cg-requests">${uiIcon("📥")} ${label}</button><button class="btn btn-primary" data-nav="new-evaluation"><span class="ui-icon" aria-hidden="true">add</span>تقييم جديد</button></div>`;
}

// ألوان القسمين
const DASH_SECTIONS = { mahzam: { name:'محزم', icon:'📊', color:'#1976d2', soft:'#e3f2fd' }, cg: { name:'Creative Gene', icon:'🎨', color:'#1D5BD8', soft:'#f3e5f5' }, azwa: { name:'عزوة', icon:'📋', color:'#0f766e', soft:'#ccfbf1' } };
function timeAgo(iso) {
try { const d = new Date(iso), now = new Date(), sec = Math.floor((now - d)/1000);
if (sec < 60) return 'الآن'; const min = Math.floor(sec/60); if (min < 60) return `قبل ${min} دقيقة`;
const hr = Math.floor(min/60); if (hr < 24) return `قبل ${hr} ساعة`; const day = Math.floor(hr/24);
if (day === 1) return 'أمس'; if (day < 7) return `قبل ${day} أيام`; return d.toLocaleDateString('ar-SA'); } catch(_) { return ''; }
}
function activityIcon(action) {
const a = action || '';
if (a.indexOf('create_eval') !== -1 || a === 'create_evaluation') return ['📝','#3b82f6'];
if (a.indexOf('objection') !== -1) return ['⚖️','#f59e0b'];
if (a.indexOf('take_action') !== -1 || a.indexOf('approve') !== -1) return ['✅','#22c55e'];
if (a.indexOf('delete') !== -1) return ['🗑️','#ef4444'];
if (a.indexOf('template') !== -1) return ['📋','#3D86F0'];
if (a.indexOf('upload') !== -1) return ['📤','#0ea5e9'];
if (a.indexOf('login') !== -1) return ['🔑','#64748b'];
return ['•','#94a3b8'];
}
function statCard(icon, value, label, color, sub, navTo) {
return `<div class="card metric-card" ${navTo?`data-nav="${navTo}"`:''} style="--metric-color:${color}"><div class="card-body"><div class="metric-heading"><span>${label}</span><span class="metric-icon">${uiIcon(icon)}</span></div><div class="metric-value">${value}</div>${sub?`<div class="metric-note">${sub}</div>`:''}</div></div>`;
}
function sectionBlockHTML(key, s) {
const cfg = DASH_SECTIONS[key];
const passPct = s.total ? Math.round(s.pass/s.total*100) : 0;
const failPct = s.total ? Math.round(s.fail/s.total*100) : 0;
const cards = `<div class="dashboard-metrics">
${statCard('📋', s.total, 'إجمالي التقييمات', cfg.color, `هذا الشهر: ${s.month}`)}
${MIYAR_GRADES.map(g=>statCard('🎯', s.miyar_counts ? (s.miyar_counts[g.key]||0) : '—', g.label, g.color, g.range)).join('')}
${statCard('⭐', s.avg + '%', 'متوسط الدرجات', '#0ea5e9', '')}
${statCard('⚖️', s.objections_open + ' / ' + s.objections_closed, 'اعتراضات (مفتوح/مغلق)', '#f59e0b', '')}
${statCard('👥', s.active_employees, 'الموظفون النشطون', '#3D86F0', '')}
</div>`;
const notes = (s.notes && s.notes.length) ? s.notes.map((n,i)=>`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;${i<s.notes.length-1?'border-bottom:1px dashed var(--border)':''}"><span style="font-size:13px">${i+1}. ${Utils.escape(n.note||'—')}</span><span class="badge" style="background:${cfg.soft};color:${cfg.color}">${n.count}×</span></div>`).join('') : '<div style="color:var(--muted);font-size:13px;padding:10px 0">لا توجد ملاحظات كافية حالياً.</div>';
return `<section class="dashboard-section"><div class="dashboard-section-heading"><span class="section-dot" style="background:${cfg.color}"></span><h2>إحصائيات ${cfg.name}</h2></div>
<div class="dashboard-section-body">
${cards}
<div class="dashboard-charts">
<div><div style="font-weight:700;font-size:13px;margin-bottom:6px;color:var(--muted)">📈 متوسط الدرجات (آخر 6 أسابيع)</div><div style="height:200px"><canvas id="chart-trend-${key}"></canvas></div></div>
<div><div style="font-weight:700;font-size:13px;margin-bottom:6px;color:var(--muted)">🎯 توزيع النتائج على مقياس مِعيار</div><div style="height:200px"><canvas id="chart-donut-${key}"></canvas></div></div>
<div><div style="font-weight:700;font-size:13px;margin-bottom:6px;color:var(--muted)">🏆 أعلى 5 موظفين (عدد التقييمات)</div><div style="height:200px"><canvas id="chart-bar-${key}"></canvas></div></div>
</div>
<div class="dashboard-notes"><div style="font-weight:700;font-size:14px;margin-bottom:8px">⚠️ أبرز الملاحظات المتكررة</div>${notes}</div>
</div></section>`;
}
function buildSectionCharts(key, s) {
const cfg = DASH_SECTIONS[key];
const tc = document.getElementById('chart-trend-'+key);
if (tc) charts.push(new Chart(tc, { type:'line', data:{ labels:(s.trend||[]).map(t=>t.week), datasets:[{ label:'المتوسط', data:(s.trend||[]).map(t=>t.avg), borderColor:cfg.color, backgroundColor:cfg.color+'22', tension:0.35, fill:true }] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{ y:{ beginAtZero:true, max:100 } } } }));
const dc = document.getElementById('chart-donut-'+key);
if (dc) charts.push(new Chart(dc, { type:'doughnut', data:{ labels:MIYAR_GRADES.map(g=>g.label), datasets:[{ data:MIYAR_GRADES.map(g=>s.miyar_counts?.[g.key]||0), backgroundColor:MIYAR_GRADES.map(g=>g.color) }] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{position:'bottom'}} } }));
const bc = document.getElementById('chart-bar-'+key);
if (bc) charts.push(new Chart(bc, { type:'bar', data:{ labels:(s.top||[]).map(t=>t.name), datasets:[{ label:'تقييمات', data:(s.top||[]).map(t=>t.count), backgroundColor:cfg.color+'cc' }] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{ y:{ beginAtZero:true, ticks:{ precision:0 } } } } }));
}
let _dashCache = null, _dashCacheAt = 0;
const _DASH_KEY = 'qe_dash_cache_miyar_v1', _DASH_TTL = 60000;   // ★ #67-B: كاش لوحة التحكم — TTL 60s (ينجو من Hard Refresh)
// إبطال كاش لوحة التحكم (ذاكرة + localStorage) — يُستدعى عبر DB.save + pullAll(force) + كتابة الاعتراض
function invalidateDashCache() { _dashCache = null; _dashCacheAt = 0; try { localStorage.removeItem(_DASH_KEY); } catch (_) {} if (window.__CACHE_DEBUG__) console.log('🗑️ [dash-cache] أُبطل'); }
window.invalidateDashCache = invalidateDashCache;
window.__CLEAR_DASH_CACHE__ = invalidateDashCache;
async function loadDashboard(force) {
const host = document.getElementById('dash-body');
if (!host) return;
let j = null;
if (!force && _dashCache && (Date.now() - _dashCacheAt < _DASH_TTL)) j = _dashCache;
// ★ #67-B: كاش localStorage (ينجو من Hard Refresh — أرقام لوحة التحكم تظهر فوراً)
if (!j && !force) { try { const raw = localStorage.getItem(_DASH_KEY); if (raw) { const c = JSON.parse(raw); if (c && c.j && (Date.now() - (c.at||0) < _DASH_TTL)) { j = c.j; _dashCache = c.j; _dashCacheAt = c.at; } } } catch (_) {} }
if (!j) {
try {
const { data, error } = await window.sb.rpc('get_dashboard_stats', { p_session_token: cgToken() });
j = Array.isArray(data) ? data[0] : data;
if (error || !j || !j.ok) { const m=(j&&j.message)||(error&&error.message)||'تعذّر تحميل الإحصائيات'; if(!handleSessionError(m)) host.innerHTML = `<div class="alert alert-danger">${Utils.escape(m)}</div>`; return; }
_dashCache = j; _dashCacheAt = Date.now();
try { localStorage.setItem(_DASH_KEY, JSON.stringify({ j: j, at: _dashCacheAt })); } catch (_) {}   // ★ #67-B: احفظ للنجاة من Hard Refresh
} catch (e) { host.innerHTML = `<div class="alert alert-danger">${Utils.escape(e.message||'خطأ')}</div>`; return; }
}
if (!host.isConnected) return;
const sections = j.sections || {};
const order = (currentPage==='section-home'?[currentParams.section]:['mahzam','cg','azwa']).filter(k => sections[k]);
let html = order.map(k => sectionBlockHTML(k, sections[k])).join('');
if (!order.length) html += '<div class="alert alert-info">لا توجد إحصائيات متاحة لعرضها.</div>';
// آخر النشاطات
const rec = currentPage==='section-home'?[]:(j.recent || []);
const recHtml = rec.length ? rec.map(a => { const [ic,col] = activityIcon(a.action); return `<div style="display:flex;gap:12px;padding:10px 0;border-bottom:1px dashed var(--border)">
<div style="width:34px;height:34px;border-radius:50%;background:${col}22;color:${col};display:flex;align-items:center;justify-content:center;flex-shrink:0">${ic}</div>
<div style="flex:1;min-width:0"><div style="font-size:13px">${Utils.escape((a.details||a.action||'').slice(0,90))}</div><div style="font-size:11px;color:var(--muted)">${Utils.escape(a.user_name||'')} · ${timeAgo(a.at)}</div></div>
</div>`; }).join('') : '<div style="color:var(--muted);padding:12px">لا نشاطات بعد.</div>';
if(currentPage!=='section-home')html += `<div class="card"><div class="card-header"><div class="card-title">🕒 آخر النشاطات</div></div><div class="card-body">${recHtml}</div></div>`;
host.innerHTML = html;
order.forEach(k => buildSectionCharts(k, sections[k]));
}

// ============================================
// م9 — تقرير الجودة
// ============================================
function renderQualityReport() {
if (!(currentUser.role==='admin'||currentUser.role==='quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
// ★ Bug#113: قائمة القسم (qr-dept) تُبنى من window._departments — لو لم تُحمَّل بعد تظهر «الكل» فقط. حمّلها ثم أعِد الرسم.
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'quality-report') navigate('quality-report', currentParams); });
const qos = (DB.getUsers({role:'quality_officer'})||[]);
const qoOpts = qos.map(q=>`<option value="${q.id}">${Utils.escape(q.full_name)}</option>`).join('');
return `<div class="page-header"><div><div class="page-title">📊 تقرير الجودة</div><div class="page-subtitle">الأداء العام لموظفي الجودة ونتائج التقييمات حسب القسم</div></div>
<div style="display:flex;gap:8px"><button class="btn btn-danger btn-sm" id="qr-pdf">📄 PDF</button><button class="btn btn-success btn-sm" id="qr-xlsx">📊 Excel</button></div></div>
<div class="card"><div class="card-body"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end">
<div class="form-group" style="margin:0;min-width:160px"><label class="form-label">الفترة</label><select class="form-control" id="qr-period"><option value="month">هذا الشهر</option><option value="last">الشهر الماضي</option><option value="3m" selected>آخر 3 أشهر</option><option value="custom">مخصّص</option></select></div>
<div class="form-group qr-custom" style="margin:0;display:none"><label class="form-label">من</label><input type="date" class="form-control" id="qr-from"></div>
<div class="form-group qr-custom" style="margin:0;display:none"><label class="form-label">إلى</label><input type="date" class="form-control" id="qr-to"></div>
<div class="form-group" style="margin:0;min-width:150px"><label class="form-label">القسم</label><select class="form-control" id="qr-dept"><option value="">الكل</option>${(window._departments||[]).filter(d=>d.is_visible_in_ui !== false && d.code).map(d=>`<option value="${d.id}">${Utils.escape(d.name)}</option>`).join('')}</select></div>
<div class="form-group" style="margin:0;min-width:160px"><label class="form-label">موظف الجودة</label><select class="form-control" id="qr-qo"><option value="">الكل</option>${qoOpts}</select></div>
<button class="btn btn-primary" id="qr-apply">تطبيق</button>
</div></div></div>
<div id="qr-body"><div class="card"><div class="card-body" style="text-align:center;padding:44px"><div class="spinner"></div></div></div></div>`;
}
function qrDateRange() {
const p = (document.getElementById('qr-period')||{}).value || '3m';
const today = new Date(); const iso = d => d.toISOString().substring(0,10);
if (p==='custom') return { from: (document.getElementById('qr-from')||{}).value||null, to: (document.getElementById('qr-to')||{}).value||null };
if (p==='month') return { from: iso(new Date(today.getFullYear(),today.getMonth(),1)), to: iso(today) };
if (p==='last') return { from: iso(new Date(today.getFullYear(),today.getMonth()-1,1)), to: iso(new Date(today.getFullYear(),today.getMonth(),0)) };
const f = new Date(today); f.setMonth(f.getMonth()-3); return { from: iso(f), to: iso(today) };
}
async function loadQualityReport() {
const host = document.getElementById('qr-body'); if (!host) return;
const { from, to } = qrDateRange();
const dept = (document.getElementById('qr-dept')||{}).value || null;
const qo = (document.getElementById('qr-qo')||{}).value || null;
const { data, error } = await window.sb.rpc('get_quality_report', { p_session_token: cgToken(), p_from_date: from, p_to_date: to, p_department_id: dept?parseInt(dept):null, p_quality_user_id: qo?parseInt(qo):null });
const j = Array.isArray(data)?data[0]:data;
if (error || !j || !j.ok) { const m=(j&&j.message)||(error&&error.message)||'تعذّر تحميل التقرير'; if(!handleSessionError(m)) host.innerHTML=`<div class="alert alert-danger">${Utils.escape(m)}</div>`; return; }
window._qrData = j;
const ov = j.conformance_rate, ovColor = '#1D5BD8';
const secCards = (j.sections||[]).map(s=>{ const cfg=DASH_SECTIONS[s.key]||{color:'#475569',soft:'#eee',icon:''};
return `<div class="card" style="border-top:4px solid ${cfg.color}"><div class="card-body">
<div style="font-weight:800;font-size:16px;color:${cfg.color};margin-bottom:10px">${cfg.icon} ${Utils.escape(s.name)}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:14px">
<div>نسبة المطابقة: <b style="color:${cfg.color}">${s.total ? s.conformance_rate + '%' : 'لم يقيّم'}</b></div><div>الإجمالي: <b>${s.total}</b></div>
<div class="miyar-distribution" style="grid-column:1/-1">${miyarDistributionHTML(s.miyar_counts)}</div>
<div>المتوسط: <b>${s.avg}%</b></div><div>الاعتراضات: <b>${s.objections}</b></div>
</div><div style="font-size:11px;color:var(--muted);margin-top:8px">المطابقة: 90 إلى 100 · التميز: 100</div></div></div>`; }).join('');
const off = (j.officers||[]);
const offRows = off.length ? off.map(o=>`<tr><td>${Utils.escape(o.name)}</td><td style="text-align:center">${o.total}</td><td style="text-align:center">${o.mahzam}</td><td style="text-align:center">${o.cg}</td><td style="text-align:center">${o.objections}</td><td style="text-align:center">${o.accepted_rate}%</td><td style="text-align:center">${o.avg_score}%</td></tr>`).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:16px">لا بيانات</td></tr>';
host.innerHTML = `
<div class="card" style="border-top:5px solid ${ovColor};margin-bottom:18px;background:${ovColor}0d"><div class="card-body" style="text-align:center;padding:26px">
<div style="font-size:14px;color:var(--muted);font-weight:600">النسبة العامة للجودة</div>
<div style="font-size:56px;font-weight:800;color:${ovColor};line-height:1.1">${ov}%</div>
<div style="font-size:12px;color:var(--muted)">متوسط نسب مطابقة الأقسام التي لديها تقييمات · ${j.from} ← ${j.to}</div></div></div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin-bottom:18px">${secCards||'<div class="alert alert-info">لا أقسام</div>'}</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-bottom:18px">
<div class="card"><div class="card-header"><div class="card-title">📊 مقارنة نسب المطابقة</div></div><div class="card-body"><div style="height:220px"><canvas id="qr-bar"></canvas></div></div></div>
<div class="card"><div class="card-header"><div class="card-title">📈 تطور النسبة العامة (6 أسابيع)</div></div><div class="card-body"><div style="height:220px"><canvas id="qr-line"></canvas></div></div></div></div>
<div class="card"><div class="card-header"><div class="card-title">👤 أداء موظفي الجودة</div></div><div style="overflow-x:auto"><table class="table"><thead><tr><th>موظف الجودة</th><th style="text-align:center">التقييمات</th><th style="text-align:center">محزم</th><th style="text-align:center">CG</th><th style="text-align:center">اعتراضات</th><th style="text-align:center">% مقبولة</th><th style="text-align:center">متوسط الدرجات</th></tr></thead><tbody>${offRows}</tbody></table></div></div>`;
const bar = document.getElementById('qr-bar');
if (bar) charts.push(new Chart(bar, { type:'bar', data:{ labels:(j.sections||[]).map(s=>s.name), datasets:[{ label:'نسبة المطابقة %', data:(j.sections||[]).map(s=>s.conformance_rate), backgroundColor:(j.sections||[]).map(s=>(DASH_SECTIONS[s.key]||{}).color||'#475569') }] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{ y:{ beginAtZero:true, max:100 } } } }));
const line = document.getElementById('qr-line');
if (line) charts.push(new Chart(line, { type:'line', data:{ labels:(j.line||[]).map(p=>p.week), datasets:[{ label:'النسبة العامة %', data:(j.line||[]).map(p=>p.conformance_rate), borderColor:'#1D5BD8', backgroundColor:'#1D5BD822', tension:0.35, fill:true }] }, options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{ y:{ beginAtZero:true, max:100 } } } }));
}
async function qrExportPDF() {
const j = window._qrData; if (!j) { Toast.error('طبّق التقرير أولاً'); return; }
const sec = (j.sections||[]).map(s=>`<tr><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(s.name)}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${s.conformance_rate}%</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${s.total}</td>${MIYAR_GRADES.map(g=>`<td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${s.miyar_counts?.[g.key]??"—"}</td>`).join('')}<td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${s.avg}%</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${s.objections}</td></tr>`).join('');
const offs = (j.officers||[]).map(o=>`<tr><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(o.name)}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${o.total}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${o.mahzam}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${o.cg}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${o.objections}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${o.accepted_rate}%</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${o.avg_score}%</td></tr>`).join('');
const html = `<div style="padding:24px;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;background:white">${buildPDFHeader('📊 تقرير الجودة',`الفترة: ${j.from} ← ${j.to}`,'#1D5BD8')}
<div style="text-align:center;margin:12px 0 18px"><div style="font-size:13px;color:#64748b">النسبة العامة للجودة</div><div style="font-size:40px;font-weight:800;color:#1D5BD8">${j.conformance_rate}%</div></div>
<h3 style="color:#1D5BD8">الأقسام</h3><table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px"><thead><tr style="background:#1D5BD8;color:white"><th style="padding:8px;border:1px solid #0E1A33">القسم</th><th style="padding:8px;border:1px solid #0E1A33">نسبة المطابقة</th><th style="padding:8px;border:1px solid #0E1A33">الإجمالي</th>${MIYAR_GRADES.map(g=>`<th style="padding:8px">${g.label}</th>`).join('')}<th style="padding:8px;border:1px solid #0E1A33">المتوسط</th><th style="padding:8px;border:1px solid #0E1A33">اعتراضات</th></tr></thead><tbody>${sec}</tbody></table>
<h3 style="color:#1D5BD8">أداء موظفي الجودة</h3><table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr style="background:#1D5BD8;color:white"><th style="padding:8px;border:1px solid #0E1A33">الموظف</th><th style="padding:8px;border:1px solid #0E1A33">التقييمات</th><th style="padding:8px;border:1px solid #0E1A33">محزم</th><th style="padding:8px;border:1px solid #0E1A33">CG</th><th style="padding:8px;border:1px solid #0E1A33">اعتراضات</th><th style="padding:8px;border:1px solid #0E1A33">% مقبولة</th><th style="padding:8px;border:1px solid #0E1A33">متوسط الدرجات</th></tr></thead><tbody>${offs}</tbody></table></div>`;
try { await htmlToPDF(html, `تقرير_الجودة_${new Date().toISOString().slice(0,10)}.pdf`); } catch(e) { Toast.error('تعذّر إنشاء PDF'); }
}
function qrExportXLSX() {
const j = window._qrData; if (!j) { Toast.error('طبّق التقرير أولاً'); return; }
const wb = XLSX.utils.book_new();
const secData = (j.sections||[]).map(s=>({'القسم':s.name,'نسبة المطابقة %':s.conformance_rate,'الإجمالي':s.total,...Object.fromEntries(MIYAR_GRADES.map(g=>[g.label,s.miyar_counts?.[g.key]??'—'])),'المتوسط %':s.avg,'الاعتراضات':s.objections}));
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(secData.length?secData:[{'-':'لا بيانات'}]), 'الأقسام');
const offData = (j.officers||[]).map(o=>({'موظف الجودة':o.name,'التقييمات':o.total,'محزم':o.mahzam,'Creative Gene':o.cg,'اعتراضات':o.objections,'% مقبولة':o.accepted_rate,'متوسط الدرجات %':o.avg_score}));
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(offData.length?offData:[{'-':'لا بيانات'}]), 'موظفو الجودة');
XLSX.writeFile(wb, `تقرير_الجودة_${new Date().toISOString().slice(0,10)}.xlsx`);
}

// ============================================
// Dashboard Quality KPIs (مؤشرات الجودة في لوحة التحكم)
// ============================================
function renderQualityKPIs() {
const evals = DB.data.evaluations;
const employees = DB.getUsers({ role:'employee' });

// 1. أكثر الأخطاء على مستوى الشركة (يتم استثناء "لا يوجد ملاحظات")
const companyErrors = {};
evals.forEach(ev => {
if (isPositiveObservation(ev)) return;
const k = ev.observed_issue === 'أخرى' ? (ev.observed_issue_other || 'أخرى') : (ev.observed_issue || ev.call_type);
if (k) companyErrors[k] = (companyErrors[k]||0)+1;
});
const topCompany = Object.entries(companyErrors).sort((a,b)=>b[1]-a[1]).slice(0,5);

// 2. أكثر الأخطاء لكل فريق (المشرف)
const byTeam = {};
evals.forEach(ev => {
if (isPositiveObservation(ev)) return;
const emp = employees.find(e => e.id === ev.employee_id);
if (!emp) return;
const team = emp.supervisor_name || 'بدون مشرف';
const k = ev.observed_issue === 'أخرى' ? (ev.observed_issue_other || 'أخرى') : (ev.observed_issue || ev.call_type);
if (!k) return;
if (!byTeam[team]) byTeam[team] = {};
byTeam[team][k] = (byTeam[team][k]||0)+1;
});
const teamRows = Object.entries(byTeam).map(([team, errors]) => {
const top = Object.entries(errors).sort((a,b)=>b[1]-a[1])[0];
const total = Object.values(errors).reduce((a,b)=>a+b, 0);
return { team, top, total };
}).sort((a,b)=>b.total-a.total).slice(0,5);

// 3. الموظفون الأعلى في تكرار الأخطاء
const empErrors = {};
evals.forEach(ev => {
if (isPositiveObservation(ev)) return;
const k = ev.observed_issue === 'أخرى' ? (ev.observed_issue_other || 'أخرى') : (ev.observed_issue || ev.call_type);
if (!k) return;
empErrors[ev.employee_id] = (empErrors[ev.employee_id]||0)+1;
});
const topErrorEmps = Object.entries(empErrors).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([id, c]) => {
const e = DB.getUser(parseInt(id));
return { id, name: e?e.full_name:'-', count:c, supervisor: e?e.supervisor_name:'-' };
});

// 4. المشرفون الأكثر متابعة (تسجيل الإجراءات)
const supActivity = {};
evals.forEach(ev => {
if (!ev.supervisor_action || !ev.supervisor_action_by_name) return;
const s = ev.supervisor_action_by_name;
supActivity[s] = (supActivity[s]||0)+1;
});
const topSupervisors = Object.entries(supActivity).sort((a,b)=>b[1]-a[1]).slice(0,5);

// 5. نسبة التحسن الشهرية (بعد الإجراءات)
const now = new Date();
const monthlyImprovement = [];
for (let i = 5; i >= 0; i--) {
const d = new Date(now.getFullYear(), now.getMonth()-i, 1);
const y = d.getFullYear(), m = d.getMonth();
let total = 0, improved = 0;
employees.forEach(e => {
const sorted = evals.filter(ev => ev.employee_id === e.id).sort((a,b) => new Date(a.evaluation_date) - new Date(b.evaluation_date));
for (let j = 0; j < sorted.length - 1; j++) {
const before = sorted[j];
const after = sorted[j+1];
const beforeDate = new Date(before.evaluation_date);
if (beforeDate.getFullYear() !== y || beforeDate.getMonth() !== m) continue;
if (before.supervisor_action && before.supervisor_action !== 'لا يوجد إجراء') {
total++;
if (after.percentage > before.percentage) improved++;
}
}
});
const labels = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
monthlyImprovement.push({ month: labels[m], rate: total ? Math.round((improved/total)*100) : 0, total });
}
const currentImpRate = monthlyImprovement[monthlyImprovement.length-1].rate;

const html = `
<div style="background:linear-gradient(135deg,#fef3c7,#fef9c3);border-radius:14px;padding:18px;margin:24px 0 16px;border:2px solid #fde68a">
<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
<div style="font-size:18px;font-weight:800;color:#92400e">📊 مؤشرات الجودة</div>
<div style="display:flex;gap:6px"><span class="badge badge-warning">${evals.length} تقييم</span> <span class="badge badge-danger">${Object.values(companyErrors).reduce((a,b)=>a+b,0)} خطأ</span></div>
</div>

<div class="grid grid-2" style="gap:14px">
<div class="card" style="border-top:3px solid #ef4444;margin:0">
<div class="card-header" style="background:#fef2f2"><div class="card-title">❌ أكثر الأخطاء على مستوى الشركة</div></div>
<div class="card-body" style="padding:0">
${topCompany.length ? topCompany.map(([k,n], i) => `
<div style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;${i<topCompany.length-1?'border-bottom:1px solid #fee2e2':''}">
<div style="display:flex;align-items:center;gap:8px"><span style="background:${i===0?'#ef4444':'#fca5a5'};color:white;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px">${i+1}</span><span style="font-weight:600">${Utils.escape(k)}</span></div>
<span class="badge badge-danger">${n}</span>
</div>`).join('') : '<div style="padding:14px;text-align:center;color:var(--muted)">لا توجد بيانات</div>'}
</div>
</div>

<div class="card" style="border-top:3px solid #1D5BD8;margin:0">
<div class="card-header" style="background:#faf5ff"><div class="card-title">👥 أكثر الأخطاء لكل فريق</div></div>
<div class="card-body" style="padding:0">
${teamRows.length ? teamRows.map((t, i) => `
<div style="padding:10px 14px;${i<teamRows.length-1?'border-bottom:1px solid #ede9fe':''}">
<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
<div style="font-weight:700">👨‍💼 ${Utils.escape(t.team)}</div>
<span class="badge" style="background:#ede9fe;color:#0E1A33">${t.total} خطأ</span>
</div>
<div style="font-size:12px;color:var(--muted)">أكثر خطأ: <strong>${t.top ? Utils.escape(t.top[0]) + ' (' + t.top[1] + ')' : '-'}</strong></div>
</div>`).join('') : '<div style="padding:14px;text-align:center;color:var(--muted)">لا توجد بيانات</div>'}
</div>
</div>

<div class="card" style="border-top:3px solid #f59e0b;margin:0">
<div class="card-header" style="background:#fffbeb"><div class="card-title">⚠️ الموظفون الأعلى تكراراً للأخطاء</div></div>
<div class="card-body" style="padding:0">
${topErrorEmps.length ? topErrorEmps.map((e, i) => `
<div style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;${i<topErrorEmps.length-1?'border-bottom:1px solid #fef3c7':''};cursor:pointer" data-view-emp="${e.id}">
<div style="display:flex;align-items:center;gap:10px">
<div class="user-avatar" style="background:var(--warning)">${Utils.getInitials(e.name)}</div>
<div><div style="font-weight:700">${Utils.escape(e.name)}</div><div style="font-size:11px;color:var(--muted)">${Utils.escape(e.supervisor||'-')}</div></div>
</div>
<span class="badge badge-warning">${e.count} خطأ</span>
</div>`).join('') : '<div style="padding:14px;text-align:center;color:var(--muted)">لا توجد بيانات</div>'}
</div>
</div>

<div class="card" style="border-top:3px solid #10b981;margin:0">
<div class="card-header" style="background:#f0fdf4"><div class="card-title">🌟 المشرفون الأكثر متابعة</div></div>
<div class="card-body" style="padding:0">
${topSupervisors.length ? topSupervisors.map(([sup, n], i) => `
<div style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;${i<topSupervisors.length-1?'border-bottom:1px solid #d1fae5':''}">
<div style="display:flex;align-items:center;gap:10px"><div class="user-avatar" style="background:var(--success)">${Utils.getInitials(sup)}</div><div style="font-weight:700">${Utils.escape(sup)}</div></div>
<span class="badge badge-success">${n} إجراء</span>
</div>`).join('') : '<div style="padding:14px;text-align:center;color:var(--muted)">لا توجد إجراءات مسجلة بعد</div>'}
</div>
</div>
</div>

<div class="card" style="margin-top:14px;border:2px solid #10b981;background:#f0fdf4">
<div class="card-header"><div class="card-title">📈 نسبة التحسن الشهرية بعد الإجراءات التصحيحية</div></div>
<div class="card-body" style="display:flex;align-items:center;gap:24px;flex-wrap:wrap">
<div style="text-align:center;min-width:120px">
<div style="font-size:42px;font-weight:800;color:${currentImpRate>=70?'#059669':currentImpRate>=40?'#d97706':'#dc2626'}">${currentImpRate}%</div>
<div style="font-size:12px;color:var(--muted)">الشهر الحالي</div>
</div>
<div style="flex:1;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-start">
${monthlyImprovement.map(m => `
<div style="text-align:center;background:white;padding:10px;border-radius:8px;border:1px solid #d1fae5;min-width:80px">
<div style="font-size:11px;color:var(--muted)">${m.month}</div>
<div style="font-size:18px;font-weight:800;color:${m.rate>=70?'#059669':m.rate>=40?'#d97706':'#dc2626'}">${m.rate}%</div>
<div style="font-size:10px;color:var(--muted)">${m.total} حالة</div>
</div>
`).join('')}
</div>
</div>
</div>
</div>`;
return html;
}

function renderDashboardCharts() {
const isEmp = currentUser.role === 'employee';
const s = DB.getDashboardStats(isEmp ? currentUser.id : null);

const c1 = document.getElementById('trend-chart');
if (c1) charts.push(new Chart(c1, {
type:'line',
data:{ labels:s.trend.map(t=>t.month), datasets:[{ label:'متوسط الأداء', data:s.trend.map(t=>t.avg), borderColor:'#3b82f6', backgroundColor:'rgba(59,130,246,0.1)', tension:0.4, fill:true }] },
options:{ responsive:true, maintainAspectRatio:false, scales:{ y:{ beginAtZero:true, max:100 } } }
}));

const c2 = document.getElementById('grades-chart');
if (c2) charts.push(new Chart(c2, {
type:'doughnut',
data:{
labels:MIYAR_GRADES.map(g=>g.label),
datasets:[{ data:MIYAR_GRADES.map(g=>s.grades[g.key]||0), backgroundColor:MIYAR_GRADES.map(g=>g.color) }]
},
options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ position:'bottom' } } }
}));
}

// ============================================
// Employees
// ============================================
// ★ #62: أداة ترقيم عامة قابلة لإعادة الاستخدام (سيُوحَّد #60 عليها في PR refactor منفصل — لا يُلمس الآن)
function paginate(arr, page, size) {
  const total = arr.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(1, page), pages);   // clamp دفاعي (fall-to-lastPage)
  const start = (p - 1) * size;
  return { items: arr.slice(start, start + size), page: p, pages, total };
}
function renderPagination(container, opts) {
  if (!container) return;
  const { page, total, size, onChange } = opts;
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) { container.style.display = 'none'; container.innerHTML = ''; return; }
  container.style.display = '';
  const from = (page-1)*size + 1, to = Math.min(page*size, total);
  const info = `<span style="color:var(--muted);font-size:13px">عرض ${from}–${to} من ${total}</span>`;
  let html;
  if (window.innerWidth < 640) {   // compact على الموبايل
    html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px;flex-wrap:wrap">${info}<div style="display:flex;align-items:center;gap:8px"><button class="btn btn-sm btn-secondary" data-page="${page-1}" ${page<=1?'disabled':''}>‹</button><span style="font-size:13px">صفحة ${page} / ${pages}</span><button class="btn btn-sm btn-secondary" data-page="${page+1}" ${page>=pages?'disabled':''}>›</button></div></div>`;
  } else {                          // مرقّم على سطح المكتب (نافذة: الأول/الأخير/±2)
    const nums = []; let last = 0; const wnd = 2;
    for (let n=1; n<=pages; n++) {
      if (n===1 || n===pages || (n>=page-wnd && n<=page+wnd)) {
        if (last && n-last>1) nums.push('<span style="padding:0 4px;color:var(--muted)">…</span>');
        nums.push(`<button class="btn btn-sm ${n===page?'btn-primary':'btn-secondary'}" data-page="${n}">${n}</button>`);
        last = n;
      }
    }
    html = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px;flex-wrap:wrap">${info}<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><button class="btn btn-sm btn-secondary" data-page="${page-1}" ${page<=1?'disabled':''}>« السابق</button>${nums.join('')}<button class="btn btn-sm btn-secondary" data-page="${page+1}" ${page>=pages?'disabled':''}>التالي »</button></div></div>`;
  }
  container.innerHTML = html;
  container.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => {
    if (b.disabled) return;
    const n = parseInt(b.dataset.page, 10);
    if (!isNaN(n) && typeof onChange === 'function') onChange(n);
  }));
}

// ★ #62: حالة ترقيم صفحة الموظفين (client-side، 10/صفحة)
let _empBase = [], _empFiltered = [], _empPage = 1, _empSearchTimer = null;
const EMP_PAGE_SIZE = 10;

// صف موظف واحد (مُستخرَج حرفياً من renderEmployees — بلا closure على متغيّرات محلية؛ globals + u فقط)
function empRowHTML(u) {
  const records = evaluationSummaries().filter(e => e.employee_id === u.id);
  const count = records.length;
  const avg = count ? Math.round(records.reduce((sum,e) => sum + e.percentage, 0) / count * 10) / 10 : 0;
  const uDept = (window._departments||[]).find(d => d.id === u.department_id);
  return `<tr data-search="${Utils.escape((u.full_name||'')+' '+(u.employee_number||'')+' '+(u.supervisor_name||'')+' '+(u.email||'')+' '+(u.department||''))}" data-status="${u.is_active?'active':'inactive'}" data-deptid="${u.department_id||''}" data-sup="${Utils.escape(u.supervisor_name||'')}" data-template="${u.template_id||''}">
<td><strong>${Utils.escape(u.employee_number||'-')}</strong></td>
<td><div style="display:flex;align-items:center;gap:10px"><div class="user-avatar">${Utils.getInitials(u.full_name)}</div><div>${Utils.escape(u.full_name)}</div></div></td>
<td><div style="font-size:13px;direction:ltr;text-align:right">${Utils.escape(u.email||'-')}</div></td>
<td>${empRoleDisplay(u)}</td>
<td>${deptBadgeHTML(uDept)}</td>
<td>👨‍💼 ${Utils.escape(u.supervisor_name||'-')}</td>
<td>${u.is_active ? '<span class="badge badge-success">✓ نشط</span>' : '<span class="badge badge-danger">✗ غير نشط</span>'}</td>
<td><div style="font-size:12px;color:var(--muted)">${Utils.formatDate(u.created_at)}</div></td>
<td>${count > 0 ? Utils.gradeBadge(avg) : '<span class="badge badge-info">لا يوجد</span>'}</td>
<td>
<button class="btn btn-sm btn-primary" data-view-emp="${u.id}">عرض</button>
${(currentUser.role === 'admin' || currentUser.role === 'quality_officer') ? `<button class="btn btn-sm btn-warning" data-edit-emp="${u.id}">تعديل</button>` : ''}
${currentUser.role === 'admin' ? `<button class="btn btn-sm btn-info" data-reset-pw="${u.id}" title="إعادة تعيين كلمة المرور">🔑</button>` : ''}
${currentUser.role === 'admin' ? `<button class="btn btn-sm" data-delete-user="${u.id}" title="حذف نهائي — لا يمكن التراجع" style="background:#b91c1c;color:#fff">🗑</button>` : ''}
</td>
</tr>`;
}
// إعادة رسم tbody الصفحة الحالية + أزرار الترقيم (يُستدعى من البحث/الفلترة ونقر الصفحات)
function paintEmpPage() {
  const tbody = document.querySelector('#emp-table tbody');
  if (!tbody) return;
  const r = paginate(_empFiltered, _empPage, EMP_PAGE_SIZE);
  _empPage = r.page;
  tbody.innerHTML = r.items.length
    ? r.items.map(empRowHTML).join('')
    : '<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--muted)">لا توجد نتائج مطابقة</td></tr>';
  renderPagination(document.getElementById('emp-pagination'), {
    page: _empPage, total: _empFiltered.length, size: EMP_PAGE_SIZE,
    onChange: (n) => { _empPage = n; paintEmpPage(); }
  });
}
// فلترة على البيانات (6 معايير — parity حرفي مع filterEmps السابقة) ثم إعادة للصفحة 1
function applyEmpFilters() {
  const g = id => (document.getElementById(id)?.value || '').trim();
  const qn = g('emp-search-name').toLowerCase();
  const qnum = g('emp-search-num').toLowerCase();
  const qsup = g('emp-search-sup');
  const qdept = g('emp-search-dept');
  const qtpl = g('emp-search-template');
  const qstatus = g('emp-search-status');
  _empFiltered = _empBase.filter(u =>
    (!qn     || (u.full_name||'').toLowerCase().includes(qn)) &&
    (!qnum   || (u.employee_number||'').toLowerCase().includes(qnum)) &&
    (!qsup   || (u.supervisor_name||'') === qsup) &&
    (!qdept  || String(u.department_id||'') === qdept) &&
    (!qtpl   || (qtpl==='none' ? u.template_id==null : String(u.template_id||'') === qtpl)) &&
    (!qstatus|| (u.is_active?'active':'inactive') === qstatus));
  _empPage = 1;
  paintEmpPage();
}

function renderEmployees() {
let users = DB.data.users.filter(u => u.role === 'employee');
// Supervisor sees only their team
if (currentUser.role === 'supervisor') {
users = users.filter(u => u.supervisor_name === currentUser.full_name);
}

if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'employees') navigate('employees'); });
const supervisors = DB.getSupervisors();
const supOpts = supervisors.map(s => `<option value="${Utils.escape(s.full_name)}">${Utils.escape(s.full_name)}</option>`).join('');
const deptOpts = (window._departments||[]).filter(d => d.is_active).map(d => `<option value="${d.id}">${Utils.escape(d.name)}</option>`).join('');
// ★ #49-p4a: خيارات فلتر النموذج — من النماذج المُسنَدة فعلياً للموظفين المعروضين
const _empTplIds = [...new Set(users.map(u => u.template_id).filter(x => x != null))];
const tplFilterOpts = _empTplIds.map(id => { const t = _tplById(id); const lbl = t ? (t.name || t.job_role || ('نموذج #'+id)) : ('نموذج #'+id); return `<option value="${id}">${Utils.escape(lbl)}</option>`; }).join('');
const _hasNullTpl = users.some(u => u.template_id == null);

// ★ #62: الأساس بعد فلترة الوصول (المشرف يرى فريقه فقط) — يحفظ ترتيب DB.data.users؛ ثم عرض الصفحة الأولى (10)
_empBase = users; _empFiltered = _empBase; _empPage = 1;
const rows = paginate(_empFiltered, 1, EMP_PAGE_SIZE).items.map(empRowHTML).join('');

const subtitle = currentUser.role === 'supervisor' ? 'موظفو فريقك التابعون لإشرافك' : 'إدارة بيانات الموظفين لمتابعة تقييماتهم';
const noteIfNoSup = (currentUser.role === 'admin' || currentUser.role === 'quality_officer') && supervisors.length === 0
? `<div class="alert alert-warning" style="margin-bottom:14px">⚠️ لا يوجد حسابات مشرفين. أضف مشرفاً من <strong>صفحة إدارة المستخدمين</strong> قبل إضافة الموظفين.</div>`
: '';

return `
<div class="page-header">
<div><div class="page-title">الموظفون (${users.length})</div><div class="page-subtitle">${subtitle}</div></div>
${(currentUser.role === 'admin' || currentUser.role === 'quality_officer') ? '<button class="btn btn-primary" id="add-emp-btn">➕ إضافة موظف</button>' : ''}
</div>
${noteIfNoSup}
<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px">
<input type="text" class="form-control emp-filter" id="emp-search-name" placeholder="🔍 ابحث بالاسم...">
<input type="text" class="form-control emp-filter" id="emp-search-num" placeholder="🔢 ابحث بالرقم الوظيفي...">
<select class="form-control emp-filter" id="emp-search-sup">
<option value="">👨‍💼 جميع المشرفين</option>${supOpts}
</select>
<select class="form-control emp-filter" id="emp-search-dept">
<option value="">🏢 جميع الأقسام</option>${deptOpts}
</select>
<select class="form-control emp-filter" id="emp-search-template">
<option value="">📄 جميع النماذج</option>${tplFilterOpts}${_hasNullTpl ? '<option value="none">— بدون نموذج —</option>' : ''}
</select>
<select class="form-control emp-filter" id="emp-search-status">
<option value="">📋 الحالة (الكل)</option>
<option value="active">✓ نشط</option>
<option value="inactive">✗ غير نشط</option>
</select>
<button class="btn btn-secondary" id="emp-clear">🔄 إعادة تعيين</button>
</div>
</div>
<div style="overflow-x:auto">
<table class="table" id="emp-table">
<thead><tr><th>الرقم الوظيفي</th><th>اسم الموظف</th><th>البريد الإلكتروني</th><th>المسمى الوظيفي</th><th>القسم</th><th>اسم المشرف</th><th>حالة الحساب</th><th>تاريخ الإنشاء</th><th>متوسط الأداء</th><th>إجراءات</th></tr></thead>
<tbody>${rows || '<tr><td colspan="10" style="text-align:center;padding:30px;color:var(--muted)">لا يوجد موظفون</td></tr>'}</tbody>
</table>
</div>
<div id="emp-pagination"></div>
</div>`;
}

// قائمة الأدوار الوظيفية (job_role)
const JOB_ROLES = [['real_estate_marketer','مسوّق عقاري'],['designer','مصمّم'],['social_media','سوشيال ميديا'],['seo','SEO'],['content_manager','مدير محتوى'],['quality_agent','موظف جودة']];
const JOB_TITLE_SUGGEST = { real_estate_marketer:'مسوق عقاري', designer:'مصمم', social_media:'مسؤول سوشل ميديا', seo:'مسؤول SEO', content_manager:'مدير المحتوى', quality_agent:'موظف جودة' };
// تحميل الأقسام (مع تخزين) عبر RPC
const _DEPT_CACHE_KEY = 'qe_departments_cache', _DEPT_TTL = 24 * 60 * 60 * 1000;   // ★ #67-C-0: الأقسام شبه ثابتة
async function loadDepartments(force) {
  if (window._departments && window._departments.length && !force) return window._departments;
  // ★ #67-C-0: كاش localStorage (TTL 24h) — يجعل الأقسام متاحة فوراً بعد Hard Refresh؛ تعديلات الأدمن تستدعي force.
  if (!force) {
    try {
      const raw = localStorage.getItem(_DEPT_CACHE_KEY);
      if (raw) { const c = JSON.parse(raw); if (c && Array.isArray(c.d) && c.d.length && (Date.now() - (c.at || 0) < _DEPT_TTL)) { window._departments = c.d; return window._departments; } }
    } catch (_) {}
  }
  try {
    const tok = window.getSessionToken ? window.getSessionToken() : null;
    const { data, error } = await window.sb.rpc('list_departments', { p_session_token: tok });
    if (error || !data || !data.ok || !Array.isArray(data.departments)) throw new Error('تعذّر تحميل الأقسام');
    window._departments = (data && data.departments) ? data.departments : [];
    try { if (window._departments.length) localStorage.setItem(_DEPT_CACHE_KEY, JSON.stringify({ d: window._departments, at: Date.now() })); } catch (_) {}
  } catch (_) { if (!window._departments) window._departments = []; }   // ★ #67-C-0: لا تمسح الكاش القائم عند فشل RPC
  return window._departments;
}

// ★ #48-ui: أُزيلت loadJobRolesByDept/jrLabel/populateJobRole/updateJobRoleHint (dead بعد #46/#50 — ef+usr يستخدمان dropdown النماذج الموحّد)
// ★ #46 (Phase 3-A): dropdown نماذج موحّد لنموذج الموظف (ef) — يحلّ محلّ ef-jobrole + ef-mahzam-tpl
async function loadTemplatesForSelect(deptId, force) {
  deptId = parseInt(deptId);
  if (!deptId) return [];
  window._efTpls = window._efTpls || {};
  if (window._efTpls[deptId] !== undefined && !force) return window._efTpls[deptId];
  const tok = window.getSessionToken ? getSessionToken() : null;
  for (let attempt = 0; attempt < 2; attempt++) {   // retry واحد تلقائي
    try {
      const { data, error } = await window.sb.rpc('list_templates', { p_session_token: tok, p_department_id: deptId });
      if (error) throw error;
      const rows = (Array.isArray(data) ? data : []).filter(t => t.status === 'active');
      window._efTpls[deptId] = rows;
      return rows;
    } catch (_) { /* يُعاد مرّة */ }
  }
  window._efTpls[deptId] = null;   // null = خطأ شبكة (مميّز عن [] = لا نماذج)
  return null;
}
async function populateEfTemplate(deptId, currentTemplateId) {
  const wrap = document.getElementById('ef-template-wrap'), sel = document.getElementById('ef-template'), hint = document.getElementById('ef-template-hint');
  if (!sel || !wrap) return;
  if (!deptId) { wrap.style.display = 'none'; sel.innerHTML = ''; sel.dataset.state = 'none'; if (hint) hint.innerHTML = ''; return; }
  wrap.style.display = '';
  sel.innerHTML = '<option value="">— جاري التحميل… —</option>'; sel.dataset.state = 'loading';
  const tpls = await loadTemplatesForSelect(deptId, true);
  if (tpls === null) {   // خطأ شبكة → زر إعادة + block save
    sel.innerHTML = '<option value="">تعذّر التحميل</option>'; sel.dataset.state = 'error';
    if (hint) hint.innerHTML = `<span style="color:var(--danger)">⚠️ تعذّر تحميل النماذج — <a href="#" onclick="populateEfTemplate('${Utils.escape(String(deptId))}', ${currentTemplateId!=null?currentTemplateId:'null'});return false;">إعادة المحاولة</a></span>`;
    return;
  }
  if (!tpls.length) {   // لا نماذج → رسالة + block save
    sel.innerHTML = '<option value="">— لا نماذج —</option>'; sel.dataset.state = 'empty';
    if (hint) hint.innerHTML = '<span style="color:var(--danger)">⚠️ لا نماذج لهذا القسم — أنشئ نموذجاً من «إدارة النماذج» قبل ربط الموظف.</span>';
    return;
  }
  sel.dataset.state = 'ok';
  const cur = currentTemplateId != null ? String(currentTemplateId) : '';
  const inList = cur && tpls.some(t => String(t.id) === cur);
  let opts = '<option value="">— اختر النموذج —</option>' + tpls.map(t => `<option value="${t.id}" ${String(t.id)===cur?'selected':''}>${Utils.escape(t.name || t.job_role || ('نموذج #'+t.id))}</option>`).join('');
  if (cur && !inList) opts = `<option value="${Utils.escape(cur)}" selected>النموذج الحالي #${Utils.escape(cur)} (مؤرشف)</option>` + opts;   // نموذج مرتبط لكنه غير نشط/مؤرشف
  sel.innerHTML = opts;
  updateEfTemplateHint();
}
function updateEfTemplateHint() {
  const sel = document.getElementById('ef-template'), hint = document.getElementById('ef-template-hint');
  if (!sel || !hint || sel.dataset.state === 'empty' || sel.dataset.state === 'error') return;
  const opt = sel.options[sel.selectedIndex];
  if (sel.value && opt && opt.text.indexOf('(مؤرشف)') >= 0) hint.innerHTML = '<span style="color:#b45309">⚠️ النموذج المرتبط مؤرشف — يُنصح باختيار نموذج نشط بديل من القائمة (سيُبقى الرابط الحالي إن لم تُغيّره).</span>';
  else if (sel.value) hint.innerHTML = '<span style="color:var(--success)">✅ سيُربط الموظف بهذا النموذج (يُشتقّ المسمّى التقني منه تلقائياً).</span>';
  else hint.innerHTML = '<span style="color:var(--muted)">اختر النموذج الذي يُقيَّم الموظف وفقه.</span>';
}
async function onEmpDeptChange() {
  const _d = (document.getElementById('ef-deptid')||{}).value;   // ★ #46: تحميل نماذج القسم الجديد + تصفير الاختيار
  await populateEfTemplate(_d, null);
}
// ★ #46b (PR2): dropdown نماذج موحّد لنموذج المستخدم (usr) — يظهر فقط لـ role=employee + قسم + وجود نماذج
async function populateUsrTemplate(deptId, currentTemplateId) {
  const wrap = document.getElementById('usr-template-wrap'), sel = document.getElementById('usr-template'), hint = document.getElementById('usr-template-hint');
  if (!sel || !wrap) return;
  const roleEl = document.getElementById('usr-role');
  const role = roleEl ? roleEl.value : '';
  if (role !== 'employee' || !deptId) { wrap.style.display = 'none'; sel.innerHTML = ''; sel.dataset.state = 'none'; if (hint) hint.innerHTML = ''; return; }
  wrap.style.display = '';
  sel.innerHTML = '<option value="">— جاري التحميل… —</option>'; sel.dataset.state = 'loading';
  const tpls = await loadTemplatesForSelect(deptId, true);
  if (tpls === null) {
    sel.innerHTML = '<option value="">تعذّر التحميل</option>'; sel.dataset.state = 'error';
    if (hint) hint.innerHTML = `<span style="color:var(--danger)">⚠️ تعذّر تحميل النماذج — <a href="#" onclick="populateUsrTemplate('${Utils.escape(String(deptId))}', ${currentTemplateId!=null?currentTemplateId:'null'});return false;">إعادة المحاولة</a></span>`;
    return;
  }
  if (!tpls.length) {
    sel.innerHTML = '<option value="">— لا نماذج —</option>'; sel.dataset.state = 'empty';
    if (hint) hint.innerHTML = '<span style="color:var(--danger)">⚠️ لا نماذج لهذا القسم — أنشئ نموذجاً من «إدارة النماذج» قبل ربط الموظف.</span>';
    return;
  }
  sel.dataset.state = 'ok';
  const cur = currentTemplateId != null ? String(currentTemplateId) : '';
  const inList = cur && tpls.some(t => String(t.id) === cur);
  let opts = '<option value="">— اختر النموذج —</option>' + tpls.map(t => `<option value="${t.id}" ${String(t.id)===cur?'selected':''}>${Utils.escape(t.name || t.job_role || ('نموذج #'+t.id))}</option>`).join('');
  if (cur && !inList) opts = `<option value="${Utils.escape(cur)}" selected>النموذج الحالي #${Utils.escape(cur)} (مؤرشف)</option>` + opts;
  sel.innerHTML = opts;
  updateUsrTemplateHint();
}
function updateUsrTemplateHint() {
  const sel = document.getElementById('usr-template'), hint = document.getElementById('usr-template-hint');
  if (!sel || !hint || sel.dataset.state === 'empty' || sel.dataset.state === 'error') return;
  const opt = sel.options[sel.selectedIndex];
  if (sel.value && opt && opt.text.indexOf('(مؤرشف)') >= 0) hint.innerHTML = '<span style="color:#b45309">⚠️ النموذج المرتبط مؤرشف — يُنصح باختيار نموذج نشط بديل (سيُبقى الحالي إن لم تُغيّره).</span>';
  else if (sel.value) hint.innerHTML = '<span style="color:var(--success)">✅ سيُربط الموظف بهذا النموذج (يُشتقّ المسمّى التقني منه).</span>';
  else hint.innerHTML = '<span style="color:var(--muted)">اختر النموذج الذي يُقيَّم الموظف وفقه.</span>';
}
async function onUserDeptChange() {
  const _d = (document.getElementById('usr-deptid')||{}).value;   // ★ #46b: dropdown نماذج موحّد + تصفير عند تغيير القسم/الدور
  const sel = document.getElementById('usr-template'); if (sel) sel.value = '';
  await populateUsrTemplate(_d, null);
}
async function showEmployeeModal(editId=null) {
const ed = editId ? DB.getUser(editId) : null;
const depts = (await loadDepartments()).filter(d => d.is_active);
const deptOpts = depts.map(d => `<option value="${d.id}" ${ed && ed.department_id === d.id ? 'selected' : ''}>${Utils.escape(d.name)}</option>`).join('');
// ★ #48-ui: أُزيلت _cgId/CG_JOB_ROLES/jobOpts (dead بعد #46 — لا حقل job_role في نموذج الموظف)
const supervisors = DB.data.users.filter(u => ['supervisor','admin'].includes(u.role) && u.is_active !== false).sort((a,b) => (a.full_name||'').localeCompare(b.full_name||'','ar'));
const currentSup = ed ? (ed.supervisor_name||'') : '';
const supOpts = supervisors.map(s => `<option value="${Utils.escape(s.full_name)}" ${s.full_name===currentSup?'selected':''}>${Utils.escape(s.full_name)} (${Utils.escape(s.role==='admin'?'مدير':'مشرف')})</option>`).join('');
const supDropdown = `<select class="form-control" id="ef-sup">
<option value="">-- بلا مشرف --</option>
${supOpts}
</select>
<div style="font-size:11px;color:var(--muted);margin-top:4px">اختياري — القائمة تشمل المشرفين والمديرين</div>`;

const body = `<form id="emp-form">
<div class="alert alert-info" style="margin-bottom:16px;font-size:13px">
ℹ️ سيتم إنشاء حساب دخول للموظف بالبريد الإلكتروني وكلمة المرور أدناه.
</div>
<div class="grid grid-2">
<div class="form-group"><label class="form-label">اسم الموظف بالكامل *</label><input class="form-control" id="ef-name" required value="${ed?Utils.escape(ed.full_name):''}" placeholder="مثال: أحمد علي محمد"></div>
<div class="form-group"><label class="form-label">الرقم الوظيفي *</label><input class="form-control" id="ef-num" required value="${ed?Utils.escape(ed.employee_number||''):''}" placeholder="مثال: EMP001" ${ed?'readonly':''}></div>
<div class="form-group"><label class="form-label">📧 البريد الإلكتروني *</label><input type="email" class="form-control" id="ef-email" required value="${ed?Utils.escape(ed.email||''):''}" placeholder="employee@example.com"></div>
<div class="form-group"><label class="form-label">📱 رقم الجوال</label><input class="form-control" id="ef-phone" value="${ed?Utils.escape(ed.phone||''):''}" placeholder="05xxxxxxxx"></div>
<div class="form-group"><label class="form-label">الوصف الوظيفي *</label><input class="form-control" id="ef-pos" required value="${ed?Utils.escape(ed.position||''):'موظف خدمة'}"></div>
<div class="form-group"><label class="form-label">👨‍💼 المشرف</label>${supDropdown}</div>
<div class="form-group"><label class="form-label">القسم * <span style="font-size:11px;color:var(--muted)">(يحدّد نموذج التقييم)</span></label><select class="form-control" id="ef-deptid" required onchange="onEmpDeptChange()"><option value="">-- اختر القسم --</option>${deptOpts}</select></div>
<div class="form-group" id="ef-template-wrap" style="${ed && ed.department_id ? '' : 'display:none'}"><label class="form-label">نموذج التقييم * <span style="font-size:11px;color:var(--muted)">(يُقيَّم الموظف وفقه — يُشتقّ منه المسمّى التقني)</span></label><select class="form-control" id="ef-template" onchange="updateEfTemplateHint()"><option value="">— اختر النموذج —</option></select><div id="ef-template-hint" style="font-size:12px;margin-top:5px"></div></div>
<div class="form-group"><label class="form-label">المسمى الوظيفي المرئي <span style="font-size:11px;color:var(--muted)">(يظهر في القوائم والتقارير)</span></label><input class="form-control" id="ef-jobtitle" value="${ed?Utils.escape(ed.job_title||''):''}" placeholder="مثال: مصمم جرافيك"></div>
${!ed ? `<div style="background:#eff6ff;padding:10px;border-radius:8px;font-size:12px;color:var(--primary-dark)">🔐 ستُولَّد كلمة مرور مؤقتة تلقائياً وتُرسَل لبريد الموظف وتُعرَض لك بعد الإضافة.</div>` : ''}
</div>
${!ed ? `<div style="background:#f1f5f9;padding:10px;border-radius:8px;font-size:12px;color:var(--muted);margin-top:8px">
<strong>متطلبات كلمة المرور:</strong> 8 أحرف على الأقل، حرف واحد، رقم واحد، رمز خاص (@!#$%)
</div>` : ''}
</form>`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="ef-save">${ed?'حفظ':'إضافة'}</button>`;
Modal.show(ed?'تعديل بيانات الموظف':'إضافة موظف جديد', body, footer);

// ★ #46 (Phase 3-A): تعبئة dropdown النماذج الموحّد + pre-select users.template_id عند التعديل
populateEfTemplate(ed ? ed.department_id : '', ed ? (ed.template_id||null) : null);

document.getElementById('ef-save').addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const full_name = document.getElementById('ef-name').value.trim();
const employee_number = document.getElementById('ef-num').value.trim();
const position = document.getElementById('ef-pos').value.trim();
const supervisor_name = ((document.getElementById('ef-sup')||{}).value) || '';
const supObj = DB.data.users.find(s => s.full_name === supervisor_name && ['supervisor','admin'].includes(s.role));
const supervisor_id = supObj ? supObj.id : null;
const email = document.getElementById('ef-email').value.trim();
const phone = document.getElementById('ef-phone').value.trim();
const department_id = document.getElementById('ef-deptid').value ? parseInt(document.getElementById('ef-deptid').value) : null;
const deptObj = (window._departments || []).find(d => d.id === department_id);
const department = deptObj ? deptObj.name : '';
const _isCg = isCreativeGeneDept(department_id);
// ★ #46 (Phase 3-A): النموذج الموحّد بدل job_role — الخادم يشتقّ job_role من p_template_id
const _tplSel = document.getElementById('ef-template');
const _tplState = _tplSel ? (_tplSel.dataset.state||'') : '';
const _tplSelVal = _tplSel ? _tplSel.value : '';
const _tplOpt = _tplSel ? _tplSel.options[_tplSel.selectedIndex] : null;
const _tplIsArchived = !!(_tplOpt && _tplOpt.text.indexOf('(مؤرشف)') >= 0);
// نمرّر template_id لنموذج نشط مختار فقط؛ إبقاء المؤرشف الحالي = null (يحفظ الرابط دون إعادة اشتقاق على is_active)
const template_id = (_tplSelVal && !_tplIsArchived) ? parseInt(_tplSelVal) : null;
const job_title = ((document.getElementById('ef-jobtitle')||{}).value || '').trim();

if (!full_name || !employee_number || !position || !email) {
Toast.error('يرجى تعبئة جميع الحقول المطلوبة');
return false;
}
if (!department_id) { Toast.error('الرجاء اختيار القسم'); return false; }
// ★ #46 (Phase 3-A): إلزام النموذج حسب حالة القائمة
if (_tplState === 'error') { Toast.error('تعذّر تحميل نماذج القسم — أعد المحاولة قبل الحفظ'); return false; }
if (_tplState === 'empty') { Toast.error('لا نماذج لهذا القسم — أنشئ نموذجاً من «إدارة النماذج» أولاً'); return false; }
if (_tplState === 'ok' && !_tplSelVal) { Toast.error('الرجاء اختيار نموذج التقييم للموظف'); return false; }
if (!supervisor_name && _isCg) {
if (!confirm('⚠️ لم يتم تعيين مشرف. الإجراءات على هذا الموظف ستكون من admin فقط.\n\nهل تريد المتابعة؟')) return false;
}
// تحذير عند نقل الموظف بين الأقسام
if (ed && ed.department_id && ed.department_id !== department_id) {
if (!confirm('⚠️ تغيير قسم الموظف قد يؤثّر على النموذج المُستخدم في تقييماته الجديدة.\nالتقييمات السابقة محفوظة بـ snapshot ولن تتأثّر.\n\nهل تريد المتابعة؟')) return false;
}
if (!Utils.validateEmail(email)) { Toast.error('بريد إلكتروني غير صالح'); return false; }

const _tok = (window.getSessionToken ? window.getSessionToken() : null);
if (ed) {
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('update_employee_profile', {
p_session_token: _tok, p_user_id: editId,
p_full_name: full_name, p_email: email, p_employee_number: employee_number,
p_position: position, p_department: department, p_phone: phone,
p_supervisor_id: supervisor_id, p_supervisor_name: supervisor_name,
p_department_id: department_id, p_template_id: template_id   // ★ #46: الخادم يشتقّ job_role (بدل p_job_role)
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر الحفظ'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (['admin','quality_officer'].includes(currentUser.role)) { try { await window.sb.rpc('admin_set_job_title', { p_session_token: _tok, p_user_id: editId, p_job_title: job_title }); } catch(_){} }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:['users']}); }catch(_){} }
} else {
const conflict = DB.getUserByEmail(email);
if (conflict && conflict.id !== editId) { Toast.error('البريد الإلكتروني مستخدم مسبقاً'); return false; }
DB.updateUser(editId, { full_name, employee_number, position, supervisor_name, supervisor_id, email, phone, department });
}
Toast.success('تم حفظ التعديلات');
} else {
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('create_employee', {
p_session_token: _tok, p_full_name: full_name, p_email: email, p_employee_number: employee_number,
p_position: position, p_department: department, p_phone: phone,
p_supervisor_id: supervisor_id, p_supervisor_name: supervisor_name,
p_department_id: department_id, p_template_id: template_id   // ★ #46: الخادم يشتقّ job_role (بدل p_job_role)
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر إضافة الموظف'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:['users']}); }catch(_){} }
if (['admin','quality_officer'].includes(currentUser.role) && job_title) { try { const nu = DB.data.users.find(u => u.employee_number === employee_number); if (nu) { await window.sb.rpc('admin_set_job_title', { p_session_token: _tok, p_user_id: nu.id, p_job_title: job_title }); if (window.SupabaseSync && SupabaseSync.pullAll) await SupabaseSync.refreshAfterWrite({tables:['users']}); } } catch(_){} }
try { if (window.EmailService) window.EmailService.sendNewUserEmail({ email, full_name, username: employee_number, role:'employee' }, row.temp_password).catch(()=>{}); } catch(_){}
Modal.close();
Modal.show('✅ تم إضافة الموظف', `<div style="font-size:14px;line-height:1.9"><div class="alert alert-success">أُرسلت كلمة المرور المؤقتة لبريد الموظف. يمكنك نسخها:</div><div class="form-group"><input class="form-control" readonly value="${row.temp_password||''}" style="font-family:monospace;font-weight:700;text-align:center;color:var(--primary)"></div></div>`, `<button class="btn btn-primary" onclick="Modal.close(); navigate('employees')">تم</button>`);
return false;
} else {
const exists = DB.data.users.find(u => u.employee_number === employee_number);
if (exists) { Toast.error('الرقم الوظيفي مستخدم مسبقاً'); return false; }
if (DB.getUserByEmail(email)) { Toast.error('البريد الإلكتروني مستخدم مسبقاً'); return false; }
const password = document.getElementById('ef-pass') ? document.getElementById('ef-pass').value : Utils.generateTempPassword();
DB.createUser({ full_name, username: employee_number, password, employee_number, position, supervisor_name, supervisor_id, role:'employee', department: department || 'قسم الجودة', email, phone, must_change_password:true });
Toast.success('تم إضافة الموظف بنجاح');
}
}
Modal.close();
if (typeof navigate === 'function') navigate('employees');
return true;
});
});
}

// ============================================
// Users Management - إدارة المستخدمين (admin/QO)
// ============================================
function renderUsersAdmin() {
if (!Perms.can('manage_users') && currentUser.role !== 'quality_officer') return '<div class="alert alert-danger">غير مصرح</div>';
const users = DB.data.users.filter(u => u.role !== 'employee');
const isQuality = currentUser.role === 'quality_officer';
const rows = users.map(u => { const lock = isQuality && u.role === 'admin';
const dis = lock ? `disabled title="لا يمكن تعديل حسابات الأدمن" style="opacity:.5;cursor:not-allowed"` : '';
const canDel = currentUser.role === 'admin' && u.id !== currentUser.id;
return `<tr>
<td>${u.id}</td>
<td><div style="display:flex;align-items:center;gap:10px"><div class="user-avatar">${Utils.getInitials(u.full_name)}</div>${Utils.escape(u.full_name)}</div></td>
<td>${Utils.escape(u.email||'-')}</td>
<td>${Utils.roleBadge(u.role)}</td>
<td>${Utils.escape(u.department||'-')}</td>
<td>${u.is_active ? '<span class="badge badge-success">نشط</span>' : '<span class="badge badge-danger">معطّل</span>'}</td>
<td>${Utils.formatDate(u.created_at)}</td>
<td>
<button class="btn btn-sm btn-warning" ${lock?dis:`data-edit-user="${u.id}"`}>تعديل</button>
${currentUser.role === 'admin' ? `<button class="btn btn-sm btn-info" ${lock?dis:`data-reset-pw="${u.id}" title="إعادة تعيين كلمة المرور"`}>🔑</button>` : ''}
${u.is_active
  ? `<button class="btn btn-sm btn-danger" ${lock?dis:`data-deact-user="${u.id}"`}>تعطيل</button>`
  : `<button class="btn btn-sm btn-success" ${lock?dis:`data-act-user="${u.id}"`}>تفعيل</button>`}
${canDel ? `<button class="btn btn-sm" data-delete-user="${u.id}" title="حذف نهائي — لا يمكن التراجع" style="background:#b91c1c;color:#fff">🗑 حذف</button>` : ''}
</td>
</tr>`; }).join('');

const counts = {
admin: users.filter(u => u.role === 'admin').length,
qo: users.filter(u => u.role === 'quality_officer').length,
sup: users.filter(u => u.role === 'supervisor').length
};

return `
<div class="page-header">
<div><div class="page-title">🛡️ إدارة المستخدمين</div><div class="page-subtitle">إدارة حسابات المديرين، موظفي الجودة، والمشرفين</div></div>
<button class="btn btn-primary" id="add-user-btn">➕ إضافة مستخدم</button>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👑</div><div class="stat-value" style="color:white">${counts.admin}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مدير النظام</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⚖️</div><div class="stat-value" style="color:white">${counts.qo}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">موظف الجودة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#0E1A33);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👨‍💼</div><div class="stat-value" style="color:white">${counts.sup}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مشرف</div></div>
</div>

<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<input type="text" class="form-control" id="user-search" placeholder="🔍 ابحث بالاسم، البريد، أو الدور...">
</div>
<div style="overflow-x:auto">
<table class="table" id="users-table">
<thead><tr><th>#</th><th>الاسم</th><th>البريد الإلكتروني</th><th>الدور</th><th>القسم</th><th>الحالة</th><th>تاريخ الإنشاء</th><th>إجراءات</th></tr></thead>
<tbody>${rows || '<tr><td colspan="8" style="text-align:center;padding:20px">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>
</div>`;
}

// ===== م18-أ: الحذف النهائي (Hard Delete) للمستخدم مع كل بياناته — أدمن فقط =====
async function deleteUserFlow(id) {
  const u = DB.getUser(id);
  if (!u) { Toast.error('المستخدم غير موجود'); return; }
  if (currentUser.role !== 'admin') { Toast.error('الحذف النهائي للمدير فقط'); return; }
  if (id === currentUser.id) { Toast.error('لا يمكنك حذف حسابك الخاص'); return; }
  const tok = window.getSessionToken ? getSessionToken() : null;
  let pv = { evaluations:0, pdfs:0, objections:0, cg_weekly:0, cg_actions:0, cg_objections:0 };
  try { const { data } = await window.sb.rpc('get_user_deletion_preview', { p_session_token: tok, p_user_id: id }); if (Array.isArray(data) && data[0]) pv = data[0]; } catch(_){}
  const roleLabel = (Utils.roleName ? Utils.roleName(u.role) : u.role);
  const body = `<div style="font-size:14px;line-height:1.9">
    <div class="alert alert-danger" style="margin-bottom:12px">⚠️ هذا الإجراء <b>لا يمكن التراجع عنه</b> — البيانات ستُحذف نهائياً من قاعدة البيانات ومن التخزين.</div>
    <div style="background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:12px;margin-bottom:12px">
      <b>${Utils.escape(u.full_name)}</b> — ${Utils.escape(u.email||'-')} · ${Utils.escape(roleLabel)} · ${Utils.escape(u.department||'-')}</div>
    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:12px;margin-bottom:12px;color:#991b1b">
      سيتم حذف: <b>${pv.evaluations}</b> تقييم · <b>${pv.pdfs}</b> ملف PDF · <b>${pv.objections}</b> اعتراض · <b>${pv.cg_weekly}</b> تقرير أسبوعي · <b>${pv.cg_actions}</b> إجراء · <b>${pv.cg_objections}</b> اعتراض CG — وكل سجلّات المستخدم.</div>
    <div class="form-group"><label class="form-label">اكتب اسم المستخدم كاملاً: <b>${Utils.escape(u.full_name)}</b></label>
      <input class="form-control" id="del-name-input" autocomplete="off"></div>
    <div class="form-group"><label class="form-label">واكتب <b style="color:#b91c1c">حذف نهائي</b> للتأكيد:</label>
      <input class="form-control" id="del-confirm-input" placeholder="حذف نهائي" autocomplete="off"></div></div>`;
  const footer = `<button class="btn btn-secondary" id="del-cancel">إلغاء</button><button class="btn" id="del-ok" disabled style="background:#b91c1c;color:#fff;opacity:.5">🗑 حذف نهائي</button>`;
  Modal.show('🗑 حذف نهائي للمستخدم', body, footer);
  const nameI = document.getElementById('del-name-input'), confI = document.getElementById('del-confirm-input'), okBtn = document.getElementById('del-ok');
  const check = () => { const ok = nameI.value.trim() === (u.full_name||'').trim() && confI.value.trim() === 'حذف نهائي'; okBtn.disabled = !ok; okBtn.style.opacity = ok ? '1' : '.5'; };
  if (nameI) nameI.addEventListener('input', check);
  if (confI) confI.addEventListener('input', check);
  document.getElementById('del-cancel').addEventListener('click', () => Modal.close());
  okBtn.addEventListener('click', () => _doHardDelete(id, null, false));
}
async function _doHardDelete(id, transferTo, unlink) {
  const tok = window.getSessionToken ? getSessionToken() : null;
  const payload = { p_session_token: tok, p_user_id: id };
  if (transferTo) payload.p_transfer_supervisees_to = transferTo;
  if (unlink) payload.p_unlink_supervisees = true;
  const { data, error } = await window.sb.rpc('delete_user_completely', payload);
  const row = (!error && Array.isArray(data) && data[0]) ? data[0] : (data || null);
  if (!row) { Toast.error((error && error.message) || 'تعذّر الحذف'); return; }
  if (!row.ok && row.code === 'require_transfer') { _showTransferModal(id, row.message); return; }
  if (!row.ok) { const h = handleSessionError(row.message); if (!h) Toast.error(row.message); return; }
  // حذف ملفات PDF خادمياً (آمن — أدمن فقط)
  const paths = row.pdf_paths || [];
  if (paths.length) { try { await window.sb.rpc('delete_storage_pdfs', { p_session_token: tok, p_paths: paths }); } catch(_){} }
  Modal.close();
  if (window.SupabaseSync && SupabaseSync.pullAll) { try { await SupabaseSync.refreshAfterWrite({tables:['users']}); } catch(_){} }
  Toast.success(`تم الحذف النهائي (${row.evaluations_deleted||0} تقييم · ${row.pdfs_deleted||0} ملف)`);
  if (typeof navigate === 'function') navigate(currentPage === 'employees' ? 'employees' : 'users');
}
function _showTransferModal(id, msg) {
  const sups = DB.data.users.filter(x => ['supervisor','admin'].includes(x.role) && x.is_active !== false && x.id !== id && !x.deleted_at);
  const opts = sups.map(s => `<option value="${s.id}">${Utils.escape(s.full_name)} (${s.role==='admin'?'مدير':'مشرف'})</option>`).join('');
  const body = `<div style="font-size:14px;line-height:1.9">
    <div class="alert alert-warning" style="margin-bottom:12px">👥 ${Utils.escape(msg||'لدى هذا المشرف موظفون تابعون')}. اختر إجراءً قبل الحذف:</div>
    <div class="form-group"><label class="form-label">نقل الموظفين إلى مشرف بديل:</label>
      <select class="form-control" id="transfer-sup"><option value="">-- اختر مشرفاً --</option>${opts}</select></div>
    <div style="text-align:center;color:var(--muted);margin:8px 0">أو</div>
    <label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" id="unlink-sup"> إزالة الربط (ترك الموظفين بلا مشرف)</label></div>`;
  const footer = `<button class="btn btn-secondary" id="tr-cancel">إلغاء</button><button class="btn" id="tr-ok" style="background:#b91c1c;color:#fff">تأكيد الحذف</button>`;
  Modal.show('👥 نقل الموظفين قبل الحذف', body, footer);
  document.getElementById('tr-cancel').addEventListener('click', () => Modal.close());
  document.getElementById('tr-ok').addEventListener('click', () => {
    const to = document.getElementById('transfer-sup').value, unlink = document.getElementById('unlink-sup').checked;
    if (!to && !unlink) { Toast.error('اختر مشرفاً بديلاً أو فعّل إزالة الربط'); return; }
    _doHardDelete(id, to ? parseInt(to) : null, unlink);
  });
}
function renderDeletedUsers() {
  if (currentUser.role !== 'admin') return '<div class="alert alert-danger">هذه الشاشة للمدير فقط</div>';
  return `<div class="page-header"><div><div class="page-title">🗑 سجل المحذوفين نهائياً</div><div class="page-subtitle">أرشيف للسجل فقط — البيانات حُذفت نهائياً ولا يمكن استعادتها</div></div>
  <button class="btn btn-secondary" onclick="navigate('users')">← رجوع للمستخدمين</button></div>
  <div class="card"><div style="overflow-x:auto"><table class="table" id="deleted-users-table">
  <thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>القسم</th><th>تقييمات</th><th>ملفات</th><th>تاريخ الحذف</th><th>حذفه</th><th>السبب</th></tr></thead>
  <tbody><tr><td colspan="9" style="text-align:center;padding:20px">…جارٍ التحميل</td></tr></tbody></table></div></div>`;
}
async function loadDeletedUsersTable() {
  const tok = window.getSessionToken ? getSessionToken() : null;
  const tbody = document.querySelector('#deleted-users-table tbody');
  if (!tbody) return;
  const { data, error } = await window.sb.rpc('list_deleted_users_archive', { p_session_token: tok });
  if (error) { tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:20px;color:#b91c1c">تعذّر التحميل: ${Utils.escape(error.message)}</td></tr>`; return; }
  const rows = Array.isArray(data) ? data : [];
  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;padding:20px">لا يوجد سجلّات حذف</td></tr>'; return; }
  tbody.innerHTML = rows.map(r => `<tr><td>${Utils.escape(r.full_name||'-')}</td><td>${Utils.escape(r.email||'-')}</td>
    <td>${Utils.roleBadge ? Utils.roleBadge(r.role) : Utils.escape(r.role)}</td><td>${Utils.escape(r.department||'-')}</td>
    <td>${r.evaluations_count||0}</td><td>${r.pdfs_count||0}</td>
    <td>${Utils.formatDate ? Utils.formatDate(r.deleted_at) : (r.deleted_at||'').slice(0,10)}</td>
    <td>${Utils.escape(r.deleted_by_name||'-')}</td><td>${Utils.escape(r.deletion_reason||'-')}</td></tr>`).join('');
}

// onUserDeptChange مُعرّفة أعلاه (م15 — ديناميكية)
async function showUserModal(editId=null) {
const ed = editId ? DB.getUser(editId) : null;
if (currentUser.role==='quality_officer' && ed && ed.role==='admin') { Toast.error('لا يمكن لموظف الجودة تعديل حسابات الأدمن'); return; }
const depts = (await loadDepartments()).filter(d => d.is_active);
const deptOptsU = depts.map(d => `<option value="${d.id}" ${ed && ed.department_id === d.id ? 'selected' : ''}>${Utils.escape(d.name)}</option>`).join('');
// ★ #48-ui: أُزيلت cgJobOptsU/_cgIdU (dead بعد #50 — لا حقل job_role في نموذج المستخدم)
const supervisors = DB.data.users.filter(u => ['supervisor','admin'].includes(u.role) && u.is_active !== false);
const supOpts = supervisors.map(s => `<option value="${Utils.escape(s.full_name)}" ${ed && ed.supervisor_name===s.full_name?'selected':''}>${Utils.escape(s.full_name)} (${Utils.escape(s.role==='admin'?'مدير':'مشرف')})</option>`).join('');

const body = `<form id="usr-form">
<div class="alert alert-info" style="margin-bottom:14px;font-size:13px">
ℹ️ اختر نوع الحساب من القائمة. الحسابات المصنّفة كمشرف ستظهر تلقائياً في قائمة المشرفين عند إضافة الموظفين.
</div>
<div class="grid grid-2">
<div class="form-group"><label class="form-label">الاسم الكامل *</label><input class="form-control" id="usr-name" required value="${ed?Utils.escape(ed.full_name):''}"></div>
<div class="form-group"><label class="form-label">📧 البريد الإلكتروني *</label><input type="email" class="form-control" id="usr-email" required value="${ed?Utils.escape(ed.email||''):''}"></div>
<div class="form-group"><label class="form-label">📱 رقم الجوال</label><input class="form-control" id="usr-phone" value="${ed?Utils.escape(ed.phone||''):''}"></div>
<div class="form-group"><label class="form-label">القسم <span style="font-size:11px;color:var(--muted)">(إلزامي لغير المدير/الجودة)</span></label><select class="form-control" id="usr-deptid" onchange="onUserDeptChange()"><option value="">-- بلا قسم --</option>${deptOptsU}</select></div>
<div class="form-group" id="usr-template-wrap" style="${ed && ed.role==='employee' && ed.department_id ? '' : 'display:none'}"><label class="form-label">نموذج التقييم * <span style="font-size:11px;color:var(--muted)">(للموظف — يُشتقّ منه المسمّى التقني)</span></label><select class="form-control" id="usr-template" onchange="updateUsrTemplateHint()"><option value="">— اختر النموذج —</option></select><div id="usr-template-hint" style="font-size:12px;margin-top:5px"></div></div>
<div class="form-group"><label class="form-label">الوصف الوظيفي</label><input class="form-control" id="usr-pos" value="${ed?Utils.escape(ed.position||''):''}"></div>
<div class="form-group"><label class="form-label">نوع الحساب *</label>
<select class="form-control" id="usr-role" ${ed?'disabled':''} onchange="onUserDeptChange(); document.getElementById('usr-sup-wrap').style.display = this.value==='employee'?'block':'none'; document.getElementById('usr-num-wrap').style.display = this.value==='employee'?'block':'none'">
<option value="employee" ${ed&&ed.role==='employee'?'selected':''}>👤 موظف</option>
<option value="supervisor" ${ed&&ed.role==='supervisor'?'selected':''}>👨‍💼 مشرف</option>
<option value="quality_officer" ${ed&&ed.role==='quality_officer'?'selected':''}>⚖️ موظف الجودة</option>
${currentUser.role==='admin' ? `<option value="admin" ${ed&&ed.role==='admin'?'selected':''}>👑 مدير النظام</option>` : ''}
</select>${currentUser.role==='quality_officer'?'<div style="font-size:11px;color:var(--muted);margin-top:4px">موظف الجودة لا يمكنه إنشاء حساب مدير</div>':''}</div>
<div class="form-group" id="usr-num-wrap" style="${(ed && ed.role==='employee') || !ed ? '' : 'display:none'}">
<label class="form-label">الرقم الوظيفي ${(!ed)?'(للموظف)':''}</label>
<input class="form-control" id="usr-num" value="${ed?Utils.escape(ed.employee_number||''):''}" placeholder="EMP001">
</div>
<div class="form-group" id="usr-sup-wrap" style="${(ed && ed.role==='employee') || !ed ? '' : 'display:none'}">
<label class="form-label">👨‍💼 المشرف ${(!ed)?'(للموظف فقط)':''}</label>
<select class="form-control" id="usr-sup">
<option value="">-- اختر المشرف --</option>
${supOpts}
</select>
</div>
</div>
${!ed ? `<div style="background:#eff6ff;padding:10px;border-radius:8px;font-size:12px;color:var(--primary-dark);margin-top:6px">
🔐 ستُولَّد كلمة مرور مؤقتة تلقائياً على الخادم، تُرسَل لبريد المستخدم وتُعرَض لك بعد الإنشاء.
</div>` : ''}
</form>`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="usr-save">${ed?'حفظ':'إضافة'}</button>`;
Modal.show(ed?'تعديل بيانات المستخدم':'إضافة مستخدم جديد', body, footer);

// ★ #46b (PR2): تعبئة dropdown النماذج الموحّد للمستخدم + pre-select template_id (يظهر لموظف فقط)
populateUsrTemplate(ed ? ed.department_id : '', ed ? (ed.template_id||null) : null);

document.getElementById('usr-save').addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const full_name = document.getElementById('usr-name').value.trim();
const email = document.getElementById('usr-email').value.trim();
const phone = document.getElementById('usr-phone').value.trim();
const position = document.getElementById('usr-pos').value.trim();
const role = ed ? ed.role : document.getElementById('usr-role').value;
const department_id = document.getElementById('usr-deptid').value ? parseInt(document.getElementById('usr-deptid').value) : null;
const _deptObjU = (window._departments||[]).find(d => d.id === department_id);
const department = _deptObjU ? _deptObjU.name : '';
const _isCgU = isCreativeGeneDept(department_id);
// ★ #46b (PR2): النموذج بدل job_role (للموظف) — الخادم يشتقّ job_role من p_template_id
const _uTplSel = document.getElementById('usr-template');
const _uTplState = _uTplSel ? (_uTplSel.dataset.state||'') : '';
const _uTplVal = _uTplSel ? _uTplSel.value : '';
const _uTplOpt = _uTplSel ? _uTplSel.options[_uTplSel.selectedIndex] : null;
const _uTplArchived = !!(_uTplOpt && _uTplOpt.text.indexOf('(مؤرشف)') >= 0);
const template_id = (_uTplVal && !_uTplArchived) ? parseInt(_uTplVal) : null;   // المؤرشف الحالي → null (يحفظ الرابط)
const employee_number = (document.getElementById('usr-num')||{}).value || '';
const supervisor_name = (document.getElementById('usr-sup')||{}).value || '';
const supObj = supervisor_name ? DB.data.users.find(s => s.full_name === supervisor_name && ['supervisor','admin'].includes(s.role)) : null;
const supervisor_id = supObj ? supObj.id : null;
if (!full_name || !email) { Toast.error('يرجى تعبئة الحقول المطلوبة'); return false; }
if (!Utils.validateEmail(email)) { Toast.error('بريد إلكتروني غير صالح'); return false; }
if (['supervisor','manager','employee'].includes(role) && !department_id) { Toast.error('القسم إلزامي لدور المشرف/الموظف'); return false; }
// ★ #46b (PR2): إلزام النموذج للموظف حسب حالة القائمة
if (role === 'employee' && department_id) {
if (_uTplState === 'error') { Toast.error('تعذّر تحميل نماذج القسم — أعد المحاولة قبل الحفظ'); return false; }
if (_uTplState === 'empty') { Toast.error('لا نماذج لهذا القسم — أنشئ نموذجاً من «إدارة النماذج» أولاً'); return false; }
if (_uTplState === 'ok' && !_uTplVal) { Toast.error('الرجاء اختيار نموذج التقييم للموظف'); return false; }
}
if (role === 'employee' && !supervisor_name && !_isCgU) { Toast.error('يجب اختيار المشرف للموظف'); return false; }

const token = (window.getSessionToken ? window.getSessionToken() : null);
if (ed) {
// تعديل عبر RPC مُصادَق
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('admin_update_user', {
p_session_token: token, p_user_id: editId,
p_full_name: full_name, p_email: email, p_phone: phone, p_department: department, p_position: position,
p_employee_number: ed.role === 'employee' ? employee_number : null,
p_supervisor_id: supervisor_id,
p_department_id: department_id, p_template_id: template_id   // ★ #46b: الخادم يشتقّ job_role
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر الحفظ'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:['users']}); }catch(_){} }
} else {
const upd = { full_name, email, phone, department, position };
if (ed.role === 'employee') { upd.employee_number = employee_number; upd.supervisor_name = supervisor_name; upd.supervisor_id = supervisor_id; }
DB.updateUser(editId, upd);
}
Toast.success('تم حفظ التعديلات');
Modal.close();
if (typeof navigate === 'function') navigate(ed.role === 'employee' ? 'employees' : 'users');
return true;
} else {
// إنشاء عبر RPC مُصادَق — الكلمة المؤقتة تُولَّد على الخادم
const username = role === 'employee' && employee_number ? employee_number : email.split('@')[0];
let tempPw = null;
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('admin_create_user', {
p_session_token: token, p_full_name: full_name, p_email: email, p_username: username, p_role: role,
p_department: department, p_position: position, p_phone: phone,
p_employee_number: role === 'employee' ? employee_number : null,
p_supervisor_id: supervisor_id,
p_department_id: department_id, p_template_id: template_id   // ★ #46b: الخادم يشتقّ job_role
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر إنشاء المستخدم'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
tempPw = row.temp_password;
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:['users']}); }catch(_){} }
} else {
tempPw = Utils.generateTempPassword();
DB.createUser({ full_name, email, phone, department, position, role, username, password: tempPw,
employee_number: role==='employee'?employee_number:'', supervisor_name: role==='employee'?supervisor_name:'-',
supervisor_id: role==='employee'?supervisor_id:null, must_change_password: true });
}
// إرسال الكلمة المؤقتة لبريد المستخدم (fire-and-forget)
try { if (window.EmailService) window.EmailService.sendNewUserEmail({ email, full_name, username, role }, tempPw).catch(()=>{}); } catch(_){}
// عرض الكلمة المؤقتة للمدير ليشاركها (تُغلق بزر تم ثم تحديث القائمة)
Toast.success('تم إنشاء المستخدم');
Modal.show('✅ تم إنشاء المستخدم', `<div style="font-size:14px;line-height:1.9"><div class="alert alert-success">أُرسلت كلمة المرور المؤقتة إلى بريد المستخدم. يمكنك أيضاً نسخها من هنا:</div><div class="form-group"><label class="form-label">كلمة المرور المؤقتة</label><input class="form-control" readonly value="${tempPw||''}" style="font-family:monospace;font-weight:700;text-align:center;color:var(--primary)"></div><div style="color:var(--muted);font-size:12px">سيُطلب منه تغييرها فور أول دخول.</div></div>`, `<button class="btn btn-primary" onclick="Modal.close(); navigate('users')">تم</button>`);
return false; // ندير المودال يدوياً
}
});
});
}

// Reset Password Modal (admin/QO)
function showResetPasswordModal(userId) {
const u = DB.getUser(userId);
if (!u) return;
const body = `<div id="rp-step1">
<div class="alert alert-warning" style="margin-bottom:14px">
⚠️ سيتم إنشاء كلمة مرور مؤقتة جديدة للمستخدم: <strong>${Utils.escape(u.full_name)}</strong> (${Utils.escape(u.email||'-')})
<br><small>سيُطلب من المستخدم تغيير كلمة المرور عند الدخول التالي.</small>
</div>
<div style="text-align:center">هل تريد المتابعة؟</div>
</div>
<div id="rp-step2" style="display:none">
<div class="alert alert-success" style="margin-bottom:14px">
✅ تم إنشاء كلمة المرور المؤقتة الجديدة
</div>
<div class="form-group">
<label class="form-label">المستخدم</label>
<input class="form-control" readonly value="${Utils.escape(u.full_name)} (${Utils.escape(u.email||'-')})">
</div>
<div class="form-group">
<label class="form-label">كلمة المرور المؤقتة</label>
<input class="form-control" id="rp-temp" readonly style="font-family:monospace;font-size:16px;font-weight:700;color:var(--primary);text-align:center;background:#f1f5f9">
</div>
<div style="text-align:center;font-size:13px;color:var(--muted)">انسخ كلمة المرور وأرسلها للمستخدم بطريقة آمنة</div>
</div>`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إغلاق</button><button class="btn btn-warning" id="rp-confirm">إعادة التعيين</button>`;
Modal.show('🔑 إعادة تعيين كلمة المرور', body, footer);

document.getElementById('rp-confirm').addEventListener('click', async (e) => {
const btn = e.currentTarget;
if (btn.dataset.busy === '1') return;
btn.dataset.busy = '1';
const orig = btn.textContent;
btn.disabled = true;
btn.textContent = 'جاري المعالجة...';
try {
const step1 = document.getElementById('rp-step1');
if (step1.style.display !== 'none') {
// إعادة التعيين عبر Supabase RPC مباشرةً (يكتب في القاعدة)
let tempPw = null;
let resetUser = null;
let resetMsg = null;
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('admin_reset_password', { p_user_id: userId, p_session_token: (window.getSessionToken ? window.getSessionToken() : null) });
if (error) { console.warn('admin_reset_password error:', error.message); resetMsg = error.message; }
if (Array.isArray(data) && data.length) {
const row = data[0];
if (row.ok) { tempPw = row.temp_password; resetUser = { email: row.user_email, full_name: row.user_name }; }
else { resetMsg = row.message; }
}
}
if (!tempPw && (!window.sb || !window.sb.rpc)) {
tempPw = DB.resetUserPassword(userId);
resetUser = DB.getUser(userId);
}
if (!tempPw) {
const handled = handleSessionError(resetMsg);
if (!handled) Toast.error(resetMsg || 'تعذّر إعادة التعيين');
btn.textContent = orig; btn.disabled = false; btn.dataset.busy='0';
return;
}
// إرسال الكلمة المؤقتة عبر البريد للمستخدم
if (resetUser && resetUser.email && window.EmailService && typeof window.EmailService.sendNewUserEmail === 'function') {
try { window.EmailService.sendNewUserEmail({ ...resetUser, username: resetUser.username || resetUser.email, role: 'reset' }, tempPw).catch(()=>{}); } catch(_){}
}
step1.style.display = 'none';
document.getElementById('rp-step2').style.display = 'block';
document.getElementById('rp-temp').value = tempPw;
btn.textContent = 'تم';
Toast.success('تم إعادة تعيين كلمة المرور');
// التدقيق يُكتب على الخادم داخل admin_reset_password (لا حاجة لتدقيق عميل)
} else {
btn.textContent = orig;
btn.disabled = false;
btn.dataset.busy = '0';
}
} catch(err) {
console.error(err);
Toast.error('فشلت العملية');
btn.textContent = orig;
btn.disabled = false;
btn.dataset.busy = '0';
}
});
}

function renderViewEmployee(id) {
const emp = DB.getUser(id);
if (!emp) return '<div class="alert alert-danger">الموظف غير موجود</div>';
const evals = evaluationSummaries().filter(e=>e.employee_id===id).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
const avg = evals.length ? Math.round(evals.reduce((sum,e)=>sum+Number(e.percentage||0),0)/evals.length*10)/10 : 0;

const rows = evals.map(e => {
const evr = DB.getUser(e.evaluator_id);
return `<tr style="cursor:pointer" data-nav-eval="${e.id}">
<td>#${e.id}</td>
<td>${Utils.formatDate(e.evaluation_date)}</td>
<td>${Utils.escape(evr ? evr.full_name : '-')}</td>
<td>${e.total_score}/100</td>
<td>${Utils.gradeBadge(e.percentage, e.pass_score_snapshot ?? 85)}</td>
</tr>`;
}).join('');

// أخطاء هذا الشهر vs الشهر السابق
const now = new Date();
const thisY = now.getFullYear(), thisM = now.getMonth();
const prevDate = new Date(thisY, thisM-1, 1);
const prevY = prevDate.getFullYear(), prevM = prevDate.getMonth();

const inMonth = (ev, y, m) => { const d = new Date(ev.evaluation_date); return d.getFullYear()===y && d.getMonth()===m; };
const thisMonthEvals = evals.filter(e => inMonth(e, thisY, thisM));
const prevMonthEvals = evals.filter(e => inMonth(e, prevY, prevM));

const collectErrors = (list) => {
const counts = {};
list.forEach(e => {
if (isPositiveObservation(e)) return;
const k = e.observed_issue === 'أخرى' ? (e.observed_issue_other || 'أخرى') : (e.observed_issue || e.call_type);
if (k) counts[k] = (counts[k]||0)+1;
});
return counts;
};
const thisErrors = collectErrors(thisMonthEvals);
const prevErrors = collectErrors(prevMonthEvals);
const thisTotal = Object.values(thisErrors).reduce((a,b)=>a+b, 0);
const prevTotal = Object.values(prevErrors).reduce((a,b)=>a+b, 0);
const sortedErrors = Object.entries(thisErrors).sort((a,b)=>b[1]-a[1]);

// إجراءات المشرف
const supActions = thisMonthEvals.filter(e => e.supervisor_action).map(e => ({
eval_id: e.id, action: e.supervisor_action === 'أخرى' ? (e.supervisor_action_other||'أخرى') : e.supervisor_action,
notes: e.supervisor_notes, by: e.supervisor_action_by_name, at: e.supervisor_action_at,
percentage: e.percentage
}));

// نسبة التحسن مقارنة بالشهر السابق
const thisAvg = thisMonthEvals.length ? Math.round(thisMonthEvals.reduce((s,x)=>s+x.percentage,0)/thisMonthEvals.length*10)/10 : 0;
const prevAvg = prevMonthEvals.length ? Math.round(prevMonthEvals.reduce((s,x)=>s+x.percentage,0)/prevMonthEvals.length*10)/10 : 0;
const change = thisAvg - prevAvg;

const errorsRows = sortedErrors.map(([k, count], i) => {
const pct = thisTotal ? Math.round((count/thisTotal)*100*10)/10 : 0;
const prevCount = prevErrors[k] || 0;
const diff = count - prevCount;
return `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:${i<3?(i===0?'#ef4444':i===1?'#f59e0b':'#06b6d4'):'#e2e8f0'};color:white;font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(k)}</strong></td>
<td style="text-align:center"><span class="badge badge-warning">${count}</span></td>
<td style="text-align:center">${pct}%</td>
<td style="text-align:center">${prevCount > 0 ? (diff > 0 ? `<span style="color:var(--danger)">▲ +${diff}</span>` : diff < 0 ? `<span style="color:var(--success)">▼ ${diff}</span>` : '<span style="color:var(--muted)">— ثابت</span>') : '<span style="color:var(--info)">جديد</span>'}</td>
</tr>`;
}).join('');

const supActionsHTML = supActions.length ? supActions.map(a => `<tr>
<td><strong>#${a.eval_id}</strong> (${a.percentage}%)</td>
<td><strong style="color:#0E1A33">${Utils.escape(a.action)}</strong></td>
<td>${Utils.escape(a.by||'-')}</td>
<td>${Utils.formatDateTime(a.at)}</td>
<td style="max-width:280px">${Utils.escape((a.notes||'').slice(0,120))}${(a.notes||'').length>120?'...':''}</td>
</tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:14px;color:var(--muted)">لا توجد إجراءات مشرف هذا الشهر</td></tr>';

return `
<div class="page-header">
<div><div class="page-title">${Utils.escape(emp.full_name)}</div><div class="page-subtitle">المسمى: ${empRoleDisplay(emp)} | القسم: ${(() => { const d=(window._departments||[]).find(x=>x.id===emp.department_id); return d?Utils.escape(d.name):Utils.escape(emp.department||'—'); })()} | المشرف: ${Utils.escape(emp.supervisor_name||'-')}${(['admin','quality_officer','supervisor'].includes(currentUser.role) && isMahzamDept(emp.department_id)) ? ' | النموذج المُسنَد: '+Utils.escape((()=>{ const t=_tplById(emp.template_id); return t ? (t.name||t.job_role||'النموذج الافتراضي') : 'النموذج الافتراضي'; })()) : ''}</div></div>
<button class="btn btn-secondary" data-nav="employees">← رجوع</button>
</div>
<div class="stats-grid">
<div class="stat-card"><div class="stat-icon" style="background:var(--primary)">📋</div><div class="stat-value">${evals.length}</div><div class="stat-label">إجمالي التقييمات</div></div>
<div class="stat-card"><div class="stat-icon" style="background:var(--success)">⭐</div><div class="stat-value">${avg}%</div><div class="stat-label">متوسط الأداء العام</div></div>
<div class="stat-card"><div class="stat-icon" style="background:var(--info)">📅</div><div class="stat-value">${thisAvg}%</div><div class="stat-label">متوسط الشهر الحالي</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,${change>=0?'#10b981':'#ef4444'},${change>=0?'#059669':'#dc2626'});color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">${change>=0?'📈':'📉'}</div><div class="stat-value" style="color:white">${change>=0?'+':''}${change.toFixed(1)}%</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مقارنة بالشهر السابق</div></div>
</div>

<div class="card" style="margin-bottom:20px;border-right:4px solid #ef4444">
<div class="card-header" style="background:linear-gradient(to left,#fee2e2,transparent)"><div class="card-title">❌ أكثر الأخطاء تكراراً هذا الشهر</div></div>
<div style="padding:14px;background:#fff7ed;font-size:13px;color:var(--muted)">
الشهر الحالي: <strong>${thisTotal}</strong> خطأ في <strong>${thisMonthEvals.length}</strong> تقييم | الشهر السابق: <strong>${prevTotal}</strong> خطأ في <strong>${prevMonthEvals.length}</strong> تقييم
</div>
<table class="table">
<thead><tr><th>الترتيب</th><th>الملاحظة</th><th style="text-align:center">التكرار</th><th style="text-align:center">النسبة</th><th style="text-align:center">مقارنة بالشهر السابق</th></tr></thead>
<tbody>${errorsRows || '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">لا توجد أخطاء مرصودة هذا الشهر</td></tr>'}</tbody>
</table>
</div>

<div class="card" style="margin-bottom:20px;border-right:4px solid #1D5BD8">
<div class="card-header" style="background:linear-gradient(to left,#ede9fe,transparent)"><div class="card-title">👨‍💼 إجراءات المشرف لمعالجة الأخطاء (${supActions.length})</div></div>
<table class="table">
<thead><tr><th>التقييم</th><th>الإجراء</th><th>المشرف</th><th>التاريخ</th><th>الملاحظات</th></tr></thead>
<tbody>${supActionsHTML}</tbody>
</table>
</div>

<div class="card">
<div class="card-header"><div class="card-title">📋 سجل التقييمات (${evals.length})</div></div>
<table class="table">
<thead><tr><th>#</th><th>التاريخ</th><th>المقيِّم</th><th>الدرجة</th><th>التقدير</th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" style="text-align:center;padding:20px">لا توجد تقييمات</td></tr>'}</tbody>
</table>
</div>`;
}

// ============================================
// Evaluations List
// ============================================
// النموذج المُستخدم — يُستنتج من template_snapshot (مُجمّد) لتقييمات Creative Gene
function usedTemplateLabel(ev) {
if (!ev || !ev.template_snapshot) return '—';
if (ev.template_type === 'section_based' || !ev.template_type) return 'نموذج محزم (بنود) — الافتراضي الأصلي';
if (ev.template_type === 'pdf_based_weekly') {
const ids = ((ev.template_snapshot.criteria)||[]).map(c => c.id);
if (ids.includes('clients_new')) return 'نموذج مسوّق عقاري';
if (ids.includes('design_quality')) return 'نموذج مصمّم';
if (ids.includes('posts')) return 'نموذج سوشيال ميديا';
if (ids.includes('ranking')) return 'نموذج SEO';
if (ids.includes('editorial_plan')) return 'نموذج مدير محتوى';
return 'النموذج الافتراضي';
}
return '—';
}
// ★ #47 (Phase 3-B): المسمّى المعروض = override يدوي (job_title) ← تسمية النموذج المرتبط ← شرطة (ق2)
function _tplById(id) { const a = (DB.data && DB.data.evaluation_templates) || []; return id == null ? null : (a.find(t => t.id === id) || null); }
function empRoleDisplay(emp) {
  if (emp && emp.job_title && emp.job_title.trim()) return Utils.escape(emp.job_title.trim());   // override يدوي يفوز
  const t = _tplById(emp && emp.template_id);
  if (t) {
    const tj = (t.template_jsonb && typeof t.template_jsonb === 'object') ? t.template_jsonb : {};
    const label = (tj.job_title && tj.job_title.trim()) || t.name || (t.job_role ? (typeof cgRoleArabic === 'function' ? cgRoleArabic(t.job_role) : t.job_role) : '');
    if (label) return Utils.escape(label);
  }
  return '<span style="color:var(--muted)">—</span>';   // قيادة/غير مربوط → شرطة (لا يختفي الصف)
}
function jobTitleCell(emp) { return empRoleDisplay(emp); }   // ★ #47: توحيد على empRoleDisplay
function deptBadgeHTML(dept) {
if (!dept) return '<span style="color:var(--muted)">—</span>';
const isCg = dept.code === 'creative_gen';
const style = isCg ? 'background:#f3e5f5;color:#1D5BD8' : 'background:#e3f2fd;color:#1976d2';
return `<span style="${style};padding:2px 8px;border-radius:12px;font-size:12px;white-space:nowrap">${Utils.escape(dept.name)}</span>`;
}
// ★ #61: Pagination للتقييمات (client-side, 10/صفحة) — طبقة عرض فقط، صفر مساس بـDB/API
let _evalBase = [];        // بعد فلتر الدور+القسم+الترتيب DESC (نسخ سطحية + _haystack)
let _evalFiltered = [];    // بعد البحث النصّي
let _evalPage = 1;
let _evalSearchTimer = null;
const EVAL_PAGE_SIZE = 10;

// نصّ البحث لكل تقييم — نفس أعمدة الجدول الـ8 (parity)، بلا chrome ثابت
function evalHaystack(e) {
  const emp = DB.getUser(e.employee_id) || {};
  const evr = DB.getUser(e.evaluator_id) || {};
  const dept = emp.department_id ? (window._departments||[]).find(d => d.id === emp.department_id) : null;
  const grade = Utils.gradeLabel(e.percentage);
  return ['#'+e.id, emp.full_name||'', emp.job_title||'', dept?dept.name:'', Utils.formatDate(e.evaluation_date), evr.full_name||'', (e.total_score)+'/100', grade, (e.percentage)+'%'].join(' ').toLowerCase();
}
// صف واحد (مُستخرَج — نفس القالب السابق حرفياً)
function evalRowHTML(e) {
  const emp = DB.getUser(e.employee_id);
  const evr = DB.getUser(e.evaluator_id);
  const dept = emp ? (window._departments||[]).find(d => d.id === emp.department_id) : null;
  const canEdit = Perms.can('edit_evaluation');
  const canDelete = Perms.can('delete_evaluation');
  return `<tr>
<td>#${e.id}</td>
<td>${e.communication_type==='chat'?'<span title="محادثة">💬</span> ':e.communication_type==='call'?'<span title="اتصال">📞</span> ':''}${Utils.escape(emp?emp.full_name:'-')}</td>
<td>${emp&&emp.job_title?Utils.escape(emp.job_title):'<span style="color:var(--muted)">—</span>'}</td>
<td>${deptBadgeHTML(dept)}</td>
<td>${Utils.formatDate(e.evaluation_date)}</td>
<td>${Utils.escape(evr?evr.full_name:'-')}</td>
<td>${e.total_score}/100</td>
<td>${Utils.gradeBadge(e.percentage, e.pass_score_snapshot ?? 85)}</td>
<td>
<button class="btn btn-sm btn-primary" data-nav-eval="${e.id}">عرض</button>
${canEdit ? ((!e.template_type || e.template_type === 'section_based' || e.template_type === 'pdf_based_weekly')
  ? `<button class="btn btn-sm btn-warning" data-edit-eval="${e.id}">تعديل</button>`
  : `<span style="font-size:11px;color:var(--muted)" title="التقييمات الأسبوعية تُعدَّل من صفحة القسم">التعديل من صفحة القسم</span>`) : ''}
${canDelete ? `<button class="btn btn-sm btn-danger" data-del-eval="${e.id}">حذف</button>` : ''}
</td>
</tr>`;
}
// ★ #64: تُوحِّد الترقيم على الأداة العامة (paginate + renderPagination من #62) — أُزيلت evalPaginationHTML المكرّرة
function evaluationEmptyMessage() {
  const sync = window.SupabaseSync;
  if (sync && !sync.ready) {
    if (sync.pendingPull) return 'جارٍ تحميل التقييمات…';
    if (sync._lastPullError) return 'تعذّر تحميل التقييمات. يرجى تحديث الصفحة للمحاولة مجددًا.';
    return 'جارٍ تحميل التقييمات…';
  }
  return 'لا توجد نتائج مطابقة';
}
function paintEvalPage() {
  const tb = document.querySelector('#eval-table tbody');
  if (!tb) return;
  const r = paginate(_evalFiltered, _evalPage, EVAL_PAGE_SIZE);
  _evalPage = r.page;
  tb.innerHTML = r.items.length
    ? r.items.map(evalRowHTML).join('')
    : `<tr><td colspan="9" style="text-align:center;padding:20px;color:var(--muted)">${evaluationEmptyMessage()}</td></tr>`;
  renderPagination(document.getElementById('eval-pagination'), {
    page: _evalPage, total: _evalFiltered.length, size: EVAL_PAGE_SIZE,
    onChange: (n) => { _evalPage = n; paintEvalPage(); }
  });
}

function evaluationSummaries() {
  return DB.data.evaluation_list || DB.data.evaluations;
}

function listEvaluations() {
  if (!window.sb || !Array.isArray(DB.data.evaluation_list)) {
    return DB.getEvaluations(currentUser.role === 'employee' ? {employee_id:currentUser.id} : {});
  }
  return DB.data.evaluation_list
    .filter(e => currentUser.role !== 'employee' || e.employee_id === currentUser.id)
    .sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
}

function renderEvaluations() {
if(window.sb && window.EvaluationList)return window.EvaluationList.render();
const isEmp = currentUser.role === 'employee';
const isSup = currentUser.role === 'supervisor';
let evals = listEvaluations();
const deptF = currentParams.dept ? parseInt(currentParams.dept) : null;
if (deptF) evals = evals.filter(e => { const u = DB.getUser(e.employee_id); return u && u.department_id == deptF; });
if (!window._departments && !isEmp) loadDepartments(true).then(() => { if (currentPage === 'evaluations') navigate('evaluations', currentParams); });
let deptFilterHTML = '';
if (!isEmp) {
let depts = (window._departments||[]).filter(d => d.is_active);
if (isSup) { const myD = new Set(DB.getUsers({role:'employee'}).filter(e => e.supervisor_id===currentUser.id || e.supervisor_name===currentUser.full_name).map(e => e.department_id)); depts = depts.filter(d => myD.has(d.id)); }
const opts = depts.map(d => `<option value="${d.id}" ${deptF===d.id?'selected':''}>${Utils.escape(d.name)}</option>`).join('');
deptFilterHTML = `<select class="form-control" id="eval-dept-filter" style="max-width:220px"><option value="">جميع الأقسام</option>${opts}</select>`;
}
// ★ #61: بناء _evalBase مع _haystack مرة واحدة (O(n)) + عرض الصفحة الأولى فقط (10 صفوف)
_evalBase = evals.map(e => Object.assign({}, e, { _haystack: evalHaystack(e) }));
_evalFiltered = _evalBase;
_evalPage = 1;
const rows = _evalFiltered.slice(0, EVAL_PAGE_SIZE).map(evalRowHTML).join('');

const _deptObj = deptF ? (window._departments||[]).find(d => d.id === deptF) : null;
const _title = _deptObj ? `تقييمات ${Utils.escape(_deptObj.name)} (${evals.length})` : `التقييمات (${evals.length})`;
const _newEvalBtn = (currentUser.role === 'admin' || currentUser.role === 'quality_officer') ? `<button class="btn btn-primary" data-nav="new-evaluation" ${deptF?`data-navparams='{"dept":${deptF}}'`:''}>➕ تقييم جديد</button>` : '';
return `
<div class="page-header">
<div><div class="page-title">${_title}</div><div class="page-subtitle">${_deptObj?'قسم '+Utils.escape(_deptObj.name):'سجل كامل لجميع التقييمات'}</div></div>
<div style="display:flex;gap:10px;flex-wrap:wrap">
<button class="btn btn-success" id="exp-xlsx">📊 Excel</button>
<button class="btn btn-danger" id="exp-pdf">📄 PDF</button>
${_newEvalBtn}
</div>
</div>
<div class="card">
<div style="padding:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
<input type="text" class="form-control" id="eval-search" placeholder="🔍 ابحث في التقييمات..." style="flex:1;min-width:200px">
${deptF ? '' : deptFilterHTML}
</div>
<div style="overflow-x:auto">
<table class="table" id="eval-table">
<thead><tr><th>#</th><th>الموظف</th><th>المسمى الوظيفي</th><th>القسم</th><th>التاريخ</th><th>المقيِّم</th><th>الدرجة</th><th>التقدير</th><th>إجراءات</th></tr></thead>
<tbody>${rows || `<tr><td colspan="9" style="text-align:center;padding:20px">${evaluationEmptyMessage()}</td></tr>`}</tbody>
</table>
</div>
<div id="eval-pagination"></div>
</div>`;
}

// ============================================
// Observations & Actions Constants
// ============================================
const NO_ISSUE_LABEL = 'لا يوجد ملاحظات';
const OBSERVED_ISSUES = [
NO_ISSUE_LABEL,
'عدم الالتزام بسير المكالمة',
'عدم التحقق من بيانات العميل',
'ضعف شرح المنتج أو الخدمة',
'خطأ في إدخال البيانات',
'تأخر في الاستجابة',
'أخرى'
];
// تحديد ما إذا كانت الملاحظة سلبية (خطأ) أم إيجابية (لا يوجد ملاحظات)
function isPositiveObservation(ev) {
return (ev.observed_issue === NO_ISSUE_LABEL);
}
const ACTIONS_TAKEN = [
'تنبيه شفهي',
'تنبيه كتابي',
'إعادة تدريب',
'جلسة توجيهية',
'لا يوجد إجراء',
'أخرى'
];
// إجراءات المشرف بعد صدور التقييم
const SUPERVISOR_ACTIONS = [
'تنبيه شفهي',
'تنبيه كتابي',
'إعادة تدريب',
'جلسة تطوير وتحسين أداء',
'متابعة خاصة',
'لا يوجد إجراء',
'أخرى'
];

function buildObservedIssueSelect(selected='', other='') {
const opts = OBSERVED_ISSUES.map(o => {
const isPositive = o === NO_ISSUE_LABEL;
const label = isPositive ? '✅ ' + o + ' (تقييم إيجابي)' : o;
return `<option value="${o}" ${o===selected?'selected':''}>${label}</option>`;
}).join('');
return `<select class="form-control" id="ef-observed" required onchange="(function(s){document.getElementById('ef-observed-other-wrap').style.display = s.value==='أخرى'?'block':'none'; document.getElementById('ef-positive-hint').style.display = s.value==='${NO_ISSUE_LABEL}'?'block':'none';})(this)">
<option value="">-- اختر الملاحظة المرصودة --</option>
${opts}
</select>
<div id="ef-positive-hint" style="margin-top:8px;padding:10px 14px;background:linear-gradient(to left,#d1fae5,#ecfdf5);border:1px solid #6ee7b7;border-radius:8px;color:#065f46;font-size:13px;font-weight:600;${selected===NO_ISSUE_LABEL?'':'display:none'}">
✅ تقييم إيجابي - لم يتم رصد أي ملاحظات أو أخطاء، الموظف أدى مهامه بشكل صحيح.
</div>
<div id="ef-observed-other-wrap" style="margin-top:8px;${selected==='أخرى'?'':'display:none'}">
<input class="form-control" id="ef-observed-other" placeholder="اكتب وصف الملاحظة..." value="${Utils.escape(other||'')}">
</div>`;
}

function buildActionTakenSelect(selected='', other='') {
const opts = ACTIONS_TAKEN.map(o => `<option value="${o}" ${o===selected?'selected':''}>${o}</option>`).join('');
return `<select class="form-control" id="ef-action" required onchange="document.getElementById('ef-action-other-wrap').style.display = this.value==='أخرى'?'block':'none'">
<option value="">-- اختر الإجراء المتخذ --</option>
${opts}
</select>
<div id="ef-action-other-wrap" style="margin-top:8px;${selected==='أخرى'?'':'display:none'}">
<input class="form-control" id="ef-action-other" placeholder="اكتب وصف الإجراء..." value="${Utils.escape(other||'')}">
</div>`;
}

// Supervisor Action Modal - إجراء المشرف بعد التقييم
function showSupervisorActionModal(evalId) {
const ev = DB.getEvaluation(evalId);
if (!ev) return;
const emp = DB.getUser(ev.employee_id);
const isEdit = !!ev.supervisor_action;
const actOpts = SUPERVISOR_ACTIONS.map(o => `<option value="${o}" ${o===ev.supervisor_action?'selected':''}>${o}</option>`).join('');

const body = `<div class="alert alert-info" style="margin-bottom:14px;font-size:13px">
👨‍💼 إجراء المشرف على تقييم <strong>#${ev.id}</strong> للموظف <strong>${Utils.escape(emp?emp.full_name:'-')}</strong> (${ev.percentage}% - ${Utils.gradeLabel(ev.percentage)})
</div>
<div class="form-group">
<label class="form-label">الإجراء المتخذ من قِبَل المشرف *</label>
<select class="form-control" id="sa-action" required onchange="document.getElementById('sa-other-wrap').style.display = this.value==='أخرى'?'block':'none'">
<option value="">-- اختر الإجراء --</option>${actOpts}
</select>
<div id="sa-other-wrap" style="margin-top:8px;${ev.supervisor_action==='أخرى'?'':'display:none'}">
<input class="form-control" id="sa-action-other" placeholder="اكتب وصف الإجراء..." value="${Utils.escape(ev.supervisor_action_other||'')}">
</div>
</div>
<div class="form-group">
<label class="form-label">ملاحظات / توصيات المشرف</label>
<textarea class="form-control" id="sa-notes" rows="4" placeholder="أضف ملاحظاتك أو توصياتك للموظف...">${Utils.escape(ev.supervisor_notes||'')}</textarea>
</div>
${ev.supervisor_action_at ? `<div style="background:#f1f5f9;padding:10px;border-radius:8px;font-size:12px;color:var(--muted)">
آخر تسجيل: ${Utils.escape(ev.supervisor_action_by_name||'-')} - ${Utils.formatDateTime(ev.supervisor_action_at)}
</div>` : ''}`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="sa-save">${isEdit?'تحديث':'حفظ الإجراء'}</button>`;
Modal.show('⚖️ تسجيل إجراء المشرف', body, footer);

document.getElementById('sa-save').addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const action = document.getElementById('sa-action').value;
const action_other = (document.getElementById('sa-action-other')||{}).value || '';
const notes = document.getElementById('sa-notes').value.trim();
if (!action) { Toast.error('يرجى اختيار الإجراء'); return false; }
if (action === 'أخرى' && !action_other.trim()) { Toast.error('يرجى كتابة وصف الإجراء'); return false; }
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('record_supervisor_action', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_eval_id: evalId, p_action: action, p_action_other: action_other.trim(), p_notes: notes
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر تسجيل الإجراء'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:evalId}); }catch(_){} }
try { const ev=DB.getEvaluation(evalId); if (ev && window.EmailService) window.EmailService.sendActionEmail(ev, {action, notes}).catch(()=>{}); } catch(_){}
} else {
DB.recordSupervisorAction(evalId, { action, action_other: action_other.trim(), notes });
}
Toast.success('تم تسجيل إجراء المشرف');
Modal.close();
if (typeof navigate === 'function') navigate('view-evaluation', { id: evalId });
return true;
});
});
}

// ============================================
// New Evaluation Form
// ============================================
// عرض نوع التواصل + المرجع في صفحة التفاصيل (رابط/tel/نصّ حسب النوع)
function renderCommDisplay(ev) {
const t = ev && ev.communication_type;
const ref = (ev && ev.communication_reference) || '';
if (!t && !ref) return '';
const typeLabel = t === 'chat' ? '💬 محادثة' : (t === 'call' ? '📞 اتصال' : 'غير محدّد');
const refLabel = t === 'chat' ? 'رابط المحادثة' : (t === 'call' ? 'رقم/كود المكالمة' : 'المرجع');
let refHtml;
if (!ref) refHtml = '<span style="color:var(--muted)">غير محدّد</span>';
else if (t === 'chat' && /^https?:\/\//i.test(ref)) refHtml = `<a href="${Utils.escape(ref)}" target="_blank" rel="noopener">${Utils.escape(ref)}</a>`;
else if (t === 'call' && /^[+\d][\d\s\-]{5,}$/.test(ref)) refHtml = `<a href="tel:${Utils.escape(ref.replace(/\s/g,''))}">${Utils.escape(ref)}</a>`;
else refHtml = Utils.escape(ref);
return `<div class="alert alert-info"><strong>📡 نوع التواصل:</strong> ${typeLabel} &nbsp;|&nbsp; <strong>${refLabel}:</strong> ${refHtml}</div>`;
}

// حقل "نوع التواصل" + الحقل المشروط (المرجع) — يُستخدم في نموذجي الإنشاء والتعديل
function buildCommTypeField(ev) {
const t = (ev && ev.communication_type) ? ev.communication_type : '';
const r = (ev && ev.communication_reference) ? ev.communication_reference : '';
const isChat = t === 'chat';
const lbl = isChat ? 'رابط المحادثة' : 'رقم/كود المكالمة';
const ph = isChat ? 'ألصق رابط المحادثة هنا' : 'أدخل رقم أو كود المكالمة';
return `
<div class="form-group"><label class="form-label">📡 نوع التواصل *</label>
<select class="form-control" id="ef-commtype" required data-prev="${t}" onchange="(function(s){var w=document.getElementById('ef-commref-wrap'),i=document.getElementById('ef-commref'),l=document.getElementById('ef-commref-label');if(!s.value){w.style.display='none';i.value='';s.dataset.prev='';return;}w.style.display='block';if(s.value==='chat'){l.textContent='رابط المحادثة *';i.placeholder='ألصق رابط المحادثة هنا';}else{l.textContent='رقم/كود المكالمة *';i.placeholder='أدخل رقم أو كود المكالمة';}if(s.dataset.prev&&s.dataset.prev!==s.value){i.value='';}s.dataset.prev=s.value;})(this)">
<option value="">-- اختر --</option>
<option value="chat" ${isChat?'selected':''}>💬 محادثة</option>
<option value="call" ${t==='call'?'selected':''}>📞 اتصال</option>
</select></div>
<div class="form-group" id="ef-commref-wrap" style="${t?'':'display:none'}">
<label class="form-label" id="ef-commref-label">${lbl} *</label>
<input class="form-control" id="ef-commref" placeholder="${ph}" value="${Utils.escape(r)}">
</div>`;
}

function cgDeptId() {
// ★ PR#73: موحّد عبر deptIdByCode (DRY) — نفس السلوك السابق مع احتياط 3
const id = deptIdByCode('creative_gen');
if (id != null) return id;
// آخر ملاذ (شبه مستحيل بعد كاش الإقلاع). لا نرمي: cgDeptId يُستدعى تزامنياً داخل الرسم (throw = كسر صفحة CG).
console.error('[cgDeptId] الأقسام غير محمّلة — يُفترض ألا يحدث بعد #67-C-0 (كاش + تحميل عند الإقلاع)');
return 3;
}

// مركز التقييم: قسمان منفصلان بصرياً (محزم / Creative Gene)
function renderEvalHub() {
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'new-evaluation' && !currentParams.dept) navigate('new-evaluation', {}); });
const mId = mahzamDeptId(), cId = cgDeptId();
return `
<div class="page-header"><div><div class="page-title">التقييم</div><div class="page-subtitle">اختر القسم لبدء التقييم أو إدارته</div></div></div>
<div class="card" style="border-top:4px solid var(--primary);margin-bottom:20px">
<div class="card-header" style="background:linear-gradient(to left,#e0edff,transparent)"><div class="card-title">📊 قسم محزم</div></div>
<div class="card-body" style="display:flex;gap:10px;flex-wrap:wrap">
<button class="btn btn-primary" onclick="navigate('new-evaluation',{dept:${mId}})">➕ تقييم جديد — محزم</button>
<button class="btn btn-secondary" onclick="navigate('evaluations',{dept:${mId}})">📋 تقييمات محزم</button>
<button class="btn btn-secondary" onclick="navigate('settings',{tab:'form'})">⚙️ تخصيص نموذج محزم</button>
</div></div>
<div class="card" style="border-top:4px solid #a855f7">
<div class="card-header" style="background:linear-gradient(to left,#f3e8ff,transparent)"><div class="card-title">🎨 قسم Creative Gene</div></div>
<div class="card-body" style="display:flex;gap:10px;flex-wrap:wrap">
<button class="btn btn-primary" onclick="navigate('new-evaluation',{dept:${cId}})">➕ تقييم جديد — Creative Gene</button>
<button class="btn btn-secondary" onclick="navigate('cg-week')">📄 أسبوع Creative Gene</button>
<button class="btn btn-secondary" onclick="navigate('cg-objections')">⚖️ اعتراضات Creative Gene</button>
<button class="btn btn-secondary" onclick="navigate('settings',{tab:'cg'})">⚙️ تخصيص نموذج Creative Gene</button>
</div></div>`;
}

function renderNewEvaluation(deptFilter) {
if (!deptFilter) return renderEvalHub();
deptFilter = parseInt(deptFilter);
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'new-evaluation') navigate('new-evaluation', { dept: deptFilter }); });
const dept = (window._departments||[]).find(d => d.id === deptFilter);
const deptName = dept ? dept.name : '';
let employees = DB.getUsers({ role:'employee', active:true }).filter(e => e.department_id == deptFilter);
const empOpts = employees.map(e => `<option value="${e.id}">${Utils.escape(e.full_name)}</option>`).join('');
return `
<div class="page-header">
<div><div class="page-title">تقييم جديد — ${Utils.escape(deptName)}</div><div class="page-subtitle">اختر الموظف لبدء التقييم</div></div>
<button class="btn btn-secondary" onclick="navigate('new-evaluation',{})">← رجوع</button>
</div>
<div class="card">
<div class="card-header"><div class="card-title">📋 بيانات التقييم</div></div>
<div class="card-body">
<div class="grid grid-2">
<div class="form-group"><label class="form-label">الموظف *</label><select class="form-control" id="ef-employee" required><option value="">-- اختر --</option>${empOpts}</select></div>
<div class="form-group"><label class="form-label">تاريخ التقييم *</label><input type="date" class="form-control" id="ef-date" min="2000-01-01" max="${new Date().toISOString().slice(0,10)}" required value="${new Date().toISOString().substring(0,10)}"></div>
</div>
${employees.length ? '' : '<div class="alert alert-info" style="margin-top:10px">لا يوجد موظفون في هذا القسم.</div>'}
</div>
</div>
<div id="neval-body"><div class="alert alert-info">اختر الموظف لعرض نموذج التقييم.</div></div>`;
}

// جسم النموذج القطاعي (محزم) — نفس تجربة التقييم الحالية بدون بطاقة الموظف/التاريخ (أصبحت مشتركة)
function renderSectionEvalBody(tplJson) {
const C = tplJson || CRITERIA;   // ★ #59: نموذج الموظف المُمرَّر (fallback للعام — توافق)
const A = C.answers;
const sectionsHTML = C.sections.map(s => `
<div class="card">
<div class="card-header">
<div class="card-title">${Utils.escape(s.title)} ${s.type === 'critical' ? '<span class="badge badge-danger" style="margin-right:8px">حرج</span>' : ''}</div>
<div style="color:var(--muted);font-size:13px">${s.weight} نقطة</div>
</div>
<div class="card-body" style="padding:0">
${s.subsections.map(sub => `
${s.subsections.length > 1 || s.type === 'non-critical' ? `<div class="subsection-title">${Utils.escape(sub.title)} ${sub.weight ? `<span style="font-weight:400;font-size:12px">(${sub.weight} نقطة)</span>` : ''}</div>` : ''}
${sub.items.map(it => `
<div class="eval-item">
<div class="eval-item-label">${Utils.escape(it.label)}</div>
<div class="eval-item-options">
<label><input type="radio" name="item-${it.key}" value="${A.OK}" checked> ✅ لا يوجد خطأ</label>
<label><input type="radio" name="item-${it.key}" value="${A.ERR}"> ❌ يوجد خطأ</label>
<label><input type="radio" name="item-${it.key}" value="${A.NA}"> ⚪ لا ينطبق</label>
</div>
</div>`).join('')}
`).join('')}
</div>
</div>`).join('');
return `<form id="new-eval-form">
<div class="card">
<div class="card-header"><div class="card-title">📋 تفاصيل الملاحظة</div></div>
<div class="card-body">
<div class="form-group"><label class="form-label">🔍 الملاحظة المرصودة *</label>${buildObservedIssueSelect()}</div>
${buildCommTypeField(null)}
<div class="form-group"><label class="form-label">ملاحظات إضافية</label><textarea class="form-control" id="ef-notes" rows="2"></textarea></div>
</div>
</div>
${sectionsHTML}
<div class="card" style="border:2px solid var(--warning);background:#fffbeb">
<div class="card-header" style="background:#fef3c7"><div class="card-title">⚖️ الإجراء المتخذ</div></div>
<div class="card-body">
<div class="alert alert-warning" style="margin-bottom:14px;font-size:13px">⚠️ تحديد الإجراء المتخذ إلزامي قبل اعتماد التقييم</div>
<div class="form-group"><label class="form-label">الإجراء المتخذ *</label>${buildActionTakenSelect()}</div>
</div>
</div>
<div class="card" style="position:sticky;bottom:0;z-index:10;border:2px solid var(--primary)">
<div class="card-body">
<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
<div>
<div style="font-size:13px;color:var(--muted)">الدرجة الإجمالية</div>
<div id="live-score" style="font-size:32px;font-weight:800;color:var(--primary)">100 / 100</div>
<div id="live-grade">${Utils.gradeBadge(100)}</div>
</div>
<div style="display:flex;gap:10px">
<button type="button" class="btn btn-secondary" data-nav="evaluations" data-navparams='${JSON.stringify(currentParams.section?{section:currentParams.section}:{})}'>إلغاء</button>
<button type="submit" class="btn btn-success" style="padding:12px 26px;font-size:15px">💾 حفظ التقييم</button>
</div>
</div>
</div>
</div>
</form>`;
}

// ===== الأدوات المشتركة للتفرّع حسب القسم =====
function weekStartSaturdayJS(dateStr) {
const d = dateStr ? new Date(dateStr + 'T00:00:00Z') : new Date();  // #33: UTC صريح — مستقل عن TZ
const off = (d.getUTCDay() + 1) % 7; // 6=السبت → 0
d.setUTCDate(d.getUTCDate() - off);
return d.toISOString().substring(0, 10);
}
async function loadTemplateFor(deptId) {
window._templates = window._templates || {};
if (window._templates[deptId]) return window._templates[deptId];
const tok = window.getSessionToken ? getSessionToken() : null;
const { data } = await window.sb.rpc('get_template_for_department', { p_session_token: tok, p_department_id: parseInt(deptId) });
window._templates[deptId] = (Array.isArray(data) ? data[0] : data) || { ok:false };
return window._templates[deptId];
}
async function renderEvalBodyForEmployee(empId) {
const body = document.getElementById('neval-body');
if (!body) return;
if (!empId) { body.innerHTML = '<div class="alert alert-info">اختر الموظف لعرض نموذج التقييم.</div>'; return; }
const emp = DB.getUser(empId);
await loadDepartments();
const dept = (emp && emp.department_id) ? (window._departments || []).find(d => d.id === emp.department_id) : null;
const depType = dept ? dept.template_type : 'section_based';
// ★ #63: task_based_weekly = 0 قوالب في DB (مسار قديم/ميت عملياً) — حماية دفاعية: تحذير + fallback صلب
if (depType === 'task_based_weekly') {
console.warn('[renderEvalBodyForEmployee] task_based_weekly path (legacy — 0 templates in DB) dept:', dept.id, 'emp:', empId);
body.innerHTML = '<div class="card"><div class="card-body">⏳ جارٍ تحميل النموذج…</div></div>';
const dtpl = await loadTemplateFor(dept.id);
if (!dtpl || !dtpl.ok || !dtpl.exists || !dtpl.template || !dtpl.template.task_scoring) {
console.warn('[renderEvalBodyForEmployee] لا يوجد نموذج أسبوعي صالح للقسم', dept.id, '— عرض fallback');
body.innerHTML = '<div class="card"><div class="card-body"><div class="alert alert-warning">لا يوجد نموذج أسبوعي صالح لهذا القسم. تواصل مع المسؤول لإعداد النموذج قبل التقييم.</div></div></div>';
return;
}
body.innerHTML = renderWeeklyEvalBody(dept, emp, dtpl.template);
attachWeeklyHandlers(dept, emp, dtpl.template);
return;
}
// ★ #59: section_based + pdf_based_weekly → المصدر الوحيد = emp.template_id (النوع من النموذج لا القسم)
if (!emp || emp.template_id == null) {
body.innerHTML = `<div class="card"><div class="card-body"><div class="alert alert-danger">لم يتم تعيين نموذج للموظف — عيّنه من إدارة الموظفين.</div><button class="btn btn-primary" onclick="navigate('employees')">الذهاب لإدارة الموظفين</button></div></div>`;
return;
}
body.innerHTML = '<div class="card"><div class="card-body">⏳ جارٍ تحميل النموذج…</div></div>';
const tpl = await fetchTemplateById(emp.template_id);
if (!tpl) { body.innerHTML = '<div class="alert alert-danger">النموذج المربوط غير موجود أو غير نشط. راجع الربط من إدارة الموظفين.</div>'; return; }
console.info('[renderEvalBodyForEmployee] routed by:', tpl.template_type, 'template_id:', emp.template_id);   // ★ #59 tracing
if (tpl.template_type === 'pdf_based_weekly') {
await renderPdfEvalInto(body, emp, tpl);
} else {
if (tpl.template_type && tpl.template_type !== 'section_based') console.warn('[renderEvalBodyForEmployee] unknown template_type, defaulting to section:', tpl.template_type);   // ★ (أ)
body.innerHTML = renderSectionEvalBody(tpl.template_jsonb);
attachSectionEvalHandlers(tpl.template_jsonb);
}
}
function weeklyTaskRowHTML(dims) {
const cells = dims.map(dm => {
if (dm.type === 'choice') {
const opts = (dm.options || []).map(o => `<option value="${o}">${o}</option>`).join('');
return `<td><select class="form-control wk-dim" data-dim="${dm.id}">${opts}</select></td>`;
}
return `<td><input type="number" min="${dm.min!=null?dm.min:0}" max="${dm.max!=null?dm.max:100}" class="form-control wk-dim" data-dim="${dm.id}" value="0" style="min-width:80px"></td>`;
}).join('');
return `<tr><td><input type="text" class="form-control wk-taskname" placeholder="اسم المهمة" style="min-width:140px"></td>${cells}<td><button type="button" class="btn btn-sm btn-danger wk-del-task">✕</button></td></tr>`;
}
function renderWeeklyEvalBody(dept, emp, template) {
const job = (_tplById(emp.template_id)||{}).job_role || emp.job_role;   // ★ #56: الدور من النموذج المربوط (اتّساق مع الخادم) — fallback job_role
const jobLabel = ROLE_NAMES[job] || job || '—';
const dims = (template.task_scoring && template.task_scoring.dimensions) || [];
const kpis = (template.role_kpis && template.role_kpis[job]) || [];
const ws = weekStartSaturdayJS();
const we = weekStartSaturdayJS(ws); const weD = new Date(ws + 'T00:00:00'); weD.setDate(weD.getDate() + 6);
const weStr = weD.toISOString().substring(0, 10);
const dimHead = dims.map(dm => `<th>${Utils.escape(dm.name)}</th>`).join('');
let kpiHTML;
if (!job) kpiHTML = '<div class="alert alert-warning">هذا الموظف بلا دور وظيفي — عيّن الدور من صفحة الموظفين لعرض مؤشراته.</div>';
else if (!kpis.length) kpiHTML = '<div class="alert alert-info">لا توجد مؤشرات معرّفة لهذا الدور في النموذج.</div>';
else kpiHTML = kpis.map(k => {
const hint = k.type === 'count' ? `الهدف: ${k.target!=null?k.target:'غير محدّد'}${k.lower_is_better?' — أقل أفضل':''}` : 'نسبة مئوية 0-100';
return `<div class="form-group"><label class="form-label">${Utils.escape(k.name)} <span style="color:var(--muted);font-size:12px">(${hint})</span></label><input type="number" min="0" class="form-control" data-kpi="${k.id}" placeholder="0"></div>`;
}).join('');
return `<form id="weekly-eval-form">
<div class="card"><div class="card-header"><div class="card-title">📅 التقييم الأسبوعي — ${jobLabel}</div></div>
<div class="card-body"><div class="grid grid-2">
<div class="form-group"><label class="form-label">بداية الأسبوع (السبت) *</label><input type="date" class="form-control" id="wk-start" value="${ws}"></div>
<div class="form-group"><label class="form-label">نهاية الأسبوع *</label><input type="date" class="form-control" id="wk-end" value="${weStr}"></div>
</div></div></div>
<div class="card"><div class="card-header"><div class="card-title">✅ المهام</div><button type="button" class="btn btn-sm btn-secondary" id="wk-add-task">➕ إضافة مهمة</button></div>
<div class="card-body" style="padding:0;overflow-x:auto">
<table class="table" id="wk-tasks"><thead><tr><th>المهمة</th>${dimHead}<th></th></tr></thead><tbody></tbody></table>
</div></div>
<div class="card"><div class="card-header"><div class="card-title">📊 مؤشرات الأداء (${jobLabel})</div></div><div class="card-body">${kpiHTML}</div></div>
<div class="card"><div class="card-body"><div class="form-group"><label class="form-label">ملاحظات</label><textarea class="form-control" id="wk-notes" rows="2"></textarea></div></div></div>
<div class="card" style="position:sticky;bottom:0;z-index:10;border:2px solid var(--primary)"><div class="card-body">
<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
<div><div style="font-size:13px;color:var(--muted)">النتيجة التقديرية</div><div id="wk-score" style="font-size:32px;font-weight:800;color:var(--primary)">—</div><div id="wk-grade"></div></div>
<div style="display:flex;gap:10px"><button type="button" class="btn btn-secondary" data-nav="evaluations" data-navparams='${JSON.stringify(currentParams.section?{section:currentParams.section}:{})}'>إلغاء</button><button type="submit" class="btn btn-success" style="padding:12px 26px;font-size:15px">💾 حفظ التقييم الأسبوعي</button></div>
</div></div></div>
</form>`;
}
function collectWeeklyTasks() {
const tasks = [];
document.querySelectorAll('#wk-tasks tbody tr').forEach(tr => {
const name = ((tr.querySelector('.wk-taskname') || {}).value || '').trim();
const o = { name: name };
tr.querySelectorAll('.wk-dim').forEach(inp => { o[inp.dataset.dim] = parseFloat(inp.value) || 0; });
tasks.push(o);
});
return tasks.filter(t => t.name || t.completion || t.timeliness || t.quality);
}
function collectWeeklyKpis() {
const k = {};
document.querySelectorAll('[data-kpi]').forEach(inp => { if (inp.value !== '') k[inp.dataset.kpi] = parseFloat(inp.value) || 0; });
return k;
}
function computeTaskBasedPreview(tasks, kpis, kpiDefs) {
let tsum = 0, tn = 0;
tasks.forEach(t => { tsum += ((+t.completion||0) + (+t.timeliness||0) + (+t.quality||0)) / 3; tn++; });
const tasksAvg = tn ? tsum / tn : 0;
let ksum = 0, kn = 0;
(kpiDefs || []).forEach(k => {
const v = kpis[k.id] != null ? kpis[k.id] : 0;
const lower = !!k.lower_is_better; let nrm;
if (k.type === 'percentage') nrm = lower ? 100 - v : v;
else { const tgt = k.target; if (tgt == null || tgt === 0) nrm = null; else if (lower) nrm = 100 - Math.max(0, v - tgt) / tgt * 100; else nrm = v / tgt * 100; }
if (nrm != null) { nrm = Math.min(100, Math.max(0, nrm)); ksum += nrm; kn++; }
});
const kpisAvg = kn ? ksum / kn : 0;
return Math.round(((tasksAvg + kpisAvg) / 2) * 100) / 100;
}
function attachWeeklyHandlers(dept, emp, template) {
const form = document.getElementById('weekly-eval-form');
if (!form) return;
const dims = (template.task_scoring && template.task_scoring.dimensions) || [];
const kpiDefs = (template.role_kpis && template.role_kpis[(_tplById(emp.template_id)||{}).job_role || emp.job_role]) || [];   // ★ #56: الدور من النموذج المربوط
const tbody = form.querySelector('#wk-tasks tbody');
const updateLive = () => {
const score = computeTaskBasedPreview(collectWeeklyTasks(), collectWeeklyKpis(), kpiDefs);
document.getElementById('wk-score').textContent = score + ' / 100';
document.getElementById('wk-grade').innerHTML = Utils.gradeBadge(score);
};
const bindLive = () => { form.querySelectorAll('.wk-dim,[data-kpi]').forEach(el => { el.oninput = updateLive; el.onchange = updateLive; }); };
const addRow = () => { tbody.insertAdjacentHTML('beforeend', weeklyTaskRowHTML(dims)); bindLive(); };
// #33: تطبيع بداية الأسبوع إلى السبت فور تغيير التاريخ (شفافية عبر Toast خفيف، لا modal)
const wkStartEl = form.querySelector('#wk-start'), wkEndEl = form.querySelector('#wk-end');
if (wkStartEl) wkStartEl.addEventListener('change', () => {
const norm = weekStartSaturdayJS(wkStartEl.value);
if (wkStartEl.value && norm !== wkStartEl.value) { wkStartEl.value = norm; Toast.info ? Toast.info('تم تطبيق التاريخ إلى سبت أسبوعك') : Toast.success('تم تطبيق التاريخ إلى سبت أسبوعك'); }
if (wkEndEl) wkEndEl.value = weekEndStr(norm || wkStartEl.value);
});
form.querySelector('#wk-add-task').addEventListener('click', addRow);
tbody.addEventListener('click', e => { if (e.target.closest('.wk-del-task')) { e.target.closest('tr').remove(); updateLive(); } });
addRow();
updateLive();
form.addEventListener('submit', async e => {
e.preventDefault();
const btn = form.querySelector('button[type=submit]');
await submitWithFeedback(btn, 'جاري حفظ التقييم الأسبوعي...', null, async () => {
const tasks = collectWeeklyTasks();
if (!tasks.length) { Toast.error('أضف مهمة واحدة على الأقل'); return false; }
const rawWs = document.getElementById('wk-start').value;
if (!rawWs) { Toast.error('حدّد بداية الأسبوع'); return false; }
const ws = weekStartSaturdayJS(rawWs), we = weekEndStr(ws);  // #33: تطبيع إلى سبت الأسبوع + نهاية متّسقة
const kpis = collectWeeklyKpis();
const tok = window.getSessionToken ? getSessionToken() : null;
const { data, error } = await window.sb.rpc('create_weekly_evaluation', { p_session_token: tok, p_employee_id: emp.id, p_week_start: ws, p_week_end: we, p_tasks: tasks, p_kpis: kpis });
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const m = (row && row.message) || (error && error.message) || 'تعذّر حفظ التقييم'; if (!handleSessionError(m)) Toast.error(m); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try { await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:row.evaluation_id}); } catch(_){} }
try { if (row.evaluation_id && !DB.getEvaluation(row.evaluation_id) && window.sb) { const { data: ne } = await window.secureRead('evaluations').select('*').eq('id', row.evaluation_id).maybeSingle(); if (ne) { DB.data.evaluations = (DB.data.evaluations || []).filter(x => x.id !== ne.id).concat(ne); DB._persist(); } } } catch(_){}
Toast.success(`تم حفظ التقييم الأسبوعي — ${row.percentage}% (${Utils.gradeLabel(row.percentage)})`);
navigate('view-evaluation', { id: row.evaluation_id });
return true;
});
});
}

function collectItems(tplJson) {
const C = tplJson || CRITERIA;   // ★ #59: بنود نموذج الموظف المُمرَّر
const items = {};
C.sections.forEach(s => s.subsections.forEach(sub => sub.items.forEach(it => {
const r = document.querySelector(`input[name="item-${it.key}"]:checked`);
items[it.key] = r ? r.value : C.answers.OK;
})));
return items;
}

function attachNewEvalHandlers() {
const empSel = document.getElementById('ef-employee');
if (!empSel) return;
empSel.addEventListener('change', () => renderEvalBodyForEmployee(parseInt(empSel.value)));
if (currentParams && currentParams.emp) { empSel.value = String(currentParams.emp); }
if (empSel.value) renderEvalBodyForEmployee(parseInt(empSel.value));
}

function attachSectionEvalHandlers(tplJson) {
const form = document.getElementById('new-eval-form');
if (!form) return;

const updateLive = () => {
const items = collectItems(tplJson);
const r = calculateScores(items, 85, tplJson);
document.getElementById('live-score').textContent = `${r.totalScore} / 100`;
document.getElementById('live-grade').innerHTML = Utils.gradeBadge(r.percentage);
};

form.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('change', updateLive));

form.addEventListener('submit', async e => {
e.preventDefault();
const btn = form.querySelector('button[type=submit]');
await submitWithFeedback(btn, 'جاري حفظ التقييم...', null, async () => {
const empId = parseInt(document.getElementById('ef-employee').value);
if (!empId) { Toast.error('يرجى اختيار الموظف'); return false; }

const items = collectItems(tplJson);
const r = calculateScores(items, 85, tplJson);

const observed = document.getElementById('ef-observed').value;
const observedOther = (document.getElementById('ef-observed-other')||{}).value || '';
const action = document.getElementById('ef-action').value;
const actionOther = (document.getElementById('ef-action-other')||{}).value || '';

if (!observed) { Toast.error('يرجى اختيار الملاحظة المرصودة'); return false; }
if (observed === 'أخرى' && !observedOther.trim()) { Toast.error('يرجى كتابة وصف الملاحظة'); return false; }
if (!action) { Toast.error('يرجى اختيار الإجراء المتخذ'); return false; }
if (action === 'أخرى' && !actionOther.trim()) { Toast.error('يرجى كتابة وصف الإجراء'); return false; }

const commType = (document.getElementById('ef-commtype')||{}).value || '';
const commRef = ((document.getElementById('ef-commref')||{}).value || '').trim();
if (!commType) { Toast.error('يرجى اختيار نوع التواصل'); return false; }
if (!commRef) { Toast.error(commType==='chat' ? 'يرجى لصق رابط المحادثة' : 'يرجى إدخال رقم/كود المكالمة'); return false; }

let newEvalId = null, newPct = r.percentage, newGrade = Utils.gradeLabel(r.percentage);
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('create_evaluation', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_employee_id: empId,
p_evaluation_date: document.getElementById('ef-date').value,
p_observed_issue: observed,
p_observed_issue_other: observedOther.trim(),
p_action_taken: action,
p_action_taken_other: actionOther.trim(),
p_notes: document.getElementById('ef-notes').value.trim(),
p_items: items,
p_communication_type: commType,
p_communication_reference: commRef
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر حفظ التقييم'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
newEvalId = row.evaluation_id; newPct = row.percentage; newGrade = Utils.gradeLabel(row.percentage);
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:newEvalId}); }catch(_){} }
// ضمان حتمي: إن لم يظهر التقييم الجديد بعد السحب (أي سباق توقيت)، اجلبه مباشرةً
// وادمجه في الذاكرة قبل فتح صفحته — حتى لا تظهر "التقييم غير موجود" إطلاقاً.
try {
  if (newEvalId && !DB.getEvaluation(newEvalId) && window.sb) {
    const { data: ne } = await window.secureRead('evaluations').select('*').eq('id', newEvalId).maybeSingle();
    if (ne) {
      DB.data.evaluations = (DB.data.evaluations || []).filter(e => e.id !== ne.id).concat(ne);
      DB._persist();
    }
  }
} catch(_){}
// بريد (fire-and-forget) من العميل بعد نجاح الإنشاء
try { const ne = DB.getEvaluation(newEvalId); if (ne && window.EmailService) window.EmailService.sendEvaluationEmail(ne).catch(()=>{}); } catch(_){}
} else {
const newEval = DB.createEvaluation({
employee_id: empId, evaluator_id: currentUser.id,
evaluation_date: document.getElementById('ef-date').value,
call_type: observed === 'أخرى' ? observedOther.trim() : observed,
observed_issue: observed, observed_issue_other: observedOther.trim(),
action_taken: action, action_taken_other: actionOther.trim(),
notes: document.getElementById('ef-notes').value.trim(),
communication_type: commType, communication_reference: commRef,
items: items, section_scores: r.sectionScores, total_score: r.totalScore,
percentage: r.percentage, grade: r.grade, status: r.status
});
if (newEval && newEval._duplicate) Toast.warning('تم رصد تكرار - استخدمنا التقييم السابق');
newEvalId = newEval.id;
}
Toast.success(`تم حفظ التقييم بنجاح - ${newPct}% (${newGrade})`);
if (typeof navigate === 'function') navigate('view-evaluation', { id: newEvalId });
return true;
});
});
}

// ============================================
// View Evaluation
// ============================================
// ============================================
// Creative Gene — تقييم PDF أسبوعي (م3-ج)
// ============================================
function cgToken() { return window.getSessionToken ? getSessionToken() : null; }
function isCreativeGeneDept(deptId) {
const d = (window._departments||[]).find(x => x.id === deptId);
return !!(d && d.code === 'creative_gen');
}
function weekEndStr(ws) { const d = new Date(ws + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+6); return d.toISOString().substring(0,10); }  // #30: UTC صريح — مستقل عن المنطقة الزمنية
async function fetchCgStatusRow(employeeId, weekStart) {
try { const { data } = await window.secureRead('creative_gene_weekly_status').select('*').eq('employee_id', employeeId).eq('week_start', weekStart).maybeSingle(); return data || null; }
catch(_) { return null; }
}
async function uploadCreativeGenePdf(employeeId, weekStart, file) {
if (!file) { Toast.error('اختر ملفاً'); return null; }
if (file.type !== 'application/pdf') { Toast.error('الملف يجب أن يكون PDF فقط'); return null; }
let maxMb = 20;
try { const tpl = await loadTemplateFor(cgDeptId()); if (tpl && tpl.ok && tpl.template && tpl.template.pdf_max_size_mb) maxMb = Math.min(20, tpl.template.pdf_max_size_mb); } catch(_){}
if (file.size > maxMb*1024*1024) { Toast.error(`الحد الأقصى ${maxMb} ميجابايت`); return null; }
const safe = (file.name||'file.pdf').replace(/[^\w.\-]+/g,'_');
const path = employeeId + '/' + weekStart + '/' + Date.now() + '_' + safe;
try {
const up = await window.sb.storage.from('creative-gene-pdfs').upload(path, file, { contentType:'application/pdf', upsert:false });
if (up.error) { Toast.error('تعذّر رفع الملف: ' + up.error.message); return null; }
const { data, error } = await window.sb.rpc('upload_creative_gene_pdf', { p_session_token: cgToken(), p_employee_id: employeeId, p_week_start: weekStart, p_file_path: path, p_file_name: file.name });
const row = Array.isArray(data)?data[0]:data;
if (error || !row || !row.ok) {
const m = (row&&row.message)||(error&&error.message)||'فشل تسجيل الملف';
if (!handleSessionError(m)) Toast.error(m);
try { await window.sb.storage.from('creative-gene-pdfs').remove([path]); } catch(_){}
return null;
}
Toast.success('تم رفع الملف بنجاح');
return { path: path, name: file.name };
} catch(e) { Toast.error(e.message); return null; }
}
function pickPdfAndUpload(employeeId, weekStart, onDone) {
const inp = document.createElement('input');
inp.type = 'file'; inp.accept = 'application/pdf';
inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; const res = await uploadCreativeGenePdf(employeeId, weekStart, f); if (res && onDone) onDone(res); };
inp.click();
}
async function openCgPdfByEval(evalId) {
const { data, error } = await window.sb.rpc('get_pdf_download_url', { p_session_token: cgToken(), p_evaluation_id: evalId });
const row = Array.isArray(data)?data[0]:data;
if (error || !row || !row.ok || !row.url) { const m=(row&&row.message)||'تعذّر فتح الملف'; if(!handleSessionError(m)) Toast.error(m); return; }
window.open(row.url, '_blank');
}
async function openCgPdfByWeek(employeeId, weekStart) {
const { data, error } = await window.sb.rpc('get_cg_week_pdf_url', { p_session_token: cgToken(), p_employee_id: employeeId, p_week_start: weekStart });
const row = Array.isArray(data)?data[0]:data;
if (error || !row || !row.ok || !row.url) { const m=(row&&row.message)||'تعذّر فتح الملف'; if(!handleSessionError(m)) Toast.error(m); return; }
window.open(row.url, '_blank');
}

// ---- شاشة "تقييم جديد" لموظف Creative Gene ----
function actionTypeLabel(t) { return ({warning:'⚠️ تنبيه', training:'📚 تدريب', praise:'👏 إشادة', other:'📌 أخرى'})[t] || t; }
function cgNoSupervisorList() { return DB.getUsers({ role:'employee' }).filter(e => isCreativeGeneDept(e.department_id) && !e.supervisor_id); }
function cgNoSupervisorCardHTML() {
const list = cgNoSupervisorList();
if (!list.length) return '';
return `<div class="card" style="border:2px solid var(--warning);background:#fffbeb;margin-bottom:20px"><div class="card-body" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
<div><strong>⚠️ ${list.length} موظف Creative Gene بلا مشرف</strong><div style="font-size:13px;color:var(--muted)">الإجراءات عليهم من admin فقط — يُنصح بتعيين مشرف.</div></div>
<button class="btn btn-warning btn-sm" onclick="showCgNoSupervisorList()">عرض القائمة</button>
</div></div>`;
}
function showCgNoSupervisorList() {
const list = cgNoSupervisorList();
const rows = list.map(e => `<tr><td>${Utils.escape(e.full_name)}</td><td>${Utils.escape(e.employee_number||'-')}</td><td><button class="btn btn-sm btn-secondary" onclick="Modal.close();navigate('employees')">تعيين مشرف</button></td></tr>`).join('') || '<tr><td colspan="3" style="text-align:center">لا يوجد</td></tr>';
Modal.show('موظفو Creative Gene بلا مشرف', `<table class="table"><thead><tr><th>الاسم</th><th>الرقم الوظيفي</th><th></th></tr></thead><tbody>${rows}</tbody></table>`, `<button class="btn btn-secondary" onclick="Modal.close()">إغلاق</button>`);
}
function objectionDeadline(ev) {
const hours = (ev.template_snapshot && ev.template_snapshot.objection_window_hours) || 48;
if (ev.objection_deadline) return new Date(ev.objection_deadline);
const c = new Date(ev.created_at); c.setHours(c.getHours() + hours); return c;
}
function objectionWindowOpen(ev) { try { return new Date() < objectionDeadline(ev); } catch(_) { return false; } }
async function fetchObjection(evalId) { try { const { data } = await window.secureRead('creative_gene_objections').select('*').eq('evaluation_id', evalId).maybeSingle(); return data || null; } catch(_) { return null; } }
async function fetchAction(evalId) { try { const { data } = await window.secureRead('creative_gene_actions').select('*').eq('evaluation_id', evalId).order('id', { ascending:false }).limit(1); return (data && data[0]) || null; } catch(_) { return null; } }
// ★ PR #72 (عزل الأقسام): زر «رجوع» لقائمة التقييمات يحمل قسم الموظف → يعيد الفلتر ويمنع اختلاط محزم/كريتف جين عند الرجوع
function _evalBackBtn(ev) {
  const _emp = ev ? DB.getUser(ev.employee_id) : null;
  const _dep = (_emp && _emp.department_id != null) ? _emp.department_id : null;
  return `<button class="btn btn-secondary" data-nav="evaluations"${_dep!=null?` data-navparams='{"dept":${_dep}}'`:''}>← رجوع</button>`;
}
function raiseObjectionFlow(ev, onDone) {
const dl = objectionDeadline(ev);
const remMs = dl - new Date();
const remH = Math.max(0, Math.floor(remMs/3600000)), remM = Math.max(0, Math.floor((remMs%3600000)/60000));
Modal.show('تقديم اعتراض', `
<div class="alert alert-info">⏳ الوقت المتبقّي لتقديم الاعتراض: <strong>${remH} ساعة و${remM} دقيقة</strong></div>
<div class="form-group"><label class="form-label">نص الاعتراض *</label><textarea class="form-control" id="obj-text" rows="4" placeholder="اشرح سبب اعتراضك على التقييم..."></textarea></div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-warning" id="obj-submit">⚖️ إرسال الاعتراض</button>`);
document.getElementById('obj-submit').addEventListener('click', async () => {
const text = ((document.getElementById('obj-text')||{}).value || '').trim();
if (!text) { Toast.error('نص الاعتراض مطلوب'); return; }
const { data, error } = await window.sb.rpc('raise_objection', { p_session_token: cgToken(), p_evaluation_id: ev.id, p_objection_text: text });
const r = Array.isArray(data)?data[0]:data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'تعذّر تقديم الاعتراض'; if(!handleSessionError(m)) Toast.error(m); return; }
invalidateDashCache();   // ★ #67-B: الاعتراض يغيّر عدّاد الاعتراضات في لوحة التحكم (raise_objection لا يستدعي pullAll(true))
Modal.close(); Toast.success('تم تقديم الاعتراض'); if (onDone) onDone();
});
}

async function fetchCgRoleTemplate(jobRole) {
try {
let q = window.secureRead('evaluation_templates').select('*').eq('department_id', cgDeptId()).eq('is_active', true);
q = jobRole ? q.eq('job_role', jobRole) : q.is('job_role', null);
const { data } = await q.limit(1);
return (data && data[0]) ? data[0] : null;
} catch(_) { return null; }
}
// ★ #56: جلب النموذج بالـid مباشرة (مصدر الحقيقة = users.template_id) — يتفادى لبس تعدّد نماذج الدور
// ★ #59: جلب أي نموذج بالـid (محايد للنوع) — المصدر الوحيد للحقيقة = users.template_id
async function fetchTemplateById(id) {
if (id == null) return null;
try { const { data } = await window.secureRead('evaluation_templates').select('*').eq('id', id).limit(1); return (data && data[0]) ? data[0] : null; }
catch(_) { return null; }
}
function fetchCgTemplateById(id) { return fetchTemplateById(id); }   // ★ #59 alias — صفر كسر لمستدعيات CG
async function renderPdfEvalInto(body, emp) {
const ws = weekStartSaturdayJS((currentParams && currentParams.week) || null);  // #33: تطبيع إلى السبت
await loadDepartments();
// ★ #56: مصدر الحقيقة = emp.template_id (لا job_role) — يتفادى اختيار نموذج خاطئ عند تعدّد نماذج الدور
if (emp.template_id == null) {
body.innerHTML = `<div class="card"><div class="card-body">
<div class="alert alert-danger">لا يوجد نموذج مربوط بالموظف <strong>${Utils.escape(emp.full_name)}</strong>. الرجاء ربط نموذج تقييم من إدارة الموظفين قبل إنشاء التقييم.</div>
<button class="btn btn-primary" onclick="navigate('employees')">الذهاب لإدارة الموظفين</button>
</div></div>`;
return;
}
let tpl = await fetchCgTemplateById(emp.template_id); const usedDefault = false;
if (!tpl) { body.innerHTML = '<div class="alert alert-danger">النموذج المربوط بالموظف غير موجود أو غير نشط. راجع ربط النموذج من إدارة الموظفين.</div>'; return; }
const criteria = (tpl.template_jsonb && tpl.template_jsonb.criteria) || [];
const actionTypes = (tpl.template_jsonb && Array.isArray(tpl.template_jsonb.allowed_action_types) && tpl.template_jsonb.allowed_action_types.length) ? tpl.template_jsonb.allowed_action_types : ['warning','training','praise','other'];
const roleLabel = (tpl.template_jsonb && tpl.template_jsonb.job_title) || tpl.name || ((JOB_ROLES.find(x => x[0] === tpl.job_role)||[])[1]) || tpl.job_role || 'النموذج';   // ★ #56: من النموذج المربوط
const tplLabel = usedDefault ? 'النموذج الافتراضي' : ('نموذج ' + roleLabel);
const row = await fetchCgStatusRow(emp.id, ws);
body.innerHTML = pdfEvalFormHTML(emp, ws, row, criteria, roleLabel, tplLabel, actionTypes);
attachPdfEvalHandlers(emp, ws, row, criteria, roleLabel, tplLabel, actionTypes);
}
function pdfEvalFormHTML(emp, ws, row, criteria, roleLabel, tplLabel, actionTypes) {
const _acts = (Array.isArray(actionTypes) && actionTypes.length) ? actionTypes : ['warning','training','praise','other'];
const st = row ? row.status : 'not_uploaded';
let fileBlock;
if (!row || st === 'not_uploaded') {
fileBlock = `<div class="alert alert-warning">🔴 لم يرفع الموظف ملف PDF لهذا الأسبوع.</div>
<button type="button" class="btn btn-secondary" id="pdf-upload-behalf">📎 رفع ملف نيابةً عن الموظف</button>`;
} else {
fileBlock = `<div class="alert ${st==='uploaded_pending'?'alert-info':'alert-success'}">${st==='uploaded_pending'?'🟡 تم رفع الملف — بانتظار التقييم':'🟢 تم تقييم هذا الأسبوع'}</div>
<button type="button" class="btn btn-primary" id="pdf-open">📄 فتح ملف PDF</button>`;
}
const canEval = row && st === 'uploaded_pending';
const evaluatedNote = st !== 'not_uploaded' && st !== 'uploaded_pending' ? `<div class="alert alert-info" style="margin-top:12px">تم تقييم هذا الأسبوع. لإعادة التقييم افتح البوابة أو احذف التقييم.</div>` : '';
const critHTML = (criteria||[]).map(c => `<div class="form-group"><label class="form-label">${Utils.escape(c.name)} <span style="color:var(--muted);font-size:12px">(0 - ${c.weight})</span></label><input type="number" min="0" max="${c.weight}" step="0.5" class="form-control pdf-crit" data-cid="${c.id}" data-weight="${c.weight}" placeholder="0 - ${c.weight}"></div>`).join('');
return `<form id="pdf-eval-form">
<div class="card"><div class="card-header"><div class="card-title">📄 التقييم الأسبوعي (PDF) — ${Utils.escape(emp.full_name)}</div></div>
<div class="card-body">
<div style="padding:10px 12px;background:#f3e8ff;border-radius:8px;margin-bottom:12px;font-size:13px">المسمى: <strong>${Utils.escape(roleLabel||'—')}</strong> &nbsp;|&nbsp; النموذج المُستخدم: <strong>${Utils.escape(tplLabel||'—')}</strong></div>
<div class="grid grid-2">
<div class="form-group"><label class="form-label">بداية الأسبوع (السبت)</label><input type="date" class="form-control" id="pdf-ws" value="${ws}"></div>
<div class="form-group"><label class="form-label">نهاية الأسبوع</label><input type="date" class="form-control" value="${weekEndStr(ws)}" disabled></div>
</div>
${fileBlock}${evaluatedNote}
</div></div>
${canEval ? `<div class="card"><div class="card-header"><div class="card-title">📝 التقييم — درجة كل معيار محدودة بوزنه</div></div><div class="card-body">
${critHTML}
<div class="form-group"><label class="form-label">الملاحظات (اختياري)</label><textarea class="form-control" id="pdf-notes" rows="3"></textarea></div>
<div style="border:2px solid var(--warning);background:#fffbeb;border-radius:10px;padding:14px;margin-top:8px">
<div style="font-weight:800;margin-bottom:4px">🎯 اتخاذ إجراء <span style="color:var(--danger)">*</span></div>
<div style="font-size:12px;color:var(--muted);margin-bottom:10px">حدّد الإجراء المطلوب — سيراجعه المشرف ويعتمده (أو يعدّله).</div>
<div class="grid grid-2">
<div class="form-group" style="margin:0"><label class="form-label">نوع الإجراء</label><select class="form-control" id="pdf-action-type">${_acts.map(t=>`<option value="${t}">${actionTypeLabel(t)}</option>`).join('')}</select></div>
<div class="form-group" style="margin:0"><label class="form-label">تفاصيل الإجراء</label><textarea class="form-control" id="pdf-action-details" rows="2" placeholder="اكتب تفاصيل الإجراء المطلوب..."></textarea></div>
</div>
</div>
<div style="padding:14px;background:#f0f7ff;border-radius:10px;display:flex;justify-content:space-between;align-items:center;margin-top:12px">
<span style="font-weight:700">الدرجة الكلية (مجموع)</span>
<span id="pdf-live-total" style="font-size:28px;font-weight:800;color:var(--primary)">—</span>
</div>
</div></div>
<div class="card" style="position:sticky;bottom:0;z-index:10;border:2px solid var(--primary)"><div class="card-body" style="display:flex;justify-content:flex-end;gap:10px">
<button type="button" class="btn btn-secondary" data-nav="evaluations" data-navparams='${JSON.stringify(currentParams.section?{section:currentParams.section}:{})}'>إلغاء</button>
<button type="submit" class="btn btn-success" id="pdf-save" disabled style="padding:12px 26px;font-size:15px">💾 حفظ التقييم</button>
</div></div>` : ''}
</form>`;
}
function attachPdfEvalHandlers(emp, ws, row, criteria, roleLabel, tplLabel, actionTypes) {
const form = document.getElementById('pdf-eval-form');
if (!form) return;
const wsInp = document.getElementById('pdf-ws');
if (wsInp) wsInp.addEventListener('change', async () => {
const body = document.getElementById('neval-body');
if (!body) return;
body.innerHTML = '<div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div>';
const newWs = wsInp.value;
const r = await fetchCgStatusRow(emp.id, newWs);
body.innerHTML = pdfEvalFormHTML(emp, newWs, r, criteria, roleLabel, tplLabel, actionTypes);
attachPdfEvalHandlers(emp, newWs, r, criteria, roleLabel, tplLabel, actionTypes);
});
const openBtn = document.getElementById('pdf-open');
if (openBtn) openBtn.addEventListener('click', () => openCgPdfByWeek(emp.id, ws));
const behalf = document.getElementById('pdf-upload-behalf');
if (behalf) behalf.addEventListener('click', () => pickPdfAndUpload(emp.id, ws, () => renderEvalBodyForEmployee(emp.id)));
const crits = form.querySelectorAll('.pdf-crit'), save = document.getElementById('pdf-save');
const updateTotal = () => {
let sum=0, allValid = crits.length > 0;
crits.forEach(i => { const v=parseFloat(i.value), w=parseFloat(i.dataset.weight)||0; if(!(v>=0 && v<=w)){allValid=false;} else {sum+=v;} });
const tEl = document.getElementById('pdf-live-total'); if (tEl) tEl.textContent = allValid ? (Math.round(sum*100)/100) + ' / 100' : '—';
if (save) save.disabled = !allValid;
};
crits.forEach(i => i.addEventListener('input', updateTotal));
form.addEventListener('submit', async e => {
e.preventDefault();
const btn = document.getElementById('pdf-save');
await submitWithFeedback(btn, 'جاري حفظ التقييم...', null, async () => {
const scores = {}; let ok = crits.length > 0;
crits.forEach(i => { const v=parseFloat(i.value), w=parseFloat(i.dataset.weight)||0; if(!(v>=0 && v<=w)) ok=false; scores[i.dataset.cid]=v; });
if (!ok) { Toast.error('كل درجة يجب أن تكون بين 0 والحد الأقصى للمعيار'); return false; }
if (!row || !row.pdf_file_path) { Toast.error('لا يوجد ملف PDF مرفوع'); return false; }
const notes = ((document.getElementById('pdf-notes')||{}).value || '').trim();
const actionType = ((document.getElementById('pdf-action-type')||{}).value || '').trim();
const actionDetails = ((document.getElementById('pdf-action-details')||{}).value || '').trim();
if (!actionType) { Toast.error('اختر نوع الإجراء'); return false; }
if (!actionDetails) { Toast.error('تفاصيل الإجراء مطلوبة'); return false; }
const { data, error } = await window.sb.rpc('create_evaluation', {
p_session_token: cgToken(), p_employee_id: emp.id, p_evaluation_date: ws,
p_criteria_scores: scores, p_pdf_file_path: row.pdf_file_path, p_pdf_file_name: (row.pdf_file_path||'').split('/').pop(),
p_evaluation_notes: notes, p_week_start: ws
});
const rr = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!rr || !rr.ok) { const m=(rr&&rr.message)||(error&&error.message)||'تعذّر حفظ التقييم'; if(!handleSessionError(m)) Toast.error(m); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:rr.evaluation_id}); }catch(_){} }
try { if (rr.evaluation_id && !DB.getEvaluation(rr.evaluation_id) && window.sb) { const { data: ne } = await window.secureRead('evaluations').select('*').eq('id', rr.evaluation_id).maybeSingle(); if (ne) { DB.data.evaluations = (DB.data.evaluations || []).filter(x => x.id !== ne.id).concat(ne); DB._persist(); } } } catch(_){}
// حفظ الإجراء الذي حدّده موظف الجودة مع التقييم
try {
const { data: ad, error: aerr } = await window.sb.rpc('cg_set_eval_action', { p_session_token: cgToken(), p_evaluation_id: rr.evaluation_id, p_action_type: actionType, p_action_details: actionDetails });
const ar = Array.isArray(ad)?ad[0]:ad;
if (aerr || !ar || !ar.ok) { if (Toast.warning) Toast.warning((ar&&ar.message)||'حُفظ التقييم لكن تعذّر حفظ الإجراء — يمكن للمشرف إضافته'); }
} catch(_) { if (Toast.warning) Toast.warning('حُفظ التقييم لكن تعذّر حفظ الإجراء'); }
Toast.success(`تم حفظ التقييم — ${rr.percentage}% (${Utils.gradeLabel(rr.percentage)})`);
navigate('view-evaluation', { id: rr.evaluation_id });
return true;
});
});
}

// ---- عرض تقييم PDF ----
function renderPdfEvalView(ev) {
const emp = DB.getUser(ev.employee_id), evr = DB.getUser(ev.evaluator_id);
const pct = ev.percentage;
const dept = emp ? (window._departments||[]).find(d => d.id === emp.department_id) : null;
const crit = (ev.template_snapshot && ev.template_snapshot.criteria) || [];
const scores = ev.section_scores || ev.items || {};
const critRows = crit.filter(c => scores[c.id] != null).map(c => `<tr><td>${Utils.escape(c.name)}</td><td><strong>${scores[c.id]} / ${c.weight}</strong></td></tr>`).join('');
return `<div class="page-header"><div><div class="page-title">📄 تقييم أسبوعي (PDF)</div><div class="page-subtitle">${emp?Utils.escape(emp.full_name):''} — ${ev.week_start||''} ← ${ev.week_end||''}</div></div>${_evalBackBtn(ev)}</div>
<div class="card"><div class="card-body">
<div style="padding:10px 12px;background:#f3e8ff;border-radius:8px;margin-bottom:14px;font-size:13px">المسمى: <strong>${jobTitleCell(emp)}</strong> &nbsp;|&nbsp; القسم: ${deptBadgeHTML(dept)} &nbsp;|&nbsp; النموذج المُستخدم: <strong>${usedTemplateLabel(ev)}</strong></div>
<div style="display:flex;gap:32px;flex-wrap:wrap;align-items:center">
<div><div style="font-size:13px;color:var(--muted)">الدرجة الكلية</div><div style="font-size:34px;font-weight:800;color:var(--primary)">${pct} / 100</div>${passFailBadge(pct, emp?emp.department_id:cgDeptId())}</div>
<div><div style="font-size:13px;color:var(--muted)">المُقيِّم</div><div style="font-size:16px;font-weight:600">${evr?Utils.escape(evr.full_name):'—'}</div></div>
<div><div style="font-size:13px;color:var(--muted)">تاريخ التقييم</div><div style="font-size:16px;font-weight:600">${Utils.formatDate(ev.evaluation_date)}</div></div>
<div><button class="btn btn-primary" onclick="openCgPdfByEval(${ev.id})">📄 فتح ملف PDF</button></div>
</div></div></div>
${critRows ? `<div class="card"><div class="card-header"><div class="card-title">📊 المعايير التفصيلية</div></div><div class="card-body" style="padding:0"><table class="table"><thead><tr><th>المعيار</th><th>الدرجة / الحد الأقصى</th></tr></thead><tbody>${critRows}</tbody></table></div></div>` : ''}
<div class="card"><div class="card-header"><div class="card-title">📝 ملاحظة الجودة</div></div><div class="card-body">${ev.evaluation_notes?Utils.escape(ev.evaluation_notes):'<span style="color:var(--muted)">لا توجد ملاحظة.</span>'}</div></div>
<div id="pdf-view-extra"></div>`;
}
async function loadPdfViewExtra(id) {
const host = document.getElementById('pdf-view-extra');
if (!host) return;
const ev = DB.getEvaluation(id);
if (!ev || ev.template_type !== 'pdf_based_weekly') return;
const obj = await fetchObjection(id);
// ★ PR #72: اجلب كل إجراءات creative_gene_actions مرة واحدة (نفس عقد anon)، ثم افصل:
//   توصية الجودة = supervisor_id NULL · إجراء المشرف = supervisor_id NOT NULL وغير مُلغى (superseded_at NULL)
let qoAct = null, supAct = null;
try {
  const { data } = await window.secureRead('creative_gene_actions').select('*').eq('evaluation_id', id).order('id', { ascending:false });
  const rows = data || [];
  qoAct  = rows.find(a => a.supervisor_id == null) || null;
  supAct = rows.find(a => a.supervisor_id != null && a.superseded_at == null) || null;
} catch(_) {}
let html = '';
if (obj) {
const stB = objBadge(obj.status);
html += `<div class="card" style="border-right:4px solid var(--warning)"><div class="card-header"><div class="card-title">⚖️ الاعتراض</div>${stB}</div><div class="card-body"><div>${Utils.escape(obj.objection_text)}</div>${obj.reviewer_response?`<div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border)"><strong>رد الجودة:</strong> ${Utils.escape(obj.reviewer_response)}</div>`:''}</div></div>`;
}
// 💡 الإجراء المرصود من الجودة (توصية غير مُلزمة) — يُعرض دائماً
html += `<div class="card" style="border-right:4px solid var(--primary)"><div class="card-header"><div class="card-title">💡 الإجراء المرصود من الجودة</div></div><div class="card-body">${qoAct ? `<div style="display:flex;gap:20px;flex-wrap:wrap"><div><div style="font-size:12px;color:var(--muted)">النوع</div>${actionTypeLabel(qoAct.action_type)}</div><div><div style="font-size:12px;color:var(--muted)">التاريخ</div>${Utils.formatDate(qoAct.taken_at)}</div></div>${qoAct.action_details?`<div style="margin-top:8px">${Utils.escape(qoAct.action_details)}</div>`:''}` : '<span style="color:var(--muted)">لم تُسجّل الجودة إجراءً مقترحاً.</span>'}</div></div>`;
// ⚖️ الإجراء المتخذ من المشرف — يُعرض دائماً (قد لا يكون اتُّخذ بعد)
const sup = supAct ? DB.getUser(supAct.supervisor_id) : null;
html += `<div class="card" style="border-right:4px solid var(--danger)"><div class="card-header"><div class="card-title">⚖️ الإجراء المتخذ من المشرف</div></div><div class="card-body">${supAct ? `<div style="display:flex;gap:20px;flex-wrap:wrap"><div><div style="font-size:12px;color:var(--muted)">النوع</div>${actionTypeLabel(supAct.action_type)}</div><div><div style="font-size:12px;color:var(--muted)">المشرف</div>${sup?Utils.escape(sup.full_name):'—'}</div><div><div style="font-size:12px;color:var(--muted)">التاريخ</div>${Utils.formatDate(supAct.taken_at)}</div></div>${supAct.action_details?`<div style="margin-top:8px">${Utils.escape(supAct.action_details)}</div>`:''}` : '<span style="color:var(--muted)">لم يتّخذ المشرف إجراءً بعد.</span>'}</div></div>`;
host.innerHTML = html;
}

// ملاحظة (م10): حُذفت بطاقة "تقييم هذا الأسبوع" من لوحة موظف Creative Gene —
// الرفع صار حصراً عبر خيار "رفع التقييم" في القائمة الجانبية (شاشة cg-upload).

// ---- شاشة "اعتراضات Creative Gene" (admin/quality) ----
function renderCgObjections() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">⚖️ اعتراضات Creative Gene</div><div class="page-subtitle">مراجعة اعتراضات الموظفين على تقييماتهم</div></div></div>
<div id="cgobj-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
function critBreakdownHTML(ev) {
const crit = (ev.template_snapshot && ev.template_snapshot.criteria) || [];
const scores = ev.section_scores || ev.items || {};
const rows = crit.filter(c => scores[c.id] != null).map(c => `<div style="display:flex;justify-content:space-between;padding:3px 0"><span>${Utils.escape(c.name)} <span style="color:var(--muted);font-size:11px">(${c.weight}%)</span></span><strong>${scores[c.id]}</strong></div>`).join('');
if (!rows) return '';
return `<div style="background:#f8fafc;padding:10px;border-radius:8px;margin-bottom:10px">${rows}<div style="display:flex;justify-content:space-between;padding-top:6px;border-top:1px solid var(--border);margin-top:4px"><strong>الدرجة الكلية</strong><strong style="color:var(--primary)">${ev.percentage}%</strong></div></div>`;
}
async function loadCgObjections() {
const host = document.getElementById('cgobj-list');
if (!host) return;
const { data, error } = await window.secureRead('creative_gene_objections').select('*').order('raised_at', { ascending:false });
if (error) { if(!handleSessionError(error.message)) host.innerHTML = `<div class="alert alert-danger">${Utils.escape(error.message)}</div>`; return; }
const objs = data || [];
let referenced=[];
try { referenced=await EvaluationList.byIds(objs.map(o=>o.evaluation_id)); } catch(error) { host.innerHTML='<div class="alert alert-danger">'+Utils.escape(error.message)+'</div>';return; }
if(!host.isConnected)return;
const pending = objs.filter(o => o.status === 'pending');
const history = objs.filter(o => o.status !== 'pending');
const canReview = (currentUser.role==='quality_officer' || currentUser.role==='admin');
const rowHtml = (o) => { const emp = DB.getUser(o.employee_id), ev = referenced.find(e => e.id === o.evaluation_id);
const stB = objBadge(o.status);
const act = (o.status==='pending' && canReview)
? `<button class="btn btn-sm btn-primary" onclick="reviewObjectionModal(${o.id})">⚖️ الرد على الاعتراض</button> <button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${o.evaluation_id})">📄</button>`
: `<button class="btn btn-sm btn-secondary" onclick="navigate('view-evaluation',{id:${o.evaluation_id}})">عرض التقييم</button> <button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${o.evaluation_id})">📄</button>`;
return `<tr><td>${emp?Utils.escape(emp.full_name):'-'}</td><td>${ev?Utils.formatDate(ev.evaluation_date):Utils.formatDate(o.raised_at)}</td><td>${Utils.escape((o.objection_text||'').slice(0,70))}</td><td>${stB}</td><td style="white-space:nowrap">${act}</td></tr>`;
};
const table = (arr, empty) => arr.length ? `<div class="card"><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>تاريخ التقييم</th><th>الاعتراض</th><th>الحالة</th><th></th></tr></thead><tbody>${arr.map(rowHtml).join('')}</tbody></table></div></div>` : `<div class="alert alert-info">${empty}</div>`;
host.innerHTML = `
<div class="page-header" style="margin-bottom:8px"><div class="page-title" style="font-size:16px">🟡 اعتراضات مفتوحة (${pending.length})</div></div>
${table(pending, 'لا توجد اعتراضات مفتوحة.')}
<div class="page-header" style="margin:20px 0 8px"><div class="page-title" style="font-size:16px">📚 السجل التاريخي (${history.length})</div></div>
${table(history, 'لا يوجد سجل بعد.')}`;
}
function objBadge(s) {
return s==='accepted' ? '<span class="badge badge-success">مقبول</span>'
 : s==='partial' ? '<span class="badge" style="background:#dbeafe;color:#1e40af;border:1px solid #93c5fd">قبول جزئي</span>'
 : s==='rejected' ? '<span class="badge badge-danger">مرفوض</span>'
 : '<span class="badge badge-warning">قيد المراجعة</span>';
}
// درجة نجاح القسم (م9) — من الأقسام المُحمّلة، مع افتراضي (CG=90، غيره=80)
function deptPassScore(deptId) { const d=(window._departments||[]).find(x=>x.id===deptId); return (d && d.pass_score!=null) ? d.pass_score : (deptId===cgDeptId()?90:80); }
function passFailBadge(percentage, deptId) { return Utils.gradeBadge(percentage); }
async function reviewObjectionModal(objId) {
if (!(currentUser.role === 'quality_officer' || currentUser.role === 'admin')) { Toast.error('مراجعة الاعتراض للجودة أو المدير فقط'); return; }
const { data } = await window.secureRead('creative_gene_objections').select('*').eq('id', objId).maybeSingle();
if (!data) { Toast.error('الاعتراض غير موجود'); return; }
if (data.status !== 'pending') { Toast.info('تمت مراجعة هذا الاعتراض مسبقاً'); return; }
const emp = DB.getUser(data.employee_id);
let ev = DB.getEvaluation(data.evaluation_id);
if (!ev && window.sb) { try { const { data:e } = await window.secureRead('evaluations').select('*').eq('id', data.evaluation_id).maybeSingle(); ev = e; } catch(_){} }
const crit = (ev && ev.template_snapshot && ev.template_snapshot.criteria) || [];
const scores = (ev && (ev.section_scores || ev.items)) || {};
const scoreInputs = crit.map(c => `<div class="form-group" style="margin-bottom:8px"><label class="form-label" style="font-size:13px">${Utils.escape(c.name)} <span style="color:var(--muted);font-size:11px">(0 - ${c.weight})</span></label><input type="number" min="0" max="${c.weight}" step="0.5" class="form-control ro-score" data-cid="${c.id}" data-weight="${c.weight}" value="${scores[c.id]!=null?scores[c.id]:''}"></div>`).join('');
Modal.show('⚖️ مراجعة اعتراض', `
<div style="margin-bottom:10px"><strong>الموظف:</strong> ${emp?Utils.escape(emp.full_name):'-'} — <strong>تاريخ التقييم:</strong> ${ev?Utils.formatDate(ev.evaluation_date):'-'} — <strong>الدرجة الحالية:</strong> ${ev?ev.percentage+'%':'-'}</div>
${ev?critBreakdownHTML(ev):''}
${ev&&ev.evaluation_notes?`<div style="margin-bottom:8px"><strong>ملاحظات المُقيّم:</strong> ${Utils.escape(ev.evaluation_notes)}</div>`:''}
<div class="alert alert-warning"><strong>نص الاعتراض:</strong> ${Utils.escape(data.objection_text)}</div>
<button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${data.evaluation_id})" style="margin-bottom:10px">📄 فتح ملف التقييم</button>
<div class="form-group"><label class="form-label">قرار الرد *</label><select class="form-control" id="ro-decision"><option value="accepted">✅ قبول الاعتراض</option><option value="partial">➗ قبول جزئي</option><option value="rejected">❌ رفض الاعتراض</option></select></div>
<div class="form-group"><label class="form-label">نص رد الجودة *</label><textarea class="form-control" id="ro-resp" rows="3" placeholder="اكتب ردّك على الاعتراض..."></textarea></div>
<div id="ro-scores-wrap" style="border:1px dashed var(--border);border-radius:8px;padding:12px;margin-top:6px">
<label style="display:flex;align-items:center;gap:8px;font-weight:600;margin-bottom:8px;cursor:pointer"><input type="checkbox" id="ro-edit-scores"> تعديل الدرجات <span style="font-weight:400;font-size:11px;color:var(--muted)">(يُحفظ التعديل مع بقاء النموذج الأصلي في السجل)</span></label>
<div id="ro-scores" style="display:none">${scoreInputs || '<div style="color:var(--muted);font-size:13px">لا معايير متاحة للتعديل</div>'}
<div style="display:flex;justify-content:space-between;padding-top:6px;border-top:1px solid var(--border);margin-top:6px"><strong>المجموع الجديد</strong><strong id="ro-new-total" style="color:var(--primary)">—</strong></div>
</div></div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-success" id="ro-submit">📨 إرسال الرد</button>`);
const wrap = document.getElementById('ro-scores'), chk = document.getElementById('ro-edit-scores'), totalEl = document.getElementById('ro-new-total'), decSel = document.getElementById('ro-decision');
const recompute = () => { let sum=0, ok=true; document.querySelectorAll('.ro-score').forEach(i=>{const v=parseFloat(i.value),w=parseFloat(i.dataset.weight)||0; if(!(v>=0&&v<=w)) ok=false; else sum+=v;}); if(totalEl) totalEl.textContent = ok?(Math.round(sum*100)/100)+' / 100':'—'; };
if (chk) chk.addEventListener('change', () => { wrap.style.display = chk.checked ? '' : 'none'; recompute(); });
if (decSel) decSel.addEventListener('change', () => { const wrp=document.getElementById('ro-scores-wrap'); if(wrp) wrp.style.display = decSel.value==='rejected' ? 'none' : ''; });
document.querySelectorAll('.ro-score').forEach(i=>i.addEventListener('input', recompute));
document.getElementById('ro-submit').addEventListener('click', async () => {
const decision = decSel.value;
const resp = (document.getElementById('ro-resp').value||'').trim();
if (!resp) { Toast.error('نص الرد مطلوب'); return; }
let newScores = null;
if (decision !== 'rejected' && chk && chk.checked) {
newScores = {}; let ok=true;
document.querySelectorAll('.ro-score').forEach(i=>{const v=parseFloat(i.value),w=parseFloat(i.dataset.weight)||0; if(!(v>=0&&v<=w)) ok=false; newScores[i.dataset.cid]=v;});
if (!ok) { Toast.error('كل درجة يجب أن تكون بين 0 والحد الأقصى للمعيار'); return; }
}
const btn = document.getElementById('ro-submit');
await submitWithFeedback(btn, 'جارٍ إرسال الرد...', null, async () => {
const { data:d, error } = await window.sb.rpc('review_objection', { p_session_token: cgToken(), p_objection_id: objId, p_response: resp, p_decision: decision, p_new_scores: newScores });
const r = Array.isArray(d)?d[0]:d;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'فشل حفظ الرد'; if(!handleSessionError(m)) Toast.error(m); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite(); }catch(_){} }
Modal.close(); Toast.success(r.message||'تم حفظ القرار');
if (currentPage==='cg-objections') loadCgObjections(); else if (currentPage==='cg-requests') loadCgRequests();
return true;
});
});
}

// ---- المعايير الأدنى أداءً — Creative Gene (بديل "الأخطاء المتكررة") ----
function renderCgFrequentErrors() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer' || currentUser.role === 'supervisor')) return '<div class="alert alert-danger">غير مصرح</div>';
let evs = (DB.data.evaluations||[]).filter(e => e.template_type === 'pdf_based_weekly');
if (currentUser.role === 'supervisor') { const my = new Set(DB.getUsers({role:'employee'}).filter(x=>x.supervisor_id===currentUser.id||x.supervisor_name===currentUser.full_name).map(x=>x.id)); evs = evs.filter(e => my.has(e.employee_id)); }
const agg = {};
evs.forEach(e => { const crit = (e.template_snapshot && e.template_snapshot.criteria) || []; const scores = e.section_scores || e.items || {};
crit.forEach(c => { const s = scores[c.id]; if (s == null) return; const w = +c.weight||0; const pct = w>0 ? (+s/w*100) : 0;
if (!agg[c.name]) agg[c.name] = { sumPct:0, count:0, sumRaw:0, weight:w }; agg[c.name].sumPct += pct; agg[c.name].count++; agg[c.name].sumRaw += +s; }); });
const rows = Object.entries(agg).map(([name,a]) => ({ name, count:a.count, avgPct: Math.round(a.sumPct/a.count*10)/10, avgRaw: Math.round(a.sumRaw/a.count*10)/10, weight:a.weight })).sort((x,y)=>x.avgPct - y.avgPct);
const body = rows.map((r,i) => `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:${i===0?'#ef4444':i===1?'#f59e0b':'#e2e8f0'};color:${i<2?'white':'#334155'};font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(r.name)}</strong></td>
<td style="text-align:center">${r.count}</td>
<td style="text-align:center">${Utils.gradeBadge(r.avgPct)}</td>
<td style="text-align:center">${r.avgRaw} / ${r.weight}</td>
</tr>`).join('') || '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">لا توجد تقييمات بعد</td></tr>';
return `<div class="page-header"><div><div class="page-title">⚠️ المعايير الأدنى أداءً — Creative Gene</div><div class="page-subtitle">المعايير مرتّبة تصاعدياً حسب متوسط الأداء (الأضعف أولاً)</div></div></div>
<div class="card"><div style="overflow-x:auto"><table class="table"><thead><tr><th>#</th><th>المعيار</th><th style="text-align:center">عدد التقييمات</th><th style="text-align:center">متوسط الأداء</th><th style="text-align:center">متوسط الدرجة</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}
// ---- تقرير الإجراءات — Creative Gene ----
function renderCgActionsReport() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer' || currentUser.role === 'supervisor')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">📝 تقرير الإجراءات — Creative Gene</div><div class="page-subtitle">الإجراءات المتخذة على تقييمات Creative Gene</div></div></div>
<div id="cg-actions-body"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
async function loadCgActionsReport() {
const host = document.getElementById('cg-actions-body'); if (!host) return;
await loadDepartments();
let acts;
try {
const scoped = await cgReadPages('creative_gene_actions');
acts = scoped.filter(a => a.supervisor_id != null && a.superseded_at == null &&
  (currentUser.role !== 'supervisor' || a.supervisor_id === currentUser.id));
acts.sort((a,b) => String(b.taken_at||'').localeCompare(String(a.taken_at||'')));
} catch(error) { host.innerHTML = '<div class="alert alert-danger">تعذّر تحميل جميع الإجراءات. أعد فتح التقرير للمحاولة.</div>'; return; }
if (!acts.length) { host.innerHTML = '<div class="alert alert-info">لا توجد إجراءات في هذا القسم.</div>'; return; }
let referenced=[];
try { referenced=await EvaluationList.byIds(acts.map(a=>a.evaluation_id)); } catch(error) { host.innerHTML='<div class="alert alert-danger">'+Utils.escape(error.message)+'</div>';return; }
if(!host.isConnected)return;
const rows = acts.map(a => { const emp = DB.getUser(a.employee_id), sup = DB.getUser(a.supervisor_id), ev = referenced.find(e => e.id === a.evaluation_id);
return `<tr><td>${emp?Utils.escape(emp.full_name):'-'}</td><td>${ev?('#'+ev.id+' ('+ev.percentage+'%)'):'-'}</td><td>${actionTypeLabel(a.action_type)}</td><td>${Utils.escape(a.action_details||'')}</td><td>${sup?Utils.escape(sup.full_name):'—'}</td><td>${Utils.formatDate(a.taken_at)}</td></tr>`;
}).join('');
host.innerHTML = `<div class="card"><div style="overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>التقييم</th><th>نوع الإجراء</th><th>التفاصيل</th><th>المشرف</th><th>التاريخ</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
// ---- شاشة المشرف "موظفوني — Creative Gene" ----
function renderCgMyTeam() {
if (!(currentUser.role === 'supervisor' || currentUser.role === 'admin')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">👥 موظفوني — Creative Gene</div><div class="page-subtitle">اتخاذ الإجراءات على تقييمات موظفيك</div></div></div>
<div id="cgteam-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
async function loadCgMyTeam() {
const host = document.getElementById('cgteam-list');
if (!host) return;
await loadDepartments();
let emps = DB.getUsers({ role:'employee' }).filter(e => isCreativeGeneDept(e.department_id));
if (currentUser.role === 'supervisor') emps = emps.filter(e => e.supervisor_id === currentUser.id);
if (!emps.length) { host.innerHTML = '<div class="alert alert-info">لا يوجد موظفو Creative Gene تحت إشرافك.</div>'; return; }
const lastByEmp = {};
emps.forEach(e => { const evs=(DB.data.evaluations||[]).filter(x=>x.employee_id===e.id&&x.template_type==='pdf_based_weekly').sort((a,b)=>String(b.week_start||'').localeCompare(String(a.week_start||''))); lastByEmp[e.id]=evs[0]||null; });
const evalIds = Object.values(lastByEmp).filter(Boolean).map(e=>e.id);
const objMap = {}, actMap = {};
if (evalIds.length) { try { const [{ data:objs },{ data:acts }] = await Promise.all([window.secureRead('creative_gene_objections').select('*').in('evaluation_id',evalIds), window.secureRead('creative_gene_actions').select('*').in('evaluation_id',evalIds)]); (objs||[]).forEach(o=>objMap[o.evaluation_id]=o); (acts||[]).filter(a=>a.supervisor_id!=null && a.superseded_at==null).forEach(a=>actMap[a.evaluation_id]=a); } catch(_){} }   // ★ #70: إجراء المشرف النشط فقط
const rows = emps.map(e => { const last = lastByEmp[e.id];
if (!last) return `<tr><td>${Utils.escape(e.full_name)}</td><td>${jobTitleCell(e)}</td><td colspan="4" style="color:var(--muted)">لا يوجد تقييم</td><td>—</td></tr>`;
const o = objMap[last.id], a = actMap[last.id];
const objCol = o ? (objBadge(o.status)) : '<span style="color:var(--muted)">—</span>';
const actCol = a ? actionTypeLabel(a.action_type) : '<span style="color:var(--muted)">—</span>';
return `<tr><td>${Utils.escape(e.full_name)}</td><td>${jobTitleCell(e)}</td><td>${last.week_start||''}</td><td><strong>${last.percentage}%</strong></td><td>${objCol}</td><td>${actCol}</td><td><button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${last.id})">📄</button> <button class="btn btn-sm btn-danger" onclick="takeActionModal(${last.id})">🎯 إجراء</button></td></tr>`;
}).join('');
host.innerHTML = `<div class="card"><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>المسمى الوظيفي</th><th>آخر أسبوع</th><th>الدرجة</th><th>الاعتراض</th><th>الإجراء</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
// جلب-ودمج التقييم بالمعرّف مع إعادة محاولة — يمنع «التقييم غير موجود» بسبب race بعد الإنشاء.
async function ensureEvalLoaded(evalId, tries) {
tries = tries || 3;
let ev = DB.getEvaluation(evalId);
if (ev) return ev;
for (let i = 0; i < tries && !ev; i++) {
try {
if (window.sb) {
const { data } = await window.secureRead('evaluations').select('*').eq('id', evalId).maybeSingle();
if (data) { DB.data.evaluations = (DB.data.evaluations || []).filter(x => x.id !== data.id).concat(data); try { DB._persist(); } catch(_){} ev = data; break; }
}
} catch (e) { console.warn('[ensureEvalLoaded] محاولة ' + (i+1) + ' فشلت:', e && e.message); }
if (!ev && i < tries - 1) await new Promise(r => setTimeout(r, 400));
}
if (!ev) console.warn('[ensureEvalLoaded] لم يُعثر على التقييم #' + evalId + ' بعد ' + tries + ' محاولات (race محتمل).');
return ev;
}
async function takeActionModal(evalId) {
const ev = await ensureEvalLoaded(evalId);
if (!ev) { Toast.error('التقييم غير موجود'); return; }
const emp = DB.getUser(ev.employee_id);
const types = (ev.template_snapshot && ev.template_snapshot.allowed_action_types) || ['warning','training','praise','other'];
const obj = await fetchObjection(evalId);
// ★ Bug#115: اقتراح الجودة = صفّ creative_gene_actions بـsupervisor_id NULL (نفس تقسيم loadPdfViewExtra) —
//   يُعرض كبطاقة مرجعية للقراءة فقط. حقول المشرف تبدأ فارغة دائماً (لا تعطيل، لا زر تعديل) وتُحفظ كإجراء مستقل عبر take_action.
let qoAct = null;
try { const { data } = await window.secureRead('creative_gene_actions').select('*').eq('evaluation_id', evalId).order('id', { ascending:false }); qoAct = (data||[]).find(a => a.supervisor_id == null) || null; } catch(_){}
const qoBy = (qoAct && qoAct.created_by) ? DB.getUser(qoAct.created_by) : null;
Modal.show('مراجعة واعتماد التقييم', `
<div style="margin-bottom:10px"><strong>الموظف:</strong> ${emp?Utils.escape(emp.full_name):'-'} — <strong>الأسبوع:</strong> ${ev.week_start||''} — <strong>الدرجة:</strong> ${ev.percentage}% ${passFailBadge(ev.percentage, emp?emp.department_id:cgDeptId())}</div>
${critBreakdownHTML(ev)}
${ev.evaluation_notes?`<div style="margin-bottom:8px"><strong>ملاحظات المُقيّم:</strong> ${Utils.escape(ev.evaluation_notes)}</div>`:''}
<button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${ev.id})" style="margin-bottom:10px">📄 فتح ملف التقييم</button>
${obj?`<div class="alert alert-warning"><strong>اعتراض الموظف:</strong> ${Utils.escape(obj.objection_text)}${obj.reviewer_response?'<br><strong>رد الجودة:</strong> '+Utils.escape(obj.reviewer_response):''}</div>`:''}
${qoAct?`<div id="ta-qo-ref" style="border:1px solid var(--primary);background:#eff6ff;border-radius:10px;padding:12px;margin-bottom:10px">
<div style="font-weight:800;margin-bottom:6px;color:var(--primary)">📋 اقتراح الجودة (للاطلاع)</div>
<div style="display:flex;gap:20px;flex-wrap:wrap;font-size:13px">
<div><div style="font-size:12px;color:var(--muted)">النوع</div>${actionTypeLabel(qoAct.action_type)}</div>
<div><div style="font-size:12px;color:var(--muted)">مُقيّم الجودة</div>${qoBy?Utils.escape(qoBy.full_name):'موظف الجودة'}</div>
</div>
${qoAct.action_details?`<div style="margin-top:8px"><div style="font-size:12px;color:var(--muted)">التفاصيل</div>${Utils.escape(qoAct.action_details)}</div>`:''}
<div style="margin-top:8px;font-size:11px;color:var(--muted)">اقتراح غير مُلزم — سجّل إجراءك المستقل أدناه.</div>
</div>`:''}
<div style="border:2px solid var(--warning);background:#fffbeb;border-radius:10px;padding:12px">
<div style="font-weight:800;margin-bottom:8px">🎯 إجراء المشرف</div>
<div class="form-group" style="margin-bottom:8px"><label class="form-label">نوع الإجراء *</label><select class="form-control" id="ta-type">${types.map((t,i)=>`<option value="${t}" ${i===0?'selected':''}>${actionTypeLabel(t)}</option>`).join('')}</select></div>
<div class="form-group" style="margin:0"><label class="form-label">تفاصيل الإجراء *</label><textarea class="form-control" id="ta-details" rows="3" placeholder="اكتب تفاصيل إجراء المشرف..."></textarea></div>
</div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-success" id="ta-save">✅ اعتماد</button>`);
document.getElementById('ta-save').addEventListener('click', async () => {
const type = document.getElementById('ta-type').value, details = document.getElementById('ta-details').value.trim();
if (!details) { Toast.error('تفاصيل الإجراء مطلوبة'); return; }
const { data, error } = await window.sb.rpc('take_action', { p_session_token: cgToken(), p_evaluation_id: evalId, p_action_type: type, p_action_details: details, p_linked_objection_id: obj?obj.id:null });
const r = Array.isArray(data)?data[0]:data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'فشل'; if(!handleSessionError(m)) Toast.error(m); return; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:evalId}); }catch(_){} }
Modal.close(); Toast.success('تم اعتماد التقييم');
if (currentPage==='cg-pending-approval') loadCgPending(); else loadCgMyTeam();
});
}

// ---- شاشة إدارة أسبوع Creative Gene (admin/quality) ----
function renderCgWeek(weekParam) {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
const ws = weekStartSaturdayJS(weekParam || null);  // #33: تطبيع إلى السبت
return `<div class="page-header"><div><div class="page-title">📄 أسبوع Creative Gene</div><div class="page-subtitle">حالة رفع وتقييم الملفات الأسبوعية</div></div></div>
<div class="card"><div class="card-body"><div class="grid grid-2">
<div class="form-group"><label class="form-label">بداية الأسبوع (السبت)</label><input type="date" class="form-control" id="cgw-date" value="${ws}"></div>
<div class="form-group"><label class="form-label">نهاية الأسبوع</label><input type="date" class="form-control" value="${weekEndStr(ws)}" disabled></div>
</div></div></div>
<div id="cgw-table"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>
<div class="page-header" style="margin-top:24px"><div><div class="page-title" style="font-size:18px">📊 سجل تقييمات Creative Gene</div><div class="page-subtitle">جميع التقييمات الأسبوعية السابقة</div></div></div>
${cgHistoryHTML()}`;
}
function cgHistoryHTML() {
const evs = (DB.data.evaluations||[]).filter(e => e.template_type === 'pdf_based_weekly').sort((a,b)=> String(b.week_start||'').localeCompare(String(a.week_start||'')));
if (!evs.length) return '<div class="alert alert-info">لا توجد تقييمات بعد.</div>';
// TODO(م19-أسبوعي): pass_score_snapshot=NULL للتقييمات الأسبوعية (create_weekly_evaluation مؤجّل).
//   لا تضف ?? 85 هنا — قد يخفي bug تصنيف عتبة 90 لـ CG. سيُعالج في جلسة الأسبوعي.
const rows = evs.map(e => { const emp = DB.getUser(e.employee_id); return `<tr>
<td>${emp?Utils.escape(emp.full_name):'-'}</td>
<td>${e.week_start||''} ← ${e.week_end||''}</td>
<td>${Utils.gradeBadge(e.percentage)} <span style="font-weight:700">${e.percentage}%</span></td>
<td>${e.evaluation_notes?Utils.escape(e.evaluation_notes):'<span style="color:var(--muted)">—</span>'}</td>
<td><button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${e.id})">📄 فتح PDF</button></td>
</tr>`; }).join('');
return `<div class="card"><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>الأسبوع</th><th>الدرجة</th><th>الملاحظات</th><th>ملف PDF</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
async function loadCgWeekTable(ws) {
const host = document.getElementById('cgw-table');
if (!host) return;
let rows = null; const objMap = {}, actMap = {};
// ★ #67-C: RPC مُدمج واحد (status+objections+actions) — 3 round-trips → 1. عند أي فشل (RPC غير موجود بعد/خطأ) نسقط للمسار القديم (أمان النشر + rollback).
try {
const { data, error } = await window.sb.rpc('get_cg_week_bundle', { p_session_token: cgToken(), p_week_start: ws });
if (!error && data && Array.isArray(data.status)) {
rows = data.status;
(data.objections||[]).forEach(o => objMap[o.evaluation_id] = o);
(data.actions||[]).filter(a => a.supervisor_id != null && a.superseded_at == null).forEach(a => actMap[a.evaluation_id] = a);   // ★ #70: إجراء المشرف النشط فقط (لا توصية الجودة/المُلغى)
}
} catch(_){}
if (rows === null) {
// fallback: المسار القديم (get_creative_gene_status + 2 selects) — يعمل قبل تطبيق SQL 51 أو عند rollback
const { data, error } = await window.sb.rpc('get_creative_gene_status', { p_session_token: cgToken(), p_week_start: ws });
if (error) { const m=error.message||'تعذّر التحميل'; if(!handleSessionError(m)) host.innerHTML = `<div class="alert alert-danger">${Utils.escape(m)}</div>`; return; }
rows = (data||[]);
const evalIds = rows.filter(r => r.evaluation_id).map(r => r.evaluation_id);
if (evalIds.length) {
try {
const [{ data: objs }, { data: acts }] = await Promise.all([
window.secureRead('creative_gene_objections').select('*').in('evaluation_id', evalIds),
window.secureRead('creative_gene_actions').select('*').in('evaluation_id', evalIds)
]);
(objs||[]).forEach(o => objMap[o.evaluation_id] = o);
(acts||[]).filter(a => a.supervisor_id != null && a.superseded_at == null).forEach(a => actMap[a.evaluation_id] = a);   // ★ #70: إجراء المشرف النشط فقط
} catch(_){}
}
}
if (!rows.length) { host.innerHTML = '<div class="alert alert-info">لا يوجد موظفون في قسم Creative Gene.</div>'; return; }
const body = rows.map(r => {
const st = r.status;
const evaluated = (st !== 'not_uploaded' && st !== 'uploaded_pending');
const badge = evaluated ? '<span class="badge badge-success">🟢 تم التقييم</span>' : (st==='uploaded_pending' ? '<span class="badge badge-warning">🟡 بانتظار التقييم</span>' : '<span class="badge badge-danger">🔴 لم يُرفع</span>');
let actions = '';
if (st === 'uploaded_pending') actions = `<button class="btn btn-sm btn-secondary" onclick="openCgPdfByWeek(${r.employee_id},'${ws}')">📄 فتح</button> <button class="btn btn-sm btn-success" onclick="navigate('new-evaluation',{dept:${cgDeptId()},emp:${r.employee_id}})">📝 تقييم</button>`;
else if (evaluated) actions = `<button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${r.evaluation_id})">📄 فتح</button> <button class="btn btn-sm btn-secondary" onclick="navigate('cg-eval',{id:${r.evaluation_id}})">🕒 التفاصيل</button> <span style="font-weight:700;color:var(--primary)">${r.percentage}%</span>`;
else actions = `<button class="btn btn-sm btn-secondary" onclick="cgUploadBehalf(${r.employee_id},'${ws}')">📎 رفع نيابةً</button>`;
const o = objMap[r.evaluation_id], a = actMap[r.evaluation_id];
const objCol = o ? (objBadge(o.status)) : '<span style="color:var(--muted)">—</span>';
const actCol = a ? actionTypeLabel(a.action_type) : '<span style="color:var(--muted)">—</span>';
return `<tr><td>${Utils.escape(r.employee_name)}</td><td>${badge}</td><td>${objCol}</td><td>${actCol}</td><td>${actions}</td></tr>`;
}).join('');
host.innerHTML = `<div class="card"><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>الحالة</th><th>الاعتراض</th><th>الإجراء</th><th></th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}
function cgUploadBehalf(empId, ws) { pickPdfAndUpload(empId, ws, () => loadCgWeekTable(ws)); }

// ============================================================================
// ★ PR #70 — صفحة cg-eval: المسار الزمني لتقييم CG + أزرار مقيّدة بالصلاحيات
// ============================================================================
function _cgStateBadge(ws) {
  // ★ #71: workflow_state = approved (نافذة 24h) / objection_raised / objection_reviewed / closed — أُلغيت pending_supervisor
  const m = { approved:['⏳ نافذة الاعتراض مفتوحة (24س)','badge-warning'],
    objection_raised:['✋ اعتراض قائم','badge-danger'], objection_reviewed:['⚖️ روجِع الاعتراض','badge-info'], closed:['✅ مُغلق','badge-success'] };
  const x = m[ws] || [ws||'—','badge-info']; return `<span class="badge ${x[1]}">${x[0]}</span>`;
}
function _objDecisionLabel(s) { return { accepted:'قبول', partial:'قبول جزئي', rejected:'رفض', pending:'قيد المراجعة' }[s] || s || '-'; }

function renderCgEvaluation(id) {
  return `<div class="page-header"><div><div class="page-title">تفاصيل تقييم Creative Gene</div><div class="page-subtitle">المسار الزمني والإجراءات</div></div>
    <button class="btn btn-secondary" onclick="navigate('cg-week')">← رجوع لأسبوع CG</button></div>
    <div id="cgeval-body"><div class="card"><div class="card-body" style="text-align:center;padding:40px"><div class="spinner"></div></div></div></div>`;
}

async function loadCgEvaluationTimeline(id) {
  const host = document.getElementById('cgeval-body');
  if (!host) return;
  if (!id) { host.innerHTML = '<div class="alert alert-danger">معرّف التقييم مفقود</div>'; return; }
  let data = null, error = null;
  try { const r = await window.sb.rpc('get_cg_evaluation_timeline', { p_session_token: getSessionToken(), p_evaluation_id: parseInt(id) }); data = r.data; error = r.error; }
  catch (e) { error = e; }
  const j = Array.isArray(data) ? data[0] : data;
  if (error || !j || !j.ok) { const m = (j && j.error) || (error && error.message) || 'تعذّر تحميل التقييم'; if (!handleSessionError(m)) host.innerHTML = `<div class="alert alert-danger">${Utils.escape(m)}</div>`; return; }
  const ev = j.evaluation || {}, st = j.status || {}, acts = j.actions || [], objs = j.objections || [], perms = j.permissions || {};
  const emp = DB.getUser(ev.employee_id);
  const qo = acts.find(a => a.supervisor_id == null);   // qo_suggestion (supervisor_id NULL)
  const qoBanner = qo ? `<div class="alert alert-info">💡 <b>توصية الجودة (غير مُلزمة):</b> ${Utils.escape(actionTypeLabel(qo.action_type))}${qo.action_details ? ' — ' + Utils.escape(qo.action_details) : ''}</div>` : '';
  // أحداث زمنية موحّدة
  const events = [];
  if (ev.created_at) events.push({ at: ev.created_at, icon: '📝', who: 'الجودة', text: `أنشأت التقييم${ev.percentage != null ? ' (' + ev.percentage + '% — ' + Utils.escape(Utils.gradeLabel(ev.percentage)) + ')' : ''}` });
  acts.forEach(a => {
    const isQo = a.supervisor_id == null;
    events.push({ at: a.taken_at, icon: isQo ? '💡' : '⚖️', who: isQo ? 'الجودة' : 'المشرف', style: a.superseded_at ? 'text-decoration:line-through;opacity:.55' : '',
      text: `${isQo ? 'توصية الجودة' : 'إجراء المشرف'}: ${Utils.escape(actionTypeLabel(a.action_type))}${a.action_details ? ' — ' + Utils.escape(a.action_details) : ''}${a.superseded_at ? ' (أُلغي بعد قبول الاعتراض)' : ''}` });
  });
  objs.forEach(o => {
    events.push({ at: o.raised_at, icon: '✋', who: 'الموظف', text: `اعتراض: ${Utils.escape(o.objection_text || '')}` });
    if (o.reviewed_at) events.push({ at: o.reviewed_at, icon: '⚖️', who: 'الجودة', text: `قرار المراجعة: ${_objDecisionLabel(o.status)}${o.reviewer_response ? ' — ' + Utils.escape(o.reviewer_response) : ''}` });
  });
  events.sort((a, b) => new Date(a.at) - new Date(b.at));
  const timeline = events.map(e => `<div style="display:flex;gap:12px;padding:10px 0;border-bottom:1px dashed var(--border);${e.style || ''}">
    <div style="font-size:20px;flex-shrink:0">${e.icon}</div>
    <div style="flex:1;min-width:0"><div style="font-size:13px">${e.text}</div><div style="font-size:11px;color:var(--muted)">${Utils.escape(e.who)} · ${Utils.formatDate(e.at)}</div></div></div>`).join('');
  let btns = '';
  if (perms.can_object) btns += `<button class="btn btn-warning" id="cge-object">✋ تقديم اعتراض</button>`;
  // ★ #71 (Q4): المشرف مستقل — الزر متاح للمشرف/الأدمن بلا قيد workflow_state (لا نعتمد perms.can_commit_action من الـRPC القديم)
  if (currentUser.role === 'supervisor' || currentUser.role === 'admin') btns += `<button class="btn btn-primary" id="cge-action">⚖️ اتخاذ إجراء</button>`;
  if (perms.can_review_objection) btns += `<button class="btn btn-info" id="cge-review">⚖️ الردّ على الاعتراض</button>`;
  host.innerHTML = `${qoBanner}
    <div class="card"><div class="card-body">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:6px">
        <div><b>الموظف:</b> ${Utils.escape(emp ? emp.full_name : ('#' + ev.employee_id))} · <b>الأسبوع:</b> ${Utils.escape(String(st.week_start || ev.week_start || '-'))}</div>
        <div>${_cgStateBadge(st.workflow_state)}</div></div>
      ${btns ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">${btns}</div>` : ''}
    </div></div>
    <div class="card"><div class="card-header"><div class="card-title">🕒 المسار الزمني</div></div>
      <div class="card-body">${timeline || '<div style="color:var(--muted)">لا أحداث</div>'}</div></div>`;
  // إعادة استخدام modals الموجودة (كلها تستدعي pullAll + refresh داخلياً)
  const onDone = () => { invalidateDashCache(); try { SupabaseSync.refreshAfterWrite({tables:[], evaluationId:id}).finally(() => navigate('cg-eval', { id: id })); } catch (_) { navigate('cg-eval', { id: id }); } };
  const bO = document.getElementById('cge-object'); if (bO) bO.addEventListener('click', () => raiseObjectionFlow(ev, onDone));
  const bA = document.getElementById('cge-action'); if (bA) bA.addEventListener('click', () => takeActionModal(ev.id));
  const bR = document.getElementById('cge-review'); if (bR) bR.addEventListener('click', () => { const pend = objs.find(o => o.status === 'pending'); if (pend) reviewObjectionModal(pend.id); else Toast.error('لا يوجد اعتراض معلّق'); });
}

// ============================================================
// م7 — دورة العمل (Workflow) لتقييم Creative Gene + سجل التغييرات
// ============================================================
// الحالات السبع: [key, label, color, emoji]
const WF_STATES = [
['pending_quality','بانتظار التقييم','#0ea5e9','🔵'],
['pending_supervisor','بانتظار إجراء المشرف','#f59e0b','🟠'],
['approved','تم الاعتماد','#22c55e','🟢'],
['objection_raised','يوجد اعتراض','#ef4444','🔴'],
['closed','مغلق','#64748b','⚫']
];
function wfState(s) { return WF_STATES.find(x => x[0] === s); }
function wfStateLabel(s) { const w = wfState(s); return w ? w[1] : (s || '—'); }
function wfBadge(s) {
const w = wfState(s);
if (!w) return `<span class="badge badge-secondary">${Utils.escape(s || '—')}</span>`;
return `<span class="badge" style="background:${w[2]}22;color:${w[2]};border:1px solid ${w[2]}66;font-weight:700;white-space:nowrap">${w[3]} ${w[1]}</span>`;
}
function wfFilterOptions(sel) {
return `<option value="all" ${!sel||sel==='all'?'selected':''}>كل الحالات</option>` +
WF_STATES.filter(w => w[0] !== 'pending_supervisor').map(w => `<option value="${w[0]}" ${sel===w[0]?'selected':''}>${w[3]} ${w[1]}</option>`).join('');  // ★ PR #72: أُزيل pending_supervisor من الفلتر (حالة ميتة بعد #71)
}
function periodRange(r) { return `${r.week_start||r.period_start||'—'} ← ${r.week_end||r.period_end||'—'}`; }

// ---- رفع ملف الطلب إلى التخزين ثم إرجاع المسار ----
async function uploadRequestPdf(file, periodStart) {
if (!file) { Toast.error('اختر ملف PDF'); return null; }
if (file.type !== 'application/pdf') { Toast.error('الملف يجب أن يكون PDF فقط'); return null; }
if (file.size > 20 * 1024 * 1024) { Toast.error('الحد الأقصى 20 ميجابايت'); return null; }
const safe = (file.name || 'file.pdf').replace(/[^\w.\-]+/g, '_');
const path = currentUser.id + '/' + periodStart + '/' + Date.now() + '_' + safe;
try {
const up = await window.sb.storage.from('creative-gene-pdfs').upload(path, file, { contentType: 'application/pdf', upsert: false });
if (up.error) { Toast.error('تعذّر رفع الملف: ' + up.error.message); return null; }
return { path: path, name: file.name };
} catch (e) { Toast.error(e.message); return null; }
}

// ---- شاشة الموظف: رفع تقييم جديد (من/إلى تاريخ ≤ 7 أيام) ----
function renderCgUpload() {
if (currentUser.role !== 'employee') return '<div class="alert alert-danger">غير مصرح</div>';
// بوّابة القسم: صفحة رفع التقييم لموظفي Creative Gene فقط (بناءً على department_id لا الاسم)
if (!(isCreativeGeneDept(currentUser.department_id) || currentUser.department_id === cgDeptId()))
return '<div class="alert alert-danger">غير مصرح — صفحة رفع التقييم مخصّصة لموظفي Creative Gene فقط.</div>';
const today = new Date().toISOString().substring(0, 10);
return `<div class="page-header"><div><div class="page-title">📤 رفع تقييم جديد</div><div class="page-subtitle">ارفع ملف تقييمك الأسبوعي (PDF) لإرساله إلى موظفة الجودة</div></div><button class="btn btn-secondary" data-nav="dashboard">← رجوع</button></div>
<form id="cgup-form"><div class="card"><div class="card-body">
<div class="grid grid-2">
<div class="form-group"><label class="form-label">من تاريخ *</label><input type="date" class="form-control" id="cgup-start" max="${today}"></div>
<div class="form-group"><label class="form-label">إلى تاريخ *</label><input type="date" class="form-control" id="cgup-end" max="${today}"></div>
</div>
<div id="cgup-daysnote" style="font-size:13px;margin:-4px 0 10px;min-height:18px"></div>
<div class="form-group"><label class="form-label">ملف PDF * <span style="color:var(--muted);font-size:12px">(الحد الأقصى 20 ميجابايت)</span></label><input type="file" class="form-control" id="cgup-file" accept="application/pdf"></div>
<div class="form-group"><label class="form-label">ملاحظات (اختياري)</label><textarea class="form-control" id="cgup-notes" rows="3" placeholder="أي ملاحظات ترغب بإضافتها للجودة..."></textarea></div>
<div style="display:flex;justify-content:flex-end;gap:10px"><button type="submit" class="btn btn-success" id="cgup-submit" style="padding:11px 24px">📤 إرسال الطلب</button></div>
</div></div></form>
<div class="page-header" style="margin-top:22px"><div class="page-title" style="font-size:16px">📋 طلباتي</div></div>
<div id="cgup-mylist"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }
function attachCgUpload() {
const s = document.getElementById('cgup-start'), e = document.getElementById('cgup-end'), note = document.getElementById('cgup-daysnote');
const recalc = () => {
if (!s.value || !e.value) { note.innerHTML = ''; return; }
const d = daysBetween(s.value, e.value);
if (d < 0) note.innerHTML = '<span style="color:var(--danger)">⚠️ تاريخ النهاية قبل البداية</span>';
else if (d > 6) note.innerHTML = `<span style="color:var(--danger)">⚠️ المدة ${d + 1} يوماً — يجب ألا تتجاوز 7 أيام</span>`;
else note.innerHTML = `<span style="color:var(--success)">✓ المدة ${d + 1} يوماً</span>`;
};
if (s) s.addEventListener('change', recalc);
if (e) e.addEventListener('change', recalc);
const form = document.getElementById('cgup-form');
if (form) form.addEventListener('submit', async ev => {
ev.preventDefault();
const start = s.value, end = e.value;
if (!start || !end) { Toast.error('حدّد تاريخ البداية والنهاية'); return; }
const d = daysBetween(start, end);
if (d < 0) { Toast.error('تاريخ النهاية قبل البداية'); return; }
if (d > 6) { Toast.error('الفترة يجب ألا تتجاوز 7 أيام'); return; }
const file = (document.getElementById('cgup-file').files || [])[0];
if (!file) { Toast.error('اختر ملف PDF'); return; }
const notes = (document.getElementById('cgup-notes').value || '').trim();
const btn = document.getElementById('cgup-submit');
await submitWithFeedback(btn, 'جارٍ الرفع والإرسال...', null, async () => {
const uploaded = await uploadRequestPdf(file, start);
if (!uploaded) return false;
const { data, error } = await window.sb.rpc('create_evaluation_request', {
p_session_token: cgToken(), p_period_start: start, p_period_end: end,
p_file_path: uploaded.path, p_file_name: uploaded.name, p_notes: notes
});
const r = Array.isArray(data) ? data[0] : data;
if (error || !r || !r.ok) {
const m = (r && r.message) || (error && error.message) || 'تعذّر إرسال الطلب';
if (!handleSessionError(m)) Toast.error(m);
try { await window.sb.storage.from('creative-gene-pdfs').remove([uploaded.path]); } catch (_) {}
return false;
}
if (window.SupabaseSync && SupabaseSync.pullAll) { try { await SupabaseSync.refreshAfterWrite({tables:['notifications']}); } catch (_) {} }
Toast.success('تم إرسال الطلب إلى الجودة بنجاح');
navigate('cg-upload');
return true;
});
});
loadMyRequests();
}
async function loadMyRequests() {
const host = document.getElementById('cgup-mylist');
if (!host) return;
const { data, error } = await window.sb.rpc('list_workflow_requests', { p_session_token: cgToken(), p_state: 'all', p_search: null });
if (error) { if (!handleSessionError(error.message)) host.innerHTML = `<div class="alert alert-danger">${Utils.escape(error.message)}</div>`; return; }
const rows = data || [];
if (!rows.length) { host.innerHTML = '<div class="alert alert-info">لا توجد طلبات بعد. ارفع أول تقييم من الأعلى.</div>'; return; }
const body = rows.map(r => {
const canObject = r.workflow_state === 'approved' && r.objection_deadline && new Date() < new Date(r.objection_deadline) && !r.has_objection;
const objBtn = canObject ? `<button class="btn btn-sm btn-warning" onclick="objectFromRequest(${r.evaluation_id},'${r.objection_deadline||''}')">⚖️ اعتراض</button>` : '';
const viewBtn = r.evaluation_id ? `<button class="btn btn-sm btn-secondary" onclick="navigate('view-evaluation',{id:${r.evaluation_id}})">التفاصيل</button>` : '';
return `<tr><td>${periodRange(r)}</td><td>${wfBadge(r.workflow_state)}</td><td>${r.percentage != null ? '<strong>' + r.percentage + '%</strong>' : '<span style="color:var(--muted)">—</span>'}</td><td style="display:flex;gap:6px;flex-wrap:wrap">${viewBtn}${objBtn}<button class="btn btn-sm btn-secondary" onclick="openRequestDetails(${r.weekly_status_id},'${Utils.escape((r.employee_name||'').replace(/'/g,''))}','${r.workflow_state}')">🕓 السجل</button></td></tr>`;
}).join('');
host.innerHTML = `<div class="card"><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>الفترة</th><th>الحالة</th><th>الدرجة</th><th></th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}
async function objectFromRequest(evalId, deadline) {
const ev = await ensureEvalLoaded(evalId);
if (!ev) { Toast.error('التقييم غير موجود'); return; }
if (deadline) { try { ev = Object.assign({}, ev, { objection_deadline: deadline }); } catch (_) {} }
raiseObjectionFlow(ev, () => loadMyRequests());
}

// ---- شاشة الجودة/الإدارة: طلبات التقييم (فلترة بالحالة + بحث) ----
function renderCgRequests() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer')) return '<div class="alert alert-danger">غير مصرح</div>';
const sel = currentParams.state || 'pending_quality';
return `<div class="page-header"><div><div class="page-title">📥 طلبات التقييم — Creative Gene</div><div class="page-subtitle">استقبال طلبات الموظفين ومتابعة دورة التقييم</div></div></div>
<div class="card"><div class="card-body"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end">
<div class="form-group" style="margin:0;min-width:220px"><label class="form-label">الحالة</label><select class="form-control" id="cgr-state">${wfFilterOptions(sel)}</select></div>
<div class="form-group" style="margin:0;flex:1;min-width:200px"><label class="form-label">بحث باسم الموظف</label><input type="text" class="form-control" id="cgr-search" placeholder="اكتب اسم الموظف..."></div>
</div></div></div>
<div id="cgr-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
async function loadCgRequests() {
const host = document.getElementById('cgr-list');
if (!host) return;
const state = (document.getElementById('cgr-state') || {}).value || 'pending_quality';
const search = ((document.getElementById('cgr-search') || {}).value || '').trim();
const { data, error } = await window.sb.rpc('list_workflow_requests', { p_session_token: cgToken(), p_state: state, p_search: search || null });
if (error) { if (!handleSessionError(error.message)) host.innerHTML = `<div class="alert alert-danger">${Utils.escape(error.message)}</div>`; return; }
const rows = data || [];
if (!rows.length) { host.innerHTML = '<div class="alert alert-info">لا توجد طلبات مطابقة.</div>'; return; }
const isAdmin = currentUser.role === 'admin';
const body = rows.map(r => {
const st = r.workflow_state;
let actions = '';
if (st === 'pending_quality') actions += `<button class="btn btn-sm btn-success" onclick="openRequestForEval(${r.weekly_status_id},${r.employee_id},'${r.week_start}')">📝 فتح للتقييم</button>`;
// ★ Feature1/v=116: «تصحيح التاريخ» — QO/admin فقط، وفقط قبل إنشاء التقييم (pending_quality + evaluation_id NULL) — يطابق حارس Option A في qo_update_upload_date
if (st === 'pending_quality' && r.evaluation_id == null && (currentUser.role === 'quality_officer' || currentUser.role === 'admin')) actions += ` <button class="btn btn-sm btn-secondary" onclick="editUploadDateModal(${r.weekly_status_id},'${r.week_start}','${Utils.escape((r.employee_name||'').replace(/'/g,''))}')">✏️ تعديل التاريخ</button>`;
else if (st === 'objection_raised' && (currentUser.role === 'quality_officer' || currentUser.role === 'admin') && r.has_objection) actions += `<button class="btn btn-sm btn-warning" onclick="reviewObjectionByEval(${r.evaluation_id})">⚖️ الرد على الاعتراض</button>`;
if (r.evaluation_id) actions += ` <button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${r.evaluation_id})">📄</button>`;
else actions += ` <button class="btn btn-sm btn-secondary" onclick="openCgPdfByWeek(${r.employee_id},'${r.week_start}')">📄</button>`;
actions += ` <button class="btn btn-sm btn-secondary" onclick="openRequestDetails(${r.weekly_status_id},'${Utils.escape((r.employee_name||'').replace(/'/g,''))}','${st}')">🕓</button>`;
if (isAdmin) actions += ` <button class="btn btn-sm btn-danger" onclick="deleteRequestModal(${r.weekly_status_id},'${Utils.escape((r.employee_name||'').replace(/'/g,''))}')">🗑️</button>`;
return `<tr><td>${Utils.escape(r.employee_name||'-')}</td><td>${periodRange(r)}</td><td>${wfBadge(st)}</td><td>${r.percentage != null ? '<strong>' + r.percentage + '%</strong>' : '<span style="color:var(--muted)">—</span>'}</td><td style="white-space:nowrap">${actions}</td></tr>`;
}).join('');
host.innerHTML = `<div class="card"><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>الفترة</th><th>الحالة</th><th>الدرجة</th><th></th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}
async function openRequestForEval(statusId, empId, weekStart) {
const { data, error } = await window.sb.rpc('open_evaluation_request', { p_session_token: cgToken(), p_weekly_status_id: statusId });
const r = Array.isArray(data) ? data[0] : data;
if (error || !r || !r.ok) { const m = (r && r.message) || (error && error.message) || 'تعذّر فتح الطلب'; if (!handleSessionError(m)) Toast.error(m); return; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try { await SupabaseSync.refreshAfterWrite({tables:['notifications']}); } catch (_) {} }
navigate('new-evaluation', { dept: cgDeptId(), emp: empId, week: weekStart });
}
async function reviewObjectionByEval(evalId) {
const { data } = await window.secureRead('creative_gene_objections').select('id').eq('evaluation_id', evalId).order('id', { ascending: false }).limit(1);
const o = (data && data[0]) || null;
if (!o) { Toast.error('الاعتراض غير موجود'); return; }
reviewObjectionModal(o.id);
}
// ★ Feature1/v=116: تصحيح تاريخ رفع تقييم CG (QO/admin، pending_quality فقط) — يستدعي qo_update_upload_date.
//   الحقول تبدأ بالتاريخ الحالي للمرجع؛ الـRPC يُطبّع على السبت. رسائل خطأ الـRPC تُعرض داخل المودال؛ النجاح يُغلق ويُحدّث.
function editUploadDateModal(statusId, currentWeekStart, empName) {
Modal.show('✏️ تصحيح تاريخ الرفع', `
<div style="margin-bottom:10px">الموظف: <strong>${Utils.escape(empName || '')}</strong></div>
<div class="alert alert-info" style="font-size:13px">التاريخ الحالي (بداية الأسبوع): <strong>${Utils.escape(currentWeekStart || '')}</strong></div>
<div class="form-group" style="margin:0"><label class="form-label">التاريخ الجديد *</label><input type="date" class="form-control" id="eud-date" value="${Utils.escape(currentWeekStart || '')}"></div>
<div style="font-size:12px;color:var(--muted);margin-top:6px">ℹ️ سيتم تطبيع التاريخ تلقائياً إلى سبت الأسبوع.</div>
<div id="eud-msg" style="margin-top:10px"></div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="eud-save">💾 حفظ</button>`);
document.getElementById('eud-save').addEventListener('click', async (e) => {
const btn = e.currentTarget;
const newDate = (document.getElementById('eud-date') || {}).value || '';
const msg = document.getElementById('eud-msg');
if (!newDate) { if (msg) msg.innerHTML = '<div class="alert alert-danger">اختر التاريخ الجديد</div>'; return; }
await submitWithFeedback(btn, 'جارٍ الحفظ...', null, async () => {
const { data, error } = await window.sb.rpc('qo_update_upload_date', { p_session_token: cgToken(), p_weekly_status_id: statusId, p_new_week_start: newDate });
const r = Array.isArray(data) ? data[0] : data;
if (error || !r || !r.ok) {
const m = (r && r.message) || (error && error.message) || 'تعذّر تعديل التاريخ';
if (!handleSessionError(m)) { if (msg) msg.innerHTML = `<div class="alert alert-danger">${Utils.escape(m)}</div>`; }
return false;
}
if (window.SupabaseSync && SupabaseSync.pullAll) { try { await SupabaseSync.refreshAfterWrite({tables:['notifications']}); } catch (_) {} }
Modal.close(); Toast.success((r && r.message) || 'تم تصحيح التاريخ'); loadCgRequests();
return true;
});
});
}
function deleteRequestModal(statusId, empName) {
Modal.show('🗑️ حذف طلب التقييم', `
<div class="alert alert-danger">سيُحذف طلب الموظف <strong>${Utils.escape(empName || '')}</strong> نهائياً (التقييم والاعتراضات والإجراءات والملف). لا يمكن التراجع.</div>
<div class="form-group"><label class="form-label">سبب الحذف * <span style="color:var(--muted);font-size:12px">(يُسجَّل في السجل)</span></label><textarea class="form-control" id="delreq-reason" rows="3" placeholder="اذكر سبب الحذف..."></textarea></div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-danger" id="delreq-ok">🗑️ حذف نهائي</button>`);
document.getElementById('delreq-ok').addEventListener('click', async () => {
const reason = (document.getElementById('delreq-reason').value || '').trim();
if (!reason) { Toast.error('يجب إدخال سبب الحذف'); return; }
const { data, error } = await window.sb.rpc('admin_delete_evaluation_request', { p_session_token: cgToken(), p_weekly_status_id: statusId, p_reason: reason });
const r = Array.isArray(data) ? data[0] : data;
if (error || !r || !r.ok) { const m = (r && r.message) || (error && error.message) || 'تعذّر الحذف'; if (!handleSessionError(m)) Toast.error(m); return; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try { await SupabaseSync.refreshAfterWrite({tables:['notifications']}); } catch (_) {} }
Modal.close(); Toast.success('تم حذف الطلب وتسجيل السبب'); loadCgRequests();
});
}

// ---- شاشة المشرف: بانتظار الاعتماد ----
function renderCgPending() {
if (!(currentUser.role === 'supervisor' || currentUser.role === 'admin')) return '<div class="alert alert-danger">غير مصرح</div>';
return `<div class="page-header"><div><div class="page-title">✅ بانتظار الاعتماد — Creative Gene</div><div class="page-subtitle">تقييمات موظفيك المكتملة بانتظار اعتمادك واتخاذ الإجراء</div></div></div>
<div id="cgpend-list"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
async function loadCgPending() {
const host = document.getElementById('cgpend-list');
if (!host) return;
const { data, error } = await window.sb.rpc('list_workflow_requests', { p_session_token: cgToken(), p_state: 'pending_supervisor', p_search: null });
if (error) { if (!handleSessionError(error.message)) host.innerHTML = `<div class="alert alert-danger">${Utils.escape(error.message)}</div>`; return; }
const rows = data || [];
if (!rows.length) { host.innerHTML = '<div class="alert alert-info">لا توجد تقييمات بانتظار اعتمادك حالياً.</div>'; return; }
// TODO(م19-أسبوعي): pass_score_snapshot=NULL للتقييمات الأسبوعية (create_weekly_evaluation مؤجّل).
//   لا تضف ?? 85 هنا — قد يخفي bug تصنيف عتبة 90 لـ CG. سيُعالج في جلسة الأسبوعي.
const body = rows.map(r => `<tr>
<td>${Utils.escape(r.employee_name||'-')}</td><td>${periodRange(r)}</td>
<td>${r.percentage != null ? Utils.gradeBadge(r.percentage) + ' <strong>' + r.percentage + '%</strong>' : '—'}</td>
<td style="white-space:nowrap">
<button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${r.evaluation_id})">📄</button>
<button class="btn btn-sm btn-success" onclick="takeActionModal(${r.evaluation_id})">✅ مراجعة واعتماد</button>
<button class="btn btn-sm btn-secondary" onclick="openRequestDetails(${r.weekly_status_id},'${Utils.escape((r.employee_name||'').replace(/'/g,''))}','${r.workflow_state}')">🕓</button>
</td></tr>`).join('');
host.innerHTML = `<div class="card"><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>الفترة</th><th>الدرجة</th><th></th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}

// ---- مودال: سجل التغييرات (Audit) لطلب واحد ----
async function openRequestDetails(statusId, empName, state) {
Modal.show('🕓 سجل التغييرات', '<div id="wf-audit-body" style="min-height:60px">⏳ جارٍ التحميل…</div>', `<button class="btn btn-secondary" onclick="Modal.close()">إغلاق</button>`);
const { data, error } = await window.sb.rpc('get_workflow_audit', { p_session_token: cgToken(), p_weekly_status_id: statusId });
const body = document.getElementById('wf-audit-body');
if (!body) return;
if (error) { if (!handleSessionError(error.message)) body.innerHTML = `<div class="alert alert-danger">${Utils.escape(error.message)}</div>`; return; }
const rows = data || [];
let timeline;
if (!rows.length) timeline = '<div class="alert alert-info">لا توجد سجلات لهذا الطلب (قد يكون سابقاً لنظام التدقيق).</div>';
else timeline = rows.map(r => {
const who = r.actor_name || (r.actor_role === 'system' ? 'النظام (تلقائي)' : '—');
const roleTxt = r.actor_role ? ('(' + (Utils.roleLabel ? Utils.roleLabel(r.actor_role) : r.actor_role) + ')') : '';
return `<div style="display:flex;gap:12px;padding:10px 0;border-bottom:1px dashed var(--border)">
<div style="min-width:130px;font-size:11px;color:var(--muted)">${new Date(r.created_at).toLocaleString('ar-SA')}</div>
<div style="flex:1">
<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${wfBadge(r.from_state)}<span style="color:var(--muted)">→</span>${wfBadge(r.to_state)}</div>
<div style="font-size:12px;color:var(--muted);margin-top:4px">بواسطة <strong>${Utils.escape(who)}</strong> ${roleTxt}${r.notes ? ' — ' + Utils.escape(r.notes) : ''}</div>
</div></div>`;
}).join('');
body.innerHTML = `<div style="margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--border)"><strong>${Utils.escape(empName || '')}</strong> &nbsp; الحالة الحالية: ${wfBadge(state)}</div>${timeline}`;
}

function renderWeeklyView(ev) {
const emp = DB.getUser(ev.employee_id); const evr = DB.getUser(ev.evaluator_id);
const sc = ev.section_scores || {}; const detail = sc.kpi_detail || [];
const pct = (sc.percentage != null ? sc.percentage : ev.percentage);
const tasks = ev.tasks || [];
const tasksRows = tasks.map(t => `<tr><td>${Utils.escape(t.name||'—')}</td><td>${t.completion||0}</td><td>${t.timeliness||0}</td><td>${t.quality||0}</td><td><strong>${Math.round(((+t.completion||0)+(+t.timeliness||0)+(+t.quality||0))/3)}</strong></td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--muted)">لا مهام</td></tr>';
const kpiRows = detail.map(k => `<tr><td>${Utils.escape(k.name)}</td><td>${k.value}</td><td>${k.normalized}%</td></tr>`).join('') || '<tr><td colspan="3" style="text-align:center;color:var(--muted)">—</td></tr>';
return `<div class="page-header"><div><div class="page-title">📅 تقييم أسبوعي</div><div class="page-subtitle">${emp?Utils.escape(emp.full_name):''} — ${ev.week_start||''} ← ${ev.week_end||''}</div></div>${_evalBackBtn(ev)}</div>
<div class="card"><div class="card-body" style="display:flex;gap:32px;flex-wrap:wrap;align-items:center">
<div><div style="font-size:13px;color:var(--muted)">النتيجة الإجمالية</div><div style="font-size:34px;font-weight:800;color:var(--primary)">${pct}%</div>${Utils.gradeBadge(pct)}</div>
<div><div style="font-size:13px;color:var(--muted)">متوسط المهام</div><div style="font-size:24px;font-weight:700">${sc.tasks_avg!=null?sc.tasks_avg:'—'}</div></div>
<div><div style="font-size:13px;color:var(--muted)">متوسط المؤشرات</div><div style="font-size:24px;font-weight:700">${sc.kpis_avg!=null?sc.kpis_avg:'—'}</div></div>
<div><div style="font-size:13px;color:var(--muted)">المُقيِّم</div><div style="font-size:16px;font-weight:600">${evr?Utils.escape(evr.full_name):'—'}</div></div>
</div></div>
<div class="card"><div class="card-header"><div class="card-title">✅ المهام</div></div><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>المهمة</th><th>الإنجاز</th><th>الالتزام بالوقت</th><th>الجودة</th><th>المتوسط</th></tr></thead><tbody>${tasksRows}</tbody></table></div></div>
<div class="card"><div class="card-header"><div class="card-title">📊 مؤشرات الأداء</div></div><div class="card-body" style="padding:0;overflow-x:auto"><table class="table"><thead><tr><th>المؤشر</th><th>القيمة</th><th>النسبة المطبّعة</th></tr></thead><tbody>${kpiRows}</tbody></table></div></div>`;
}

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

// ============================================
// Reports
// ============================================
// موزّع تقارير بتبويبين منفصلين (محزم / Creative Gene) — فصل تام بـ department_id
// ★ PR#73: معرّف قسم التقارير — DRY (عزوة تعيد استخدام مسار محزم). أولوية: تبويب الهاب (reportTab) ثم قسم الصفحة (dept) وإلا محزم.
function _reportDeptId(){
  const t = currentParams.reportTab;
  if (t === 'azwa') return azwaDeptId();
  if (t === 'cg') return cgDeptId();
  if (t === 'mahzam') return mahzamDeptId();
  return currentParams.dept ? parseInt(currentParams.dept) : mahzamDeptId();
}
function renderReports() {
if (currentUser.role === 'employee') return '<div class="alert alert-danger">🚫 غير مصرح لك بعرض التقارير</div>';
const mId = mahzamDeptId(), cId = cgDeptId(), aId = azwaDeptId();
const isSup = currentUser.role === 'supervisor';
const supEmps = isSup ? DB.getUsers({ role:'employee' }).filter(e => e.supervisor_id === currentUser.id || e.supervisor_name === currentUser.full_name) : [];
const supDepts = new Set(supEmps.map(e => e.department_id));
let tabs = [];
if (!isSup) { tabs = [{k:'mahzam',l:'📊 تقارير محزم'},{k:'cg',l:'🎨 تقارير Creative Gene'}]; if (aId!=null) tabs.push({k:'azwa',l:'📊 تقارير عزوة'}); }
else { if (supDepts.has(mId)) tabs.push({k:'mahzam',l:'📊 تقارير محزم'}); if (supDepts.has(cId)) tabs.push({k:'cg',l:'🎨 تقارير Creative Gene'}); if (aId!=null && supDepts.has(aId)) tabs.push({k:'azwa',l:'📊 تقارير عزوة'}); }
if (!tabs.length) tabs = [{k:'mahzam',l:'📊 تقارير محزم'}];
let tab = currentParams.reportTab;
if (!tab || !tabs.some(t => t.k === tab)) {
tab = (isSup && supDepts.has(cId) && !supDepts.has(mId)) ? 'cg' : 'mahzam';
if (!tabs.some(t => t.k === tab)) tab = tabs[0].k;
}
window._reportTab = tab;
const tabBar = tabs.length > 1 ? `<div style="display:flex;gap:8px;margin-bottom:16px">${tabs.map(t => `<button class="btn ${tab===t.k?'btn-primary':'btn-secondary'}" onclick="navigate('reports',{reportTab:'${t.k}'})">${t.l}</button>`).join('')}</div>` : '';
return tabBar + (tab === 'cg' ? renderCgReports() : renderMahzamReports());
}

function renderMahzamReports() {
const period = currentParams.period || 'all'; // all, year, month, custom
const year = parseInt(currentParams.year) || new Date().getFullYear();
const month = currentParams.month || ''; // YYYY-MM
const filterSup = currentParams.sup || '';
const fromDate = currentParams.from || '';
const toDate = currentParams.to || '';

// حصر صارم بقسم محزم عبر department_id (لا الحقل النصّي القديم)
let employees = DB.getUsers({ role:'employee' }).filter(e => e.department_id === _reportDeptId());
if (currentUser.role === 'supervisor') {
employees = employees.filter(e => e.supervisor_name === currentUser.full_name || e.supervisor_id === currentUser.id);
}
if (filterSup) employees = employees.filter(e => (e.supervisor_name||'') === filterSup);
const empIdSet = new Set(employees.map(e => e.id));

// Filter evaluations by period + حصر بموظفي محزم فقط
let allEvals = evaluationSummaries().filter(ev => empIdSet.has(ev.employee_id));
if (period === 'year') {
allEvals = allEvals.filter(ev => new Date(ev.evaluation_date).getFullYear() === year);
} else if (period === 'month' && month) {
const [y, m] = month.split('-').map(Number);
allEvals = allEvals.filter(ev => { const d = new Date(ev.evaluation_date); return d.getFullYear()===y && d.getMonth()===m-1; });
} else if (period === 'custom' && fromDate && toDate) {
const f = new Date(fromDate), t = new Date(toDate);
allEvals = allEvals.filter(ev => { const d = new Date(ev.evaluation_date); return d >= f && d <= t; });
}

const empData = employees.map(e => {
const ue = allEvals.filter(ev => ev.employee_id === e.id);
const sumP = ue.reduce((s,x)=>s+x.percentage,0);
const high = ue.length ? Math.max(...ue.map(x=>x.percentage)) : 0;
const low = ue.length ? Math.min(...ue.map(x=>x.percentage)) : 0;
return {
id: e.id,
employee_number: e.employee_number || '-',
name: e.full_name,
job_title: e.job_title || '',
supervisor: e.supervisor_name || '-',
department: e.department || '-',
position: e.position || '-',
count: ue.length,
avg: ue.length ? Math.round(sumP/ue.length*10)/10 : 0,
high, low
};
}).filter(e => e.count > 0).sort((a,b) => b.avg - a.avg);

const totalEmps = employees.length;
const totalEvals = allEvals.length;
const overallAvg = empData.length ? Math.round(empData.reduce((s,e)=>s+e.avg,0)/empData.length*10)/10 : 0;
const excellent = empData.filter(e => e.avg >= 90).length;
const needFollow = empData.filter(e => e.avg <= 84).length;

// Period label
let periodLabel = 'كل البيانات';
if (period === 'year') periodLabel = `سنة ${year}`;
else if (period === 'month' && month) periodLabel = arabicMonthName(month);
else if (period === 'custom' && fromDate && toDate) periodLabel = `${Utils.formatDate(fromDate)} → ${Utils.formatDate(toDate)}`;

// Available year list
const allYears = new Set([new Date().getFullYear()]);
evaluationSummaries().forEach(ev => allYears.add(new Date(ev.evaluation_date).getFullYear()));
const yearOpts = Array.from(allYears).sort().reverse().map(y => `<option value="${y}" ${y===year?'selected':''}>${y}</option>`).join('');

// Supervisor list (محزم فقط)
const supSet = new Set();
DB.getUsers({role:'employee'}).filter(u => u.department_id === _reportDeptId()).forEach(u => { if (u.supervisor_name && u.supervisor_name !== '-') supSet.add(u.supervisor_name); });
const supOpts = Array.from(supSet).map(s => `<option value="${s}" ${s===filterSup?'selected':''}>${s}</option>`).join('');

// Month options
const monthSet = new Set();
evaluationSummaries().forEach(ev => { const d = new Date(ev.evaluation_date); monthSet.add(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`); });
const now2 = new Date();
monthSet.add(`${now2.getFullYear()}-${String(now2.getMonth()+1).padStart(2,'0')}`);
const monthOpts = Array.from(monthSet).sort().reverse().map(m => `<option value="${m}" ${m===month?'selected':''}>${arabicMonthName(m)}</option>`).join('');

const rows = empData.map((e, i) => `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:${i<3?(i===0?'#fbbf24':i===1?'#94a3b8':'#cd7f32'):'#e2e8f0'};color:white;font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(e.employee_number)}</strong></td>
<td><div style="display:flex;align-items:center;gap:10px"><div class="user-avatar">${Utils.getInitials(e.name)}</div>${Utils.escape(e.name)}</div></td>
<td>${e.job_title ? Utils.escape(e.job_title) : '<span style="color:var(--muted)">—</span>'}</td>
<td>${Utils.escape(e.supervisor)}</td>
<td style="text-align:center">${e.count}</td>
<td style="text-align:center"><strong>${e.avg}%</strong></td>
<td style="text-align:center;color:var(--success);font-weight:600">${e.high}%</td>
<td style="text-align:center;color:var(--danger);font-weight:600">${e.low}%</td>
<td>${Utils.gradeBadge(e.avg)}</td>
</tr>`).join('');

return `
<div class="page-header">
<div><div class="page-title">التقارير والإحصائيات</div><div class="page-subtitle">${periodLabel} - تحليل شامل لأداء فريق العمل</div></div>
<div style="display:flex;gap:8px">
<button class="btn btn-success" id="rep-export-xlsx">📊 تصدير Excel</button>
<button class="btn btn-danger" id="rep-export-pdf">📄 تصدير PDF</button>
</div>
</div>

<div class="card" style="margin-bottom:20px">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;align-items:end">
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">الفترة الزمنية</label>
<select class="form-control rep-filter" id="rep-period">
<option value="all" ${period==='all'?'selected':''}>كل البيانات</option>
<option value="year" ${period==='year'?'selected':''}>تقرير سنوي</option>
<option value="month" ${period==='month'?'selected':''}>تقرير شهري</option>
<option value="custom" ${period==='custom'?'selected':''}>فترة مخصصة</option>
</select>
</div>
<div class="form-group" style="margin:0;${period==='year'?'':'display:none'}" id="rep-year-wrap">
<label class="form-label" style="font-size:12px">السنة</label>
<select class="form-control rep-filter" id="rep-year">${yearOpts}</select>
</div>
<div class="form-group" style="margin:0;${period==='month'?'':'display:none'}" id="rep-month-wrap">
<label class="form-label" style="font-size:12px">الشهر</label>
<select class="form-control rep-filter" id="rep-month">${monthOpts}</select>
</div>
<div class="form-group" style="margin:0;${period==='custom'?'':'display:none'}" id="rep-from-wrap">
<label class="form-label" style="font-size:12px">من</label>
<input type="date" class="form-control rep-filter" id="rep-from" value="${fromDate}">
</div>
<div class="form-group" style="margin:0;${period==='custom'?'':'display:none'}" id="rep-to-wrap">
<label class="form-label" style="font-size:12px">إلى</label>
<input type="date" class="form-control rep-filter" id="rep-to" value="${toDate}">
</div>
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">المشرف</label>
<select class="form-control rep-filter" id="rep-sup">
<option value="">الكل</option>${supOpts}
</select>
</div>
<button class="btn btn-secondary" id="rep-clear" style="height:42px">🔄 إعادة تعيين</button>
</div>
</div>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👥</div><div class="stat-value" style="color:white">${totalEmps}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجمالي الموظفين</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📋</div><div class="stat-value" style="color:white">${totalEvals}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجمالي التقييمات</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⭐</div><div class="stat-value" style="color:white">${overallAvg}%</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">المتوسط العام</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🏆</div><div class="stat-value" style="color:white">${excellent}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مطابق أو متميز (≥90%)</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⚠️</div><div class="stat-value" style="color:white">${needFollow}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">يحتاجون متابعة</div></div>
</div>

<div class="grid grid-2">
<div class="card">
<div class="card-header"><div class="card-title">📊 مقارنة أداء الموظفين</div></div>
<div class="card-body"><div class="chart-container" style="height:380px"><canvas id="cmp-chart"></canvas></div></div>
</div>
<div class="card">
<div class="card-header"><div class="card-title">🎯 توزيع التقديرات</div></div>
<div class="card-body"><div class="chart-container" style="height:380px"><canvas id="dist-chart"></canvas></div></div>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">🏆 ترتيب الموظفين حسب الأداء</div></div>
<div style="overflow-x:auto">
<table class="table" id="rep-table">
<thead><tr><th>الترتيب</th><th>الرقم الوظيفي</th><th>الموظف</th><th>المسمى الوظيفي</th><th>المشرف</th><th style="text-align:center">عدد التقييمات</th><th style="text-align:center">المتوسط</th><th style="text-align:center">أعلى</th><th style="text-align:center">أدنى</th><th>التقدير</th></tr></thead>
<tbody>${rows || '<tr><td colspan="10" style="text-align:center;padding:20px">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>
</div>`;
}

function renderReportsCharts() {
if (window._reportTab === 'cg') return; // تبويب CG له عرضه الخاص بلا رسوم محزم
const employees = DB.getUsers({ role:'employee' }).filter(e => e.department_id === _reportDeptId());
const empData = employees.map(e => {
const ue = evaluationSummaries().filter(ev => ev.employee_id === e.id);
return {
name: e.full_name,
avg: ue.length ? Math.round(ue.reduce((s,x)=>s+x.percentage,0)/ue.length*10)/10 : 0,
count: ue.length
};
}).filter(e => e.count > 0).sort((a,b) => b.avg - a.avg);

const c = document.getElementById('cmp-chart');
if (c && empData.length) charts.push(new Chart(c, {
type:'bar',
data:{
labels: empData.map(e=>e.name),
datasets:[{ label:'متوسط الأداء %', data: empData.map(e=>e.avg), backgroundColor: empData.map(e => miyarGrade(e.avg).color), borderRadius:6 }]
},
options:{ responsive:true, maintainAspectRatio:false, indexAxis:'y', plugins:{legend:{display:false}}, scales:{ x:{ beginAtZero:true, max:100 } } }
}));

// Distribution chart
const buckets = miyarCounts(empData.map(e=>e.avg));
const d = document.getElementById('dist-chart');
if (d) charts.push(new Chart(d, {
type:'doughnut',
data:{
labels:MIYAR_GRADES.map(g=>g.label),
datasets:[{ data:MIYAR_GRADES.map(g=>buckets[g.key]), backgroundColor:MIYAR_GRADES.map(g=>g.color) }]
},
options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{position:'bottom'}} }
}));
}

// ============================================
// تصدير التقارير - Excel & PDF
// ============================================
function exportReportsXLSX() {
if (window._reportTab === 'cg') return exportCgReportsXLSX();
const employees = DB.getUsers({ role:'employee' }).filter(e => e.department_id === _reportDeptId());
const allEvals = evaluationSummaries();
const data = employees.map(e => {
const ue = allEvals.filter(ev => ev.employee_id === e.id);
const avg = ue.length ? Math.round(ue.reduce((s,x)=>s+x.percentage,0)/ue.length*10)/10 : 0;
const high = ue.length ? Math.max(...ue.map(x=>x.percentage)) : 0;
const low = ue.length ? Math.min(...ue.map(x=>x.percentage)) : 0;
return {
'الرقم الوظيفي': e.employee_number || '-',
'اسم الموظف': e.full_name,
'المسمى الوظيفي': e.job_title || '-',
'اسم المشرف': e.supervisor_name || '-',
'عدد التقييمات': ue.length,
'المتوسط %': avg,
'أعلى نتيجة %': high,
'أدنى نتيجة %': low,
'التقدير': ue.length ? (Utils.gradeLabel(avg)) : '-'
};
}).filter(r => r['عدد التقييمات'] > 0).sort((a,b) => b['المتوسط %'] - a['المتوسط %']);
if (!data.length) { Toast.error('لا توجد بيانات للتصدير'); return; }
const ws = XLSX.utils.json_to_sheet(data);
ws['!cols'] = [{wch:15},{wch:25},{wch:20},{wch:20},{wch:14},{wch:12},{wch:12},{wch:12},{wch:14}];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'تقرير الأداء');
XLSX.writeFile(wb, `تقرير_الأداء_${new Date().toISOString().slice(0,10)}.xlsx`);
Toast.success('تم تصدير ملف Excel');
}

async function exportReportsPDF() {
if (window._reportTab === 'cg') return exportCgReportsPDF();
const employees = DB.getUsers({ role:'employee' }).filter(e => e.department_id === _reportDeptId());
const allEvals = evaluationSummaries();
const empData = employees.map(e => {
const ue = allEvals.filter(ev => ev.employee_id === e.id);
const avg = ue.length ? Math.round(ue.reduce((s,x)=>s+x.percentage,0)/ue.length*10)/10 : 0;
const high = ue.length ? Math.max(...ue.map(x=>x.percentage)) : 0;
const low = ue.length ? Math.min(...ue.map(x=>x.percentage)) : 0;
return { employee_number:e.employee_number||'-', name:e.full_name, job_title:e.job_title||'-', supervisor:e.supervisor_name||'-', count:ue.length, avg, high, low };
}).filter(e => e.count>0).sort((a,b) => b.avg - a.avg);
if (!empData.length) { Toast.error('لا توجد بيانات للتصدير'); return; }
const overallAvg = Math.round(empData.reduce((s,e)=>s+e.avg,0)/empData.length*10)/10;
const rows = empData.map((e,i) => `<tr><td>${i+1}</td><td>${Utils.escape(e.employee_number)}</td><td>${Utils.escape(e.name)}</td><td>${Utils.escape(e.job_title)}</td><td>${Utils.escape(e.supervisor)}</td><td style="text-align:center">${e.count}</td><td style="text-align:center"><strong>${e.avg}%</strong></td><td style="text-align:center;color:#059669">${e.high}%</td><td style="text-align:center;color:#dc2626">${e.low}%</td><td>${Utils.gradeLabel(e.avg)}</td></tr>`).join('');
const html = `<div style="padding:30px;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;background:white">${buildPDFHeader('تقرير الأداء الشامل', 'تحليل أداء فريق العمل', '#1D5BD8')}<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:20px"><div style="background:#dbeafe;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#1D5BD8">${empData.length}</div><div style="color:#64748b;font-size:12px">موظف تم تقييمه</div></div><div style="background:#d1fae5;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#059669">${overallAvg}%</div><div style="color:#64748b;font-size:12px">المتوسط العام</div></div><div style="background:#fef3c7;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#d97706">${empData.filter(e=>e.avg>=90).length}</div><div style="color:#64748b;font-size:12px">مطابق أو متميز</div></div></div><table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr style="background:#1D5BD8;color:white"><th style="padding:8px;border:1px solid #0E1A33">#</th><th style="padding:8px;border:1px solid #0E1A33">الرقم الوظيفي</th><th style="padding:8px;border:1px solid #0E1A33">الموظف</th><th style="padding:8px;border:1px solid #0E1A33">المسمى الوظيفي</th><th style="padding:8px;border:1px solid #0E1A33">المشرف</th><th style="padding:8px;border:1px solid #0E1A33">التقييمات</th><th style="padding:8px;border:1px solid #0E1A33">المتوسط</th><th style="padding:8px;border:1px solid #0E1A33">أعلى</th><th style="padding:8px;border:1px solid #0E1A33">أدنى</th><th style="padding:8px;border:1px solid #0E1A33">التقدير</th></tr></thead><tbody style="background:white">${rows.replace(/<td/g,'<td style="padding:6px;border:1px solid #cbd5e1"').replace(/style="text-align:center"/g,'style="text-align:center;padding:6px;border:1px solid #cbd5e1"').replace(/style="text-align:center;color:#059669"/g,'style="text-align:center;color:#059669;padding:6px;border:1px solid #cbd5e1"').replace(/style="text-align:center;color:#dc2626"/g,'style="text-align:center;color:#dc2626;padding:6px;border:1px solid #cbd5e1"')}</tbody></table></div>`;
await htmlToPDF(html, `تقرير_الأداء_${new Date().toISOString().slice(0,10)}.pdf`);
}

// ============================================
// تقارير Creative Gene (منفصلة تماماً بـ department_id)
// ============================================
function renderCgReports() {
const period = currentParams.period||'all', month = currentParams.month||'', fromDate = currentParams.from||'', toDate = currentParams.to||'', empF = currentParams.emp||'';
let cgEmps = DB.getUsers({ role:'employee' }).filter(e => e.department_id === cgDeptId());
if (currentUser.role === 'supervisor') cgEmps = cgEmps.filter(e => e.supervisor_id === currentUser.id || e.supervisor_name === currentUser.full_name);
const empOpts = cgEmps.map(e => `<option value="${e.id}" ${String(e.id)===String(empF)?'selected':''}>${Utils.escape(e.full_name)}</option>`).join('');
const monthSet = new Set();
(DB.data.evaluations||[]).filter(e => e.template_type==='pdf_based_weekly').forEach(e => { if (e.week_start) { const d=new Date(e.week_start); monthSet.add(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`); } });
const monthOpts = Array.from(monthSet).sort().reverse().map(m => `<option value="${m}" ${m===month?'selected':''}>${arabicMonthName(m)}</option>`).join('');
return `
<div class="page-header"><div><div class="page-title">🎨 تقارير Creative Gene</div><div class="page-subtitle">التقييمات الأسبوعية بالملفات</div></div>
<div style="display:flex;gap:8px"><button class="btn btn-success" id="rep-export-xlsx">📊 تصدير Excel</button><button class="btn btn-danger" id="rep-export-pdf">📄 تصدير PDF</button></div></div>
<div class="card" style="margin-bottom:20px"><div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;align-items:end">
<div class="form-group" style="margin:0"><label class="form-label" style="font-size:12px">الفترة</label><select class="form-control rep-filter" id="rep-period"><option value="all" ${period==='all'?'selected':''}>كل البيانات</option><option value="month" ${period==='month'?'selected':''}>شهر</option><option value="custom" ${period==='custom'?'selected':''}>فترة مخصصة</option></select></div>
<div class="form-group" style="margin:0;${period==='month'?'':'display:none'}" id="rep-month-wrap"><label class="form-label" style="font-size:12px">الشهر</label><select class="form-control rep-filter" id="rep-month">${monthOpts}</select></div>
<div class="form-group" style="margin:0;${period==='custom'?'':'display:none'}" id="rep-from-wrap"><label class="form-label" style="font-size:12px">من</label><input type="date" class="form-control rep-filter" id="rep-from" value="${fromDate}"></div>
<div class="form-group" style="margin:0;${period==='custom'?'':'display:none'}" id="rep-to-wrap"><label class="form-label" style="font-size:12px">إلى</label><input type="date" class="form-control rep-filter" id="rep-to" value="${toDate}"></div>
<div class="form-group" style="margin:0"><label class="form-label" style="font-size:12px">الموظف</label><select class="form-control rep-filter" id="rep-emp"><option value="">الكل</option>${empOpts}</select></div>
<button class="btn btn-secondary" id="rep-clear" style="height:42px">🔄 إعادة تعيين</button>
</div></div></div>
<div id="cg-reports-body"><div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div></div>`;
}
// Fetch through the actual server page size; an empty page marks completion.
async function cgReadPages(table, configure = q => q) {
const rows = []; let offset = 0;
for (;;) {
const { data, error } = await configure(window.secureRead(table).select('*')).order('id', { ascending:true }).range(offset, offset + 499);
if (error) throw error;
if (!Array.isArray(data)) throw new Error('استجابة غير مكتملة');
if (!data.length) return rows;
rows.push(...data); offset += data.length;
}
}
async function cgReadByIds(table, column, ids) {
const rows = [], unique = [...new Set(ids)];
for (let i=0; i<unique.length; i+=500) rows.push(...await cgReadPages(table, q => q.in(column, unique.slice(i,i+500))));
return rows;
}
function cgInReportPeriod(value, params) {
const day = String(value || '').slice(0,10);
if (!params.period || params.period === 'all') return true;
if (!day) return false;
if (params.period === 'month') return !params.month || day.slice(0,7) === params.month;
return (!params.from || day >= params.from) && (!params.to || day <= params.to);
}
function cgReportCriteria(evals) {
const columns = new Map();
evals.forEach(e => (e.template_snapshot?.criteria || []).forEach(c => {
const key = JSON.stringify([usedTemplateLabel(e), String(c.id), c.name, c.weight]);
if (!columns.has(key)) columns.set(key, { key, id:c.id, name:`${usedTemplateLabel(e)} — ${c.name} (${c.weight})` });
}));
return [...columns.values()];
}
function cgReportScore(e, column) {
const matching = (e.template_snapshot?.criteria || []).some(c => JSON.stringify([usedTemplateLabel(e), String(c.id), c.name, c.weight]) === column.key);
return matching ? (e.section_scores || e.items || {})[column.id] : null;
}
async function loadCgReports() {
const host = document.getElementById('cg-reports-body'); if (!host) return;
const request = (window._cgReportRequest || 0) + 1; window._cgReportRequest = request;
window._cgReportData = [];
const params = { ...currentParams };
if (params.period === 'month' && !params.month) params.month = document.getElementById('rep-month')?.value || new Date().toISOString().slice(0,7);
const buttons = ['rep-export-xlsx','rep-export-pdf'].map(id => document.getElementById(id)).filter(Boolean);
buttons.forEach(b => b.disabled = true);
host.innerHTML = '<div class="alert alert-info">جارٍ تحميل التقرير كاملًا…</div>';
try {
await loadDepartments();
if (params.from && params.to && params.from > params.to) throw new Error('تاريخ البداية يجب أن يسبق تاريخ النهاية');
const empF = params.emp ? Number(params.emp) : null;
const cgEmpIds = DB.getUsers({ role:'employee' }).filter(e => e.department_id === cgDeptId() && (!empF || e.id === empF) && (currentUser.role !== 'supervisor' || e.supervisor_id === currentUser.id)).map(e => e.id);
const employeeIds = new Set(cgEmpIds);
const allEvals = DB.data.evaluations.filter(e => employeeIds.has(e.employee_id));
const evals = allEvals.filter(e => e.template_type === 'pdf_based_weekly' && cgInReportPeriod(e.week_start || e.evaluation_date,params)).sort((a,b) => String(b.week_start||'').localeCompare(String(a.week_start||'')));
const criteria = cgReportCriteria(evals);
const evalIds = evals.map(e => e.id);
const [objs, acts, uploadsRows] = await Promise.all([
cgReadByIds('creative_gene_objections','evaluation_id',evalIds),
cgReadByIds('creative_gene_actions','evaluation_id',evalIds),
cgReadByIds('creative_gene_weekly_status','employee_id',cgEmpIds)
]);
if (window._cgReportRequest !== request || document.getElementById('cg-reports-body') !== host) return;
const objMap = {}, actMap = {};
objs.forEach(o => objMap[o.evaluation_id] = o);
acts.filter(a => a.supervisor_id != null && a.superseded_at == null).forEach(a => actMap[a.evaluation_id] = a);
// All report dates refer to the evaluation/upload week, not the time of review.
const uploads = uploadsRows.filter(s => s.pdf_file_path && cgInReportPeriod(s.week_start,params)).length;
const openObj = objs.filter(o => o.status === 'pending').length;
const evalCount = evals.length;
const avg = evalCount ? Math.round(evals.reduce((s,e)=> s+(+e.percentage||0), 0)/evalCount*10)/10 : 0;
const actionsCount = Object.keys(actMap).length;
const objLabel = (o) => o ? (o.status==='accepted'?'مقبول':(o.status==='rejected'?'مرفوض':'قيد المراجعة')) : '—';
const exportRows = [];
const rowsHtml = evals.map(e => { const emp=DB.getUser(e.employee_id); const scores=e.section_scores||e.items||{}; const o=objMap[e.id], a=actMap[e.id];
const critCells = criteria.map(c => { const value=cgReportScore(e,c); return `<td style="text-align:center">${value!=null?Utils.escape(String(value)):'—'}</td>`; }).join('');
const tplLabel = usedTemplateLabel(e);
const row = { 'الموظف': emp?emp.full_name:'-', 'المسمى الوظيفي': (emp&&emp.job_title)?emp.job_title:'-', 'الأسبوع': (e.week_start||'')+' - '+(e.week_end||''), 'النموذج المُستخدم': tplLabel };
criteria.forEach(c => { const value=cgReportScore(e,c); row[c.name] = value!=null?value:''; });
row['الدرجة الكلية'] = e.percentage; row['الملاحظات'] = e.evaluation_notes||''; row['الاعتراض'] = objLabel(o); row['الإجراء'] = a ? actionTypeLabel(a.action_type).replace(/[^؀-ۿ ]/g,'').trim() : '—';
exportRows.push(row);
return `<tr><td>${emp?Utils.escape(emp.full_name):'-'}</td><td>${jobTitleCell(emp)}</td><td>${e.week_start||''} ← ${e.week_end||''}</td><td style="font-size:12px;color:var(--muted)">${Utils.escape(tplLabel)}</td><td><button class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${e.id})">📄 فتح</button></td>${critCells}<td style="text-align:center"><strong>${e.percentage} / 100</strong></td><td>${e.evaluation_notes?Utils.escape(e.evaluation_notes):'—'}</td><td>${objLabel(o)}</td><td>${a?actionTypeLabel(a.action_type):'—'}</td></tr>`;
}).join('');
window._cgReportData = exportRows;
const critHeaders = criteria.map(c => `<th style="text-align:center">${Utils.escape(c.name)}</th>`).join('');
host.innerHTML = `
<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#a855f7,#1D5BD8);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📎</div><div class="stat-value" style="color:white">${uploads}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">ملفات مرفوعة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📋</div><div class="stat-value" style="color:white">${evalCount}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">تقييمات</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⭐</div><div class="stat-value" style="color:white">${avg}%</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">متوسط الدرجة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⚖️</div><div class="stat-value" style="color:white">${openObj}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">اعتراضات مفتوحة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🎯</div><div class="stat-value" style="color:white">${actionsCount}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجراءات متخذة</div></div>
</div>
<div class="card" style="margin-top:20px"><div class="card-header"><div class="card-title">📄 التقييمات الأسبوعية</div></div>
<div style="overflow-x:auto"><table class="table"><thead><tr><th>الموظف</th><th>المسمى الوظيفي</th><th>الأسبوع</th><th>النموذج المُستخدم</th><th>PDF</th>${critHeaders}<th>الدرجة الكلية</th><th>الملاحظات</th><th>الاعتراض</th><th>الإجراء</th></tr></thead>
<tbody>${rowsHtml || `<tr><td colspan="${9+criteria.length}" style="text-align:center;padding:20px;color:var(--muted)">لا توجد بيانات</td></tr>`}</tbody></table></div></div>`;
buttons.forEach(b => b.disabled = false);
} catch(error) {
if (window._cgReportRequest !== request || document.getElementById('cg-reports-body') !== host) return;
window._cgReportData = [];
host.innerHTML = '<div class="alert alert-danger">تعذّر تحميل التقرير كاملًا. أعد اختيار الفلتر للمحاولة؛ التصدير متوقف لتجنب بيانات ناقصة.</div>';
}
}
function exportCgReportsXLSX() {
const data = window._cgReportData || [];
if (!data.length) { Toast.error('لا توجد بيانات للتصدير'); return; }
const ws = XLSX.utils.json_to_sheet(data);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'تقرير Creative Gene');
XLSX.writeFile(wb, `تقرير_Creative_Gene_${new Date().toISOString().slice(0,10)}.xlsx`);
Toast.success('تم تصدير ملف Excel');
}
async function exportCgReportsPDF() {
const data = window._cgReportData || [];
if (!data.length) { Toast.error('لا توجد بيانات للتصدير'); return; }
const cols = Object.keys(data[0]);
const head = cols.map(c => `<th style="padding:6px;border:1px solid #cbd5e1;background:#1D5BD8;color:white">${Utils.escape(c)}</th>`).join('');
const body = data.map(r => `<tr>${cols.map(c => `<td style="padding:5px;border:1px solid #cbd5e1;text-align:center">${Utils.escape(r[c]!=null?String(r[c]):'')}</td>`).join('')}</tr>`).join('');
const html = `<div style="padding:24px;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;background:white">${buildPDFHeader('تقرير Creative Gene','التقييمات الأسبوعية بالملفات','#1D5BD8')}<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
await htmlToPDF(html, `تقرير_Creative_Gene_${new Date().toISOString().slice(0,10)}.pdf`);
}

// ============================================
// Monthly Report - التقرير الشهري
// ============================================
function getMonthOptions() {
const months = new Set();
evaluationSummaries().forEach(ev => {
const d = new Date(ev.evaluation_date);
months.add(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);
});
const now = new Date();
months.add(`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`);
return Array.from(months).sort().reverse();
}

function getMonthlyData(monthKey, deptId) {
const [y, m] = monthKey.split('-').map(Number);
let employees = DB.getUsers({ role:'employee' });
if (deptId) employees = employees.filter(e => e.department_id === deptId);
if (currentUser.role === 'supervisor') employees = employees.filter(e => e.supervisor_id === currentUser.id || e.supervisor_name === currentUser.full_name);
return employees.map(e => {
const evs = evaluationSummaries().filter(ev => {
if (ev.employee_id !== e.id) return false;
const d = new Date(ev.evaluation_date);
return d.getFullYear() === y && d.getMonth() === m - 1;
});
const avg = evs.length ? Math.round(evs.reduce((s,x)=>s+x.percentage,0)/evs.length*10)/10 : 0;
const high = evs.length ? Math.max(...evs.map(x=>x.percentage)) : 0;
const low = evs.length ? Math.min(...evs.map(x=>x.percentage)) : 0;
return {
id: e.id,
employee_number: e.employee_number || '-',
name: e.full_name,
position: e.position || '-',
job_title: e.job_title || '',
supervisor: e.supervisor_name || '-',
department: e.department || '-',
count: evs.length,
avg, high, low
};
});
}

function arabicMonthName(monthKey) {
const [y, m] = monthKey.split('-').map(Number);
const names = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
return `${names[m-1]} ${y}`;
}

// التقييم العام: متوسط نتائج جميع الموظفين المقيمين خلال الشهر
function getOverallEval(monthlyData) {
const evaluated = monthlyData.filter(d => d.count > 0);
const finalAvg = evaluated.length ? Math.round(evaluated.reduce((s,d)=>s+d.avg,0)/evaluated.length*10)/10 : 0;
const totalEvals = evaluated.reduce((s,d) => s+d.count, 0);
const distribution = miyarCounts(evaluated.map(d=>d.avg));
const byDept = {};
evaluated.forEach(d => {
const dept = d.department || 'بدون قسم';
if (!byDept[dept]) byDept[dept] = { count:0, totalAvg:0 };
byDept[dept].count++;
byDept[dept].totalAvg += d.avg;
});
const deptSummary = Object.entries(byDept).map(([dept, x]) => ({
dept, count: x.count, avg: Math.round(x.totalAvg/x.count*10)/10
})).sort((a,b) => b.avg - a.avg);
return { employees: evaluated, finalAvg, totalEvals, distribution, deptSummary };
}

function renderMonthlyReport() {
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'monthly-report') navigate('monthly-report', currentParams); });
const deptId = currentParams.dept ? parseInt(currentParams.dept) : null;
const deptObj = deptId ? (window._departments||[]).find(d => d.id === deptId) : null;
const months = getMonthOptions();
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

function renderMonthlyReportCharts() { /* placeholder */ }

function exportMonthlyReportXLSX() {
const now = new Date();
const monthKey = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
const data = getMonthlyData(monthKey, currentParams.dept ? parseInt(currentParams.dept) : null);
const rows = data.map(d => ({
'الرقم الوظيفي': d.employee_number,
'اسم الموظف': d.name,
'المسمى الوظيفي': d.job_title || '-',
'المسمى الوظيفي': d.position,
'اسم المشرف': d.supervisor,
'عدد التقييمات': d.count,
'المتوسط الشهري %': d.count?d.avg:'-',
'أعلى نتيجة %': d.count?d.high:'-',
'أدنى نتيجة %': d.count?d.low:'-',
'التقدير': d.count?(Utils.gradeLabel(d.avg)):'لم يقيّم'
}));
const ws = XLSX.utils.json_to_sheet(rows);
ws['!cols'] = [{wch:15},{wch:25},{wch:20},{wch:20},{wch:14},{wch:14},{wch:12},{wch:12},{wch:14}];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, arabicMonthName(monthKey));
XLSX.writeFile(wb, `التقرير_الشهري_${monthKey}.xlsx`);
Toast.success('تم تصدير ملف Excel');
}

async function exportMonthlyReportPDF() {
const now = new Date();
const monthKey = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
const data = getMonthlyData(monthKey, currentParams.dept ? parseInt(currentParams.dept) : null);
const withEvals = data.filter(d => d.count>0);
const avg = withEvals.length ? Math.round(withEvals.reduce((s,d)=>s+d.avg,0)/withEvals.length*10)/10 : 0;
const totalEvals = data.reduce((s,d) => s+d.count, 0);

const trows = data.map(d => `<tr><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${Utils.escape(d.employee_number)}</td><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(d.name)}</td><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(d.position)}</td><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(d.supervisor)}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${d.count}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center"><strong>${d.count?d.avg+'%':'-'}</strong></td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center;color:#059669">${d.count?d.high+'%':'-'}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center;color:#dc2626">${d.count?d.low+'%':'-'}</td><td style="padding:6px;border:1px solid #cbd5e1">${d.count?(Utils.gradeLabel(d.avg)):'لم يقيّم'}</td></tr>`).join('');

const html = `<div style="padding:30px;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;background:white">${buildPDFHeader('التقرير الشهري للأداء', arabicMonthName(monthKey), '#1D5BD8')}<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:20px"><div style="background:#dbeafe;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#1D5BD8">${data.length}</div><div style="color:#64748b;font-size:12px">إجمالي الموظفين</div></div><div style="background:#cffafe;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#0891b2">${totalEvals}</div><div style="color:#64748b;font-size:12px">تقييمات الشهر</div></div><div style="background:#d1fae5;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#059669">${avg}%</div><div style="color:#64748b;font-size:12px">المتوسط العام</div></div></div><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="background:#1D5BD8;color:white"><th style="padding:8px;border:1px solid #0E1A33">الرقم الوظيفي</th><th style="padding:8px;border:1px solid #0E1A33">الموظف</th><th style="padding:8px;border:1px solid #0E1A33">المسمى</th><th style="padding:8px;border:1px solid #0E1A33">المشرف</th><th style="padding:8px;border:1px solid #0E1A33">التقييمات</th><th style="padding:8px;border:1px solid #0E1A33">المتوسط</th><th style="padding:8px;border:1px solid #0E1A33">أعلى</th><th style="padding:8px;border:1px solid #0E1A33">أدنى</th><th style="padding:8px;border:1px solid #0E1A33">التقدير</th></tr></thead><tbody style="background:white">${trows}</tbody></table></div>`;
await htmlToPDF(html, `التقرير_الشهري_${monthKey}.pdf`);
}

// ============================================
// Actions Report - تقرير الإجراءات المتخذة
// ============================================
function getActionsReportData() {
const employees = DB.getUsers({ role:'employee' }).filter(e => e.department_id === _reportDeptId());
const _empIds = new Set(employees.map(e => e.id));
const evals = evaluationSummaries().filter(x => _empIds.has(x.employee_id));

// 1. عدد الملاحظات لكل موظف (يتم استثناء "لا يوجد ملاحظات")
const perEmployee = employees.map(e => {
const ev = evals.filter(x => x.employee_id === e.id && (x.observed_issue || x.call_type) && !isPositiveObservation(x));
const obsTypes = {};
const acts = {};
ev.forEach(x => {
const key = x.observed_issue === 'أخرى' ? (x.observed_issue_other || 'أخرى') : (x.observed_issue || x.call_type || '-');
obsTypes[key] = (obsTypes[key]||0)+1;
const a = x.action_taken === 'أخرى' ? (x.action_taken_other || 'أخرى') : (x.action_taken || 'لم يحدد');
acts[a] = (acts[a]||0)+1;
});
return {
id: e.id,
employee_number: e.employee_number || '-',
name: e.full_name,
supervisor: e.supervisor_name || '-',
position: e.position || '-',
total: ev.length,
top_obs: Object.entries(obsTypes).sort((a,b)=>b[1]-a[1])[0],
top_act: Object.entries(acts).sort((a,b)=>b[1]-a[1])[0]
};
}).filter(r => r.total > 0).sort((a,b) => b.total - a.total);

// 2. أكثر الملاحظات تكراراً (يتم استثناء "لا يوجد ملاحظات")
const obsCounts = {};
evals.forEach(e => {
if (isPositiveObservation(e)) return;
const k = e.observed_issue === 'أخرى' ? (e.observed_issue_other || 'أخرى') : (e.observed_issue || e.call_type);
if (k) obsCounts[k] = (obsCounts[k]||0)+1;
});
const topObservations = Object.entries(obsCounts).sort((a,b)=>b[1]-a[1]);

// 3. الإجراءات حسب نوع الملاحظة
const actionsByObs = {};
evals.forEach(e => {
if (isPositiveObservation(e)) return;
const k = e.observed_issue === 'أخرى' ? (e.observed_issue_other || 'أخرى') : (e.observed_issue || e.call_type);
const a = e.action_taken === 'أخرى' ? (e.action_taken_other || 'أخرى') : (e.action_taken || 'لم يحدد');
if (!k || !a) return;
if (!actionsByObs[k]) actionsByObs[k] = {};
actionsByObs[k][a] = (actionsByObs[k][a]||0)+1;
});

// 4. نسبة التحسن بعد الإجراء (لكل موظف اتخذ بحقه إجراء)
const improvements = [];
employees.forEach(e => {
const sorted = evals.filter(x => x.employee_id === e.id).sort((a,b)=>new Date(a.evaluation_date)-new Date(b.evaluation_date));
for (let i = 0; i < sorted.length - 1; i++) {
const before = sorted[i];
const after = sorted[i+1];
if (before.action_taken && before.action_taken !== 'لا يوجد إجراء') {
const change = after.percentage - before.percentage;
improvements.push({
employee_id: e.id,
employee_name: e.full_name,
action: before.action_taken === 'أخرى' ? (before.action_taken_other || 'أخرى') : before.action_taken,
before_pct: before.percentage,
after_pct: after.percentage,
change,
before_date: before.evaluation_date,
after_date: after.evaluation_date
});
}
}
});

// تجميع التحسن حسب نوع الإجراء
const improvementByAction = {};
improvements.forEach(im => {
if (!improvementByAction[im.action]) improvementByAction[im.action] = { count:0, totalChange:0, improved:0, worsened:0 };
improvementByAction[im.action].count++;
improvementByAction[im.action].totalChange += im.change;
if (im.change > 0) improvementByAction[im.action].improved++;
else if (im.change < 0) improvementByAction[im.action].worsened++;
});
Object.keys(improvementByAction).forEach(a => {
const x = improvementByAction[a];
x.avgChange = Math.round((x.totalChange/x.count)*10)/10;
x.improvementRate = Math.round((x.improved/x.count)*100);
});

// ★ Bug#112: أعِد evals المحصورة بالقسم (_reportDeptId) ليستخدمها العرض/الرسوم بدل evaluationSummaries() العام
return { perEmployee, topObservations, actionsByObs, improvements, improvementByAction, evals };
}

function renderActionsReport() {
const data = getActionsReportData();

// Employee rows
const empRows = data.perEmployee.map(e => `<tr>
<td><strong>${Utils.escape(e.employee_number)}</strong></td>
<td><div style="display:flex;align-items:center;gap:8px"><div class="user-avatar">${Utils.getInitials(e.name)}</div>${Utils.escape(e.name)}</div></td>
<td>${Utils.escape(e.supervisor)}</td>
<td style="text-align:center"><strong>${e.total}</strong></td>
<td>${e.top_obs ? Utils.escape(e.top_obs[0]) + ' <span class="badge badge-info">'+e.top_obs[1]+'</span>' : '-'}</td>
<td>${e.top_act ? Utils.escape(e.top_act[0]) + ' <span class="badge badge-warning">'+e.top_act[1]+'</span>' : '-'}</td>
</tr>`).join('');

// Top observations rows
const obsRows = data.topObservations.map(([obs, count], i) => {
const actions = data.actionsByObs[obs] || {};
const actionsHTML = Object.entries(actions).sort((a,b)=>b[1]-a[1]).map(([a, n]) => `<span class="badge badge-warning" style="margin:2px">${Utils.escape(a)}: ${n}</span>`).join('');
return `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:${i===0?'#fbbf24':i===1?'#94a3b8':i===2?'#cd7f32':'#e2e8f0'};color:white;font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(obs)}</strong></td>
<td style="text-align:center"><span class="badge badge-info" style="font-size:14px;padding:6px 12px">${count}</span></td>
<td>${actionsHTML || '-'}</td>
</tr>`;
}).join('');

// Improvement table
const impRows = Object.entries(data.improvementByAction).sort((a,b)=>b[1].improvementRate-a[1].improvementRate).map(([action, m]) => `<tr>
<td><strong>${Utils.escape(action)}</strong></td>
<td style="text-align:center">${m.count}</td>
<td style="text-align:center;color:var(--success);font-weight:700">${m.improved}</td>
<td style="text-align:center;color:var(--danger);font-weight:700">${m.worsened}</td>
<td style="text-align:center"><strong style="color:${m.avgChange>=0?'var(--success)':'var(--danger)'}">${m.avgChange>=0?'+':''}${m.avgChange}%</strong></td>
<td style="text-align:center">
<div style="display:flex;align-items:center;gap:8px;justify-content:center">
<div style="width:80px;background:#e2e8f0;border-radius:4px;height:8px;overflow:hidden">
<div style="width:${m.improvementRate}%;height:100%;background:${m.improvementRate>=70?'var(--success)':m.improvementRate>=40?'var(--warning)':'var(--danger)'}"></div>
</div>
<strong>${m.improvementRate}%</strong>
</div>
</td>
</tr>`).join('');

// ★ Bug#112: بطاقات الإحصاء تُحصر بقسم الصفحة (data.evals) — كانت تقرأ evaluationSummaries() العام فتُظهر أرقام محزم داخل عزوة
const totalEvals = data.evals.length;
const totalWithAction = data.evals.filter(e => e.action_taken && e.action_taken !== 'لا يوجد إجراء').length;
const totalObs = data.topObservations.reduce((s,[,n]) => s+n, 0);
const improved = data.improvements.filter(im => im.change > 0).length;
const overallImpRate = data.improvements.length ? Math.round((improved/data.improvements.length)*100) : 0;

return `
<div class="page-header">
<div><div class="page-title">⚖️ تقرير الإجراءات المتخذة</div><div class="page-subtitle">تحليل الملاحظات المرصودة والإجراءات ونسبة التحسن</div></div>
<div style="display:flex;gap:8px">
<button class="btn btn-success" id="ar-export-xlsx">📊 تصدير Excel</button>
<button class="btn btn-danger" id="ar-export-pdf">📄 تصدير PDF</button>
</div>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📋</div><div class="stat-value" style="color:white">${totalEvals}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجمالي التقييمات</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🔍</div><div class="stat-value" style="color:white">${totalObs}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">ملاحظات مرصودة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⚖️</div><div class="stat-value" style="color:white">${totalWithAction}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجراءات متخذة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📈</div><div class="stat-value" style="color:white">${overallImpRate}%</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">نسبة التحسن العامة</div></div>
</div>

<div class="grid grid-2">
<div class="card">
<div class="card-header"><div class="card-title">📊 أنواع الملاحظات الأكثر تكراراً</div></div>
<div class="card-body"><div class="chart-container" style="height:340px"><canvas id="ar-obs-chart"></canvas></div></div>
</div>
<div class="card">
<div class="card-header"><div class="card-title">⚖️ توزيع الإجراءات المتخذة</div></div>
<div class="card-body"><div class="chart-container" style="height:340px"><canvas id="ar-act-chart"></canvas></div></div>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">🔝 الملاحظات الأكثر تكراراً والإجراءات المرتبطة بها</div></div>
<div style="overflow-x:auto">
<table class="table">
<thead><tr><th>الترتيب</th><th>الملاحظة المرصودة</th><th style="text-align:center">عدد التكرار</th><th>الإجراءات المتخذة</th></tr></thead>
<tbody>${obsRows || '<tr><td colspan="4" style="text-align:center;padding:20px;color:var(--muted)">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">📈 نسبة التحسن بعد الإجراءات</div></div>
<div style="padding:14px;background:#f8fafc;font-size:13px;color:var(--muted)">
يقارن هذا الجدول النتيجة قبل اتخاذ الإجراء بالنتيجة في التقييم التالي للموظف نفسه.
</div>
<div style="overflow-x:auto">
<table class="table">
<thead><tr><th>الإجراء</th><th style="text-align:center">عدد الحالات</th><th style="text-align:center">تحسن</th><th style="text-align:center">تراجع</th><th style="text-align:center">متوسط التغير</th><th style="text-align:center">نسبة التحسن</th></tr></thead>
<tbody>${impRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--muted)">لا توجد بيانات كافية لقياس التحسن</td></tr>'}</tbody>
</table>
</div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">👥 الملاحظات والإجراءات حسب الموظف</div></div>
<div style="padding:14px;background:#f8fafc;border-bottom:1px solid var(--border)">
<input type="text" class="form-control" id="ar-search" placeholder="🔍 ابحث عن موظف...">
</div>
<div style="overflow-x:auto">
<table class="table" id="ar-table">
<thead><tr><th>الرقم الوظيفي</th><th>الموظف</th><th>المشرف</th><th style="text-align:center">إجمالي الملاحظات</th><th>أكثر ملاحظة</th><th>أكثر إجراء</th></tr></thead>
<tbody>${empRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--muted)">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>
</div>`;
}

function renderActionsReportCharts() {
const data = getActionsReportData();
const obsLabels = data.topObservations.slice(0,6).map(([k]) => k);
const obsCounts = data.topObservations.slice(0,6).map(([,n]) => n);

const c1 = document.getElementById('ar-obs-chart');
if (c1) charts.push(new Chart(c1, {
type:'bar',
data:{ labels: obsLabels, datasets:[{ label:'عدد الملاحظات', data: obsCounts, backgroundColor:['#ef4444','#f59e0b','#06b6d4','#3b82f6','#1D5BD8','#10b981'], borderRadius:6 }] },
options:{ indexAxis:'y', responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{x:{beginAtZero:true}} }
}));

// ★ Bug#112: رسم توزيع الإجراءات يُحصر بقسم الصفحة (data.evals) لا كل الأقسام
const actsCount = {};
data.evals.forEach(e => {
const a = e.action_taken === 'أخرى' ? (e.action_taken_other||'أخرى') : e.action_taken;
if (a) actsCount[a] = (actsCount[a]||0)+1;
});
const actLabels = Object.keys(actsCount);
const actData = Object.values(actsCount);
const c2 = document.getElementById('ar-act-chart');
if (c2) charts.push(new Chart(c2, {
type:'doughnut',
data:{ labels: actLabels, datasets:[{ data: actData, backgroundColor:['#f59e0b','#ef4444','#1D5BD8','#06b6d4','#94a3b8','#10b981'] }] },
options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{position:'bottom'}} }
}));
}

function exportActionsReportXLSX() {
const data = getActionsReportData();
const wb = XLSX.utils.book_new();

// Sheet 1: Per employee
const empData = data.perEmployee.map(e => ({
'الرقم الوظيفي': e.employee_number, 'الاسم': e.name, 'المسمى': e.position, 'المشرف': e.supervisor,
'عدد الملاحظات': e.total,
'أكثر ملاحظة': e.top_obs ? e.top_obs[0]+' ('+e.top_obs[1]+')' : '-',
'أكثر إجراء': e.top_act ? e.top_act[0]+' ('+e.top_act[1]+')' : '-'
}));
const ws1 = XLSX.utils.json_to_sheet(empData);
ws1['!cols'] = [{wch:15},{wch:25},{wch:20},{wch:20},{wch:14},{wch:35},{wch:35}];
XLSX.utils.book_append_sheet(wb, ws1, 'ملاحظات وإجراءات حسب الموظف');

// Sheet 2: Top observations
const obsData = data.topObservations.map(([obs, count], i) => ({
'الترتيب': i+1, 'الملاحظة المرصودة': obs, 'عدد التكرار': count,
'الإجراءات المرتبطة': Object.entries(data.actionsByObs[obs]||{}).map(([a,n]) => `${a}:${n}`).join(' | ')
}));
const ws2 = XLSX.utils.json_to_sheet(obsData);
ws2['!cols'] = [{wch:10},{wch:35},{wch:14},{wch:50}];
XLSX.utils.book_append_sheet(wb, ws2, 'الملاحظات الأكثر تكراراً');

// Sheet 3: Improvement by action
const impData = Object.entries(data.improvementByAction).map(([action, m]) => ({
'الإجراء': action, 'عدد الحالات': m.count, 'تحسن': m.improved, 'تراجع': m.worsened,
'متوسط التغير %': m.avgChange, 'نسبة التحسن %': m.improvementRate
}));
const ws3 = XLSX.utils.json_to_sheet(impData);
ws3['!cols'] = [{wch:20},{wch:14},{wch:10},{wch:10},{wch:14},{wch:14}];
XLSX.utils.book_append_sheet(wb, ws3, 'نسبة التحسن');

XLSX.writeFile(wb, `تقرير_الإجراءات_${new Date().toISOString().slice(0,10)}.xlsx`);
Toast.success('تم تصدير التقرير');
}

async function exportActionsReportPDF() {
const data = getActionsReportData();
const totalEvals = data.evals.length;
const totalObs = data.topObservations.reduce((s,[,n]) => s+n, 0);
const improved = data.improvements.filter(im => im.change > 0).length;
const overallImpRate = data.improvements.length ? Math.round((improved/data.improvements.length)*100) : 0;

const obsRows = data.topObservations.map(([obs, count], i) => `<tr><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${i+1}</td><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(obs)}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center"><strong>${count}</strong></td><td style="padding:6px;border:1px solid #cbd5e1">${Object.entries(data.actionsByObs[obs]||{}).map(([a,n])=>`${a}: ${n}`).join('، ')}</td></tr>`).join('');

const impRows = Object.entries(data.improvementByAction).map(([action, m]) => `<tr><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(action)}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${m.count}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center;color:#059669">${m.improved}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center;color:#dc2626">${m.worsened}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center"><strong style="color:${m.avgChange>=0?'#059669':'#dc2626'}">${m.avgChange>=0?'+':''}${m.avgChange}%</strong></td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center"><strong>${m.improvementRate}%</strong></td></tr>`).join('');

const html = `<div style="padding:30px;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;background:white">
${buildPDFHeader('⚖️ تقرير الإجراءات المتخذة', 'تحليل الإجراءات التصحيحية ونسبة التحسن', '#1D5BD8')}
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:18px">
<div style="background:#dbeafe;padding:12px;border-radius:8px;text-align:center"><div style="font-size:20px;font-weight:800;color:#1D5BD8">${totalEvals}</div><div style="color:#64748b;font-size:11px">إجمالي التقييمات</div></div>
<div style="background:#cffafe;padding:12px;border-radius:8px;text-align:center"><div style="font-size:20px;font-weight:800;color:#0891b2">${totalObs}</div><div style="color:#64748b;font-size:11px">ملاحظات مرصودة</div></div>
<div style="background:#fef3c7;padding:12px;border-radius:8px;text-align:center"><div style="font-size:20px;font-weight:800;color:#d97706">${data.evals.filter(e => e.action_taken && e.action_taken !== 'لا يوجد إجراء').length}</div><div style="color:#64748b;font-size:11px">إجراءات متخذة</div></div>
<div style="background:#d1fae5;padding:12px;border-radius:8px;text-align:center"><div style="font-size:20px;font-weight:800;color:#059669">${overallImpRate}%</div><div style="color:#64748b;font-size:11px">نسبة التحسن</div></div>
</div>

<h2 style="font-size:16px;color:#1D5BD8;margin:14px 0 8px">🔝 الملاحظات الأكثر تكراراً</h2>
<table style="width:100%;border-collapse:collapse;font-size:11px;margin-bottom:18px">
<thead><tr style="background:#1D5BD8;color:white"><th style="padding:8px;border:1px solid #0E1A33">#</th><th style="padding:8px;border:1px solid #0E1A33">الملاحظة</th><th style="padding:8px;border:1px solid #0E1A33">التكرار</th><th style="padding:8px;border:1px solid #0E1A33">الإجراءات</th></tr></thead>
<tbody>${obsRows || '<tr><td colspan="4" style="padding:14px;text-align:center;color:#94a3b8">لا توجد بيانات</td></tr>'}</tbody>
</table>

<h2 style="font-size:16px;color:#1D5BD8;margin:14px 0 8px">📈 نسبة التحسن حسب نوع الإجراء</h2>
<table style="width:100%;border-collapse:collapse;font-size:11px">
<thead><tr style="background:#1D5BD8;color:white"><th style="padding:8px;border:1px solid #0E1A33">الإجراء</th><th style="padding:8px;border:1px solid #0E1A33">الحالات</th><th style="padding:8px;border:1px solid #0E1A33">تحسن</th><th style="padding:8px;border:1px solid #0E1A33">تراجع</th><th style="padding:8px;border:1px solid #0E1A33">متوسط التغير</th><th style="padding:8px;border:1px solid #0E1A33">نسبة التحسن</th></tr></thead>
<tbody>${impRows || '<tr><td colspan="6" style="padding:14px;text-align:center;color:#94a3b8">لا توجد بيانات كافية</td></tr>'}</tbody>
</table>
</div>`;
await htmlToPDF(html, `تقرير_الإجراءات_${new Date().toISOString().slice(0,10)}.pdf`);
}

// ============================================
// Monthly Recurring Errors Report - الأخطاء المتكررة الشهرية
// ============================================
function getErrorsReportData(monthKey, filters={}) {
const [y, m] = monthKey.split('-').map(Number);
const _mahzamIds = new Set(DB.getUsers({ role:'employee' }).filter(e => e.department_id === _reportDeptId()).map(e => e.id));
let evals = evaluationSummaries().filter(ev => {
const d = new Date(ev.evaluation_date);
return d.getFullYear() === y && d.getMonth() === m - 1 && _mahzamIds.has(ev.employee_id);
});

if (filters.department || filters.supervisor) {
const emps = DB.getUsers({ role:'employee' });
evals = evals.filter(ev => {
const e = emps.find(x => x.id === ev.employee_id);
if (!e) return false;
if (filters.department && e.department !== filters.department) return false;
if (filters.supervisor && e.supervisor_name !== filters.supervisor) return false;
return true;
});
}

const obsCounts = {};
let positiveCount = 0;
evals.forEach(ev => {
if (isPositiveObservation(ev)) { positiveCount++; return; }
const k = ev.observed_issue === 'أخرى' ? (ev.observed_issue_other || 'أخرى') : (ev.observed_issue || ev.call_type);
if (k) obsCounts[k] = (obsCounts[k]||0)+1;
});
const total = Object.values(obsCounts).reduce((a,b)=>a+b, 0);
const sorted = Object.entries(obsCounts).sort((a,b)=>b[1]-a[1]);
return { evals, obsCounts, total, sorted, positiveCount };
}

function renderErrorsReport() {
// ★ Bug#113: قائمة القسم (er-dept) تُبنى من window._departments — لو لم تُحمَّل بعد تظهر «الكل» فقط. حمّلها ثم أعِد الرسم.
if (!window._departments) loadDepartments(true).then(() => { if (currentPage === 'errors-report') navigate('errors-report', currentParams); });
const months = getMonthOptions();
const now = new Date();
const currentMonth = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
// ★ عزل القسم = currentParams.dept (رقمي) يُطبَّق داخل getErrorsReportData عبر _reportDeptId.
//   فلتر القائمة أدناه اسم قسم نصّي منفصل (deptName) — لا يُخلط بالمعرّف الرقمي وإلّا انهار العزل.
const filterDept = currentParams.deptName || '';
const filterSup = currentParams.sup || '';

const monthOpts = months.map(m => `<option value="${m}" ${m===currentMonth?'selected':''}>${arabicMonthName(m)}</option>`).join('');

// ★ Bug#112: قائمة القسم تُبنى من departments (is_visible_in_ui) لا من أقسام الموظفين الموجودين —
//   وإلّا لا يظهر قسم بلا موظفين (عزوة). يظهر تلقائياً أي قسم مستقبلي. (نفس نمط qr-dept في تقرير الجودة)
const deptOpts = (window._departments||[]).filter(d => d.is_visible_in_ui !== false && d.code)
.map(d => `<option value="${Utils.escape(d.name)}" ${d.name===filterDept?'selected':''}>${Utils.escape(d.name)}</option>`).join('');

const supSet = new Set();
DB.getUsers({role:'employee'}).forEach(u => { if (u.supervisor_name && u.supervisor_name !== '-') supSet.add(u.supervisor_name); });
const supOpts = Array.from(supSet).map(s => `<option value="${s}" ${s===filterSup?'selected':''}>${s}</option>`).join('');

const data = getErrorsReportData(currentMonth, { department: filterDept, supervisor: filterSup });

// Compare with previous month
const prev = new Date(parseInt(currentMonth.split('-')[0]), parseInt(currentMonth.split('-')[1])-2, 1);
const prevKey = `${prev.getFullYear()}-${String(prev.getMonth()+1).padStart(2,'0')}`;
const prevData = getErrorsReportData(prevKey, { department: filterDept, supervisor: filterSup });

const rows = data.sorted.map(([obs, count], i) => {
const pct = data.total ? Math.round((count/data.total)*100*10)/10 : 0;
const prevCount = prevData.obsCounts[obs] || 0;
const diff = count - prevCount;
const diffHTML = prevCount > 0 ?
(diff > 0 ? `<span style="color:var(--danger)">▲ +${diff}</span>` :
diff < 0 ? `<span style="color:var(--success)">▼ ${diff}</span>` :
`<span style="color:var(--muted)">— ثابت</span>`)
: '<span style="color:var(--info)">جديد</span>';
return `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:${i<3?(i===0?'#ef4444':i===1?'#f59e0b':'#06b6d4'):'#e2e8f0'};color:white;font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(obs)}</strong></td>
<td style="text-align:center"><span class="badge badge-info" style="font-size:14px;padding:6px 12px">${count}</span></td>
<td style="text-align:center"><strong>${pct}%</strong></td>
<td style="text-align:center">
<div style="display:flex;align-items:center;gap:8px;justify-content:center">
<div style="width:120px;background:#e2e8f0;border-radius:4px;height:10px;overflow:hidden">
<div style="width:${pct}%;height:100%;background:linear-gradient(to left,#ef4444,#f59e0b)"></div>
</div>
</div>
</td>
<td style="text-align:center">${diffHTML} <small style="color:var(--muted)">(الشهر السابق: ${prevCount})</small></td>
</tr>`;
}).join('');

const totalEmps = DB.getUsers({role:'employee'}).filter(e => {
if (filterDept && e.department !== filterDept) return false;
if (filterSup && e.supervisor_name !== filterSup) return false;
return true;
}).length;

return `
<div class="page-header">
<div><div class="page-title">❌ تقرير الأخطاء المتكررة - ${arabicMonthName(currentMonth)}</div><div class="page-subtitle">أكثر الملاحظات المرصودة تكراراً خلال الشهر</div></div>
<div style="display:flex;gap:8px">
<button class="btn btn-success" id="er-export-xlsx">📊 تصدير Excel</button>
<button class="btn btn-danger" id="er-export-pdf">📄 تصدير PDF</button>
</div>
</div>

<div class="card" style="margin-bottom:20px">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">الشهر</label>
<select class="form-control er-filter" id="er-month">${monthOpts}</select>
</div>
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">الإدارة/القسم</label>
<select class="form-control er-filter" id="er-dept"><option value="">الكل</option>${deptOpts}</select>
</div>
<div class="form-group" style="margin:0">
<label class="form-label" style="font-size:12px">المشرف</label>
<select class="form-control er-filter" id="er-sup"><option value="">الكل</option>${supOpts}</select>
</div>
<button class="btn btn-secondary" id="er-clear" style="height:42px;margin-top:20px">🔄 إعادة تعيين</button>
</div>
</div>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">❌</div><div class="stat-value" style="color:white">${data.total}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">إجمالي الأخطاء</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">✅</div><div class="stat-value" style="color:white">${data.positiveCount||0}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">تقييمات إيجابية</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📋</div><div class="stat-value" style="color:white">${data.evals.length}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">تقييمات الشهر</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🔍</div><div class="stat-value" style="color:white">${data.sorted.length}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">أنواع الأخطاء</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">👥</div><div class="stat-value" style="color:white">${totalEmps}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">موظفون مشمولون</div></div>
</div>

<div class="card">
<div class="card-header"><div class="card-title">📊 ترتيب الأخطاء (من الأعلى للأقل)</div></div>
<div class="card-body"><div class="chart-container" style="height:380px"><canvas id="er-chart"></canvas></div></div>
</div>

<div class="card" style="margin-top:20px">
<div class="card-header"><div class="card-title">🔝 جدول الأخطاء المتكررة</div></div>
<div style="overflow-x:auto">
<table class="table">
<thead><tr><th>الترتيب</th><th>الملاحظة المرصودة</th><th style="text-align:center">عدد التكرار</th><th style="text-align:center">النسبة</th><th style="text-align:center">المؤشر</th><th>مقارنة مع الشهر السابق</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--muted)">لا توجد أخطاء مرصودة في هذا الشهر</td></tr>'}</tbody>
</table>
</div>
</div>`;
}

function renderErrorsReportCharts() {
const now = new Date();
const monthKey = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
const data = getErrorsReportData(monthKey, { department: currentParams.deptName || '', supervisor: currentParams.sup || '' });
const top = data.sorted.slice(0, 8);
const c = document.getElementById('er-chart');
if (c && top.length) charts.push(new Chart(c, {
type:'bar',
data:{ labels: top.map(([k])=>k), datasets:[{ label:'عدد التكرار', data: top.map(([,n])=>n), backgroundColor:['#ef4444','#f59e0b','#06b6d4','#3b82f6','#1D5BD8','#10b981','#64748b','#94a3b8'], borderRadius:6 }] },
options:{ indexAxis:'y', responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}}, scales:{ x:{ beginAtZero:true } } }
}));
}

function exportErrorsReportXLSX() {
const now = new Date();
const monthKey = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
const data = getErrorsReportData(monthKey, { department: currentParams.deptName || '', supervisor: currentParams.sup || '' });
const rows = data.sorted.map(([obs, count], i) => ({
'الترتيب': i+1,
'الملاحظة المرصودة': obs,
'عدد التكرار': count,
'النسبة %': data.total ? Math.round((count/data.total)*100*10)/10 : 0
}));
const ws = XLSX.utils.json_to_sheet(rows);
ws['!cols'] = [{wch:10},{wch:35},{wch:14},{wch:12}];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, `أخطاء_${monthKey}`);
XLSX.writeFile(wb, `الأخطاء_المتكررة_${monthKey}.xlsx`);
Toast.success('تم تصدير التقرير');
}

async function exportErrorsReportPDF() {
const now = new Date();
const monthKey = currentParams.month || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
const data = getErrorsReportData(monthKey, { department: currentParams.deptName || '', supervisor: currentParams.sup || '' });
const rows = data.sorted.map(([obs, count], i) => {
const pct = data.total ? Math.round((count/data.total)*100*10)/10 : 0;
return `<tr><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${i+1}</td><td style="padding:6px;border:1px solid #cbd5e1">${Utils.escape(obs)}</td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center"><strong>${count}</strong></td><td style="padding:6px;border:1px solid #cbd5e1;text-align:center">${pct}%</td></tr>`;
}).join('');
const html = `<div style="padding:30px;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;background:white">
${buildPDFHeader('❌ تقرير الأخطاء المتكررة', arabicMonthName(monthKey), '#dc2626')}
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:18px">
<div style="background:#fee2e2;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#dc2626">${data.total}</div><div style="color:#64748b;font-size:12px">إجمالي الأخطاء</div></div>
<div style="background:#dbeafe;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#1D5BD8">${data.evals.length}</div><div style="color:#64748b;font-size:12px">تقييمات الشهر</div></div>
<div style="background:#cffafe;padding:14px;border-radius:8px;text-align:center"><div style="font-size:22px;font-weight:800;color:#0891b2">${data.sorted.length}</div><div style="color:#64748b;font-size:12px">أنواع الأخطاء</div></div>
</div>
<table style="width:100%;border-collapse:collapse;font-size:12px">
<thead><tr style="background:#dc2626;color:white"><th style="padding:8px;border:1px solid #b91c1c">#</th><th style="padding:8px;border:1px solid #b91c1c">الملاحظة</th><th style="padding:8px;border:1px solid #b91c1c">التكرار</th><th style="padding:8px;border:1px solid #b91c1c">النسبة</th></tr></thead>
<tbody>${rows || '<tr><td colspan="4" style="padding:14px;text-align:center;color:#94a3b8">لا توجد بيانات</td></tr>'}</tbody>
</table>
</div>`;
await htmlToPDF(html, `الأخطاء_المتكررة_${monthKey}.pdf`);
}

// ============================================
// Objections - الاعتراضات
// ============================================
function renderObjections() {
const role = currentUser.role;
let objections = [];
if (role === 'employee') {
objections = DB.getObjections({ employee_id: currentUser.id });
} else if (role === 'supervisor') {
objections = DB.getObjections({ supervisor_name: currentUser.full_name });
} else {
objections = DB.getObjections();
}
// ★ PR#73: عزل الاعتراضات حسب القسم (للأدمن/الجودة) إن مُرّر dept — join الموظف→department_id يمنع اختلاط محزم/عزوة
const _objDept = currentParams.dept ? parseInt(currentParams.dept) : null;
if (_objDept != null) objections = objections.filter(o => { const u = DB.getUser(o.employee_id); return u && u.department_id === _objDept; });

const counts = {
pending: objections.filter(o => o.status === 'pending').length,
under_review: objections.filter(o => o.status === 'under_review').length,
accepted: objections.filter(o => o.status === 'accepted').length,
rejected: objections.filter(o => o.status === 'rejected').length
};
const open = counts.pending + counts.under_review;
const closed = counts.accepted + counts.rejected;

const rows = objections.map(o => {
const emp = DB.getUser(o.employee_id);
const ev = evaluationSummaries().find(e => e.id === o.evaluation_id);
return `<tr style="cursor:pointer" data-view-obj="${o.id}">
<td><strong style="color:var(--primary)">${Utils.escape(o.ref_number)}</strong></td>
<td><div style="display:flex;align-items:center;gap:8px"><div class="user-avatar">${Utils.getInitials(emp?emp.full_name:'-')}</div>${Utils.escape(emp?emp.full_name:'-')}</div></td>
<td>${ev ? '#'+ev.id+' ('+ev.percentage+'%)' : '-'}</td>
<td>${Utils.escape((o.reason||'').slice(0,60)) + ((o.reason||'').length>60?'...':'')}</td>
<td>${Utils.objectionStatus(o.status)}</td>
<td>${Utils.formatDate(o.created_at)}</td>
<td>${(o.attachments||[]).length>0?'<span class="badge badge-info">📎 '+o.attachments.length+'</span>':'-'}</td>
</tr>`;
}).join('');

return `
<div class="page-header">
<div><div class="page-title">⚖️ الاعتراضات</div><div class="page-subtitle">${role==='employee'?'اعتراضاتك على التقييمات':'إدارة اعتراضات الموظفين'}</div></div>
</div>

<div class="stats-grid">
<div class="stat-card" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">⏳</div><div class="stat-value" style="color:white">${counts.pending}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">قيد الانتظار</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#06b6d4,#0891b2);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">🔍</div><div class="stat-value" style="color:white">${counts.under_review}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">قيد المراجعة</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#10b981,#059669);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">✓</div><div class="stat-value" style="color:white">${counts.accepted}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مقبول</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#ef4444,#dc2626);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">✗</div><div class="stat-value" style="color:white">${counts.rejected}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مرفوض</div></div>
<div class="stat-card" style="background:linear-gradient(135deg,#1D5BD8,#2378c4);color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">📊</div><div class="stat-value" style="color:white">${open}/${closed}</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">مفتوحة/مغلقة</div></div>
</div>

<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<div class="grid grid-3" style="gap:12px">
<select class="form-control obj-filter" id="obj-filter-status">
<option value="">جميع الحالات</option>
<option value="pending">قيد الانتظار</option>
<option value="under_review">قيد المراجعة</option>
<option value="accepted">مقبول</option>
<option value="rejected">مرفوض</option>
</select>
<input type="text" class="form-control obj-filter" id="obj-filter-ref" placeholder="🔎 ابحث برقم الاعتراض...">
<input type="text" class="form-control obj-filter" id="obj-filter-name" placeholder="🔍 ابحث باسم الموظف...">
</div>
</div>
<table class="table" id="obj-table">
<thead><tr><th>الرقم المرجعي</th><th>الموظف</th><th>التقييم</th><th>السبب</th><th>الحالة</th><th>التاريخ</th><th>المرفقات</th></tr></thead>
<tbody>${rows || '<tr><td colspan="7" style="text-align:center;padding:30px;color:var(--muted)">لا توجد اعتراضات</td></tr>'}</tbody>
</table>
</div>`;
}

function renderNewObjection(evaluationId) {
if (!Perms.can('submit_objection')) return '<div class="alert alert-danger">غير مصرح لك بتقديم اعتراض</div>';
const ev = DB.getEvaluation(evaluationId);
if (!ev) return '<div class="alert alert-danger">التقييم غير موجود</div>';
if (ev.employee_id !== currentUser.id) return '<div class="alert alert-danger">لا يمكنك الاعتراض على تقييم موظف آخر</div>';

// تحقق من اعتراض قائم
const existing = DB.getObjections({ evaluation_id: evaluationId, employee_id: currentUser.id }).find(o => o.status==='pending' || o.status==='under_review');
if (existing) return `<div class="alert alert-warning">يوجد اعتراض مفتوح على هذا التقييم (${existing.ref_number}). <a href="#" data-nav-obj="${existing.id}">عرض الاعتراض</a></div>`;

return `
<div class="page-header">
<div><div class="page-title">⚖️ تقديم اعتراض</div><div class="page-subtitle">اعتراض على التقييم #${ev.id} - ${ev.percentage}%</div></div>
<button class="btn btn-secondary" data-nav-eval="${evaluationId}">← رجوع</button>
</div>

<div class="card">
<div class="card-body">
<div class="alert alert-info" style="margin-bottom:18px">
<strong>ℹ️ معلومات التقييم:</strong><br>
التاريخ: ${Utils.formatDate(ev.evaluation_date)} | النسبة: ${ev.percentage}% | التقدير: ${Utils.gradeLabel(ev.percentage)}
</div>

<form id="obj-form">
<div class="form-group">
<label class="form-label">سبب الاعتراض <span style="color:var(--danger)">*</span></label>
<textarea class="form-control" id="obj-reason" rows="6" required placeholder="اكتب سبب اعتراضك بالتفصيل..."></textarea>
</div>

<div class="form-group">
<label class="form-label">إرفاق ملفات (اختياري - حد أقصى 5MB لكل ملف)</label>
<input type="file" class="form-control" id="obj-files" multiple accept="image/*,.pdf,.doc,.docx">
<div id="obj-files-preview" style="margin-top:10px;font-size:13px"></div>
</div>

<div style="display:flex;gap:10px;margin-top:20px">
<button type="button" class="btn btn-primary" id="obj-submit">📤 تقديم الاعتراض</button>
<button type="button" class="btn btn-secondary" data-nav-eval="${evaluationId}">إلغاء</button>
</div>
</form>
</div>
</div>`;
}

function attachNewObjectionHandlers(evaluationId) {
const filesInput = document.getElementById('obj-files');
const preview = document.getElementById('obj-files-preview');
let attachments = [];

if (filesInput) {
filesInput.addEventListener('change', async (e) => {
const files = Array.from(e.target.files);
attachments = [];
for (const f of files) {
if (f.size > 5 * 1024 * 1024) {
Toast.error(`الملف "${f.name}" يتجاوز 5MB`);
continue;
}
const dataUrl = await new Promise(res => {
const r = new FileReader();
r.onload = () => res(r.result);
r.readAsDataURL(f);
});
attachments.push({ name: f.name, type: f.type, size: f.size, data: dataUrl });
}
preview.innerHTML = attachments.length ?
attachments.map((a,i) => `<div style="padding:8px;background:#f1f5f9;border-radius:6px;margin-bottom:4px;display:flex;justify-content:space-between"><span>📎 ${Utils.escape(a.name)} <span style="color:var(--muted)">(${Utils.formatBytes(a.size)})</span></span></div>`).join('')
: '';
});
}

const submit = document.getElementById('obj-submit');
if (submit) submit.addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الإرسال...', null, async () => {
const reason = document.getElementById('obj-reason').value.trim();
if (!reason || reason.length < 10) { Toast.error('يجب كتابة سبب الاعتراض بشكل واضح (10 أحرف على الأقل)'); return false; }
let objId = null, objRef = null;
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('create_objection', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_evaluation_id: parseInt(evaluationId), p_reason: reason, p_attachments: attachments
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر تقديم الاعتراض'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
objId = row.objection_id; objRef = row.ref_number;
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite(); }catch(_){} }
try { const ob=DB.getObjection(objId); if (ob && window.EmailService) window.EmailService.sendObjectionEmail(ob).catch(()=>{}); } catch(_){}
Toast.success(`تم تقديم الاعتراض بنجاح (${objRef})`);
} else {
const obj = DB.createObjection({ evaluation_id: parseInt(evaluationId), employee_id: currentUser.id, reason, attachments });
if (obj && obj._duplicate) Toast.warning('تم رصد طلب مكرر - استخدمنا الاعتراض السابق');
else Toast.success(`تم تقديم الاعتراض بنجاح (${obj.ref_number})`);
objId = obj.id;
}
if (typeof navigate === 'function') navigate('view-objection', { id: objId });
return true;
});
});
}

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

function attachObjectionHandlers(id) {
const oid = parseInt(id);
document.querySelectorAll('[data-objection-file]').forEach(button => {
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const local = DB.getObjection(oid);
      const index = Number(button.dataset.objectionFile);
      let file = local?.attachments?.[index];
      if (!file?.data && window.sb) {
        const {data, error} = await window.secureRead('objections').eq('id',oid).maybeSingle();
        if (error) throw error;
        file = data?.attachments?.[index];
      }
      if (!file?.data?.startsWith('data:')) throw new Error('missing attachment');
      const link = document.createElement('a');
      link.href = file.data;
      link.download = file.name;
      link.click();
    } catch {
      Toast.error('تعذّر تحميل المرفق. أعد المحاولة.');
    } finally { button.disabled = false; }
  });
});
const review = document.getElementById('obj-mark-review');
if (review) review.addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري المعالجة...', null, async () => {
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('mark_objection_under_review', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null), p_objection_id: oid
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر التحويل'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite(); }catch(_){} }
} else {
DB.updateObjection(oid, { status: 'under_review' });
}
Toast.success('تم تحويل الاعتراض إلى قيد المراجعة');
if (typeof navigate === 'function') navigate('view-objection', { id: oid });
return true;
});
});
const accept = document.getElementById('obj-accept');
if (accept) accept.addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري القبول...', null, async () => {
const resp = document.getElementById('obj-response').value.trim();
if (!resp) { Toast.error('يجب كتابة رد على الاعتراض'); return false; }
if (!(await resolveObjectionViaRPC(oid, 'accepted', resp))) return false;
Toast.success('تم قبول الاعتراض');
if (typeof navigate === 'function') navigate('view-objection', { id: oid });
return true;
});
});
const reject = document.getElementById('obj-reject');
if (reject) reject.addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الرفض...', null, async () => {
const resp = document.getElementById('obj-response').value.trim();
if (!resp) { Toast.error('يجب كتابة رد على الاعتراض'); return false; }
if (!(await resolveObjectionViaRPC(oid, 'rejected', resp))) return false;
Toast.success('تم رفض الاعتراض');
if (typeof navigate === 'function') navigate('view-objection', { id: oid });
return true;
});
});
const addC = document.getElementById('obj-add-comment');
if (addC) addC.addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الإضافة...', null, async () => {
const text = document.getElementById('obj-comment').value.trim();
if (!text) { Toast.error('اكتب التعليق'); return false; }
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('add_objection_comment', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null), p_objection_id: oid, p_text: text
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر إضافة التعليق'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite(); }catch(_){} }
} else {
DB.addObjectionComment(oid, text);
}
Toast.success('تم إضافة التعليق');
if (typeof navigate === 'function') navigate('view-objection', { id: oid });
return true;
});
});
}

// ============================================
// Audit Log - سجل العمليات
// ============================================
const AUDIT_ACTION_LABELS = {
create_evaluation:'إنشاء تقييم', update_evaluation:'تعديل تقييم', delete_evaluation:'حذف تقييم', approve_evaluation:'اعتماد تقييم',
submit_objection:'تقديم اعتراض', resolve_objection:'البت في اعتراض', review_objection:'مراجعة اعتراض',
create_user:'إنشاء مستخدم', update_user:'تعديل مستخدم', deactivate_user:'تعطيل مستخدم'
};
const AUDIT_ACTION_COLORS = {
create_evaluation:'#10b981', update_evaluation:'#f59e0b', delete_evaluation:'#ef4444', approve_evaluation:'#06b6d4',
submit_objection:'#1D5BD8', resolve_objection:'#1e40af', review_objection:'#0891b2',
create_user:'#10b981', update_user:'#f59e0b', deactivate_user:'#ef4444'
};
// سجل العمليات: كبير وغير مستخدم يومياً → لا يُسحب في pullAll، بل يُجلب عند فتح الصفحة (loadAuditLog).
function renderAuditLog() {
if (!Perms.can('view_audit_log')) return '<div class="alert alert-danger">غير مصرح بالعرض</div>';
const sc = (id,g1,g2,icon,label)=>`<div class="stat-card" style="background:linear-gradient(135deg,${g1},${g2});color:white"><div class="stat-icon" style="background:rgba(255,255,255,0.25)">${icon}</div><div class="stat-value" id="${id}" style="color:white">…</div><div class="stat-label" style="color:rgba(255,255,255,0.9)">${label}</div></div>`;
return `
<div class="page-header">
<div><div class="page-title">📜 سجل العمليات</div><div class="page-subtitle">سجل كامل بجميع العمليات داخل النظام</div></div>
<button class="btn btn-success" id="audit-export">📊 تصدير Excel</button>
</div>

<div class="stats-grid">
${sc('audit-stat-total','#1D5BD8','#2378c4','📋','إجمالي العمليات')}
${sc('audit-stat-today','#10b981','#059669','📅','عمليات اليوم')}
${sc('audit-stat-users','#06b6d4','#0891b2','👥','مستخدمين نشطين')}
</div>

<div class="card">
<div style="padding:16px;background:#f8fafc;border-bottom:1px solid var(--border)">
<input type="text" class="form-control" id="audit-search" placeholder="🔍 ابحث في السجل (المستخدم، العملية، التفاصيل)...">
</div>
<div style="overflow-x:auto">
<table class="table" id="audit-table">
<thead><tr><th>التاريخ والوقت</th><th>المستخدم</th><th>الدور</th><th>العملية</th><th>العنصر</th><th>التفاصيل</th></tr></thead>
<tbody id="audit-tbody"><tr><td colspan="6" style="text-align:center;padding:30px;color:var(--muted)">⏳ جارٍ تحميل السجل…</td></tr></tbody>
</table>
</div>
</div>`;
}

// TODO(phase-2): زر «تحميل المزيد»/ترقيم للسجل عند الحاجة (حالياً أحدث 500).
async function loadAuditLog() {
const tbody = document.getElementById('audit-tbody'); if (!tbody) return;
let logs = [];
try {
const { data, error } = await window.secureRead('audit_logs').select('*').order('id', { ascending: false }).limit(500);
if (error) throw error;
logs = data || [];
DB.data.audit_logs = logs;   // للبحث/التصدير (يُحمَّل عند الطلب فقط)
} catch (e) {
tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--danger)">تعذّر جلب السجل — أعد المحاولة</td></tr>';
return;
}
tbody.innerHTML = logs.map(l => `<tr data-search="${Utils.escape((l.user_name||'')+' '+(l.action||'')+' '+(l.details||''))}">
<td>${Utils.formatDateTime(l.timestamp)}</td>
<td><div style="display:flex;align-items:center;gap:8px"><div class="user-avatar" style="width:28px;height:28px;font-size:11px">${Utils.getInitials(l.user_name)}</div>${Utils.escape(l.user_name)}</div></td>
<td>${Utils.roleBadge(l.role)}</td>
<td><span class="badge" style="background:${(AUDIT_ACTION_COLORS[l.action]||'#64748b')}22;color:${AUDIT_ACTION_COLORS[l.action]||'#64748b'}">${AUDIT_ACTION_LABELS[l.action]||l.action}</span></td>
<td>${Utils.escape(l.entity_type)}${l.entity_id?' #'+l.entity_id:''}</td>
<td>${Utils.escape(l.details)}</td>
</tr>`).join('') || '<tr><td colspan="6" style="text-align:center;padding:30px;color:var(--muted)">لا توجد عمليات مسجلة</td></tr>';
const setTxt=(id,v)=>{ const el=document.getElementById(id); if(el) el.textContent=v; };
setTxt('audit-stat-total', logs.length);
setTxt('audit-stat-today', logs.filter(l => new Date(l.timestamp).toDateString() === new Date().toDateString()).length);
setTxt('audit-stat-users', new Set(logs.map(l => l.user_id)).size);
}

function exportAuditLogXLSX() {
const logs = DB.getAuditLogs();
const actionLabels = {
create_evaluation:'إنشاء تقييم', update_evaluation:'تعديل تقييم', delete_evaluation:'حذف تقييم', approve_evaluation:'اعتماد تقييم',
submit_objection:'تقديم اعتراض', resolve_objection:'البت في اعتراض', review_objection:'مراجعة اعتراض',
create_user:'إنشاء مستخدم', update_user:'تعديل مستخدم', deactivate_user:'تعطيل مستخدم'
};
const data = logs.map(l => ({
'التاريخ والوقت': Utils.formatDateTime(l.timestamp),
'المستخدم': l.user_name,
'الدور': Utils.roleLabel(l.role),
'العملية': actionLabels[l.action] || l.action,
'النوع': l.entity_type,
'الرقم': l.entity_id || '-',
'التفاصيل': l.details
}));
const ws = XLSX.utils.json_to_sheet(data);
ws['!cols'] = [{wch:18},{wch:20},{wch:14},{wch:16},{wch:14},{wch:10},{wch:50}];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'سجل العمليات');
XLSX.writeFile(wb, `سجل_العمليات_${new Date().toISOString().slice(0,10)}.xlsx`);
Toast.success('تم تصدير السجل');
}

// ============================================
// Profile
// ============================================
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

function attachProfileHandlers() {
const enToggle = document.getElementById('pf-email-notif');
if (enToggle) enToggle.addEventListener('change', async () => {
const val = enToggle.checked;
const { data, error } = await window.sb.rpc('set_email_notifications', { p_session_token: (window.getSessionToken?window.getSessionToken():null), p_enabled: val });
const r = Array.isArray(data)?data[0]:data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'تعذّر الحفظ'; if(!handleSessionError(m)) Toast.error(m); enToggle.checked=!val; return; }
const lbl = document.getElementById('pf-email-notif-lbl'); if (lbl) { lbl.textContent = val?'مُفعّلة':'معطّلة'; lbl.style.color = val?'var(--success)':'var(--muted)'; }
try { const me=DB.getUser(currentUser.id); if(me) me.email_notifications_enabled=val; } catch(_){}
Toast.success(val?'تم تفعيل إشعارات البريد':'تم تعطيل إشعارات البريد');
});
const pf = document.getElementById('profile-form');
if (pf) pf.addEventListener('submit', async e => {
e.preventDefault();
const btn = pf.querySelector('button[type=submit]');
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const email = document.getElementById('pf-email').value.trim();
if (!Utils.validateEmail(email)) { Toast.error('بريد إلكتروني غير صالح'); return false; }
const pfName = document.getElementById('pf-name').value.trim();
const pfPhone = document.getElementById('pf-phone').value.trim();
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('update_own_profile', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_full_name: pfName, p_email: email, p_phone: pfPhone
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر الحفظ'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:['users']}); }catch(_){} }
} else {
DB.updateUser(currentUser.id, { full_name: pfName, email, phone: pfPhone });
}
currentUser.full_name = pfName; currentUser.email = email;
localStorage.setItem('qe_current_user', JSON.stringify(currentUser));
Toast.success('تم حفظ التعديلات');
if (typeof navigate === 'function') navigate('profile');
return true;
});
});

const pw = document.getElementById('pw-form');
if (pw) pw.addEventListener('submit', async e => {
e.preventDefault();
const btn = pw.querySelector('button[type=submit]');
await submitWithFeedback(btn, 'جاري التغيير...', null, async () => {
const cur = document.getElementById('pw-cur').value;
const np = document.getElementById('pw-new').value;
const cp = document.getElementById('pw-conf').value;
if (np !== cp) { Toast.error('كلمتا المرور غير متطابقتين'); return false; }
if (np === cur) { Toast.error('كلمة المرور الجديدة يجب أن تختلف عن الحالية'); return false; }
const vp = Utils.validatePassword(np);
if (!vp.valid) { Toast.error(vp.errors[0]); return false; }
// التغيير عبر RPC آمنة في Supabase (تتحقق من القديمة ثم تُحدِّث ذرياً)
let ok = false;
if (window.sb && window.sb.rpc) {
try {
const { data, error } = await window.sb.rpc('change_password', { p_user_id: currentUser.id, p_old_password: cur, p_new_password: np });
ok = !error && data === true;
} catch(e) { console.warn('RPC change_password failed:', e && e.message); }
} else {
const u = DB.getUser(currentUser.id);
if (u && u.password === cur) { DB.changePassword(currentUser.id, np); ok = true; }
}
if (!ok) { Toast.error('كلمة المرور الحالية غير صحيحة'); return false; }
// تحديث محلي خفيف (الـ pull التلقائي سيُزامن باقي الحقول)
try { const u2 = DB.getUser(currentUser.id); if (u2) { u2.must_change_password = false; u2.password_changed_at = new Date().toISOString(); DB.save(); } } catch(_) {}
Toast.success('تم تغيير كلمة المرور بنجاح');
pw.reset();
return true;
});
});
}

// ============================================
// Notifications
// ============================================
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
<div style="flex:1"><div style="font-weight:700;margin-bottom:4px">${Utils.escape(n.title)}</div><div style="color:var(--muted);font-size:14px">${Utils.escape(n.message)}</div></div>
<div style="font-size:12px;color:var(--muted);white-space:nowrap">${Utils.timeAgo(n.created_at)}</div>
</div>
</div>`).join('') : '<div style="padding:30px;text-align:center;color:var(--muted)">لا توجد إشعارات</div>'}
</div>`;
}

// ============================================
// Excel & PDF Export
// ============================================
function exportListXLSX(evaluationRows) {
const isEmp = currentUser.role === 'employee';
let evals = Array.isArray(evaluationRows) ? evaluationRows : listEvaluations();
const deptF = currentParams.dept ? parseInt(currentParams.dept) : null;
if (deptF) evals = evals.filter(e => { const u = DB.getUser(e.employee_id); return u && u.department_id == deptF; });
const rows = evals.map(e => {
const emp = DB.getUser(e.employee_id), evr = DB.getUser(e.evaluator_id);
const dept = emp ? (window._departments||[]).find(d => d.id === emp.department_id) : null;
return {
'#': e.id,
'الموظف': emp ? emp.full_name : '-',
'المسمى الوظيفي': (emp && emp.job_title) ? emp.job_title : '-',
'القسم': dept ? dept.name : '-',
'المقيِّم': evr ? evr.full_name : '-',
'التاريخ': e.evaluation_date,
'الملاحظة المرصودة': e.observed_issue === 'أخرى' ? (e.observed_issue_other || 'أخرى') : (e.observed_issue || e.call_type || ''),
'الإجراء المتخذ': e.action_taken === 'أخرى' ? (e.action_taken_other || 'أخرى') : (e.action_taken || ''),
'الدرجة': e.total_score,
'النسبة %': e.percentage,
'التقدير': Utils.gradeLabel(e.percentage),
'الحالة': Utils.gradeLabel(e.percentage),
'ملاحظات': e.notes || ''
};
});
const ws = XLSX.utils.json_to_sheet(rows);
ws['!cols'] = [{wch:5},{wch:25},{wch:18},{wch:14},{wch:25},{wch:12},{wch:18},{wch:8},{wch:8},{wch:12},{wch:8},{wch:30}];
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, 'التقييمات');
XLSX.writeFile(wb, `تقييمات_${new Date().toISOString().substring(0,10)}.xlsx`);
Toast.success('تم تصدير الملف بنجاح');
}

function exportSingleXLSX(id) {
const ev = DB.getEvaluation(id); if (!ev) return;
const emp = DB.getUser(ev.employee_id), evr = DB.getUser(ev.evaluator_id);
const C = criteriaForEvaluation(ev);
const A = C.answers;
const observedDisplay = ev.observed_issue === 'أخرى' ? (ev.observed_issue_other||'أخرى') : (ev.observed_issue || ev.call_type || '-');
const actionDisplay = ev.action_taken === 'أخرى' ? (ev.action_taken_other||'أخرى') : (ev.action_taken || '-');
const summary = [
['رقم التقييم', ev.id], ['الموظف', emp?emp.full_name:'-'], ['المقيِّم', evr?evr.full_name:'-'],
['التاريخ', ev.evaluation_date], ['الملاحظة المرصودة', observedDisplay], ['الإجراء المتخذ', actionDisplay],
['الدرجة', `${ev.total_score}/100`], ['النسبة', `${ev.percentage}%`],
['التقدير', Utils.gradeLabel(ev.percentage)], ['الحالة', Utils.gradeLabel(ev.percentage)], ['ملاحظات إضافية', ev.notes||'-']
];
const details = [];
C.sections.forEach(s => s.subsections.forEach(sub => sub.items.forEach(it => {
const ans = ev.items && ev.items[it.key];
details.push({ 'القسم':s.title, 'القسم الفرعي':sub.title, 'البند':it.label, 'النتيجة':ans || 'غير مسجّل' });
})));
const wb = XLSX.utils.book_new();
const ws1 = XLSX.utils.aoa_to_sheet([['الحقل','القيمة'], ...summary]);
ws1['!cols'] = [{wch:18},{wch:50}];
XLSX.utils.book_append_sheet(wb, ws1, 'الملخص');
const ws2 = XLSX.utils.json_to_sheet(details);
ws2['!cols'] = [{wch:35},{wch:25},{wch:60},{wch:15}];
XLSX.utils.book_append_sheet(wb, ws2, 'التفاصيل');
XLSX.writeFile(wb, `تقييم_${ev.id}_${emp?emp.full_name:''}.xlsx`);
Toast.success('تم تصدير الملف بنجاح');
}

// بناء فوتر PDF احترافي يظهر في كل صفحة
function buildPDFFooter() {
const today = new Date();
const dateStr = `${today.getDate().toString().padStart(2,'0')}/${(today.getMonth()+1).toString().padStart(2,'0')}/${today.getFullYear()}`;
const timeStr = `${today.getHours().toString().padStart(2,'0')}:${today.getMinutes().toString().padStart(2,'0')}`;
return `
<div style="border-top:2px solid #1D5BD8;padding-top:10px;background:linear-gradient(to bottom, #f8fafc, #ffffff)">
<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 14px">
<div style="display:flex;align-items:center;gap:10px">
<div style="width:110px;height:40px;background:#0E1A33;border-radius:10px;padding:5px;display:flex;align-items:center;justify-content:center">${MAHZAM_LOGO_LIGHT_SVG}</div>
<div>
<div style="font-size:13px;font-weight:800;color:#1D5BD8">${SYSTEM_NAME}</div>
<div style="font-size:10px;color:#1B202C;font-weight:600">${COMPANY_NAME} • Mahzam Co.</div>
</div>
</div>
<div style="text-align:center">
<div style="font-size:11px;color:#1e293b;font-weight:600">📅 ${dateStr} - ⏰ ${timeStr}</div>
<div style="font-size:9px;color:#64748b;margin-top:2px">تاريخ ووقت إنشاء التقرير</div>
</div>
<div style="text-align:left">
<div style="font-size:10px;color:#64748b">تم إنشاؤه آلياً</div>
<div style="font-size:9px;color:#94a3b8;margin-top:2px">© ${today.getFullYear()} ${COMPANY_NAME} - جميع الحقوق محفوظة</div>
</div>
</div>
</div>`;
}

// رأس PDF موحد يستخدم في جميع التقارير
function buildPDFHeader(title, subtitle, accentColor) {
const ac = accentColor || '#1D5BD8';
return `<div style="text-align:center;margin-bottom:18px;border-bottom:3px solid ${ac};padding-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:14px">
<div style="width:144px;height:48px;flex-shrink:0">${MAHZAM_LOGO_SVG}</div>
<div style="flex:1">
<div style="color:#1B202C;font-size:12px;font-weight:700;margin-bottom:4px">${COMPANY_NAME} • Mahzam Co.</div>
<h1 style="color:${ac};font-size:22px;margin:0">${title}</h1>
${subtitle ? `<div style="color:#64748b;font-size:13px;margin-top:6px;font-weight:600">${subtitle}</div>` : ''}
<div style="color:#94a3b8;font-size:11px;margin-top:4px">${SYSTEM_NAME} - ${new Date().toLocaleDateString('ar-SA')}</div>
</div>
<div style="width:80px;flex-shrink:0;text-align:left">
<div style="background:${ac};color:white;padding:6px 10px;border-radius:6px;font-size:10px;font-weight:700">تقرير رسمي</div>
</div>
</div>`;
}

// تحويل عنصر HTML إلى PDF مع دعم العربية وفوتر احترافي على كل صفحة
// إعدادات PDF بمقاس A4 احترافي
const PDF_CONFIG = {
A4_WIDTH_MM: 210, A4_HEIGHT_MM: 297, MARGIN_MM: 12,
CONTENT_WIDTH_PX: 720, RENDER_SCALE: 2.5, JPEG_QUALITY: 0.95
};

// CSS داخلي لمنع قص المحتوى عبر الصفحات
const PDF_PRINT_CSS = `<style>
* { box-sizing: border-box !important; }
.card, table, .alert, .stat-card { page-break-inside: avoid !important; break-inside: avoid !important; }
h1, h2, h3 { page-break-after: avoid !important; break-after: avoid !important; }
tr, thead { page-break-inside: avoid !important; break-inside: avoid !important; }
thead { display: table-header-group !important; }
tfoot { display: table-footer-group !important; }
table { border-collapse: collapse !important; width: 100% !important; max-width: 100% !important; table-layout: fixed; }
td, th { word-wrap: break-word; overflow-wrap: break-word; }
img, svg { max-width: 100% !important; height: auto !important; }
body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
</style>`;

async function htmlToPDF(htmlContent, filename) {
const { jsPDF } = window.jspdf;
const cfg = PDF_CONFIG;

const pdf = new jsPDF({ orientation:'portrait', unit:'mm', format:'a4', compress:true });

// إنشاء حاوية المحتوى بعرض A4 محسوب
const wrap = document.createElement('div');
wrap.style.cssText = `position:fixed;left:-10000px;top:0;width:${cfg.CONTENT_WIDTH_PX}px;padding:0;background:white;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl;color:#1e293b;line-height:1.5;font-size:12px`;
wrap.innerHTML = PDF_PRINT_CSS + '<div>' + htmlContent + '</div>';
document.body.appendChild(wrap);

const footerEl = document.createElement('div');
footerEl.style.cssText = `position:fixed;left:-10000px;top:0;width:${cfg.CONTENT_WIDTH_PX}px;background:white;font-family:'IBM Plex Sans Arabic',sans-serif;direction:rtl`;
footerEl.innerHTML = buildPDFFooter();
document.body.appendChild(footerEl);

try {
if (document.fonts && document.fonts.ready) {
try { await document.fonts.ready; } catch(e) {}
}

const [contentCanvas, footerCanvas] = await Promise.all([
html2canvas(wrap, { scale:cfg.RENDER_SCALE, useCORS:true, backgroundColor:'#ffffff', logging:false, windowWidth:cfg.CONTENT_WIDTH_PX, imageTimeout:0 }),
html2canvas(footerEl, { scale:cfg.RENDER_SCALE, useCORS:true, backgroundColor:'#ffffff', logging:false, windowWidth:cfg.CONTENT_WIDTH_PX, imageTimeout:0 })
]);

const contentImg = contentCanvas.toDataURL('image/jpeg', cfg.JPEG_QUALITY);
const footerImg = footerCanvas.toDataURL('image/jpeg', cfg.JPEG_QUALITY);

const pdfW = cfg.A4_WIDTH_MM, pdfH = cfg.A4_HEIGHT_MM;
const margin = cfg.MARGIN_MM;
const imgW = pdfW - margin*2;

// أبعاد الفوتر
const footerH = (footerCanvas.height * imgW) / footerCanvas.width;
const footerGap = 3; // مسافة فاصلة قبل الفوتر

// منطقة المحتوى المتاحة بعد حجز مساحة الفوتر
const contentAreaH = pdfH - margin*2 - footerH - footerGap;

// أبعاد المحتوى الكاملة
const contentImgH = (contentCanvas.height * imgW) / contentCanvas.width;

// عدد الصفحات المطلوبة
const totalPages = Math.max(1, Math.ceil(contentImgH / contentAreaH));

for (let p = 0; p < totalPages; p++) {
if (p > 0) pdf.addPage();

// إدراج صورة المحتوى مع إزاحة لإظهار الشريحة المناسبة لهذه الصفحة
const yOffset = margin - (p * contentAreaH);
pdf.addImage(contentImg, 'JPEG', margin, yOffset, imgW, contentImgH, undefined, 'FAST');

// تغطية أعلى الصفحة بالأبيض (لإخفاء فيض الصورة فوق الهامش)
pdf.setFillColor(255, 255, 255);
pdf.rect(0, 0, pdfW, margin, 'F');

// تغطية أسفل منطقة المحتوى (لإخفاء فيض الصورة في منطقة الفوتر)
pdf.rect(0, margin + contentAreaH, pdfW, pdfH - (margin + contentAreaH), 'F');

// خط فاصل قبل الفوتر
pdf.setDrawColor(226, 232, 240);
pdf.setLineWidth(0.3);
pdf.line(margin, margin + contentAreaH + footerGap/2, pdfW - margin, margin + contentAreaH + footerGap/2);

// إدراج الفوتر في أسفل كل صفحة
const footerY = pdfH - margin - footerH;
pdf.addImage(footerImg, 'JPEG', margin, footerY, imgW, footerH, undefined, 'FAST');

// رقم الصفحة (أرقام إنجليزية - مدعومة في jsPDF بدون خط خاص)
pdf.setFontSize(8);
pdf.setTextColor(100, 116, 139);
pdf.text(`Page ${p + 1} / ${totalPages}`, pdfW / 2, pdfH - 2, { align:'center' });
}

pdf.save(filename);
} finally {
document.body.removeChild(wrap);
document.body.removeChild(footerEl);
}
}

function exportListPDF(evaluationRows) {
const isEmp = currentUser.role === 'employee';
let evals = Array.isArray(evaluationRows) ? evaluationRows : listEvaluations();
const deptF = currentParams.dept ? parseInt(currentParams.dept) : null;
if (deptF) evals = evals.filter(e => { const u = DB.getUser(e.employee_id); return u && u.department_id == deptF; });
const today = new Date();
const dateStr = `${today.getDate().toString().padStart(2,'0')}/${(today.getMonth()+1).toString().padStart(2,'0')}/${today.getFullYear()}`;

const rows = evals.map(e => {
const emp = DB.getUser(e.employee_id), evr = DB.getUser(e.evaluator_id);
const dept = emp ? (window._departments||[]).find(d => d.id === emp.department_id) : null;
const cls = miyarGrade(e.percentage).color+'14;color:'+miyarGrade(e.percentage).color;
return `<tr>
<td style="padding:8px;border:1px solid #e2e8f0;text-align:center">#${e.id}</td>
<td style="padding:8px;border:1px solid #e2e8f0">${Utils.escape(emp?emp.full_name:'-')}</td>
<td style="padding:8px;border:1px solid #e2e8f0">${(emp&&emp.job_title)?Utils.escape(emp.job_title):'-'}</td>
<td style="padding:8px;border:1px solid #e2e8f0">${dept?Utils.escape(dept.name):'-'}</td>
<td style="padding:8px;border:1px solid #e2e8f0">${Utils.escape(evr?evr.full_name:'-')}</td>
<td style="padding:8px;border:1px solid #e2e8f0;text-align:center">${Utils.formatDate(e.evaluation_date)}</td>
<td style="padding:8px;border:1px solid #e2e8f0;text-align:center">${e.total_score}/100</td>
<td style="padding:8px;border:1px solid #e2e8f0;text-align:center;font-weight:700">${e.percentage}%</td>
<td style="padding:8px;border:1px solid #e2e8f0;text-align:center"><span style="background:${cls};padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700">${Utils.gradeLabel(e.percentage)}</span></td>
<td style="padding:8px;border:1px solid #e2e8f0;text-align:center">${Utils.gradeLabel(e.percentage)}</td>
</tr>`;
}).join('');

const totalAvg = evals.length ? Math.round(evals.reduce((s,e)=>s+e.percentage,0)/evals.length*10)/10 : 0;
const passed = evals.filter(e => Number(e.percentage)>=90 && Number(e.percentage)<=100).length;
const failed = evals.length - passed;

const html = `
${buildPDFHeader('📊 تقرير التقييمات', `تاريخ التقرير: ${dateStr}`, '#1D5BD8')}
<div style="margin-bottom:16px">${miyarDistributionHTML(miyarCounts(evals.map(e=>e.percentage)))}</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:20px">
<div style="background:#dbeafe;padding:14px;border-radius:10px;text-align:center"><div style="font-size:24px;font-weight:800;color:#1D5BD8">${evals.length}</div><div style="font-size:12px;color:#475569">إجمالي التقييمات</div></div>
<div style="background:#d1fae5;padding:14px;border-radius:10px;text-align:center"><div style="font-size:24px;font-weight:800;color:#065f46">${totalAvg}%</div><div style="font-size:12px;color:#475569">متوسط الأداء</div></div>
<div style="background:#cffafe;padding:14px;border-radius:10px;text-align:center"><div style="font-size:24px;font-weight:800;color:#0e7490">${passed}</div><div style="font-size:12px;color:#475569">مطابق أو متميز</div></div>
<div style="background:#fee2e2;padding:14px;border-radius:10px;text-align:center"><div style="font-size:24px;font-weight:800;color:#991b1b">${failed}</div><div style="font-size:12px;color:#475569">دون المطابقة</div></div>
</div>
<table style="width:100%;border-collapse:collapse;font-size:12px">
<thead>
<tr style="background:#1D5BD8;color:white">
<th style="padding:10px;border:1px solid #0E1A33">#</th>
<th style="padding:10px;border:1px solid #0E1A33">الموظف</th>
<th style="padding:10px;border:1px solid #0E1A33">المسمى الوظيفي</th>
<th style="padding:10px;border:1px solid #0E1A33">القسم</th>
<th style="padding:10px;border:1px solid #0E1A33">المقيِّم</th>
<th style="padding:10px;border:1px solid #0E1A33">التاريخ</th>
<th style="padding:10px;border:1px solid #0E1A33">الدرجة</th>
<th style="padding:10px;border:1px solid #0E1A33">النسبة</th>
<th style="padding:10px;border:1px solid #0E1A33">التقدير</th>
<th style="padding:10px;border:1px solid #0E1A33">الحالة</th>
</tr>
</thead>
<tbody>${rows || '<tr><td colspan="10" style="padding:20px;text-align:center;color:#64748b">لا توجد تقييمات</td></tr>'}</tbody>
</table>
<div style="margin-top:20px;padding:10px;text-align:center;color:#64748b;font-size:11px;border-top:1px solid #e2e8f0">
تم إنشاء هذا التقرير من نظام الجودة للتدريب والتقييم | شركة محزم - ${dateStr}
</div>`;

Toast.info('جاري إنشاء ملف PDF...');
htmlToPDF(html, `تقرير_التقييمات_${today.toISOString().substring(0,10)}.pdf`)
.then(() => Toast.success('تم تصدير ملف PDF بنجاح'))
.catch(err => { console.error(err); Toast.error('فشل التصدير: ' + err.message); });
}

function exportSinglePDF(id) {
const ev = DB.getEvaluation(id);
if (!ev) return;
const emp = DB.getUser(ev.employee_id), evr = DB.getUser(ev.evaluator_id);
const C = criteriaForEvaluation(ev);
const A = C.answers;
const today = new Date();
const dateStr = `${today.getDate().toString().padStart(2,'0')}/${(today.getMonth()+1).toString().padStart(2,'0')}/${today.getFullYear()}`;

const gradeColor = miyarGrade(ev.percentage).color;

const sectionsHTML = C.sections.map(s => {
const score = (ev.section_scores && ev.section_scores[s.key] !== undefined) ? ev.section_scores[s.key] : 0;
const scoreCls = score === s.weight ? '#d1fae5;color:#065f46' : score === 0 ? '#fee2e2;color:#991b1b' : '#fef3c7;color:#92400e';
return `
<div style="margin-bottom:14px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
<div style="padding:10px 14px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center">
<div style="font-weight:700;font-size:13px;color:#1e293b">${Utils.escape(s.title)} ${s.type === 'critical' ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:999px;font-size:11px;margin-right:6px">حرج</span>' : ''}</div>
<span style="background:${scoreCls};padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700">${score} / ${s.weight}</span>
</div>
<div>
${s.subsections.map(sub => `
${s.subsections.length > 1 || s.type === 'non-critical' ? `<div style="padding:6px 12px;background:#dbeafe;color:#1D5BD8;font-size:12px;font-weight:700">📁 ${Utils.escape(sub.title)} ${sub.weight ? `<span style="font-weight:400;font-size:11px;opacity:0.7">(${sub.weight} نقطة)</span>` : ''}</div>` : ''}
${sub.items.map(it => {
const ans = ev.items && ev.items[it.key];
let badge = '<span style="color:#92400e">غير مسجّل</span>';
if (ans === A.OK) badge = '<span style="background:#d1fae5;color:#065f46;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700">✓ لا يوجد خطأ</span>';
if (ans === A.ERR) badge = '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700">✗ يوجد خطأ</span>';
else if (ans === A.NA) badge = '<span style="background:#cffafe;color:#0e7490;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700">○ لا ينطبق</span>';
return `<div style="padding:7px 14px;border-top:1px solid #f1f5f9;display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:11px">
<div style="flex:1">${Utils.escape(it.label)}</div>
<div style="white-space:nowrap">${badge}</div>
</div>`;
}).join('')}
`).join('')}
</div>
</div>`;
}).join('');

const html = `
${buildPDFHeader('📋 تقرير تقييم الجودة', `رقم التقييم: #${ev.id} - تاريخ الطباعة: ${dateStr}`, '#1D5BD8')}

<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px">
<div style="background:#f8fafc;padding:12px;border-radius:10px;border:1px solid #e2e8f0">
<div style="font-size:11px;color:#64748b;margin-bottom:4px">الموظف المُقيَّم</div>
<div style="font-size:14px;font-weight:700;color:#1e293b">👤 ${Utils.escape(emp?emp.full_name:'-')}</div>
${emp && emp.email ? `<div style="font-size:11px;color:#64748b;margin-top:4px">${Utils.escape(emp.email)}</div>` : ''}
</div>
<div style="background:#f8fafc;padding:12px;border-radius:10px;border:1px solid #e2e8f0">
<div style="font-size:11px;color:#64748b;margin-bottom:4px">المقيِّم</div>
<div style="font-size:14px;font-weight:700;color:#1e293b">👨‍💼 ${Utils.escape(evr?evr.full_name:'-')}</div>
${evr && evr.email ? `<div style="font-size:11px;color:#64748b;margin-top:4px">${Utils.escape(evr.email)}</div>` : ''}
</div>
<div style="background:#f8fafc;padding:12px;border-radius:10px;border:1px solid #e2e8f0">
<div style="font-size:11px;color:#64748b;margin-bottom:4px">تاريخ التقييم</div>
<div style="font-size:14px;font-weight:700;color:#1e293b">📅 ${Utils.formatDate(ev.evaluation_date)}</div>
</div>
<div style="background:#f8fafc;padding:12px;border-radius:10px;border:1px solid #e2e8f0">
<div style="font-size:11px;color:#64748b;margin-bottom:4px">الملاحظة المرصودة</div>
<div style="font-size:14px;font-weight:700;color:#1e293b">🔍 ${Utils.escape(ev.observed_issue === 'أخرى' ? (ev.observed_issue_other||'أخرى') : (ev.observed_issue || ev.call_type || '-'))}</div>
</div>
<div style="background:#fffbeb;padding:12px;border-radius:10px;border:1px solid #fde68a;grid-column:span 2">
<div style="font-size:11px;color:#64748b;margin-bottom:4px">الإجراء المتخذ</div>
<div style="font-size:14px;font-weight:700;color:#92400e">⚖️ ${Utils.escape(ev.action_taken === 'أخرى' ? (ev.action_taken_other||'أخرى') : (ev.action_taken || 'لم يحدد'))}</div>
</div>
</div>

<div style="background:linear-gradient(135deg,${gradeColor},${gradeColor}dd);color:white;padding:20px;border-radius:12px;margin-bottom:14px;text-align:center">
<div style="font-size:13px;opacity:0.9;margin-bottom:4px">النتيجة النهائية</div>
<div style="font-size:42px;font-weight:800;line-height:1">${ev.percentage}%</div>
<div style="font-size:14px;margin-top:6px">${ev.total_score} / 100 نقطة - <strong>${Utils.gradeLabel(ev.percentage)}</strong></div>
<div style="font-size:12px;margin-top:4px;opacity:0.9">الحالة: ${Utils.gradeLabel(ev.percentage)}</div>
</div>

${ev.notes ? `<div style="background:#cffafe;color:#0e7490;padding:12px;border-radius:10px;margin-bottom:14px;font-size:12px"><strong>ملاحظات:</strong> ${Utils.escape(ev.notes)}</div>` : ''}

<div style="font-size:16px;font-weight:700;color:#1e293b;margin-bottom:10px;padding:10px;background:#f1f5f9;border-radius:8px">📊 تفاصيل بنود التقييم</div>
${sectionsHTML}

<div style="margin-top:20px;padding:10px;text-align:center;color:#64748b;font-size:11px;border-top:1px solid #e2e8f0">
تم إنشاء هذا التقرير من نظام الجودة للتدريب والتقييم | شركة محزم - ${dateStr}
</div>`;

Toast.info('جاري إنشاء ملف PDF...');
const fname = `تقييم_${ev.id}_${emp?emp.full_name.replace(/\s+/g,'_'):''}.pdf`;
htmlToPDF(html, fname)
.then(() => Toast.success('تم تصدير ملف PDF بنجاح'))
.catch(err => { console.error(err); Toast.error('فشل التصدير: ' + err.message); });
}

// ============================================
// Edit Evaluation
// ============================================
// ===== م20-ب: تعديل تقييم كريتف جين (PDF) — نموذج مخصّص =====
function renderCgEditEvaluation(ev) {
const emp = DB.getUser(ev.employee_id);
const crit = (ev.template_snapshot && ev.template_snapshot.criteria) || [];
const scores = ev.section_scores || ev.items || {};
const rows = crit.map(c => {
const cap = c.weight;                         // القصّ عند الوزن (اتساق مع الإنشاء و compute_pdf_weighted)
const cur = scores[c.id] != null ? scores[c.id] : '';
return `<div class="form-group"><label class="form-label">${Utils.escape(c.name)} <span style="color:var(--muted);font-size:12px">(0 - ${cap})</span></label>
<input type="number" min="0" max="${cap}" step="0.5" class="form-control cg-score" data-cid="${c.id}" data-weight="${cap}" value="${cur}"></div>`;
}).join('');
return `
<div class="page-header">
<div><div class="page-title">تعديل تقييم CG #${ev.id}</div><div class="page-subtitle">${Utils.escape(emp?emp.full_name:'-')} — ${ev.week_start||''} ← ${ev.week_end||''}</div></div>
<button class="btn btn-secondary" data-nav-eval="${ev.id}">← إلغاء</button>
</div>
<form id="cg-edit-form" data-eval-id="${ev.id}">
<div class="card"><div class="card-header"><div class="card-title">📊 درجات المعايير</div></div>
<div class="card-body">
${rows || '<div class="alert alert-warning">لا توجد معايير في نموذج هذا التقييم</div>'}
<div class="form-group" style="margin-top:12px"><label class="form-label">الملاحظات (اختياري)</label><textarea class="form-control" id="cg-edit-notes" rows="3">${Utils.escape(ev.evaluation_notes||'')}</textarea></div>
</div></div>
<div class="card"><div class="card-header"><div class="card-title">📅 تاريخ الأسبوع</div></div>
<div class="card-body">
<div style="margin-bottom:8px;font-size:13px">التاريخ الحالي (بداية الأسبوع): <strong>${Utils.escape(ev.week_start||'—')}</strong>${ev.week_end?` ← ${Utils.escape(ev.week_end)}`:''}</div>
<div class="form-group" style="margin:0"><label class="form-label">تعديل التاريخ (اختياري)</label><input type="date" class="form-control" id="cg-edit-week" value="${Utils.escape(ev.week_start||'')}"></div>
<div style="font-size:12px;color:var(--muted);margin-top:6px">ℹ️ سيُطبَّع التاريخ تلقائياً إلى سبت الأسبوع. اتركه كما هو للإبقاء على التاريخ الحالي.</div>
</div></div>
<div class="card"><div class="card-header"><div class="card-title">📄 ملف التقييم</div></div>
<div class="card-body">
<div style="margin-bottom:8px;font-size:13px">الملف الحالي: <strong>${ev.pdf_file_name?Utils.escape(ev.pdf_file_name):(ev.pdf_file_path?Utils.escape(ev.pdf_file_path.split('/').pop()):'—')}</strong> ${ev.pdf_file_path?`<button type="button" class="btn btn-sm btn-secondary" onclick="openCgPdfByEval(${ev.id})">📄 فتح الحالي</button>`:''}</div>
<div class="form-group" style="margin:0"><label class="form-label">استبدال الملف (اختياري)</label><input type="file" class="form-control" id="cg-edit-file" accept="application/pdf"></div>
<div style="font-size:12px;color:var(--muted);margin-top:6px">ℹ️ اترك الحقل فارغاً للإبقاء على الملف الحالي. الحد الأقصى 20 ميجابايت، PDF فقط.</div>
</div></div>
<div class="card" style="position:sticky;bottom:0;z-index:10;border:2px solid var(--primary)"><div class="card-body">
<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
<div><div style="font-size:13px;color:var(--muted)">الدرجة الإجمالية</div>
<div id="cg-edit-total" style="font-size:32px;font-weight:800;color:var(--primary)">${ev.percentage} / 100</div>
<div id="cg-edit-grade">${Utils.gradeBadge(ev.percentage, ev.pass_score_snapshot ?? 85)}</div></div>
<div style="display:flex;gap:10px">
<button type="button" class="btn btn-secondary" data-nav-eval="${ev.id}">إلغاء</button>
<button type="submit" class="btn btn-success" style="padding:12px 26px;font-size:15px">💾 حفظ التعديلات</button>
</div></div></div></div>
</form>`;
}

function attachCgEditHandlers() {
const form = document.getElementById('cg-edit-form');
if (!form) return;
const evalId = parseInt(form.dataset.evalId);
const ev = DB.getEvaluation(evalId) || {};
const ps = ev.pass_score_snapshot ?? 85;
const inputs = form.querySelectorAll('.cg-score');
const recompute = () => {
let sum = 0, ok = true;
inputs.forEach(i => { const v = parseFloat(i.value), w = parseFloat(i.dataset.weight)||0; if (!(v>=0 && v<=w)) ok=false; else sum += v; });
const total = Math.round(sum*100)/100;
const tEl = document.getElementById('cg-edit-total'); if (tEl) tEl.textContent = ok ? (total + ' / 100') : '— / 100';
const gEl = document.getElementById('cg-edit-grade'); if (gEl) gEl.innerHTML = ok ? Utils.gradeBadge(total, ps) : '';
};
inputs.forEach(i => i.addEventListener('input', recompute));
recompute();
// ★ Feature2/v=117: يرفع الملف الجديد مرّة واحدة فقط (لو اختير) ويُعيد استخدام مساره عبر جولة التأكيد —
//   يمنع ملفاً يتيماً في الـbucket عند مسار SUPERVISOR_ACTION_EXISTS.
let _uploadedPdf = null;   // {path,name} — مرفوع سلفاً، يُعاد استخدامه في الاستدعاء الثاني
form.addEventListener('submit', async e => {
e.preventDefault();
const btn = form.querySelector('button[type=submit]');
await submitWithFeedback(btn, 'جاري حفظ التعديلات...', null, async () => {
const scores = {}; let ok = true;
inputs.forEach(i => { const v = parseFloat(i.value), w = parseFloat(i.dataset.weight)||0; if (!(v>=0 && v<=w)) ok=false; scores[i.dataset.cid] = v; });
if (!ok) { Toast.error('كل درجة يجب أن تكون بين 0 والحد الأقصى للمعيار'); return false; }
const notes = ((document.getElementById('cg-edit-notes')||{}).value || '').trim();
// استبدال الملف (اختياري) — يُرفع مرّة واحدة ويُخزَّن في _uploadedPdf (لا رفع مكرّر عند التأكيد)
const fileEl = document.getElementById('cg-edit-file');
const file = (fileEl && fileEl.files && fileEl.files[0]) || null;
if (file && !_uploadedPdf) {
_uploadedPdf = await uploadRequestPdf(file, ev.week_start || (new Date()).toISOString().slice(0,10));
if (!_uploadedPdf) return false;   // فشل الرفع (uploadRequestPdf عرض الخطأ)
}
// ★ Feature3/v=118: تاريخ الأسبوع (اختياري) — يُمرَّر فقط لو مختلف عن الحالي؛ الـRPC يُطبّعه لسبت
const weekVal = ((document.getElementById('cg-edit-week')||{}).value || '').trim();
const newWeek = (weekVal && weekVal !== (ev.week_start||'')) ? weekVal : null;
const tok = window.getSessionToken ? getSessionToken() : null;
const save = async (override) => {
const { data, error } = await window.sb.rpc('qo_update_cg_evaluation', {
p_session_token: tok, p_evaluation_id: evalId, p_criteria_scores: scores, p_evaluation_notes: notes,
p_pdf_file_path: _uploadedPdf ? _uploadedPdf.path : null, p_pdf_file_name: _uploadedPdf ? _uploadedPdf.name : null,
p_confirm_override_supervisor: !!override, p_new_week_start: newWeek });
return (!error && Array.isArray(data) && data[0]) ? data[0] : (data && !Array.isArray(data) ? data : { ok:false, message:(error&&error.message) });
};
let r = await save(false);
// إجراء مشرف مرتبط → تأكيد + توثيق → إعادة الاستدعاء بالتجاوز (بلا رفع مكرّر)
if (r && r.message === 'SUPERVISOR_ACTION_EXISTS') {
const proceed = await confirmDanger('⚠️ يوجد إجراء مشرف مرتبط بهذا التقييم. تعديل الدرجات الآن سيُوثَّق كتجاوز للإجراء المسجّل في سجلّ التدقيق. هل تريد المتابعة؟', 'نعم، احفظ مع التوثيق');
if (!proceed) return false;
r = await save(true);
}
if (!r || !r.ok) { const m = (r && r.message) || 'تعذّر حفظ التعديلات'; if (!handleSessionError(m)) Toast.error(m); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try { await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:evalId}); } catch(_){} }
_uploadedPdf = null;
Toast.success(`تم حفظ التعديلات — ${r.percentage}% (${Utils.gradeLabel(r.percentage)})`);
navigate('view-evaluation', { id: evalId });
return true;
});
});
}

function renderEditEvaluation(id) {
const ev = DB.getEvaluation(id);
if (!ev) return '<div class="alert alert-danger">التقييم غير موجود</div>';
const canEdit = Perms.can('edit_evaluation') || (currentUser.role === 'supervisor' && ev.evaluator_id === currentUser.id);
if (!canEdit) return '<div class="alert alert-danger">ليس لديك صلاحية لتعديل هذا التقييم</div>';

// م20-ب: تفرّع مسار التعديل بحسب نوع التقييم.
//  • pdf_based_weekly (كريتف جين) → نموذج تعديل CG مخصّص (renderCgEditEvaluation).
//  • task_based_weekly (الأسبوعي) → غير مدعوم بعد → حارس (يُبنى لاحقاً).
//  • section_based / فارغ (محزم، بما فيها القديمة) → المسار القطاعي أدناه.
if (ev.template_type === 'pdf_based_weekly') {
return renderCgEditEvaluation(ev);
}
if (ev.template_type && ev.template_type !== 'section_based') {
return `<div class="page-header">
<div><div class="page-title">تعديل تقييم #${ev.id}</div></div>
<button class="btn btn-secondary" data-nav="evaluations" data-navparams='${JSON.stringify(currentParams.section?{section:currentParams.section}:{})}'>← العودة إلى القائمة</button>
</div>
<div class="alert alert-warning" style="font-size:14px;line-height:1.9">
تعديل التقييمات الأسبوعية غير مدعوم من هنا بعد. مسار التعديل هنا للتقييمات القطاعية (محزم) فقط.
</div>`;
}

const employees = DB.getUsers({ role:'employee', active:true });
const empOpts = employees.map(e => `<option value="${e.id}" ${e.id === ev.employee_id ? 'selected' : ''}>${Utils.escape(e.full_name)}</option>`).join('');

const C = criteriaForEvaluation(ev);
const A = C.answers;
const sectionsHTML = C.sections.map(s => `
<div class="card">
<div class="card-header">
<div class="card-title">${Utils.escape(s.title)} ${s.type === 'critical' ? '<span class="badge badge-danger" style="margin-right:8px">حرج</span>' : ''}</div>
<div style="color:var(--muted);font-size:13px">${s.weight} نقطة</div>
</div>
<div class="card-body" style="padding:0">
${s.subsections.map(sub => `
${s.subsections.length > 1 || s.type === 'non-critical' ? `<div class="subsection-title">${Utils.escape(sub.title)} ${sub.weight ? `<span style="font-weight:400;font-size:12px">(${sub.weight} نقطة)</span>` : ''}</div>` : ''}
${sub.items.map(it => {
const cur = (ev.items && ev.items[it.key]) || A.OK;
return `<div class="eval-item">
<div class="eval-item-label">${Utils.escape(it.label)}</div>
<div class="eval-item-options">
<label><input type="radio" name="item-${it.key}" value="${A.OK}" ${cur===A.OK?'checked':''}> ✅ لا يوجد خطأ</label>
<label><input type="radio" name="item-${it.key}" value="${A.ERR}" ${cur===A.ERR?'checked':''}> ❌ يوجد خطأ</label>
<label><input type="radio" name="item-${it.key}" value="${A.NA}" ${cur===A.NA?'checked':''}> ⚪ لا ينطبق</label>
</div>
</div>`;
}).join('')}
`).join('')}
</div>
</div>`).join('');

return `
<div class="page-header">
<div><div class="page-title">تعديل تقييم #${ev.id}</div><div class="page-subtitle">تعديل بيانات التقييم وإعادة احتسابها</div></div>
<button class="btn btn-secondary" data-nav-eval="${ev.id}">← إلغاء</button>
</div>
<form id="edit-eval-form" data-eval-id="${ev.id}">
<div class="card">
<div class="card-header"><div class="card-title">📋 بيانات التقييم</div></div>
<div class="card-body">
<div class="grid grid-3">
<div class="form-group"><label class="form-label">الموظف *</label><select class="form-control" id="ef-employee" required>${empOpts}</select></div>
<div class="form-group"><label class="form-label">تاريخ التقييم *</label><input type="date" class="form-control" id="ef-date" min="2000-01-01" max="${new Date().toISOString().slice(0,10)}" required value="${ev.evaluation_date}"></div>
<div class="form-group"><label class="form-label">🔍 الملاحظة المرصودة *</label>${buildObservedIssueSelect(ev.observed_issue||'', ev.observed_issue_other||'')}</div>
</div>
${buildCommTypeField(ev)}
<div class="form-group"><label class="form-label">ملاحظات إضافية</label><textarea class="form-control" id="ef-notes" rows="2">${Utils.escape(ev.notes||'')}</textarea></div>
</div>
</div>
${sectionsHTML}
<div class="card" style="border:2px solid var(--warning);background:#fffbeb">
<div class="card-header" style="background:#fef3c7"><div class="card-title">⚖️ الإجراء المتخذ</div></div>
<div class="card-body">
<div class="alert alert-warning" style="margin-bottom:14px;font-size:13px">⚠️ تحديد الإجراء المتخذ إلزامي قبل اعتماد التقييم</div>
<div class="form-group"><label class="form-label">الإجراء المتخذ *</label>${buildActionTakenSelect(ev.action_taken||'', ev.action_taken_other||'')}</div>
</div>
</div>
<div class="card" style="position:sticky;bottom:0;z-index:10;border:2px solid var(--warning)">
<div class="card-body">
<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
<div>
<div style="font-size:13px;color:var(--muted)">الدرجة الإجمالية</div>
<div id="live-score" style="font-size:32px;font-weight:800;color:var(--warning)">${ev.total_score} / 100</div>
<div id="live-grade">${Utils.gradeBadge(ev.percentage, ev.pass_score_snapshot ?? 85)}</div>
</div>
<div style="display:flex;gap:10px">
<button type="button" class="btn btn-secondary" data-nav-eval="${ev.id}">إلغاء</button>
<button type="submit" class="btn btn-warning" style="padding:12px 26px;font-size:15px">💾 حفظ التعديلات</button>
</div>
</div>
</div>
</div>
</form>`;
}

function attachEditEvalHandlers() {
const form = document.getElementById('edit-eval-form');
if (!form) return;
const evalId = parseInt(form.dataset.evalId);
// م19-د: العتبة المجمّدة للتقييم قيد التعديل — تطابق ما يجمّده الخادم (admin_update_evaluation)
const ev = DB.getEvaluation(evalId) || {};
const _editPS = ev.pass_score_snapshot ?? 85;
const C = criteriaForEvaluation(ev);

const updateLive = () => {
const items = collectItems(C);
const r = calculateScores(items, _editPS, C);
document.getElementById('live-score').textContent = `${r.totalScore} / 100`;
document.getElementById('live-grade').innerHTML = Utils.gradeBadge(r.percentage, _editPS);
};

form.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('change', updateLive));

form.addEventListener('submit', async e => {
e.preventDefault();
const btn = form.querySelector('button[type=submit]');
await submitWithFeedback(btn, 'جاري حفظ التعديلات...', null, async () => {
const empId = parseInt(document.getElementById('ef-employee').value);
if (!empId) { Toast.error('يرجى اختيار الموظف'); return false; }
const items = collectItems(C);
const r = calculateScores(items, _editPS, C);

const observed = document.getElementById('ef-observed').value;
const observedOther = (document.getElementById('ef-observed-other')||{}).value || '';
const action = document.getElementById('ef-action').value;
const actionOther = (document.getElementById('ef-action-other')||{}).value || '';

if (!observed) { Toast.error('يرجى اختيار الملاحظة المرصودة'); return false; }
if (observed === 'أخرى' && !observedOther.trim()) { Toast.error('يرجى كتابة وصف الملاحظة'); return false; }
if (!action) { Toast.error('يرجى اختيار الإجراء المتخذ'); return false; }
if (action === 'أخرى' && !actionOther.trim()) { Toast.error('يرجى كتابة وصف الإجراء'); return false; }

const commType = (document.getElementById('ef-commtype')||{}).value || '';
const commRef = ((document.getElementById('ef-commref')||{}).value || '').trim();
if (!commType) { Toast.error('يرجى اختيار نوع التواصل'); return false; }
if (!commRef) { Toast.error(commType==='chat' ? 'يرجى لصق رابط المحادثة' : 'يرجى إدخال رقم/كود المكالمة'); return false; }

// تعديل عبر RPC مُصادَق — الدرجة تُعاد احتسابها على الخادم (لا نمرّر درجات)
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('admin_update_evaluation', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null),
p_eval_id: evalId,
p_employee_id: empId,
p_evaluation_date: document.getElementById('ef-date').value,
p_observed_issue: observed,
p_observed_issue_other: observedOther.trim(),
p_action_taken: action,
p_action_taken_other: actionOther.trim(),
p_notes: document.getElementById('ef-notes').value.trim(),
p_items: items,
p_communication_type: commType,
p_communication_reference: commRef
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر حفظ التعديلات'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:evalId}); }catch(_){} }
Toast.success(`تم حفظ التعديلات — النتيجة المعاد احتسابها ${row.percentage}% (${Utils.gradeLabel(row.percentage)})`);
} else {
// مسار محلي احتياطي
DB.updateEvaluation(evalId, {
employee_id: empId,
evaluation_date: document.getElementById('ef-date').value,
call_type: observed === 'أخرى' ? observedOther.trim() : observed,
observed_issue: observed, observed_issue_other: observedOther.trim(),
action_taken: action, action_taken_other: actionOther.trim(),
notes: document.getElementById('ef-notes').value.trim(),
communication_type: commType, communication_reference: commRef,
items: items, section_scores: r.sectionScores, total_score: r.totalScore,
percentage: r.percentage, grade: r.grade, status: r.status
});
DB.createNotification({ user_id: empId, title: 'تم تعديل تقييمك', message: `تم تحديث تقييمك إلى ${r.percentage}% - ${Utils.gradeLabel(r.percentage)}`, type: 'info' });
Toast.success(`تم حفظ التعديلات بنجاح - ${r.percentage}% (${Utils.gradeLabel(r.percentage)})`);
}
if (typeof navigate === 'function') navigate('view-evaluation', { id: evalId });
return true;
});
});
}

// ============================================
// Settings Page
// ============================================
function renderSettings(activeTab) {
// حارس: الإعدادات لـ admin و quality_officer فقط
if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'quality_officer')) {
return '<div class="alert alert-danger">🚫 غير مصرح لك بالوصول لهذه الصفحة</div>';
}
const isAdmin = currentUser.role === 'admin';
// تبويب "تعديل التقييمات" (يحوي الحذف) للأدمن فقط
const tabs = [
{ key:'form', label:'📝 نموذج محزم', icon:'📝' },
{ key:'weights', label:'🎯 النقاط والأوزان', icon:'🎯' },
{ key:'cg', label:'🎨 نموذج Creative Gene', icon:'🎨' }
];
if (isAdmin) tabs.push({ key:'evals', label:'✏️ تعديل التقييمات', icon:'✏️' });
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
<div><div class="page-title">⚙️ الإعدادات</div><div class="page-subtitle">تخصيص نموذج التقييم وإدارته</div></div>
${activeTab === 'cg' ? '' : '<button class="btn btn-danger" id="reset-criteria-btn">🔄 استعادة الإعدادات الافتراضية</button>'}
</div>
<div style="display:flex;gap:10px;margin-bottom:20px;flex-wrap:wrap">${tabsHTML}</div>
${body}`;
}

// شبكة أمان: تأكيد وجود مفتاح لكل قسم فرعي/بند (قوالب قديمة قد تنقصها) ليبقى التعديل/الحذف ممكناً
function ensureCriteriaKeys() {
if (!CRITERIA || !Array.isArray(CRITERIA.sections)) return;
CRITERIA.sections.forEach(s => {
(s.subsections || []).forEach((sub, i) => {
if (!sub.key) sub.key = `${s.key || 'section'}_s${i + 1}`;
(sub.items || []).forEach((it, j) => { if (!it.key) it.key = `${sub.key}_i${j + 1}`; });
});
});
}

// ============================================
// م23-هـ: تصدير/استيراد قوالب محزم عبر Excel (SheetJS)
// ============================================
function renderMahzamTemplatesSection() {
return `<div class="card" style="margin-bottom:16px">
<div class="card-header" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
<div class="card-title">📚 نماذج محزم المحفوظة</div>
<label class="btn btn-sm btn-success" style="cursor:pointer;margin:0">⬆️ استيراد نموذج
<input type="file" id="mahzam-import-file" accept=".xlsx" style="display:none">
</label>
</div>
<div class="card-body" style="padding:0"><div id="mahzam-tpl-list"><div style="padding:16px;color:var(--muted)">⏳ جارٍ التحميل…</div></div></div>
</div>`;
}
async function loadMahzamTemplatesList() {
const host = document.getElementById('mahzam-tpl-list');
if (!host) return;
let rows = [];
try {
const { data } = await window.sb.rpc('list_mahzam_templates', { p_session_token:(window.getSessionToken?getSessionToken():null), p_department_id: mahzamDeptId() });
rows = Array.isArray(data) ? data : [];
} catch(_) {}
try { window._mahzamTpls = window._mahzamTpls || {}; window._mahzamTpls[mahzamDeptId()] = rows.filter(t => t.is_active); } catch(_){}
if (!rows.length) { host.innerHTML = '<div style="padding:16px;color:var(--muted)">لا توجد نماذج محفوظة.</div>'; return; }
const body = rows.map(t => `<tr>
<td>${t.job_role ? Utils.escape(t.job_role) : '<strong>النموذج الافتراضي</strong>'}</td>
<td>${t.is_active ? '<span class="badge badge-success">نشط</span>' : '<span class="badge badge-info">معطّل</span>'}</td>
<td>${t.version||1}</td>
<td><button class="btn btn-sm btn-secondary" data-export-tpl="${Utils.escape(t.job_role||'')}">📥 تصدير</button></td>
</tr>`).join('');
host.innerHTML = `<div style="overflow-x:auto"><table class="table"><thead><tr><th>النموذج</th><th>الحالة</th><th>الإصدار</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`;
host.querySelectorAll('[data-export-tpl]').forEach(b => b.addEventListener('click', () => {
const jr = b.dataset.exportTpl || '';
const tpl = rows.find(t => (t.job_role||'') === jr);
if (tpl) exportMahzamTemplate(tpl);
}));
}
function mahzamTemplateToSheets(tpl) {
const j = tpl.template_jsonb || {};
const ans = j.answers || {};
const info = [
{ Field:'department_id', Value: (tpl.department_id!=null?tpl.department_id:mahzamDeptId()) },
{ Field:'job_role', Value: tpl.job_role || '' },
{ Field:'template_type', Value: 'section_based' },
{ Field:'answers.OK', Value: ans.OK || '' },
{ Field:'answers.ERR', Value: ans.ERR || '' },
{ Field:'answers.NA', Value: ans.NA || '' }
];
const sections = [], items = [];
(j.sections||[]).forEach(s => {
sections.push({ section_key:s.key, title:s.title, type:s.type, weight:s.weight });
(s.subsections||[]).forEach(sub => (sub.items||[]).forEach(it => {
items.push({ section_key:s.key, subsection_key:sub.key, subsection_title:sub.title, subsection_weight:sub.weight, item_key:it.key, item_label:it.label });
}));
});
return { info, sections, items };
}
function exportMahzamTemplate(tpl) {
try {
const { info, sections, items } = mahzamTemplateToSheets(tpl);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(info), 'Info');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sections), 'Sections');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(items), 'Items');
XLSX.writeFile(wb, `mahzam_template_${tpl.job_role || 'default'}_v${tpl.version||1}.xlsx`);
} catch(e) { Toast.error('تعذّر التصدير: ' + (e.message||e)); }
}
function sheetsToMahzamTemplate(wb) {
for (const n of ['Info','Sections','Items']) if (!wb.Sheets[n]) return { ok:false, errors:['شيت «'+n+'» غير موجود في الملف'] };
const infoRows = XLSX.utils.sheet_to_json(wb.Sheets['Info']);
const secRows  = XLSX.utils.sheet_to_json(wb.Sheets['Sections']);
const itemRows = XLSX.utils.sheet_to_json(wb.Sheets['Items']);
const info = {};
infoRows.forEach(r => { if (r.Field != null) info[String(r.Field).trim()] = (r.Value != null ? String(r.Value) : ''); });
if ((info['template_type']||'') !== 'section_based') return { ok:false, errors:['نوع النموذج يجب أن يكون section_based (وجدنا: '+(info['template_type']||'—')+')'] };
const answers = { OK:info['answers.OK']||'', ERR:info['answers.ERR']||'', NA:info['answers.NA']||'' };
if (!answers.OK || !answers.ERR || !answers.NA) return { ok:false, errors:['قيم answers (OK/ERR/NA) مطلوبة في شيت Info'] };
let job_role = (info['job_role']||'').trim() || null;
if (job_role && !/^[a-z][a-z0-9_]{1,49}$/.test(job_role)) return { ok:false, errors:['اسم النموذج (job_role) يجب أن يبدأ بحرف إنجليزي صغير ويحتوي فقط على حروف صغيرة وأرقام وشرطة سفلية'] };
if (!secRows.length) return { ok:false, errors:['شيت Sections فارغ'] };
const secMap = new Map(); let wsum = 0;
for (const r of secRows) {
const key = (r.section_key!=null?String(r.section_key).trim():'');
if (!key) return { ok:false, errors:['يوجد صف في Sections بلا section_key'] };
if (secMap.has(key)) return { ok:false, errors:['معرف قسم مكرّر في Sections: '+key] };
const type = String(r.type||'').trim();
if (type!=='critical' && type!=='non-critical') return { ok:false, errors:['نوع القسم «'+key+'» يجب أن يكون critical أو non-critical'] };
const w = Number(r.weight);
if (!isFinite(w)) return { ok:false, errors:['وزن القسم «'+key+'» ليس رقماً'] };
wsum += w;
secMap.set(key, { key, title:String(r.title||''), type, weight:w, _subs:new Map() });
}
if (Math.round(wsum*100)/100 !== 100) return { ok:false, errors:['مجموع أوزان الأقسام = '+wsum+'% (يجب أن يكون 100%)'] };
for (const r of itemRows) {
const sk = (r.section_key!=null?String(r.section_key).trim():'');
if (!secMap.has(sk)) return { ok:false, errors:['معرف القسم «'+sk+'» مستخدم في Items لكنه غير موجود في شيت Sections'] };
const sec = secMap.get(sk);
const subk = (r.subsection_key!=null?String(r.subsection_key).trim():'');
if (!subk) return { ok:false, errors:['يوجد بند بلا subsection_key في القسم «'+sk+'»'] };
if (!sec._subs.has(subk)) sec._subs.set(subk, { key:subk, title:String(r.subsection_title||''), weight:(isFinite(Number(r.subsection_weight))?Number(r.subsection_weight):0), items:[] });
const ik = (r.item_key!=null?String(r.item_key).trim():'');
if (!ik) return { ok:false, errors:['يوجد بند بلا item_key في القسم الفرعي «'+subk+'»'] };
sec._subs.get(subk).items.push({ key:ik, label:String(r.item_label||'') });
}
const sections = [];
for (const sec of secMap.values()) {
const subs = [...sec._subs.values()];
if (!subs.length) return { ok:false, errors:['القسم «'+sec.key+'» بلا بنود في شيت Items'] };
sections.push({ key:sec.key, type:sec.type, title:sec.title, weight:sec.weight, subsections:subs });
}
return { ok:true, template_jsonb:{ answers, sections }, job_role, department_id:mahzamDeptId(), errors:[] };
}
async function handleMahzamImport(file) {
if (!file) return;
if (file.size > 500*1024) { Toast.error('حجم الملف يتجاوز الحد (500KB)'); return; }
let wb;
try { const buf = await file.arrayBuffer(); wb = XLSX.read(new Uint8Array(buf), { type:'array' }); }
catch(_) { Toast.error('تعذّر قراءة ملف Excel'); return; }
const parsed = sheetsToMahzamTemplate(wb);
if (!parsed.ok) { Toast.error(parsed.errors[0] || 'ملف غير صالح'); return; }
if (!parsed.job_role) { Toast.error('استيراد «النموذج الافتراضي» غير مدعوم — غيّر job_role في شيت Info لإنشاء نموذج مسمّى، أو عدّل الافتراضي من محرّر المعايير أدناه.'); return; }
let existing = [];
try { const { data } = await window.sb.rpc('list_mahzam_templates', { p_session_token:(window.getSessionToken?getSessionToken():null), p_department_id: parsed.department_id }); existing = Array.isArray(data)?data:[]; } catch(_){}
if (existing.some(t => (t.job_role||null) === parsed.job_role)) {
if (!confirm('يوجد نموذج بالاسم «'+parsed.job_role+'» في قسم محزم. هل تريد استبداله؟')) return;
}
const { data, error } = await window.sb.rpc('create_mahzam_template', {
p_session_token:(window.getSessionToken?getSessionToken():null),
p_department_id: parsed.department_id, p_job_role: parsed.job_role, p_template_data: parsed.template_jsonb
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : (data||null);
if (!row || !row.ok) { const m=(row&&row.message)||(error&&error.message)||'تعذّر حفظ النموذج'; if(!handleSessionError(m)) Toast.error(m); return; }
try { window._mahzamTpls = {}; } catch(_){}
Toast.success('تم استيراد النموذج «'+parsed.job_role+'» بنجاح');
loadMahzamTemplatesList();
}
function onMahzamImportChange(inputEl) {
const f = inputEl && inputEl.files && inputEl.files[0];
handleMahzamImport(f);
if (inputEl) inputEl.value = '';
}

// ============================================
// م24-ج: إدارة النماذج (بطاقات لكل الأقسام) — عبر RPCs العامة
// ============================================
function renderTemplatesManagement() {
const depts = (window._departments||[]).filter(d=>d.is_active!==false);
const deptOpts = depts.map(d=>`<option value="${d.id}">${Utils.escape(d.name)}</option>`).join('');
return `
<div class="card" style="margin-bottom:16px"><div class="card-body">
<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between">
<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
<select class="form-control" id="tm-f-dept" style="max-width:170px"><option value="">كل الأقسام</option>${deptOpts}</select>
<select class="form-control" id="tm-f-type" style="max-width:170px"><option value="">كل الأنواع</option><option value="section_based">محزم (بنود)</option><option value="pdf_based_weekly">CG (PDF)</option></select>
<select class="form-control" id="tm-f-status" style="max-width:150px"><option value="">نشط + معطّل</option><option value="active">نشط</option><option value="inactive">معطّل</option></select>
</div>
<button class="btn btn-success" id="tm-add">➕ إضافة نموذج</button>
</div></div></div>
<div id="tm-cards"><div style="padding:16px;color:var(--muted)">⏳ جارٍ التحميل…</div></div>`;
}
async function loadTemplatesCards() {
const host = document.getElementById('tm-cards');
if (!host) return;
const depts = (await loadDepartments()).filter(d=>d.is_active!==false);
const tok = (window.getSessionToken?getSessionToken():null);
let all = [];
for (const d of depts) {
try {
const { data } = await window.sb.rpc('list_templates', { p_session_token: tok, p_department_id: d.id });
(Array.isArray(data)?data:[]).forEach(t => all.push(Object.assign({}, t, { _deptId:d.id, _deptName:d.name })));
} catch(_){}
}
window._tmCache = all;
renderTemplatesCardsFiltered();
}
function renderTemplatesCardsFiltered() {
const host = document.getElementById('tm-cards');
if (!host) return;
const fD=(document.getElementById('tm-f-dept')||{}).value, fT=(document.getElementById('tm-f-type')||{}).value, fS=(document.getElementById('tm-f-status')||{}).value;
let rows = (window._tmCache||[]);
if (fD) rows = rows.filter(t=>String(t._deptId)===fD);
if (fT) rows = rows.filter(t=>t.template_type===fT);
if (fS) rows = rows.filter(t=>t.status===fS);
if (!rows.length) { host.innerHTML='<div style="padding:16px;color:var(--muted)">لا توجد نماذج مطابقة.</div>'; return; }
const tl = t => t==='section_based'?'محزم (بنود)':t==='pdf_based_weekly'?'CG (PDF)':t;
const sb = s => s==='active'?'<span class="badge badge-success">نشط</span>':s==='inactive'?'<span class="badge badge-info">معطّل</span>':'<span class="badge badge-warning">مؤرشف</span>';
host.innerHTML = `<div class="grid grid-2" style="gap:14px">`+rows.map(t=>`
<div class="card"><div class="card-body">
<div style="display:flex;justify-content:space-between;align-items:start;gap:8px">
<div><div style="font-weight:800;font-size:16px">${Utils.escape(t.name)}</div>
<div style="font-size:12px;color:var(--muted)">${Utils.escape(t._deptName)} · ${tl(t.template_type)} · إصدار ${t.version||1}</div></div>${sb(t.status)}</div>
<div style="display:flex;gap:16px;margin:10px 0;font-size:13px"><span>📋 ${t.item_count||0} بند</span><span>👥 ${t.employee_count||0} موظف</span>${t.job_role?`<span style="color:var(--muted)">دور: ${Utils.escape(t.job_role)}</span>`:''}</div>
<div style="display:flex;gap:6px;flex-wrap:wrap">
<button class="btn btn-sm btn-primary" data-tm-edit="${t.id}">✏️ تعديل</button>
<button class="btn btn-sm btn-secondary" data-tm-copy="${t.id}">📄 نسخ</button>
${t.status==='active'?`<button class="btn btn-sm btn-warning" data-tm-status="${t.id}|inactive">⏸️ تعطيل</button>`:t.status==='inactive'?`<button class="btn btn-sm btn-success" data-tm-status="${t.id}|active">▶️ تفعيل</button>`:''}
${t.status!=='archived'?`<button class="btn btn-sm btn-warning" data-tm-status="${t.id}|archived">🗄️ أرشفة</button>`:''}
<button class="btn btn-sm btn-danger" data-tm-del="${t.id}">🗑️ حذف</button>
</div></div></div>`).join('')+`</div>`;
host.querySelectorAll('[data-tm-edit]').forEach(b=>b.addEventListener('click',()=>{
const t=(window._tmCache||[]).find(x=>x.id==b.dataset.tmEdit); if(!t) return;
if(t.template_type==='pdf_based_weekly') openCgWizard('edit', t.job_role||'');   // م24-ج: CG → المعالج
else templateEditorModal(t);                                                    // م26: section_based → المحرّر الديناميكي
}));
host.querySelectorAll('[data-tm-copy]').forEach(b=>b.addEventListener('click',()=>tmCopy((window._tmCache||[]).find(x=>x.id==b.dataset.tmCopy))));
host.querySelectorAll('[data-tm-status]').forEach(b=>b.addEventListener('click',()=>{const p=b.dataset.tmStatus.split('|'); tmSetStatus(p[0],p[1]);}));
host.querySelectorAll('[data-tm-del]').forEach(b=>b.addEventListener('click',()=>tmDelete(b.dataset.tmDel)));
}
// محرّر MVP (JSON مُتحقَّق عبر create_template/update_template) — النموذج الديناميكي في م24-ج-2
// ============================================================
// م26: محرّر النماذج الديناميكي لـ section_based (يستبدل محرّر JSON الخام في م24-ج)
//   • شجرة قابلة للطيّ: أقسام → أقسام فرعية → بنود + أزرار +/🗑 + إعادة توزيع
//   • إعادة حساب أوزان حيّة مع تلوين، تحقق عميلي فوري + خادمي عبر _validate_template_sections
//   • pdf_based_weekly يُحوَّل لمعالج cgWiz (يلبّي تحرير المعايير أصلاً)
//   ملاحظة: العناوين عربية لا تُحوَّل إلى slug (a-z0-9) → المفاتيح افتراضياً مرقّمة
//           (section_1/sub_1/item_1) وقابلة للتعديل، وتُصحَّح/تُملأ عند الحفظ.
// ============================================================
function teSlug(s, fb){ const v=(s||'').toString().trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,''); return v||fb; }
function teValidKey(k, fb){ k=(k||'').toString().trim().toLowerCase().replace(/[^a-z0-9_]/g,''); return /^[a-z][a-z0-9_]{0,49}$/.test(k)?k:fb; }
function teRound(x){ return Math.round((parseFloat(x)||0)*100)/100; }
function teEqualWeights(n){ if(n<=0) return []; const each=Math.round((100/n)*100)/100; const arr=Array(n).fill(each); const s=arr.reduce((a,b)=>a+b,0); arr[n-1]=Math.round((arr[n-1]+(100-s))*100)/100; return arr; }
function teNewSub(i){ return { key:'sub_'+(i+1), title:'', weight:0, items:[{ key:'item_1', label:'' }] }; }
function teNewSection(i){ return { key:'section_'+(i+1), title:'', type:'non-critical', weight:0, _open:true, subsections:[teNewSub(0)] }; }

async function templateEditorModal(existing, forceType) {
const isEdit = !!existing;
// حارس: pdf → cgWiz (لا يُحرَّر هنا — يحفظ حقول CG الغنية عبر upsert)
const typeGuess = isEdit ? (existing.template_type||'') : (forceType||'');
if (typeGuess === 'pdf_based_weekly') { if (isEdit) openCgWizard('edit', existing.job_role||''); else openCgWizard('new', null); return; }
let deptId='', name='', jobRole='', sections=null;
if (isEdit) {
let tpl=null;
try { const { data } = await window.secureRead('evaluation_templates').select('*').eq('id', existing.id).maybeSingle(); tpl=data; } catch(_){}
if (!tpl) { Toast.error('تعذّر جلب النموذج'); return; }
if (tpl.template_type === 'pdf_based_weekly') { openCgWizard('edit', tpl.job_role||''); return; }
deptId=tpl.department_id; name=tpl.name||''; jobRole=tpl.job_role||'';
sections=JSON.parse(JSON.stringify((tpl.template_jsonb||{}).sections||[]));
if(!sections.length) sections=[teNewSection(0)];
} else {
sections=[teNewSection(0)]; sections[0].weight=100; sections[0].subsections[0].weight=100;
}
window._teState = { isEdit, id:isEdit?existing.id:null, deptId, name, jobRole, sections, dirty:false };
teShowModal();
}

function teShowModal(){
const st=window._teState;
const depts=(window._departments||[]).filter(d=>d.is_active!==false);
const deptOpts=depts.map(d=>`<option value="${d.id}" ${d.id==st.deptId?'selected':''}>${Utils.escape(d.name)}</option>`).join('');
const body=`<style>.modal{max-width:1100px !important;width:min(95vw,1100px) !important}</style>
<div id="te-root">
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">
<div class="form-group"><label class="form-label">الاسم (slug إنجليزي) *</label><input class="form-control" id="te-name" value="${Utils.escape(st.name)}" placeholder="customer_service" style="direction:ltr;text-align:left"></div>
<div class="form-group"><label class="form-label">الدور الوظيفي (اختياري)</label><input class="form-control" id="te-jr" value="${Utils.escape(st.jobRole)}" placeholder="slug اختياري" style="direction:ltr;text-align:left"></div>
<div class="form-group"><label class="form-label">القسم *</label><select class="form-control" id="te-dept" ${st.isEdit?'disabled':''}><option value="">-- اختر --</option>${deptOpts}</select></div>
<div class="form-group"><label class="form-label">النوع</label><input class="form-control" value="محزم (بنود)" disabled style="background:#f1f5f9"></div>
</div>
<div style="display:flex;justify-content:space-between;align-items:center;margin:6px 0 10px;padding:10px;border-radius:8px;background:#f8fafc"><strong>مجموع أوزان الأقسام</strong><strong id="te-secsum">—</strong></div>
<div id="te-tree"></div>
<div style="display:flex;gap:8px;margin-top:10px">
<button class="btn btn-secondary btn-sm" data-act="add-section" type="button">➕ إضافة قسم</button>
<button class="btn btn-secondary btn-sm" data-act="redist-sections" type="button">⚖️ إعادة توزيع أوزان الأقسام</button>
</div>
</div>`;
const footer=`<button class="btn btn-secondary" id="te-cancel">إلغاء</button><button class="btn btn-primary" id="te-save">${st.isEdit?'حفظ':'إنشاء'}</button>`;
Modal.show(st.isEdit?'✏️ تعديل نموذج (محزم)':'➕ إضافة نموذج (محزم)', body, footer);
const root=document.getElementById('te-root');
root.addEventListener('input', teOnInput);
root.addEventListener('click', teOnClick);
document.getElementById('te-cancel').addEventListener('click', teClose);
document.getElementById('te-save').addEventListener('click', teSave);
teRenderTree();
}

function teBadge(sum, target){ const t=(target==null?100:teRound(target)); const ok=teRound(sum)===t; return `<span style="color:${ok?'#16a34a':'#dc2626'};font-weight:800">${teRound(sum)} / ${t}</span>`; }

function teRenderTree(){
const st=window._teState; const host=document.getElementById('te-tree'); if(!host) return;
host.innerHTML = st.sections.map((s,si)=>{
const open = s._open!==false;
const subSum = (s.subsections||[]).reduce((a,x)=>a+(parseFloat(x.weight)||0),0);
const subsHtml = (s.subsections||[]).map((sub,bi)=>{
const itemsHtml=(sub.items||[]).map((it,ii)=>`<div style="display:flex;gap:6px;align-items:center;margin:4px 0 4px 0;padding-right:18px">
<input class="form-control" data-s="${si}" data-sub="${bi}" data-it="${ii}" data-f="label" value="${Utils.escape(it.label||'')}" placeholder="نص البند (عربي)" style="flex:1">
<input class="form-control" data-s="${si}" data-sub="${bi}" data-it="${ii}" data-f="key" value="${Utils.escape(it.key||'')}" placeholder="key" dir="ltr" style="width:120px;direction:ltr;text-align:left">
<button class="btn btn-sm btn-danger" data-act="del-item" data-s="${si}" data-sub="${bi}" data-it="${ii}" type="button">🗑</button></div>`).join('');
const noItems=!(sub.items||[]).length?`<div style="color:#b45309;font-size:12px;padding:4px 18px">⚠️ لا بنود — أضف بنداً</div>`:'';
return `<div style="border:1px dashed var(--border);border-radius:6px;padding:8px;margin:6px 0;background:#fff">
<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
<span style="font-size:12px;color:var(--muted)">فرعي</span>
<input class="form-control" data-s="${si}" data-sub="${bi}" data-f="title" value="${Utils.escape(sub.title||'')}" placeholder="عنوان الفرعي (عربي، اختياري)" style="flex:1;min-width:140px">
<input class="form-control" data-s="${si}" data-sub="${bi}" data-f="key" value="${Utils.escape(sub.key||'')}" placeholder="key" dir="ltr" style="width:110px;direction:ltr;text-align:left">
<input type="number" min="0" max="100" step="0.5" class="form-control" data-s="${si}" data-sub="${bi}" data-f="weight" value="${teRound(sub.weight)}" style="width:90px" title="وزن الفرعي">
<button class="btn btn-sm btn-danger" data-act="del-sub" data-s="${si}" data-sub="${bi}" type="button">🗑</button>
</div>
${itemsHtml}${noItems}
<button class="btn btn-sm btn-secondary" data-act="add-item" data-s="${si}" data-sub="${bi}" type="button" style="margin-top:4px">➕ بند</button>
</div>`;
}).join('');
const noSubs=!(s.subsections||[]).length?`<div style="color:#b45309;font-size:12px;padding:4px">⚠️ لا أقسام فرعية — أضف قسماً فرعياً</div>`:'';
return `<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px;background:#f8fafc">
<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
<button class="btn btn-sm btn-secondary" data-act="toggle-sec" data-s="${si}" type="button" style="width:32px">${open?'▾':'▸'}</button>
<input class="form-control" data-s="${si}" data-f="title" value="${Utils.escape(s.title||'')}" placeholder="عنوان القسم (عربي)" style="flex:1;min-width:160px">
<input class="form-control" data-s="${si}" data-f="key" value="${Utils.escape(s.key||'')}" placeholder="key" dir="ltr" style="width:120px;direction:ltr;text-align:left">
<input type="number" min="0" max="100" step="0.5" class="form-control" data-s="${si}" data-f="weight" value="${teRound(s.weight)}" style="width:90px" title="وزن القسم">
<select class="form-control" data-s="${si}" data-f="type" style="width:130px"><option value="non-critical" ${s.type!=='critical'?'selected':''}>non-critical</option><option value="critical" ${s.type==='critical'?'selected':''}>critical</option></select>
<button class="btn btn-sm btn-danger" data-act="del-section" data-s="${si}" type="button">🗑</button>
</div>
<div style="${open?'':'display:none'}">
<div style="display:flex;justify-content:space-between;align-items:center;margin:8px 0;font-size:13px"><span>مجموع أوزان الفرعية (= وزن القسم)</span><span class="te-subsum" data-s="${si}">${teBadge(subSum, s.weight)}</span></div>
${subsHtml}${noSubs}
<div style="display:flex;gap:8px;margin-top:6px">
<button class="btn btn-sm btn-secondary" data-act="add-sub" data-s="${si}" type="button">➕ قسم فرعي</button>
<button class="btn btn-sm btn-secondary" data-act="redist-subs" data-s="${si}" type="button">⚖️ توزيع أوزان الفرعية</button>
</div>
</div></div>`;
}).join('');
teRecalc();
}

function teRecalc(){
const st=window._teState; if(!st) return;
const secEl=document.getElementById('te-secsum');
if(secEl) secEl.innerHTML=teBadge(st.sections.reduce((a,s)=>a+(parseFloat(s.weight)||0),0));
st.sections.forEach((s,si)=>{ const el=document.querySelector('.te-subsum[data-s="'+si+'"]'); if(el) el.innerHTML=teBadge((s.subsections||[]).reduce((a,x)=>a+(parseFloat(x.weight)||0),0), s.weight); });
}

function teOnInput(e){
const st=window._teState; if(!st) return; const t=e.target;
if(t.id==='te-name'){ st.name=t.value; st.dirty=true; return; }
if(t.id==='te-jr'){ st.jobRole=t.value; st.dirty=true; return; }
if(t.id==='te-dept'){ st.deptId=t.value; st.dirty=true; return; }
const f=t.dataset.f; if(!f) return;
const si=+t.dataset.s; const subi=t.dataset.sub!=null?+t.dataset.sub:null; const iti=t.dataset.it!=null?+t.dataset.it:null;
const sec=st.sections[si]; if(!sec) return;
st.dirty=true;
if(iti!=null){ if(sec.subsections[subi]&&sec.subsections[subi].items[iti]) sec.subsections[subi].items[iti][f]=t.value; }
else if(subi!=null){ const sub=sec.subsections[subi]; if(sub){ sub[f]= f==='weight'?teRound(t.value):t.value; if(f==='weight') teRecalc(); } }
else { sec[f]= f==='weight'?teRound(t.value):t.value; if(f==='weight') teRecalc(); }
}

function teRedistSections(){ const st=window._teState; const w=teEqualWeights(st.sections.length); st.sections.forEach((s,i)=>s.weight=w[i]); }
function teRedistSubs(si){ const st=window._teState; const sec=st.sections[si]; const subs=sec.subsections||[]; const n=subs.length; if(!n) return; const W=teRound(sec.weight)||0; const each=teRound(W/n); subs.forEach(s=>s.weight=each); const s2=subs.reduce((a,x)=>a+x.weight,0); subs[n-1].weight=teRound(subs[n-1].weight+(W-s2)); }  // #29: الفرعية تجمع وزن القسم

function teOnClick(e){
const b=e.target.closest('[data-act]'); if(!b) return;
const st=window._teState; if(!st) return;
const act=b.dataset.act; const si=b.dataset.s!=null?+b.dataset.s:null; const subi=b.dataset.sub!=null?+b.dataset.sub:null; const iti=b.dataset.it!=null?+b.dataset.it:null;
if(act==='toggle-sec'){ st.sections[si]._open = !(st.sections[si]._open!==false); teRenderTree(); return; }
let changed=true;
switch(act){
case 'add-section': st.sections.push(teNewSection(st.sections.length)); teRedistSections(); break;
case 'del-section': { const s=st.sections[si]; if(!confirm('حذف القسم «'+(s.title||'—')+'»؟ هذا لا يمكن التراجع عنه قبل الحفظ.')) return; st.sections.splice(si,1); teRedistSections(); break; }
case 'redist-sections': teRedistSections(); break;
case 'add-sub': { const subs=st.sections[si].subsections; subs.push(teNewSub(subs.length)); teRedistSubs(si); break; }
case 'del-sub': { const sub=st.sections[si].subsections[subi]; if(!confirm('حذف القسم الفرعي «'+(sub.title||'—')+'»؟ هذا لا يمكن التراجع عنه قبل الحفظ.')) return; st.sections[si].subsections.splice(subi,1); teRedistSubs(si); break; }
case 'redist-subs': teRedistSubs(si); break;
case 'add-item': { const items=st.sections[si].subsections[subi].items; items.push({ key:'item_'+(items.length+1), label:'' }); break; }
case 'del-item': { const it=st.sections[si].subsections[subi].items[iti]; if(!confirm('حذف البند «'+(it.label||'—')+'»؟ هذا لا يمكن التراجع عنه قبل الحفظ.')) return; st.sections[si].subsections[subi].items.splice(iti,1); break; }
default: changed=false;
}
if(changed){ st.dirty=true; teRenderTree(); }
}

function teClose(){ const st=window._teState; if(st&&st.dirty&&!confirm('هناك تغييرات لم تُحفظ. الخروج بلا حفظ؟')) return; Modal.close(); }

async function teSave(){
const st=window._teState; if(!st) return;
const nm=(st.name||'').trim();
if(!/^[a-z][a-z0-9_]{1,49}$/.test(nm)){ Toast.error('الاسم يجب أن يبدأ بحرف إنجليزي صغير (2–50: حروف صغيرة/أرقام/شرطة سفلية)'); return; }
const jr=(st.jobRole||'').trim();
if(jr && !/^[a-z][a-z0-9_]{1,49}$/.test(jr)){ Toast.error('الدور الوظيفي: صيغة slug غير صحيحة'); return; }
if(!st.isEdit && !st.deptId){ Toast.error('القسم مطلوب'); return; }
if(!st.sections.length){ Toast.error('أضف قسماً واحداً على الأقل'); return; }
// بناء نسخة نظيفة + تحقق عميلي + ملء/تصحيح المفاتيح (بلا حقول انتقالية مثل _open)
const clean=[];
for(let si=0; si<st.sections.length; si++){ const s=st.sections[si];
if(!(s.title||'').trim()){ Toast.error('القسم '+(si+1)+': العنوان مطلوب'); return; }
if(!(s.subsections||[]).length){ Toast.error('القسم «'+s.title+'» بلا أقسام فرعية'); return; }
const subs=[];
for(let bi=0; bi<s.subsections.length; bi++){ const sub=s.subsections[bi];
if(!(sub.items||[]).length){ Toast.error('الفرعي '+(bi+1)+' في «'+s.title+'» بلا بنود'); return; }
const items=[];
for(let ii=0; ii<sub.items.length; ii++){ const it=sub.items[ii];
if(!(it.label||'').trim()){ Toast.error('بند بلا نص في «'+s.title+'»'); return; }
items.push({ key:teValidKey(it.key,'item_'+(ii+1)), label:it.label.trim() }); }
subs.push({ key:teValidKey(sub.key,'sub_'+(bi+1)), title:(sub.title||'').trim(), weight:teRound(sub.weight), items }); }
clean.push({ key:teValidKey(s.key,'section_'+(si+1)), title:s.title.trim(), type:(s.type==='critical'?'critical':'non-critical'), weight:teRound(s.weight), subsections:subs }); }
const secSum=teRound(clean.reduce((a,s)=>a+s.weight,0));
if(secSum!==100){ Toast.error('مجموع أوزان الأقسام = '+secSum+'% (يجب أن يكون 100%)'); return; }
for(const s of clean){ const ss=teRound(s.subsections.reduce((a,x)=>a+x.weight,0)); const sw=teRound(s.weight); if(ss!==sw){ Toast.error('مجموع أوزان الفرعية في «'+s.title+'» = '+ss+'% (يجب أن يساوي وزن القسم = '+sw+'%)'); return; } }
const btn=document.getElementById('te-save');
await submitWithFeedback(btn, 'جارٍ الحفظ...', null, async ()=>{
// تحقق خادمي عبر _validate_template_sections (م25) مع fallback خطأ الصلاحية
const { data:vErr, error:vErrRpc } = await window.sb.rpc('_validate_template_sections', { p_type:'section_based', p_sections:clean });
const permDenied = vErrRpc && (vErrRpc.code==='42501' || /permission denied/i.test(vErrRpc.message||''));
if(vErrRpc && !permDenied){ if(!handleSessionError(vErrRpc.message)) Toast.error('تعذّر التحقق الخادمي: '+vErrRpc.message); return false; }
if(!vErrRpc && vErr){ Toast.error(vErr); return false; }
const tok=(window.getSessionToken?getSessionToken():null);
let data, error;
if(st.isEdit) ({data,error}=await window.sb.rpc('update_template',{p_session_token:tok,p_id:st.id,p_name:nm,p_job_role:jr||null,p_sections:clean}));
else ({data,error}=await window.sb.rpc('create_template',{p_session_token:tok,p_department_id:parseInt(st.deptId),p_name:nm,p_job_role:jr||null,p_template_type:'section_based',p_sections:clean}));
const r=(!error&&Array.isArray(data)&&data[0])?data[0]:(data||null);
if(!r||!r.ok){ const m=(r&&r.message)||(error&&error.message)||'تعذّر الحفظ'; if(!handleSessionError(m)) Toast.error(m); return false; }
try{window._mahzamTpls={};}catch(_){}
st.dirty=false;
if (window.SupabaseSync) SupabaseSync.invalidateTTL('evaluation_templates');   // ★ #66
Modal.close(); Toast.success('تم حفظ النموذج «'+nm+'»'); loadTemplatesCards(); return true;
});
}
async function tmCopy(t){
if(!t) return;
const nm=(prompt('اسم النموذج الجديد (slug إنجليزي):','')||'').trim();
if(!nm) return;
const jr=(prompt('الدور الوظيفي للنسخة (اختياري — اتركه فارغاً):','')||'').trim()||null;
const tok=(window.getSessionToken?getSessionToken():null);
const {data,error}=await window.sb.rpc('copy_template',{p_session_token:tok,p_id:t.id,p_new_name:nm,p_new_job_role:jr});
const r=(!error&&Array.isArray(data)&&data[0])?data[0]:(data||null);
if(!r||!r.ok){const m=(r&&r.message)||(error&&error.message)||'تعذّر النسخ'; if(!handleSessionError(m)) Toast.error(m); return;}
try{window._mahzamTpls={};}catch(_){}
Toast.success('تم نسخ النموذج'); loadTemplatesCards();
}
async function tmSetStatus(id,st){
if(st==='archived' && !confirm('أرشفة النموذج؟ (لا يظهر في القوائم؛ يمكن تفعيله لاحقاً)')) return;
const tok=(window.getSessionToken?getSessionToken():null);
const {data,error}=await window.sb.rpc('set_template_status',{p_session_token:tok,p_id:parseInt(id),p_status:st});
const r=(!error&&Array.isArray(data)&&data[0])?data[0]:(data||null);
if(!r||!r.ok){const m=(r&&r.message)||(error&&error.message)||'تعذّر التحديث'; if(!handleSessionError(m)) Toast.error(m); return;}
try{window._mahzamTpls={};}catch(_){}
Toast.success(r.message||'تم'); loadTemplatesCards();
}
async function tmDelete(id){
if(!confirm('حذف النموذج نهائياً؟ (لا يمكن التراجع)')) return;
const tok=(window.getSessionToken?getSessionToken():null);
const {data,error}=await window.sb.rpc('delete_template',{p_session_token:tok,p_id:parseInt(id)});
const r=(!error&&Array.isArray(data)&&data[0])?data[0]:(data||null);
if(!r||!r.ok){const m=(r&&r.message)||(error&&error.message)||'تعذّر الحذف'; if(!handleSessionError(m)) Toast.error(m); return;}
try{window._mahzamTpls={};}catch(_){}
Toast.success(r.message||'تم الحذف'); loadTemplatesCards();
}
function attachTemplatesTab() {
loadTemplatesCards();
['tm-f-dept','tm-f-type','tm-f-status'].forEach(id=>{ const el=document.getElementById(id); if(el) el.addEventListener('change', renderTemplatesCardsFiltered); });
const add=document.getElementById('tm-add'); if(add) add.addEventListener('click', tmAddNew);
}
function tmAddNew() {
Modal.show('إضافة نموذج — اختر النوع', `<div style="display:flex;gap:12px;flex-wrap:wrap;padding:8px 0">
<button class="btn btn-primary" id="tm-add-sec" style="flex:1;min-width:150px;padding:16px">📋 نموذج محزم<br><span style="font-size:11px;font-weight:400">أقسام / بنود</span></button>
<button class="btn btn-primary" id="tm-add-cg" style="flex:1;min-width:150px;padding:16px">📄 نموذج CG<br><span style="font-size:11px;font-weight:400">PDF / معايير</span></button>
</div>`, `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button>`);
document.getElementById('tm-add-sec').addEventListener('click', ()=>{ Modal.close(); templateEditorModal(null, 'section_based'); });
document.getElementById('tm-add-cg').addEventListener('click', ()=>{ Modal.close(); openCgWizard('new', null); });
}

function renderSettingsForm() {
ensureCriteriaKeys();
const sectionsHTML = CRITERIA.sections.map(s => `
<div class="card">
<div class="card-header">
<div style="flex:1">
<div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:6px">${Utils.escape(s.title)} ${s.type === 'critical' ? '<span class="badge badge-danger">حرج</span>' : '<span class="badge badge-info">غير حرج</span>'}</div>
<div style="font-size:12px;color:var(--muted)">المفتاح: ${s.key} | الوزن: ${s.weight} نقطة | الأقسام الفرعية: ${s.subsections.length}</div>
</div>
<div style="display:flex;gap:8px">
<button class="btn btn-sm btn-primary" data-edit-section="${s.key}">✏️</button>
<button class="btn btn-sm btn-success" data-add-sub="${s.key}">➕ قسم فرعي</button>
${CRITERIA.sections.length > 1 ? `<button class="btn btn-sm btn-danger" data-del-section="${s.key}">🗑️</button>` : ''}
</div>
</div>
<div class="card-body" style="padding:0">
${s.subsections.map(sub => `
<div style="padding:12px 16px;border-bottom:1px solid var(--border);background:#f8fafc">
<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
<div style="flex:1">
<div style="font-weight:700;color:var(--primary)">📁 ${Utils.escape(sub.title)} ${sub.weight ? `<span style="font-weight:400;font-size:12px;color:var(--muted)">(${sub.weight} نقطة)</span>` : ''}</div>
<div style="font-size:11px;color:var(--muted)">${sub.key} - ${sub.items.length} بند</div>
</div>
<div style="display:flex;gap:6px">
<button class="btn btn-sm btn-primary" data-edit-sub="${s.key}|${sub.key}">✏️</button>
<button class="btn btn-sm btn-success" data-add-item="${s.key}|${sub.key}">➕ بند</button>
${s.subsections.length > 1 ? `<button class="btn btn-sm btn-danger" data-del-sub="${s.key}|${sub.key}">🗑️</button>` : ''}
</div>
</div>
${sub.items.map(it => `
<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 14px;background:white;border:1px solid var(--border);border-radius:6px;margin-bottom:6px;gap:10px">
<div style="flex:1;font-size:13px">${Utils.escape(it.label)}</div>
<div style="display:flex;gap:6px">
<button class="btn btn-sm btn-primary" data-edit-item="${s.key}|${sub.key}|${it.key}">✏️</button>
${sub.items.length > 1 ? `<button class="btn btn-sm btn-danger" data-del-item="${s.key}|${sub.key}|${it.key}">🗑️</button>` : ''}
</div>
</div>`).join('')}
</div>`).join('')}
</div>
</div>`).join('');

return `${renderMahzamTemplatesSection()}
<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
<div style="color:var(--muted);font-size:14px">📊 إجمالي: ${CRITERIA.sections.length} قسم | ${CRITERIA.sections.reduce((s,sec) => s + sec.subsections.length, 0)} قسم فرعي | ${CRITERIA.sections.reduce((s,sec) => s + sec.subsections.reduce((ss,sub)=>ss+sub.items.length, 0), 0)} بند</div>
<button class="btn btn-success" id="add-section-btn">➕ إضافة قسم رئيسي</button>
</div>
${sectionsHTML}`;
}

function renderSettingsWeights() {
const totalWeight = CRITERIA.sections.reduce((s,sec) => s+sec.weight, 0);
return `
<div class="alert alert-info">
ℹ️ يجب أن يكون مجموع أوزان الأقسام الرئيسية = <strong>100 نقطة</strong>. الحالي: <strong>${totalWeight}</strong>
</div>
${totalWeight !== 100 ? '<div class="alert alert-warning">⚠️ تحذير: مجموع النقاط لا يساوي 100. هذا قد يؤدي إلى نتائج غير متوقعة.</div>' : ''}
<form id="weights-form">
${CRITERIA.sections.map(s => `
<div class="card">
<div class="card-header">
<div class="card-title">${Utils.escape(s.title)}</div>
<span class="badge ${s.type === 'critical' ? 'badge-danger' : 'badge-info'}">${s.type === 'critical' ? 'حرج' : 'غير حرج'}</span>
</div>
<div class="card-body">
<div class="form-group">
<label class="form-label">وزن القسم الرئيسي (نقطة)</label>
<input type="number" step="0.5" min="0" max="100" class="form-control" name="weight-${s.key}" value="${s.weight}" required>
</div>
${s.type === 'non-critical' ? `
<div style="margin-top:14px">
<div style="font-weight:700;margin-bottom:10px;color:var(--primary)">أوزان الأقسام الفرعية:</div>
<div class="grid grid-2">
${s.subsections.map(sub => `
<div class="form-group">
<label class="form-label">${Utils.escape(sub.title)}</label>
<input type="number" step="0.5" min="0" class="form-control" name="subweight-${s.key}-${sub.key}" value="${sub.weight || 0}" required>
</div>`).join('')}
</div>
<div style="font-size:13px;color:var(--muted);margin-top:6px">مجموع الأقسام الفرعية: ${s.subsections.reduce((sum,sub)=>sum+(sub.weight||0), 0)} نقطة</div>
</div>` : ''}
</div>
</div>`).join('')}
<button type="submit" class="btn btn-primary" style="padding:12px 30px;font-size:15px">💾 حفظ الأوزان</button>
</form>`;
}

function renderSettingsEvals() {
const evals = DB.getEvaluations({});
const rows = evals.map(e => {
const emp = DB.getUser(e.employee_id);
const evr = DB.getUser(e.evaluator_id);
return `<tr>
<td>#${e.id}</td>
<td>${e.communication_type==='chat'?'<span title="محادثة">💬</span> ':e.communication_type==='call'?'<span title="اتصال">📞</span> ':''}${Utils.escape(emp?emp.full_name:'-')}</td>
<td>${Utils.escape(evr?evr.full_name:'-')}</td>
<td>${Utils.formatDate(e.evaluation_date)}</td>
<td>${e.total_score}/100</td>
<td>${Utils.gradeBadge(e.percentage, e.pass_score_snapshot ?? 85)}</td>
<td>
<button class="btn btn-sm btn-primary" data-nav-eval="${e.id}">👁️ عرض</button>
${(!e.template_type || e.template_type === 'section_based' || e.template_type === 'pdf_based_weekly')
  ? `<button class="btn btn-sm btn-warning" data-edit-eval="${e.id}">✏️ تعديل</button>`
  : `<span style="font-size:11px;color:var(--muted)" title="التقييمات الأسبوعية تُعدَّل من صفحة القسم">التعديل من صفحة القسم</span>`}
<button class="btn btn-sm btn-danger" data-del-eval="${e.id}">🗑️ حذف</button>
</td>
</tr>`;
}).join('');

return `
<div class="alert alert-info">ℹ️ من هنا يمكنك تعديل أو حذف أي تقييم سابق. سيتم إرسال إشعار للموظف عند تعديل تقييمه.</div>
<div class="card">
<div class="card-header"><div class="card-title">📝 جميع التقييمات (${evals.length})</div></div>
<table class="table">
<thead><tr><th>#</th><th>الموظف</th><th>المقيِّم</th><th>التاريخ</th><th>الدرجة</th><th>التقدير</th><th>إجراءات</th></tr></thead>
<tbody>${rows || '<tr><td colspan="7" style="text-align:center;padding:20px;color:var(--muted)">لا توجد تقييمات</td></tr>'}</tbody>
</table>
</div>`;
}

// ====== Settings Modal helpers ======
function showSectionModal(editKey=null) {
const ed = editKey ? CRITERIA.sections.find(s => s.key === editKey) : null;
const body = `<form id="sec-form">
<div class="form-group"><label class="form-label">مفتاح القسم (إنجليزي بدون مسافات) *</label><input class="form-control" id="sf-key" required value="${ed?Utils.escape(ed.key):''}" ${ed?'readonly':''} placeholder="section5"></div>
<div class="form-group"><label class="form-label">عنوان القسم *</label><input class="form-control" id="sf-title" required value="${ed?Utils.escape(ed.title):''}"></div>
<div class="form-group"><label class="form-label">النوع *</label>
<select class="form-control" id="sf-type">
<option value="critical" ${ed&&ed.type==='critical'?'selected':''}>حرج (كل البنود يجب أن تكون صحيحة)</option>
<option value="non-critical" ${ed&&ed.type==='non-critical'?'selected':''}>غير حرج (محسوب بالنسبة)</option>
</select></div>
<div class="form-group"><label class="form-label">الوزن (نقطة) *</label><input type="number" step="0.5" min="0" class="form-control" id="sf-weight" required value="${ed?ed.weight:25}"></div>
</form>`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="sf-save">${ed?'حفظ':'إضافة'}</button>`;
Modal.show(ed?'تعديل القسم الرئيسي':'إضافة قسم رئيسي', body, footer);

document.getElementById('sf-save').addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const key = document.getElementById('sf-key').value.trim();
const title = document.getElementById('sf-title').value.trim();
const type = document.getElementById('sf-type').value;
const weight = parseFloat(document.getElementById('sf-weight').value);
if (!key || !title) { Toast.error('يرجى تعبئة كل الحقول'); return false; }
// إعادة الإيجاد من CRITERIA الحالي وقت الحفظ (المرجع الملتقَط قد يتقادم بعد أي مزامنة)
if (editKey) {
const target = CRITERIA.sections.find(s => s.key === editKey);
if (!target) { Toast.error('تعذّر إيجاد القسم'); return false; }
target.title = title; target.type = type; target.weight = weight;
} else {
if (CRITERIA.sections.find(s => s.key === key)) { Toast.error('المفتاح موجود مسبقاً'); return false; }
CRITERIA.sections.push({
key, title, type, weight,
subsections:[{ key:key+'_default', title:'القسم الفرعي الافتراضي', weight: type === 'non-critical' ? weight : undefined, items:[{ key:key+'_default_1', label:'بند جديد - يمكنك تعديله' }] }]
});
}
if (!(await saveCriteriaViaRPC())) return false;
Modal.close();
Toast.success('تم الحفظ');
if (typeof navigate === 'function') navigate('settings', { tab:'form' });
return true;
});
});
}

function showSubsectionModal(sectionKey, editKey=null) {
const sec = CRITERIA.sections.find(s => s.key === sectionKey);
if (!sec) return;
const ed = editKey ? sec.subsections.find(sub => sub.key === editKey) : null;
const isNonCritical = sec.type === 'non-critical';
const body = `<form id="sub-form">
<div class="form-group"><label class="form-label">مفتاح القسم الفرعي *</label><input class="form-control" id="sbf-key" required value="${ed?Utils.escape(ed.key):''}" ${ed?'readonly':''}></div>
<div class="form-group"><label class="form-label">العنوان *</label><input class="form-control" id="sbf-title" required value="${ed?Utils.escape(ed.title):''}"></div>
${isNonCritical ? `<div class="form-group"><label class="form-label">الوزن (نقطة) *</label><input type="number" step="0.5" min="0" class="form-control" id="sbf-weight" required value="${ed?(ed.weight||0):0}"></div>` : ''}
</form>`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="sbf-save">${ed?'حفظ':'إضافة'}</button>`;
Modal.show(ed?'تعديل القسم الفرعي':'إضافة قسم فرعي', body, footer);

document.getElementById('sbf-save').addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const key = document.getElementById('sbf-key').value.trim();
const title = document.getElementById('sbf-title').value.trim();
const weight = isNonCritical ? parseFloat(document.getElementById('sbf-weight').value) : undefined;
if (!key || !title) { Toast.error('يرجى تعبئة كل الحقول'); return false; }
// إعادة إيجاد القسم من CRITERIA الحالي وقت الحفظ (تفادي المرجع المتقادم بعد المزامنة)
const curSec = CRITERIA.sections.find(s => s.key === sectionKey);
if (!curSec) { Toast.error('تعذّر إيجاد القسم'); return false; }
if (editKey) {
const target = curSec.subsections.find(sub => sub.key === editKey);
if (!target) { Toast.error('تعذّر إيجاد القسم الفرعي'); return false; }
target.title = title;
if (isNonCritical) target.weight = weight;
} else {
if (curSec.subsections.find(sub => sub.key === key)) { Toast.error('المفتاح موجود مسبقاً'); return false; }
curSec.subsections.push({ key, title, weight, items:[{ key:key+'_1', label:'بند جديد - يمكنك تعديله' }] });
}
if (!(await saveCriteriaViaRPC())) return false;
Modal.close();
Toast.success('تم الحفظ');
if (typeof navigate === 'function') navigate('settings', { tab:'form' });
return true;
});
});
}

function showItemModal(sectionKey, subKey, editKey=null) {
const sec = CRITERIA.sections.find(s => s.key === sectionKey);
const sub = sec && sec.subsections.find(x => x.key === subKey);
if (!sub) return;
const ed = editKey ? sub.items.find(i => i.key === editKey) : null;
const body = `<form id="item-form">
<div class="form-group"><label class="form-label">مفتاح البند *</label><input class="form-control" id="itf-key" required value="${ed?Utils.escape(ed.key):''}" ${ed?'readonly':''}></div>
<div class="form-group"><label class="form-label">نص البند *</label><textarea class="form-control" id="itf-label" rows="3" required>${ed?Utils.escape(ed.label):''}</textarea></div>
</form>`;
const footer = `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="itf-save">${ed?'حفظ':'إضافة'}</button>`;
Modal.show(ed?'تعديل البند':'إضافة بند جديد', body, footer);

document.getElementById('itf-save').addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const key = document.getElementById('itf-key').value.trim();
const label = document.getElementById('itf-label').value.trim();
if (!key || !label) { Toast.error('يرجى تعبئة كل الحقول'); return false; }
// إعادة إيجاد القسم/الفرعي من CRITERIA الحالي وقت الحفظ (تفادي المرجع المتقادم بعد المزامنة)
const curSec = CRITERIA.sections.find(s => s.key === sectionKey);
const curSub = curSec && curSec.subsections.find(x => x.key === subKey);
if (!curSub) { Toast.error('تعذّر إيجاد القسم الفرعي'); return false; }
if (editKey) {
const target = curSub.items.find(i => i.key === editKey);
if (!target) { Toast.error('تعذّر إيجاد البند'); return false; }
target.label = label;
} else {
if (curSub.items.find(i => i.key === key)) { Toast.error('المفتاح موجود مسبقاً'); return false; }
curSub.items.push({ key, label });
}
if (!(await saveCriteriaViaRPC())) return false;
Modal.close();
Toast.success('تم الحفظ');
if (typeof navigate === 'function') navigate('settings', { tab:'form' });
return true;
});
});
}

// ---- تخصيص نموذج Creative Gene ----
function renderSettingsCg() {
const _r = currentParams.role || '';
const roleOpts = JOB_ROLES.map(([v,l]) => `<option value="${v}" ${v===_r?'selected':''}>${l}</option>`).join('');
return `<div class="card"><div class="card-body"><div class="form-group" style="margin:0"><label class="form-label">النموذج (حسب المسمى الوظيفي)</label>
<select class="form-control" id="cg-role-select" onchange="loadCgSettings(this.value)" style="max-width:320px"><option value="" ${_r?'':'selected'}>🟣 النموذج الافتراضي</option>${roleOpts}</select></div></div></div>
<div id="cg-settings-body"><div class="card"><div class="card-body">⏳ جارٍ تحميل النموذج…</div></div></div>`;
}
async function loadCgSettings(role) {
const host = document.getElementById('cg-settings-body');
if (!host) return;
await loadDepartments();
window._cgEditRole = role || null;
const tpl = await fetchCgRoleTemplate(window._cgEditRole);
if (!tpl) {
const def = await fetchCgRoleTemplate(null);
window._cgEdit = null;
host.innerHTML = `<div class="alert alert-info">لا يوجد نموذج مخصّص لهذا المسمى — سيُستخدم <strong>النموذج الافتراضي</strong> عند التقييم.</div>
${def ? '<button class="btn btn-primary" onclick="createCgRoleTemplate()">➕ إنشاء نموذج مخصّص (نسخ من الافتراضي)</button>' : '<div class="alert alert-danger">لا يوجد نموذج افتراضي</div>'}`;
return;
}
window._cgEdit = JSON.parse(JSON.stringify(tpl.template_jsonb));
if (!Array.isArray(window._cgEdit.criteria)) window._cgEdit.criteria = [];
if (!Array.isArray(window._cgEdit.allowed_action_types)) window._cgEdit.allowed_action_types = ['warning','training','praise','other'];
renderCgEditor();
}
async function createCgRoleTemplate() {
const def = await fetchCgRoleTemplate(null);
if (!def) { Toast.error('لا يوجد نموذج افتراضي'); return; }
window._cgEdit = JSON.parse(JSON.stringify(def.template_jsonb));
if (!Array.isArray(window._cgEdit.criteria)) window._cgEdit.criteria = [];
if (!Array.isArray(window._cgEdit.allowed_action_types)) window._cgEdit.allowed_action_types = ['warning','training','praise','other'];
renderCgEditor();
}
function syncCgInputs() {
const t = window._cgEdit; if (!t) return;
document.querySelectorAll('.cg-crit-name').forEach(inp => { const i=+inp.dataset.i; if (t.criteria[i]) t.criteria[i].name = inp.value; });
document.querySelectorAll('.cg-crit-weight').forEach(inp => { const i=+inp.dataset.i; if (t.criteria[i]) t.criteria[i].weight = parseFloat(inp.value)||0; });
const oh=document.getElementById('cg-obj-hours'); if (oh) t.objection_window_hours = parseInt(oh.value)||48;
const ps=document.getElementById('cg-pdf-size'); if (ps) t.pdf_max_size_mb = parseInt(ps.value)||20;
}
function renderCgEditor() {
const host = document.getElementById('cg-settings-body'); if (!host) return;
const t = window._cgEdit;
const crit = t.criteria || [];
const totalW = crit.reduce((s,c)=> s + (parseFloat(c.weight)||0), 0);
const critRows = crit.map((c,i) => `<div class="card" style="margin-bottom:8px"><div class="card-body" style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
<div class="form-group" style="flex:2;margin:0;min-width:180px"><label class="form-label">اسم المعيار</label><input class="form-control cg-crit-name" data-i="${i}" value="${Utils.escape(c.name||'')}"></div>
<div class="form-group" style="flex:1;margin:0;min-width:90px"><label class="form-label">الوزن %</label><input type="number" min="0" max="100" class="form-control cg-crit-weight" data-i="${i}" value="${c.weight}"></div>
<button class="btn btn-danger cg-crit-del" data-i="${i}">حذف</button>
</div></div>`).join('');
const types = t.allowed_action_types || [];
const typeChips = types.map((ty,i)=>`<span class="badge badge-info" style="margin:2px;font-size:13px">${Utils.escape(actionTypeLabel(ty))} <a href="#" class="cg-type-del" data-i="${i}" style="color:#fff;text-decoration:none">✕</a></span>`).join('') || '<span style="color:var(--muted)">لا يوجد</span>';
host.innerHTML = `
<div class="alert ${totalW===100?'alert-success':'alert-warning'}">مجموع الأوزان: <strong>${totalW}%</strong> ${totalW===100?'✅':'— يجب أن يساوي 100% قبل الحفظ'}</div>
<div class="card"><div class="card-header"><div class="card-title">📊 معايير التقييم</div></div><div class="card-body">
${critRows || '<div class="alert alert-info">لا توجد معايير.</div>'}
<button class="btn btn-secondary" id="cg-add-crit">➕ إضافة معيار</button>
</div></div>
<div class="card"><div class="card-header"><div class="card-title">⚙️ إعدادات متقدمة</div></div><div class="card-body">
<div class="grid grid-2">
<div class="form-group"><label class="form-label">نافذة الاعتراض (ساعات)</label><input type="number" min="1" class="form-control" id="cg-obj-hours" value="${t.objection_window_hours||48}"></div>
<div class="form-group"><label class="form-label">الحد الأقصى لحجم PDF (ميجا) <span style="color:var(--muted);font-size:11px">(الأقصى 20)</span></label><input type="number" min="1" max="20" class="form-control" id="cg-pdf-size" value="${t.pdf_max_size_mb||20}"></div>
</div>
<div class="form-group"><label class="form-label">أنواع الإجراءات المسموحة</label><div id="cg-types" style="margin-bottom:8px">${typeChips}</div>
<div style="display:flex;gap:8px"><input class="form-control" id="cg-new-type" placeholder="كود الإجراء (إنجليزي، مثل: suspension)" style="max-width:260px"><button class="btn btn-secondary" id="cg-add-type">إضافة</button></div>
</div>
</div></div>
<div style="display:flex;justify-content:flex-end"><button class="btn btn-success" id="cg-save-tpl" style="padding:12px 26px">💾 حفظ نموذج Creative Gene</button></div>
<div class="alert alert-info" style="margin-top:12px;font-size:13px">تعديل/حذف/إضافة معيار أو تغيير الأوزان لا يؤثّر على التقييمات السابقة (محفوظة بـ snapshot) — يُطبَّق على التقييمات الجديدة فقط.</div>`;
attachCgEditorHandlers();
}
function attachCgEditorHandlers() {
const addCrit = document.getElementById('cg-add-crit');
if (addCrit) addCrit.addEventListener('click', () => {
Modal.show('إضافة معيار', `
<div class="form-group"><label class="form-label">اسم المعيار *</label><input class="form-control" id="nc-name"></div>
<div class="form-group"><label class="form-label">الوزن % *</label><input type="number" min="0" max="100" class="form-control" id="nc-weight" value="0"></div>
<div class="form-group"><label class="form-label">النوع</label><select class="form-control" id="nc-type"><option value="score">درجة (0-100)</option><option value="percentage">نسبة مئوية</option></select></div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="nc-save">إضافة</button>`);
document.getElementById('nc-save').addEventListener('click', () => {
const name=document.getElementById('nc-name').value.trim(); const weight=parseFloat(document.getElementById('nc-weight').value)||0; const type=document.getElementById('nc-type').value;
if (!name) { Toast.error('اسم المعيار مطلوب'); return; }
syncCgInputs();
const id = 'c_' + name.replace(/[^\w]+/g,'_').toLowerCase() + '_' + (window._cgEdit.criteria.length+1);
window._cgEdit.criteria.push({ id, name, weight, type, min:0, max:100 });
Modal.close(); renderCgEditor();
});
});
document.querySelectorAll('.cg-crit-del').forEach(b => b.addEventListener('click', () => {
if (!confirm('حذف هذا المعيار؟ لن يؤثر على التقييمات السابقة، ولن يظهر في الجديدة.')) return;
syncCgInputs(); window._cgEdit.criteria.splice(+b.dataset.i, 1); renderCgEditor();
}));
const addType = document.getElementById('cg-add-type');
if (addType) addType.addEventListener('click', () => {
const v = (document.getElementById('cg-new-type').value||'').trim().toLowerCase().replace(/\s+/g,'_');
if (!v) { Toast.error('أدخل كود الإجراء'); return; }
syncCgInputs();
if (!window._cgEdit.allowed_action_types.includes(v)) window._cgEdit.allowed_action_types.push(v);
renderCgEditor();
});
document.querySelectorAll('.cg-type-del').forEach(a => a.addEventListener('click', (e) => {
e.preventDefault(); syncCgInputs(); window._cgEdit.allowed_action_types.splice(+a.dataset.i, 1); renderCgEditor();
}));
const save = document.getElementById('cg-save-tpl');
if (save) save.addEventListener('click', async () => {
syncCgInputs();
const t = window._cgEdit;
if (!t.criteria.length) { Toast.error('أضف معياراً واحداً على الأقل'); return; }
if (t.criteria.some(c => !c.name || !c.name.trim())) { Toast.error('كل معيار يحتاج اسماً'); return; }
const totalW = t.criteria.reduce((s,c)=> s + (parseFloat(c.weight)||0), 0);
if (Math.round(totalW) !== 100) { Toast.error(`مجموع الأوزان = ${totalW}% — يجب أن يساوي 100%`); return; }
if ((parseInt(t.pdf_max_size_mb)||20) > 20) { Toast.error('الحد الأقصى المسموح حالياً 20MB. لزيادة السقف يتطلب تعديل bucket من الخادم.'); return; }
await submitWithFeedback(save, 'جاري الحفظ...', null, async () => {
const { data, error } = await window.sb.rpc('upsert_evaluation_template', { p_session_token: cgToken(), p_department_id: cgDeptId(), p_template: t, p_template_type: 'pdf_based_weekly', p_job_role: window._cgEditRole || null });
const r = Array.isArray(data)?data[0]:data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'تعذّر الحفظ'; if(!handleSessionError(m)) Toast.error(m); return false; }
if (window._templates) delete window._templates[cgDeptId()]; if (window._jrCache) delete window._jrCache[cgDeptId()];
if (window.SupabaseSync) SupabaseSync.invalidateTTL('evaluation_templates');   // ★ #66
Toast.success('تم حفظ نموذج Creative Gene'); return true;
});
});
}

function attachSettingsHandlers(tab) {
document.querySelectorAll('[data-nav-settings]').forEach(b => {
b.addEventListener('click', () => navigate('settings', { tab: b.dataset.navSettings }));
});
if (tab === 'cg') { loadCgSettings(currentParams.role || ''); return; }

// م23-هـ: قائمة نماذج محزم + استيراد Excel (تبويب «نموذج محزم» فقط)
if (tab === 'form') {
loadMahzamTemplatesList();
const imp = document.getElementById('mahzam-import-file');
if (imp) imp.addEventListener('change', () => onMahzamImportChange(imp));
}

const reset = document.getElementById('reset-criteria-btn');
if (reset) reset.addEventListener('click', async (e) => {
if (!confirm('سيتم إعادة جميع الإعدادات إلى القيم الافتراضية. هل أنت متأكد؟')) return;
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الاستعادة...', null, async () => {
DB.resetCriteria(); if (!(await saveCriteriaViaRPC())) return false;
Toast.success('تمت استعادة الإعدادات الافتراضية');
if (typeof navigate === 'function') navigate('settings', { tab: 'form' });
return true;
});
});

if (tab === 'form') {
const addSecBtn = document.getElementById('add-section-btn');
if (addSecBtn) addSecBtn.addEventListener('click', () => showSectionModal());

document.querySelectorAll('[data-edit-section]').forEach(b => b.addEventListener('click', () => showSectionModal(b.dataset.editSection)));
document.querySelectorAll('[data-del-section]').forEach(b => b.addEventListener('click', async (e) => {
if (!confirm('سيتم حذف القسم وجميع بنوده. هل أنت متأكد؟')) return;
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحذف...', null, async () => {
CRITERIA.sections = CRITERIA.sections.filter(s => s.key !== b.dataset.delSection);
if (!(await saveCriteriaViaRPC())) return false;
Toast.success('تم الحذف');
if (typeof navigate === 'function') navigate('settings', { tab:'form' });
return true;
});
}));
document.querySelectorAll('[data-add-sub]').forEach(b => b.addEventListener('click', () => showSubsectionModal(b.dataset.addSub)));
document.querySelectorAll('[data-edit-sub]').forEach(b => b.addEventListener('click', () => {
const [sk, subk] = b.dataset.editSub.split('|');
showSubsectionModal(sk, subk);
}));
document.querySelectorAll('[data-del-sub]').forEach(b => b.addEventListener('click', async (e) => {
const [sk, subk] = b.dataset.delSub.split('|');
if (!confirm('سيتم حذف القسم الفرعي وجميع بنوده. هل أنت متأكد؟')) return;
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحذف...', null, async () => {
const s = CRITERIA.sections.find(x => x.key === sk);
s.subsections = s.subsections.filter(x => x.key !== subk);
if (!(await saveCriteriaViaRPC())) return false;
Toast.success('تم الحذف');
if (typeof navigate === 'function') navigate('settings', { tab:'form' });
return true;
});
}));
document.querySelectorAll('[data-add-item]').forEach(b => b.addEventListener('click', () => {
const [sk, subk] = b.dataset.addItem.split('|');
showItemModal(sk, subk);
}));
document.querySelectorAll('[data-edit-item]').forEach(b => b.addEventListener('click', () => {
const [sk, subk, itk] = b.dataset.editItem.split('|');
showItemModal(sk, subk, itk);
}));
document.querySelectorAll('[data-del-item]').forEach(b => b.addEventListener('click', async (e) => {
const [sk, subk, itk] = b.dataset.delItem.split('|');
if (!confirm('هل تريد حذف هذا البند؟')) return;
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الحذف...', null, async () => {
const s = CRITERIA.sections.find(x => x.key === sk);
const sub = s.subsections.find(x => x.key === subk);
sub.items = sub.items.filter(i => i.key !== itk);
if (!(await saveCriteriaViaRPC())) return false;
Toast.success('تم الحذف');
if (typeof navigate === 'function') navigate('settings', { tab:'form' });
return true;
});
}));
}

if (tab === 'weights') {
const form = document.getElementById('weights-form');
if (form) form.addEventListener('submit', async e => {
e.preventDefault();
const btn = form.querySelector('button[type=submit]');
await submitWithFeedback(btn, 'جاري الحفظ...', null, async () => {
const fd = new FormData(form);
CRITERIA.sections.forEach(s => {
const w = parseFloat(fd.get('weight-' + s.key));
if (!isNaN(w)) s.weight = w;
if (s.type === 'non-critical') {
s.subsections.forEach(sub => {
const sw = parseFloat(fd.get(`subweight-${s.key}-${sub.key}`));
if (!isNaN(sw)) sub.weight = sw;
});
}
});
if (!(await saveCriteriaViaRPC())) return false;
Toast.success('تم حفظ الأوزان');
if (typeof navigate === 'function') navigate('settings', { tab:'weights' });
return true;
});
});
}

if (tab === 'evals') {
document.querySelectorAll('[data-nav-eval]').forEach(b => b.addEventListener('click', e => {
e.stopPropagation();
navigate('view-evaluation', { id: parseInt(b.dataset.navEval) });
}));
document.querySelectorAll('[data-edit-eval]').forEach(b => b.addEventListener('click', e => {
e.stopPropagation();
navigate('edit-evaluation', { id: parseInt(b.dataset.editEval) });
}));
document.querySelectorAll('[data-del-eval]').forEach(b => b.addEventListener('click', async e => {
e.stopPropagation();
await handleDeleteEval(b, 'settings', { tab:'evals' });
}));
}
}

// ============================================
// Page Handlers
// ============================================
// ============================================
// إدارة الأقسام والنماذج (م2-ب)
// ============================================
const ROLE_NAMES = { real_estate_marketer:'مسوّق عقاري', designer:'مصمّم', social_media:'سوشيال ميديا', seo:'SEO', content_manager:'مدير محتوى', quality_agent:'موظف جودة' };

function renderDepartments(activeTab, deptId) {
if (currentUser.role !== 'admin' && currentUser.role !== 'quality_officer') return '<div class="alert alert-danger">غير مصرح</div>';
if (!window._departments) { loadDepartments(true).then(() => { if (currentPage === 'departments') navigate('departments', { tab: activeTab, dept: deptId }); }); return '<div class="card"><div class="card-body">⏳ جارٍ التحميل…</div></div>'; }
const isAdmin = currentUser.role === 'admin' || currentUser.role === 'quality_officer';
const tab = activeTab || 'depts';
const tabsBar = `<div style="display:flex;gap:8px;margin-bottom:16px">
<button class="btn btn-sm ${tab==='depts'?'btn-primary':'btn-secondary'}" onclick="navigate('departments',{tab:'depts'})">🗂️ الأقسام</button>
<button class="btn btn-sm ${tab==='templates'?'btn-primary':'btn-secondary'}" onclick="navigate('departments',{tab:'templates',dept:${deptId||'null'}})">📋 نماذج التقييم</button></div>`;
const header = `<div class="page-header"><div><div class="page-title">🗂️ الأقسام والنماذج</div><div class="page-subtitle">إدارة الأقسام ونماذج تقييمها</div></div>
${isAdmin && tab==='depts' ? '<button class="btn btn-primary" onclick="departmentModal()">➕ إضافة قسم</button>' : ''}</div>`;
return header + tabsBar + (tab === 'templates' ? renderTemplatesTab(deptId) : renderDeptsTab(isAdmin));
}
function tmplTypeLabel(t) { return t==='task_based_weekly'?'📅 أسبوعي':(t==='section_based'?'📋 أقسام (بنود)':(t==='pdf_based_weekly'?'📄 PDF (معايير)':'—')); }
function renderDeptsTab(isAdmin) {
const canPass = currentUser.role === 'admin' || currentUser.role === 'quality_officer';
const rows = window._departments.map(d => { const ps = d.pass_score != null ? d.pass_score : 80;
return `<tr>
<td>${deptBadgeHTML(d)}</td><td><code>${Utils.escape(d.code||'-')}</code></td>
<td>${tmplTypeLabel(d.template_type)}</td>
<td style="text-align:center">${d.employee_count} موظف</td>
<td style="text-align:center">${d.templates_count!=null?d.templates_count:'—'} نموذج</td>
<td style="text-align:center"><span class="badge badge-info">مِعيار · 80 / 90 / 100</span></td>
<td>${d.is_active?'<span class="badge badge-success">نشط</span>':'<span class="badge badge-secondary">معطّل</span>'}</td>
<td>${isAdmin?`<button class="btn btn-sm btn-warning" onclick="departmentModal(${d.id})">تعديل</button> <button class="btn btn-sm ${d.is_active?'btn-danger':'btn-success'}" onclick="setDeptActive(${d.id},${!d.is_active})">${d.is_active?'تعطيل':'تفعيل'}</button>`:'—'}</td>
</tr>`; }).join('') || '<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--muted)">لا توجد أقسام</td></tr>';
return `<div class="card"><div style="overflow-x:auto"><table class="table"><thead><tr><th>القسم</th><th>الكود</th><th>نوع النموذج</th><th style="text-align:center">الموظفون</th><th style="text-align:center">النماذج</th><th style="text-align:center">مقياس النتائج</th><th>الحالة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function editPassScore(deptId) {
if (!(currentUser.role==='admin'||currentUser.role==='quality_officer')) { Toast.error('غير مصرح'); return; }
const d = (window._departments||[]).find(x=>x.id===deptId); if(!d){ Toast.error('القسم غير موجود'); return; }
const ps = d.pass_score!=null?d.pass_score:80;
Modal.show('درجة نجاح — '+Utils.escape(d.name), `
<div class="alert alert-info" style="font-size:13px">الموظف الذي يحصل على درجة <b>أقل</b> من هذا الرقم يُعتبر راسباً. التغيير يُعيد حساب حالة كل التقييمات (القديمة والجديدة) لهذا القسم فوراً.</div>
<div class="form-group"><label class="form-label">درجة النجاح (0 - 100) *</label><input type="number" min="0" max="100" class="form-control" id="ps-val" value="${ps}"></div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="ps-save">حفظ</button>`);
document.getElementById('ps-save').addEventListener('click', async () => {
const v = parseInt(document.getElementById('ps-val').value);
if (!(v>=0 && v<=100)) { Toast.error('أدخل رقماً بين 0 و100'); return; }
const { data, error } = await window.sb.rpc('set_department_pass_score', { p_session_token: cgToken(), p_department_id: deptId, p_pass_score: v });
const r = Array.isArray(data)?data[0]:data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'تعذّر الحفظ'; if(!handleSessionError(m)) Toast.error(m); return; }
Modal.close(); Toast.success('تم تحديث درجة النجاح'); invalidateDashCache(); await loadDepartments(true); navigate('departments',{tab:'depts'});
});
}
function departmentModal(id) {
const d = id ? window._departments.find(x => x.id === id) : null;
Modal.show(d?'تعديل قسم':'إضافة قسم', `
<div class="form-group"><label class="form-label">اسم القسم *</label><input class="form-control" id="dp-name" value="${d?Utils.escape(d.name):''}"></div>
<div class="form-group"><label class="form-label">الكود</label><input class="form-control" id="dp-code" value="${d?Utils.escape(d.code||''):''}"></div>
<div class="form-group"><label class="form-label">الوصف</label><input class="form-control" id="dp-desc" value="${d?Utils.escape(d.description||''):''}"></div>`,
`<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button><button class="btn btn-primary" id="dp-save">حفظ</button>`);
document.getElementById('dp-save').addEventListener('click', async () => {
const name = document.getElementById('dp-name').value.trim();
if (!name) { Toast.error('اسم القسم مطلوب'); return; }
const tok = window.getSessionToken ? getSessionToken() : null;
const args = { p_session_token: tok, p_name: name, p_code: document.getElementById('dp-code').value.trim()||null, p_description: document.getElementById('dp-desc').value.trim()||null };
if (id) args.p_id = id;
try {
const { data, error } = await window.sb.rpc(id?'update_department':'create_department', args);
const r = Array.isArray(data) ? data[0] : data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'خطأ'; if(!handleSessionError(m)) Toast.error(m); return; }
Modal.close(); Toast.success('تم الحفظ'); await loadDepartments(true); navigate('departments',{tab:'depts'});
} catch (e) { Toast.error(e.message); }
});
}
function setDeptActive(id, active) {
if (!confirm(active?'تفعيل هذا القسم؟':'تعطيل هذا القسم؟')) return;
const tok = window.getSessionToken ? getSessionToken() : null;
window.sb.rpc('set_department_active', { p_session_token: tok, p_id: id, p_active: active }).then(async ({data,error}) => {
const r = Array.isArray(data) ? data[0] : data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'خطأ'; if(!handleSessionError(m)) Toast.error(m); return; }
Toast.success('تم'); await loadDepartments(true); navigate('departments',{tab:'depts'});
}).catch(e => Toast.error(e.message));
}
function renderTemplatesTab(deptId) {
return renderTemplatesManagement();   // م24-ج: بطاقات موحّدة (list_templates) بدل الشجرة القديمة
}
function cgRoleArabic(jr) { return jr ? ((JOB_ROLES.find(x => x[0] === jr)||[])[1] || jr) : 'النموذج الافتراضي'; }
async function loadTemplatesTree() {
return loadTemplatesCards();   // م24-ج: موحّد على بطاقات list_templates (المعالج CG يستدعيه للتحديث)
const host = document.getElementById('tmpl-tree'); if (!host) return;
await loadDepartments();
let tmpls = [];
try { const { data } = await window.secureRead('evaluation_templates').select('id,department_id,job_role,template_type,version,is_active,template_jsonb'); tmpls = data || []; } catch(_){}
const byDept = {}; tmpls.forEach(t => { (byDept[t.department_id] = byDept[t.department_id]||[]).push(t); });
let html = '';
(window._departments||[]).forEach(d => {
const isCg = d.code === 'creative_gen';
const list = (byDept[d.id]||[]).sort((a,b) => (a.job_role?1:0)-(b.job_role?1:0) || String(a.job_role||'').localeCompare(String(b.job_role||'')));
if (isCg) { html += cgTemplatesCardHTML(d, list); return; }
// محزم/أخرى: عرض بسيط (النماذج الفعّالة) يقود لإعدادات النموذج
const items = list.filter(t=>t.is_active).map(t => `<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid var(--border)">
<div>📄 <strong>${t.job_role?'نموذج '+Utils.escape(cgRoleArabic(t.job_role)):'النموذج الافتراضي'}</strong> <span style="color:var(--muted);font-size:12px">v${t.version}</span></div>
<div>${cgTemplateCanManage()?`<button class="btn btn-sm btn-warning" onclick="navigate('settings',{tab:'form'})">تعديل</button>`:'<span style="color:var(--muted)">عرض فقط</span>'}</div>
</div>`).join('') || '<div style="padding:14px;color:var(--muted)">لا نماذج</div>';
html += `<div class="card" style="margin-bottom:16px;border-top:4px solid #1976d2"><div class="card-header"><div class="card-title">📊 ${Utils.escape(d.name)} <span style="font-size:12px;color:var(--muted);font-weight:400">${tmplTypeLabel(d.template_type)} · ${list.filter(t=>t.is_active).length} نموذج</span></div></div><div class="card-body" style="padding:0">${items}</div></div>`;
});
host.innerHTML = html || '<div class="alert alert-info">لا توجد أقسام.</div>';
}

// ===== مدير نماذج Creative Gene (جدول + Wizard) =====
function cgTemplateCanManage() { return currentUser.role === 'admin' || currentUser.role === 'quality_officer'; }
function tplJsonb(t) { return (t && t.template_jsonb) || {}; }
function tplName(t) { return tplJsonb(t).name || (t.job_role ? 'نموذج '+cgRoleArabic(t.job_role) : 'النموذج الافتراضي'); }
function tplJobTitle(t) { return tplJsonb(t).job_title || (t.job_role ? cgRoleArabic(t.job_role) : '—'); }
function tplCriteria(t) { const c = tplJsonb(t).criteria; return Array.isArray(c) ? c : []; }
function tplWeightSum(t) { return tplCriteria(t).reduce((s,c)=>s+(parseFloat(c.weight)||0),0); }
function cgTemplatesCardHTML(d, list) {
const manage = cgTemplateCanManage();
const rows = list.map(t => {
const crit = tplCriteria(t), sum = Math.round(tplWeightSum(t)*100)/100;
const sumBadge = Math.round(sum)===100 ? `<span class="badge badge-success">${sum}</span>` : `<span class="badge badge-danger">${sum}</span>`;
const statusBadge = t.is_active ? '<span class="badge badge-success">مفعّل</span>' : '<span class="badge badge-secondary">معطّل</span>';
const isDefault = !t.job_role;
const jr = t.job_role ? `<code dir="ltr">${Utils.escape(t.job_role)}</code>` : '<span style="color:var(--muted)">— (افتراضي)</span>';
let actions = '';
if (manage) {
actions += `<button class="btn btn-sm btn-warning" onclick="openCgWizard('edit','${t.job_role||''}')">✏️ تعديل</button>`;
actions += ` <button class="btn btn-sm btn-secondary" onclick="openCgWizard('duplicate','${t.job_role||''}')">⧉ نسخ</button>`;
if (!isDefault) {
actions += ` <button class="btn btn-sm ${t.is_active?'btn-secondary':'btn-success'}" onclick="cgTemplateToggle('${t.job_role}',${!t.is_active})">${t.is_active?'⏸ تعطيل':'▶ تفعيل'}</button>`;
actions += ` <button class="btn btn-sm btn-danger" onclick="cgTemplateDelete('${t.job_role}','${Utils.escape(tplJobTitle(t)).replace(/'/g,'')}')">🗑 حذف</button>`;
}
} else actions = '<span style="color:var(--muted)">عرض فقط</span>';
return `<tr><td><strong>${Utils.escape(tplName(t))}</strong></td><td>${Utils.escape(tplJobTitle(t))}</td><td>${jr}</td><td style="text-align:center">${crit.length}</td><td style="text-align:center">${sumBadge}</td><td>${statusBadge}</td><td style="white-space:nowrap">${actions}</td></tr>`;
}).join('') || '<tr><td colspan="7" style="text-align:center;padding:20px;color:var(--muted)">لا نماذج</td></tr>';
const addBtn = manage ? `<button class="btn btn-primary" onclick="openCgWizard('new',null)">➕ إضافة نموذج جديد</button>` : '';
return `<div class="card" style="margin-bottom:16px;border-top:4px solid #1D5BD8">
<div class="card-header" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px"><div class="card-title">🎨 ${Utils.escape(d.name)} <span style="font-size:12px;color:var(--muted);font-weight:400">نماذج PDF · ${list.length}</span></div>${addBtn}</div>
<div style="overflow-x:auto"><table class="table"><thead><tr><th>اسم النموذج</th><th>المسمى الوظيفي</th><th>job_role</th><th style="text-align:center">المعايير</th><th style="text-align:center">مجموع الأوزان</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>${rows}</tbody></table></div>
</div>`;
}
const CG_DEFAULT_CRIT = [{name:'الجودة',weight:30},{name:'الإبداع',weight:25},{name:'الالتزام بالبريف',weight:20},{name:'العرض والتقديم',weight:15},{name:'التسليم في الوقت',weight:10}];
async function openCgWizard(mode, jobRole) {
if (!cgTemplateCanManage()) { Toast.error('غير مصرح'); return; }
let tpl = { name:'', job_title:'', job_role:'', criteria:[], allowed_action_types:['warning','training','praise','other'], objection_window_hours:48, pdf_max_size_mb:20 };
if (mode === 'new') {
tpl.criteria = CG_DEFAULT_CRIT.map((c,i)=>({ id:'c'+(i+1), name:c.name, weight:c.weight, type:'score', min:0, max:100 }));
} else {
const src = await fetchCgRoleTemplate(jobRole || null);
if (!src) { Toast.error('النموذج غير موجود'); return; }
const tj = src.template_jsonb || {};
tpl.name = tj.name || (jobRole ? 'نموذج '+cgRoleArabic(jobRole) : 'النموذج الافتراضي');
tpl.job_title = tj.job_title || (jobRole ? cgRoleArabic(jobRole) : '');
tpl.job_role = jobRole || '';
tpl.criteria = (Array.isArray(tj.criteria)?tj.criteria:[]).map((c,i)=>({ id:c.id||('c'+(i+1)), name:c.name||'', weight:parseFloat(c.weight)||0, type:c.type||'score', min:c.min!=null?c.min:0, max:c.max!=null?c.max:100 }));
tpl.allowed_action_types = Array.isArray(tj.allowed_action_types)?tj.allowed_action_types:tpl.allowed_action_types;
tpl.objection_window_hours = tj.objection_window_hours||48;
tpl.pdf_max_size_mb = tj.pdf_max_size_mb||20;
if (mode === 'duplicate') { tpl.name = tpl.name+' (نسخة)'; tpl.job_role=''; tpl.job_title=''; }
}
window._cgWiz = { mode, origRole: (mode==='edit'?(jobRole||''):null), step:1, tpl };
cgWizShow();
}
function cgWizShow() {
const w = window._cgWiz; if (!w) return;
const titles = { new:'➕ نموذج Creative Gene جديد', edit:'✏️ تعديل نموذج', duplicate:'⧉ نسخ نموذج' };
const stepLabel = ['1. البيانات الأساسية','2. المعايير والأوزان','3. المعاينة والحفظ'][w.step-1];
let body = `<div style="display:flex;gap:6px;margin-bottom:12px">${[1,2,3].map(s=>`<div style="flex:1;height:6px;border-radius:3px;background:${s<=w.step?'#1D5BD8':'#e2e8f0'}"></div>`).join('')}</div><div style="font-weight:700;margin-bottom:12px;color:#1D5BD8">${stepLabel}</div>`;
body += w.step===1 ? cgWizStep1HTML() : w.step===2 ? cgWizStep2HTML() : cgWizStep3HTML();
let footer = '';
if (w.step>1) footer += `<button class="btn btn-secondary" id="wiz-back">→ السابق</button>`;
footer += `<button class="btn btn-secondary" onclick="Modal.close()">إلغاء</button>`;
footer += w.step<3 ? `<button class="btn btn-primary" id="wiz-next">التالي ←</button>` : `<button class="btn btn-success" id="wiz-save">💾 حفظ النموذج</button>`;
Modal.show(titles[w.mode], body, footer);
cgWizAttach();
}
function cgWizStep1HTML() {
const w = window._cgWiz, t = w.tpl, locked = (w.mode==='edit');
return `<div class="form-group"><label class="form-label">اسم النموذج *</label><input class="form-control" id="wiz-name" value="${Utils.escape(t.name||'')}" placeholder="مثال: نموذج مصوّر فيديو"></div>
<div class="form-group"><label class="form-label">المسمى الوظيفي (بالعربي) *</label><input class="form-control" id="wiz-jtitle" value="${Utils.escape(t.job_title||'')}" placeholder="مثال: مصوّر فيديو"></div>
<div class="form-group"><label class="form-label">المعرّف التقني (job_role) * <span title="معرّف إنجليزي فريد بأحرف صغيرة وأرقام و_ فقط — يربط الموظف بالنموذج ولا يظهر للموظفين" style="cursor:help;color:#1D5BD8">ⓘ</span></label>
<input class="form-control" id="wiz-jrole" dir="ltr" value="${Utils.escape(t.job_role||'')}" placeholder="videographer" ${locked?'disabled style="background:#f1f5f9;color:#64748b"':''}>
${locked?'<div style="font-size:12px;color:var(--muted);margin-top:4px">🔒 لا يمكن تغيير المعرّف التقني لنموذج موجود (يحافظ على ربط التقييمات)</div>':'<button type="button" class="btn btn-sm btn-secondary" id="wiz-gen" style="margin-top:6px">توليد من الاسم</button>'}</div>`;
}
function cgWizStep2HTML() {
const w = window._cgWiz, crit = w.tpl.criteria;
const sum = Math.round(crit.reduce((s,c)=>s+(parseFloat(c.weight)||0),0)*100)/100, ok = Math.round(sum)===100;
const rows = crit.map((c,i)=>`<tr><td><input class="form-control wiz-cname" data-i="${i}" value="${Utils.escape(c.name||'')}" placeholder="اسم المعيار"></td><td style="width:120px"><input type="number" min="0" max="100" step="0.5" class="form-control wiz-cw" data-i="${i}" value="${c.weight}"></td><td style="width:52px"><button class="btn btn-sm btn-danger wiz-cdel" data-i="${i}">🗑</button></td></tr>`).join('');
return `<div style="overflow-x:auto"><table class="table"><thead><tr><th>اسم المعيار</th><th>الوزن</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
<button type="button" class="btn btn-secondary btn-sm" id="wiz-addcrit">➕ إضافة معيار</button>
<div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding:12px;border-radius:8px;background:${ok?'#f0fdf4':'#fef2f2'}"><strong>مجموع الأوزان</strong><strong id="wiz-sum" style="font-size:22px;color:${ok?'#16a34a':'#dc2626'}">${sum} / 100</strong></div>
<div id="wiz-sum-note" style="font-size:12px;margin-top:4px;color:${ok?'#16a34a':'#dc2626'}">${ok?'✓ المجموع صحيح':'⚠️ يجب أن يساوي المجموع 100 قبل الحفظ'}</div>`;
}
function cgWizStep3HTML() {
const w = window._cgWiz, t = w.tpl;
const sum = Math.round(t.criteria.reduce((s,c)=>s+(parseFloat(c.weight)||0),0)*100)/100;
const rows = t.criteria.map(c=>`<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed var(--border)"><span>${Utils.escape(c.name||'—')}</span><strong>0 - ${c.weight}</strong></div>`).join('');
const warn = (w.mode!=='new') ? '<div class="alert alert-info" style="margin-top:12px;font-size:13px">ℹ️ التعديلات ستُطبَّق على التقييمات الجديدة فقط، والتقييمات السابقة تحتفظ بالنموذج القديم (snapshot).</div>' : '';
return `<div class="card"><div class="card-header"><div class="card-title">📄 ${Utils.escape(t.name||'—')} <span style="font-size:12px;color:var(--muted);font-weight:400">(كما سيراها موظف الجودة)</span></div></div><div class="card-body">
<div style="margin-bottom:10px;font-size:13px">المسمى الوظيفي: <strong>${Utils.escape(t.job_title||'—')}</strong> · المعرّف: <code dir="ltr">${Utils.escape(t.job_role||'—')}</code></div>
<div style="font-weight:700;margin-bottom:6px">المعايير (${t.criteria.length}) — الدرجة القصوى لكل معيار:</div>${rows}
<div style="display:flex;justify-content:space-between;padding-top:8px;margin-top:6px;border-top:2px solid var(--border)"><strong>المجموع</strong><strong style="color:var(--primary)">${sum} / 100</strong></div>
</div></div>${warn}`;
}
function cgWizSyncStep1() { const w=window._cgWiz;
const n=document.getElementById('wiz-name'), jt=document.getElementById('wiz-jtitle'), jr=document.getElementById('wiz-jrole');
if(n) w.tpl.name=n.value.trim(); if(jt) w.tpl.job_title=jt.value.trim();
if(jr && !jr.disabled) w.tpl.job_role=jr.value.trim().toLowerCase();
}
function cgWizSyncStep2() { const w=window._cgWiz;
document.querySelectorAll('.wiz-cname').forEach(i=>{const k=+i.dataset.i; if(w.tpl.criteria[k]) w.tpl.criteria[k].name=i.value;});
document.querySelectorAll('.wiz-cw').forEach(i=>{const k=+i.dataset.i; if(w.tpl.criteria[k]) w.tpl.criteria[k].weight=parseFloat(i.value)||0;});
}
function cgWizAttach() {
const w = window._cgWiz;
const back=document.getElementById('wiz-back'); if(back) back.addEventListener('click',()=>{ if(w.step===2)cgWizSyncStep2(); if(w.step===1)cgWizSyncStep1(); w.step--; cgWizShow(); });
const next=document.getElementById('wiz-next'); if(next) next.addEventListener('click',cgWizNext);
const save=document.getElementById('wiz-save'); if(save) save.addEventListener('click',cgWizSave);
if(w.step===1){ const gen=document.getElementById('wiz-gen'); if(gen) gen.addEventListener('click',()=>{ const src=(document.getElementById('wiz-jtitle').value||document.getElementById('wiz-name').value||''); document.getElementById('wiz-jrole').value = src.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,''); }); }
if(w.step===2){
const add=document.getElementById('wiz-addcrit'); if(add) add.addEventListener('click',()=>{ cgWizSyncStep2(); w.tpl.criteria.push({id:'c_'+Date.now(),name:'',weight:0,type:'score',min:0,max:100}); cgWizShow(); });
document.querySelectorAll('.wiz-cdel').forEach(b=>b.addEventListener('click',()=>{ cgWizSyncStep2(); w.tpl.criteria.splice(+b.dataset.i,1); cgWizShow(); }));
const recompute=()=>{ cgWizSyncStep2(); const sum=Math.round(w.tpl.criteria.reduce((s,c)=>s+(parseFloat(c.weight)||0),0)*100)/100, ok=Math.round(sum)===100; const el=document.getElementById('wiz-sum'), note=document.getElementById('wiz-sum-note'); if(el){el.textContent=sum+' / 100'; el.style.color=ok?'#16a34a':'#dc2626';} if(note){note.textContent=ok?'✓ المجموع صحيح':'⚠️ يجب أن يساوي المجموع 100 قبل الحفظ'; note.style.color=ok?'#16a34a':'#dc2626';} };
document.querySelectorAll('.wiz-cw').forEach(i=>i.addEventListener('input',recompute));
}
}
function cgWizNext() {
const w = window._cgWiz;
if(w.step===1){ cgWizSyncStep1();
if(!w.tpl.name){ Toast.error('اسم النموذج مطلوب'); return; }
if(!w.tpl.job_title){ Toast.error('المسمى الوظيفي مطلوب'); return; }
if(w.mode!=='edit'){ if(!w.tpl.job_role){ Toast.error('المعرّف التقني (job_role) مطلوب'); return; } if(!/^[a-z0-9_]+$/.test(w.tpl.job_role)){ Toast.error('المعرّف التقني: أحرف إنجليزية صغيرة وأرقام و_ فقط'); return; } }
w.step=2; cgWizShow(); return;
}
if(w.step===2){ cgWizSyncStep2();
if(!w.tpl.criteria.length){ Toast.error('أضف معياراً واحداً على الأقل'); return; }
if(w.tpl.criteria.some(c=>!c.name||!c.name.trim())){ Toast.error('كل معيار يحتاج اسماً'); return; }
const sum=Math.round(w.tpl.criteria.reduce((s,c)=>s+(parseFloat(c.weight)||0),0));
if(sum!==100){ Toast.error(`مجموع الأوزان = ${sum} — يجب أن يساوي 100`); return; }
w.step=3; cgWizShow(); return;
}
}
async function cgWizSave() {
const w = window._cgWiz, t = w.tpl;
const sum = Math.round(t.criteria.reduce((s,c)=>s+(parseFloat(c.weight)||0),0));
if(!t.name||!t.job_title){ w.step=1; cgWizShow(); Toast.error('أكمل البيانات الأساسية'); return; }
if(sum!==100){ w.step=2; cgWizShow(); Toast.error('مجموع الأوزان يجب أن يساوي 100'); return; }
// م25: تحقق أوزان/بنية خادمي عبر _validate_template_sections (نفس منطق section_based) — قبل الحفظ، يغطّي new+edit
{ const { data: vErr, error: vErrRpc } = await window.sb.rpc('_validate_template_sections', { p_type:'pdf_based_weekly', p_sections:t.criteria });
  // fallback: قبل تنفيذ GRANT (SQL 38) ترجع «permission denied» → نتجاهلها ونتابع بالتحقق العميلي فقط (سلوك ما قبل م25)
  const permDenied = vErrRpc && (vErrRpc.code==='42501' || /permission denied/i.test(vErrRpc.message||''));
  if(vErrRpc && !permDenied){ if(!handleSessionError(vErrRpc.message)) Toast.error('تعذّر التحقق الخادمي: '+vErrRpc.message); return; }
  if(!vErrRpc && vErr){ w.step=2; cgWizShow(); Toast.error(vErr); return; } }
const payload = { name:t.name, job_title:t.job_title, job_role:(w.mode==='edit'?(w.origRole||null):(t.job_role||null)), criteria:t.criteria, allowed_action_types:t.allowed_action_types, objection_window_hours:t.objection_window_hours||48, pdf_max_size_mb:t.pdf_max_size_mb||20 };
const btn = document.getElementById('wiz-save');
await submitWithFeedback(btn, 'جارٍ الحفظ...', null, async () => {
let data, error;
if(w.mode==='edit'){ ({data,error} = await window.sb.rpc('upsert_evaluation_template',{ p_session_token:cgToken(), p_department_id:cgDeptId(), p_template:payload, p_template_type:'pdf_based_weekly', p_job_role:(w.origRole||null) })); }
else { ({data,error} = await window.sb.rpc('create_cg_template',{ p_session_token:cgToken(), p_department_id:cgDeptId(), p_job_role:t.job_role, p_template:payload })); }
const r = Array.isArray(data)?data[0]:data;
if(error || !r || !r.ok){ const m=(r&&r.message)||(error&&error.message)||'تعذّر الحفظ'; if(!handleSessionError(m)) Toast.error(m); return false; }
if(window._templates) delete window._templates[cgDeptId()]; if(window._jrCache) delete window._jrCache[cgDeptId()];
if (window.SupabaseSync) SupabaseSync.invalidateTTL('evaluation_templates');   // ★ #66
Modal.close(); Toast.success(w.mode==='edit'?'تم تحديث النموذج (يُطبَّق على التقييمات الجديدة فقط)':'تم إنشاء النموذج بنجاح'); loadTemplatesTree(); return true;
});
}
function cgTemplateToggle(jobRole, active) {
if(!confirm(active?`تفعيل نموذج «${jobRole}»؟`:`تعطيل نموذج «${jobRole}»؟\n\nلن يُستخدم في التقييمات الجديدة (يعود الموظفون للنموذج الافتراضي).`)) return;
window.sb.rpc('set_cg_template_active',{ p_session_token:cgToken(), p_department_id:cgDeptId(), p_job_role:jobRole, p_active:active }).then(({data,error})=>{
const r=Array.isArray(data)?data[0]:data;
if(error||!r||!r.ok){ const m=(r&&r.message)||(error&&error.message)||'خطأ'; if(!handleSessionError(m)) Toast.error(m); return; }
if(window._templates) delete window._templates[cgDeptId()]; if(window._jrCache) delete window._jrCache[cgDeptId()];
Toast.success('تم'); loadTemplatesTree();
}).catch(e=>Toast.error(e.message));
}
async function cgTemplateDelete(jobRole, jobTitle) {
const ok = await confirmDanger(`حذف نموذج «${Utils.escape(jobTitle||jobRole)}» نهائياً؟<br>إن كان مستخدماً في تقييمات سابقة فسيُمنع الحذف — عندها استخدم <b>التعطيل</b> بدلاً منه.`, '🗑️ حذف النموذج');
if(!ok) return;
const { data, error } = await window.sb.rpc('delete_evaluation_template',{ p_session_token:cgToken(), p_department_id:cgDeptId(), p_job_role:jobRole });
const r = Array.isArray(data)?data[0]:data;
if(error||!r||!r.ok){ const m=(r&&r.message)||(error&&error.message)||'تعذّر الحذف'; if(!handleSessionError(m)) Toast.error(m); return; }
if(window._templates) delete window._templates[cgDeptId()]; if(window._jrCache) delete window._jrCache[cgDeptId()];
Toast.success('تم حذف النموذج'); loadTemplatesTree();
}
async function deleteCgRoleTemplate(jobRole) {
if (!confirm(`حذف نموذج «${cgRoleArabic(jobRole)}»؟\n\nالتقييمات السابقة محفوظة بـ snapshot ولن تتأثّر. التقييمات الجديدة لهذا المسمى ستستخدم النموذج الافتراضي.`)) return;
const { data, error } = await window.sb.rpc('delete_evaluation_template', { p_session_token: cgToken(), p_department_id: cgDeptId(), p_job_role: jobRole });
const r = Array.isArray(data)?data[0]:data;
if (error || !r || !(r.ok===true || r===true)) { const m=(r&&r.message)||(error&&error.message)||'تعذّر الحذف'; if(!handleSessionError(m)) Toast.error(m); return; }
Toast.success('تم حذف النموذج'); loadTemplatesTree();
}
async function saveTaskTargets(deptId) {
const t = window._templates[deptId];
const tj = JSON.parse(JSON.stringify(t.template));
document.querySelectorAll('[data-tgt]').forEach(inp => {
const parts = inp.dataset.tgt.split('|'), role = parts[0], kid = parts[1];
const val = inp.value !== '' ? parseFloat(inp.value) : null;
const kpi = (tj.role_kpis[role]||[]).find(x => x.id === kid);
if (kpi) kpi.target = val;
});
const tok = window.getSessionToken ? getSessionToken() : null;
try {
const { data, error } = await window.sb.rpc('upsert_evaluation_template', { p_session_token: tok, p_department_id: deptId, p_template: tj, p_template_type: 'task_based_weekly' });
const r = Array.isArray(data) ? data[0] : data;
if (error || !r || !r.ok) { const m=(r&&r.message)||(error&&error.message)||'خطأ'; if(!handleSessionError(m)) Toast.error(m); return; }
if (window.SupabaseSync) SupabaseSync.invalidateTTL('evaluation_templates');   // ★ #66
Toast.success('تم حفظ الأهداف'); if (window._templates) delete window._templates[deptId]; navigate('departments',{tab:'templates',dept:deptId});
} catch (e) { Toast.error(e.message); }
}

function attachPageHandlers(page) {
// حمّل الأقسام مرّة واحدة لتظهر بنود Creative Gene الصحيحة في القائمة (عزل مشرفي محزم)
if (!window._departments) { loadDepartments(true).then(() => { if (typeof navigate === 'function' && currentPage === page) navigate(page, currentParams); }); }
[...document.querySelectorAll('[data-nav-eval]')].filter(el => !el.closest('#eval-table')).forEach(el => {   // ★ #61: eval-table يُدار بالتفويض (منع double-fire)
el.addEventListener('click', e => {
if (e.target.dataset && (e.target.dataset.delEval || e.target.dataset.viewEmp)) return;
navigate('view-evaluation', { id: parseInt(el.dataset.navEval) });
});
});

// Navigation: data-view-emp works globally (dashboard, KPIs) — ★ #62: يُستثنى #emp-table (يُدار بتفويض tbody؛ يمنع double-fire)
[...document.querySelectorAll('[data-view-emp]')].filter(el => !el.closest('#emp-table')).forEach(el => {
el.addEventListener('click', e => { e.stopPropagation(); navigate('view-employee', { id: parseInt(el.dataset.viewEmp) }); });
});

// Navigation: objections / new-objection
document.querySelectorAll('[data-nav-obj]').forEach(el => {
el.addEventListener('click', e => { e.stopPropagation(); navigate('view-objection', { id: parseInt(el.dataset.navObj) }); });
});
document.querySelectorAll('[data-view-obj]').forEach(el => {
el.addEventListener('click', e => { e.stopPropagation(); navigate('view-objection', { id: parseInt(el.dataset.viewObj) }); });
});
document.querySelectorAll('[data-nav-newobj]').forEach(el => {
el.addEventListener('click', e => { e.stopPropagation(); navigate('new-objection', { evaluation_id: parseInt(el.dataset.navNewobj) }); });
});

if (page === 'dashboard' || page === 'section-home') {
loadDashboard();
clearInterval(window._dashTimer);
window._dashTimer = setInterval(() => { if (currentPage === 'dashboard') loadDashboard(true); else { clearInterval(window._dashTimer); } }, 60000);
}
if (page === 'reports') renderReportsCharts();
if (page === 'departments' && (currentParams.tab || 'depts') === 'templates') attachTemplatesTab();
if (page === 'cg-eval') {   // ★ #70
loadCgEvaluationTimeline(currentParams.id);
}

if (page === 'cg-week') {
const ws = weekStartSaturdayJS(currentParams.week || null);  // #33: تطبيع إلى السبت
loadCgWeekTable(ws);
const di = document.getElementById('cgw-date');
if (di) di.addEventListener('change', () => navigate('cg-week', { week: di.value }));
}
if (page === 'cg-objections') loadCgObjections();
if (page === 'cg-my-team') loadCgMyTeam();
if (page === 'quality-report') {
loadQualityReport();
const per = document.getElementById('qr-period');
if (per) per.addEventListener('change', () => { document.querySelectorAll('.qr-custom').forEach(el => el.style.display = per.value==='custom'?'':'none'); });
const apply = document.getElementById('qr-apply'); if (apply) apply.addEventListener('click', () => loadQualityReport());
const pdf = document.getElementById('qr-pdf'); if (pdf) pdf.addEventListener('click', qrExportPDF);
const xls = document.getElementById('qr-xlsx'); if (xls) xls.addEventListener('click', qrExportXLSX);
}
if (page === 'cg-upload') attachCgUpload();
if (page === 'cg-pending-approval') loadCgPending();
if (page === 'cg-requests') {
loadCgRequests();
const st = document.getElementById('cgr-state');
if (st) st.addEventListener('change', () => loadCgRequests());
const se = document.getElementById('cgr-search');
if (se) { let t; se.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => loadCgRequests(), 300); }); }
}
if (page === 'cg-actions-report') loadCgActionsReport();
if (page === 'view-evaluation') loadPdfViewExtra(currentParams.id);
if (page === 'monthly-report') renderMonthlyReportCharts();
if (page === 'actions-report') renderActionsReportCharts();
if (page === 'errors-report') renderErrorsReportCharts();
if (page === 'profile') attachProfileHandlers();
if (page === 'new-evaluation') attachNewEvalHandlers();
if (page === 'edit-evaluation') { attachEditEvalHandlers(); attachCgEditHandlers(); }
if (page === 'settings') attachSettingsHandlers(currentParams.tab || 'form');
if (page === 'new-objection') attachNewObjectionHandlers(currentParams.evaluation_id);
if (page === 'view-objection') attachObjectionHandlers(currentParams.id);

// approve evaluation button
const apprBtn = document.getElementById('approve-eval-btn');
if (apprBtn) apprBtn.addEventListener('click', async (e) => {
const btn = e.currentTarget;
await submitWithFeedback(btn, 'جاري الاعتماد...', null, async () => {
const id = parseInt(currentParams.id);
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('approve_evaluation', {
p_session_token: (window.getSessionToken ? window.getSessionToken() : null), p_eval_id: id
});
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر الاعتماد'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:[], evaluationId:id}); }catch(_){} }
try { const ev=DB.getEvaluation(id); if (ev && window.EmailService) window.EmailService.sendApprovalEmail(ev).catch(()=>{}); } catch(_){}
} else {
DB.approveEvaluation(id);
}
Toast.success('تم اعتماد التقييم');
if (typeof navigate === 'function') navigate('view-evaluation', { id: id });
return true;
});
});

// Supervisor action button
const supBtn = document.getElementById('sup-action-btn');
if (supBtn) supBtn.addEventListener('click', () => showSupervisorActionModal(parseInt(currentParams.id)));
const supBtn2 = document.getElementById('sup-action-empty-btn');
if (supBtn2) supBtn2.addEventListener('click', () => showSupervisorActionModal(parseInt(currentParams.id)));

if (page === 'objections') {
const filterObj = () => {
const status = document.getElementById('obj-filter-status')?.value || '';
const ref = (document.getElementById('obj-filter-ref')?.value || '').trim().toLowerCase();
const name = (document.getElementById('obj-filter-name')?.value || '').trim().toLowerCase();
document.querySelectorAll('#obj-table tbody tr').forEach(tr => {
const cells = tr.querySelectorAll('td');
if (cells.length < 5) return;
const rRef = (cells[0].textContent || '').toLowerCase();
const rName = (cells[1].textContent || '').toLowerCase();
const rStatus = (cells[4].textContent || '');
const okS = !status || (status==='pending' && rStatus.includes('انتظار')) || (status==='under_review' && rStatus.includes('مراجعة')) || (status==='accepted' && rStatus.includes('مقبول')) || (status==='rejected' && rStatus.includes('مرفوض'));
const okR = !ref || rRef.includes(ref);
const okN = !name || rName.includes(name);
tr.style.display = (okS && okR && okN) ? '' : 'none';
});
};
document.querySelectorAll('.obj-filter').forEach(el => el.addEventListener('input', filterObj));
document.querySelectorAll('.obj-filter').forEach(el => el.addEventListener('change', filterObj));
}

if (page === 'users') {
const s = document.getElementById('user-search');
if (s) s.addEventListener('input', () => {
const q = s.value.toLowerCase();
document.querySelectorAll('#users-table tbody tr').forEach(tr => {
tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
});
});
const addBtn = document.getElementById('add-user-btn');
if (addBtn) addBtn.addEventListener('click', () => showUserModal());
document.querySelectorAll('[data-edit-user]').forEach(b => b.addEventListener('click', e => {
e.stopPropagation();
showUserModal(parseInt(b.dataset.editUser));
}));
document.querySelectorAll('[data-reset-pw]').forEach(b => b.addEventListener('click', e => {
e.stopPropagation();
showResetPasswordModal(parseInt(b.dataset.resetPw));
}));
document.querySelectorAll('[data-deact-user]').forEach(b => b.addEventListener('click', async e => {
e.stopPropagation();
const btn = b;
const id = parseInt(b.dataset.deactUser);
const u = DB.getUser(id);
if (!u) return;
if (id === currentUser.id) { Toast.error('لا يمكنك تعطيل حسابك'); return; }
if (!confirm(`هل تريد تعطيل حساب: ${u.full_name}؟`)) return;
await submitWithFeedback(btn, 'جاري التعطيل...', null, async () => {
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('admin_set_user_active', { p_session_token: (window.getSessionToken?window.getSessionToken():null), p_user_id: id, p_active: false });
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر التعطيل'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:['users']}); }catch(_){} }
} else { DB.deactivateUser(id); }
Toast.success('تم تعطيل المستخدم');
if (typeof navigate === 'function') navigate('users');
return true;
});
}));
// ★ إصلاح: زر «تفعيل» للمستخدم المعطّل (كان مفقوداً) — نفس RPC admin_set_user_active بـp_active=true
document.querySelectorAll('[data-act-user]').forEach(b => b.addEventListener('click', async e => {
e.stopPropagation();
const btn = b;
const id = parseInt(b.dataset.actUser);
const u = DB.getUser(id);
if (!u) return;
if (!confirm(`هل تريد تفعيل حساب: ${u.full_name}؟`)) return;
await submitWithFeedback(btn, 'جاري التفعيل...', null, async () => {
if (window.sb && window.sb.rpc) {
const { data, error } = await window.sb.rpc('admin_set_user_active', { p_session_token: (window.getSessionToken?window.getSessionToken():null), p_user_id: id, p_active: true });
const row = (!error && Array.isArray(data) && data[0]) ? data[0] : null;
if (!row || !row.ok) { const msg=(row&&row.message)||(error&&error.message)||'تعذّر التفعيل'; const h=handleSessionError(msg); if(!h) Toast.error(msg); return false; }
if (window.SupabaseSync && SupabaseSync.pullAll) { try{ await SupabaseSync.refreshAfterWrite({tables:['users']}); }catch(_){} }
} else { const uu = DB.getUser(id); if (uu) { uu.is_active = true; } }
Toast.success('تم تفعيل المستخدم');
if (typeof navigate === 'function') navigate('users');
return true;
});
}));
}

if (page === 'users' || page === 'employees') {
// ★ #62: يُستثنى #emp-table (يُدار بتفويض tbody)؛ صفحة users تبقى على الربط المباشر
[...document.querySelectorAll('[data-delete-user]')].filter(b => !b.closest('#emp-table')).forEach(b => b.addEventListener('click', e => {
e.stopPropagation();
deleteUserFlow(parseInt(b.dataset.deleteUser));
}));
}

if (page === 'deleted-users') {
loadDeletedUsersTable();
}

if (page === 'errors-report') {
const apply = () => {
const month = document.getElementById('er-month')?.value;
const deptName = document.getElementById('er-dept')?.value;
const sup = document.getElementById('er-sup')?.value;
const params = {};
// ★ حفظ عزل القسم (dept رقمي) عبر أي تغيير في الفلاتر — كان يُفقد فيسقط على محزم (dept=2)
if (currentParams.dept != null) params.dept = currentParams.dept;
if (month) params.month = month;
if (deptName) params.deptName = deptName;
if (sup) params.sup = sup;
navigate('errors-report', params);
};
document.querySelectorAll('.er-filter').forEach(el => el.addEventListener('change', apply));
const clr = document.getElementById('er-clear');
// ★ «إعادة تعيين» تمسح فلاتر القائمة فقط وتُبقي عزل القسم (dept الرقمي)
if (clr) clr.addEventListener('click', () => navigate('errors-report', currentParams.dept != null ? { dept: currentParams.dept } : {}));
const xls = document.getElementById('er-export-xlsx');
if (xls) xls.addEventListener('click', exportErrorsReportXLSX);
const pdf = document.getElementById('er-export-pdf');
if (pdf) pdf.addEventListener('click', exportErrorsReportPDF);
}

if (page === 'actions-report') {
const s = document.getElementById('ar-search');
if (s) s.addEventListener('input', () => {
const q = s.value.toLowerCase();
document.querySelectorAll('#ar-table tbody tr').forEach(tr => {
tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
});
});
const xls = document.getElementById('ar-export-xlsx');
if (xls) xls.addEventListener('click', exportActionsReportXLSX);
const pdf = document.getElementById('ar-export-pdf');
if (pdf) pdf.addEventListener('click', exportActionsReportPDF);
}

if (page === 'audit-log') {
loadAuditLog();   // جلب عند الطلب (audit_logs لم يعد يُسحب في pullAll)
const s = document.getElementById('audit-search');
if (s) s.addEventListener('input', () => {
const q = s.value.toLowerCase();
document.querySelectorAll('#audit-table tbody tr').forEach(tr => {
tr.style.display = (tr.dataset.search || '').toLowerCase().includes(q) ? '' : 'none';
});
});
const exp = document.getElementById('audit-export');
if (exp) exp.addEventListener('click', exportAuditLogXLSX);
}

// زر تعديل التقييم - عام لكل الصفحات (★ #61: باستثناء eval-table المُدار بالتفويض)
[...document.querySelectorAll('[data-edit-eval]')].filter(b => !b.closest('#eval-table')).forEach(b => b.addEventListener('click', e => {
e.stopPropagation();
navigate('edit-evaluation', { id: parseInt(b.dataset.editEval) });
}));

if (page === 'employees') {
// ★ #62: فلترة على البيانات (6 معايير) بدل toggle-display — تملأ tbody + الترقيم للحالة الحالية
applyEmpFilters();
document.querySelectorAll('.emp-filter').forEach(inp => {
if (inp.tagName === 'SELECT') inp.addEventListener('change', applyEmpFilters);                       // فوري للقوائم
else inp.addEventListener('input', () => { clearTimeout(_empSearchTimer); _empSearchTimer = setTimeout(applyEmpFilters, 150); });  // debounce للنصّ (name/num)
});
const clrEmp = document.getElementById('emp-clear');
if (clrEmp) clrEmp.addEventListener('click', () => {
['emp-search-name','emp-search-num','emp-search-sup','emp-search-dept','emp-search-template','emp-search-status'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
applyEmpFilters();
});
// ★ #62: تفويض واحد على tbody لإجراءات الصف الأربعة (يصمد عبر repaint، صفر مستمعات مكرّرة) — يحلّ محل الروابط المباشرة (7747/7751/7755)
const _empTb = document.querySelector('#emp-table tbody');
if (_empTb) _empTb.addEventListener('click', e => {
const v = e.target.closest('[data-view-emp]'); if (v) { e.stopPropagation(); navigate('view-employee', { id: parseInt(v.dataset.viewEmp) }); return; }
const ed = e.target.closest('[data-edit-emp]'); if (ed) { e.stopPropagation(); showEmployeeModal(parseInt(ed.dataset.editEmp)); return; }
const rp = e.target.closest('[data-reset-pw]'); if (rp) { e.stopPropagation(); showResetPasswordModal(parseInt(rp.dataset.resetPw)); return; }
const dl = e.target.closest('[data-delete-user]'); if (dl) { e.stopPropagation(); deleteUserFlow(parseInt(dl.dataset.deleteUser)); return; }
});
const addBtn = document.getElementById('add-emp-btn');
if (addBtn) addBtn.addEventListener('click', () => showEmployeeModal());
}

if (page === 'monthly-report') {
const filterMR = () => {
const qn = (document.getElementById('mr-search-name')?.value || '').trim().toLowerCase();
const qnum = (document.getElementById('mr-search-num')?.value || '').trim().toLowerCase();
const qsup = (document.getElementById('mr-search-sup')?.value || '').trim().toLowerCase();
document.querySelectorAll('#mr-table tbody tr').forEach(tr => {
const cells = tr.querySelectorAll('td');
if (cells.length < 4) return;
const num = (cells[0].textContent || '').toLowerCase();
const name = (cells[1].textContent || '').toLowerCase();
const sup = (cells[3].textContent || '').toLowerCase();
const okName = !qn || name.includes(qn);
const okNum = !qnum || num.includes(qnum);
const okSup = !qsup || sup.includes(qsup);
tr.style.display = (okName && okNum && okSup) ? '' : 'none';
});
};
document.querySelectorAll('.mr-filter').forEach(inp => inp.addEventListener('input', filterMR));
const monthSel = document.getElementById('mr-month');
if (monthSel) monthSel.addEventListener('change', () => { const p = { month: monthSel.value }; if (currentParams.dept) p.dept = currentParams.dept; navigate('monthly-report', p); });
const xlsBtn = document.getElementById('mr-export-xlsx');
if (xlsBtn) xlsBtn.addEventListener('click', exportMonthlyReportXLSX);
const pdfBtn = document.getElementById('mr-export-pdf');
if (pdfBtn) pdfBtn.addEventListener('click', exportMonthlyReportPDF);
}

if (page === 'evaluations' && window.sb && window.EvaluationList) window.EvaluationList.attach();
if (page === 'evaluations' && !(window.sb && window.EvaluationList)) {
paintEvalPage();   // ★ #64: يملأ tbody + الترقيم ويربط أزرار الصفحات ذاتياً (renderPagination)
const s = document.getElementById('eval-search');
if (s) s.addEventListener('input', () => {   // ★ #61: debounce 150ms + data-filter على _haystack (بدل toggle DOM)
clearTimeout(_evalSearchTimer);
_evalSearchTimer = setTimeout(() => {
const q = (s.value||'').toLowerCase().trim();
_evalFiltered = q ? _evalBase.filter(e => e._haystack.includes(q)) : _evalBase;
_evalPage = 1;
paintEvalPage();
}, 150);
});
const df = document.getElementById('eval-dept-filter');
if (df) df.addEventListener('change', () => {
const params = Object.assign({}, currentParams);
if (df.value) params.dept = parseInt(df.value); else delete params.dept;
navigate('evaluations', params);
});
// ★ #61: تفويض على tbody لإجراءات الصف (يبقى عبر repaint، صفر مستمعات مكرّرة) — يحلّ محل الروابط المباشرة
const _tb = document.querySelector('#eval-table tbody');
if (_tb) _tb.addEventListener('click', async (ev) => {
const del = ev.target.closest('[data-del-eval]');
if (del) { ev.stopPropagation(); await handleDeleteEval(del, 'evaluations', currentParams.dept != null ? { dept: currentParams.dept } : {}); return; }
const edit = ev.target.closest('[data-edit-eval]');
if (edit) { ev.stopPropagation(); navigate('edit-evaluation', { id: parseInt(edit.dataset.editEval) }); return; }
const nav = ev.target.closest('[data-nav-eval]');
if (nav) { ev.stopPropagation(); navigate('view-evaluation', { id: parseInt(nav.dataset.navEval) }); return; }
});
// ★ #64: أزرار الترقيم تُربط ذاتياً داخل renderPagination (onChange) — لا حاجة لتفويض data-evpage
const xls = document.getElementById('exp-xlsx');
if (xls) xls.addEventListener('click', exportListXLSX);
const pdf = document.getElementById('exp-pdf');
if (pdf) pdf.addEventListener('click', exportListPDF);
}

if (page === 'view-evaluation') {
const xls = document.getElementById('single-xlsx');
if (xls) xls.addEventListener('click', () => exportSingleXLSX(currentParams.id));
const pdf = document.getElementById('single-pdf');
if (pdf) pdf.addEventListener('click', () => exportSinglePDF(currentParams.id));
}

if (page === 'reports') {
const xlsBtn = document.getElementById('rep-export-xlsx');
if (xlsBtn) xlsBtn.addEventListener('click', exportReportsXLSX);
const pdfBtn = document.getElementById('rep-export-pdf');
if (pdfBtn) pdfBtn.addEventListener('click', exportReportsPDF);
if (window._reportTab === 'cg') loadCgReports();

const applyRepFilters = () => {
const period = document.getElementById('rep-period')?.value || 'all';
const params = { period };
if (window._reportTab) params.reportTab = window._reportTab; // إبقاء التبويب الحالي
if (period === 'year') params.year = document.getElementById('rep-year')?.value;
if (period === 'month') params.month = document.getElementById('rep-month')?.value;
if (period === 'custom') { params.from = document.getElementById('rep-from')?.value; params.to = document.getElementById('rep-to')?.value; }
const s = document.getElementById('rep-sup')?.value; if (s) params.sup = s;
const em = document.getElementById('rep-emp')?.value; if (em) params.emp = em;
navigate('reports', params);
};
document.querySelectorAll('.rep-filter').forEach(el => el.addEventListener('change', applyRepFilters));
const clrBtn = document.getElementById('rep-clear');
if (clrBtn) clrBtn.addEventListener('click', () => navigate('reports', window._reportTab ? { reportTab: window._reportTab } : {}));
}
}

// ============================================
