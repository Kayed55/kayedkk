/*!
 * نظام الجودة للتقييم والتدريب - شركة محزم
 *
 * Module: Supabase Sync Layer (with Realtime)
 *
 * يربط النظام بـ Supabase ويعمل كطبقة مزامنة:
 *  - عند بدء التشغيل: يجلب كل البيانات من Supabase ويضعها في localStorage
 *  - بعد كل تعديل: يدفع التغييرات إلى Supabase (في الخلفية)
 *  - Realtime: يستمع لتغييرات الجداول من أجهزة أخرى ويُحدّث الواجهة فوراً
 *  - دورياً (كل 30 ثانية): يتحقق من تحديثات (احتياطي)
 *
 * هذا الملف يجب أن يُحمَّل قبل 02-db.js
 *
 * @module supabase-sync
 * @copyright (c) 2026 Mahzam Co.
 */
'use strict';

// ============================================
// إعدادات Supabase - ✏️ عدّل هذه القيم
// ============================================
const SUPABASE_CONFIG = {
  url: 'https://hobhajqtgcyctfmcxkel.supabase.co',         // ← من Settings → API → Project URL
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhvYmhhanF0Z2N5Y3RmbWN4a2VsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE4ODkzMDIsImV4cCI6MjA5NzQ2NTMwMn0.mTWqRmUyxShOSbwpnlHcmRU3FZ_KQ8OSLyG6sQzgmBY',                // ← من Settings → API → anon public key
  syncInterval: 60000,                                 // ★ #65-hotfix: 30s→120s (تقليل حِمل CPU الدوري 4×؛ Realtime يغطّي الحيّ)
  enableAutoSync: true,                                 // فعّل/عطّل المزامنة الدورية
  enableRealtime: true,                                 // فعّل/عطّل Realtime subscriptions
  uiRefreshDebounce: 250                                // تأخير إعادة رسم الواجهة (ms)
};

// ============================================
// تهيئة Supabase Client
// ============================================
async function fetchWithReadDeadline(url, opts = {}) {
  const request = Object.assign({}, opts, {cache:'no-store'});
  const name = String(url).split('/rpc/')[1]?.split('?')[0];
  // Only reads are bounded here: never abort/retry a write with an unknown outcome.
  if (!/^(read_|list_|get_|fetch_)/.test(name || '')) return fetch(url, request);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (opts.signal?.aborted) abort();
  else opts.signal?.addEventListener('abort', abort, {once:true});
  const timer = setTimeout(abort, 20000);
  try { return await fetch(url, {...request, signal:controller.signal}); }
  finally { clearTimeout(timer); opts.signal?.removeEventListener('abort', abort); }
}
(function initSupabase() {
  if (typeof window.supabase === 'undefined') {
    console.warn('⚠️ Supabase SDK غير محمّل. أضف <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script> في index.html');
    return;
  }

  if (SUPABASE_CONFIG.url.includes('YOUR_PROJECT_ID')) {
    console.warn('⚠️ Supabase لم يتم إعداده. عدّل js/00-supabase-sync.js وأضف URL و anon key');
    return;
  }

  window.sb = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey, {
    realtime: { params: { eventsPerSecond: 10 } },
    // تجاوز كاش المتصفّح لطلبات REST — كل قراءة تُجلب طازجة من القاعدة
    global: { fetch: fetchWithReadDeadline }
  });
  console.log('✓ Supabase client جاهز');
})();

// ============================================
// طبقة المزامنة
// ============================================
window.SupabaseSync = {
  ready: false,
  lastSync: null,
  syncInProgress: false,
  pendingPull: null,             // promise لمنع pulls متزامنة
  uiRefreshTimer: null,          // debounce timer لإعادة الرسم
  realtimeChannels: [],          // قنوات Realtime المفتوحة
  _hooked: false,                // علم لمنع hook مزدوج
  deletedEvalIds: [],            // tombstones: تقييمات حُذفت في هذه الجلسة لا يجب أن تعود عبر أي pull متأخّر
  writeViaRpcOnly: true,         // 2-ب-2: تعطيل رفع pushAll المباشر — الكتابة عبر RPCs فقط
  _pullSeq: 0,                   // ترقيم عمليات السحب لمنع سحب قديم من الكتابة فوق بيانات أحدث
  _appliedSeq: 0,                // invalidation barrier for logout/local mutations
  _tableLoadedAt: {},
  _tableAppliedSeq: {},         // independent ordering for each table
  _detailLoadedAt: {},
  _detailAppliedSeq: {},
  _detailPending: new Map(),
  _readPending: new Map(),
  _dataVersion: 0,

  // A detail read must never make the complete evaluation collection look loaded.
  detailIdForPage(page, params = {}) {
    if (['view-evaluation', 'edit-evaluation', 'cg-eval'].includes(page)) return Number(params.id) || null;
    if (page === 'new-objection') return Number(params.evaluation_id) || null;
    return null;
  },

  async loadEvaluation(id, force = false) {
    const token = window.getSessionToken && window.getSessionToken();
    if (!token || this.suspended) return false;
    const existing = (DB.data.evaluations || []).find(e => e.id === id);
    const loadedAt = Math.max(this._detailLoadedAt[id] || 0, this._tableLoadedAt.evaluations || 0);
    if (!force && existing && Date.now() - loadedAt < SUPABASE_CONFIG.syncInterval) return true;
    const key = token + ':' + id;
    const pending = this._detailPending.get(key);
    if (!force && pending && pending.seq >= this._appliedSeq) return pending.promise;
    const seq = ++this._pullSeq;
    const promise = (async () => {
      try {
        const {data, error} = await window.secureRead('evaluations').select('*').eq('id', id).maybeSingle();
        if (error) throw new Error(error.message);
        if (this.suspended || token !== window.getSessionToken() || seq < this._appliedSeq || seq < (this._detailAppliedSeq[id] || 0) || seq < (this._tableAppliedSeq.evaluations || 0)) return false;
        DB.data.evaluations = (DB.data.evaluations || []).filter(e => e.id !== id);
        if (data) DB.data.evaluations.push(data);
        if (Array.isArray(DB.data.evaluation_list) && this._tableAppliedSeq.evaluation_list) {
          DB.data.evaluation_list = DB.data.evaluation_list.filter(e => e.id !== id);
          if (data) {
            const {template_snapshot, items, section_scores, tasks, kpis, ...summary} = data;
            DB.data.evaluation_list.push(summary);
          }
        }
        this._detailLoadedAt[id] = Date.now();
        this._detailAppliedSeq[id] = seq;
        this._dataVersion++;
        return true; // A deleted/inaccessible record is an authoritative empty result.
      } catch (e) {
        this._lastPullError = {table:'evaluations', message:e.message, at:new Date().toISOString()};
        return false;
      }
    })();
    this._detailPending.set(key, {seq, promise});
    try { return await promise; }
    finally { if (this._detailPending.get(key)?.promise === promise) this._detailPending.delete(key); }
  },

  async refreshAfterWrite({tables = ['users', 'evaluation_list', 'objections', 'notifications'], evaluationId = null} = {}) {
    // Fence off responses started before the committed mutation. Keep existing list
    // content visible, but require new reads for details and complete report data.
    this._appliedSeq = ++this._pullSeq;
    this._tableLoadedAt = {};
    this._detailLoadedAt = {};
    this.invalidateTTL('users_public');
    this.invalidateTTL('evaluation_templates');
    if (window.invalidateDashCache) window.invalidateDashCache();
    if (window.ReportData) window.ReportData.invalidate();
    const jobs = [];
    if (tables.length) jobs.push(this.pullAll(true, tables));
    if (evaluationId) jobs.push(this.loadEvaluation(Number(evaluationId), true));
    return (await Promise.all(jobs)).every(Boolean);
  },

  // قائمة الجداول التي ستتم مزامنتها (الترتيب مهم بسبب foreign keys)
  // audit_logs مُزال عمداً: كبير (آلاف الصفوف) وغير مستخدم يومياً — يُجلب عند الطلب في صفحة السجل.
  TABLES: ['users', 'evaluation_templates', 'evaluations', 'notifications', 'objections'],
  // جداول تُجلب بأحدث N صفاً فقط (بدل الكل) — تخفيف الحمل مع إبقاء ما يلزم الواجهة.
  LIMITED_TABLES: { notifications: 300 },
  // ★ #66: TTL لكل جدول (بمفتاح readFrom) — يتخطّى الجلب الدوري إن كان الكاش طازجاً؛ force يتجاوزه دائماً.
  //   evaluation_templates ليس في Realtime (#65) → invalidateTTL يدوي عند حفظ القالب (04-pages.js).
  //   users_public حيّ عبر Realtime (#65) → TTL يقلّل تكرار autosync فقط.
  TTL_TABLES: { evaluation_templates: 24 * 60 * 60 * 1000, users_public: 60 * 60 * 1000 },
  _ttlFresh(name, ttlMs) { const t = +localStorage.getItem('qe_ttl_' + name) || 0; return (Date.now() - t) < ttlMs; },
  invalidateTTL(name) { try { localStorage.removeItem('qe_ttl_' + name); if (window.__CACHE_DEBUG__) console.log('🗑️ [ttl-invalidate] ' + name); } catch (_) {} },

  /**
   * إعادة رسم الصفحة الحالية مع debounce لتفادي الرسم المتكرر
   *
   * Fix (2026-06): كانت الدالة تستخدم window.currentPage / window.currentParams
   *   لكنّ تصاريح `let currentPage = ...` في 04-pages.js لا تُنشئ خصائص على
   *   كائن window (بخلاف var/function). نتيجة ذلك كانت الشروط تفشل دائماً
   *   ولم تُعَد رسم الواجهة عند وصول أحداث Realtime، مما أدى إلى عدم ظهور
   *   تعديلات الحفظ والاعتماد إلا بعد تحديث الصفحة.
   *   الحل: قراءة المتغيرات من نطاق السكربت العام مباشرةً (lexical scope)
   *   بدلاً من window.X مع حماية بـ typeof لو لم يُحمَّل 04-pages.js بعد.
   */
  scheduleUIRefresh() {
    if (this.uiRefreshTimer) clearTimeout(this.uiRefreshTimer);
    this.uiRefreshTimer = setTimeout(() => {
      this.uiRefreshTimer = null;
      try {
        // نقرأ المتغيرات من نطاق السكربت العام، لا من window
        const _nav = (typeof navigate === 'function') ? navigate : null;
        const _page = (typeof currentPage !== 'undefined') ? currentPage : null;
        const _params = (typeof currentParams !== 'undefined') ? currentParams : {};
        if (_nav && _page && _page !== 'login' && !(typeof hasUnsavedWork === 'function' ? hasUnsavedWork() : (typeof _formDirty !== 'undefined' && _formDirty)) && !(typeof document !== 'undefined' && (document.querySelector('#modal-container .modal-overlay') || Array.from(document.querySelectorAll('.content input[type=search], .content input[id*=search]')).some(el => el.value)))) {
          _nav(_page, _params);
        }
      } catch (e) {
        console.warn('UI refresh failed:', e && e.message);
      }
    }, SUPABASE_CONFIG.uiRefreshDebounce);
  },

  /**
   * جلب جميع البيانات من Supabase وحفظها في localStorage
   * - يستخدم pendingPull لمنع pulls متزامنة (deduplication)
   */
  tablesForPage(page, params = {}) {
    const base = ['users', 'notifications'];
    switch (page) {
      case 'dashboard': case 'section-home': case 'admin-home': case 'not-found': case 'profile': case 'users': case 'deleted-users':
      case 'audit-log': case 'quality-report': case 'notifications':
      case 'cg-requests': case 'cg-upload': case 'cg-pending-approval': case 'evaluations': case 'cg-objections': case 'cg-actions-report':
        return base;
      case 'departments': case 'new-evaluation': case 'settings':
        return [...base, 'evaluation_templates'];
      case 'view-evaluation': case 'edit-evaluation': case 'cg-eval': case 'new-objection':
        return [...base, 'evaluation_templates', 'objections'];
      case 'cg-frequent-errors': case 'cg-my-team': case 'cg-week':
        return [...base, 'cg_evaluations', 'evaluation_templates'];
      case 'employees': case 'view-employee':
        return [...base, 'evaluation_list', 'evaluation_templates'];
      case 'errors-report': case 'actions-report':
        return [...base, 'evaluation_list'];
      case 'objections': case 'view-objection':
        return [...base, 'evaluation_list', 'objections'];
      case 'reports': case 'monthly-report':
        return base;
      default:
        return [...base, 'evaluations', 'evaluation_templates'];
    }
  },

  async readSectionRows(kind, token) {
    const limit = 4000;
    const rows = [];
    for (let offset = 0; ; offset += limit) {
      const {data, error} = await window.sb.rpc('read_section_page', {
        p_token: token, p_kind: kind, p_offset: offset, p_limit: limit
      });
      if (error || !Array.isArray(data)) throw new Error(error?.message || 'تعذّر تحميل بيانات القسم');
      const batch = ['evaluations','cg_evaluations'].includes(kind) ? data.flatMap(group => group.rows.map(row => ({
        ...row, template_snapshot: group.template_snapshot, items: group.items
      }))).sort((a,b) => a.id-b.id) : data;
      rows.push(...batch);
      if (batch.length < limit) return rows;
    }
  },

  async pullAll(force, tables = this.TABLES) {
    if (!window.sb || this.suspended || !window.getSessionToken || !window.getSessionToken()) return false;
    // مع force: لا نُعيد عملية سحب قديمة قد تكون بدأت قبل آخر كتابة (تفادي بيانات غير محدّثة)
    if (this.pendingPull && !force && this._pendingSeq >= this._appliedSeq && tables.every(table => this.pendingTables.includes(table))) return this.pendingPull;

    const token = window.getSessionToken();
    const self = this;
    const seq = ++this._pullSeq;   // ترتيب بدء هذه العملية
    const p = (async () => {
      try {
        console.log('⬇️ Pulling data from Supabase...');
        const results = {};

        await Promise.all(tables.map(async (table) => {
          const key = token + ':' + table;
          const pending = this._readPending.get(key);
          if (!force && pending && pending.seq >= this._appliedSeq) {
            results[table] = await pending.promise;
            return;
          }
          const read = (async () => {
          // أمان: نقرأ من users_public (view بدون كلمات السر) بدلاً من users
          // كلمات السر يجب ألا تصل للمتصفح أبداً عبر anon key.
          if (['evaluation_list','evaluations','cg_evaluations','objections'].includes(table)) {
            results[table] = await this.readSectionRows(table, token);
            return;
          }
          if (table === 'notifications') {
            const token = window.getSessionToken && window.getSessionToken();
            results.notifications = [];
            if (token) {
              let offset = 0;
              for (;;) {
                const res = await window.sb.rpc('list_my_notifications', {p_token:token,p_offset:offset,p_limit:1000});
                if (res.error || !Array.isArray(res.data)) throw new Error('Unable to read notifications');
                results.notifications.push(...res.data);
                if (res.data.length < 1000) break;
                offset += res.data.length;
              }
            }
            return;
          }
          const readFrom = (table === 'users') ? 'users_public' : table;

          // ★ #66: تخطّي الجلب إن كان TTL طازجاً والبيانات موجودة في الذاكرة (إلا مع force) — cache-hit.
          const ttlMs = this.TTL_TABLES[readFrom];
          if (!force && ttlMs && this._ttlFresh(readFrom, ttlMs) && DB.data && Array.isArray(DB.data[table]) && DB.data[table].length) {
            results[table] = DB.data[table];
            if (window.__CACHE_DEBUG__) console.log('  ⚡ [cache-hit] ' + table + ' (TTL طازج) — تخطّي الجلب');
            return;
          }

          // جداول محدودة: جلب أحدث N فقط (order id desc + limit) بدل ترقيم الكل — تخفيف الحمل.
          const limitN = this.LIMITED_TABLES[table];
          if (limitN) {
            let lData = null, lErr = null, lStatus = null;
            for (let attempt = 1; attempt <= 3; attempt++) {
              const res = await window.secureRead(readFrom).select('*').order('id', { ascending: false }).limit(limitN);
              lData = res.data; lErr = res.error; lStatus = res.status;
              if (!lErr) break;
              console.error(`[pullAll] Table: ${table} | Limited: ${limitN} | Status: ${lStatus} | Attempt: ${attempt}/3 | Error: ${lErr.message}`);
              if (attempt < 3) await new Promise(r => setTimeout(r, 500));
            }
            if (lErr) {
              self._lastPullError = { table: readFrom, status: lStatus, message: lErr.message, at: new Date().toISOString(), ua: (navigator && navigator.userAgent) || '' };
              console.warn(`⚠️ فشلت قراءة ${table} بعد 3 محاولات — إيقاف السحب`);
              throw new Error(lErr.message);
            }
            results[table] = lData || [];
            if (ttlMs) localStorage.setItem('qe_ttl_' + readFrom, String(Date.now()));   // ★ #66
            console.log(`  ✓ [pullAll] Table: ${table} (${readFrom}) | Limited: ${limitN} | Total rows: ${(lData||[]).length}`);
            return;
          }

          // ترقيم صفحات: PostgREST يسقف الاستجابة (افتراضياً 1000 صف)، فنقرأ على دفعات
          // بحجم PAGE حتى تُجلب كل الصفوف — وإلا تختفي الصفوف الحديثة (عالية الـid) من الكاش.
          // ملاحظة: PAGE يجب ألا يتجاوز سقف صفوف الخادم (الافتراضي 1000).
          const PAGE = 1000, MAX_PAGES = 50;   // سقف علوي: 50k صف — يمنع أي حلقة لانهائية
          let data = null, error = null, status = null;
          let all = [], pages = 0, aborted = false;
          for (let page = 0; page < MAX_PAGES; page++) {
            const start = page * PAGE, end = start + PAGE - 1;
            // إعادة محاولة ذكية داخل كل دفعة: حتى 3 محاولات بفاصل 500ms قبل الاستسلام
            let pData = null, pErr = null, pStatus = null;
            for (let attempt = 1; attempt <= 3; attempt++) {
              const res = await window.secureRead(readFrom).select('*').order('id', { ascending: true }).range(start, end);
              pData = res.data; pErr = res.error; pStatus = res.status;
              if (!pErr) break;
              console.error(`[pullAll] Table: ${table} | Page: ${page} | Status: ${pStatus} | Attempt: ${attempt}/3 | Error: ${pErr.message}`);
              if (attempt < 3) await new Promise(r => setTimeout(r, 500));
            }
            if (pErr) { error = pErr; status = pStatus; aborted = true; break; }
            const batch = pData || [];
            all = all.concat(batch);
            pages++;
            if (batch.length < PAGE) break;   // آخر دفعة (رجعت أقل من حجم الصفحة)
          }
          if (aborted) {
            // أوقف العملية كلها بدل الكتابة فوق بيانات سليمة ببيانات ناقصة/فارغة
            self._lastPullError = { table: readFrom, status: status, message: error.message, at: new Date().toISOString(), ua: (navigator && navigator.userAgent) || '' };
            console.warn(`⚠️ فشلت قراءة ${table} بعد 3 محاولات — إيقاف السحب`);
            throw new Error(error.message);
          }
          data = all;
          console.log(`  ✓ [pullAll] Table: ${table} (${readFrom}) | Pages: ${pages} | Total rows: ${all.length}`);
          if (pages >= MAX_PAGES && all.length === PAGE * MAX_PAGES) throw new Error('Incomplete source: ' + table + ' exceeded pagination safety limit');
          results[table] = data || [];
          if (ttlMs) localStorage.setItem('qe_ttl_' + readFrom, String(Date.now()));   // ★ #66
          })();
          const promise = read.then(() => results[table]);
          this._readPending.set(key, {seq, promise});
          try { await promise; }
          finally { if (this._readPending.get(key)?.promise === promise) this._readPending.delete(key); }
        }));

        // مصدر CRITERIA الآن = نموذج قسم محزم (section_based) من evaluation_templates
        // (بدلاً من criteria_config القديم — مصدر واحد للحقيقة لكل قسم)
        let criteria = null;
        if (results.evaluation_templates && results.evaluation_templates.length) {
          const row = results.evaluation_templates.find(r => r.template_type === 'section_based' && r.is_active)
                   || results.evaluation_templates.find(r => r.template_type === 'section_based');
          if (row) criteria = row.template_jsonb;
        }

        // أُلغيت آلية tombstone: حارس التسلسل (_appliedSeq) يمنع أي سحب قديم من إحياء
        // تقييم محذوف، دون حجب تقييم أُعيد إنشاؤه بمعرّف معاد (create يستخدم max(id)+1).

        // بناء data في الصيغة المتوقعة من 02-db.js
        const dbData = {
          users: results.users || [],
          evaluations: results.evaluations || [],
          notifications: results.notifications || [],
          objections: results.objections || [],
          evaluation_templates: results.evaluation_templates || [],   // ★ #58: تخزينها لـ_tplById (كانت تُشتَقّ منها criteria فقط)
          audit_logs: results.audit_logs || [],
          criteria: criteria || (window.DEFAULT_CRITERIA ? JSON.parse(JSON.stringify(window.DEFAULT_CRITERIA)) : {}),
          nextUserId: Math.max(0, ...(results.users || []).map(u => u.id)) + 1,
          nextEvalId: Math.max(0, ...(results.evaluations || []).map(e => e.id)) + 1,
          nextNotifId: Math.max(0, ...(results.notifications || []).map(n => n.id)) + 1,
          nextObjectionId: Math.max(0, ...(results.objections || []).map(o => o.id)) + 1,
          nextAuditId: Math.max(0, ...(results.audit_logs || []).map(a => a.id)) + 1
        };

        // حارس التسلسل: لا تكتب فوق بيانات طبّقها سحبٌ أحدث (سحب قديم اكتمل متأخّراً)
        if (self.suspended || token !== window.getSessionToken() || seq < self._appliedSeq) {
          console.log('  ⏭️ تجاهل سحب قديم اكتمل متأخّراً (seq ' + seq + ' < ' + self._appliedSeq + ')');
          return true;
        }


        // ★ #67-B: التخزين انتقل إلى DB._persist() (IndexedDB — حصّة كبيرة، بلا تقليم) بعد إسناد DB.data أدناه،
        //   بدل نُسخ localStorage lite التي كانت تقصّ التقييمات عند تجاوز 5MB (سبب تعطّل warm SWR مع 1119 تقييم).

        // مرجع DB: ثابت عام (ليس على window) — نستخدمه المجرّد. (كان window.DB خطأً يجعل
        // الكتلة كود ميّت، فتبقى الذاكرة على نسخة localStorage المُقلّمة lite.)
        // أنشئ بنية DB.data إن لم تكن موجودة (أول إقلاع فقط) بلا دهس ذاكرة كاملة قائمة.
        if (typeof DB !== 'undefined' && DB) {
          if (typeof DB.init === 'function' && !DB.data) DB.init();
          // مصدر الحقيقة = الذاكرة: أسند البيانات الكاملة الطازجة (تُدهَس أي نسخة مُقلّمة)
          const d = DB.data;
          if (d) {
            const nextIds = {users:'nextUserId', evaluations:'nextEvalId', notifications:'nextNotifId', objections:'nextObjectionId'};
            for (const table of tables) {
              // A newer users refresh must not discard evaluations from this pull.
              if (seq < (self._tableAppliedSeq[table] || 0)) continue;
              if (table === 'cg_evaluations' && seq < (self._tableAppliedSeq.evaluations || 0)) continue;
              let next = results[table];
              if (['evaluations','cg_evaluations'].includes(table)) {
                // Preserve details read after this whole-report request started.
                const newer = (d.evaluations || []).filter(e => (self._detailAppliedSeq[e.id] || 0) > seq && (table === 'evaluations' || ['pdf_based_weekly','task_based_weekly'].includes(e.template_type)));
                next = next.filter(e => (self._detailAppliedSeq[e.id] || 0) <= seq).concat(newer);
                if (table === 'evaluations' && seq < (self._tableAppliedSeq.cg_evaluations || 0)) {
                  next = next.filter(e => !['pdf_based_weekly','task_based_weekly'].includes(e.template_type))
                    .concat((d.evaluations || []).filter(e => ['pdf_based_weekly','task_based_weekly'].includes(e.template_type)));
                }
              }
              if (['evaluations','cg_evaluations'].includes(table) || JSON.stringify(d[table]) !== JSON.stringify(next)) self._dataVersion++;
              d[table] = next;
              if (table === 'cg_evaluations') d.evaluations = (d.evaluations || []).filter(e => !['pdf_based_weekly','task_based_weekly'].includes(e.template_type)).concat(next);
              if (table === 'evaluations' && seq >= (self._tableAppliedSeq.cg_evaluations || 0)) {
                d.cg_evaluations = next.filter(e => ['pdf_based_weekly','task_based_weekly'].includes(e.template_type));
                self._tableAppliedSeq.cg_evaluations = seq;
                self._tableLoadedAt.cg_evaluations = Date.now();
              }
              self._tableAppliedSeq[table] = seq;
              self._tableLoadedAt[table] = Date.now();
              if (nextIds[table]) d[nextIds[table]] = dbData[nextIds[table]];
              if (table === 'evaluation_templates') d.criteria = dbData.criteria;
              if (table === 'evaluations' && seq >= (self._tableAppliedSeq.evaluation_list || 0)) {
                d.evaluation_list = d.evaluations;
                self._tableAppliedSeq.evaluation_list = seq;
                self._tableLoadedAt.evaluation_list = Date.now();
              }
            }
            // audit_logs is loaded separately; preserve its current cache.
          }
          if (typeof DB._persist === 'function') { try { DB._persist(); } catch (_) {} }   // ★ #67-B: حفظ كامل لـIndexedDB
        }
        // ★ #67-B: سحب force = أعقب كتابة → أبطل كاش لوحة التحكم (يشمل التقييمات والاعتراضات)
        if (force && typeof window !== 'undefined' && window.invalidateDashCache) { try { window.invalidateDashCache(); } catch (_) {} }
        self._lastPullError = null;

        this.ready = true;
        if (window.RealtimeService) { window.RealtimeService.status='connected'; window.RealtimeService._renderIndicator(); }
        this.lastSync = Date.now();
        console.log('✅ Pull complete.');
        return true;
      } catch (e) {
        self._lastPullError = {message:e.message,at:new Date().toISOString()};
        if (window.RealtimeService) { window.RealtimeService.status='disconnected'; window.RealtimeService._renderIndicator(); }
        console.error('❌ Pull failed:', e);
        return false;
      }
    })();

    this.pendingTables = tables;
    this._pendingSeq = seq;
    this.pendingPull = p;
    // ننظّف pendingPull فقط إن كان لا يزال يشير لهذه العملية (يحمي عمليات force المتزامنة)
    p.then(function(){}, function(){}).then(function(){ if (self.pendingPull === p) self.pendingPull = null; });
    return p;
  },

  /**
   * ★ #58: سحب جدول واحد فقط (بدل pullAll الكامل) — يستخدمه Realtime لتقليل الحِمل
   * من O(كل الجداول) إلى O(جدول واحد). يحدّث الذاكرة (DB.data) فقط؛ لا يُعيد الحفظ لـ
   * localStorage (خفّة — الذاكرة مصدر الحقيقة، والحفظ الكامل يتم في pullAll عند الإقلاع).
   * حارس _pullSeq يمنع كتابة سحب قديم فوق أحدث.
   */
  async pullTable(table) {
    if (!window.sb || this.suspended || !window.getSessionToken || !window.getSessionToken() || !this.TABLES.includes(table)) return false;
    if (table === 'notifications') return this.pullAll(true, ['notifications']);
    if (['evaluations','objections'].includes(table)) return this.pullAll(true, [table]);
    const self = this;
    const seq = ++this._pullSeq;
    const readFrom = (table === 'users') ? 'users_public' : table;
    const limitN = this.LIMITED_TABLES[table];
    let rows = null;
    try {
      if (limitN) {
        const res = await window.secureRead(readFrom).select('*').order('id', { ascending: false }).limit(limitN);
        if (res.error) throw res.error;
        rows = res.data || [];
      } else {
        const PAGE = 1000, MAX_PAGES = 50; let all = [];
        for (let page = 0; page < MAX_PAGES; page++) {
          const start = page * PAGE, end = start + PAGE - 1;
          const res = await window.secureRead(readFrom).select('*').order('id', { ascending: true }).range(start, end);
          if (res.error) throw res.error;
          const batch = res.data || [];
          all = all.concat(batch);
          if (batch.length < PAGE) break;
        }
        if (all.length === PAGE * MAX_PAGES) throw new Error('Incomplete source: ' + table);
        rows = all;
      }
    } catch (e) {
      self._lastPullError = { table: readFrom, message: (e && e.message) || String(e), at: new Date().toISOString() };
      console.warn('[pullTable] فشل سحب ' + table + ': ' + ((e && e.message) || e));
      return false;
    }
    if (self.suspended || seq < self._appliedSeq || seq < (self._tableAppliedSeq[table] || 0)) { console.log('  ⏭️ [pullTable] تجاهل سحب قديم (seq ' + seq + ' < ' + self._appliedSeq + ')'); return true; }
    self._tableAppliedSeq[table] = seq;
    self._tableLoadedAt[table] = Date.now();
    if (typeof DB !== 'undefined' && DB && DB.data) {
      const d = DB.data;
      if (table === 'users') { d.users = rows; d.nextUserId = Math.max(0, ...rows.map(u => u.id || 0)) + 1; }
      else if (table === 'evaluations') { d.evaluations = rows; d.nextEvalId = Math.max(0, ...rows.map(e => e.id || 0)) + 1; }
      else if (table === 'notifications') { d.notifications = rows; d.nextNotifId = Math.max(0, ...rows.map(n => n.id || 0)) + 1; }
      else if (table === 'objections') { d.objections = rows; d.nextObjectionId = Math.max(0, ...rows.map(o => o.id || 0)) + 1; }
      else if (table === 'evaluation_templates') {
        d.evaluation_templates = rows;
        const row = rows.find(r => r.template_type === 'section_based' && r.is_active) || rows.find(r => r.template_type === 'section_based');
        if (row) d.criteria = row.template_jsonb;
      }
    }
    self._lastPullError = null;
    console.log('  ✓ [pullTable] ' + table + ' (' + rows.length + ' صف)');
    return true;
  },

  /**
   * دفع كل البيانات الحالية في localStorage إلى Supabase
   */
  async pushAll() {
    // المرحلة 2-ب-2: الرفع المباشر معطّل — كل الكتابات تمرّ عبر RPCs مُصادَقة.
    // pullAll (القراءة) يبقى فعّالاً. (للتراجع: أعد writeViaRpcOnly=false)
    if (this.writeViaRpcOnly) return true;
    if (!window.sb) return false;
    if (this.syncInProgress) return false;
    this.syncInProgress = true;

    try {
      const raw = localStorage.getItem('qe_system_v6');
      if (!raw) return false;
      const data = JSON.parse(raw);

      console.log('⬆️ Pushing data to Supabase...');

      // المستخدمون
      if (data.users && data.users.length) {
        const { error } = await window.sb.from('users').upsert(data.users, { onConflict: 'id' });
        if (error) console.warn('Users sync:', error.message);
        else console.log(`  ✓ users: ${data.users.length}`);
      }

      // التقييمات
      if (data.evaluations && data.evaluations.length) {
        const { error } = await window.sb.from('evaluations').upsert(data.evaluations, { onConflict: 'id' });
        if (error) console.warn('Evaluations sync:', error.message);
        else console.log(`  ✓ evaluations: ${data.evaluations.length}`);
      }

      // الإشعارات
      if (data.notifications && data.notifications.length) {
        const { error } = await window.sb.from('notifications').upsert(data.notifications, { onConflict: 'id' });
        if (error) console.warn('Notifications sync:', error.message);
      }

      // الاعتراضات
      if (data.objections && data.objections.length) {
        const { error } = await window.sb.from('objections').upsert(data.objections, { onConflict: 'id' });
        if (error) console.warn('Objections sync:', error.message);
      }

      // سجل العمليات (آخر 100 فقط لتقليل الحمل)
      if (data.audit_logs && data.audit_logs.length) {
        const recent = data.audit_logs.slice(-100);
        const { error } = await window.sb.from('audit_logs').upsert(recent, { onConflict: 'id' });
        if (error) console.warn('Audit sync:', error.message);
      }

      // المعايير: لم تعُد تُدفع من هنا — تُحرَّر عبر RPC upsert_evaluation_template
      // (المصدر الوحيد للحقيقة = evaluation_templates لكل قسم).

      this.lastSync = Date.now();
      console.log('✅ Push complete.');
      return true;
    } catch (e) {
      console.error('❌ Push failed:', e);
      return false;
    } finally {
      this.syncInProgress = false;
    }
  },

  /**
   * المزامنة الدورية (احتياطية - Realtime يغطيها عادةً)
   */
  startAutoSync() {
    if (!SUPABASE_CONFIG.enableAutoSync) return;
    setInterval(async () => {
      if (this.syncInProgress || this.pendingPull) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof hasUnsavedWork === 'function' && hasUnsavedWork()) return;
      if (typeof _FORM_PAGES !== 'undefined' && _FORM_PAGES.includes(currentPage)) return;
      const version = this._dataVersion;
      await this.pushAll();
      const pulled = await this.pullAll(false, this.tablesForPage(currentPage, currentParams));
      if (currentPage === 'evaluations' && window.EvaluationList) { await window.EvaluationList.load(true); return; }
      if(window.ReportData && ReportData.supported(currentPage)){
        const page=currentPage,params={...currentParams};
        try { if(await ReportData.load(page,params,true) && currentPage===page) this.scheduleUIRefresh(); }
        catch(error) {
          if(currentPage===page && !(typeof handleSessionError==='function' && handleSessionError(error.message)) && typeof Toast!=='undefined')
            Toast.error('تعذّر تحديث التقرير؛ المعروض آخر بيانات محمّلة. أعد فتح التقرير للمحاولة.');
        }
        return;
      }
      const detailId = this.detailIdForPage(currentPage, currentParams);
      if (detailId) await this.loadEvaluation(detailId);
      // Dashboard/workflow views have their own small RPC, so keep their refresh.
      const rpcPage = ['dashboard','quality-report','cg-requests','cg-objections','cg-actions-report','audit-log'].includes(currentPage);
      if (pulled !== false && (version !== this._dataVersion || rpcPage)) this.scheduleUIRefresh();
    }, SUPABASE_CONFIG.syncInterval);
    console.log(`🔄 Auto-sync enabled (every ${SUPABASE_CONFIG.syncInterval / 1000}s)`);
  },

  /**
   * إعداد Realtime subscriptions لكل جدول
   * عند أي تغيير: pullAll() ثم scheduleUIRefresh()
   */
  setupRealtime() {
    // مُعطّل: حلّ محلّه js/realtime-service.js (لتفادي اشتراك مزدوج). يبقى للتوافق فقط.
    console.log('ℹ️ setupRealtime المضمّن مُعطّل — تُدار الاشتراكات عبر RealtimeService');
    return;
    /* eslint-disable no-unreachable */
    if (!window.sb) return;
    if (!SUPABASE_CONFIG.enableRealtime) {
      console.log('ℹ️ Realtime معطّل في الإعدادات');
      return;
    }
    if (this.realtimeChannels.length > 0) {
      console.log('ℹ️ Realtime channels مُفعّلة بالفعل');
      return;
    }

    this.TABLES.forEach(table => {
      const channel = window.sb
        .channel(`public:${table}`)
        .on('postgres_changes',
          { event: '*', schema: 'public', table: table },
          async (payload) => {
            // تجاهل الأحداث أثناء عملية push محلية لتفادي حلقات
            if (this.syncInProgress) return;
            console.log(`🔔 Realtime ${table} ${payload.eventType}`);
            await this.pullAll();
            this.scheduleUIRefresh();
          }
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            console.log(`📡 Realtime مُفعّل: ${table}`);
          }
        });
      this.realtimeChannels.push(channel);
    });
  },

  /**
   * إغلاق كل قنوات Realtime
   */
  teardownRealtime() {
    if (!window.sb) return;
    this.realtimeChannels.forEach(ch => {
      try { window.sb.removeChannel(ch); } catch (_) {}
    });
    this.realtimeChannels = [];
  },

  /**
   * Hook بعد كل تعديل في DB لدفع التغييرات لـ Supabase
   * - idempotent: لن يُربط مرتين
   */
  hookDBSave() {
    if (this._hooked) return;
    if (!window.DB || typeof window.DB.save !== 'function') {
      console.warn('⚠️ DB غير جاهز، لن يتم hook الـ save');
      return;
    }
    const originalSave = window.DB.save.bind(window.DB);
    window.DB.save = (...args) => {
      const result = originalSave(...args);
      // دفع غير متزامن (لا ننتظر النتيجة)
      this.pushAll().catch(e => console.warn('Background push failed:', e.message));
      return result;
    };
    this._hooked = true;
    console.log('✓ DB.save hooked - كل تعديل سيُدفع لـ Supabase تلقائياً');
  }
};

// ★ #66: أدوات تصحيح الكاش (DevTools)
window.__CACHE_DEBUG__ = window.__CACHE_DEBUG__ || false;   // فعّله: window.__CACHE_DEBUG__ = true
window.__CLEAR_CACHE__ = function () {
  try {
    Object.keys(localStorage).filter(k => k.indexOf('qe_ttl_') === 0).forEach(k => localStorage.removeItem(k));
    localStorage.removeItem('qe_system_v6');
    console.log('🧹 تم مسح الكاش (qe_ttl_* + qe_system_v6). أعد التحميل.');
  } catch (e) { console.warn(e); }
};

// ============================================
// Bootstrap: إعداد المزامنة عند تحميل الصفحة
// ★ #66: السحب الأولي يُدار في bootApp (SWR: رسم من الكاش ثم سحب خلفي) — هنا الإعداد فقط، بلا سحب حاجب مزدوج.
// ============================================
window.addEventListener('DOMContentLoaded', async () => {
  if (!window.sb) {
    console.log('ℹ️ Supabase غير مهيأ - النظام يعمل بـ localStorage فقط');
    return;
  }
  // اربط hook لدفع كل تعديل لاحق إلى Supabase
  window.SupabaseSync.hookDBSave();
  // فعّل Realtime عبر RealtimeService (لا يعتمد على اكتمال السحب)
  if (window.RealtimeService && window.RealtimeService.start) window.RealtimeService.start();
  // شغّل المزامنة الدورية الاحتياطية (كل 120s — #65)
  window.SupabaseSync.startAutoSync();
});
