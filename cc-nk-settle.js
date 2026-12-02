/* ─────────────────────────────────────────────────────────────
   NK-ABRECHNUNGEN in the tenant card — read-only from Settlements
   cc-nk-settle.js  (phase 3f)

   Settlements is the one place where NK-Abrechnungen are made and tracked
   (ctrl_settlements + abr_results). The tenant card only shows them:
   period · status · result, and "Open in Settlements".
   Entries from the old tracking (nk_entries / rnt_nk_entries) stay visible
   below, read-only, so nothing disappears.
   ───────────────────────────────────────────────────────────── */

const CC_NKS = { rows: null, res: null, loading: null, casaProp: null, letters: [], units: [] };

function _ccNksDb() { return (typeof sbL !== 'undefined' && sbL) ? sbL : null; }
function _ccNksEsc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _ccNksD(iso) { const s = String(iso || '').slice(0, 10); return s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : ''; }
function _ccNksEur(n) { return (Number(n) || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; }

async function ccNksLoad() {
  const db = _ccNksDb(); if (!db) return;
  if (CC_NKS.loading) return CC_NKS.loading;
  CC_NKS.loading = Promise.all([
    db.from('ctrl_settlements').select('*').not('tenant_id', 'is', null),
    db.from('abr_results').select('*'),
    db.from('ctrl_properties').select('*'),                            // NK period start of every property
    db.from('properties').select('id,name,kaufdatum'),                 // purchase date (Properties) — the only source
    // Nov 2026: the letters Settlements keeps when a letter is marked as sent (archive · Documents › NK-Abrechnungen)
    db.from('nk_letters').select('id,app,property_id,year,period_from,period_to,tenant_id,file_path,file_name,sent_at').order('sent_at', { ascending: false }),
    // Rentals: the Controlling units a flat is linked to (Settlements links flats this way · ctlUnitLink)
    _ccNksApp() === 'rentals' ? db.from('ctrl_units').select('id,property_id,source_type,source_ref').eq('source_type', 'rentals_apartment') : null,
  ]).then(([a, b, c, d, e, f]) => {
    const app = _ccNksApp();                                             // clean split: only this app's lines
    // a part that could not be loaded (connection) keeps what was there (e.g. the phone's copy) — never "not sent yet"
    const got = (x, prev) => x && !x.error ? (x.data || []) : (prev || []);
    CC_NKS.rows = got(a, CC_NKS.rows).filter(r => !r.app || r.app === app);
    CC_NKS.res  = got(b, CC_NKS.res);
    CC_NKS.props = got(c, CC_NKS.props);
    CC_NKS.buys  = got(d, CC_NKS.buys);
    CC_NKS.casaProp = CC_NKS.props.find(p => Number(p.id) === 7) || {};
    CC_NKS.letters = got(e, CC_NKS.letters);
    CC_NKS.units = got(f, CC_NKS.units);
    document.querySelectorAll('.cc-nks').forEach(el => { el.innerHTML = _ccNksInner(el.dataset.tid, el._legacy || [], el._due || []); });
    _ccNkDocsRedraw();
  }).catch(() => { if (!CC_NKS.rows) CC_NKS.rows = []; if (!CC_NKS.res) CC_NKS.res = []; })
    .finally(() => { CC_NKS.loading = null; });
  return CC_NKS.loading;
}

/* Is an NK-Abrechnung still open for this tenant? The same data the section shows:
   Settlements (not done / not paid / not "nicht durchgeführt") + old tracking not paid. */
/* Dec 2026: a tenant's NK line — not the Pauschal part of a year (Settlements lists it, note 'Pauschal', only so it can be
   marked 'no NK'): marked so, it showed on the card as "NK 01.01.–30.06. skipped" and hid the open Kalt + NK part */
const _ccNksIsNk = r => (!r.kind || r.kind === 'nk_tenant') && String(r.note || '') !== 'Pauschal';
function ccNksHasOpen(tid, legacy, due) {
  const rows = (CC_NKS.rows || []).filter(r => String(r.tenant_id) === String(tid) && _ccNksIsNk(r));
  if (rows.some(r => !_NK_DONE.includes(r.status))) return true;
  if ((legacy || []).some(e => !e.paid)) return true;
  return ccNksDueOpen(tid, legacy, due).length > 0;
}

/* ── DUE NK-Abrechnungen (Casa) — the same rules as Settlements ─────────────
   A tenant owes an Abrechnung for every settlement period that has ENDED, whose
   Frist (period end + 12 months) has not passed, and in which they paid
   Kalt + NK on at least one day. Pauschal-only spans never count.
   Done = a Settlements line "erledigt / bezahlt / nicht durchgeführt"
   (or an old entry marked paid). Nothing entered yet = open.              */
const _nkAdd = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const _NK_DONE = ['erledigt', 'bezahlt', 'nicht durchgeführt'];
function _ccNksToday() { return typeof ccTodayISO === 'function' ? ccTodayISO() : new Date().toISOString().slice(0, 10); }
function ccNksPeriods(prop) {
  const p = prop || CC_NKS.casaProp || {}, today = _ccNksToday();
  const st = /^\d{2}-\d{2}$/.test(String(p.nk_period_start || '')) ? p.nk_period_start : '01-01';
  const since = _ccNksSince(p), ty = Number(today.slice(0, 4)), out = [];
  for (let y = ty - 3; y <= ty; y++) {
    const from = y + '-' + st, to = _nkAdd((y + 1) + '-' + st, -1);
    if (since && to < since) continue;                 // ended before the purchase → the seller settles it
    // B21: the year of the purchase counts in full — the buyer settles the whole running period with the tenant
    // (same rule as Controlling + Settlements; was cut at the purchase date → the card showed another period)
    const frist = _nkAdd((y + 2) + '-' + st, -1);
    if (to < today && frist >= today) out.push({ from, to, frist, year: Number(to.slice(0, 4)) });
  }
  return out;
}
/* Purchase date of a Controlling property = Properties › Purchase date (linked by loan_ref, else by name) */
const _ccNksNorm = s => String(s || '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');   // as Controlling's _cxNorm
function _ccNksSince(p) {
  const norm = _ccNksNorm;
  const L = CC_NKS.buys || [];
  const l = p && p.loan_ref ? L.find(x => String(x.id) === String(p.loan_ref)) : L.find(x => p && norm(x.name) === norm(p.name));
  const s = String((l && l.kaufdatum) || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[0];
  if ((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  if ((m = s.match(/^(\d{4})$/))) return m[1] + '-01-01';
  return '';
}
function _ccNksPerLabel(from, to) { return _ccNksD(from) + '–' + _ccNksD(to); }   // always dd.mm.yyyy–dd.mm.yyyy
/* Which app this page is: Rentals or Casa Castel (each page has only one tenants tab) */
function _ccNksApp() { return typeof _rntRecords !== 'undefined' ? 'rentals' : 'casa'; }
/* Rentals: the Controlling property of a flat — found by id first: the property linked to the flat
   (ctrl_properties.rentals_apartment_ref), then a Controlling unit linked to the flat (ctrl_units, the way Settlements
   links flats), then the property of the tenant's own Settlements line. The name (Controlling's normalisation) is the
   last fallback only — never Casa Castel (7), never a property linked to another flat, and never for a name two flats
   share (sister flats such as "Adam-K-S. 1-3" 1 Zi / 2 Zi each have their own property). */
function _ccNksPropForApt(apt, tid) {
  if (!apt || apt.id == null) return null;
  const P = CC_NKS.props || [], U = (CC_NKS.units || []).filter(u => u.source_type === 'rentals_apartment'), id = String(apt.id);
  const byId = pid => (pid != null && Number(pid) !== 7 && P.find(x => String(x.id) === String(pid))) || null;
  const ref = P.find(x => x.rentals_apartment_ref != null && String(x.rentals_apartment_ref) === id);
  if (ref) return ref;
  for (const u of U) if (String(u.source_ref) === id && byId(u.property_id)) return byId(u.property_id);
  if (tid != null) {
    const own = (CC_NKS.rows || []).find(r => String(r.tenant_id) === String(tid) && (!r.kind || r.kind === 'nk_tenant') && byId(r.property_id));
    if (own) return byId(own.property_id);
  }
  const n = _ccNksNorm(apt.name); if (!n) return null;
  const apts = typeof appApartments !== 'undefined' && Array.isArray(appApartments) ? appApartments : [];
  if (apts.some(a => String(a.id) !== id && _ccNksNorm(a.name) === n)) return null;
  const linked = x => (x.rentals_apartment_ref != null && String(x.rentals_apartment_ref) !== '') || U.some(u => String(u.property_id) === String(x.id));
  return P.find(x => Number(x.id) !== 7 && !linked(x) && _ccNksNorm(x.name) === n) || null;
}
/* Rentals: the due periods come from the apartment's own Abrechnungszeitraum (Controlling property) */
function ccNksDueFor(rec, apt, hasKaltNK) {   // hasKaltNK(from, to): as ccNksDue — a Pauschal-only period is not due (Rentals n40)
  const p = _ccNksPropForApt(apt, rec && rec.id);
  return p ? ccNksDue(rec, hasKaltNK || null, p).map(x => ({ ...x, pid: p.id })) : [];
}
/* hasKaltNK(from, to) → true when the tenant paid Kalt + NK on any day of that span · Casa (K2, 52): or the Kalt + NK
   stretch itself ({ from, to }), the line Settlements keeps for it → spanFrom / spanTo (a Pauschal part is not in it) */
function ccNksDue(rec, hasKaltNK, prop) {
  const mb = String(rec && rec.mietbeginn || '').slice(0, 10);
  if (!mb) return [];
  const me = String(rec.mietende || '').slice(0, 10) || '9999-12-31';
  return ccNksPeriods(prop).map(P => {
    const from = mb > P.from ? mb : P.from, to = me < P.to ? me : P.to;
    if (from > to) return null;
    const kn = typeof hasKaltNK === 'function' ? hasKaltNK(from, to) : true;
    if (!kn) return null;                                                          // pauschal → no Abrechnung
    const s = typeof kn === 'object' ? kn : { from, to };
    return { ...P, spanFrom: s.from, spanTo: s.to, label: _ccNksPerLabel(P.from, P.to) };
  }).filter(Boolean);
}
/* The due periods that are not done yet */
function ccNksDueOpen(tid, legacy, due) {
  const rows = (CC_NKS.rows || []).filter(r => String(r.tenant_id) === String(tid) && _ccNksIsNk(r));
  return (due || []).filter(d => {
    const m = rows.filter(r => Number(r.covers_year) === d.year || (String(r.period_from).slice(0, 10) >= d.from && String(r.period_from).slice(0, 10) <= d.to));
    if (m.length) return m.some(r => !_NK_DONE.includes(r.status));
    const old = (legacy || []).filter(e => String(e.period || '').includes(String(d.year)));
    if (old.length) return old.some(e => !e.paid);
    return true;
  });
}

/* A period's year: "2025", or "2025/26" for a period over two years */
function _ccNksYr(a, b) { a = String(a || '').slice(0, 4); b = String(b || '').slice(0, 4); return !b || a === b ? a : a + '/' + b.slice(2); }
/* Which NK-Abrechnung is open, for the card pill: "NK 2025 open" (oldest open first) */
function ccNksOpenLabel(tid, legacy, due) {
  const dOpen = ccNksDueOpen(tid, legacy, due).sort((a, b) => a.from.localeCompare(b.from));
  const rows = (CC_NKS.rows || []).filter(r => String(r.tenant_id) === String(tid) && _ccNksIsNk(r)
    && !['erledigt', 'bezahlt', 'nicht durchgeführt'].includes(r.status))
    .sort((a, b) => String(a.period_from).localeCompare(String(b.period_from)));
  // Nov 2026 (owner: shorter): the year only — "NK 2025 open", a period over two years "NK 2025/26 open" (oldest open first)
  const yr = _ccNksYr;
  let lbl = '', from = '';
  if (rows.length && rows[0].period_from && rows[0].period_to) { lbl = yr(rows[0].period_from, rows[0].period_to); from = String(rows[0].period_from).slice(0, 10); }
  if (dOpen.length && (!from || dOpen[0].spanFrom <= from)) lbl = yr(dOpen[0].from, dOpen[0].to);   // K2: the same line → its NK year ("2025/26")
  if (!lbl) {
    const o = (legacy || []).filter(e => !e.paid).sort((a, b) => String(a.period || '').localeCompare(String(b.period || '')))[0];
    const ys = o ? String(o.period || '').match(/20\d\d/g) : null;
    lbl = ys ? (ys.length > 1 && ys[0] !== ys[ys.length - 1] ? ys[0] + '/' + ys[ys.length - 1].slice(2) : ys[ys.length - 1]) : (o ? String(o.period || '') : '');
  }
  return lbl ? 'NK ' + lbl + ' open' : 'NK open';
}

/* An entry from the old NK tracking: mark it done or delete it — right here, no SQL.
   (New Abrechnungen are made in Settlements.) */
async function ccNksOldAction(id, tid) {
  const casa = typeof _tnNK !== 'undefined' && _tnNK[tid];
  const map  = casa ? _tnNK : (typeof _rntNK !== 'undefined' ? _rntNK : null);
  const table = casa ? 'nk_entries' : 'rnt_nk_entries';
  const list = map && map[tid] ? map[tid] : [];
  const e = list.find(x => String(x.id) === String(id));
  const db = _ccNksDb();
  if (!e || !db) return;
  // Rentals has no in-app dialog yet → plain question, "Mark done" only
  if (typeof ccDialog !== 'function') {
    if (e.paid || !(await ccConfirm('Mark as done?', 'NK ' + ccEscHtml(e.period || '') + ' (old tracking)', 'Mark as done'))) return;
  }
  const v = typeof ccDialog !== 'function' ? 'done' : await ccDialog({ icon: 'ti-receipt', title: 'NK ' + _ccNksEsc(e.period || ''),
    body: 'An entry from the old NK tracking. New Abrechnungen are made in Settlements.',
    actions: [{ label: 'Cancel', value: null }, { label: 'Delete', value: 'del', danger: true, icon: 'ti-trash' },
              ...(e.paid ? [] : [{ label: 'Mark done', value: 'done', primary: true }])] });
  if (!v) return;
  if (v === 'del') {
    if (!(await ccConfirm('Delete NK ' + _ccNksEsc(e.period || '') + '?', 'This old entry is removed for good.', 'Delete', true))) return;
    const { error } = await db.from(table).delete().eq('id', e.id);
    if (error) { if (typeof ccSaveFailed === 'function') ccSaveFailed(error, 'NK entry'); return; }
    map[tid] = list.filter(x => x !== e);
  } else {
    const { error } = await db.from(table).update({ sent: true, paid: true }).eq('id', e.id);
    if (error) { if (typeof ccSaveFailed === 'function') ccSaveFailed(error, 'NK entry'); return; }
    e.sent = true; e.paid = true;
  }
  if (typeof _tnRender === 'function') _tnRender();
  if (typeof _rntRender === 'function') _rntRender();
}

/* ── SKIP an NK-Abrechnung ("I'm not doing this one") ─────────────────────
   Saved exactly like Settlements does: a ctrl_settlements line with status
   "nicht durchgeführt". Pill and count disappear; the line stays, greyed,
   and can be reopened. Casa only: skip one year for every Casa tenant.      */
const _NK_CASA_PROP = 7;
function _ccNksName(tid) {   // n41: ccfRec serves both apps (Rentals had no name here)
  const r = typeof ccfRec === 'function' ? ccfRec(tid)
          : typeof _tnRecords !== 'undefined' ? _tnRecords.find(x => String(x.id) === String(tid)) : null;
  return r ? ([r.first_name, r.last_name].filter(Boolean).join(' ') || r.room || '') : '';
}
function _ccNksRefresh() {
  document.querySelectorAll('.cc-nks').forEach(el => { el.innerHTML = _ccNksInner(el.dataset.tid, el._legacy || [], el._due || []); });
  _ccNkDocsRedraw();
  if (typeof _tnRender === 'function') _tnRender();
  if (typeof _rntRender === 'function') _rntRender();
}
async function _ccNksSetStatus(row, status) {
  const db = _ccNksDb(); if (!db) return false;
  const { data, error } = await db.from('ctrl_settlements').update({ status }).eq('id', row.id).select().single();
  if (error) { if (typeof ccSaveFailed === 'function') ccSaveFailed(error, 'NK-Abrechnung'); return false; }
  Object.assign(row, data || { status });
  return true;
}
async function _ccNksInsertSkip(tid, d) {
  const db = _ccNksDb(); if (!db) return false;
  const row = { property_id: _NK_CASA_PROP, tenant_id: tid, app: 'casa', kind: 'nk_tenant', covers_year: d.year,
                period_from: d.spanFrom, period_to: d.spanTo, note: null, status: 'nicht durchgeführt' };
  const { data, error } = await db.from('ctrl_settlements').insert(row).select().single();
  if (error) { if (typeof ccSaveFailed === 'function') ccSaveFailed(error, 'NK-Abrechnung'); return false; }
  CC_NKS.rows = (CC_NKS.rows || []).concat([data || row]);
  return true;
}
/* Every Casa tenant with this year still open → [{ tid, name, d (due item) | row (stored open line) }] */
function _ccNksCasaOpenForYear(year) {
  if (typeof _tnRecords === 'undefined' || typeof _tnNkDue !== 'function') return [];
  const out = [];
  _tnRecords.filter(r => r.status === 'active' || r.status === 'former').forEach(r => {
    const legacy = (typeof _tnNK !== 'undefined' && _tnNK[r.id]) || [];
    const d = ccNksDueOpen(r.id, legacy, _tnNkDue(r)).find(x => x.year === year);
    if (!d) return;
    const row = (CC_NKS.rows || []).find(x => String(x.tenant_id) === String(r.id) && _ccNksIsNk(x)
      && (Number(x.covers_year) === year) && (x.status === 'offen' || x.status === 'erstellt' || !x.status));
    out.push({ tid: r.id, name: [r.first_name, r.last_name].filter(Boolean).join(' ') + ' (' + r.room + ')', d, row });
  });
  return out;
}
async function _ccNksSkipAll(year, label) {
  const list = _ccNksCasaOpenForYear(year);
  if (!list.length) return;
  const ok = await ccConfirm('Skip NK ' + _ccNksEsc(label) + ' for all?',
    'Marks it "nicht durchgeführt" for ' + list.length + ' tenant' + (list.length === 1 ? '' : 's') + ':<br><strong>' +
    list.map(x => _ccNksEsc(x.name)).join('<br>') + '</strong><br>You can reopen each one later.', 'Skip all', true);
  if (!ok) return;
  for (const x of list) { if (x.row) await _ccNksSetStatus(x.row, 'nicht durchgeführt'); else await _ccNksInsertSkip(x.tid, x.d); }
  if (typeof ccToast === 'function') ccToast('NK ' + label + ' skipped for ' + list.length);
  _ccNksRefresh();
}
async function _ccNksAskSkip(title, body, casaYear, label) {
  if (typeof ccDialog !== 'function') return confirm(title + '\n\nMark as "nicht durchgeführt"?') ? 'one' : null;
  const others = casaYear ? _ccNksCasaOpenForYear(casaYear).length : 0;
  return ccDialog({ icon: 'ti-receipt', title, body,
    actions: [{ label: 'Cancel', value: null },
              ...(others > 1 ? [{ label: 'Skip all ' + label, value: 'all' }] : []),
              { label: 'Skip', value: 'one', primary: true }] });
}
/* A due year with nothing entered yet (Casa) */
async function ccNksDueAction(tid, year) {
  const rec = typeof _tnRecords !== 'undefined' ? _tnRecords.find(r => String(r.id) === String(tid)) : null;
  const d = rec && typeof _tnNkDue === 'function' ? ccNksDueOpen(tid, (typeof _tnNK !== 'undefined' && _tnNK[tid]) || [], _tnNkDue(rec)).find(x => x.year === year) : null;
  if (!d) return;
  const v = await _ccNksAskSkip('NK ' + _ccNksEsc(d.label) + ' · ' + _ccNksEsc(_ccNksName(tid)),
    _ccNksD(d.spanFrom) + ' – ' + _ccNksD(d.spanTo) + ' · due by ' + _ccNksD(d.frist) +
    '<br>Not doing this one? It is saved as "nicht durchgeführt", the same as in Settlements. You can reopen it any time.', year, d.label);
  if (v === 'all') return _ccNksSkipAll(year, d.label);
  if (v === 'one' && await _ccNksInsertSkip(tid, d)) _ccNksRefresh();
}
/* A line from Settlements: open → skip · skipped → reopen */
async function ccNksRowAction(tid, id) {
  const row = (CC_NKS.rows || []).find(r => String(r.id) === String(id)); if (!row) return;
  const per = _ccNksD(row.period_from) + ' – ' + _ccNksD(row.period_to);
  if (row.status === 'nicht durchgeführt') {
    const ok = typeof ccConfirm === 'function'
      ? await ccConfirm('Reopen this NK-Abrechnung?', per + ' · ' + _ccNksEsc(_ccNksName(tid)) + ' is due again.', 'Reopen')
      : confirm('Reopen NK ' + per + '?');
    if (ok && await _ccNksSetStatus(row, 'offen')) _ccNksRefresh();
    return;
  }
  const casa = Number(row.property_id) === _NK_CASA_PROP;
  const year = Number(row.covers_year) || Number(String(row.period_to || '').slice(0, 4));   // Skip all (Casa) goes by the year
  const label = row.period_from && row.period_to ? _ccNksYr(row.period_from, row.period_to) : String(year);   // n41: the row's own period
  const v = await _ccNksAskSkip('NK ' + label + ' · ' + _ccNksEsc(_ccNksName(tid)),
    per + '<br>Not doing this one? It is saved as "nicht durchgeführt", the same as in Settlements. You can reopen it any time.', casa ? year : null, label);
  if (v === 'all') return _ccNksSkipAll(year, label);
  if (v === 'one' && await _ccNksSetStatus(row, 'nicht durchgeführt')) _ccNksRefresh();
}

/* legacy = the tenant's entries from the old tracking (tap one to mark it done or delete it) */
function ccNksSectionHTML(tid, ctx, legacy, due) {
  if (CC_NKS.rows === null && !CC_NKS.loading) setTimeout(ccNksLoad, 0);
  const sec = ctx === 'modal' ? 'tn-msec' : 'tn-sec';
  const id = 'nks-' + String(tid).replace(/[^A-Za-z0-9]/g, '').slice(0, 16) + (ctx === 'modal' ? '-m' : '');
  setTimeout(() => { const el = document.getElementById(id); if (el) { el._legacy = legacy || []; el._due = due || []; } }, 0);
  return `<div class="${sec} cc-nks-wrap"><div class="tn-sec-body" style="padding-top:10px;padding-bottom:12px">
    <div class="cc-nks-head"><span class="tn-sec-lbl">NK-Abrechnungen</span></div>
    <div class="cc-nks" id="${id}" data-tid="${_ccNksEsc(tid)}">${_ccNksInner(tid, legacy || [], due || [])}</div>
    <div class="cc-sec-foot"><a class="cc-foot-btn" href="settlements.html"><i class="ti ti-external-link"></i> Open Settlements</a></div>
  </div></div>`;
}
function _ccNksInner(tid, legacy, due) {
  if (CC_NKS.rows === null) return '<p class="tn-empty">Loading…</p>';
  _ccNksStyle();
  const app = _ccNksApp();
  const rows = CC_NKS.rows.filter(r => String(r.tenant_id) === String(tid) && _ccNksIsNk(r) && (!r.app || r.app === app))
    .sort((a, b) => String(b.period_from).localeCompare(String(a.period_from)));
  const first = _ccNksFirst(tid);
  const eur = _ccNksEur, d = _ccNksD;
  const via = { zahlung: 'by transfer', miete: 'with the rent', kaution: 'via Kaution', hausgeld: 'with the Hausgeld' };
  const link = (r, made) => `<a class="cc-nkb__l" href="${_ccNksLink(r, tid)}">${made ? 'Open NK-Abrechnung' : 'Make it in Settlements'} <i class="ti ti-arrow-up-right" aria-hidden="true"></i></a>`;
  const block = r => {
    const x = _ccNksResultRow(r), skipped = r.status === 'nicht durchgeführt', done = _NK_DONE.includes(r.status) && !skipped;
    const dir = x ? Number(x.direction) || 0 : 0, amt = x ? Number(x.amount) || 0 : 0;
    const per = _ccNksPerLabel(String(r.period_from).slice(0, 10), String(r.period_to).slice(0, 10));
    let pill, sent, cls;
    if (skipped)        { pill = ['tnp-gray', 'skipped'];  cls = 'nil';  sent = 'Not made – skipped'; }
    else if (!x)        { pill = ['tnp-amber', 'open'];    cls = 'wait'; sent = 'Not made yet'; }
    else if (!amt || !dir) { pill = [done ? 'tnp-green' : 'tnp-blue', done ? 'settled' : 'sent']; cls = 'nil'; sent = 'Balanced – no money moves'; }
    else if (dir > 0)   { pill = done ? ['tnp-green', 'paid'] : ['tnp-blue', 'sent']; cls = 'in';
                          sent = done ? `${_ccNksEsc(first)} paid you <b>${eur(amt)}</b>` : `${_ccNksEsc(first)} pays you <b>${eur(amt)}</b>`; }
    else                { pill = done ? ['tnp-green', 'returned'] : ['tnp-blue', 'sent']; cls = 'out';
                          sent = done ? `You returned <b>${eur(amt)}</b> to ${_ccNksEsc(first)}` : `${_ccNksEsc(first)} gets <b>${eur(amt)}</b> back`; }
    const meta = x ? ['Letter ' + d(x.result_date), done && r.paid_date ? (dir < 0 ? 'returned ' : 'paid ') + d(r.paid_date) : '', dir ? via[x.settle_via || r.settled_via || 'zahlung'] || '' : ''].filter(Boolean).join(' · ') : '';
    const act = !x || skipped ? `<button type="button" class="cc-nkb__x" onclick="ccNksRowAction('${_ccNksEsc(String(tid))}','${_ccNksEsc(String(r.id))}')">${skipped ? 'Reopen' : 'Skip'}</button>` : '';
    return `<div class="cc-nkb"><div class="cc-nkb__h"><span class="cc-nkb__t">NK ${per}</span><span class="tnp ${pill[0]}">${pill[1]}</span></div>
      <div class="cc-nkb__s is-${cls}">${sent}</div>${meta ? `<div class="cc-nkb__m">${meta}</div>` : ''}
      <div class="cc-nkb__f">${skipped ? '' : link(r, !!x)}${act}</div></div>`;
  };
  // due, but nothing entered in Settlements yet
  const pending = ccNksDueOpen(tid, legacy, due).filter(dd => !rows.some(r => Number(r.covers_year) === dd.year
    || (String(r.period_from).slice(0, 10) >= dd.from && String(r.period_from).slice(0, 10) <= dd.to)))
    .map(dd => {
      const r = { period_from: dd.spanFrom, period_to: dd.spanTo, covers_year: dd.year, property_id: dd.pid || null };
      const skip = app === 'casa' ? `<button type="button" class="cc-nkb__x" onclick="ccNksDueAction('${_ccNksEsc(String(tid))}',${dd.year})">Skip</button>` : '';
      return `<div class="cc-nkb"><div class="cc-nkb__h"><span class="cc-nkb__t">NK ${_ccNksPerLabel(dd.spanFrom, dd.spanTo)}</span><span class="tnp tnp-amber">open</span></div>
        <div class="cc-nkb__s is-wait">Not made yet · Frist ${d(dd.frist)}</div><div class="cc-nkb__f">${link(r, false)}${skip}</div></div>`;
    }).join('');
  const old = (legacy || []).slice().sort((a, b) => String(b.period || '').localeCompare(String(a.period || ''))).map(e => `
    <button type="button" class="cc-nks-row is-old" onclick="ccNksOldAction('${_ccNksEsc(String(e.id))}','${_ccNksEsc(String(tid))}')">
      <span class="cc-nks-per">${_ccNksEsc(e.period || '')}</span>
      <span class="cc-nks-res">${e.amount ? _ccNksEur(e.amount) : ''}</span>
      <span class="tnp ${e.paid ? 'tnp-green' : e.sent ? 'tnp-blue' : 'tnp-amber'}">${e.paid ? 'done' : e.sent ? 'sent' : 'open'}</span>
      <i class="ti ti-chevron-right" style="font-size:13px;color:var(--cc-stone)" aria-hidden="true"></i></button>`).join('');
  return ((rows.length || pending) ? pending + rows.map(block).join('') : '<p class="tn-empty">No NK-Abrechnung due.</p>') +
    (old ? `<div class="cc-nks-old-lbl">Earlier (old tracking)</div>${old}` : '');
}
function _ccNksResultRow(r) {
  const list = (CC_NKS.res || []).filter(a => a.status !== 'storniert');
  return (r.result_id ? list.find(a => String(a.id) === String(r.result_id)) : null)
    || list.find(a => String(a.tenant_id || '') === String(r.tenant_id || '') && a.period_from && String(a.period_from).slice(0, 10) === String(r.period_from).slice(0, 10)) || null;
}
function _ccNksFirst(tid) {
  const list = typeof _rntRecords !== 'undefined' ? _rntRecords : (typeof _tnRecords !== 'undefined' ? _tnRecords : []);
  const r = list.find(x => String(x.id) === String(tid));
  return (r && (r.first_name || r.last_name)) || 'The tenant';
}
/* "Open NK-Abrechnung" → Settlements opens that tab, year and tenant (settlements-ui.js · stOpenLink) · Casa (K2, 56): and
   that line's first day — a year with a Pauschal part has two parts, the link opened the Pauschal one ('no NK letter') */
function _ccNksLink(r, tid) {
  // K2: the NK year = the year its period ends (Settlements' year, the line's covers_year) — a part or a stay that ends
  // earlier (a 01.07.–30.06. period: Kalt + NK until 31.12., a move-out in autumn) opened the year before
  const app = _ccNksApp(), y = Number(r.covers_year) || Number(String(r.period_to || '').slice(0, 4)) || '';
  // Dec 2026: Rentals too (its link opened the tenant's first line — the Pauschal part)
  const f = /^\d{4}-\d{2}-\d{2}/.test(String(r.period_from || '')) ? '&f=' + String(r.period_from).slice(0, 10) : '';
  return 'settlements.html#tab=' + (app === 'casa' ? 'casa' : 'rentals') + '&y=' + y + '&t=' + encodeURIComponent(tid) + f + (app === 'rentals' && r.property_id ? '&p=' + r.property_id : '');
}
function _ccNksStyle() {
  if (document.getElementById('cc-nkb-style')) return;
  const s = document.createElement('style'); s.id = 'cc-nkb-style';
  s.textContent = `
.cc-nkb{padding:12px 0;border-top:var(--cc-border);display:flex;flex-direction:column;gap:6px}
.cc-nkb:first-child{border-top:none;padding-top:4px}
.cc-nkb__h{display:flex;align-items:center;justify-content:space-between;gap:10px}
.cc-nkb__t{font-family:'Cormorant Garamond',Georgia,serif;font-size:19px;color:var(--cc-ink);line-height:1.15}
.cc-nkb__s{padding:9px 12px;border-radius:10px;font-size:13.5px;line-height:1.35}
.cc-nkb__s b{font-weight:600}
.cc-nkb__s.is-in{background:#EEF5E6;color:#27500A}.cc-nkb__s.is-out{background:#F7E9E2;color:#712B13}
.cc-nkb__s.is-wait{background:#FAEEDA;color:#633806}.cc-nkb__s.is-nil{background:var(--cc-surface);color:var(--cc-taupe)}
.cc-nkb__m{font-size:11.5px;color:var(--cc-taupe)}
.cc-nkb__f{display:flex;align-items:center;justify-content:space-between;gap:10px}
.cc-nkb__l{display:inline-flex;align-items:center;gap:4px;font-size:12.5px;color:#8A6535;text-decoration:none}
.cc-nkb__x{background:none;border:none;font:inherit;font-size:12px;color:var(--cc-taupe);text-decoration:underline;padding:4px 0;cursor:pointer}`;
  document.head.appendChild(s);
}



/* ── NK-ABRECHNUNGEN IN THE TENANT'S DOCUMENTS (Casa Castel + Rentals · Nov 2026) ───────────────────
   Owner: "an NK-Abrechnung marked as sent is in Documents — each year until they move out; either it comes from
   Settlements (marked sent) or I can upload it." One line per NK period of the tenancy (move-in → move-out, the
   running period last), skipping periods that ended before the purchase (the seller settles them) and Pauschal-only
   spans (no NK-Abrechnung). Two cells:
     Settlements — the exact letter Settlements saved when it was marked as sent (nk_letters + bucket nk-letters);
                   set back to open there → no longer shown here (the archive keeps it)
     Upload      — your own copy (tenant_documents / rnt_tenant_documents, type nk_<period start>) — e.g. a year
                   before the app
   Casa Castel: the periods of property 7. Rentals: flats and Gewerbe (parking has no NK) — the periods of the flat's
   own Controlling property (_ccNksPropForApt); a flat with no property lists only own copies that exist.          */
const NKD_SENT = ['verschickt', 'erledigt', 'bezahlt'];
const _nkdType = from => 'nk_' + from;
const _nkdD = v => String(v || '').slice(0, 10);
/* The letters each app shows: its own + hand-made letters from the Settlements Dashboard (Rentals: not Casa's 7) */
const NKD_APPS = { casa: ['casa', 'manual'], rentals: ['rentals', 'manual'] };
function _nkdLetterOk(l, app) {
  return NKD_APPS[app].includes(l.app) && !(app === 'rentals' && l.app === 'manual' && Number(l.property_id) === _NK_CASA_PROP);
}
/* The property whose NK periods the tenancy follows: Casa → property 7 · Rentals → the flat's (null: none / parking) */
function _nkdProp(rec) {
  if (_ccNksApp() === 'casa') return CC_NKS.casaProp || {};
  if (!rec || !rec.apartment_id) return null;
  const apts = typeof appApartments !== 'undefined' && Array.isArray(appApartments) ? appApartments : [];
  const apt = apts.find(a => String(a.id) === String(rec.apartment_id)) || { id: rec.apartment_id, name: '' };
  return _ccNksPropForApt(apt, rec.id);
}
/* The NK period of property p that contains the day iso */
function _nkdPeriodOf(p, iso) {
  const st = /^\d{2}-\d{2}$/.test(String((p && p.nk_period_start) || '')) ? p.nk_period_start : '01-01';
  let y = Number(iso.slice(0, 4)); if (iso < y + '-' + st) y--;
  return { from: y + '-' + st, to: _nkAdd((y + 1) + '-' + st, -1) };
}
/* The year name of an NK copy / letter starting on key: "2025", or "2024/25" for a period over the year end */
function ccNkDocYearLabel(rec, key) {
  key = _nkdD(key);
  const p = /^\d{4}-\d{2}-\d{2}$/.test(key) ? _nkdProp(rec) : null;
  if (!p) return key.slice(0, 4);
  const P = _nkdPeriodOf(p, key);
  return _ccNksYr(P.from, P.to);
}
/* Old NK tracking (nk_entries / rnt_nk_entries, free text "2025", "2024/25", "2024/2025") that names the period from → to */
function _nkdOldOf(legacy, from, to) {
  const fy = Number(from.slice(0, 4)), ty = Number(to.slice(0, 4));
  return (legacy || []).filter(e => {
    const s = String(e.period || ''), ys = (s.match(/20\d\d/g) || []).map(Number);
    const short = s.match(/(20\d\d)\s*\/\s*(\d\d)(?![\d.])/);
    if (short) ys.push(Number(short[1].slice(0, 2) + short[2]));
    if (!ys.length) return false;
    const a = Math.min(...ys), b = Math.max(...ys);
    return a === b ? b === ty : a === fy && b === ty;
  });
}
/* A kept letter belongs to the send that is valid now — not to one undone by "Back to open" (the archive keeps
   every letter): sent after the line's current result was written (created_at), else not long before its date */
function _nkdFresh(l, res, row) {
  if (!res) return true;
  if (res.created_at) return new Date(l.sent_at) >= new Date(new Date(res.created_at).getTime() - 120000);
  // no time stamp: a letter sent on or before the day of an undone result of this line ("Back to open") belongs to it
  const undone = (CC_NKS.res || []).filter(r => r.status === 'storniert' && row && String(r.tenant_id) === String(row.tenant_id)
    && _nkdD(r.period_from) === _nkdD(row.period_from)).map(r => _nkdD(r.result_date)).sort().pop() || '';
  if (undone && _nkdD(l.sent_at) <= undone) return false;
  return !res.result_date || _nkdD(l.sent_at) >= _nkAdd(_nkdD(res.result_date), -30);
}
function ccNkDocLines(rec) {
  if (!rec || !rec.id || CC_NKS.rows === null) return [];
  const app = _ccNksApp(), tid = String(rec.id), out = [];
  const p = _nkdProp(rec), mb = _nkdD(rec.mietbeginn);
  if (p && mb) {                                                                // no property (Rentals) → only own copies below
    const today = _ccNksToday(), me = _nkdD(rec.mietende);
    const last = me && me < today ? me : today;
    const since = _ccNksSince(p);
    const st = /^\d{2}-\d{2}$/.test(String(p.nk_period_start || '')) ? p.nk_period_start : '01-01';
    const hasKN = app === 'casa' ? (typeof _tnHasKaltNKBetween === 'function' ? _tnHasKaltNKBetween : null)
                                 : (typeof _rntHasKaltNKBetween === 'function' ? _rntHasKaltNKBetween : null);
    const legacy = app === 'casa' ? (typeof _tnNK !== 'undefined' && _tnNK ? _tnNK[tid] || _tnNK[rec.id] : null)
                                  : (typeof _rntNK !== 'undefined' && _rntNK ? _rntNK[tid] || _rntNK[rec.id] : null);
    const myRows = (CC_NKS.rows || []).filter(r => String(r.tenant_id) === tid && (!r.kind || r.kind === 'nk_tenant'));
    const myLetters = (CC_NKS.letters || []).filter(l => String(l.tenant_id) === tid && _nkdLetterOk(l, app));
    const resOf = r => r && r.result_id ? (CC_NKS.res || []).find(x => String(x.id) === String(r.result_id)) || null : null;
    for (let y = Number(mb.slice(0, 4)) - 1; y <= Number(last.slice(0, 4)); y++) {
      const from = y + '-' + st, to = _nkAdd((y + 1) + '-' + st, -1);
      if (to < mb || from > last) continue;                                       // not part of this tenancy
      if (since && to < since) continue;                                          // before the purchase → the seller settles it
      const spanFrom = mb > from ? mb : from, spanTo = me && me < to ? me : to;
      if (hasKN && !hasKN(rec, spanFrom, spanTo)) continue;                       // Pauschal only
      const inP = d => { const x = _nkdD(d); return x >= from && x <= to; };
      const year = _ccNksYr(from, to);
      const due = to < today;
      // marked sent / paid in the old NK tracking (before Settlements) — counts when Settlements has no line for it
      const oldSent = due && _nkdOldOf(legacy, from, to).some(e => e.sent || e.paid);
      // Settlements has one line per span of the same rent type: the Kalt + NK lines of this period each get a line
      // here (a Pauschal part has no NK-Abrechnung); no line in Settlements yet → one line for the tenancy's span
      const rowsP = myRows.filter(r => Number(r.covers_year) === Number(to.slice(0, 4)) || inP(r.period_from));
      const kRows = rowsP.filter(r => String(r.note || '') !== 'Pauschal').sort((x, z) => _nkdD(x.period_from).localeCompare(_nkdD(z.period_from)));
      // K2 (52): no line yet → Casa shows the Kalt + NK part of the span (the line Settlements will keep), as the NK card does
      // Dec 2026: Rentals the same (_rntKaltNKSpan)
      const knSpan = app === 'casa' ? (typeof _tnKaltNKSpan === 'function' ? _tnKaltNKSpan : null) : (typeof _rntKaltNKSpan === 'function' ? _rntKaltNKSpan : null);
      const kn = !kRows.length && knSpan ? knSpan(rec, spanFrom, spanTo) : null;
      const parts = kRows.length ? kRows.map(r => ({ row: r, a: _nkdD(r.period_from) || spanFrom, b: _nkdD(r.period_to) || spanTo, key: kRows.length > 1 ? _nkdD(r.period_from) || from : from }))
                                 : [{ row: null, a: kn ? kn.from : spanFrom, b: kn ? kn.to : spanTo, key: from }];
      for (const pt of parts) {
        const row = pt.row, res = resOf(row), sentRow = !!(row && NKD_SENT.includes(row.status));
        // the letter of THIS line: same start as the line (Settlements pairs them the same way), its line sent now,
        // and written by the send that is valid now; no Settlements line at all → a kept letter of the period counts
        const cand = row ? myLetters.filter(l => _nkdD(l.period_from) === _nkdD(row.period_from) || (!_nkdD(row.period_from) && inP(l.period_from)))
                         : myLetters.filter(l => inP(l.period_from) && !rowsP.some(r => _nkdD(r.period_from) === _nkdD(l.period_from)));
        const letter = (row ? (sentRow ? cand.find(l => _nkdFresh(l, res, row)) : null) : cand[0]) || null;   // newest first
        const doc = typeof ccfDocOf === 'function' ? ccfDocOf(tid, _nkdType(pt.key), 'signed') : null;
        const state = letter ? 'sent' : sentRow || (!row && oldSent && !doc) ? 'sent-nocopy' : doc ? 'uploaded' : row && row.status === 'nicht durchgeführt' ? 'notdone' : due ? 'open' : 'notdue';
        const sentOn = letter ? _nkdD((res && res.result_date) || letter.sent_at) : '';
        out.push({ from, to, spanFrom: pt.a, spanTo: pt.b, key: pt.key, year, row, letter, doc, due, state, sentOn });
      }
    }
  }
  // an own copy whose period is no longer in the list (purchase date, period start or move-in corrected) stays reachable
  const used = new Set(out.map(L => _nkdType(L.key)));
  (typeof ccfDocsOf === 'function' ? ccfDocsOf(tid) : []).filter(d => /^nk_\d{4}-\d{2}-\d{2}$/.test(d.type || '') && !used.has(d.type)
      && (d.variant || 'signed') === 'signed').forEach(d => {
    const k = d.type.slice(3);
    out.push({ from: k, to: k, spanFrom: k, spanTo: k, key: k, year: ccNkDocYearLabel(rec, k), row: null, letter: null, doc: d, due: true, state: 'uploaded', sentOn: '', orphan: true });
  });
  return out;
}
function _ccNkDocsRedraw() {
  document.querySelectorAll('[data-nkdocs]').forEach(el => { const rec = typeof ccfRec === 'function' ? ccfRec(el.dataset.nkdocs) : null; if (rec) el.innerHTML = _ccNkDocsInner(rec); });
}
function ccNkDocsHTML(rec) {
  if (!rec || !rec.id || (_ccNksApp() === 'rentals' && !rec.apartment_id)) return '';   // Rentals: flats + Gewerbe, never parking
  return `<div class="ccf-nkdocs" data-nkdocs="${_ccNksEsc(String(rec.id))}">${_ccNkDocsInner(rec)}</div>`;
}
function _ccNkDocsInner(rec) {
  const lines = ccNkDocLines(rec); if (!lines.length) return '';
  const tid = String(rec.id), edit = typeof _ccfDocEdit !== 'undefined' && !!_ccfDocEdit[tid];
  const T = _ccNksEsc(tid);
  const words = { sent: 'sent', 'sent-nocopy': 'sent · no copy kept', uploaded: 'uploaded', notdone: 'skipped in Settlements', open: 'not sent yet', notdue: 'not due yet' };
  const rows = lines.map(L => {
    // Nov 2026 (owner): a year skipped in Settlements stands out in the stack — a grey 'skipped' pill by the year and a
    // 'Skipped' chip in the Settlements column (also when an own copy is uploaded for it)
    const skipped = !L.letter && !!(L.row && L.row.status === 'nicht durchgeführt');
    const sub = L.orphan ? 'own copy · no NK period of this tenancy' : _ccNksPerLabel(L.spanFrom, L.spanTo) + ' · ' + (L.state === 'sent' ? 'sent ' + _ccNksD(L.sentOn) : words[L.state]);
    const left = L.letter
      ? `<button type="button" class="ccf-cell ccf-cell--s" onclick="ccNkLetterOpen('${_ccNksEsc(String(L.letter.id))}')" aria-label="Open the NK-Abrechnung ${_ccNksEsc(L.year)}"><i class="ti ti-file-text"></i> ${(typeof ccfFmtShort === 'function' ? ccfFmtShort(L.sentOn) : _ccNksD(L.sentOn)) || 'PDF'}</button>`
      : skipped ? `<span class="ccf-cell ccf-cell--skip"><i class="ti ti-player-skip-forward" aria-hidden="true"></i> Skipped</span>`
      : `<span class="ccf-cell ccf-cell--none" aria-label="none">${L.state === 'sent-nocopy' ? 'sent' : '—'}</span>`;
    const a = `'${T}','${_ccNksEsc(_nkdType(L.key))}','signed'`;
    let right;
    if (L.doc) {
      const x = edit ? `<span class="ccf-cell-x" role="button" tabindex="0" aria-label="Delete" onclick="event.stopPropagation();ccfDeleteDoc(${a})"><i class="ti ti-x"></i></span>` : '';
      right = `<button type="button" class="ccf-cell ccf-cell--s" onclick="ccfDocTap(${a})" aria-label="Uploaded NK-Abrechnung ${_ccNksEsc(L.year)}${edit ? ' — replace' : ''}"><i class="ti ti-file-text"></i> ${typeof ccfFmtShort === 'function' ? ccfFmtShort(L.doc.uploaded_at) : 'PDF'}${x}</button>`;
    } else if ((L.due || L.state === 'sent-nocopy') && (!L.letter || edit)) {
      right = `<button type="button" class="ccf-cell ccf-cell--empty" onclick="ccfDocUpload(${a})"><i class="ti ti-upload"></i> Upload</button>`;
    } else right = `<span class="ccf-cell ccf-cell--none" aria-label="none">—</span>`;
    const title = L.state === 'notdone'   // the pill beside the year, or under it in line with it on a narrow phone
      ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px"><span>NK-Abrechnung ${_ccNksEsc(L.year)}</span><span class="tnp tnp-gray">skipped</span></div>`
      : `<div>NK-Abrechnung ${_ccNksEsc(L.year)}</div>`;
    return `<div class="ccf-drow"><div class="ccf-dname">${title}<div class="ccf-dsub">${_ccNksEsc(sub)}</div></div>${left}${right}</div>`;
  }).join('');
  _ccNkPrepare(lines.filter(L => L.letter).map(L => L.letter.file_path));
  return `<div class="ccf-dhead" style="margin-top:14px"><span>NK-Abrechnungen</span><span>Settlements</span><span>Upload</span></div>${rows}`;
}
/* Prepared links: a tap opens the iPhone viewer straight away (same as the Documents links) */
const _ccNkLinks = {};
function _ccNkPrepare(paths) {
  const db = _ccNksDb(); const need = [...new Set(paths.filter(p => p && !(_ccNkLinks[p] && _ccNkLinks[p].exp - Date.now() > 5 * 60 * 1000)))];
  if (!db || !need.length) return;
  setTimeout(async () => {
    try {
      const { data } = await db.storage.from('nk-letters').createSignedUrls(need, 3600);
      (data || []).forEach(d => { if (d && d.signedUrl && d.path) _ccNkLinks[d.path] = { url: d.signedUrl, exp: Date.now() + 3600 * 1000 }; });
    } catch (e) { console.warn('[nk letters] links', e); }
  }, 0);
}
async function ccNkLetterOpen(id) {
  const L = (CC_NKS.letters || []).find(l => String(l.id) === String(id)); if (!L) return;
  const rec = typeof ccfRec === 'function' ? ccfRec(L.tenant_id) : null;
  // the row's year name ("2024/25" for a period over the year end) and the room / flat: "NK-Abrechnung 2024/25 – WHG 07"
  const unit = !rec ? '' : _ccNksApp() === 'casa' ? rec.room : (typeof ccfA === 'function' ? ccfA().unitLabel(ccfA().unitOf(rec)) : '');
  const label = 'NK-Abrechnung ' + (rec && _nkdD(L.period_from) ? ccNkDocYearLabel(rec, L.period_from) : (L.year || '')) + (unit ? ' – ' + unit : '');
  const ready = _ccNkLinks[L.file_path];
  if (ready && ready.exp - Date.now() > 5 * 60 * 1000 && typeof ccOpenUrl === 'function') { ccOpenUrl(ready.url, label); return; }
  try {
    const { data, error } = await _ccNksDb().storage.from('nk-letters').createSignedUrl(L.file_path, 3600);
    if (error || !data) throw error || new Error('no link');
    _ccNkLinks[L.file_path] = { url: data.signedUrl, exp: Date.now() + 3600 * 1000 };
    if (typeof ccOpenUrl === 'function') ccOpenUrl(data.signedUrl, label); else window.open(data.signedUrl, '_blank');
  } catch (e) { if (typeof ccToast === 'function') ccToast('The letter could not be opened — ' + ((e && e.message) || e), true); }
}
