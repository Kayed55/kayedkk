'use strict';
function renderCgFrequentErrors() {
if (!(currentUser.role === 'admin' || currentUser.role === 'quality_officer' || currentUser.role === 'supervisor')) return '<div class="alert alert-danger">غير مصرح</div>';
let evs = (DB.data.evaluations||[]).filter(e => e.template_type === 'pdf_based_weekly');
if (currentUser.role === 'supervisor') { const my = new Set(DB.getUsers({role:'employee'}).filter(x=>x.supervisor_id===currentUser.id||x.supervisor_name===currentUser.full_name).map(x=>x.id)); evs = evs.filter(e => my.has(e.employee_id)); }
const agg = new Map();
evs.forEach(e => { const crit = (e.template_snapshot && e.template_snapshot.criteria) || []; const scores = e.section_scores || e.items || {};
crit.forEach(c => { const s = scores[c.id]; if (s == null) return; const w = +c.weight||0; const pct = w>0 ? (+s/w*100) : 0;
const template=e.template_snapshot?.name||usedTemplateLabel(e),key=JSON.stringify([e.template_id??e.template_snapshot?.id??null,template,String(c.id),c.name,w]);
if (!agg.has(key)) agg.set(key,{ name:c.name, template, sumPct:0, count:0, sumRaw:0, weight:w });
const a=agg.get(key);a.sumPct+=pct;a.count++;a.sumRaw+=+s; }); });
const rows = [...agg.values()].map(a => ({ name:a.name, template:a.template, count:a.count, avgPct: Math.round(a.sumPct/a.count*10)/10, avgRaw: Math.round(a.sumRaw/a.count*10)/10, weight:a.weight })).sort((x,y)=>x.avgPct - y.avgPct);
const body = rows.map((r,i) => `<tr>
<td><div style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:${i===0?'#ef4444':i===1?'#f59e0b':'#e2e8f0'};color:${i<2?'white':'#334155'};font-weight:700">${i+1}</div></td>
<td><strong>${Utils.escape(r.name)}</strong><div style="font-size:12px;color:var(--muted)">${Utils.escape(r.template)}</div></td>
<td style="text-align:center">${r.count}</td>
<td style="text-align:center">${Utils.gradeBadge(r.avgPct)}</td>
<td style="text-align:center">${r.avgRaw} / ${r.weight}</td>
</tr>`).join('') || '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">لا توجد تقييمات بعد</td></tr>';
return `<div class="page-header"><div><div class="page-title">⚠️ المعايير الأدنى أداءً — Creative Gene</div><div class="page-subtitle">المعايير مرتّبة تصاعدياً حسب متوسط الأداء (الأضعف أولاً)</div></div></div>
<div class="card"><div style="overflow-x:auto"><table class="table"><thead><tr><th>#</th><th>المعيار</th><th style="text-align:center">عدد التقييمات</th><th style="text-align:center">متوسط الأداء</th><th style="text-align:center">متوسط الدرجة</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}
