/* ─────────────────────────────────────────────────────────────
   SETTLEMENTS — RENTALS TAB (NK-Abrechnung der Wohnungen)
   settlements-tab-rentals.js

   Process per Wohnung and Abrechnungszeitraum (= the property's period,
   set in Tracking / here via "Change"):
     1  Hausgeldabrechnung der HV eintragen   one record per Wohnung + Zeitraum
        (date of the HV statement, cost positions, Verteilerschlüssel,
         umlagefähig yes/no) — "Vorjahr übernehmen" copies the structure
     2  Mieter im Zeitraum                    from the same model as Tracking
        (ctlSettlementModel): Kalt + NK tenants get a calculation,
        Pauschal spans and Leerstand are listed but not billed
     3  Berechnung je Mieter                  own days / period days, or a
        direct amount per tenant (e.g. Heizkosten after a Zwischenablesung),
        minus Vorauszahlungen (paid per Controlling, else contract Soll)
     4  PDF-Brief (German, A4, same look as the Rentals contracts)
     5  "Als verschickt speichern"            → Tracking + Controlling
        (same path as Tracking: ctrl_settlements + abr_results)

   Sources of truth (read only here)
     Wohnung, Adresse, m², Wohnungsnummer, Ort   Rentals › Apartments
     Hausverwaltung, Grundsteuer (€/Quartal)     Rentals › Apartments › Verwaltung
     Mieter, Ein-/Auszug, NK-Vorauszahlung       Rentals › Tenants (via the Soll engine)
     NK gezahlt                                  Controlling › Income
     Vermieter, Bankverbindung                   Profile (settings row)
   Own data: nk_abrechnung_rentals (SQL: SETTLEMENTS-RENTALS.sql)
   ───────────────────────────────────────────────────────────── */

'use strict';

const SR = {
  year: null, filter: 'all', modal: null, costsOpen: false, dirty: false, open: {}, setEdit: null,
  briefOpen: false,     // tenant panel: letter settings unfolded
  perEdit: false,       // tenant panel: Nutzungszeitraum being changed
  expEdit: false,       // HV panel: expected month being changed
  overOpen: false,      // phone: Überblick unfolded
  kaution: {},          // tenant_id → rnt_kaution row (Einbehalt bis NK-Abrechnung)
  sel: null,            // { kind: 'hv' | 'ten' | 'pausch', ck, tid }
  edit: false, draft: null,
  rows: [], loaded: false, loading: false, missing: false,
  letters: [],          // nk_letters (archive) — History
};
const SR_TABLE = 'nk_abrechnung_rentals';
const SR_MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const SR_NEW_COLS = ['received_on', 'asked_on', 'beschluss_on', 'weg_direction', 'weg_amount', 'weg_due', 'weg_via'];

/* ── Kostenarten (§ 2 BetrKV) ─────────────────────────────── */
const SR_KINDS = [
  { k: 'grundsteuer',  l: 'Grundsteuer',                          u: true,  key: 'direkt' },
  { k: 'wasser',       l: 'Wasserversorgung',                     u: true },
  { k: 'abwasser',     l: 'Entwässerung / Abwasser',              u: true },
  { k: 'heizung',      l: 'Heizkosten',                           u: true,  key: 'verbrauch' },
  { k: 'warmwasser',   l: 'Warmwasser',                           u: true,  key: 'verbrauch' },
  { k: 'aufzug',       l: 'Aufzug',                               u: true },
  { k: 'strassen',     l: 'Straßenreinigung',                     u: true },
  { k: 'muell',        l: 'Müllbeseitigung',                      u: true },
  { k: 'reinigung',    l: 'Gebäudereinigung',                     u: true },
  { k: 'ungeziefer',   l: 'Ungezieferbekämpfung',                 u: true },
  { k: 'garten',       l: 'Gartenpflege',                         u: true },
  { k: 'winter',       l: 'Winterdienst',                         u: true },
  { k: 'strom',        l: 'Allgemeinstrom / Beleuchtung',         u: true },
  { k: 'schornstein',  l: 'Schornsteinreinigung',                 u: true },
  { k: 'versicherung', l: 'Sach- und Haftpflichtversicherung',    u: true },
  { k: 'hauswart',     l: 'Hauswart',                             u: true },
  { k: 'antenne',      l: 'Gemeinschaftsantenne',                 u: true },
  { k: 'waesche',      l: 'Wäschepflege',                         u: true },
  { k: 'wartung',      l: 'Wartung Heizung / Anlagen',            u: true },
  { k: 'rwm_wartung',  l: 'Wartung Rauchwarnmelder',              u: true },
  { k: 'co2',          l: 'CO₂-Kosten – Anteil Vermieter',        u: true,  key: 'direkt', neg: true },
  { k: 'sonst',        l: 'Sonstige Betriebskosten',              u: true },
  { k: 'kabel',        l: 'Kabel-TV (Breitbandnetz)',             u: false, why: 'seit 01.07.2024 nicht mehr umlagefähig' },
  { k: 'verwaltung',   l: 'Verwaltungskosten',                    u: false },
  { k: 'ruecklage',    l: 'Erhaltungsrücklage',                   u: false },
  { k: 'instand',      l: 'Instandhaltung / Reparaturen',         u: false },
  { k: 'rwm_miete',    l: 'Miete Rauchwarnmelder',                u: false, why: 'BGH VIII ZR 379/20' },
  { k: 'bank',         l: 'Kontoführung / Bankgebühren',          u: false },
  { k: 'nu_sonst',     l: 'Sonstige nicht umlagefähig',           u: false },
];
const _srKind = k => SR_KINDS.find(x => x.k === k) || SR_KINDS.find(x => x.k === 'sonst');
/* K2 (24): a row named like a cost of the list (picked from it, e.g. 'CO₂-Kosten – Anteil Vermieter', or 'Heizkosten' typed under
   Nicht umlagefähig) counts as that cost at once — its sign, Umlagefähig and (Heizkosten, Warmwasser) its consumption split,
   the rule the save maps it with (_srCleanRec, _srHvSave4); was: only the saved copy, the open window kept the row's old ones
   until reopened. A saved row keeps no list name as its label (the save maps it), so saved records compute as before ·
   an automatic row (Grundsteuer, a receipt marked for the NK) is left out of the name rule: it counts by the kind it is
   stored with (Dec 2026: the sync stores a receipt with the kind of its name while no letter is out; a save no longer maps it) */
const _srByName = l => l ? SR_KINDS.find(x => x.l.toLowerCase() === String(l).toLowerCase()) || null : null;
const _srNamed = p => p && p.label && !p.auto ? _srByName(p.label) : null;
const _srKindOf = p => _srNamed(p) || _srKind(p.kind);
const SR_KEYS = [
  ['flaeche', 'Wohnfläche'], ['mea', 'MEA'], ['einheiten', 'Einheiten'], ['personen', 'Personen'],
  ['verbrauch', 'Verbrauch'], ['direkt', 'nur diese Wohnung'],
];
const _srShareKey = k => ['flaeche', 'mea', 'einheiten', 'personen'].includes(k);

/* ── Small helpers ────────────────────────────────────────── */
const _srD = iso => String(iso || '').slice(0, 10);
const _srDays = (a, b) => Math.round((new Date(_srD(b) + 'T12:00:00') - new Date(_srD(a) + 'T12:00:00')) / 864e5) + 1;
const _srAdd = (iso, n) => { const d = new Date(_srD(iso) + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const _srNum = v => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? null : Number(v);
const _srFmtN = (v, dec) => (Number(v) || 0).toLocaleString('de-DE', { minimumFractionDigits: dec ?? 0, maximumFractionDigits: dec ?? 2 });
const _srE2in = v => (v === null || v === undefined || v === '' ? '' : cxE2(v));
const _srUid = () => 'p' + Math.random().toString(36).slice(2, 9);
const _srTName = t => t ? [t.first_name, t.last_name].filter(Boolean).join(' ') : '';
const _srTNames = t => t ? [_srTName(t), [t.first_name_2, t.last_name_2].filter(Boolean).join(' '), [t.first_name_3, t.last_name_3].filter(Boolean).join(' ')].filter(Boolean) : [];
const _srJoin = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1];
const _srCk = (pid, from) => pid + '|' + from;
const _srPerText = (from, to) => stPer(from, to);                 // dd.mm.yyyy–dd.mm.yyyy
function _srPerLabel(from, to) { return stPer(from, to); }

/* ── Data: own table ──────────────────────────────────────── */
/* B18: one load at a time — a second caller waits for the running one */
function srLoadRows() { return SR._p || (SR._p = _srLoadRowsNow().finally(() => { SR._p = null; })); }
async function _srReadLetters() {
  try {
    const l = await _ctlSupa.from('nk_letters').select('*').order('sent_at', { ascending: false });
    if (!l.error) { SR.letters = l.data || []; SR.lettersRead = true; } else { SR.letters = SR.letters || []; SR.lettersErr = l.error.message || String(l.error); }
  } catch (e) { SR.letters = SR.letters || []; SR.lettersErr = e.message || String(e); }
  return !!SR.lettersRead;
}
async function _srLoadRowsNow() {
  SR.loading = true;
  try {
    if (typeof loadSettings === 'function') { try { await loadSettings(); } catch (e) {} }
    const saved = SR._rd = {};                          // C6: records saved while this read is on its way (it can be older)
    const { data, error } = await _ctlSupa.from(SR_TABLE).select('*');
    if (SR._rd === saved) SR._rd = null;
    if (error) throw error;
    const was = {}; (SR.rows || []).forEach(r => { if (r && r.id && r._gv !== undefined) was[r.id] = r._gv; });
    SR.rows = (data || []).map(r => saved[r.id] || r); SR.missing = false;
    SR.rows.forEach(r => { if (r._gv === undefined && was[r.id] !== undefined) r._gv = was[r.id]; });   // Gewerbe Verwaltung: as drawn until the next drawing
    Object.values(saved).forEach(r => { if (!SR.rows.includes(r)) SR.rows.push(r); });
    await _srReadLetters();                             // letter archive (nk_letters) — for the History
    SR.cols = !!(SR.rows[0] ? Object.prototype.hasOwnProperty.call(SR.rows[0], 'received_on') : true);
    try {                                               // #11: Hausgeld Ist per month (Controlling) — read only, for the hint
      // every year of every apartment: past Supabase's 1000 rows per request it is read in pages (ctlReadAll, controlling-soll.js)
      const rd = async q => { const r = await q(); return typeof ctlReadAll === 'function' ? ctlReadAll(r, q, 'ctrl_expense_apartments') : r; };
      let h = await rd(() => _ctlSupa.from('ctrl_expense_apartments').select('property_id,year,month,hausgeld,grundsteuer'));
      if (h.error) h = await rd(() => _ctlSupa.from('ctrl_expense_apartments').select('property_id,year,month,hausgeld'));
      SR.hgIst = h.error ? [] : (h.data || []);
    } catch (e) { SR.hgIst = []; }
    try {                                               // Nov 2026: one-off costs marked for the NK (Controlling › One-off, Maintenance) — any year
      const q = () => _ctlSupa.from('ctrl_expense_one_time').select('*').eq('nk_umlage', true);
      const o0 = await q(), o = typeof ctlReadAll === 'function' ? await ctlReadAll(o0, q, 'ctrl_expense_one_time (NK)') : o0;   // past 1000 rows: in pages
      SR.nkOt = o.error ? [] : (o.data || []);
    } catch (e) { SR.nkOt = []; }
    try {                                               // Kaution-Einbehalt (Rentals › Tenants) — read only here
      const k = await _ctlSupa.from('rnt_kaution').select('*');
      if (k.error) throw k.error;
      SR.kaution = {}; (k.data || []).forEach(x => { if (x.tenant_id) SR.kaution[String(x.tenant_id)] = x; });
      SR.kauLost = false;
    } catch (e) {                                       // fin2: not read — the rows read before stay; none yet: the held parts are
      if (SR.kauLost !== false) { SR.kaution = {}; SR.kauLost = true; }   // not known (_srKauLost) until a load reads them
    }
  } catch (e) {
    SR.rows = [];
    SR.missing = /does not exist|42P01|relation|schema cache/i.test(String((e && (e.message || e.code)) || e));
    console.warn('[settlements] ' + SR_TABLE + ':', e && (e.message || e));
  } finally { SR.loaded = true; SR.loading = false; }
}
/* C6: one save per Wohnung at a time — two on their way at once could land in the wrong order (the older one stayed),
   and a 2nd one sent before the 1st had made the record inserted it again (duplicate key: that change was lost).
   from: the pop-up's draft the record was copied from — a save that waited updates the record the one before made.
   only: the fields this save changes (tenants, asked_on) — when a save meanwhile stored a newer record, only these go
   on top of it (was: the copy read before that save was sent and undid it, e.g. a Wasser just corrected) */
function srSaveRow(rec, from, only) {
  SR._wq = SR._wq || {}; const k = String(rec.property_id);
  const p = Promise.resolve(SR._wq[k]).catch(() => {}).then(async () => {
    if (!rec.id && from && from.id) rec.id = from.id;
    if (!rec.id) { const ex = SR.rows.find(x => Number(x.property_id) === Number(rec.property_id) && _srD(x.period_from) === _srD(rec.period_from)); if (ex) rec.id = ex.id; }
    const cur = rec.id && SR.rows.find(x => x.id === rec.id), now = only && cur;
    const k1 = cur && cur !== rec ? Object.keys(cur.tenants || {}).filter(t => cur.tenants[t] && cur.tenants[t].k1) : [];   // letters sent with the K1 rules
    if (!only && rec.id) {                              // K1 (R5): a Jahresabrechnung draft made before the first letter keeps the split it went out with
      if (cur && cur !== rec && cur.keys && cur.keys.hz !== undefined && !(rec.keys && rec.keys.hz !== undefined)) rec.keys = Object.assign({}, rec.keys, { hz: cur.keys.hz });
    }
    if (now && now !== rec) { only.forEach(f => { if (/^keys\./.test(f)) now.keys = Object.assign({}, now.keys, { [f.slice(5)]: rec.keys[f.slice(5)] }); else now[f] = rec[f]; }); rec = now; }
    // K1: a save from a copy made before a letter went out keeps that letter's mark (ts.k1, _srOldCalc) — was: lost
    for (const t of k1) if (!(rec.tenants && rec.tenants[t] && rec.tenants[t].k1)) rec.tenants = Object.assign({}, rec.tenants, { [t]: Object.assign({}, rec.tenants && rec.tenants[t], { k1: true }) });
    // K2 (38): … and the figures it went out with (ts.as_sent, written only by Mark as sent) — a Jahresabrechnung draft is an
    // older copy: the stored record's figures stay
    if (!only && cur && cur !== rec) for (const t of Object.keys(cur.tenants || {})) {
      const a = cur.tenants[t] && cur.tenants[t].as_sent;
      if (a) rec.tenants = Object.assign({}, rec.tenants, { [t]: Object.assign({}, rec.tenants && rec.tenants[t], { as_sent: a }) });
    }
    const data = await _srSaveRowNow(rec);
    if (from && !from.id) from.id = data.id;
    return data;
  });
  SR._wq[k] = p; p.catch(() => {}).then(() => { if (SR._wq[k] === p) delete SR._wq[k]; });   // none on its way any more
  return p;
}
async function _srSaveRowNow(rec) {
  const row = {
    property_id: rec.property_id, apartment_id: rec.apartment_id || null,
    period_from: rec.period_from, period_to: rec.period_to,
    hv_date: rec.hv_date || null, key_mode: rec.key_mode || 'flaeche',
    keys: rec.keys || {}, positions: rec.positions || [], tenants: rec.tenants || {},
    updated_at: new Date().toISOString(),
    received_on: rec.received_on || null, asked_on: rec.asked_on || [], beschluss_on: rec.beschluss_on || null,
    weg_direction: rec.weg_direction ?? null, weg_amount: rec.weg_amount ?? null, weg_due: rec.weg_due || null, weg_via: rec.weg_via || null,
  };
  const write = r => rec.id ? _ctlSupa.from(SR_TABLE).update(r).eq('id', rec.id).select().single()
                            : _ctlSupa.from(SR_TABLE).insert(r).select().single();
  let { data, error } = await write(row);
  if (error && /received_on|asked_on|beschluss_on|weg_/i.test(error.message || '')) {     // step-1 SQL not run yet → save the rest
    SR_NEW_COLS.forEach(k => delete row[k]);
    ({ data, error } = await write(row));
    if (!error) stSay('Saved – run the latest SQL to also store the received date and the WEG result');
  }
  if (error) throw error;
  if (rec._gv !== undefined) data._gv = rec._gv;           // Gewerbe Verwaltung as worked out (not stored)
  const i = SR.rows.findIndex(x => x.id === data.id);
  if (i >= 0) SR.rows[i] = data; else SR.rows.push(data);
  if (SR._rd) SR._rd[data.id] = data;                   // C6: a reload reading meanwhile keeps this copy
  return data;
}
/* Record of a Wohnung + Zeitraum (exact period, else the same end year — e.g. after the period start was changed) */
function _srRec(p, per) {
  const mine = SR.rows.filter(r => Number(r.property_id) === p.id);
  return mine.find(r => _srD(r.period_from) === per.from) ||
         mine.find(r => _srD(r.period_to).slice(0, 4) === per.to.slice(0, 4)) || null;
}
function _srPrevRec(p, per) {
  return SR.rows.filter(r => Number(r.property_id) === p.id && _srD(r.period_to) < per.from)
    .sort((a, b) => _srD(b.period_to).localeCompare(_srD(a.period_to)))[0] || null;
}

/* Tracking line object for a model item (so the Tracking state / save helpers can be reused) */
function _srLine(c, it) {
  const id = it.type === 'gap' ? 'g:' + c.p.id + '|' + it.unit.name + '|' + it.from : String(it.r.id);
  const l = { id, type: it.type, p: c.p, per: c.per, it, year: c.year, frist: c.per.frist,
              from: it.type === 'gap' ? it.from : _srD(it.r.period_from), to: it.type === 'gap' ? it.to : _srD(it.r.period_to) };
  try { l.state = _stState(l); } catch (e) { l.state = { k: 'offen', pill: ['open', 'offen'], text: '' }; }
  return l;
}
const _srTenantOf = r => (window._src.rntTen || []).find(t => String(t.id) === String(r.tenant_id)) || null;
function _srAptOf(c, t) {
  if (t && t.apartment_id) { const a = (window._src.apts || []).find(x => String(x.id) === String(t.apartment_id)); if (a) return a; }
  return c.apt;
}

/* The Zeitraum of this Abrechnung: the Wohnung's standard, or the one saved with the HV record (override) */
function _srPer(c, rec) {
  if (rec && rec.period_from && rec.period_to && (_srD(rec.period_from) !== c.per.from || _srD(rec.period_to) !== c.per.to)) {
    const to = _srD(rec.period_to), next = _srAdd(to, 1);
    return { from: _srD(rec.period_from), to, frist: _srAdd((Number(next.slice(0, 4)) + 1) + next.slice(4), -1), custom: true };
  }
  return c.per;
}
const _srToday = () => cxToday();
const _srLastOfMonth = (y, m) => y + '-' + String(m).padStart(2, '0') + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0');
/* When the HV's Jahresabrechnung is expected: the month set per Wohnung, else learned from the last arrival */
function _srExpected(c) {
  let m = Number(c.p.hv_expected_month) || null, learned = false;
  if (!m) {
    const last = SR.rows.filter(r => Number(r.property_id) === c.p.id && r.received_on).sort((a, b) => String(b.received_on).localeCompare(String(a.received_on)))[0];
    if (last) { m = Number(_srD(last.received_on).slice(5, 7)); learned = true; }
  }
  if (!m) return null;
  const end = c.per.to; let y = Number(end.slice(0, 4));
  if (m <= Number(end.slice(5, 7))) y++;
  const monthEnd = _srLastOfMonth(y, m);
  return { m, y, learned, from: y + '-' + String(m).padStart(2, '0') + '-01', overdue: _srAdd(monthEnd, 15), label: SR_MON[m - 1] + ' ' + y };
}

/* ── Calculation ──────────────────────────────────────────── */
function _srKeyVals(rec, pos, apt) {
  const K = (rec && rec.keys) || {};
  const ku = _srNum(pos.ku), kt = _srNum(pos.kt);
  if (pos.key === 'flaeche')   return { u: ku ?? _srNum(apt && apt.flaeche_m2) ?? _srNum(K.flaeche_u), t: kt ?? _srNum(K.flaeche_t) };
  if (pos.key === 'mea')       return { u: ku ?? _srNum(K.mea_u), t: kt ?? _srNum(K.mea_t) };
  if (pos.key === 'einheiten') return { u: ku ?? _srNum(K.einh_u) ?? 1, t: kt ?? _srNum(K.einh_t) };
  if (pos.key === 'personen')  return { u: ku, t: kt };
  return null;
}
/* Amount of one position for the whole Wohnung (override › Gesamtkosten × Anteil)
   K1: a credit keeps its minus (a Versorger-Guthaben marked for the NK, a refund typed −80 €) — it lowers the costs;
   only a kind that is always a credit (CO₂ Anteil Vermieter) is made negative (was: every amount made positive).
   old: a tenant letter sent before this rule (_srOldCalc) keeps the old one, so it reopens as it went out */
const _srSgn = (pos, v, old) => _srKindOf(pos).neg ? -Math.abs(v) : old ? Math.abs(v) : v;   // K2 (24): a list name counts
function _srUnitAmt(rec, pos, apt, old) {
  const ov = _srNum(pos.amount);
  if (ov !== null) return cxR(_srSgn(pos, ov, old));
  if (!_srShareKey(pos.key)) return null;
  const kv = _srKeyVals(rec, pos, apt), tot = _srNum(pos.total);
  if (tot === null || !kv || !(kv.t > 0) || kv.u === null) return null;
  return cxR(_srSgn(pos, tot, old) * kv.u / kv.t);
}
function _srKeyText(rec, pos, apt) {
  const kv = _srKeyVals(rec, pos, apt);
  if (pos.key === 'flaeche')   return 'Wohnfläche ' + _srFmtN(kv.u ?? 0, 2) + ' / ' + _srFmtN(kv.t ?? 0, 2) + ' m²';
  if (pos.key === 'mea')       return 'MEA ' + _srFmtN(kv.u ?? 0, 2) + ' / ' + _srFmtN(kv.t ?? 0, 2);
  if (pos.key === 'einheiten') return 'Einheiten ' + _srFmtN(kv.u ?? 0) + ' / ' + _srFmtN(kv.t ?? 0);
  if (pos.key === 'personen')  return 'Personen ' + _srFmtN(kv.u ?? 0) + ' / ' + _srFmtN(kv.t ?? 0);
  if (pos.key === 'verbrauch') return 'Verbrauch lt. Einzelabrechnung';
  return 'direkt (nur diese Wohnung)';
}
/* HV record summary (for the card line and the panel) */
/* A cost belongs to the Hausgeld-Jahresabrechnung (origin 'hv', the default) or only to the NK (origin 'nk').
   A Hausgeld cost goes into the NK when it is umlagefähig and not unticked ('nk' false). */
const _srIsNkOnly = p => p.origin === 'nk';
const _srInNk = (p, rec) => (_srIsNkOnly(p) || _srU(p, rec)) && p.nk !== false      // Nov 2026: NK-only costs can be switched off too
  // K2 #62: a Grundsteuer you typed under NK only (with an amount, as the save keeps it) replaces the automatic one at once (the rule _srNkAutoNext stores)
  && !(p.auto === 'gs' && rec && (rec.positions || []).some(q => !q.auto && _srIsNkOnly(q) && _srKindOf(q).k === 'grundsteuer' && _srNum(q.amount) !== null));
const _srGsOut = (p, rec) => p.auto === 'gs' && p.nk !== false && !_srInNk(p, rec);   // K2 #62: the automatic one, replaced (struck through, not counted)
/* Gewerbe: the Gewerbemietvertrag says "Verwaltungskosten sind im Gewerbemietverhältnis umlagefähig" — a Gewerbefläche's
   Verwaltung goes into the tenants' NK, from the first Abrechnung with no letter out yet on. An Abrechnung with a letter out
   (a result, an older tracking status, the letter archive) stays as it went out; the choice is kept with the record
   (keys.gv) when its first letter goes out. Flats: unchanged (Wohnraum: Verwaltung is not umlagefähig).
   rec._gv: worked out for the drawing / letter (not stored) — _srGewMark. */
const _srIsGew = c => !!(c && c.apt && c.apt.zimmer_type === 'Gewerbefläche');
/* a tenant letter of this Abrechnung went out (a result, an older tracking status) */
const _srLetterOut = c => (c.items || []).some(it => { const l = _srLine(c, it); return !!(l.state && l.state.res) || (it.type === 'row' && ['verschickt', 'bezahlt', 'erledigt'].includes(it.r.status)); });
function _srGewSent(c) {
  if (!SR.lettersRead) return true;                        // archive not read: as sent (nothing changes)
  if (_srLetterOut(c)) return true;
  const cy = Number(c.per.to.slice(0, 4));
  return (SR.letters || []).some(l => (l.app === 'rentals' || l.app === 'manual') && Number(l.property_id) === Number(c.p.id) && Number(l.year) === cy);
}
function _srGewMark(c, rec) {
  if (!rec) return rec;
  const k = rec.keys || {};
  rec._gv = _srIsGew(c) && (k.gv !== undefined ? !!k.gv : !_srGewSent(c));   // a flat is never billed Verwaltung
  return _srHzMark(c, rec);
}
/* K1 (R5, Nov 2026): Heizkosten / Warmwasser are split as the Heizkostenverordnung allows and as is best for you — 30 %
   Grundkosten by days, 70 % by consumption: by the Zählerstände when they are entered, else by days over the whole period
   — the empty days keep their part, by law (HeizkostenV § 9b: no Zwischenablesung → by time) (_srConsSplit). From the first Abrechnung with
   no tenant letter out yet on (was: only for a cost saved with the key 'Verbrauch', which no screen sets — the costs were
   split by days, the Leerstand carried its consumption share). 'per tenant' (Zwischenablesung) still wins. An Abrechnung
   with a letter out stays as it went out: the choice is kept with the record (keys.hz) when its first letter goes out.
   rec._hz: worked out for the drawing / letter (not stored). */
const _srHeat = p => !!p && ['heizung', 'warmwasser'].includes(_srKindOf(p).k);   // K2 (24): a list name counts ('Heizkosten' typed)
function _srHzMark(c, rec) {
  if (!rec) return rec;
  const k = rec.keys || {};
  rec._hz = k.hz !== undefined ? !!k.hz : !_srLetterOut(c);
  return rec;
}
const _srHz = (c, rec) => { if (rec && rec._hz === undefined) _srHzMark(c, rec); return !!(rec && rec._hz); };
/* the pop-up was drawn with another Gewerbe Verwaltung choice than worked out now (e.g. the archive was read meanwhile):
   draw it again and do nothing — the next tap sends / prints what is then shown */
function _srGewDrawnOff(c, rec) {
  const d = SR._gvDrawn;
  if (!d || d.ck !== c.ck || d.gv === !!(rec && rec._gv)) return false;
  if (typeof ST !== 'undefined' && ST.tab === 'rentals') stRenderRentals();
  return true;
}
const _srU = (p, rec) => { const n = _srNamed(p);                // K2 (24): a list name counts (as the save maps it)
  return !!(n ? n.u : p.u) || (!!(rec && rec._gv) && _srKindOf(p).k === 'verwaltung' && !_srIsNkOnly(p)); };
function _srRecSummary(rec, apt) {                     // the Hausgeld side only
  let u = 0, nu = 0, missing = 0, n = 0;
  for (const pos of (rec && rec.positions) || []) {
    if (_srIsNkOnly(pos)) continue;
    n++;
    const a = _srUnitAmt(rec, pos, apt);
    if (a === null) { if (pos.split !== 'mieter') missing++; continue; }
    if (_srU(pos, rec)) u += a; else nu += a;
  }
  const ok = !!rec && n > 0 && !missing && !!rec.hv_date;
  return { u: cxR(u), nu: cxR(nu), missing, n, ok };
}

/* A tenant letter sent before the K1 rules (credits keep their minus, the Vorauszahlungen of the Abrechnung's own period)
   keeps the rules it went out with — every amount positive, the Vorauszahlungen of the tenant's line — so its window and
   "Open letter (PDF)" show what the tenant got. A letter sent with the K1 rules is marked (ts.k1, _srSendNow). */
const _srOldCalc = (c, it, ts) => !ts.k1 && !!it.r && (['verschickt', 'bezahlt', 'erledigt'].includes(it.r.status) || !!_srLine(c, it).state.res);
/* K1: the mark can be lost (the save of the letter settings inside "Mark sent" failed, a save from an older copy) — the result
   stored by the same send decides: a sent line whose stored result only the K1 rules give went out with them
   (was: it reopened under the old rules — 680 € sent and stored, its window and PDF 560 €) */
function _srSentCalc(c, it, rec) {
  const res = _srLine(c, it).state.res, x = _srCalc(c, it, rec, true);
  if (!res || Math.abs(x.saldo - res.dir * res.amount) < 0.005) return x;
  const y = _srCalc(c, it, rec, false);
  return Math.abs(y.saldo - res.dir * res.amount) < 0.005 ? y : x;
}
/* One cost line of the tenant's calculation (window): [name, how it was split] */
function _srLnTxt(x, ln) {
  const small = ln.pos.split === 'mieter' ? 'per tenant · Zwischenablesung' : ln.cons ? stEur(ln.unit ?? 0) + ' · ' + ln.cons.en   // K1 (R5): how it was split
    : x.partial ? stEur(ln.unit ?? 0) + ' × ' + x.tDays + '/' + x.perDays + ' days' : 'Kosten der Wohnung';
  return [ln.pos.label || _srKind(ln.pos.kind).l, small];
}
const _srVzSrc = x => x.vzOv !== null ? (x.vzSoll !== null && Math.abs(x.vzOv - x.vzSoll) < 0.005 ? 'per contract' : 'by hand') : x.vzIst !== null ? 'per Controlling' : 'per contract';
/* K2 (38): the figures a letter went out with — kept on Mark as sent in the tenant's settings (ts.as_sent: costs, lines,
   Vorauszahlungen; its own key — ts.k1 and the other settings stay as they are). A sent line shows them while they give the
   stored result, so a later correction of the costs or of the Vorauszahlungen does not change it (was: hero 620 € from the
   result, bars and Calculation 1.200 € / 500 € live). Sent before (nothing kept) or with 'NK-Abrechnung erstellen': null */
function _srAsSent(ti) {
  const f = ti.ts && ti.ts.as_sent, res = ti.st && ti.st.res;
  if (!f || !res || (res.db && res.db.source === 'manual') || !Array.isArray(f.lines)) return null;
  const sum = Number(f.sum) || 0, vz = Number(f.vz) || 0, saldo = cxR(sum - vz);
  return Math.abs(saldo - (res.dir || 0) * (Number(res.amount) || 0)) < 0.005 ? Object.assign({}, f, { sum, vz, saldo }) : null;
}
/* One tenant's settlement → { lines, sum, vz, vzSoll, vzIst, saldo, tDays, perDays, from, to, partial, missing, direct }
   rule: true = the rules before K1, false = the K1 rules · left out: as the line went out (_srOldCalc, _srSentCalc) */
function _srCalc(c, it, rec, rule) {
  const r = it.r, per = _srPer(c, rec);
  const from = _srD(r.period_from) > per.from ? _srD(r.period_from) : per.from;
  const to = _srD(r.period_to) < per.to ? _srD(r.period_to) : per.to;
  const perDays = _srDays(per.from, per.to), tDays = Math.max(0, _srDays(from, to));
  const t = _srTenantOf(r), apt = _srAptOf(c, t);
  const ts = (rec && rec.tenants && rec.tenants[String(r.tenant_id)]) || {}, old = rule !== undefined ? !!rule : _srOldCalc(c, it, ts);
  if (rule === undefined && old) return _srSentCalc(c, it, rec);
  const lines = [], hz = _srHz(c, rec); let sum = 0, missing = 0, direct = false;
  for (const pos of (rec && rec.positions) || []) {
    if (!_srInNk(pos, rec)) continue;
    const unit = _srUnitAmt(rec, pos, apt, old);
    if (unit === null && pos.split !== 'mieter') continue;          // no amount typed yet → not part of the NK
    let amt = null, cons = null;
    if (pos.split === 'mieter') {
      const d = _srNum(ts.direct && ts.direct[pos.id]);
      if (d !== null) { amt = cxR(_srSgn(pos, d, old)); direct = true; } else missing++;
    } else if (unit !== null && _srIsCons(pos, hz)) {
      const sp = _srConsSplit(c, rec, pos, unit), id = String(it.r.id);
      if (sp.g[id] !== undefined) { amt = cxR(sp.g[id] + (sp.v[id] || 0)); cons = sp.active ? { text: _srConsText(sp, id, true), en: _srConsText(sp, id, false), how: sp.how } : null; }
      else amt = cxR(unit * tDays / perDays);
    } else if (unit !== null) amt = cxR(unit * tDays / perDays);
    else missing++;
    if (amt !== null) sum += amt;
    lines.push({ pos, unit, amt, keyText: _srKeyText(rec, pos, apt), total: _srNum(pos.total), cons });
  }
  const fig = (a, b) => { try { return ctlSettlementFigures(Object.assign({}, r, { period_from: a, period_to: b })); } catch (e) { return null; } };
  const since = _srBought(c.p);
  const rf = old ? _srD(r.period_from) : from, rt = old ? _srD(r.period_to) : to;   // K1: the Vorauszahlungen of this Abrechnung's own period (was: the whole standard year)
  let vzSoll, vzIst, pre = null, vzPartialFlag = false, mlist = [];
  if (since && since > rf && since <= rt) {
    // year of purchase: months before it → contract Soll (the seller collected them), after it → what Controlling shows
    const fb = fig(rf, _srAdd(since, -1)), fa = fig(since, rt);
    mlist = ((fb && fb.months) || []).map(mo => Object.assign({}, mo, { ist: null, pre: true })).concat((fa && fa.months) || []);
    const preSoll = fb && fb.nkSoll !== null ? fb.nkSoll : 0;
    const aIst = fa && fa.nkIst !== null && !fa.istPartial && !fa.preStart ? fa.nkIst : null;
    const aSoll = fa && fa.nkSoll !== null ? fa.nkSoll : 0;
    pre = { from: rf, to: _srAdd(since, -1), soll: cxR(preSoll) };
    vzSoll = cxR(preSoll + aSoll);
    vzIst = aIst !== null ? cxR(preSoll + aIst) : null;
  } else {
    const f = fig(rf, rt);
    mlist = (f && f.months) || [];
    vzSoll = f && f.nkSoll !== null ? f.nkSoll : null;
    vzIst = f && f.nkIst !== null && !f.istPartial && !f.preStart ? f.nkIst : null;
    vzPartialFlag = !!(f && f.istPartial);
  }
  const vzOv = _srNum(ts.vz);
  const vz = vzOv !== null ? vzOv : (vzIst !== null ? vzIst : (vzSoll || 0));
  const f = { istPartial: vzPartialFlag };
  sum = cxR(sum);
  const kauAvail = _srEinbehalt(r, _srLetterDate(ts));             // B20: Kaution kept for this NK (K1: by the letter date)
  const kau = kauAvail > 0 ? { amount: kauAvail } : null;
  const einbehalt = kauAvail;                                       // K1: always offset — no choice (an old draft's 'via' is not read)
  const vzMonths = _srVzMonths(mlist, vzIst !== null && (vzOv === null || Math.abs(vzOv - vzIst) < 0.005) ? 'ist' : 'soll', cxR(vz));
  return { lines, sum, vz: cxR(vz), vzSoll, vzIst, vzOv, vzMonths, vzPartial: !!(f && f.istPartial), pre, saldo: cxR(sum - vz),
           tDays, perDays, from, to, per, partial: tDays < perDays, missing, direct, t, apt, ts, kau, einbehalt, old };
}
/* ── Consumption costs (Oct 2026) ─────────────────────────────
   A cost with key "Verbrauch" (Heizung, Warmwasser, metered Wasser) is split in two:
     Grundkosten  pos.gk % (default 30 for Heizung / Warmwasser by the Heizkostenverordnung, else 0) → by days,
                  like every fixed cost (the empty days' part stays with you, by law)
     Verbrauch    the rest → by Zählerstand when every reading is there (Übergabe Einzug / Auszug + start / end typed
                  in the NK window; the Leerstand keeps what was measured for it), else by days over the whole period
                  like the Grundkosten — the empty days stay with you (HeizkostenV § 9b; was: only among the stays).
   One stay for the whole period → the same amounts as before. "per tenant" (Zwischenablesung) still wins. */
const SR_METER_RX = { heizung: /^(heizung|w(ä|ae)rme)/i, warmwasser: /^warmwasser/i, wasser: /^(kaltwasser|warmwasser)/i, abwasser: /^(kaltwasser|warmwasser)/i };
const _srIsCons = (pos, hz) => !!pos && pos.split !== 'mieter' && (pos.key === 'verbrauch' || (!!hz && _srHeat(pos)));   // hz: _srHz
const _srGk = pos => { const v = _srNum(pos.gk); return v !== null ? Math.max(0, Math.min(100, v)) : (_srHeat(pos) ? 30 : 0); };
/* K1 (R5): the days a stay is billed for — its row (a period changed in the NK too, as _srCalc), else the tenancy
   K2 (22): one rule for the stays and the Leerstand (_srVacancies read the tenancy: an extended period kept its Leerstand) */
const _srBilled = it => it.r && it.r.period_from && it.r.period_to ? it.r : (it.e || it.r);
/* The stays of the period (Kalt + NK tenants and Pauschal stays) with their days */
function _srStays(c, rec) {
  const per = _srPer(c, rec);
  return c.items.filter(it => it.r.tenant_id).map(it => {
    // K1 (R5): the days the stay is billed for (its row — a period changed in the NK too, as _srCalc), never more than that
    const e = _srBilled(it), f = _srD(e.period_from), t = _srD(e.period_to);
    const from = f > per.from ? f : per.from, to = t < per.to ? t : per.to;
    return { it, id: String(it.r.id), tid: String(it.r.tenant_id), name: _srTName(_srTenantOf(it.r)) || 'Tenant', from, to, days: from <= to ? _srDays(from, to) : 0 };
  }).filter(x => x.days > 0);
}
/* The flat's meter names for one cost kind: apartment card · Übergaben of its stays · what was typed */
function _srMetersFor(c, rec, rx, stays) {
  const names = new Set();
  if (c.apt) {
    const seen = {};
    (window._src.zaehler || []).filter(z => String(z.apartment_id) === String(c.apt.id) && (z.typ || z.type)).forEach(z => {
      const t = z.typ || z.type; seen[t] = (seen[t] || 0) + 1; names.add(seen[t] > 1 ? t + ' ' + seen[t] : t); });
  }
  const tids = new Set(stays.map(x => x.tid));
  (window._src.readings || []).forEach(r => { if (r.app === 'rentals' && tids.has(String(r.tenant_id)) && r.meter) names.add(String(r.meter)); });
  Object.keys((rec && rec.keys && rec.keys.meters) || {}).forEach(m => names.add(m));
  return [...names].filter(m => rx.test(m));
}
const _srReading = (tid, occasion, meter) => {
  const r = (window._src.readings || []).find(x => x.app === 'rentals' && String(x.tenant_id) === tid && x.occasion === occasion && String(x.meter) === meter);
  return r ? _srNum(r.value) : null;
};
/* One consumption cost U over the stays → per stay id: g (Grundkosten) + v (Verbrauch); Leerstand: leerG + leerV */
function _srConsSplit(c, rec, pos, U) {
  const per = _srPer(c, rec), perDays = _srDays(per.from, per.to);
  const stays = _srStays(c, rec), occ = stays.reduce((a, x) => a + x.days, 0);
  const gk = _srGk(pos), G = U * gk / 100, V = U - G;
  const g = {}, v = {}, units = {}, days = {};
  stays.forEach(x => { g[x.id] = G * x.days / perDays; days[x.id] = x.days; });
  const leerG = G * Math.max(0, perDays - occ) / perDays;
  const rx = SR_METER_RX[_srKindOf(pos).k], missing = [];                   // K2 (24): a list name counts
  const M = rx && stays.length ? _srMetersFor(c, rec, rx, stays) : [];
  let how = 'days', total = 0, leerV = V * Math.max(0, perDays - occ) / perDays;   // not measured: the empty days' part by time
  if (M.length) {
    const K = (rec && rec.keys && rec.keys.meters) || {};
    const at = (x, edge) => {                       // sum over the meters at a stay's start or end
      let sum = 0, ok = true;
      for (const m of M) {
        const inner = edge === 'from' ? x.from > per.from : x.to < per.to;
        const val = inner ? _srReading(x.tid, edge === 'from' ? 'einzug' : 'auszug', m) : _srNum((K[m] || {})[edge === 'from' ? 'start' : 'end']);
        if (val === null) { ok = false; missing.push(inner ? x.name + ' ' + (edge === 'from' ? 'Einzug' : 'Auszug') + ' · ' + m : (edge === 'from' ? 'Start' : 'End') + ' · ' + m); }
        else sum += val;
      }
      return ok ? sum : null;
    };
    let s0 = 0, s1 = 0, ok = true;
    for (const m of M) { const a = _srNum((K[m] || {}).start), b = _srNum((K[m] || {}).end); if (a === null || b === null) ok = false; else { s0 += a; s1 += b; } }
    if (!ok) M.forEach(m => { if (_srNum((K[m] || {}).start) === null) missing.push('Start · ' + m); if (_srNum((K[m] || {}).end) === null) missing.push('End · ' + m); });
    total = s1 - s0;
    let used = 0;
    for (const x of stays) { const a = at(x, 'from'), b = at(x, 'to'); if (a === null || b === null) { ok = false; continue; } units[x.id] = b - a; used += b - a; if (b - a < 0) ok = false; }
    const vac = total - used;
    if (ok && total > 0 && vac > -0.0005) {
      how = 'meter';
      stays.forEach(x => { v[x.id] = V * units[x.id] / total; });
      leerV = V * Math.max(0, vac) / total;
    }
  }
  if (how === 'days') stays.forEach(x => { v[x.id] = V * x.days / Math.max(perDays, occ); });
  return { g, v, gk, how, total, units, days, occ, perDays, leerG, leerV, missing: [...new Set(missing)], meters: M,
           active: stays.length > 1 || occ < perDays };
}
const _srN = (v, dec) => (Number(v) || 0).toLocaleString('de-DE', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec == null ? 3 : dec });
/* How a consumption line was split — for the NK window and the letter */
function _srConsText(sp, id, de) {
  const gkT = sp.gk ? (de ? 'Grundkosten ' + sp.gk + ' % nach Tagen · ' : 'Grundkosten ' + sp.gk + ' % by days · ') : '';
  return sp.how === 'meter'
    ? gkT + (de ? 'Verbrauch ' + _srN(sp.units[id]) + ' von ' + _srN(sp.total) + ' lt. Zählerstand' : 'consumption ' + _srN(sp.units[id]) + ' of ' + _srN(sp.total) + ' by meter')
    : gkT + (de ? 'Verbrauch nach bewohnten Tagen ' + (sp.days[id] || 0) + ' von ' + Math.max(sp.perDays, sp.occ) : 'consumption by days lived ' + (sp.days[id] || 0) + ' of ' + Math.max(sp.perDays, sp.occ));
}

/* ── What stays with you (Oct 2026) ─────────────────────────
   Pauschal stays and Leerstand get their share of the NK costs exactly like a tenant
   (same positions, same days). Pauschal: minus the "davon NK" inside the Pauschale
   (rent history, as in Controlling). Leerstand: fixed costs + consumption — consumption
   by days until the Zählerstände split. Information only: no letter, nothing to do.   */
/* K2 (23): a cost typed per tenant (Zwischenablesung) — once every Kalt + NK stay has its amount, the readings leave the rest of
   the flat's amount to the spans without a reading of their own (Pauschal stays, Leerstand): shared by days among them.
   null while an amount is missing (then by days over the whole period, as before) */
function _srMieterRest(c, rec, pos, unit) {
  const stays = _srStays(c, rec), kn = stays.filter(x => x.it.r.note !== 'Pauschal');
  if (!kn.length) return null;
  let typed = 0;
  for (const x of kn) {
    const ts = (rec && rec.tenants && rec.tenants[x.tid]) || {}, d = _srNum(ts.direct && ts.direct[pos.id]);
    if (d === null) return null;
    typed += cxR(_srSgn(pos, d));                                             // as _srCalc bills it
  }
  const r = unit - typed, days = stays.filter(x => x.it.r.note === 'Pauschal').reduce((s, x) => s + x.days, 0) +
    _srVacancies(c, rec).reduce((s, x) => s + _srDays(x.from, x.to), 0);
  return { rest: unit < 0 ? Math.min(0, r) : Math.max(0, r), days };          // more typed than the flat's amount: nothing left
}
function _srSpanShare(c, rec, from, to, apt, stayId) {
  const per = _srPer(c, rec), perDays = _srDays(per.from, per.to);
  const a = from > per.from ? from : per.from, b = to < per.to ? to : per.to;
  const days = a <= b ? _srDays(a, b) : 0;
  const leerDays = stayId ? 0 : _srVacancies(c, rec).reduce((s, x) => s + _srDays(x.from, x.to), 0) || 1, hz = _srHz(c, rec);
  let fixed = 0, consM = 0, consD = 0, missing = 0;                          // K2 (23): consumption measured · by days
  for (const pos of (rec && rec.positions) || []) {
    if (!_srInNk(pos, rec)) continue;
    const unit = _srUnitAmt(rec, pos, apt);
    if (unit === null) { if (pos.split === 'mieter') missing++; continue; }   // typed per tenant only: unknown here
    if (_srIsCons(pos, hz)) {                                                 // Grundkosten by days · Verbrauch as measured, else by days
      const sp = _srConsSplit(c, rec, pos, unit), f = stayId ? 1 : days / leerDays;
      const g = stayId ? sp.g[stayId] || 0 : sp.leerG, v = stayId ? sp.v[stayId] || 0 : sp.leerV;
      fixed += g * f; if (sp.how === 'meter') consM += v * f; else fixed += v * f;   // not measured: split by days like the fixed costs
    } else if (pos.split === 'mieter') {
      // K2 (23): what the tenants' readings leave (was: days × the flat's amount, shown as 'measured' — 41,10 € instead of 20,00 €)
      const rs = _srMieterRest(c, rec, pos, unit);
      if (rs) consM += rs.days > 0 ? rs.rest * days / rs.days : 0; else consD += unit * days / perDays;
    } else fixed += unit * days / perDays;
  }
  return { days, fixed: cxR(fixed), cons: cxR(consM + consD), consM: cxR(consM), consD: cxR(consD), share: cxR(fixed + consM + consD), missing };
}
/* Days of the period nobody lives in the flat (a unit without a tenant link: unknown → none) */
function _srVacancies(c, rec) {
  const per = _srPer(c, rec), out = [];
  if (c.items.some(it => !it.r.tenant_id)) return out;
  // K2 (22): the days each stay is billed for (_srBilled, as _srStays and _srCalc) — was: the tenancy, so a period changed in the
  // NK (e.g. extended to 01.01. in the year of purchase) still showed a Leerstand 'on you', a shortened one missed its empty days
  const occ = c.items.map(it => { const e = _srBilled(it); return [_srD(e.period_from), _srD(e.period_to)]; });
  let start = null;
  for (let d = per.from; d <= per.to; d = _srAdd(d, 1)) {
    const busy = occ.some(([f, t]) => f <= d && d <= t);
    if (!busy && start === null) start = d;
    if (busy && start !== null) { out.push({ from: start, to: _srAdd(d, -1) }); start = null; }
  }
  if (start !== null) out.push({ from: start, to: per.to });
  return out;
}
/* → { rows:[{kind:'pausch'|'leer', ...}], pausch, leer, total } — null while the costs are not complete */
function _srOnYou(c, rec, sumOk) {
  if (!rec || !sumOk) return null;
  const rows = []; let pausch = 0, leer = 0;
  for (const it of c.items) {
    const r = it.r; if (r.note !== 'Pauschal' || !r.tenant_id) continue;
    const t = _srTenantOf(r), sh = _srSpanShare(c, rec, _srD(r.period_from), _srD(r.period_to), _srAptOf(c, t), String(r.id));
    let cov = 0; try { cov = typeof ctlPauschalNkCovered === 'function' ? ctlPauschalNkCovered(Object.assign({}, r, { property_id: c.p.id })) : 0; } catch (e) {}
    const onYou = cxR(sh.share - cov);
    rows.push({ kind: 'pausch', id: String(r.id), name: _srTName(t) || 'Pauschal', from: _srD(r.period_from), to: _srD(r.period_to), ...sh, covered: cxR(cov), onYou });
    pausch += Math.max(0, onYou);
  }
  for (const v of _srVacancies(c, rec)) {
    const sh = _srSpanShare(c, rec, v.from, v.to, c.apt);
    rows.push({ kind: 'leer', id: 'leer:' + v.from, name: 'Leerstand', from: v.from, to: v.to, ...sh, covered: 0, onYou: sh.share });
    leer += sh.share;
  }
  return { rows, pausch: cxR(pausch), leer: cxR(leer), total: cxR(pausch + leer) };
}
const _srOnYouTxt = o => o.onYou >= 0 ? 'on you ' + stEur(o.onYou) : 'covered · ' + stEur(-o.onYou) + ' more than the costs';

/* Geleistete Vorauszahlungen per month (for the letter): paid per Controlling, else per contract.
   The list always adds up to the Vorauszahlungen of the Abrechnung — cent rounding goes into the last month,
   an amount typed by hand shows as one "Korrektur" line.                                                 */
function _srVzMonths(mlist, mode, vz) {
  // K2: in the year of purchase the purchase month comes in two parts (before it → contract, after it → Controlling):
  // one row per month, its days and amounts added up (was: 'März 2025 14/31 Tage' and 'März 2025 17/31 Tage')
  const byM = new Map();
  for (const mo of (mlist || [])) {
    if (!(mo.days > 0)) continue;
    const k = mo.y + '-' + mo.m, amt = cxR(mode === 'ist' && !mo.pre ? (mo.ist ?? 0) : mo.soll);   // paid per Controlling: a month without payment is 0 €
    const g = byM.get(k);
    if (g) { g.days += mo.days; g.amt = cxR(g.amt + amt); } else byM.set(k, { y: mo.y, m: mo.m, N: mo.N, days: mo.days, amt });
  }
  const rows = [...byM.values()].map(g => ({ label: SR_MON[g.m - 1] + ' ' + g.y, part: g.days < g.N ? g.days + '/' + g.N + ' Tage' : '', amt: g.amt }));
  if (!rows.length) return [];
  const tot = cxR(rows.reduce((a, r) => a + r.amt, 0)), diff = cxR(vz - tot);
  if (Math.abs(diff) >= 0.005 && Math.abs(diff) < 0.05) rows[rows.length - 1].amt = cxR(rows[rows.length - 1].amt + diff);
  else if (Math.abs(diff) >= 0.05) rows.push({ label: 'Korrektur', part: '', amt: diff, corr: true });
  return rows;
}
const _srMovedOut = t => !!(t && t.mietende && _cxD(t.mietende) && _cxD(t.mietende) < cxToday());
/* K2: the letter date = the day the letter goes out, unless you picked a date yourself in Letter details
   (a date stored only because something else was typed — before this fix — no longer counts) */
const _srLetterDate = ts => (ts && ts.date_set && _srD(ts.date)) || cxToday();
const _srCnt = (n, one, many) => n + ' ' + (Number(n) === 1 ? one : many);       // K2: "1 day" · "31 days"
const _srSaldoText = s => !s ? 'Ausgeglichen' : (s > 0 ? 'Nachzahlung ' : 'Guthaben ') + stEur(Math.abs(s));

/* Jahresabrechnung (step ①) — where it stands
   erwartet → überfällig → erfassen (received, positions/date missing) → weg (WEG result missing) → zahlung (WEG money open) → fertig */
/* Jahresabrechnung complete = you tapped "Mark complete" (keys.ja_done). Records from before the new flow
   (no keys.ja_v) count as complete once the costs and the WEG result are in. */
function _srJaDone(rec, sum) {
  if (!rec) return false;
  const k = rec.keys || {};
  if (k.ja_v) return !!k.ja_done;
  return !!(sum && sum.ok && rec.weg_direction !== null && rec.weg_direction !== undefined);
}
function _srHvState(c, rec, sum) {
  const today = _srToday(), per = _srPer(c, rec);
  const exp = _srExpected(c);
  const asked = ((rec && rec.asked_on) || []).map(_srD).filter(Boolean).sort();
  const fristSoon = per.frist && per.frist <= _srAdd(today, 60);
  const wegL = c.weg ? _srLine(c, c.weg) : null;
  const wegSt = wegL ? wegL.state : null;
  // K2 (50): a WEG result typed before this screen existed (old Tracking: no record, or one with only 'asked HV') means the
  // Jahresabrechnung is in — received on the result's date
  const recvOn = rec && (rec.received_on || rec.hv_date), oldWeg = !recvOn && !!(wegSt && wegSt.res);
  const received = !!recvOn || oldWeg;
  if (!received) {
    const over = exp ? today > exp.overdue : false;
    const line2 = exp ? (over ? 'overdue – expected ' + exp.label : 'expected around ' + exp.label) : 'expected – month not set';
    const k = over || fristSoon ? 'ueberfaellig' : 'erwartet';
    // K2 (48): 'overdue' only once the HV is really late (past its usual month, or the Frist passed) — before, 'Frist soon'
    // (red, 'ask HV' and the to-do stay the same)
    const late = over || (!!per.frist && per.frist < today), word = late ? 'overdue' : 'Frist soon';
    return { k, received, exp, asked, fristSoon, per, wegL, wegSt, todo: k === 'ueberfaellig', wait: k === 'erwartet', word, over: late,
             pill: k === 'ueberfaellig' ? ['diff', word] : ['grey', 'expected'],
             line2: line2 + (asked.length ? ' · asked ' + stDate(asked[asked.length - 1]) : '') };
  }
  const recv = 'received ' + stDate(oldWeg ? wegSt.res.date : recvOn);
  if (!sum.ok || !_srJaDone(rec, sum)) return { k: 'erfassen', received, exp, asked, fristSoon, per, wegL, wegSt, todo: true, pill: ['open', 'to enter'], line2: recv + ' · not complete yet' };
  const wegSet = rec.weg_direction !== null && rec.weg_direction !== undefined;
  if (!wegSet && !(wegSt && wegSt.res)) return { k: 'weg', received, exp, asked, fristSoon, per, wegL, wegSt, todo: true, pill: ['open', 'WEG result'], line2: recv + ' · WEG result missing' };
  if (wegSt && wegSt.k === 'verschickt') return { k: 'zahlung', received, exp, asked, fristSoon, per, wegL, wegSt, wait: true, pill: ['diff', 'open'], line2: recv + (rec.weg_due ? ' · due ' + stDate(rec.weg_due) : '') };
  const paid = wegSt && wegSt.booking ? ' · ' + (wegSt.res && wegSt.res.dir > 0 ? 'received ' : 'paid ') + stDate(wegSt.booking.invoice_date) : '';
  return { k: 'fertig', received, exp, asked, fristSoon, per, wegL, wegSt, pill: ['ok', wegSt && wegSt.booking ? (wegSt.res.dir > 0 ? 'received' : 'paid') : 'entered'], line2: recv + paid };
}

function _srBlankRec(c) {
  return { property_id: c.p.id, apartment_id: c.apt ? String(c.apt.id) : null, period_from: c.per.from, period_to: c.per.to,
           hv_date: null, key_mode: 'flaeche', keys: {}, positions: [], tenants: {},
           received_on: null, asked_on: [], beschluss_on: null, weg_direction: null, weg_amount: null, weg_due: null, weg_via: null };
}
/* E-mail to the HV: the letter for this period hasn't arrived */
function _srAskMail(c, hv, to) {
  const s = (typeof appSettings !== 'undefined' && appSettings) || {};
  const apt = c.apt || {}, per = hv.per;
  const obj = [apt.adresse, stWhg(apt.wohnungsnummer), apt.plz_ort].filter(Boolean).join(', ') || c.p.name;
  const subj = 'Hausgeld-Jahresabrechnung ' + _srPerLabel(per.from, per.to) + ' – ' + obj;
  const body = 'Sehr geehrte Damen und Herren,\n\nfür meine Wohnung ' + obj + ' liegt mir die Hausgeld-Jahresabrechnung für den Zeitraum ' +
    cxFmtDate(per.from) + ' bis ' + cxFmtDate(per.to) + ' noch nicht vor.\n\nDa ich die Betriebskosten gegenüber meinen Mietern bis spätestens ' + cxFmtDate(per.frist) +
    ' abrechnen muss, bitte ich um Zusendung der Abrechnung bzw. um eine kurze Nachricht, wann ich mit ihr rechnen kann.\n\nMit freundlichen Grüßen\n' + (s.vermieter_name || '');
  return 'mailto:' + encodeURIComponent(to).replace(/%40/g, '@') + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
}

/* Jahresabrechnung form — only what you need: Eingang · WEG-Ergebnis · umlagefähige Kosten der Wohnung.
   Each position is the Wohnung's amount from the HV's Einzelabrechnung; the split on the tenants is by days
   (or per tenant after a meter reading when the tenant changed). Keys/MEA/Gesamtkosten are not needed. */
function _srTenantChange(c) {
  return c.items.filter(x => x.type === 'row' && x.r.tenant_id && x.r.note !== 'Pauschal').length > 1;
}
/* Copy DOM fields → draft (before any re-render and on save) */
function _srCollect() {
  const d = SR.draft, host = document.getElementById('srPanel');
  if (!d || !host) return;
  host.querySelectorAll('[data-srf]').forEach(inp => {
    const path = inp.dataset.srf.split('.');
    const raw = inp.value;
    if (['hv_date', 'received_on', 'beschluss_on', 'weg_due'].includes(path[0])) { d[path[0]] = raw ? _srD(raw) : null; return; }
    if (path[0] === 'per_from') { if (raw) d.period_from = _srD(raw); return; }
    if (path[0] === 'per_to') { if (raw) d.period_to = _srD(raw); return; }
    if (path[0] === 'mtr') {                                                      // Zählerstand at period start / end
      d.keys = d.keys || {}; d.keys.meters = d.keys.meters || {};
      const m = inp.dataset.m; (d.keys.meters[m] = d.keys.meters[m] || {})[inp.dataset.w] = raw === '' ? null : cxParse(raw);
      return;
    }
    if (path[0] === 'weg_amount') { d.weg_amount = raw === '' ? null : Math.abs(cxParse(raw)); return; }
    const v = path[0] === 'pos' && path[2] === 'label' ? (raw.trim() || null) : (raw === '' ? null : cxParse(raw));
    if (path[0] === 'keys') { d.keys[path[1]] = v; return; }
    if (path[0] === 'pos') { const p = d.positions[Number(path[1])]; if (p) p[path[2]] = v; }
  });
}
function _srNewPos(kind, d) {
  const k = _srKind(kind);
  return { id: _srUid(), kind: k.k, label: null, u: k.u, total: null, key: 'direkt', ku: null, kt: null, amount: null, split: 'tage' };
}
/* The WEG result → Tracking + Controlling (same records Tracking writes).
   C6: one write per Wohnung at a time (the autosave, the next autosave, the tab's WEG sync), each on the line as it is
   stored by then — the card was drawn before the first write, so a 2nd write added a 2nd line */
function _srWriteWeg(c, rec) {
  const Q = SR._wegQ || (SR._wegQ = {}), k = c && c.ck;
  const p = Promise.resolve(Q[k]).catch(() => {}).then(() => _srWriteWegNow(c, rec));
  Q[k] = p; return p;
}
async function _srWriteWegNow(c, rec) {
  if (!c || !c.weg || rec.weg_direction === null || rec.weg_direction === undefined) return;
  const now = (window._src.settle || []).find(x => !ctlSettlementIsLeer(x) && ctlSettlementSame(x, c.weg.e));   // as _srItemsFor finds it
  if (now) c = Object.assign({}, c, { weg: Object.assign({}, c.weg, { r: now, virtual: false }) });
  const l = _srLine(c, c.weg), st = l.state, existing = st.res || null;
  const dir = Number(rec.weg_direction), amount = dir ? cxR(_srNum(rec.weg_amount) || 0) : 0;
  const via = rec.weg_via === 'hausgeld' && !(existing && (st.booking || st.stale)) ? 'hausgeld' : 'zahlung';   // K1 (C4): once booked, a transfer
  if (existing && existing.dir === dir && Math.abs(existing.amount - amount) < 0.005 && existing.via === via &&
      _srD(existing.db.due_date) === _srD(rec.weg_due)) return;                                      // unchanged
  if (existing && (st.booking || st.stale) && (existing.dir !== dir || Math.abs(existing.amount - amount) >= 0.005) &&
      !(await stConfirm({ title: 'Change the WEG result?', text: 'It is already booked as paid in Controlling.', ok: 'Change it' }))) return;
  const r = c.weg.r;
  const resRow = { property_id: c.p.id, kind: 'weg_hausgeld', year: Number(r.covers_year), period_from: _srD(r.period_from) || null, period_to: _srD(r.period_to) || null,
                   app: 'rentals', tenant_id: null, unit_label: null, tenant_name: null, direction: dir, amount,
                   result_date: _srD(rec.received_on || rec.hv_date) || cxToday(), due_date: _srD(rec.weg_due) || null, settle_via: via, status: 'fertig', source: 'settlements_app' };
  try {
    const row = await _stUpsertSettlement(l, { status: 'verschickt', amount, direction: dir, settled_via: via });
    const saved = await _stWriteResult(existing ? existing.db : null, resRow);
    await _ctlSupa.from('ctrl_settlements').update({ result_id: saved.id }).eq('id', row.id);
    row.result_id = saved.id;
    ctlSettlementInvalidate();
  } catch (err) {
    const msg = String((err && (err.message || err.code)) || err);
    stSay(/abr_results_one_weg|duplicate|23505/i.test(msg) ? 'There is already a Hausgeld-Abrechnung for this year in Controlling' : 'WEG result not saved — ' + msg);
  }
}

const _srSign = x => x.missing ? 'm' : String(Math.sign(x.saldo));
/* Kaution-Einbehalt (B20, Oct 2026): Tenants › Kaution › "Kept · for NK-Abrechnung" (column nk_einbehalt,
   once the Kaution is settled). K1 (Nov 2026): it is always offset — there is no choice any more — and only once:
   by the tenant's first NK result settled with it (settle_via 'kaution') dated on or after the day the Kaution was
   settled. An older NK settled 'via Kaution' long before the move-out does not use it (it blocked the hold for good).
   A line sent another way (or before the Kaution was settled) keeps its letter without the hold — so does a letter not sent
   yet whose date (date: the letter date, its result date once sent) is before that day.
   Controlling gets the NK result itself (the kept part ± the transfer, booked on the Money step); the Kaution never shows there. */
function _srEinbehalt(r, date) {
  const k = SR.kaution && r && r.tenant_id != null ? SR.kaution[String(r.tenant_id)] : null;
  const E = k && k.settled ? cxR(Number(k.nk_einbehalt) || 0) : 0;
  if (!(E > 0)) return 0;
  const from = String(r.period_from || '').slice(0, 10), since = _srD(k.settled_at);
  const all = (window._src.abr || []).filter(a => a && a.kind === 'nk_tenant' && (!a.app || a.app === 'rentals') && a.status !== 'storniert' &&
    String(a.tenant_id) === String(r.tenant_id));
  const uses = a => a.settle_via === 'kaution' && (!since || _srD(a.result_date) >= since);
  const mine = all.find(a => String(a.period_from || '').slice(0, 10) === from) || null;
  if (mine && !uses(mine)) return 0;
  if (!mine && since && date && _srD(date) < since) return 0;
  const before = a => !mine || _srD(a.result_date) < _srD(mine.result_date) || (_srD(a.result_date) === _srD(mine.result_date) && String(a.id) < String(mine.id));
  const used = all.some(a => a !== mine && String(a.period_from || '').slice(0, 10) !== from && uses(a) && before(a));
  return used ? 0 : E;
}
/* How the result is settled (K1): by itself — with the Kaution when part of it is held back, else by bank transfer */
const _srViaOf = x => x.einbehalt > 0 ? 'kaution' : 'zahlung';
function _srBig(x, date, days, via) {
  if (x.missing) return '<div class="sr-res sr-res--open"><span><b>Result</b><small>amounts per tenant missing</small></span><strong>—</strong></div>';
  const due = _srAdd(date || cxToday(), days ?? 30);
  const lab = x.saldo > 0 ? 'Nachzahlung' : x.saldo < 0 ? 'Guthaben' : 'Balanced';
  const sub = via === 'kaution' && x.einbehalt > 0 ? 'offset with the Kaution-Einbehalt' : !x.saldo ? 'no money moves' : (via === 'zahlung' || !via ? 'by ' + stDate(due) + ' · bank transfer' : _srViaText[via]);
  return '<div class="sr-res' + (x.saldo > 0 ? ' sr-res--nach' : x.saldo < 0 ? ' sr-res--gut' : '') + '"><span><b>' + lab + '</b><small>' + stEsc(sub) + '</small></span><strong>' + stEur(Math.abs(x.saldo)) + '</strong></div>';
}
/* What the letter needs — and where to fix it */
function _srChecks(c, it, rec, x) {
  const s = (typeof appSettings !== 'undefined' && appSettings) || {};
  const ts = x.ts, via = _srViaOf(x);
  const addr = _srAddrOf(c, it, x, ts, false);
  const miss = [];
  if (!String(s.vermieter_name || '').trim()) miss.push('your name → Profile');
  if (!String(s.vermieter_adresse || '').trim()) miss.push('your address → Profile');
  if (x.saldo > 0 && (via === 'zahlung' || (via === 'kaution' && x.einbehalt > 0 && x.saldo > x.einbehalt))) {
    if (!String(s.iban || '').trim()) miss.push('IBAN → Profile');
    if (!String(s.kontoinhaber || '').trim()) miss.push('Kontoinhaber → Profile');
  }
  if (!String(addr || '').trim()) miss.push('tenant’s address → Letter details');   // K2 #60: today's section names
  if (!rec.hv_date) miss.push('statement date of the Jahresabrechnung');
  if (x.missing) miss.push('amounts per tenant → Costs');
  return miss;
}
function _srCheckHtml(c, it, rec, x) {
  const miss = _srChecks(c, it, rec, x);
  return miss.length                                          // Nov 2026: a chip in the folded "Letter details" line
    ? '<span class="tp-chip is-warn"><i class="ti ti-alert-triangle" aria-hidden="true"></i> needs: ' + stEsc(miss.join(' · ')) + '</span>'
    : '<span class="tp-chip is-ok"><i class="ti ti-check" aria-hidden="true"></i> complete</span>';
}
/* Live update of sum, result and check while typing (no re-render → the keyboard stays) */
function _srRefreshTenant(typing) {
  const got = _srCollectTenant(); if (!got) return null;
  const x = _srCalc(got.c, got.it, got.rec), ts = got.ts;
  const gd = SR._gvDrawn;                                    // Gewerbe Verwaltung changed since the pop-up was drawn: draw all of it again (not while typing — when the field is left)
  if (gd && gd.ck === got.c.ck && gd.gv !== !!got.rec._gv) { if (!typing) _srRerenderPanel(); return { got, x }; }
  const sumEl = document.querySelector('#srPanel [data-sr-sum]'); if (sumEl) sumEl.textContent = stEur(x.sum);
  const resEl = document.querySelector('#srPanel [data-sr-res]'); if (resEl) resEl.textContent = x.missing ? '\u2014' : stEur(Math.abs(x.saldo));   // Nov 2026: the amount in the right-hand column
  const chk = document.querySelector('#srPanel [data-sr-check]'); if (chk) chk.innerHTML = _srCheckHtml(got.c, got.it, got.rec, x);
  const sending = _srBusy.get(_srLineKey(got.c, got.it)) === 'send';   // C6: stays off while its letter is being marked sent
  document.querySelectorAll('#srPanel [data-sr="pdf"], #srPanel [data-sr="send"]').forEach(b => { b.disabled = !!x.missing || (sending && b.dataset.sr === 'send'); });
  return { got, x };
}
function _srAptAddr(c, x) {                                  // the flat's own address (the letter's address while the tenant lives there)
  const apt = x.apt || c.apt;
  return apt ? [[apt.adresse, stWhg(apt.wohnungsnummer)].filter(Boolean).join(', '), apt.plz_ort || ''].filter(Boolean).join('\n') : '';
}
function _srDefaultAddr(c, it, x) {
  const t = x.t, apt = x.apt || c.apt;
  const aptLines = _srAptAddr(c, x);
  if (_srMovedOut(t) && t.address && String(t.address).trim() && !(apt && apt.adresse && String(t.address).includes(apt.adresse))) return String(t.address).trim().replace(/,\s*(\d{5})/, '\n$1');
  return aptLines;
}
/* K2: an address or Anlage stored before this fix only because it was the default then (the flat's own address, the
   standard Anlage — saved when anything else was typed) follows the default again, so a tenant who moved out gets the
   letter at the new address. What you typed yourself stays; a letter already sent keeps what it went out with. */
function _srAddrOf(c, it, x, ts, sent) {
  const a = ts.addr !== undefined && ts.addr !== null ? String(ts.addr) : null;
  if (a !== null && (sent || ts.addr_set || a.trim() !== _srAptAddr(c, x).trim())) return a;
  return _srDefaultAddr(c, it, x);
}
const SR_ANL_STD = ['Einzelabrechnung der Hausverwaltung', 'Einzelabrechnung der Hausverwaltung, Heizkostenabrechnung'];
function _srAnlOf(rec, ts, sent) {
  const a = ts.anlagen !== undefined && ts.anlagen !== null ? String(ts.anlagen) : null;
  if (a !== null && (sent || ts.anlagen_set || !SR_ANL_STD.includes(a.trim()))) return a;
  return _srDefaultAnlagen(rec);
}
function _srDefaultAnlagen(rec) {
  const heat = (rec.positions || []).some(p => p.u && (p.key === 'verbrauch' || ['heizung', 'warmwasser'].includes(p.kind)));
  return 'Einzelabrechnung der Hausverwaltung' + (heat ? ', Heizkostenabrechnung' : '');
}

/* Tenant letter settings: DOM → record (saved in the background) */
let _srTsTimer = null;
function _srCollectTenant() {
  const c = _srCards[SR.sel && SR.sel.ck]; if (!c) return null;
  const it = c.items.find(x => x.type === 'row' && String(x.r.id) === String(SR.sel.tid)); if (!it) return null;
  const rec = _srGewMark(c, _srRec(c.p, c.per)); if (!rec) return null;   // (also a record read again since the drawing)
  const tid = String(it.r.tenant_id);
  rec.tenants = rec.tenants || {};
  const ts = rec.tenants[tid] = rec.tenants[tid] || {};
  document.querySelectorAll('#srPanel [data-srt]').forEach(inp => {
    const k = inp.dataset.srt, v = inp.value;
    if (k.startsWith('direct.')) { ts.direct = ts.direct || {}; ts.direct[k.slice(7)] = v === '' ? null : cxParse(v); return; }
    if (k === 'vz') {
      const n = v === '' ? null : cxParse(v);
      const def = _srCalc(c, it, Object.assign({}, rec, { tenants: Object.assign({}, rec.tenants, { [tid]: Object.assign({}, ts, { vz: null }) }) })).vz;
      ts.vz = n === null || Math.abs(n - def) < 0.005 ? null : n;              // equal to the data → keep following the data
      return;
    }
    if (k === 'new_vz') { ts.new_vz = v === '' ? null : cxParse(v); return; }
    // K2: the letter date, payment days, address and Anlage are kept only once you changed them — a default shown in the
    // field (today, 30 days, the tenant's address) is not stored when something else is typed, so it keeps following
    if (['date', 'days', 'addr', 'anlagen'].includes(k) && !inp.dataset.touched) return;
    if (k === 'days') { ts.days = v === '' ? null : Math.max(0, Math.round(Number(String(v).replace(',', '.')) || 0)); return; }
    if (k === 'date') { ts.date = v ? _srD(v) : null; ts.date_set = !!ts.date; return; }
    if (k === 'addr' || k === 'anlagen') { ts[k] = v; ts[k + '_set'] = true; return; }
    if (k === 'new_vz_from') { ts[k] = v ? _srD(v) : null; return; }
    ts[k] = v;
  });
  return { c, it, rec, ts };
}
function _srQueueTenantSave(rec) {
  clearTimeout(_srTsTimer);
  _srTsTimer = setTimeout(() => { srSaveRow(rec, null, ['tenants']).catch(err => stSay('Could not save — ' + (err.message || err))); }, 600);
}

/* 4 · PDF letter ─────────────────────────────────────────── */
/* K2 (38): the copy kept of a sent line's letter (nk_letters, newest first — the one History opens), else null. A result made
   with 'NK-Abrechnung erstellen' opens that letter (manL in _srTenView); a copy for another result is not this letter, nor
   one made before this letter was marked as sent (ts.as_sent.at) — that copy went out with a letter withdrawn with undo. A
   letter sent before as_sent.at was kept: a copy only while the line was never undone (else drawn again, as before) */
function _srSentLetter(c, it, ts) {
  const res = it ? _srLine(c, it).state.res : null;
  if (!res || (res.db && res.db.source === 'manual')) return null;
  const at = ts && ts.as_sent && Date.parse(ts.as_sent.at), from = _srD(it.r.period_from);
  if (!at && (window._src.abr || []).some(a => a && a.status === 'storniert' && a.kind === 'nk_tenant' && (!a.app || a.app === 'rentals') &&
    Number(a.property_id) === Number(c.p.id) && String(a.tenant_id) === String(it.r.tenant_id) && _srD(a.period_from) === from)) return null;
  return (SR.letters || []).find(l => l.app === 'rentals' && Number(l.property_id) === Number(c.p.id) && String(l.tenant_id || '') === String(it.r.tenant_id || '') &&
    _srD(l.period_from) === from && (Number(l.direction) || 0) === (Number(res.dir) || 0) && Math.abs((Number(l.amount) || 0) - (Number(res.amount) || 0)) < 0.005 &&
    (!at || Date.parse(l.sent_at) >= at)) || null;
}
async function _srPdf(btn) {
  const got = _srCollectTenant(); if (!got) return;
  const { c, it, rec, ts } = got;
  // K2 (38): a sent letter opens its archived copy — the letter that went out, as the History opens it (was: drawn again from
  // the costs as they are now: 1.200 € / 500 € instead of the 1.080 € / 620 € sent). None archived → drawn again, dated as sent
  const L = _srSentLetter(c, it, ts);
  if (L) { await _srOpenLetter(L.id); return; }
  if (_srKauWait(_srLine(c, it).state, _srTenantOf(it.r))) return;   // S3: the held part is not known yet (no PDF offered)
  if (_srGewDrawnOff(c, rec)) return;
  _srQueueTenantSave(rec);
  const x = _srCalc(c, it, rec);
  if (x.missing) { stSay('Please enter all amounts first'); return; }
  const ck = SR.sel && SR.sel.ck, tid = String(SR.sel && SR.sel.tid);
  const job = stPdfStart(btn, 'sr|' + ck + '|' + tid, '#srPanel [data-sr="pdf"]',
    () => !!(SR.modal && SR.modal.view === 'tenant' && SR.sel && SR.sel.ck === ck && String(SR.sel.tid) === tid));
  if (!job) return;                                               // P10: this letter is on its way (its button says so)
  try {
    const out = await _srLetterBlob(c, it, rec, ts, x);
    if (btn && btn.isConnected && btn.dataset.stPdf) btn.innerHTML = '<i class="ti ti-loader" aria-hidden="true"></i> Opening PDF';   // only while it is still this PDF's busy button
    await ccOpenPdf(out.blob, out.name);
  } catch (err) {
    console.error('[settlements] NK PDF', err);
    stNotice('The PDF could not be created. Please try again.');
  } finally {
    stPdfDone(job, btn);
  }
}
/* The letter as a PDF file (not opened) — for "Create PDF" and for the archive on "Mark sent" */
async function _srLetterBlob(c, it, rec, ts, x) {
  return (typeof ccPdfOneAtATime === 'function' ? ccPdfOneAtATime : f => f())(async () => {   // P10: one drawing at a time (nk-letter.js)
    if (typeof loadSettings === 'function') await loadSettings();
    const d = _srLetterData(c, it, rec, x, ts);
    let box = document.getElementById('_pdfRenderContainer'); if (box) box.remove();
    box = document.createElement('div');
    box.id = '_pdfRenderContainer';
    box.style.cssText = 'position:fixed;top:0;left:-9999px;width:794px;background:#ffffff;z-index:-1;font-size:11.33px;';
    box.innerHTML = srLetterHtml(d);
    document.body.appendChild(box);
    try { await document.fonts.ready; } catch (e) {}
    await new Promise(r => setTimeout(r, 300));
    try {
      // flow first (nothing cut off), then "Seite x von y" — the shared renumbering only knows bare numbers
      try { await ccFlowPages(box); } catch (e) {}
      const pages = box.querySelectorAll('.pdf-page');
      pages.forEach((pg, i) => { const a = pg.querySelector('.pgn'), b = pg.querySelector('.pgt'); if (a) a.textContent = String(i + 1); if (b) b.textContent = String(pages.length); });
      const pdf = await ccRenderPagesToPdf(box);
      const name = ccPdfSafeName(ccPdfFileName('NK-Abrechnung', d.periodLabel.replace(/\//g, '-'), d.aptName, (d.names[0] || '').split(' ').slice(-1)[0]));
      return { blob: pdf.output('blob'), name, d };
    } finally { box.remove(); }
  });
}
/* Mark sent → keep the letter exactly as sent (storage "nk-letters" + table nk_letters).
   Dec 2026: gives back what to say when the copy could not be kept ('' = kept) — Mark sent says it instead of
   "Marked sent" (was said here and covered by "Marked sent" at once: the owner never saw it) */
async function _srArchive(c, it, rec, ts, x, dir, amount) {
  try {
    const out = await _srLetterBlob(c, it, rec, ts, x);
    const cy = Number(it.r.covers_year) || Number(c.per.to.slice(0, 4));
    const path = 'rentals/' + cy + '/' + Date.now() + '-' + out.name;
    const up = await _ctlSupa.storage.from('nk-letters').upload(path, out.blob, { contentType: 'application/pdf', upsert: false });
    if (up.error) throw up.error;
    const row = { app: 'rentals', property_id: c.p.id, year: cy, period_from: _srD(it.r.period_from) || null, period_to: _srD(it.r.period_to) || null,
                  tenant_id: it.r.tenant_id ? String(it.r.tenant_id) : null, tenant_name: (out.d.names || []).join(', ') || null, unit_label: c.p.name,
                  address: (out.d.addr || []).join('\n') || null, direction: dir, amount, file_path: path, file_name: out.name, source: 'app', sent_at: new Date().toISOString() };
    const ins = await _ctlSupa.from('nk_letters').insert(row).select().single();
    if (ins.error) throw ins.error;
    SR.letters = [ins.data].concat(SR.letters || []);
    if (typeof SC !== 'undefined' && SC.loaded) SC.letters.unshift(ins.data);
    return '';
  } catch (e) { console.warn('[settlements] archive', e); return 'Marked sent · the letter could not be archived (' + (e.message || e) + ')'; }
}

function _srLetterData(c, it, rec, x, ts) {
  const s = (typeof appSettings !== 'undefined' && appSettings) || {};
  const t = x.t, apt = x.apt || c.apt || {};
  const sentRes = _srLine(c, it).state.res;                                  // K1: a letter already sent keeps its way
  // K2: … and its date and due date (drawn again with 'Open letter' after Mark as sent)
  const date = (sentRes && _srD(sentRes.date)) || _srLetterDate(ts);
  const due = sentRes && sentRes.db && sentRes.db.due_date ? _srD(sentRes.db.due_date) : _srAdd(date, _srNum(ts.days) ?? 30);
  const addr = _srAddrOf(c, it, x, ts, !!sentRes);
  const per = (!x.old && x.per) || c.per, periodLabel = _srPerLabel(per.from, per.to);   // K1: this Abrechnung's own period (label, Verwendungszweck, file) — a letter sent before: as it went out
  const sender = [s.vermieter_name, ...String(s.vermieter_adresse || '').split(/\s*,\s*|\n/)].map(z => String(z || '').trim()).filter(Boolean);
  return {
    aptName: apt.name || c.p.name, wohnungsnummer: apt.wohnungsnummer || '',
    isGewerbe: apt.zimmer_type === 'Gewerbefläche',   // n47: a Gewerbe unit's letter says Gewerbefläche · its Verwaltung: _srGewMark
    objekt: [[apt.adresse, stWhg(apt.wohnungsnummer)].filter(Boolean).join(', '), apt.plz_ort].filter(Boolean).join(', '),
    footer: apt.adresse ? apt.adresse + (apt.plz_ort ? ' \u00b7 ' + apt.plz_ort : '') : (apt.plz_ort || ''),
    ort: apt.unterschrift_ort || (typeof ccPlaceOf === 'function' ? ccPlaceOf(apt.plz_ort) : ''),   // the city of the property
    vermieter: s.vermieter_name || '', sender,
    bank: { inhaber: s.kontoinhaber || '', bank: s.bankname || '', iban: s.iban || '', bic: s.bic || '' },
    names: _srTNames(t), addr: String(addr || '').split('\n').map(z => z.trim()).filter(Boolean),
    date, due, periodLabel, perFrom: per.from, perTo: per.to, perDays: x.perDays,
    useFrom: x.from, useTo: x.to, tDays: x.tDays, partial: x.partial,
    hvName: (c.verw && c.verw.hausverwaltung) || '', hvDate: rec.hv_date,
    lines: x.lines.filter(l => l.amt !== null), direct: x.direct,
    sum: x.sum, vz: x.vz, vzMonths: x.vzMonths || [], saldo: x.saldo, via: sentRes ? sentRes.via : _srViaOf(x), einbehalt: x.einbehalt,
    newVz: _srNum(ts.new_vz), newVzFrom: ts.new_vz_from || null,
    anlagen: _srAnlOf(rec, ts, !!sentRes),
    hasVerbrauch: x.lines.some(l => l.pos.key === 'verbrauch' || ['heizung', 'warmwasser'].includes(l.pos.kind)), hasFlaeche: x.lines.some(l => l.pos.key === 'flaeche'), hasMea: x.lines.some(l => l.pos.key === 'mea'),
    keyMode: rec.key_mode || 'flaeche',
    tenantIban: ts.iban || '', former: _srMovedOut(t),
    verwendung: 'NK ' + periodLabel + ' ' + (apt.name || c.p.name) + (t && t.last_name ? ' ' + t.last_name : ''),
  };
}

/* The letter (Oct 2026 redesign): one page in the shared NK design (nk-letter.js) — header: apartment name left,
   Wohnung + number right (nothing right without a number) · Betreff = period the tenant lived there · costs left, monthly NK-Vorauszahlungen right · one result box */
function srLetterHtml(d) {
  const dt = iso => cxFmtDate(iso);
  const eur = n => { const v = Number(n) || 0; return (v < -0.004 ? '\u2212\u00a0' : '') + Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\u00a0\u20ac'; };
  const parts = String(d.objekt || '').split(/\s*,\s*/).filter(Boolean);
  const plz = parts.length > 1 && /^\d{5}\b/.test(parts[parts.length - 1]) ? parts.pop() : '';
  const year = String(d.perTo || '').slice(0, 4);
  // K2: a period that is not the calendar year (Kostheim: 01.07.–30.06.) is named with its dates, not by the year it ends in
  const calYear = String(d.perFrom || '').slice(5, 10) === '01-01' && String(d.perTo || '').slice(5, 10) === '12-31' && String(d.perFrom || '').slice(0, 4) === year;
  const perTxt = calYear || !d.perFrom ? 'Abrechnungsjahr ' + year : 'Abrechnungszeitraum ' + dt(d.perFrom) + ' – ' + dt(d.perTo);
  const unitWord = d.isGewerbe ? 'Gewerbefläche' : 'Wohnung';
  const vzNew = d.newVz !== null && d.newVz !== undefined
    ? `<p class="p">Auf Grundlage dieser Abrechnung wird die monatliche Betriebskostenvorauszahlung ${d.isGewerbe ? '' : 'nach §\u00a0560 Abs.\u00a04 BGB '}${d.newVzFrom ? 'ab dem <strong>' + dt(d.newVzFrom) + '</strong> ' : ''}auf <strong>${eur(d.newVz)}</strong> angepasst.</p>` : '';
  return nkLetterHtml({
    brand: d.aptName, unitLabel: unitWord, unitName: d.wohnungsnummer || '',   // name left · Wohnung (Gewerbefläche) + number right
    footer: d.footer, sender: d.sender, vermieter: d.vermieter, ort: d.ort, date: d.date, names: d.names, addr: d.addr,
    title: 'Betriebskostenabrechnung ' + dt(d.useFrom) + ' \u2013 ' + dt(d.useTo),
    facts1: [[unitWord, parts.join(', ') || d.aptName, plz],
             ['Zeitraum', dt(d.useFrom) + ' \u2013 ' + dt(d.useTo), d.partial ? d.tDays + ' von ' + d.perDays + ' Tagen \u00b7 ' + perTxt : d.perDays + ' Tage'],
             ['Grundlage', 'Hausgeldabrechnung', [d.hvName, d.hvDate ? 'vom ' + dt(d.hvDate) : ''].filter(Boolean).join(' ')]],
    greeting: d.names.length ? 'Guten Tag ' + _srJoin(d.names) + ',' : 'Sehr geehrte Damen und Herren,',
    introHtml: 'anbei die Betriebskostenabrechnung für den genannten Zeitraum.' + (d.partial ? ' Die Kosten sind nach Tagen anteilig berechnet.' : ''),
    costs: { cols: [{ label: 'Kostenart', w: '70%' }, { label: d.partial ? 'Anteil ' + d.tDays + '/' + d.perDays + ' Tage' : 'Betrag', w: '30%', cls: 'r' }],
             rows: d.lines.map(l => [(l.pos.label || _srKind(l.pos.kind).l) + (l.pos.split === 'mieter' ? ' (Zwischenablesung)' : l.cons ? ' (' + l.cons.text + ')' : ''), eur(l.amt)]) },
    sum: d.sum, vz: d.vz, vzMonths: d.vzMonths || [], saldo: d.saldo, via: d.via, einbehalt: d.einbehalt, due: d.due,
    bank: d.bank, verwendung: d.verwendung, tenantIban: d.tenantIban, former: d.former, du: false,
    extraHtml: vzNew,
    // n47: §§ 556 / 560 BGB are Wohnraum law, and a Gewerbe contract makes Verwaltung umlagefähig — the Gewerbe letter
    // neither cites them nor calls Verwaltung "nicht umlagefähig" · Gewerbe Verwaltung billed (_srGewMark): only the Rücklage is left out
    hints: [(d.hasVerbrauch ? 'Heizung und Warmwasser nach Verbrauch gemäß Heizkostenverordnung (siehe Anlage). ' : '')
              + (d.isGewerbe ? (d.lines.some(l => l.pos.kind === 'verwaltung') ? 'Die Rücklage ist nicht enthalten.' : 'Verwaltungskosten und Rücklage sind nicht enthalten.') : 'Nicht umlagefähige Kosten wie Verwaltung und Rücklage sind nicht enthalten.'),
            'Die Belege können nach Terminabsprache eingesehen werden.' + (d.isGewerbe ? '' : ' Einwendungen sind bis zum Ablauf des zwölften Monats nach Zugang mitzuteilen (§ 556 Abs. 3 Satz 5 BGB).')],
    closing: 'Mit freundlichen Grüßen', anlagen: d.anlagen, extra: null,
  });
}

/* C6: one save per tenant line at a time (Mark as sent, Skip, Period Save …) — a 2nd tap while it runs does nothing, and
   every drawing meanwhile keeps its 'Mark as sent' off. The key stays the same when the line gets its stored id. */
const _srBusy = new Map();                                    // line key → 'send' | 'skip' | 'per' | 'nd'
const _srLineKey = (c, it) => [c.ck, it.e ? it.e.unit_name : '', it.e ? it.e.tenant_id : it.r.tenant_id, _srD(it.e ? it.e.period_from : it.r.period_from)].join('|');
/* C6: the tenant pop-up on screen shows this line (by its shown-only or its stored id) — not one opened meanwhile */
function _srShowsTen(ck, ...ids) {
  const m = SR.modal;
  return !!(m && m.view === 'tenant' && m.ck === ck && ids.some(id => id !== null && id !== undefined && String(id) === String(m.tid)));
}

/* 5 · Verschickt → Tracking + Controlling (same path as Tracking) */
async function _srSend(btn) {
  const got = _srCollectTenant(); if (!got) return;
  if (_srKauWait(_srLine(got.c, got.it).state, _srTenantOf(got.it.r))) return;   // S3: the held part is not known yet (no Mark as sent offered)
  const key = _srLineKey(got.c, got.it);
  if (_srBusy.has(key)) return;
  _srBusy.set(key, 'send');
  try { return await _srSendNow(btn, got, key); }
  finally { if (_srBusy.delete(key)) _srRefreshTenant(); }   // ended without drawing: the button on screen follows
}
async function _srSendNow(btn, got, key) {
  let { c, it, rec, ts } = got;
  const q = SR._wq && SR._wq[String(rec.property_id)];
  if (q) {                                                   // C6: a save of this Wohnung on its way (e.g. a Jahresabrechnung
    if (btn) btn.disabled = true;                            // correction): the letter and result are made from the record as
    await q.catch(() => {});                                 // stored after it, with the settings read here (was: from the copy
    const now = SR.rows.find(r => r.id === rec.id);          // before it — the old amount was sent, the record kept the new costs)
    if (now && now !== rec) { now.tenants = rec.tenants; rec = now; }
  }
  const gvKeep = _srIsGew(c) && !(rec.keys && rec.keys.gv !== undefined);   // Gewerbe: the first letter out keeps its Verwaltung choice
  if (gvKeep && !SR.lettersRead) {                           // its choice needs the archive: not read → nothing is sent; read again, then drawn
    stSay('Could not save — ' + (SR.lettersErr || 'nk_letters')); if (btn) btn.disabled = false;
    _srReadLetters().then(ok => { if (ok && typeof ST !== 'undefined' && ST.tab === 'rentals') stRenderRentals(); });
    return;
  }
  _srGewMark(c, rec);
  if (gvKeep && _srGewDrawnOff(c, rec)) { if (btn) btn.disabled = false; return; }   // the screen first shows what goes out
  if (gvKeep) rec.keys = Object.assign({}, rec.keys, { gv: rec._gv });
  // K1 (R5): the first letter out keeps how Heizkosten / Warmwasser are split (the other tenants' letters follow it)
  const hzKeep = !(rec.keys && rec.keys.hz !== undefined) && (rec.positions || []).some(_srHeat);
  if (hzKeep) rec.keys = Object.assign({}, rec.keys, { hz: rec._hz });
  ts.k1 = true;                                              // this letter goes out with the K1 rules (_srOldCalc)
  const x = _srCalc(c, it, rec);
  if (x.missing) { stSay('Please enter all amounts first'); return; }
  // K2 (38): the figures of this letter, saved with the settings below — the sent line keeps showing them (_srAsSent)
  ts.as_sent = { at: new Date().toISOString(), sum: x.sum, vz: x.vz, src: _srVzSrc(x), lines: x.lines.map(ln => _srLnTxt(x, ln).concat([ln.amt])) };
  const l = _srLine(c, it), r = it.r, t = x.t;
  const amount = Math.abs(x.saldo), dir = x.saldo > 0 ? 1 : x.saldo < 0 ? -1 : 0;
  // B20: with a Kaution-Einbehalt the result is settled with the Kaution (Nachzahlung, Guthaben or 0 €) and Controlling
  // gets the NK result itself — the part taken from the Kaution is NK income too (was: only the rest the tenant transfers)
  // K1: else always by bank transfer (no 'with the rent', no 'via Kaution' without a part held back)
  const via = _srViaOf(x);
  const amountRec = amount;
  const date = _srLetterDate(ts);
  const unit = (it.e && it.e.unit_name) || (x.apt && x.apt.name) || null;
  if (btn) btn.disabled = true;
  if (!q) clearTimeout(_srTsTimer);                          // C6: after a wait (above) the setting waiting to be saved can be
  try { await srSaveRow(rec, null, ['tenants'].concat(gvKeep ? ['keys.gv'] : [], hzKeep ? ['keys.hz'] : [])); }   // another tenant's: it is still saved
  catch (err) {                                              // Gewerbe: the Verwaltung this letter bills must be kept with the record
    if ((gvKeep && rec._gv) || (hzKeep && rec._hz)) {        // the choice was not stored: not kept in memory either (also on a newer copy)
      for (const r of [rec, SR.rows.find(z => z.id === rec.id)]) for (const k of ['gv', 'hz']) if (r && r.keys && r.keys[k] !== undefined && (k === 'gv' ? gvKeep : hzKeep)) { r.keys = Object.assign({}, r.keys); delete r.keys[k]; }
      stSay('Could not save — ' + (err.message || err)); if (btn) btn.disabled = false; return; }
  }
  const resRow = { property_id: c.p.id, kind: 'nk_tenant', year: Number(r.covers_year), period_from: _srD(r.period_from) || null, period_to: _srD(r.period_to) || null,
                   app: 'rentals', tenant_id: r.tenant_id || null, unit_label: unit, tenant_name: _srTName(t) || null,
                   direction: dir, amount: cxR(amountRec), result_date: date, due_date: dir ? _srAdd(date, _srNum(ts.days) ?? 30) : null,
                   settle_via: via, status: 'fertig', source: 'settlements_app' };
  const before = { status: r.status || 'offen', amount: r.amount ?? null, direction: r.direction ?? null, settled_via: r.settled_via ?? null, result_id: r.result_id ?? null };
  let row;
  try { row = await _stUpsertSettlement(l, { status: 'verschickt', amount: cxR(amountRec), direction: dir, settled_via: via }); }
  catch (err) { stSay(_stSqlMissing(err) ? 'Please run the Settlements SQL in Supabase first' : 'Could not save — ' + (err.message || err)); if (btn) btn.disabled = false; return; }
  try {
    const saved = await _stWriteResult(null, resRow);
    await _ctlSupa.from('ctrl_settlements').update({ result_id: saved.id }).eq('id', row.id);
    row.result_id = saved.id;
  } catch (err) {
    await _ctlSupa.from('ctrl_settlements').update(before).eq('id', row.id);
    Object.assign(row, before);
    stSay('Could not save — ' + (err.message || err));
    _srBusy.delete(key); if (btn) btn.disabled = false; ctlSettlementInvalidate();
    if (_srShowsTen(c.ck, it.r.id)) SR.modal.tid = String(row.id);   // C6: the line is stored now — its pop-up stays on it (was: 'Not found')
    stRenderRentals(); return;
  }
  ctlSettlementInvalidate();
  const unkept = await _srArchive(c, it, rec, ts, x, dir, cxR(amountRec));
  if (!SR.modal || SR.modal.view !== 'tenant' || _srShowsTen(c.ck, it.r.id, row.id)) {   // C6: not over another tenant's pop-up opened meanwhile
    SR.sel = { kind: 'ten', ck: c.ck, tid: String(row.id) };
    if (SR.modal && SR.modal.view === 'tenant') SR.modal.tid = String(row.id);
    SR.briefOpen = false;
  }
  stSay(unkept || 'Marked sent');
  _srBusy.delete(key);
  stRenderRentals();
}


const _srViaText = { zahlung: 'per bank transfer', miete: 'with the rent', kaution: 'with the Kaution' };
/* ══════════════════════════════════════════════════════════════
   UI (build 4) — Rentals tab = TRACKER · NK-Abrechnung = MODAL
   Tracker: every Rentals Wohnung for the chosen year (purchase order),
            Hausgeld line + one line per tenant · Sent tick · Settled · PDF.
   Modal:   one Wohnung — ① Jahresabrechnung (dates, cost table umlagefähig /
            nicht umlagefähig, WEG result + check) · ② NK per tenant.
            Tenant view (calculation, letter, PDF, Mark sent, Skip) and a
            Settle line (Soll once · what really moved · Settled; 0 € = kept, still done).
   Everything stays editable; nothing is final.
   ══════════════════════════════════════════════════════════════ */

let _srCards = {};                                    // ck → card of the shown year
const _srWide = () => window.innerWidth >= 1000;

/* ── Year model: every active Rentals property, the period that ENDS in year Y (same rule as Controlling) ── */
function _srPeriodFor(p, Y) {
  const per = ctlPeriodEndingIn(p, Y);
  return { from: per.from, to: per.to, frist: per.frist, label: _srPerLabel(per.from, per.to) };
}
function _srItemsFor(p, per) {
  const stored = window._src.settle || [];
  const cy = Number(per.to.slice(0, 4)), first = per.from, last = per.to;
  const exp = [{ property_id: p.id, tenant_id: null, kind: 'weg_hausgeld', covers_year: cy, period_from: first, period_to: last, note: null, unit_name: '', unit_order: -1 }];
  ctlUnitsFor(p.id).forEach((u, ui) => {                // same rules as ctlExpectedSettlements, for any period
    if (_cxIsParking(u)) return;
    const link = ctlUnitLink(u, p);
    if (link && link.type === 'rentals_parking') return;
    const meta = { unit_name: u.name, unit_order: ui };
    if (!link) { exp.push({ property_id: p.id, tenant_id: null, kind: 'nk_tenant', covers_year: cy, period_from: first, period_to: last, note: u.name, ...meta }); return; }
    const all = _cxTenancies(link), memo = new Map();
    for (const w of all) {
      if (!w.from || w.from > last || w.to < first) continue;
      const from = w.from > first ? w.from : first, to = w.to < last ? w.to : last;
      let spanFrom = from, mode = null;
      for (let d = from; d <= to; d = _cxAddDays(d, 1)) {
        const md = _cxRentDay(link, w, u, Number(d.slice(0, 4)), Number(d.slice(5, 7)), d, all, memo).mode;
        if (mode === null) mode = md;
        if (md !== mode) {
          exp.push({ property_id: p.id, tenant_id: w.id, app: _cxApp(link), kind: 'nk_tenant', covers_year: cy, period_from: spanFrom, period_to: _cxAddDays(d, -1), note: mode === 'pauschal' ? 'Pauschal' : null, ...meta });
          spanFrom = d; mode = md;
        }
      }
      exp.push({ property_id: p.id, tenant_id: w.id, app: _cxApp(link), kind: 'nk_tenant', covers_year: cy, period_from: spanFrom, period_to: to, note: mode === 'pauschal' ? 'Pauschal' : null, ...meta });
    }
  });
  const used = new Set(), items = []; let weg = null;
  for (const e of exp) {
    const r = stored.find(x => !used.has(x.id) && !ctlSettlementIsLeer(x) && ctlSettlementSame(x, e));
    if (r) used.add(r.id);
    const it = { type: 'row', r: r || _cxSetVirtual(e), virtual: !r, e, order: e.unit_order, from: _cxD(e.period_from) };
    if (e.kind === 'weg_hausgeld') weg = it; else items.push(it);
  }
  items.sort((a, b) => (a.order - b.order) || String(a.from).localeCompare(String(b.from)));
  return { items, weg };
}
function _srYearModel(Y) {
  const props = (window._ctrl.properties || []).filter(p => p.active && p.id !== CASA_PROP_ID).sort(stPropOrder);
  return props.map(p => {
    const per = _srPeriodFor(p, Y);
    const since = _srBought(p);
    const apt = ctlPropLinks(p).apt || null;
    const verw = apt ? (window._src.verw || []).find(v => String(v.apartment_id) === String(apt.id)) || null : null;
    const c = { ck: _srCk(p.id, per.from), p, per, year: Y, apt, verw, items: [], weg: null, before: false, running: per.to >= cxToday() };
    if (since && per.to < since) { c.before = true; return c; }
    const x = _srItemsFor(p, per); c.items = x.items; c.weg = x.weg;
    // K1 (rentals-flow-1): an own Abrechnung period ("This Abrechnung from/to") — a tenant who lived there only outside it
    // has nothing to settle: no line (was: an open line, 'Zeitraum 01.09.2025 – 31.08.2025'). A line already sent / settled stays.
    const own = _srPer(c, _srRec(p, per));
    if (own.custom) c.items = c.items.filter(it => !it.r.tenant_id || (_srD(it.r.period_to) >= own.from && _srD(it.r.period_from) <= own.to) ||
      ['verschickt', 'bezahlt', 'erledigt', 'nicht durchgeführt'].includes(it.r.status) || !!_srLine(c, it).state.res);
    _srGewMark(c, _srRec(p, per));                          // Gewerbe: its Verwaltung in the NK (_srGewSent)
    return c;
  });
}
/* Hausgeld you paid in the period (Soll per Rentals, months after the purchase) — for the WEG check
   K1: the months of this Abrechnung's own period (rec: the record or the draft; else the stored record) */
const _srPerOf = (c, rec) => _srPer(c, rec === undefined ? _srRec(c.p, c.per) : rec);
function _srHausgeldPaid(c, rec) {
  let sum = 0;
  const since = _srBought(c.p), per = _srPerOf(c, rec);
  for (let d = per.from; d <= per.to; d = _srAdd(_srLastOfMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7))), 1)) {
    const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
    if (since && _srLastOfMonth(y, m) < since) continue;
    try { const r = ctlCostRows(c.p, y, m).rows.find(x => x.key === 'hausgeld'); if (r) sum += Number(r.soll) || 0; } catch (e) {}
  }
  return cxR(sum);
}
/* #11: Hausgeld actually paid (Ist) in Controlling for the same months as the Soll — shown as a hint only */
function _srHausgeldIst(c, rec) {
  let sum = 0, need = 0, got = 0;
  const since = _srBought(c.p), rows = (SR.hgIst || []).filter(x => String(x.property_id) === String(c.p.id)), per = _srPerOf(c, rec);
  for (let d = per.from; d <= per.to; d = _srAdd(_srLastOfMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7))), 1)) {
    const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
    if (since && _srLastOfMonth(y, m) < since) continue;
    need++;
    const hit = rows.filter(x => Number(x.year) === y && Number(x.month) === m && x.hausgeld !== null && x.hausgeld !== undefined && x.hausgeld !== '');
    if (hit.length) { got++; hit.forEach(x => { sum += Number(x.hausgeld) || 0; }); }
  }
  return { sum: cxR(sum), need, got };
}
function _srIstHint(c, soll, rec) {
  const I = _srHausgeldIst(c, rec);
  if (!I.got) return '';                                              // nothing entered in Controlling for these months
  const line = t => '<p class="mx-ok is-info"><i class="ti ti-info-circle" aria-hidden="true"></i> Controlling (Ist): ' + stEur(I.sum) + ' paid · ' + t + '</p>';
  if (I.got < I.need) return line(I.got + ' of ' + I.need + ' months entered');
  const diff = cxR(I.sum - (Number(soll) || 0));
  return Math.abs(diff) < 0.01 ? '' : line(stEur(Math.abs(diff)) + (diff < 0 ? ' less' : ' more') + ' than Soll');
}

/* ── One tenant line: what it is, what to show ── */
function _srTenInfo(c, it, rec, sumOk) {
  const r = it.r, l = _srLine(c, it), st = l.state;
  const kind = r.note === 'Pauschal' ? 'pausch' : r.tenant_id ? 'ten' : 'unlinked';
  const t = kind !== 'unlinked' ? _srTenantOf(r) : null;
  const x = kind === 'ten' && rec && sumOk ? _srCalc(c, it, rec) : null;
  const skipped = r.status === 'nicht durchgeführt';
  const ts = (rec && rec.tenants && rec.tenants[String(r.tenant_id)]) || {};
  let k;                                                              // open · sent · settled · waiting · none
  if (kind !== 'ten') k = skipped ? 'settled' : 'none';
  else if (skipped) k = 'settled';
  else if (st.res) k = st.k === 'erledigt' ? 'settled' : 'sent';
  else if (x && !x.missing) k = 'open';
  else k = 'waiting';
  return { it, r, l, st, kind, t, x, k, skipped, ts, name: kind === 'ten' ? (_srJoin(_srTNames(t)) || 'Tenant') : (_srTName(t) || r.note || 'Unit') };
}
const _srMoneyTxt = (dir, amount, weg) => !dir || !amount ? 'balanced'
  : (weg ? (dir > 0 ? 'Guthaben from WEG ' : 'Nachzahlung to WEG ') : (dir > 0 ? 'Nachzahlung ' : 'Guthaben ')) + stEur(amount);
function _srSettledTxt(ti, weg, noDay) {
  const st = ti.st;
  if (ti.skipped) return 'skipped' + (ti.ts.settle_note ? ' · ' + ti.ts.settle_note : '');
  if (!st.res) return '';
  const kt = !weg ? _srKauOf({ st, it: ti.it }) : null;
  if (kt && (st.booking || !st.res.amount || !st.res.dir)) {     // K1: the part of the Kaution kept · what really moved by bank
    // the transfer comes back from the booking exactly (held part ± transfer, its sign kept); the other way round than the
    // letter named (e.g. typed as the Ist in Controlling) → said so: 'paid back 150,00 € (instead of receiving 150,00 €)'
    const B = st.booking ? _cxAbrDir(st.booking) * (Number(st.booking.amount) || 0) : 0, tr = _srKauT(kt, st.booking), exp = kt.T;
    const kept = cxR(Math.max(0, Math.min(kt.E, B))), when = _srD(st.booking ? st.booking.invoice_date : ti.r.paid_date);
    const way = Math.abs(tr) >= 0.005 ? tr : exp, turned = Math.abs(tr) >= 0.005 && Math.abs(exp) >= 0.005 && (tr > 0) !== (exp > 0);
    const moved = Math.abs(tr) >= 0.005 || Math.abs(exp) >= 0.005 ? (way > 0 ? 'received ' : 'paid back ') + stEur(Math.abs(tr)) +
      (Math.abs(tr - exp) >= 0.005 ? ' (instead of ' + (turned ? (exp > 0 ? 'receiving ' : 'paying back ') : '') + stEur(Math.abs(exp)) + ')' : '') : '';
    return [kept > 0.004 ? 'kept ' + stEur(kept) + ' of the Kaution' : '', moved, when && !noDay ? stDM(when) : ''].filter(Boolean).join(' · ');
  }
  if (st.booking && Number(st.booking.amount) < 0.005) return (weg ? 'nothing moved' : st.res.dir > 0 ? 'let go ' + stEur(st.res.amount) : 'kept ' + stEur(st.res.amount)) + (noDay ? '' : ' · ' + stDM(st.booking.invoice_date));
  if (st.booking) {
    const verb = weg ? (st.res.dir > 0 ? 'received ' : 'paid ') : (st.res.dir > 0 ? 'paid you ' : 'returned ');
    const diff = Math.abs(Number(st.booking.amount) - st.res.amount) >= 0.005 ? ' (instead of ' + stEur(st.res.amount) + ')' : '';
    return verb + stEur(st.booking.amount) + (noDay ? '' : ' · ' + stDM(st.booking.invoice_date)) + diff;
  }
  if (st.k !== 'erledigt' && st.confirm) return (st.res.via === 'miete' ? 'with the rent' : st.res.via === 'hausgeld' ? 'with the Hausgeld' : 'via Kaution') + ' · confirm';
  if ((!st.res.amount || !st.res.dir) && (st.res.via === 'kaution' || st.res.via === 'miete')) return 'balanced';   // P10: not 'returned 0,00 € via Kaution'
  if (st.res.via === 'kaution') return (weg ? '' : st.res.dir > 0 ? 'paid you ' : 'returned ') + stEur(st.res.amount) + ' via Kaution';
  if (st.res.via === 'miete') return (st.res.dir > 0 ? 'paid you ' : 'returned ') + stEur(st.res.amount) + ' with the rent';
  if (st.res.via === 'hausgeld') return 'settled with the Hausgeld';
  if (!st.res.amount || !st.res.dir) return 'balanced';
  return '';
}
function _srCardInfo4(c) {
  const rec = _srGewMark(c, _srRec(c.p, c.per)), sum = _srRecSummary(rec, c.apt);
  if (c.before) return { c, rec, sum, rows: [], hv: null, k: 'before' };
  const hv = _srHvState(c, rec, sum);
  const sumOk = sum.ok && _srJaDone(rec, sum);
  const rows = c.items.map(it => _srTenInfo(c, it, rec, sumOk));
  const hvDone = hv.k === 'fertig';
  const open = !hvDone || rows.some(r => r.k === 'open' || r.k === 'sent' || r.k === 'waiting');
  return { c, rec, sum, rows, hv, k: open ? 'open' : 'settled', onYou: _srOnYou(c, rec, sumOk) };
}

/* K1: the Rentals Grundsteuer of a quarter due in month m (Apartments › Verwaltung, as Controlling's cost rows) — 0 when none */
function _srGsDue(c, m) {
  const months = Array.isArray(c.p.grundsteuer_months) && c.p.grundsteuer_months.length ? c.p.grundsteuer_months.map(Number) : _CX_Q;
  if (!months.includes(m)) return 0;
  const q = c.apt ? (c.verw ? _srNum(c.verw.grundsteuer_mtl) : null) : _srNum(c.p.def_grundsteuer);
  return q ? cxR(q) : 0;
}
/* WEG result of a complete Jahresabrechnung → tracker (no "edit → Done" after an import);
   money already booked in Controlling with the same amount → linked instead of booked twice */
/* Nov 2026 · what comes into "NK only" by itself (you can untick each):
   Grundsteuer — booked in Controlling for the months of the NK period, else the Rentals amount per quarter due then;
   every one-off of the apartment marked "Show in Settlements" (Controlling › One-off, also from Maintenance) dated in the period */
function _srAutoNkItems(c, zero, rec) {
  const out = [], since = _srBought(c.p), per = _srPerOf(c, rec);       // K1: the months of this Abrechnung's own period
  let gs = 0, nBk = 0, nSoll = 0;
  const ist = (SR.hgIst || []).filter(x => String(x.property_id) === String(c.p.id));
  for (let d = per.from; d <= per.to; d = _srAdd(_srLastOfMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7))), 1)) {
    const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
    if (since && _srLastOfMonth(y, m) < since) {
      // K1: year of purchase — the NK covers the whole year (its Vorauszahlungen too), so a quarter due before the
      // purchase counts with the Rentals amount: the tenant pays the yearly Grundsteuer for exactly his days
      // (was: only the quarters after the purchase, split over all 365 days — too little for every tenant)
      const q = _srGsDue(c, m); if (q) { gs += q; nSoll++; }
      continue;
    }
    const hit = ist.filter(x => Number(x.year) === y && Number(x.month) === m && x.grundsteuer !== null && x.grundsteuer !== undefined && x.grundsteuer !== '');
    if (hit.length) { nBk++; hit.forEach(x => { gs += Number(x.grundsteuer) || 0; }); continue; }
    try { const r = ctlCostRows(c.p, y, m).rows.find(x => x.key === 'grundsteuer'); if (r && Number(r.soll)) { gs += Number(r.soll); nSoll++; } } catch (e) {}
  }
  if (gs > 0.004) out.push({ auto: 'gs', kind: 'grundsteuer', u: true, label: 'Grundsteuer', amount: cxR(gs),
    src: nBk && nSoll ? 'booked in Controlling + from Rentals' : nBk ? 'booked in Controlling' : 'from Rentals · ' + nSoll + (nSoll === 1 ? ' quarter' : ' quarters') });
  // Nov 2026 · a Maintenance return is never an NK line of its own: its receipt counts at the net price (receipt −
  // its counted returns, settlements-returns.js) — also when only the receipt is marked for the NK
  // a receipt returned in full is in no line — into `zero` when asked (your screen lists it with its returns' switches)
  const z0 = [], mine = o => {
    const d = _srD(o.invoice_date);
    return !(Number(o.property_id) !== Number(c.p.id) || !o.nk_umlage || !d || d < per.from || d > per.to || (since && d < since)
      || ['NK-Abrechnung', 'Hausgeldabrechnung', 'Kaufnebenkosten'].includes(o.kind));
  };
  for (const o of (typeof stRetNetLines === 'function' ? stRetNetLines(SR.nkOt || [], z0) : (SR.nkOt || []))) {
    if (!mine(o)) continue;
    const d = _srD(o.invoice_date);
    // Dec 2026 · a receipt named exactly like a cost of the list ('Heizkosten', 'Warmwasser' …) counts as that cost from the
    // moment it comes in — in the window, the pop-up and the letter (was: as Sonstige by days until any save in the window
    // mapped the name, so the letter depended on a save you never saw, and the list and the pop-up could differ). Only
    // while no letter of this NK is out (the sync stops then), so all its letters use the same split.
    const lab = o.item || o.company || 'Cost', nm = _srByName(lab);
    out.push({ auto: 'ot:' + o.id, kind: nm ? nm.k : 'sonst', u: nm ? nm.u : true, label: nm ? nm.l : lab, amount: cxR((Number(o.direction) === 1 ? -1 : 1) * (Number(o.amount) || 0)),
               src: 'marked for the NK · ' + stDe(d) });
  }
  if (Array.isArray(zero)) z0.filter(mine).forEach(o => zero.push(o));
  return out;
}
/* Nov 2026 · a return switched while this NK is not saved yet (the sync skips a draft you are typing in): its
   receipt's amount follows in the draft, which then saves by itself */
function _srRetPatchDraft() {
  const d = SR.draft, c = d && _srCards[d._ck]; if (!c) return;
  try { if ((_srCardInfo4(c).rows || []).some(r => r.kind === 'ten' && r.st && r.st.res)) return; } catch (e) { return; }   // a letter went out
  const want = _srAutoNkItems(c, null, d).filter(w => /^ot:/.test(String(w.auto)));
  d.positions = (d.positions || []).filter(p => !/^ot:/.test(String(p.auto || '')) || want.some(w => w.auto === p.auto))
    .map(p => { const w = /^ot:/.test(String(p.auto || '')) && want.find(x => x.auto === p.auto); return w ? Object.assign({}, p, { kind: w.kind, u: w.u, label: w.label, amount: w.amount, src: w.src }) : p; });
  for (const w of want) if (!d.positions.some(p => p.auto === w.auto)) d.positions.push({ id: _srUid(), kind: w.kind, origin: 'nk', u: w.u, auto: w.auto, label: w.label, amount: w.amount, src: w.src, key: 'direkt' });
  _srAutoQueue();
}
let _srNkAutoBusy = false;
function _srNkAutoSync(infos) {
  if (_srNkAutoBusy) return;
  if (typeof ST_RET !== 'undefined' && ST_RET.error) return;                                 // Nov 2026: returns not loaded → nothing is saved (a receipt would come in at gross)
  const jobs = [];
  for (const i of infos) {
    const c = i.c, rec = i.rec;
    if (c.before || !rec || !rec.id) continue;
    if ((i.rows || []).some(r => r.kind === 'ten' && r.st && r.st.res) || _srLetterOut(c)) continue;   // a letter went out: the NK stays as it was sent
    if (SR.draft && SR.draft._ck === c.ck && SR.dirty) continue;                             // you are typing in it right now
    const next = _srNkAutoNext(c, rec); if (!next) continue;
    jobs.push(async () => {                                     // C6: when it runs (the jobs go one Wohnung after the other) —
      const k = String(rec.property_id);                         // after a save of this Wohnung on its way, from the record as
      while (SR._wq && SR._wq[k]) await SR._wq[k].catch(() => {});   // it is stored by then (was: the copy read when the tab
      if (SR.draft && SR.draft._ck === c.ck && SR.dirty) return;     // opened was written over a correction saved meanwhile)
      // Dec 2026: a letter of this Wohnung sent (or being sent) while the job waited → the NK stays as it went out (a
      // receipt's type would else change between its letters)
      if ([..._srBusy.keys()].some(x => String(x).startsWith(c.ck + '|')) || _srLetterOut(c)) return;
      try { if ((_srCardInfo4(c).rows || []).some(r => r.kind === 'ten' && r.st && r.st.res)) return; } catch (e) { return; }
      const cur = SR.rows.find(x => x.id === rec.id) || rec, nx = _srNkAutoNext(c, cur); if (!nx) return;
      cur.positions = nx; await srSaveRow(cur); if (SR.draft && SR.draft._ck === c.ck && !SR.dirty) SR.draft = null;
    });
  }
  if (!jobs.length) return;
  _srNkAutoBusy = true;
  (async () => {
    for (const j of jobs) { try { await j(); } catch (e) { console.warn('[settlements] NK auto', e); } }
    _srNkAutoBusy = false; stRenderRentals();
  })();
}
/* The positions with the NK auto items (Grundsteuer, costs marked for the NK) brought up to date · null = nothing to change */
function _srNkAutoNext(c, rec) {
  const pos = rec.positions || [], want = _srAutoNkItems(c, null, rec);
  const manualGs = pos.some(p => !p.auto && p.kind === 'grundsteuer' && _srIsNkOnly(p));
  const list = want.filter(w => !(w.auto === 'gs' && manualGs));
  const next = pos.filter(p => !p.auto || list.some(w => w.auto === p.auto)).map(p => {
    if (!p.auto) return p;
    const w = list.find(x => x.auto === p.auto);
    return Object.assign({}, p, { kind: w.kind, u: w.u, label: w.label, amount: w.amount, src: w.src });   // Dec 2026: + its type (a receipt renamed)
  });
  for (const w of list) if (!pos.some(p => p.auto === w.auto)) next.push({ id: _srUid(), kind: w.kind, origin: 'nk', u: w.u, auto: w.auto, label: w.label, amount: w.amount, src: w.src, key: 'direkt' });
  const sig = x => JSON.stringify((x || []).filter(p => p.auto).map(p => [p.auto, p.kind, p.u !== false, p.label, p.amount, p.src, p.nk !== false]));
  return sig(next) === sig(pos) ? null : next;
}
function _srWegSync(infos) {
  SR._wegSync = SR._wegSync || {};
  const jobs = [];
  for (const i of infos) {
    const c = i.c, rec = i.rec, ck = c.ck, mark = SR._wegSync[ck];
    if (mark === 'ok' || c.before || !c.weg || !rec || !_srJaDone(rec, i.sum)) continue;
    if (rec.weg_direction === null || rec.weg_direction === undefined) continue;
    const st = i.hv && i.hv.wegSt;
    if (!st || !st.res) { if (mark !== 'w') { SR._wegSync[ck] = 'w'; jobs.push(() => _srWriteWeg(c, rec)); } continue; }
    SR._wegSync[ck] = 'ok';
    if (st.booking || st.stale || st.k === 'erledigt' || !st.res.amount || !st.res.dir) continue;   // K2: stale → the money step turns or links it
    const b = _srFindBooking(c, st.res, rec);
    if (b) jobs.push(() => _srLinkBooking(b, st.res));
  }
  if (!jobs.length) return;
  (async () => {
    for (const j of jobs) { try { await j(); } catch (e) { console.warn('[settlements] WEG sync', e); } }
    ctlSettlementInvalidate(); stRenderRentals();
  })();
}
function _srFindBooking(c, res, rec) {
  const from = _srD(rec.hv_date) || c.per.to;
  const all = (window._ctrl.one_time || []).concat(window._src.abrPay || []);
  return all.find(o => Number(o.property_id) === Number(c.p.id) && Math.abs(Math.abs(Number(o.amount)) - res.amount) < 0.005 &&
    _srD(o.invoice_date) >= from && !/^abr:/.test(String(o.source_ref || '')) &&
    !_stIsKauLine(o) &&                                      // CARD-2: a damage line kept from a Kaution is no Hausgeld payment
    _stBLOff(o) !== 'abr:' + res.id &&                       // C3: an entry you unlinked from this result stays unlinked
    (o.direction === undefined || o.direction === null || Number(o.direction) === res.dir)) || null;
}
async function _srLinkBooking(b, res) {
  const f = { source_ref: 'abr:' + res.id, kind: 'Hausgeldabrechnung', before_link: _stBeforeLink(b) };   // #12: remember your type
  let d;
  try { d = await _stUpdOT(b.id, f); }
  catch (e) {                                  // #1 (CONTROLLING-C2.sql): booked meanwhile → that booking is the payment, yours stays as it is
    if (!ctlIsDupErr(e)) throw e;
    if (!(await ctlAbrExisting(f.source_ref))) throw e;
    return;
  }
  const row = d || Object.assign({}, b, f);
  window._src.abrPay = (window._src.abrPay || []).filter(o => o.id !== b.id).concat([row]);
  const k = (window._ctrl.one_time || []).findIndex(o => o.id === b.id); if (k >= 0) window._ctrl.one_time[k] = row;
}

/* ── Tracker ── */
function stRenderRentals() {
  const el = document.getElementById('tab-rentals'); if (!el) return;
  if (!SR.loaded) {
    cxPaint(el, '<div class="st-page"><p class="cx-empty">Loading …</p></div>');
    srLoadRows().then(() => { if (ST.tab === 'rentals') stRenderRentals(); });   // B18: also when a load is already running
    return;
  }
  const ty = Number(cxToday().slice(0, 4));
  if (!SR.year) SR.year = ty - 1;
  let infos;
  try { infos = _srYearModel(SR.year).filter(c => !c.before).map(_srCardInfo4); }   // a Wohnung appears from its purchase date (Properties) on
  catch (e) { console.error('[settlements] rentals', e); cxPaint(el, '<div class="st-page"><p class="cx-empty">Could not calculate the settlements.</p><p class="st-muted">' + stEsc(e.message || e) + '</p></div>'); return; }
  _srCards = {}; infos.forEach(i => { _srCards[i.c.ck] = i.c; });
  _srWegSync(infos);
  _srNkAutoSync(infos);                                       // Nov 2026: Grundsteuer + costs marked for the NK come in by themselves

  // numbers for the year
  const live = infos.filter(i => i.k !== 'before');
  const hvIn = live.filter(i => i.hv && i.hv.received).length;
  const hvOver = live.filter(i => i.hv && i.hv.k === 'ueberfaellig' && i.hv.over).length, hvSoon = live.filter(i => i.hv && i.hv.k === 'ueberfaellig' && !i.hv.over).length;   // K2 (48)
  const hvExp = live.filter(i => i.hv && i.hv.k === 'erwartet').length;
  let nOpen = 0, nSent = 0, nSet = 0, nWait = 0; const owe = { toWeg: 0, fromWeg: 0, toTen: 0, fromTen: 0 };
  const S = srSummary(infos);                                   // one net amount per tile (shared with the Dashboard)
  for (const i of live) {
    for (const r of i.rows) {
      if (r.kind !== 'ten') continue;
      if (r.k === 'open') nOpen++; else if (r.k === 'sent') nSent++; else if (r.k === 'settled') nSet++; else if (r.k === 'waiting') nWait++;
    }
  }
  const nO = infos.filter(i => i.k === 'open').length, nS = infos.filter(i => i.k === 'settled').length;
  const shown = SR.filter === 'open' ? infos.filter(i => i.k === 'open') : SR.filter === 'settled' ? infos.filter(i => i.k === 'settled') : infos;
  const chip = (k, label, n) => '<button class="st-chip' + (SR.filter === k ? ' is-on' : '') + '" data-sr="filter" data-k="' + k + '" aria-pressed="' + (SR.filter === k) + '">' + label + (n !== undefined ? '<span class="st-chip__n">' + n + '</span>' : '') + '</button>';
  void owe;
  const sqlNote = SR.missing ? '<div class="st-soon"><i class="ti ti-database" aria-hidden="true"></i><div><strong>Run the SQL once</strong><span>The table nk_abrechnung_rentals is missing. Run SETTLEMENTS-RENTALS.sql in Supabase, then reload.</span></div></div>' : '';

  // ── overview (phase 5 design: one card per Wohnung, plain words, next steps) ──
  const minY = _srMinYear();
  const nLive = live.length;
  const yearNav = '<div class="sc-yr">' +
    '<button class="cx-arw" data-sr="year" data-d="-1" aria-label="Previous year"' + (SR.year <= minY ? ' disabled' : '') + '><i class="ti ti-chevron-left" aria-hidden="true"></i></button>' +
    '<div class="sc-yr__t"><div class="sc-yr__m">' + SR.year + '</div><div class="sc-yr__s">' + nLive + (nLive === 1 ? ' apartment' : ' apartments') + ' · periods ending in ' + SR.year + '</div></div>' +
    '<button class="cx-arw" data-sr="year" data-d="1" aria-label="Next year"' + (SR.year >= ty ? ' disabled' : '') + '><i class="ti ti-chevron-right" aria-hidden="true"></i></button></div>';
  const prog = stProgress({ done: nSet, sent: nSent, total: nOpen + nSent + nSet + nWait, open: nOpen,
    first: hvIn + ' of ' + nLive + ' Jahresabrechnungen in' + (hvOver ? ' · <b class="rk-red">' + hvOver + ' overdue</b>' : '') + (hvSoon ? ' · <b class="rk-red">' + hvSoon + ' Frist soon</b>' : '') });
  // Nov 2026 · Hausgeld first, then Tenants (as in Casa Castel) · the "x of y in" count is in the ring
  const money = '<div class="st-money">' +
    stTile('Jahresabrechnungen', 'receipt', S.hg, '', 'data-sr="sumHg"') +
    stTile('NK-Abrechnungen', 'users', S.ten, S.wait ? 'waiting for the Jahresabrechnungen' : S.nIn + (S.nIn === 1 ? ' pays you' : ' pay you') + ' · ' + S.nOut + (S.nOut === 1 ? ' gets back' : ' get back'), 'data-sr="sumTen"') + '</div>';
  const next = _srNextSteps(live);
  const wide = SR.modal && (SR.modal.view === 'hv' || SR.modal.view === 'nk' || !SR.modal.view);
  cxPaint(el, '<div class="st-page sc-page sr5-page">' + yearNav + sqlNote + prog + money + next +
    '<div class="st-filter" role="group" aria-label="Filter">' + chip('all', 'All') + chip('open', 'To do', nO) + chip('settled', 'Done', nS) + '</div>' +
    stSec('Apartments', nLive) +
    (shown.length ? shown.map(_srCard5).join('') : '<p class="cx-empty" style="padding:20px">Nothing in this filter.</p>') +
  '</div>' +
  (SR.modal ? '<div class="srm" id="srModal"><div class="srm__bg" data-sr="close"></div><div class="srm__win' + (wide ? ' is-wide' : '') + '" id="srPanel" role="dialog" aria-label="NK-Abrechnung">' + _srModalHtml() + '</div></div>' : ''));   // B18: only what changed
  document.body.classList.toggle('st-panel-open', !!SR.modal);
}

/* ── Phase 5 · overview helpers ── */
/* Purchase date of a Wohnung: Properties › Purchase date (the only source) */
function _srIsoAny(v) {
  const s = String(v || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[0];
  if ((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  if ((m = s.match(/^(\d{4})$/))) return m[1] + '-01-01';
  return '';
}
function _srBought(p) {
  const loan = p ? ctlPropLinks(p).loan : null;
  return loan ? _srIsoAny(loan.kaufdatum) : '';
}
function _srMinYear() {                                   // the year switch goes back to the first purchase (Properties)
  const ty = Number(cxToday().slice(0, 4));
  const props = (window._ctrl.properties || []).filter(p => p.active && p.id !== CASA_PROP_ID);
  const ys = props.map(p => Number(_srBought(p).slice(0, 4))).filter(Boolean);
  return ys.length ? Math.min(...ys, ty - 1) : ty - 4;
}
const _srInit = name => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
function _srNextSteps(live) {
  // Nov 2026 · Needs you only shows what the apartment cards don't: the confirmations. Overdue / enter costs / WEG result /
  // money not paid show on each card's Jahresabrechnung row (and in "To do"); the letters start from the Tenants tile.
  const steps = [];
  // settled with the rent / via Kaution / with the Hausgeld: waiting for your Confirm
  for (const i of live) {
    for (const r of i.rows) if (r.kind === 'ten' && r.k === 'sent' && r.st.confirm) steps.push({ o: 5, ic: 'check', t: 'Settled ' + (r.st.res.via === 'miete' ? 'with the rent' : 'via Kaution') + '?',
      s: i.c.p.name + ' · ' + r.name + ' · ' + stEur(r.st.res.amount),
      btn: '<button class="sc-go" data-sr="settle" data-k="' + stEsc(i.c.ck) + '" data-id="' + stEsc(String(r.it.r.id)) + '">Confirm</button>' });
    const w = i.hv && i.hv.wegSt;
    if (w && w.k === 'verschickt' && w.confirm) steps.push({ o: 5, ic: 'check', t: 'Settled with the Hausgeld?', s: i.c.p.name + ' · WEG ' + stEur(w.res.amount),
      btn: '<button class="sc-go" data-sr="settle" data-k="' + stEsc(i.c.ck) + '" data-w="1">Confirm</button>' });
  }
  if (!steps.length) return '';
  steps.sort((a, b) => a.o - b.o);
  return stNeeds(steps.slice(0, 6).map(x => ({ tone: x.tone === 'red' ? 'red' : 'gold', icon: x.ic, t: x.t, s: x.s, btn: x.btn })));
}
/* One net amount per tile — shared with the Dashboard: > 0 money comes to you · < 0 you pay */
function srSummary(infos) {
  const live = infos.filter(i => i.k !== 'before');
  const S = { ten: null, nIn: 0, nOut: 0, hg: null, nHgIn: 0, tenRows: [], hgRows: [], tenAll: [] };
  let tn = 0, any = false, hg = 0, anyHg = false;
  live.forEach(i => {
    const idx = (window._ctrl.properties || []).filter(p => p.active && p.id !== CASA_PROP_ID).sort(stPropOrder).findIndex(p => p.id === i.c.p.id);
    for (const r of i.rows) {
      if (r.kind !== 'ten') continue;
      const v = r.skipped ? null : r.st.res ? r.st.res.dir * r.st.res.amount : r.k === 'open' && r.x && !r.x.missing ? r.x.saldo : null;
      S.tenAll.push({ i, r, v, idx });                      // K2 (49): every tenant for the sheet (also waiting / skipped) — tenRows stay as they were
      if (v === null) continue;
      any = true; tn += v; if (v > 0.004) S.nIn++; else if (v < -0.004) S.nOut++;
      S.tenRows.push({ i, r, v, idx });
    }
    const w = i.hv && i.hv.wegSt && i.hv.wegSt.res;
    if (w) { anyHg = true; S.nHgIn++; hg += w.dir * w.amount; }
    S.hgRows.push({ i, w: w || null, idx });
  });
  if (any) S.ten = cxR(tn);
  if (anyHg) S.hg = cxR(hg);
  // K2 (49): 'waiting' only while a tenant has no amount yet (was: also when every tenant is skipped — the sheet listed them as settled)
  S.wait = S.ten === null && (!S.tenAll.length || S.tenAll.some(x => x.v === null && !x.r.skipped));
  return S;
}
function _srWegWords(dir, amount, done) {
  if (!dir || !amount) return 'balanced with the WEG';
  return dir > 0 ? (done ? 'the WEG paid you ' : 'the WEG pays you ') + stEur(amount) : (done ? 'you paid the WEG ' : 'you pay the WEG ') + stEur(amount);
}
function _srCard5(info) {
  const c = info.c, props = (window._ctrl.properties || []).filter(p => p.active && p.id !== CASA_PROP_ID).sort(stPropOrder);
  const idx = props.findIndex(p => p.id === c.p.id) + 1, av = stAv(idx - 1);
  const num = '<span class="sc-av sr5-pav" style="background:' + av[0] + ';color:' + av[1] + '">' + stEsc(stAbbr(c.p.name)) + '</span>';
  if (c.before) return '<div class="sc-card sr5-fold"><div class="sr5-h">' + num + '<span class="sr5-h__t"><span class="sr5-pn">' + stEsc(c.p.name) + '</span><span class="sr5-pm">bought ' + stDate(_srBought(c.p)) + ' · ' + SR.year + ' settled by the seller</span></span><span class="sc-chip sc-chip--grey">not yours</span></div></div>';
  const k5 = 'c5:' + c.ck;
  if (info.k === 'settled' && !SR.open[k5]) return '<button class="sc-card sr5-fold" data-sr="fold5" data-k="' + stEsc(k5) + '"><span class="sr5-h">' + num + '<span class="sr5-h__t"><span class="sr5-pn">' + stEsc(c.p.name) + '</span></span><span class="sc-chip sc-chip--done"><i class="ti ti-check" aria-hidden="true"></i> all settled</span><i class="ti ti-chevron-down sc-chev" aria-hidden="true"></i></span></button>';
  // Nov 2026 · like a Casa Castel room card: period · Frist and one status chip in the header
  const meta = stNkLabel(c.per.from, c.per.to) + ' · Frist ' + stDe(c.per.frist);
  const T5 = info.rows.filter(r => r.kind === 'ten'), n5 = k => T5.filter(r => r.k === k).length;
  const hChip = info.hv && info.hv.k === 'ueberfaellig' ? ['red', 'ask HV'] : n5('open') ? ['send', 'to send'] : n5('sent') ? ['wait', 'sent']
    : info.k === 'settled' ? ['done', 'settled'] : n5('waiting') ? ['grey', 'waiting'] : null;
  let h = '<div class="sc-card sr5-card"><div class="sr5-h">' + num + '<span class="sr5-h__t"><span class="sr5-pn">' + stEsc(c.p.name) + '</span><span class="sr5-pm">' + stEsc(meta) + '</span></span>' +
    '<button class="cx-link sr5-hist" data-sr="history" data-k="' + stEsc(c.ck) + '" aria-label="History"><i class="ti ti-history" aria-hidden="true"></i></button>' +
    (hChip ? '<span class="sc-chip sc-chip--' + hChip[0] + '">' + stEsc(hChip[1]) + '</span>' : '') +
    (info.k === 'settled' ? '<button class="cx-link" data-sr="fold5" data-k="' + stEsc(k5) + '" aria-label="Fold"><i class="ti ti-chevron-up" aria-hidden="true"></i></button>' : '') + '</div>';
  // Nov 2026 · two small tiles in the top-tile style (green = you get · rose = you pay · plain = nothing yet):
  // Jahresabrechnung (result with the WEG + Hausgeld costs) · NK-Abrechnung (result with the tenants + NK costs)
  const hv = info.hv, rec = info.rec, wegSt = hv.wegSt, wRes = wegSt && wegSt.res;
  const bk = wegSt && wegSt.booking, bDate = bk && bk.invoice_date ? ' ' + stDe(bk.invoice_date) : '';
  let jaNet = null, jaD, jaS, jaWarn = false;
  if (wRes && (hv.k === 'fertig' || hv.k === 'zahlung' || hv.k === 'erfassen')) {   // K2 (50): a stored WEG result shows (also an old one)
    jaNet = (wRes.dir || 0) * (wRes.amount || 0);
    const paidW = hv.k === 'fertig' || wegSt.k === 'erledigt';
    jaS = paidW ? (!jaNet ? 'settled' : (jaNet > 0 ? 'received' : 'paid') + bDate) : (jaNet > 0 ? 'not received yet' : 'not paid yet');
  } else if (hv.k === 'fertig') { jaNet = 0; jaS = 'settled'; }
  else if (hv.k === 'weg') { jaD = 'to enter'; jaS = 'enter the WEG result'; }
  else if (hv.k === 'erfassen') { jaD = 'to enter'; jaS = 'received' + (rec && (rec.received_on || rec.hv_date) ? ' ' + stDe(rec.received_on || rec.hv_date) : ''); }
  else if (hv.k === 'ueberfaellig') { jaD = 'not in yet'; jaS = hv.word + ' · ask HV'; jaWarn = true; }   // K2 (48): 'Frist soon' until really late
  else { jaD = c.running ? 'running' : 'not in yet'; jaS = c.running ? 'runs until ' + stDe(c.per.to) : (hv.exp ? 'expected ' + hv.exp.label : 'expected'); }
  const hgCost = info.sum && (info.sum.u || info.sum.nu) ? cxR((info.sum.u || 0) + (info.sum.nu || 0)) : null;
  const jaOk = _srJaDone(info.rec, info.sum), nkTot = jaOk ? _srNkCostTotal(info.rec, c.apt) : null;
  // K2 (45): a skipped NK has no letter and no result — left out, as in the top tile and the Dashboard (was: still counted)
  const T5n = T5.filter(r => !r.skipped);
  const vals = T5n.map(r => r.st.res ? r.st.res.dir * r.st.res.amount : r.x && !r.x.missing ? r.x.saldo : null);
  const nkNet = T5n.length && vals.every(v => v !== null) ? cxR(vals.reduce((a, v) => a + v, 0)) : null;
  const nkD = !T5n.length ? 'no NK' : nkNet === null ? 'not yet' : null;
  const nkS = !T5.length ? (info.rows.length ? 'Pauschal / no tenant' : 'no tenant with Kalt + NK') : !T5n.length ? 'skipped'
    : nkNet === null ? 'waiting for the Jahresabrechnung' : T5n.length === 1 ? '1 tenant' : 'net · ' + T5n.length + ' tenants';
  const mini = (act, icon, label, net, dirWord, lines) => {
    const k = net === null || net === undefined ? 'nil' : net > 0.004 ? 'in' : net < -0.004 ? 'out' : 'nil';
    const d = dirWord || (k === 'in' ? 'you get' : k === 'out' ? (act === 'openNk' ? 'you pay back' : 'you pay') : 'balanced');
    return '<button class="st-tile st-tile--' + k + ' sr5-mini" data-sr="' + act + '" data-k="' + stEsc(c.ck) + '">' +
      '<span class="st-tile__l"><i class="ti ti-' + icon + '" aria-hidden="true"></i>' + label + '<i class="ti ti-chevron-right st-tile__c" aria-hidden="true"></i></span>' +
      '<span class="st-tile__d">' + stEsc(d) + '</span><b>' + (net === null || net === undefined ? '\u2014' : stEur(cxR(Math.abs(net)))) + '</b>' +
      lines.filter(x => x && x[0]).map(x => '<small' + (x[1] ? ' class="' + x[1] + '"' : '') + '>' + stEsc(x[0]) + '</small>').join('') + '</button>';
  };
  h += '<div class="sr5-bx">' +
    mini('openHv', 'receipt', 'Jahresabrechnung', jaNet, jaD, [[jaS, jaWarn ? 'is-warn' : ''], [hgCost !== null ? 'Hausgeld costs ' + stEur(hgCost) : '', 'sr5-mini__c']]) +
    mini('openNk', 'users', 'NK-Abrechnung', nkNet, nkD, [[nkS, ''], [nkTot !== null ? 'NK costs ' + stEur(nkTot) : '', 'sr5-mini__c']]) + '</div>';
  const oneTen = T5n.length === 1;                              // one tenant counted (K2 45: a skipped one is not): the amount is in the NK box, the line shows who and when
  for (const r of info.rows) h += _srTenLine(c, r, oneTen);
  return h + '</div>';
}
/* Nov 2026 · the costs for the NK of one apartment (as the NK pop-up adds them): umlagefähig "in the NK" + NK-only */
function _srNkCostTotal(rec, apt) {
  let t = 0;
  for (const p of (rec && rec.positions) || []) {
    if (!_srInNk(p, rec)) continue;
    const a = _srAmtOf(rec, p, apt); if (a === null || a === undefined) continue;
    t += _srSigned(p, a);
  }
  return cxR(t);
}
/* Nov 2026 · one tenant on the apartment card (like a Casa Castel room line): result · period · status → that tenant */
function _srTenLine(c, r, noAmt) {
  const per = stPer(r.l.from, r.l.to);
  if (r.kind !== 'ten') return '<div class="sc-row sr5-ln sr5-tl is-dim"><span class="sr5-ini">' + stEsc(_srInit(r.name)) + '</span><span class="sc-row__m"><span class="sc-row__n">' + stEsc(r.name) + '</span>' +
    '<span class="sc-row__s">' + stEsc((r.kind === 'pausch' ? 'Pauschal – no NK' : 'no NK') + ' · ' + per) + '</span></span></div>';
  const res = r.st.res, v = r.skipped ? null : res ? res.dir * res.amount : r.x && !r.x.missing ? r.x.saldo : null;   // K2 (45): skipped → no amount
  // K1-SET-VIA-KAUTION (R3): sent with a part of the Kaution held back → what is kept · what moves by bank, in the words of
  // Casa Castel's list (was: 'pays you 450,00 €' while 150,00 € come by bank — the sheet says 'Lena transfers 150,00 €')
  const kt = r.k === 'sent' ? _srKauOf({ st: r.st, it: r.it }) : null;
  const said = r.k === 'settled' && !r.skipped ? _srSettledTxt(r, false, true) : '';   // settled: what really happened, as the Money step and Casa Castel's room line
  const say = said || (kt ? (Math.abs(v) < 0.005 ? 'you pay back ' + stEur(kt.E) + ' (Kaution)' : 'kept ' + stEur(kt.E) + ' of the Kaution · ' + (kt.T > 0.004 ? 'pays you ' + stEur(kt.T) : kt.T < -0.004 ? 'gets ' + stEur(-kt.T) + ' back' : 'nothing to transfer'))
    : v === null ? 'waiting for the Jahresabrechnung' : Math.abs(v) < 0.005 ? 'balanced' : v > 0 ? 'pays you ' + stEur(v) : 'gets ' + stEur(-v) + ' back');
  const tone = kt && Math.abs(v) < 0.005 ? 'neg' : v === null || Math.abs(v) < 0.005 ? '' : v > 0 ? 'pos' : 'neg';
  const chip = r.k === 'open' ? ['send', 'to send'] : r.k === 'sent' ? ['wait', 'sent'] : r.k === 'settled' ? ['done', r.skipped ? 'skipped' : 'settled'] : ['grey', 'waiting'];
  return '<button class="sc-row sr5-ln sr5-tl" data-sr="openTen" data-k="' + stEsc(c.ck) + '" data-id="' + stEsc(String(r.it.r.id)) + '">' +
    '<span class="sr5-ini">' + stEsc(_srInit(r.name)) + '</span>' +
    '<span class="sc-row__m"><span class="sc-row__n">' + stEsc(r.name) + '</span><span class="sc-row__s">' + (r.skipped || (noAmt && v !== null) ? '' : '<b class="sr5-tl__v ' + tone + '">' + stEsc(say) + '</b> · ') + stEsc(per) + '</span></span>' +
    '<span class="sc-chip sc-chip--' + chip[0] + '">' + stEsc(chip[1]) + '</span></button>';
}
/* The NK line of a card: one summary for all tenants of the period */
function _srNkSummary(info) {
  const T = info.rows.filter(r => r.kind === 'ten'), jaDone = _srJaDone(info.rec, info.sum);
  if (!T.length) return { say: info.rows.length ? 'Pauschal / no tenant – no NK' : 'no tenant with Kalt + NK', chip: ['grey', 'no NK'], tone: '' };
  if (!jaDone) return { say: (T.length === 1 ? T[0].name : T.length + ' tenants') + ' · waiting for the Jahresabrechnung', chip: ['grey', 'waiting'], tone: '' };
  const n = k => T.filter(r => r.k === k).length, open = n('open'), sent = n('sent'), done = n('settled');
  const money = r => { const res = r.st.res, v = res ? res.dir * res.amount : r.x && !r.x.missing ? r.x.saldo : null;
    return v === null ? '' : v > 0 ? 'Nachzahlung ' + stEur(v) : v < 0 ? 'Guthaben ' + stEur(-v) : 'balanced'; };
  const say = T.length === 1 ? [T[0].name, money(T[0])].filter(Boolean).join(' · ')
    : T.length + ' tenants · ' + [open ? open + ' to send' : '', sent ? sent + ' sent' : '', done ? done + ' settled' : ''].filter(Boolean).join(' · ');
  const chip = open ? ['send', 'to send'] : sent ? ['wait', 'sent'] : ['done', 'settled'];
  return { say, chip, tone: '' };
}
/* ── History of one Wohnung: every year since the purchase ── */
function _srHistoryView(c) {
  const p = c.p, ty = Number(cxToday().slice(0, 4));
  const bought = _srBought(p), since = Number(bought.slice(0, 4)) || _srMinYear();
  const years = []; for (let Y = ty; Y >= since; Y--) years.push(Y);
  const rows = years.map(Y => {
    const per = _srPeriodFor(p, Y), cy = Number(per.to.slice(0, 4));
    if (per.from > cxToday()) return '';
    const res = (window._src.abr || []).filter(a => a.status !== 'storniert' && Number(a.property_id) === p.id && Number(a.year) === cy);
    const weg = res.find(a => a.kind === 'weg_hausgeld'), tens = res.filter(a => a.kind === 'nk_tenant');
    const rec = _srRec(p, per);
    const letters = (SR.letters || []).filter(l => (l.app === 'rentals' || l.app === 'manual') && Number(l.property_id) === p.id && Number(l.year) === cy);
    if (per.to >= cxToday() && !res.length && !letters.length && !(rec && (rec.received_on || rec.hv_date))) return '';   // the running year: only once something exists
    // K2 (47): the WEG money in the words of the card — 'you pay the WEG 120,00 € · not paid yet' until it is paid or settled
    // (was always in the past tense: 'you paid the WEG 120,00 €' for money still open)
    let wegTxt;
    if (weg) {
      const wx = _srItemsFor(p, per).weg, wst = wx ? _srLine({ p, per, year: Y }, wx).state : null;
      const wd = Number(weg.direction) || 0, wa = Number(weg.amount) || 0, done = !!(wst && wst.k === 'erledigt');
      wegTxt = _srWegWords(wd, wa, done) + (done || !wd || !wa ? '' : wd > 0 ? ' · not received yet' : ' · not paid yet');
    } else wegTxt = rec && (rec.received_on || rec.hv_date) ? 'Jahresabrechnung received ' + stDate(rec.received_on || rec.hv_date) : per.to >= cxToday() ? 'running' : 'no Jahresabrechnung entered';
    return '<div class="srm__card sr5-hy"><div class="sr5-hy__h"><span><b>NK ' + cy + '</b><small>' + stEsc(_srPerText(per.from, per.to)) + '</small></span>' +
      '<button class="cx-link" data-sr="histYear" data-y="' + Y + '">Open this year ›</button></div>' +
      '<div class="sc-li"><span>Jahresabrechnung</span><span class="sr5-hy__v">' + stEsc(wegTxt) + '</span></div>' +
      tens.map(a => '<div class="sc-li"><span>' + stEsc(a.tenant_name || 'Tenant') + '<small>' + stEsc(a.settle_via === 'kaution' ? 'with the Kaution' : a.settle_via === 'miete' ? 'with the rent' : 'by bank transfer') + '</small></span><span class="sr5-hy__v">' +
        stEsc(Number(a.direction) > 0 ? 'Nachzahlung ' + stEur(a.amount) : Number(a.direction) < 0 ? 'Guthaben ' + stEur(a.amount) : 'balanced') + '</span></div>').join('') +
      letters.map(l => '<button class="sc-row" data-sr="letterOpen" data-id="' + stEsc(l.id) + '"><span class="sc-av sc-av--doc"><i class="ti ti-file-text" aria-hidden="true"></i></span><span class="sc-row__m"><span class="sc-row__n">' +
        stEsc(l.tenant_name || '') + (l.source === 'manual' ? ' · manual' : '') + '</span><span class="sc-row__p">letter sent ' + stDate(typeof ccDayOf === 'function' ? ccDayOf(l.sent_at) : String(l.sent_at).slice(0, 10)) + '</span></span><span class="sc-open">Open</span></button>').join('') +
      (!tens.length && !letters.length ? '<p class="sr5-empty">No tenant results saved for this year.</p>' : '') + '</div>';
  }).join('');
  return _srHead4('History · ' + p.name, 'every year since ' + (bought ? 'the purchase ' + stDate(bought) : since), '') +
    '<div class="srm__b"><div class="srm__one">' + rows + '</div></div>';
}
async function _srOpenLetter(id) {
  const L = (SR.letters || []).find(l => String(l.id) === String(id)); if (!L) return;
  try {
    const { data, error } = await _ctlSupa.storage.from('nk-letters').createSignedUrl(L.file_path, 600);
    if (error || !data) throw error || new Error('no link');
    ccOpenUrl(data.signedUrl, L.file_name || 'NK-Abrechnung.pdf');
  } catch (e) { stSay('The letter could not be opened — ' + (e.message || e)); }
}

/* ── Modal ── */
const _srHead4 = (t, s, back) => '<div class="srm__h"><div class="srm__ht">' + (back ? '<button class="srm__back" data-sr="' + back + '"><i class="ti ti-chevron-left" aria-hidden="true"></i> ' + stEsc(_srCards[SR.modal.ck] ? _srCards[SR.modal.ck].p.name + ' ' + _srCards[SR.modal.ck].per.label : 'Back') + '</button>' : '') +
  '<p class="srm__t">' + stEsc(t) + '</p><p class="srm__s">' + stEsc(s) + '</p></div><button class="srm__x" data-sr="close" aria-label="Close"><i class="ti ti-x" aria-hidden="true"></i></button></div>';
function _srModalHtml() {
  const m = SR.modal;
  if (m.view === 'sumTen' || m.view === 'sumHg') return _srSumSheet(m.view);
  const c = _srCards[m.ck];
  if (!c) return _srHead4('NK-Abrechnung', '') + '<div class="srm__b"><p class="cx-empty">This Wohnung is not in the list.</p></div>';
  SR.sel = { kind: m.view === 'tenant' ? 'ten' : 'hv', ck: m.ck, tid: m.tid };
  if (m.view === 'history') return _srHistoryView(c);
  if (m.view === 'tenant') { _srKauAgain(m); return _srTenView(c); }
  if (m.view === 'settle') return _srSettleView(c);
  if (m.view === 'hv') return _srHvView(c);
  return _srNkView(c);
}
const _srSetCount = rows => { const all = rows.filter(r => r.set && r.set.state !== 'locked'); return all.length ? ' · ' + all.filter(r => r.set.state === 'settled').length + ' of ' + all.length + ' settled' : ''; };
function _srSumSheet(view) {
  // Nov 2026 · both sheets are overviews: one line per property / tenant, grouped by what is next — tap a line to work on it
  // (you settle in the property's Jahresabrechnung or in the tenant's pop-up — not here)
  const infos = _srYearModel(SR.year).map(_srCardInfo4), S = srSummary(infos);
  const close = 'data-sr="close"';
  if (view === 'sumTen') {
    // K2 (49): every Kalt + NK tenant of the year — waiting ones under 'Not yet', skipped ones under 'Settled' (was: only
    // tenants with an amount, so 'Not yet' never showed and the count said '1 of 2' while the ring said 1/9)
    const rows = S.tenAll.map(x => { const av = stAv(x.idx), amt = x.v !== null && Math.abs(x.v) >= 0.005 ? Math.abs(x.v) : 0;
      return { av, ab: stAbbr(x.i.c.p.name), name: x.r.name, sub: x.i.c.p.name + ' · ' + stPer(x.r.l.from, x.r.l.to),
               amount: amt, dir: x.v > 0 ? 1 : -1, chip: amt ? null : x.r.skipped ? ['grey', 'skipped'] : x.v === null ? ['grey', 'waiting'] : ['grey', 'balanced'], k: x.r.k,
               act: 'data-sr="openTen" data-k="' + stEsc(x.i.c.ck) + '" data-id="' + stEsc(String(x.r.it.r.id)) + '"' }; });
    const action = '';                                       // Nov 2026: each line opens its tenant — a button for the first one was the same way in
    const nSet = rows.filter(r => r.k === 'settled').length, nAll = rows.length;
    return stSumSheet({ title: 'NK-Abrechnungen ' + SR.year, sub: 'Rentals · periods ending in ' + SR.year, net: S.ten, action, dots: { done: nSet, total: nAll },
      sub2: (S.wait ? 'waiting for the Jahresabrechnungen' : S.nIn + (S.nIn === 1 ? ' pays you' : ' pay you') + ' · ' + S.nOut + (S.nOut === 1 ? ' gets back' : ' get back')) + (nAll ? ' · ' + nSet + ' of ' + nAll + ' settled' : ''),
      groups: [{ title: 'To send', count: true, rows: rows.filter(r => r.k === 'open') }, { title: 'Waiting for money', count: true, rows: rows.filter(r => r.k === 'sent') },
               { title: 'Not yet', count: true, rows: rows.filter(r => r.k === 'waiting') }, { title: 'Settled', count: true, rows: rows.filter(r => r.k === 'settled') }] }, close);
  }
  const rows = S.hgRows.map(x => { const av = stAv(x.idx), w = x.w, hv = x.i.hv || {}, st = hv.wegSt || {}, bk = st.booking;
    const act = 'data-sr="openHv" data-k="' + stEsc(x.i.c.ck) + '"', base = { av, ab: stAbbr(x.i.c.p.name), name: x.i.c.p.name, act };
    const amt = w && w.amount ? { amount: w.amount, dir: w.dir } : w ? { chip: ['grey', 'balanced'] } : {};
    if (hv.k === 'fertig') return Object.assign(base, amt, { g: 'done', sub: !w || !w.amount ? 'balanced · settled' : (w.dir > 0 ? 'received' : 'paid') + (bk && bk.invoice_date ? ' ' + stDe(bk.invoice_date) : '') });
    if (hv.k === 'zahlung') return Object.assign(base, amt, { g: 'money', sub: w && w.dir > 0 ? 'Guthaben · not received yet' : 'Nachzahlung · not paid yet' });
    if (hv.k === 'weg' || hv.k === 'erfassen') return Object.assign(base, amt, { g: 'enter', sub: hv.k === 'weg' ? 'costs entered · enter the WEG result' : 'received · enter the costs' });
    const over = hv.k === 'ueberfaellig';                                  // K2 (48): 'Frist soon' until the HV is really late
    return Object.assign(base, { g: 'wait', sub: over ? hv.word + ' · ask HV' + (hv.exp ? ' · expected ' + hv.exp.label : '') : x.i.c.running ? 'runs until ' + stDe(x.i.c.per.to) : hv.exp ? 'expected ' + hv.exp.label : 'expected',
                                 chip: over ? ['red', hv.word] : null });
  });
  const nIn = rows.filter(r => r.g !== 'wait').length, nSet = rows.filter(r => r.g === 'done').length;
  return stSumSheet({ title: 'Jahresabrechnungen ' + SR.year, sub: 'Rentals · WEG · periods ending in ' + SR.year, net: S.hg, dots: { done: nSet, total: rows.length },
    sub2: nIn + ' of ' + rows.length + ' in · ' + nSet + ' of ' + rows.length + ' settled',
    groups: [{ title: 'Money open', count: true, rows: rows.filter(r => r.g === 'money') }, { title: 'To enter', count: true, rows: rows.filter(r => r.g === 'enter') },
             { title: 'Not in yet', count: true, rows: rows.filter(r => r.g === 'wait') }, { title: 'Settled', count: true, rows: rows.filter(r => r.g === 'done') }] }, close);
}
/* Jahresabrechnung (Oct 2026): after an autosave only the two status rows ("Jahresabrechnung received",
   "Money paid / received") are redrawn from the saved data — the hero and the cost fields stay as they are,
   so the field you type in keeps its focus. A field inside the rows that has focus → redraw when you leave it. */
function _srRefreshHvRows() {
  if (!SR.modal || SR.modal.view !== 'hv') return;
  const host = document.getElementById('srPanel'), box = host && host.querySelector('.mx-rows'); if (!box) return;
  const tmp = document.createElement('div'); tmp.innerHTML = _srModalHtml();
  const nb = tmp.querySelector('.mx-rows'); if (!nb || nb.innerHTML === box.innerHTML) return;
  const a = document.activeElement;
  if (a && box.contains(a)) { a.addEventListener('blur', () => setTimeout(_srRefreshHvRows, 0), { once: true }); return; }
  box.innerHTML = nb.innerHTML;
}
function _srRerenderPanel() {
  const host = document.getElementById('srPanel'); if (!host || !SR.modal) return;
  const b = host.querySelector('.srm__b'), top = b ? b.scrollTop : 0;
  host.innerHTML = _srModalHtml();
  const nb = host.querySelector('.srm__b'); if (nb) nb.scrollTop = top;
}
function _srPicker(c) {
  const list = Object.values(_srCards);
  const i = list.findIndex(x => x.ck === c.ck);
  return '<div class="srm__pick"><button class="cx-arw" data-sr="pick" data-d="-1" aria-label="Previous Wohnung"' + (i <= 0 ? ' disabled' : '') + '><i class="ti ti-chevron-left" aria-hidden="true"></i></button>' +
    '<span class="cx-f cx-f--l srm__sel"><select data-srs="pick" aria-label="Wohnung">' + list.map((x, j) => '<option value="' + stEsc(x.ck) + '"' + (x.ck === c.ck ? ' selected' : '') + '>' + (j + 1) + ' · ' + stEsc(x.p.name) + '</option>').join('') + '</select><i class="ti ti-chevron-down" aria-hidden="true"></i></span>' +
    '<button class="cx-arw" data-sr="pick" data-d="1" aria-label="Next Wohnung"' + (i >= list.length - 1 ? ' disabled' : '') + '><i class="ti ti-chevron-right" aria-hidden="true"></i></button></div>';
}
/* Draft of the Jahresabrechnung: saved record, else last year's rows (no amounts), else the standard list */
const SR_STD_U = ['wasser', 'abwasser', 'heizung', 'warmwasser', 'muell', 'reinigung', 'strom', 'versicherung'];
const SR_STD_NU = ['verwaltung', 'ruecklage'];
function _srMakeDraft(c) {
  const rec = _srRec(c.p, c.per);
  const d = rec ? JSON.parse(JSON.stringify(rec)) : _srBlankRec(c);
  if (!d.period_from) { d.period_from = c.per.from; d.period_to = c.per.to; }
  d.keys = d.keys || {};
  const prev = _srPrevRec(c.p, c.per), empty = p => Object.assign({}, p, { id: _srUid(), total: null, amount: null, key: 'direkt', ku: null, kt: null });
  if (!(d.positions || []).length) {
    if (prev && (prev.positions || []).length) d.positions = prev.positions.map(empty);
    else d.positions = SR_STD_U.concat(SR_STD_NU).map(k => _srNewPos(k, d));
  } else if (!_srJaDone(rec, _srRecSummary(rec, c.apt))) {
    // K2 (55): not complete yet → last year's rows (or the standard list) are offered again, empty, next to what is saved —
    // an automatic Grundsteuer row or one amount typed made them disappear · empty rows are never saved
    const base = prev ? (prev.positions || []).filter(p => !p.auto) : [];
    const offer = base.length ? base.map(empty) : SR_STD_U.concat(SR_STD_NU).map(k => _srNewPos(k, d));
    const same = (a, b) => a.kind === b.kind && String(a.label || '') === String(b.label || '') && _srIsNkOnly(a) === _srIsNkOnly(b);
    d.positions = d.positions.concat(offer.filter(o => !d.positions.some(p => same(p, o))));
  }
  // K2 (50): a WEG result typed before this screen existed (old Tracking) and no received date yet → the steps show it:
  // received on the result's date, the result itself — the first save keeps both, and writes the same result again
  // (_srWriteWegNow: unchanged)
  if (!(rec && (rec.received_on || rec.hv_date)) && c.weg) {
    const r = _srLine(c, c.weg).state.res;
    if (r) {
      if (!d.received_on && r.date) d.received_on = r.date;
      if (d.weg_direction === null || d.weg_direction === undefined)
        Object.assign(d, { weg_direction: r.dir || 0, weg_amount: r.dir ? r.amount : null, weg_due: _srD(r.db && r.db.due_date) || null, weg_via: r.via === 'hausgeld' ? 'hausgeld' : 'zahlung' });
    }
  }
  return _srGewMark(c, d);
}

/* Shared by both windows: the draft of this Wohnung's record */
function _srEnsureDraft(c) {
  if (!SR.draft || SR.draft._ck !== c.ck) {
    SR.draft = _srMakeDraft(c); SR.draft._ck = c.ck;
    SR.costsOpen = !(_srRecSummary(_srRec(c.p, c.per), c.apt).ok);
  }
  return SR.draft;
}
const _srDateF = (f, v, lab) => '<label class="st-f"><span class="st-f__l">' + lab + '</span><input class="st-in" type="date" data-srf="' + f + '" value="' + stEsc(_srD(v) || '') + '"/></label>';
const _srAmtOf = (d, p, apt) => { const a = _srNum(p.amount); return a !== null ? a : _srUnitAmt(d, p, apt); };
const _srSigned = (p, v) => (v || 0) * (_srKindOf(p).neg ? -1 : 1);      // K2 (24): a list name counts

/* ── Window A · Hausgeld-Jahresabrechnung (you ↔ WEG): all costs · WEG result · check ── */
function _srHvView(c) {
  // Oct 2026 · one level: the result on top, two switch rows, the costs below — no steps, no edit mode
  const hvName = c.verw && c.verw.hv_name ? c.verw.hv_name : '';
  const head = stMHead('Jahresabrechnung ' + c.per.label, c.p.name + (hvName ? ' · ' + hvName : ''), 'bld', 'data-sr="close"') + '<div class="srm__pickwrap">' + _srPicker(c) + '</div>';
  if (c.before) return head + '<div class="srm__b mx-b"><div class="mx-det"><p class="st-note">' + stEsc(c.per.label) + ' is before your purchase (' + stDate(_srBought(c.p)) + '). The seller settles this period.</p></div></div>';
  const d = _srEnsureDraft(c), rec = _srRec(c.p, c.per), sum = _srRecSummary(rec, c.apt), hv = _srHvState(c, rec, sum);
  const mail = c.verw && c.verw.hv_email ? String(c.verw.hv_email).trim() : '';
  const U = [], N = [];
  (d.positions || []).forEach((p, i) => { if (!_srIsNkOnly(p)) (_srU(p, d) ? U : N).push([p, i]); });
  const tot = arr => cxR(arr.reduce((t, [p]) => t + _srSigned(p, _srAmtOf(d, p, c.apt)), 0));
  const tu = tot(U), tn = tot(N), tt = cxR(tu + tn);
  const wDir = d.weg_direction === null || d.weg_direction === undefined ? null : Number(d.weg_direction);
  const wAmt = _srNum(d.weg_amount);
  const jaDone = _srJaDone(rec, sum), settled = hv.k === 'fertig' || !!(hv.wegSt && hv.wegSt.res && hv.wegSt.k === 'erledigt');   // K2 (50)
  // ── the result (on top)
  const seg = '<div class="mx-seg" role="group" aria-label="Result with the WEG">' + [[-1, 'Nachzahlung', 'p'], [1, 'Guthaben', 'g'], [0, 'balanced', 'z']].map(([v, t, k]) =>
    '<button type="button" class="' + (wDir === v ? 'is-on is-' + k : '') + '" data-sr="wegDir" data-v="' + v + '" aria-pressed="' + (wDir === v) + '">' + t + '</button>').join('') + '</div>';
  const amtF = wDir ? '<div class="mx-hf"><label class="mx-f"><span>Amount per HV</span><span class="mx-amt"><input inputmode="decimal" data-srf="weg_amount" value="' + stEsc(_srE2in(d.weg_amount)) + '" placeholder="0,00"/><em>€</em></span></label>' +
    '<label class="mx-f"><span>Due</span><input type="date" data-srf="weg_due" value="' + stEsc(_srD(d.weg_due) || '') + '"/></label></div>' : '';
  let hero = stMHero({ tone: wDir === 1 ? 'get' : wDir === -1 ? 'pay' : wDir === 0 ? 'zero' : 'none',
    label: wDir === 1 ? (settled ? 'The WEG paid you' : 'The WEG pays you') : wDir === -1 ? (settled ? 'You paid the WEG' : 'You pay the WEG') : wDir === 0 ? 'Balanced with the WEG' : 'Result of the Jahresabrechnung',
    amount: wDir === null ? null : wDir === 0 ? 0 : wAmt,
    sub: wDir === null ? 'enter it in step 2' : (wDir > 0 ? 'Guthaben' : wDir < 0 ? 'Nachzahlung' : 'balanced') + ' · Hausgeld costs ' + stEur(tt) + (wDir && d.weg_due && !settled ? ' · due ' + stDate(d.weg_due) : ''),
    settled });                                              // Nov 2026: the result on top, the work in three steps below
  // ── switch rows
  const recvSub = hv.received ? (d.hv_date ? 'statement ' + stDate(d.hv_date) : 'add the statement date below') :
    (c.running ? 'period runs until ' + stDate(c.per.to) : (hv.k === 'ueberfaellig' ? '<b class="neg">' + stEsc(hv.word) + '</b> · ' : '') + 'expected ' + (hv.exp ? '~' + stEsc(hv.exp.label) : '–') + (hv.asked.length ? ' · asked ' + hv.asked.map(stDM).join(', ') : ''));
  const ask = !hv.received && mail && !c.running ? '<a class="mx-pill" data-sr="ask" data-k="' + stEsc(c.ck) + '" href="' + stEsc(_srAskMail(c, hv, mail)) + '"><i class="ti ti-mail" aria-hidden="true"></i>Ask HV</a>' : '';
  const rowRecv = stMRow({ icon: 'inbox', title: 'Jahresabrechnung received', sub: recvSub, on: !!hv.received,
    right: ask + '<input class="mx-date" type="date" data-srf="received_on" aria-label="Received on" value="' + stEsc(_srD(d.received_on) || '') + '"/>',
    below: '<div class="mx-sub2"><label class="mx-f mx-f--row"><span>Statement date</span><input type="date" data-srf="hv_date" value="' + stEsc(_srD(d.hv_date) || '') + '"/></label></div>' });
  let rowMoney = '', mB = null, mCan = false, mRes = null;
  if (wDir !== 0) {
    const x = _srSetCtx(c.ck, null, true), res = x && x.st && x.st.res, b = x && x.st && x.st.booking;
    mB = b; mRes = res;
    const missing = [!(d.received_on || d.hv_date) ? 'received date' : '', !d.hv_date ? 'statement date' : '', !sum.n || sum.missing ? 'costs' : '', wDir === null ? 'result' : wDir && !(wAmt > 0) ? 'amount' : ''].filter(Boolean);
    const can = jaDone && !!res; mCan = can;
    const sub = settled ? (b ? (wDir > 0 ? 'received ' : 'paid ') + stDate(b.invoice_date) + ' · ' + stEur(cxR(b.amount)) : 'settled')
      : !can ? 'first add: ' + (missing.join(' · ') || 'the result') : 'flip it when it’s ' + (wDir > 0 ? 'on your account' : 'paid');
    const payBox = (can || settled) ? _srPayFields('w', c.ck, null, b ? _srD(b.invoice_date) : cxToday(), b ? cxR(b.amount) : (res ? res.amount : wAmt), true) : '';
    void sub;                                                 // Nov 2026: step 3 = the payment fields + one button (undo once settled)
    rowMoney = settled ? '<button class="cx-link mx-step__undo" data-sr="setUndo" data-k="' + stEsc(c.ck) + '" data-w="1"><i class="ti ti-arrow-back-up" aria-hidden="true"></i> Undo</button>'
      : can ? payBox + '<button class="cx-btn cx-btn--p mx-step__go" data-sr="payOnW" data-k="' + stEsc(c.ck) + '"><i class="ti ti-check" aria-hidden="true"></i> ' + (wDir < 0 ? 'Paid' : 'Received') + '</button>' : '';
  }
  // ── costs (summary; all rows editable behind "Show all costs")
  const hgPaid = _srNum(d.keys.hg_paid) ?? _srHausgeldPaid(c, d);
  const calc = cxR(tt - hgPaid), entered = wDir === null ? null : cxR(wDir === 0 ? 0 : -wDir * (wAmt || 0)), diff = entered === null ? null : cxR(calc - entered);
  const mx = Math.max(Math.abs(tu) + Math.abs(tn), 1);
  let costs = '<div class="mx-mini"><i style="flex:' + Math.max(1, Math.abs(tu) / mx * 100) + ';background:#9DBF7A"></i><i style="flex:' + Math.max(1, Math.abs(tn) / mx * 100) + ';background:#E8C98F"></i></div>' +
    '<div class="mx-dr"><span class="mx-d" style="background:#9DBF7A"></span><span>Umlagefähig<small>goes into the tenants’ NK</small></span><span class="mx-a" data-sr-tot="u">' + stEur(tu) + '</span></div>' +
    '<div class="mx-dr"><span class="mx-d" style="background:#E8C98F"></span><span>Nicht umlagefähig<small>' + (U.some(([p]) => p.kind === 'verwaltung') ? 'Rücklage …' : 'Verwaltung, Rücklage …') + '</small></span><span class="mx-a" data-sr-tot="n">' + stEur(tn) + '</span></div>' +
    '<div class="mx-dr is-b"><span class="mx-d"></span><span>Total</span><span class="mx-a" data-sr-tot="t">' + stEur(tt) + '</span></div>';
  if (SR.costsOpen) {
    const row = ([p, i]) => {
      const k = _srKind(p.kind), custom = p.kind === 'sonst' || p.kind === 'nu_sonst';
      const calcA = _srNum(p.amount) === null ? _srUnitAmt(d, p, c.apt) : null;
      const name = custom ? '<input class="mx-name" list="srKindList" data-srf="pos.' + i + '.label" placeholder="Name" value="' + stEsc(p.label || '') + '"/>' : '<span>' + stEsc(p.label || k.l) + '</span>';
      return '<div class="mx-er">' + name + '<span class="mx-amt"><input inputmode="decimal" enterkeyhint="next" autocomplete="off" data-srf="pos.' + i + '.amount" aria-label="' + stEsc(p.label || k.l) + '" placeholder="' + stEsc(calcA !== null ? cxE2(Math.abs(calcA)) : '') + '" value="' + stEsc(_srE2in(p.amount)) + '"/><em>€</em></span></div>';
    };
    const grp = (arr, u, label) => '<p class="mx-grp">' + label + '</p>' + (arr.map(row).join('') || '<p class="st-hint">No rows yet.</p>') +
      '<button class="mx-add" data-sr="rowAdd" data-u="' + (u ? 1 : 0) + '"><i class="ti ti-plus" aria-hidden="true"></i> Add a cost</button>';
    costs += '<div class="mx-edit">' + grp(U, true, 'Umlagefähig') + grp(N, false, 'Nicht umlagefähig') +
      '<datalist id="srKindList">' + SR_KINDS.map(k => '<option value="' + stEsc(k.l) + '"></option>').join('') + '</datalist>' +
      '<div class="mx-er"><span>− Hausgeld Soll <small>per Rentals</small></span><span class="mx-amt"><input inputmode="decimal" data-srf="keys.hg_paid" aria-label="Hausgeld Soll" value="' + stEsc(cxE2(hgPaid)) + '"/><em>€</em></span></div>' +
      '<div class="mx-er is-b"><span>= calculated <span data-sr-tot="cl">' + (calc > 0 ? 'Nachzahlung' : calc < 0 ? 'Guthaben' : 'balanced') + '</span></span><span data-sr-tot="c">' + stEur(Math.abs(calc)) + '</span></div>' +
      (diff === null ? '' : Math.abs(diff) < 0.01 ? '<p class="mx-ok"><i class="ti ti-check" aria-hidden="true"></i> matches the HV result</p>' : '<p class="mx-ok is-warn"><i class="ti ti-alert-triangle" aria-hidden="true"></i> HV says ' + stEur(Math.abs(entered)) + ' – difference ' + stEur(Math.abs(diff)) + '</p>') +
      _srIstHint(c, hgPaid, d) + '</div>';
  }
  costs += '<button class="mx-lnk" data-sr="costs">' + (SR.costsOpen ? 'Hide the costs' : 'Show all ' + (U.length + N.length) + ' costs · edit') + '</button>';
  // ── settings (period · expected month) — folded at the end
  const expTxt = Number(c.p.hv_expected_month) ? SR_MON[Number(c.p.hv_expected_month) - 1] : '—';
  const settings = '<details class="mx-set"' + (SR.expEdit || ST.perEdit === c.p.id ? ' open' : '') + '><summary>Settings · period ' + stEsc(stDM(c.per.from) + '–' + stDM(c.per.to)) + ' · HV usually sends in ' + stEsc(expTxt) + '</summary>' +
    _stPeriodRow(c.p) +
    (SR.expEdit ? '<div class="sr-exp"><span>HV usually sends in</span><span class="cx-f cx-f--l sr-sel"><select id="srExpM" aria-label="Month"><option value="">—</option>' + SR_MON.map((mm, i) => '<option value="' + (i + 1) + '"' + (Number(c.p.hv_expected_month) === i + 1 ? ' selected' : '') + '>' + mm + '</option>').join('') + '</select><i class="ti ti-chevron-down" aria-hidden="true"></i></span><button class="cx-link" data-sr="expCancel">Cancel</button><button class="cx-link sr-acc" data-sr="expSave">Save</button></div>'
                : '<div class="sr-exp"><span>HV usually sends in</span><b>' + stEsc(expTxt) + '</b><button class="cx-link" data-sr="expEdit">Change</button></div>') +
    '<div class="sr-grid2" style="margin-top:8px">' + _srDateF('per_from', d.period_from, 'This Abrechnung from') + _srDateF('per_to', d.period_to, 'to') + '</div>' +
    '<p class="st-hint">Only change the dates if the HV settles a different period (max. 12 months).</p></details>';
  // ── Nov 2026 · three steps: received → costs and result → money · done steps fold to one line, the open one shows its fields
  void rowRecv;
  const s1 = !!hv.received, s2 = jaDone, s3 = wDir === 0 ? jaDone : settled;
  const first = !s1 ? 1 : !s2 ? 2 : !s3 ? 3 : 0, open = SR.hvStep === null || SR.hvStep === undefined ? first : SR.hvStep;
  SR._hvOpen = open;
  const miss2 = [!sum.n || sum.missing ? 'costs' : '', wDir === null ? 'result' : wDir && !(wAmt > 0) ? 'amount' : '', !d.hv_date ? 'statement date' : ''].filter(Boolean);
  const step = (n, done, title, sub, body) => '<div class="mx-step' + (done ? ' is-done' : '') + (open === n ? ' is-open' : '') + '">' +
    '<button type="button" class="mx-step__h" data-sr="hvStep" data-n="' + n + '"><span class="mx-step__dot">' + (done ? '<i class="ti ti-check" aria-hidden="true"></i>' : n) + '</span>' +
    '<span class="mx-step__m"><b>' + stEsc(title) + '</b><small>' + sub + '</small></span><i class="ti ti-chevron-' + (open === n ? 'up' : 'down') + ' mx-step__c" aria-hidden="true"></i></button>' +
    (open === n && body ? '<div class="mx-step__b">' + body + '</div>' : '') + '</div>';
  const body1 = (ask ? '<div class="mx-step__ask">' + ask + '</div>' : '') +
    '<div class="mx-hf"><label class="mx-f"><span>Received on</span><input type="date" data-srf="received_on" value="' + stEsc(_srD(d.received_on) || '') + '"/></label>' +
    '<label class="mx-f"><span>Statement date</span><input type="date" data-srf="hv_date" value="' + stEsc(_srD(d.hv_date) || '') + '"/></label></div>';
  const sub2 = s2 ? stEsc((wDir ? (wDir > 0 ? 'Guthaben ' : 'Nachzahlung ') + stEur(wAmt || 0) : 'balanced') + (diff !== null && Math.abs(diff) < 0.01 ? ' · matches the costs' : ''))
    : stEsc(miss2.length ? 'add: ' + miss2.join(' · ') : 'enter the costs and the result');
  const body2 = '<p class="mx-step__l">Result per HV</p>' + seg + amtF + '<p class="st-hint" style="margin:8px 0 0">The costs: in the \u201cHausgeld costs\u201d card below.</p>';
  const sub3 = wDir === 0 ? 'balanced with the WEG · nothing to pay'
    : settled ? stEsc((mB ? (wDir > 0 ? 'received ' : 'paid ') + stDate(mB.invoice_date) + ' · ' + stEur(cxR(mB.amount)) + ' · booked in Controlling' : 'settled'))
    : mCan ? stEsc('Soll ' + stEur(mRes ? mRes.amount : wAmt || 0) + ' · type what ' + (wDir > 0 ? 'came in' : 'you paid')) : 'after step 2';
  const steps = '<p class="mx-lbl">Steps</p><div class="mx-det mx-steps">' +
    step(1, s1, 'Received', recvSub, body1) +
    step(2, s2, 'Costs and result entered', sub2, body2) +
    step(3, s3, wDir === 0 ? 'Nothing to pay' : wDir < 0 ? 'Money paid' : 'Money received', sub3, wDir === 0 ? '' : rowMoney) + '</div>';
  hero = stMHero({ tone: wDir === 1 ? 'get' : wDir === -1 ? 'pay' : wDir === 0 ? 'zero' : 'none',   // Nov 2026: option C — costs and paid as chips
    label: wDir === 1 ? (settled ? 'The WEG paid you' : 'The WEG pays you') : wDir === -1 ? (settled ? 'You paid the WEG' : 'You pay the WEG') : wDir === 0 ? 'Balanced with the WEG' : 'Result of the Jahresabrechnung',
    amount: wDir === null ? null : wDir === 0 ? 0 : wAmt, settled,
    chips: [['Hausgeld costs', tt ? stEur(tt) : null, '#E3B9A6'], ['Hausgeld paid', hgPaid ? stEur(hgPaid) : null, '#A9BFD3']],
    sub: wDir === null ? 'enter the result in step 2' : wDir && d.weg_due && !settled ? 'due ' + stDate(d.weg_due) : '' });
  return head + '<div class="srm__b mx-b"><div class="mx-rows">' + hero + steps + '</div>' +
    stMCard('Hausgeld costs', 'receipt', costs) + settings +
    '<p class="mx-saved" id="srSaved">' + (SR.dirty ? '' : (rec ? '✓ saved automatically' : '')) + '</p></div>';
}
function _srSteps(names, cur) {
  return '<div class="sr-steps">' + names.map((n, i) => '<span class="sr-step' + (i < cur ? ' is-done' : i === cur ? ' is-cur' : '') + '"><i></i>' + stEsc(n) + '</span>').join('') + '</div>';
}
/* E-mail to the HV: the Guthaben of the Jahresabrechnung has not arrived */

/* Saves by itself: the draft of this Wohnung (Jahresabrechnung and NK costs) a moment after the last change */
let _srAutoT = null;
function _srSavedTxt(t) { const el = document.getElementById('srSaved'); if (el) el.textContent = t; }
function _srAutoQueue() {
  if (!SR.modal || !SR.draft || !['hv', 'nk'].includes(SR.modal.view)) return;
  SR.dirty = true; _srSavedTxt('saving …');
  clearTimeout(_srAutoT); _srAutoT = setTimeout(_srAutoSave, 900);
}
async function _srAutoFlush() { if (_srAutoT) { clearTimeout(_srAutoT); await _srAutoSave(); } }
function _srCleanRec(d, c) {
  const clean = JSON.parse(JSON.stringify(d)); delete clean._ck;
  clean.positions = (clean.positions || []).filter(p => p.kind && (_srNum(p.amount) !== null || _srUnitAmt(clean, Object.assign({}, p, { amount: null }), c.apt) !== null))
    .map(p => { if (p.label && !p.auto) { const k = _srByName(p.label); if (k) { p.kind = k.k; p.u = k.u; p.label = null; } } return p; });   // K2 (24): one rule with _srNamed (Dec 2026: not an automatic row)
  if (!clean.weg_direction) { clean.weg_amount = null; clean.weg_due = null; }
  if (clean.weg_direction && !clean.weg_via) clean.weg_via = 'zahlung';
  clean.keys = Object.assign({}, clean.keys || {}, { ja_v: 2 });
  const hgDef = _srHausgeldPaid(c, clean);
  if (_srNum(clean.keys.hg_paid) !== null && Math.abs(_srNum(clean.keys.hg_paid) - hgDef) < 0.005) clean.keys.hg_paid = null;
  return clean;
}
async function _srAutoSave() {
  _srAutoT = null;
  const d = SR.draft, c = SR.modal && _srCards[SR.modal.ck]; if (!d || !c) return;
  _srCollect();
  if (!d.period_from || !d.period_to || d.period_to < d.period_from || _srDays(d.period_from, d.period_to) > 366) { _srSavedTxt('check the period'); return; }
  const wasDone = _srJaDone(_srRec(c.p, c.per), _srRecSummary(_srRec(c.p, c.per), c.apt));
  try {
    const clean = _srCleanRec(d, c);
    if (!(d.keys || {}).ja_v && !wasDone) clean.keys.ja_done = null;
    {                                                               // Oct 2026: complete by itself once dates, costs and the WEG result are in
      const sm = _srRecSummary(clean, c.apt), wd = clean.weg_direction;
      const ready = !!(clean.received_on || clean.hv_date) && !!clean.hv_date && sm.n && !sm.missing && wd !== null && wd !== undefined && (Number(wd) === 0 || _srNum(clean.weg_amount) > 0);
      if (ready && !wasDone && !clean.keys.ja_done) { clean.keys.ja_v = 2; clean.keys.ja_done = cxToday(); }
    }
    if (wasDone && !clean.keys.ja_done) clean.keys.ja_done = (d.keys || {}).ja_done || cxToday();   // an older complete record stays complete
    const saved = await srSaveRow(clean, d);
    d.id = saved.id; d.keys = Object.assign({}, d.keys, { ja_v: 2, ja_done: saved.keys && saved.keys.ja_done || null });
    if (_srJaDone(saved, _srRecSummary(saved, c.apt))) await _srWriteWeg(c, saved);    // after "complete": the WEG result follows your edits
    SR.dirty = false; _srSavedTxt('✓ saved');
    ctlSettlementInvalidate();
    _srRefreshHvRows();                                             // the status rows follow what was just saved
  } catch (err) { _srSavedTxt('not saved'); stSay('Could not save — ' + (err.message || err)); }
}
/* Mark complete: every entry is in → the WEG result goes to the tracker, the NK can start */
async function _srJaComplete(btn) {
  _srCollect();
  const d = SR.draft, c = _srCards[SR.modal.ck]; if (!d || !c) return;
  const clean = _srCleanRec(d, c), sm = _srRecSummary(clean, c.apt);
  if (!clean.received_on && !clean.hv_date) { stSay('Enter the date you received the Jahresabrechnung'); return; }
  if (!clean.hv_date) { stSay('Enter the statement date'); return; }
  if (!sm.n || sm.missing) { stSay('Enter the amounts of the Kosten first'); return; }
  if (clean.weg_direction === null || clean.weg_direction === undefined) { stSay('Choose the WEG result: Nachzahlung, Guthaben or balanced'); return; }
  if (clean.weg_direction && !(_srNum(clean.weg_amount) > 0)) { stSay('Enter the amount of the WEG result'); return; }
  clearTimeout(_srAutoT); _srAutoT = null;
  d.keys = Object.assign({}, d.keys || {}, { ja_v: 2, ja_done: (d.keys || {}).ja_done || cxToday() });
  SR.jaEdit = false;
  await _srHvSave4(btn);
  SR.dirty = false;
}

/* ── Window B · NK-Abrechnung (you ↔ tenants): umlagefähige Hausgeld costs (ticked) + NK-only costs · tenants ── */
function _srNkView(c) {
  const title = 'NK-Abrechnung ' + c.per.label;
  if (c.before) return _srHead4(title, c.p.name) + '<div class="srm__pickwrap">' + _srPicker(c) + '</div><div class="srm__b"><div class="srm__card"><p class="st-note">' + stEsc(c.per.label) + ' is before your purchase (' + stDate(_srBought(c.p)) + '). The seller settles this period with the tenants.</p></div></div>';
  const d = _srEnsureDraft(c), rec = _srRec(c.p, c.per), sum = _srRecSummary(rec, c.apt);
  const change = _srTenantChange(c);
  const HV = [], X = [];
  (d.positions || []).forEach((p, i) => { if (_srIsNkOnly(p)) X.push([p, i]); else if (_srU(p, d)) HV.push([p, i]); });
  const hvReady = _srJaDone(rec, sum) && HV.some(([p]) => _srAmtOf(d, p, c.apt) !== null);
  let costCard;
  if (!hvReady) {
    costCard = '<section class="srm__card"><div class="srm__ch"><p class="srm__ct">Costs</p></div>' +
      '<p class="st-note">The NK starts once the Hausgeld-Jahresabrechnung ' + stEsc(c.per.label) + ' is complete – its umlagefähige costs come over by themselves.</p>' +
      '<div><button class="cx-btn cx-btn--s" data-sr="toHv">Open the Jahresabrechnung</button></div></section>';
  } else {
    const hvRows = HV.map(([p, i]) => {
      const k = _srKind(p.kind), a = _srAmtOf(d, p, c.apt), on = p.nk !== false && a !== null;
      const chip = change && _srHeat(p) && on ? '<label class="ct-chip"><input type="checkbox" data-src="split" data-i="' + i + '"' + (p.split === 'mieter' ? ' checked' : '') + '/>per tenant</label>' : '';
      return '<div class="ct-r ct-r--nk' + (on ? '' : ' is-off') + '"><label class="ct-l"><input type="checkbox" class="ct-cb" data-src="innk" data-i="' + i + '"' + (on ? ' checked' : '') + (a === null ? ' disabled' : '') + '/><span class="ct-lab">' + stEsc(p.label || k.l) + '</span>' + chip + '</label>' +
        '<span class="ct-ro">' + (a === null ? '—' : stEur(_srSigned(p, a))) + '</span></div>';
    }).join('');
    // Nov 2026 · the returns of a Maintenance receipt, under it (your screen only) — no switch once a letter went out
    const sentNk = (() => { try { return (_srCardInfo4(c).rows || []).some(r => r.kind === 'ten' && r.st && r.st.res); } catch (e) { return false; } })();
    const retRows = p => {
      if (typeof stRetRowsHtml !== 'function' || !/^ot:/.test(String(p.auto || ''))) return '';
      const o = (SR.nkOt || []).find(x => 'ot:' + x.id === String(p.auto));
      return o && o.maint_cost_id ? stRetRowsHtml(o.maint_cost_id, { locked: sentNk ? 'sent' : '', gross: Math.abs(Number(o.amount) || 0), frozen: Math.abs(_srNum(p.amount) || 0) }) : '';
    };
    // a receipt returned in full: in no line, never in a letter — here (0,00 €) with its returns and switches
    const zero = [];
    if (typeof stRetZeroHtml === 'function') _srAutoNkItems(c, zero, d);
    const zRows = zero.filter(o => !(d.positions || []).some(p => p.auto === 'ot:' + o.id))
      .map(o => stRetZeroHtml(o.item || o.company || 'Cost', 'returned in full · not in the NK · ' + stDe(_srD(o.invoice_date)), o.maint_cost_id, { locked: sentNk ? 'sent' : '', gross: Math.abs(Number(o.amount) || 0), frozen: 0 })).join('');
    const retWarn = typeof ST_RET !== 'undefined' && ST_RET.error && !sentNk ? '<p class="st-ret__warn">' + stEsc(stRetFailTxt + ' – the costs marked for the NK wait until then.') + '</p>' : '';
    const xRows = X.map(([p, i]) => {
      if (p.auto) {                                            // Nov 2026: came in by itself (Grundsteuer, a cost marked for the NK) — untick to leave it out
        const gone = _srGsOut(p, d), on = p.nk !== false && !gone;   // K2 #62: replaced by a Grundsteuer you typed → struck through, stays in place
        return '<div class="ct-r ct-r--nk ct-r--auto' + (on ? '' : ' is-off') + '"><label class="ct-l"><input type="checkbox" class="ct-cb" data-src="innk" data-i="' + i + '"' + (on ? ' checked' : '') + (gone ? ' disabled' : '') + '/>' +
          '<span class="ct-lab">' + stEsc(p.label || (p.kind && p.kind !== 'sonst' ? _srKind(p.kind).l : 'Cost')) + ' <small class="ct-src">' + stEsc(p.src || '') + '</small></span></label>' +
          '<span class="ct-ro">' + stEur(_srSigned(p, _srNum(p.amount) || 0)) + '</span></div>' + retRows(p);
      }
      const k = _srKind(p.kind);                               // K2 #62: a cost you typed is always yours to rename (never "from Rentals")
      const lab = '<input class="ct-name" list="srKindList" data-srf="pos.' + i + '.label" placeholder="Name" value="' + stEsc(p.label || (p.kind === 'sonst' ? '' : k.l)) + '"/>';
      return '<div class="ct-r"><span class="ct-l">' + lab + '</span><span class="ct-a"><input inputmode="decimal" enterkeyhint="next" autocomplete="off" data-srf="pos.' + i + '.amount" aria-label="' + stEsc(p.label || k.l) + '" value="' + stEsc(_srE2in(p.amount)) + '"/><em>€</em></span></div>';
    }).join('');
    const tHv = cxR(HV.reduce((s, [p]) => s + (p.nk !== false ? _srSigned(p, _srAmtOf(d, p, c.apt)) : 0), 0));
    const tX = cxR(X.reduce((s, [p]) => s + (_srInNk(p, d) ? _srSigned(p, _srAmtOf(d, p, c.apt)) : 0), 0));
    // Nov 2026 · two folded lines (tap to see the positions) + the total · the fields stay in the page, so totals keep updating
    const nOn = HV.filter(([p]) => p.nk !== false && _srAmtOf(d, p, c.apt) !== null).length;
    costCard = '<p class="mx-lbl">Costs for the NK</p><section class="srm__card mx-nkc">' +
      '<details class="mx-fold"' + (SR.nkOpenU ? ' open' : '') + ' data-fold="U"><summary><span class="mx-fold__i" style="background:#E6EEF6;color:#2F5470"><i class="ti ti-receipt" aria-hidden="true"></i></span>' +
        '<span class="mx-fold__m"><b>From the Jahresabrechnung</b><small>umlagefähig · ' + nOn + ' of ' + HV.length + ' in the NK</small></span><b class="mx-fold__v" data-sr-tot="hvnk">' + stEur(tHv) + '</b><i class="ti ti-chevron-down mx-fold__c" aria-hidden="true"></i></summary>' +
        '<div class="ct">' + hvRows + '<button class="ct-add" data-sr="toHv"><i class="ti ti-pencil" aria-hidden="true"></i> Amounts are in the Jahresabrechnung</button></div></details>' +
      '<details class="mx-fold"' + (SR.nkOpenX || X.length || zRows ? ' open' : '') + ' data-fold="X"><summary><span class="mx-fold__i" style="background:#FAF0DC;color:#854F0B"><i class="ti ti-plus" aria-hidden="true"></i></span>' +
        '<span class="mx-fold__m"><b>NK only</b><small>' + (X.length ? '<span data-sr-cnt="x">' + X.filter(([p]) => _srInNk(p, d)).length + ' of ' + X.length + '</span> in the NK · Grundsteuer, costs marked for the NK' : 'not in the Hausgeld, e.g. Grundsteuer') + '</small></span><b class="mx-fold__v" data-sr-tot="x">' + stEur(tX) + '</b><i class="ti ti-chevron-down mx-fold__c" aria-hidden="true"></i></summary>' +
        '<div class="ct">' + retWarn + xRows + zRows +
        '<div class="ct-adds">' +                                // Nov 2026: Grundsteuer comes in by itself
        '<button class="ct-add" data-sr="nkAdd"><i class="ti ti-plus" aria-hidden="true"></i> Add a cost</button></div></div></details>' +
      '<div class="ct-tot"><span>Total for the NK</span><b data-sr-tot="nk">' + stEur(cxR(tHv + tX)) + '</b></div>' +
      '<datalist id="srKindList">' + SR_KINDS.filter(k => k.u).map(k => '<option value="' + stEsc(k.l) + '"></option>').join('') + '</datalist>' +
    '</section>';
  }
  const tenCard = '<p class="mx-lbl">Who carries it</p><section class="srm__card" id="srNkTens">' + _srNkTens(c, d, rec, hvReady) + '</section>';
  const consCard = hvReady ? _srConsCard(c, d) : '';
  // Nov 2026 · the result with the tenants on top (the number on the card), the one action below it
  const calcRec = hvReady ? d : rec, TI = c.items.map(it => _srTenInfo(c, it, calcRec, hvReady)).filter(t => t.kind === 'ten' && !t.skipped);
  const vs = TI.map(t => t.st.res ? t.st.res.dir * t.st.res.amount : t.x && !t.x.missing ? t.x.saldo : null);
  const net = hvReady && TI.length && vs.every(v => v !== null) ? cxR(vs.reduce((a, v) => a + v, 0)) : null;
  const nkSum = hvReady ? _srNkCostTotal(d, c.apt) : null;
  const hero = stMHero({ tone: net === null ? 'none' : net > 0.004 ? 'get' : net < -0.004 ? 'pay' : 'zero',
    label: net === null ? 'NK-Abrechnung' : net > 0.004 ? 'you get' : net < -0.004 ? 'you pay back' : 'balanced',
    amount: net, sub: !hvReady ? 'waiting for the Jahresabrechnung' : (!TI.length ? 'no tenant' : TI.length + (TI.length === 1 ? ' tenant' : ' tenants')),
    chips: hvReady ? [['NK costs', nkSum !== null ? stEur(nkSum) : null, '#E3B9A6'], ['NK paid', TI.length ? stEur(cxR(TI.reduce((a, t) => a + (t.x ? t.x.vz || 0 : 0), 0))) : null, '#A9BFD3']] : [],
    settled: TI.length > 0 && TI.every(t => t.k === 'settled') });
  const send = '';                                          // Nov 2026: no second way in — tap the tenant under "Who carries it"
  return stMHead(title, c.p.name + ' · you ↔ tenants', 'receipt', 'data-sr="close"') + '<div class="srm__pickwrap">' + _srPicker(c) + '</div>' +
    '<div class="srm__b mx-b mx-nk">' + hero + send + costCard + consCard + tenCard +
    (hvReady ? '<p class="sr-saved sr-saved--b" id="srSaved">' + (SR.dirty ? '' : '✓ saved') + '</p>' : '') + '</div>';
}
/* Consumption card (Oct 2026): Grundkosten % per consumption cost + the Zählerstände — only when the
   period has more than one stay or a Leerstand (one stay all period: nothing to split). */
function _srConsCard(c, d) {
  const stays = _srStays(c, d), per = _srPer(c, d), perDays = _srDays(per.from, per.to);
  const occ = stays.reduce((a, x) => a + x.days, 0);
  const hz = _srHz(c, d), cons = (d.positions || []).map((p, i) => [p, i]).filter(([p]) => _srInNk(p, d) && _srIsCons(p, hz) && _srUnitAmt(d, p, c.apt) !== null);
  if (!cons.length || (stays.length <= 1 && occ >= perDays)) return '';
  const rows = cons.map(([p, i]) => {
    const U = _srUnitAmt(d, p, c.apt), sp = _srConsSplit(c, d, p, U);
    return '<div class="sr-cons__r"><div class="sr-cons__l"><b>' + stEsc(p.label || _srKind(p.kind).l) + ' · ' + stEur(U) + '</b>' +
      '<small data-cons-st="' + i + '">' + stEsc(_srConsStatus(sp, perDays)) + '</small></div>' +
      '<label class="sr-cons__gk"><input inputmode="decimal" data-srf="pos.' + i + '.gk" value="' + sp.gk + '" aria-label="Grundkosten %"/><em>% Grundkosten</em></label></div>';
  }).join('');
  const rxs = [...new Set(cons.map(([p]) => _srKindOf(p).k))].map(k => SR_METER_RX[k]).filter(Boolean);
  const M = [...new Set(rxs.flatMap(rx => _srMetersFor(c, d, rx, stays)))];
  const K = (d.keys && d.keys.meters) || {};
  const fv = v => v === null || v === undefined || v === '' ? '' : String(v).replace('.', ',');
  const meters = M.map(m => {
    const ch = [];
    stays.forEach(x => {
      if (x.from > per.from) { const r = _srReading(x.tid, 'einzug', m); ch.push(x.name + ' · Einzug ' + stDM(x.from) + ': ' + (r === null ? 'missing' : _srN(r))); }
      if (x.to < per.to) { const r = _srReading(x.tid, 'auszug', m); ch.push(x.name + ' · Auszug ' + stDM(x.to) + ': ' + (r === null ? 'missing' : _srN(r))); }
    });
    return '<div class="sr-mtr"><b>' + stEsc(m) + '</b>' +
      '<label class="sr-mtr__f"><span>Start ' + stDate(per.from) + '</span><input inputmode="decimal" data-srf="mtr" data-m="' + stEsc(m) + '" data-w="start" value="' + stEsc(fv((K[m] || {}).start)) + '"/></label>' +
      ch.map(t => '<small>' + stEsc(t) + '</small>').join('') +
      '<label class="sr-mtr__f"><span>End ' + stDate(per.to) + '</span><input inputmode="decimal" data-srf="mtr" data-m="' + stEsc(m) + '" data-w="end" value="' + stEsc(fv((K[m] || {}).end)) + '"/></label></div>';
  }).join('');
  return '<section class="srm__card" id="srCons"><div class="srm__ch"><p class="srm__ct">Consumption</p><span class="srm__cs">the empty days stay with you</span></div>' + rows +
    (M.length ? '<p class="st-hint">Zählerstände: start and end from the HV / heat statement · changes from the Übergaben.</p>' + meters
              : '<p class="st-hint">No Zählerstände for this flat, so consumption is split by days. For meters: add them on the apartment card and record them in the Übergabe.</p>') + '</section>';
}
function _srConsStatus(sp, perDays) {
  return sp.how === 'meter' ? 'by Zählerstand · ' + _srN(sp.total) + ' measured' + (sp.gk ? ' · Grundkosten by days' : '')
    : 'by the days lived (' + sp.occ + ' of ' + perDays + ')' + (sp.missing.length ? ' · missing: ' + sp.missing.slice(0, 3).join(', ') + (sp.missing.length > 3 ? ' …' : '') : sp.meters.length ? '' : ' · no meters');
}

/* The tenants of the NK window — previews follow the draft, so a change shows at once */
function _srNkTens(c, d, rec, hvReady) {
  const calcRec = hvReady ? d : rec, sumOk = hvReady;
  const oy = _srOnYou(c, calcRec, sumOk);
  const tens = c.items.map(it => {
    const ti = _srTenInfo(c, it, calcRec, sumOk), id = String(ti.l.id);
    const v = ti.skipped ? null : ti.st.res ? ti.st.res.dir * ti.st.res.amount : ti.x && !ti.x.missing ? ti.x.saldo : null;
    const o = ti.kind === 'pausch' && oy ? oy.rows.find(x => x.kind === 'pausch' && x.id === id) : null;
    const res = o ? '<b>' + stEur(Math.max(0, o.onYou)) + '</b><small>' + (o.onYou >= 0 ? 'on you' : 'covered') + '</small>'
      : v === null ? '' : '<b class="' + (v > 0 ? 'is-g' : v < 0 ? '' : 'is-z') + '">' + stEur(Math.abs(v)) + '</b><small>' + (v > 0 ? 'pays you' : v < 0 ? 'gets back' : 'balanced') + '</small>';   // Nov 2026: your side
    const pill = ti.kind === 'pausch' ? (ti.skipped ? ['ok', 'no NK'] : ['grey', 'Pauschal']) : ti.kind === 'unlinked' ? ['grey', 'no tenant'] :
      ti.skipped ? ['grey', 'skipped'] : ti.k === 'settled' ? ['ok', 'settled'] : ti.k === 'sent' ? ['beige', 'sent ' + stDM(ti.st.res.date)] : ti.k === 'open' ? ['beige', 'to send'] : ['grey', 'waiting'];
    const sub = stDM(ti.l.from) + '–' + stDate(ti.l.to) + ' · ' + _srCnt(_srDays(ti.l.from, ti.l.to), 'day', 'days') + (ti.skipped ? ' · tap to undo' : '');
    const act = ti.kind === 'pausch' && !ti.skipped ? 'data-sr="nd" data-id="' + stEsc(id) + '"' : ti.kind === 'ten' ? 'data-sr="openTen" data-k="' + stEsc(c.ck) + '" data-id="' + stEsc(id) + '"' : '';
    const sub2 = o ? 'Pauschal · NK share ' + stEur(o.share) + ' − davon NK ' + stEur(o.covered) + (ti.skipped ? '' : ' · tap to mark as no NK')
      : ti.kind === 'pausch' && !ti.skipped ? 'Pauschal · tap to mark as no NK' : sub;
    return '<button class="sr-tenrow" ' + act + (act ? '' : ' disabled') + '><span class="sr-tenrow__m"><span class="sr-tenrow__n">' + stEsc(ti.name) + '</span><span class="sr-tenrow__s">' + stEsc(sub2) + '</span></span>' +
      '<span class="sr-tenrow__r">' + res + cxPill(pill[0], pill[1]) + '</span>' + (act ? '<i class="ti ti-chevron-right sr-tenrow__c" aria-hidden="true"></i>' : '') + '</button>';
  }).join('');
  // K2 (23): 'measured' only for a meter split or what the tenants' readings leave — a share by days says so (was: always 'measured')
  const consTxt = o => [o.consM ? 'consumption ' + stEur(o.consM) + ' (measured)' : '', o.consD ? 'consumption ' + stEur(o.consD) + ' (by days)' : ''].filter(Boolean).join(' · ');
  const leer = oy ? oy.rows.filter(x => x.kind === 'leer').map(o =>
    '<div class="sr-tenrow is-leer"><span class="sr-tenrow__m"><span class="sr-tenrow__n">Leerstand</span><span class="sr-tenrow__s">' +
      stEsc(stDM(o.from) + '–' + stDate(o.to) + ' · ' + _srCnt(o.days, 'day', 'days') + ' · fixed ' + stEur(o.fixed) + (consTxt(o) ? ' · ' + consTxt(o) : ' · no consumption')) + '</span></span>' +
    '<span class="sr-tenrow__r"><b>' + stEur(o.onYou) + '</b><small>on you</small>' + cxPill('grey', 'Leerstand') + '</span></div>').join('') : '';
  const tot = oy && oy.total > 0 ? '<div class="sr-onyou"><span>Not covered by tenants · on you</span><b>' + stEur(oy.total) + '</b>' +
    '<small>' + [oy.pausch > 0 ? 'Pauschal ' + stEur(oy.pausch) : '', oy.leer > 0 ? 'Leerstand ' + stEur(oy.leer) : ''].filter(Boolean).join(' + ') + '</small></div>' : '';
  return ((tens + leer) || '<p class="st-hint">No tenant with Kalt + NK in this period.</p>') + tot;   // Nov 2026: titled "Who carries it" above
}
function _srRefreshNkTens() {
  const host = document.getElementById('srNkTens'), c = _srCards[SR.modal && SR.modal.ck];
  if (!host || !c || !SR.draft) return;
  _srCollect();
  host.innerHTML = _srNkTens(c, SR.draft, _srRec(c.p, c.per), true);
  const per = _srPer(c, SR.draft), perDays = _srDays(per.from, per.to);
  document.querySelectorAll('#srCons [data-cons-st]').forEach(el => {          // consumption: how it is split now
    const p = SR.draft.positions[Number(el.dataset.consSt)], U = p ? _srUnitAmt(SR.draft, p, c.apt) : null;
    if (p && U !== null) el.textContent = _srConsStatus(_srConsSplit(c, SR.draft, p, U), perDays);
  });
}

/* K2 #62: while you type, a Grundsteuer under NK only (with an amount) strikes the automatic one through and unticks it, in place
   (nothing moves under your finger); renamed or cleared, it comes back. The count follows, as the totals do. */
function _srGsShow(d) {
  const X = (d.positions || []).map((p, i) => [p, i]).filter(([p]) => _srIsNkOnly(p));
  X.forEach(([p, i]) => {
    if (p.auto !== 'gs') return;
    const cb = document.querySelector('#srPanel [data-src="innk"][data-i="' + i + '"]'), r = cb && cb.closest('.ct-r'); if (!r) return;
    const gone = _srGsOut(p, d), on = p.nk !== false && !gone;
    cb.checked = on; cb.disabled = gone; r.classList.toggle('is-off', !on);
  });
  const cnt = document.querySelector('#srPanel [data-sr-cnt="x"]');
  if (cnt) cnt.textContent = X.filter(([p]) => _srInNk(p, d)).length + ' of ' + X.length;
}
function _srRefreshTotals() {
  const c = _srCards[SR.modal && SR.modal.ck]; if (!c || !SR.draft) return;
  _srCollect();
  const d = SR.draft, t = { u: 0, n: 0, hvnk: 0, x: 0 };
  (d.positions || []).forEach(p => {
    const v = _srSigned(p, _srAmtOf(d, p, c.apt));
    if (_srIsNkOnly(p)) { if (_srInNk(p, d)) t.x += v; } else { if (_srU(p, d)) t.u += v; else t.n += v; if (_srU(p, d) && p.nk !== false) t.hvnk += v; }
  });
  const set = (k, v) => { const el = document.querySelector('#srPanel [data-sr-tot="' + k + '"]'); if (el) el.textContent = stEur(cxR(v)); };
  _srGsShow(d);
  set('u', t.u); set('n', t.n); set('t', t.u + t.n); set('hvnk', t.hvnk); set('x', t.x); set('nk', t.hvnk + t.x);
  const hgEl = document.querySelector('#srPanel [data-srf="keys.hg_paid"]');
  if (hgEl) {
    const cl = cxR(t.u + t.n - (cxParse(hgEl.value) || 0));
    set('c', Math.abs(cl));
    const w = document.querySelector('#srPanel [data-sr-tot="cl"]'); if (w) w.textContent = cl > 0 ? 'Nachzahlung' : cl < 0 ? 'Guthaben' : 'balanced';
  }
}

/* View 2 · one tenant */
/* Money switch fields (Oct 2026): the day the money moved + the amount — used when switching on, editable afterwards.
   kind 'w' = WEG · 't' = tenant · amount only for a bank transfer (rent / Kaution: the date only) */
function _srPayFields(kind, ck, tid, date, amount, withAmt) {
  const at = 'data-k="' + stEsc(ck) + '"' + (tid ? ' data-id="' + stEsc(tid) + '"' : '') + (kind === 'w' ? ' data-w="1"' : '');
  return '<div class="mx-pay">' +
    '<label class="mx-f"><span>On</span><input type="date" data-srpay="date" ' + at + ' value="' + stEsc(date || '') + '"/></label>' +
    (withAmt ? '<label class="mx-f"><span>Amount</span><span class="mx-amt"><input inputmode="decimal" autocomplete="off" data-srpay="amt" ' + at + ' value="' + stEsc(cxE2(amount || 0)) + '"/><em>€</em></span></label>' : '') + '</div>';
}
const _srPayVal = f => { const el = document.querySelector('#srPanel [data-srpay="' + f + '"]'); return el ? el.value : null; };
/* A change in the fields after the switch is on: the same booking moves / changes (never a second one) */
async function _srPayEdit(el) {
  const weg = el.dataset.w === '1', x = _srSetCtx(el.dataset.k, weg ? null : el.dataset.id, weg);
  if (!x || !x.st || !x.st.res || x.st.k !== 'erledigt') return;                 // not settled yet: used when you flip the switch
  const date = _srD(_srPayVal('date')) || cxToday(), res = x.st.res, kt = weg ? null : _srKauOf(x);
  if (!weg && res.via && res.via !== 'zahlung' && !kt && !(res.via === 'kaution' && x.st.booking)) {
    try { await _stConfirmSettled(x.l, res.via, date); } catch (err) { stSay('Could not save — ' + (err.message || err)); return; }
    ctlSettlementInvalidate(); stSay('Date saved'); _srAfterSettle(x); return;
  }
  // K1: with the part of the Kaution held back the amount is the transfer (_srSetAmount books held part ± transfer)
  await _srSetAmount(el.dataset.k, weg ? null : el.dataset.id, weg, _srPayVal('amt') ?? cxE2(kt ? Math.abs(_srKauT(kt, x.st.booking)) : res.amount), null, date);
}

function _srTenView(c) {
  // Oct 2026 · one level: amount on top · "Letter sent" and "Paid back / Received" as switches · details below
  const rec = _srGewMark(c, _srRec(c.p, c.per)), sum = _srRecSummary(rec, c.apt);
  SR._gvDrawn = { ck: c.ck, gv: !!(rec && rec._gv) };      // Gewerbe Verwaltung as this pop-up shows it (_srGewDrawn)
  const it = c.items.find(x => String(x.r.id) === String(SR.modal.tid));
  if (!it) return stMHead('Tenant', '', 'calc', 'data-sr="close"') + '<div class="srm__b mx-b"><p class="cx-empty">Not found.</p></div>';
  const ti = _srTenInfo(c, it, rec, sum.ok && (_srJaDone(rec, sum) || !!_srLine(c, it).state.res)), x = ti.x;
  const ini = String(ti.name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const first = String(ti.name || '').split(/\s+/)[0] || ti.name;
  const head = stMHead(ti.name, c.p.name + ' · NK ' + c.per.label, { ini, bg: '#F6E3E3', fg: '#8A4040' }, 'data-sr="close"');
  if (!x) return head + '<div class="srm__b mx-b">' + stMHero({ tone: 'none', label: 'NK-Abrechnung ' + c.per.label, amount: null, sub: 'calculated once the Hausgeld-Jahresabrechnung is complete' }) + '</div>';
  const idAttr = 'data-k="' + stEsc(c.ck) + '" data-id="' + stEsc(String(ti.l.id)) + '"';
  if (ti.skipped) {
    return head + '<div class="srm__b mx-b">' + stMHero({ tone: 'zero', label: 'This NK is skipped', amount: null, sub: 'no letter and no result – it counts as done' + (ti.ts.settle_note ? ' · ' + ti.ts.settle_note : '') }) +
      '<div class="tp-acts" style="margin-top:12px">' + stTpBtn('data-sr="setUndo" ' + idAttr, 'arrow-back-up', 'Bring it back', false) + '</div></div>';   // Nov 2026: labelled
  }
  const ts = x.ts, sent = !!ti.st.res, settledT = ti.k === 'settled', date = _srLetterDate(ts), days = _srNum(ts.days) ?? 30, via = _srViaOf(x);
  SR.sign = _srSign(x);
  const perC = _srPer(c, rec);
  const v = sent ? ti.st.res.dir * ti.st.res.amount : x.saldo;           // > 0 the tenant pays you
  // K2 (38): a sent line shows its letter's figures — costs, Vorauszahlungen, result (_srAsSent) — in the bars and the
  // Calculation; a letter sent before (nothing kept): the calculation as it is
  const fx = sent ? _srAsSent(ti) : null, F = fx || { sum: x.sum, vz: x.vz, saldo: x.saldo, src: _srVzSrc(x) }, calcMiss = !fx && !!x.missing;
  const hero = stTpHero({ tone: v > 0.004 ? 'get' : v < -0.004 ? 'pay' : 'zero',
    label: v > 0.004 ? first + (settledT ? ' paid you' : ' pays you') : v < -0.004 ? first + (settledT ? ' got back' : ' gets back') : 'All even',
    amount: Math.abs(v) < 0.005 ? 0 : v, sub: calcMiss ? 'some costs are still missing' : '', settled: settledT,
    bars: [['Costs', F.sum, '#E3B9A6'], ['Paid', F.vz, '#A9BFD3']] });                // Nov 2026: why, at a glance
  // ── Nov 2026 · steps with labelled buttons (no unlabelled switches) · the PDF is a real button
  const late = !sent && perC.frist && date > perC.frist && x.saldo > 0;
  const how = { zahlung: 'bank transfer', miete: 'with the rent', kaution: 'via Kaution' };
  // K1: no "Settle by" any more — the way follows by itself (part of the Kaution held back → with the Kaution, else bank transfer)
  // With the Kaution the Money step is the real transfer T = NK result − held part (a balanced result: the held part goes back)
  const resVia0 = sent ? (ti.st.res.via || 'zahlung') : via, kau = resVia0 === 'kaution' && x.einbehalt > 0;
  const T = kau ? cxR(v - x.einbehalt) : null;
  const kLost = sent && !settledT && _srKauLost(ti.st.res);   // fin2: the held part is not known (Kaution not read) — nothing to tap
  // a balanced result sent with a held part that the Kaution card no longer holds (given back there): nothing moves — the
  // step stays so the line can be settled ('Done', confirmed without a booking) (was: no step, the line stayed 'sent')
  const kauGone = sent && !settledT && !kau && !kLost && resVia0 === 'kaution' && Math.abs(v) < 0.005;
  const hasMoney = Math.abs(v) >= 0.005 || kau || kauGone;
  // K2: sent with 'NK-Abrechnung erstellen' (Dashboard) → that archived letter opens, not one drawn from this calculation
  const manL = sent && ti.st.res.db && ti.st.res.db.source === 'manual' ? (SR.letters || []).find(l => l.app === 'manual' && Number(l.property_id) === Number(c.p.id) && String(l.tenant_id || '') === String(it.r.tenant_id || '') && _srD(l.period_from) === _srD(it.r.period_from)) : null;
  const pdf = manL ? stTpBtn('data-sr="letterOpen" data-id="' + stEsc(manL.id) + '"', 'file-text', 'Open letter (PDF)', false, false)
    : stTpBtn('data-sr="pdf" data-cc-pdf="1"', 'file-text', 'Open letter (PDF)', false, !!x.missing && !_srSentLetter(c, it, ti.ts));   // K2 (38): the copy kept opens (_srPdf)
  const s1 = { n: 1, state: sent ? 'done' : 'open', title: 'Letter',
    sub: sent ? 'sent ' + stDate(ti.st.res.date) : x.missing ? '<span class="neg">some costs are still missing</span>'
      : 'not sent yet · Frist ' + stDate(perC.frist) + (late ? ' · <span class="neg">Frist passed</span>' : ''),
    undo: sent && !settledT ? '<button type="button" class="tp-undo" data-sr="reopen">undo</button>' : '',
    body: sent ? '<div class="tp-acts">' + pdf + '</div>' : _srKauWait(ti.st, ti.t) ? '' : '<div class="tp-acts">' + pdf + stTpBtn('data-sr="send"', 'check', 'Mark as sent', true, !!x.missing || _srBusy.get(_srLineKey(c, it)) === 'send') + '</div>' };
  let s2 = null;
  if (hasMoney) {
    const resVia = resVia0, b = ti.st.booking;
    // K1: with a held part (a balanced result too) the date and the amount of the one real transfer, prefilled
    // fin2: nothing moves (the result = the held part, T = 0) → no amount, as in Casa Castel (the tap books the held part)
    const payBox = sent && !settledT && !kLost ? _srPayFields('t', c.ck, String(ti.l.id), b ? _srD(b.invoice_date) : (_srD(it.r.paid_date) || cxToday()), kau ? Math.abs(T) : b ? cxR(b.amount) : ti.st.res.amount, resVia === 'zahlung' || (kau ? Math.abs(T) >= 0.005 : resVia === 'kaution' && Math.abs(v) >= 0.005)) : '';
    const kauSay = kauGone ? 'Nothing held back any more · nothing to transfer' : !kau ? '' : T < -0.004 ? 'You pay back ' + stEur(-T) : T > 0.004 ? first + ' transfers ' + stEur(T) : 'You keep ' + stEur(x.einbehalt) + ' of the Kaution';
    s2 = { n: 2, state: settledT ? 'done' : sent ? 'open' : 'wait', title: 'Money',
      sub: settledT ? stEsc(_srSettledTxt(ti, false) || 'settled') : sent ? stEsc(kauSay || (v > 0 ? first + ' pays you ' : first + ' gets back ') + stEur(Math.abs(v)) + ' · ' + how[resVia]) : 'after the letter',
      undo: settledT ? '<button type="button" class="tp-undo" data-sr="setUndo" ' + idAttr + '>undo</button>' : '',
      body: sent && !settledT && !kLost ? payBox + '<div class="tp-acts">' + stTpBtn('data-sr="payOn" ' + idAttr, 'check', kauGone || (kau && Math.abs(T) < 0.005) ? 'Done' : (kau ? T >= -0.004 : v > 0) ? 'Received' : 'Paid back', true) + '</div>' : '' };
  }
  // ── calculation · one right-hand column for every amount
  const since = _srBought(c.p);
  const perRow = SR.perEdit && !sent
    ? '<div class="sr-peredit"><div class="sr-grid2"><label class="st-f"><span class="st-f__l">From</span><input class="st-in" type="date" id="srTpF" value="' + stEsc(_srD(it.r.period_from)) + '"/></label>' +
      '<label class="st-f"><span class="st-f__l">To</span><input class="st-in" type="date" id="srTpT" value="' + stEsc(_srD(it.r.period_to)) + '"/></label></div>' +
      '<div class="sr-peredit__b"><button class="cx-link" data-sr="tenPerCancel">Cancel</button><button class="cx-link sr-acc" data-sr="tenPerSave">Save</button></div></div>'
    : stTpRow({ title: 'Period', sub: _srCnt(x.tDays, 'day', 'days') + ' · this NK only', value: stEsc(stDM(x.from) + '–' + stDate(x.to)), act: sent ? '' : 'data-sr="tenPerEdit"', icon: sent ? '' : 'pencil' });
  const vzSrc = F.src || _srVzSrc(x);
  const vzAlt = [];
  if (!sent && x.vzIst !== null && (x.vzOv !== null || Math.abs(x.vz - x.vzIst) >= 0.01)) vzAlt.push(['ist', 'Controlling ' + stEur(x.vzIst)]);
  if (!sent && x.vzSoll !== null && Math.abs(x.vz - x.vzSoll) >= 0.01) vzAlt.push(['soll', 'Contract ' + stEur(x.vzSoll)]);
  let lines = '';
  const costL = fx ? fx.lines : x.lines.map(ln => _srLnTxt(x, ln).concat([ln.amt, ln]));   // K2 (38): sent → the lines of its letter
  for (const [label, small, amt, ln] of costL) {
    const direct = !!ln && ln.pos.split === 'mieter';
    lines += '<div class="sr-cl"><span class="sr-cl__t">' + stEsc(label) + '<small>' + stEsc(small) + '</small></span>' +
      (direct && !sent ? '<label class="cx-f sr-in-s"><input type="text" inputmode="decimal" data-srt="direct.' + stEsc(ln.pos.id) + '" value="' + stEsc(_srE2in(ts.direct && ts.direct[ln.pos.id])) + '" aria-label="' + stEsc(label) + ' for this tenant"><span>€</span></label>'
                       : '<span class="sr-cl__v">' + (amt === null ? '<em class="sr-miss">missing</em>' : stEur(amt)) + '</span>') + '</div>';
  }
  const calc = perRow +
    (since && perC.from < since && x.from >= since && !sent ? '<p class="sr-hint2">Bought on ' + stDate(since) + ': if ' + stEsc(ti.name) + ' already lived there before, extend the period to ' + stDM(perC.from) + ' – the NK covers the whole year.</p>' : '') +
    // K2 (38): costs corrected since the letter went out → its row says 'as sent' (the lines below are the letter's)
    '<details class="tp-fold"' + (calcMiss ? ' open' : '') + '><summary>' + stTpRow({ title: 'Costs', sub: (fx && Math.abs(fx.sum - x.sum) >= 0.005 ? 'as sent' : stEsc(first) + '’s share') + ' · ' + costL.length + (costL.length === 1 ? ' item' : ' items'), value: stEur(F.sum), vAttr: 'data-sr-sum', icon: 'chevron-down' }) + '</summary>' +
      '<div class="sr-calc tp-fold__b">' + lines + '</div></details>' +
    stTpRow({ title: '− Vorauszahlungen', sub: stEsc(vzSrc) + (sent ? '' : ' · editable'),
      value: sent ? stEur(F.vz) : '<label class="tp-in"><input type="text" inputmode="decimal" data-srt="vz" value="' + stEsc(cxE2(x.vz)) + '" aria-label="Vorauszahlungen"><em>€</em></label>' }) +
    (vzAlt.length ? '<div class="sr-vzalt"><span>use instead:</span>' + vzAlt.map(([k, t]) => '<button class="sr-vzalt__b" data-sr="vzUse" data-v="' + k + '">' + stEsc(t) + '</button>').join('') + '</div>' : '') +
    (x.pre ? '<p class="sr-hint2">Before the purchase (' + stDM(x.pre.from) + '–' + stDate(x.pre.to) + '): ' + stEur(x.pre.soll) + ' per contract – check with the seller.</p>' : '') +
    stTpRow({ title: '= ' + (F.saldo > 0 ? first + ' pays you' : F.saldo < 0 ? first + ' gets back' : 'all even'), value: stEur(Math.abs(F.saldo)), vAttr: 'data-sr-res', tone: F.saldo > 0 ? 'pos' : F.saldo < 0 ? 'neg' : '', tot: true }) +
    // the transfer the letter names (T = 0: 'nothing to transfer'); once settled what really moved, as in Casa Castel
    (x.einbehalt > 0 ? stTpRow({ title: 'Kaution held back', sub: stEsc(_srKauRowTxt(ti, cxR(F.saldo - x.einbehalt), settledT)), value: stEur(x.einbehalt) }) : '');
  // ── letter details: one folded line with ✓ complete / what is missing (opens by itself when something is missing)
  let letter = '';
  if (!sent) {
    const addr = _srAddrOf(c, it, x, ts, false);
    const moved = _srMovedOut(ti.t), miss = _srChecks(c, it, rec, x).length > 0;
    const lsub = (addr.split('\n').filter(Boolean).slice(0, 2).join(', ') || 'address missing') + ' · ' + stDate(date) + ' · ' + _srCnt(days, 'day', 'days');
    letter = stTpLbl('mail', '#FAF0DC', '#854F0B', 'Letter') + '<div class="tp-card"><details class="tp-fold tp-letter"' + (SR.briefOpen || miss ? ' open' : '') + '><summary>' +
      '<div class="tp-r"><span class="tp-r__m"><b>Letter details <span data-sr-check>' + _srCheckHtml(c, it, rec, x) + '</span></b><small>' + stEsc(lsub) + '</small></span><span class="tp-r__v"></span><span class="tp-r__i"><i class="ti ti-chevron-down" aria-hidden="true"></i></span></div></summary>' +
      '<div class="tp-form">' +
      '<label class="tp-f"><span>Address' + (moved ? ' · new address after moving out' : '') + '</span><textarea class="st-in sr-ta" rows="2" data-srt="addr">' + stEsc(addr) + '</textarea></label>' +
      // K1: also when the part of the Kaution held back is more than the Nachzahlung — the rest goes back by transfer
      (cxR(x.einbehalt - x.saldo) > 0 ? '<label class="tp-f"><span>Tenant IBAN · for the ' + (x.einbehalt > 0 ? 'money back' : 'Guthaben') + '</span><input class="st-in" data-srt="iban" value="' + stEsc(ts.iban || '') + '" placeholder="DE…"/></label>' : '') +
      '<div class="tp-g2"><label class="tp-f"><span>Letter date</span><input class="st-in" type="date" data-srt="date" value="' + stEsc(date) + '"/></label>' +
        '<label class="tp-f"><span>Pay within (days)</span><input class="st-in" inputmode="numeric" data-srt="days" value="' + days + '"/></label></div>' +
      (!moved ? '<div class="tp-g2"><label class="tp-f"><span>New NK / month</span><span class="st-amt"><input class="st-in" inputmode="decimal" data-srt="new_vz" value="' + stEsc(_srE2in(ts.new_vz)) + '"/><span>€</span></span></label>' +
        '<label class="tp-f"><span>from</span><input class="st-in" type="date" data-srt="new_vz_from" value="' + stEsc(ts.new_vz_from || '') + '"/></label></div>' : '') +
      '<label class="tp-f"><span>Anlage</span><input class="st-in" data-srt="anlagen" value="' + stEsc(_srAnlOf(rec, ts, false)) + '"/></label></div></details></div>';
  }
  return head + '<div class="srm__b mx-b tp-b">' + hero + stTpSteps([s1, s2]) +
    stTpLbl('calculator', '#E6EEF6', '#2F5470', 'Calculation') + '<div class="tp-card">' + calc + '</div>' + letter +
    (sent ? '' : '<button class="mx-skip" data-sr="settle" ' + idAttr + ' data-skip="1">Skip this NK-Abrechnung</button>') + '</div>';
}

/* View 3 · settle one line (tenant NK or WEG result) — the same settle line as in the Tenants / Hausgeld sheets */
function _srSettleView(c) {
  const m = SR.modal, weg = !!m.weg, x = _srSetCtx(c.ck, m.tid, weg);
  if (!x) return _srHead4('Settle', '', 'back') + '<div class="srm__b"><p class="cx-empty">Not found.</p></div>';
  const title = 'Settle – ' + (weg ? 'Hausgeld · WEG' : x.ti.name), sub = (weg ? 'Hausgeld ' : 'NK ') + c.per.label + ' · ' + c.p.name;
  let body;
  if (x.ti && x.ti.skipped) {
    body = '<div class="srm__state is-ok"><span><i class="ti ti-check" aria-hidden="true"></i> Skipped · counts as done</span><span class="srm__state-a">' +
      '<button class="cx-link" data-sr="setUndo" data-k="' + stEsc(c.ck) + '" data-id="' + stEsc(String(m.tid)) + '">undo</button></span></div>';
  } else {
    const o = _srSetObj(c, x.st, x.ti, weg);
    body = o ? '<div class="srm__card st-sg">' + stSetRow(o) + '</div>' : '<p class="cx-empty">Nothing to settle – the result is balanced.</p>';
  }
  return _srHead4(title, sub, 'back') + '<div class="srm__b"><div class="srm__one srm__narrow">' + body +
    '<p class="st-hint">What you type goes to Controlling on the day you tap Settled. 0 € counts as done.</p></div></div>';
}

/* The line behind a settle button: card, line, state, tenant info */
function _srSetCtx(ck, tid, weg) {
  const c = _srCards[ck]; if (!c) return null;
  const rec = _srRec(c.p, c.per), sum = _srRecSummary(rec, c.apt);
  if (weg) { if (!c.weg) return null; const l = _srLine(c, c.weg); return { c, it: c.weg, l, st: l.state, ti: null, rec }; }
  const it = c.items.find(x => String(x.r.id) === String(tid)); if (!it) return null;
  const ti = _srTenInfo(c, it, rec, sum.ok);
  return { c, it, l: ti.l, st: ti.st, ti, rec };
}
/* One settle line for stSetRow — null when there is nothing to settle (balanced, no result yet for a WEG line) */
function _srSetObj(c, st, ti, weg, idx) {
  const res = st && st.res;
  if (idx === undefined || idx === null) idx = (window._ctrl.properties || []).filter(p => p.active && p.id !== CASA_PROP_ID).sort(stPropOrder).findIndex(p => p.id === c.p.id);
  const tid = ti ? String(ti.it.r.id) : '';
  const key = weg ? 'w:' + c.ck : 't:' + c.ck + ':' + tid;
  const base = { key, ns: 'sr', attrs: 'data-k="' + stEsc(c.ck) + '"' + (weg ? ' data-w="1"' : ' data-id="' + stEsc(tid) + '"'),
    av: stAv(idx), ab: stAbbr(c.p.name), name: weg ? c.p.name : ti.name, party: weg ? 'WEG' : 'tenant',
    sub: weg ? 'WEG · ' + stPer(c.per.from, c.per.to) : c.p.name + ' · ' + stPer(ti.l.from, ti.l.to),
    openAttr: weg ? 'data-sr="openHv" data-k="' + stEsc(c.ck) + '"' : 'data-sr="openTen" data-k="' + stEsc(c.ck) + '" data-id="' + stEsc(tid) + '"' };
  if (!res) {
    if (weg || !ti.x || ti.x.missing || Math.abs(ti.x.saldo || 0) < 0.005) return null;
    return Object.assign(base, { state: 'locked', dir: ti.x.saldo > 0 ? 1 : -1, soll: Math.abs(ti.x.saldo), lockText: 'Send the NK letter first' });
  }
  if (!res.amount || !res.dir) return null;
  const b = st.booking, done = st.k === 'erledigt';
  return Object.assign(base, { state: SR.setEdit === key ? 'edit' : done ? 'settled' : 'open', dir: res.dir, soll: res.amount,
    sub: base.sub + (res.via === 'kaution' && ti.x && ti.x.einbehalt > 0 ? ' · offset with the Kaution-Einbehalt ' + stEur(ti.x.einbehalt) : ''),   // B20
    ist: b ? cxR(b.amount) : done ? res.amount : null, date: b ? _srD(b.invoice_date) : null,
    note: done && !b && SR.setEdit !== key ? ({ kaution: 'Settled via Kaution', miete: 'Settled with the rent', hausgeld: 'Settled with the Hausgeld' }[res.via] || null) : null });
}
/* K1 (C11, R2): a result settled with the part of the Kaution held back → { E: the held part, T: the bank transfer the
   letter names (+ the tenant transfers the rest · − you pay back) }, else null */
function _srKauOf(x) {
  const res = x && x.st && x.st.res;
  if (!res || res.via !== 'kaution' || !x.it || !x.it.r || !x.it.r.tenant_id) return null;
  const E = _srEinbehalt(x.it.r);
  return E > 0 ? { E, T: cxR((res.dir || 0) * (res.amount || 0) - E) } : null;
}
/* fin2: the Kaution rows could not be read on this page (none read yet) — a result settled with the Kaution cannot be told from
   one without a held part, so its Money step offers no amount and no button until a load has read them (was: the amount typed
   was booked as the whole result: +150 instead of +450, −350 instead of −50) */
const _srKauLost = res => !!SR.kauLost && !!res && res.via === 'kaution';
/* S3: … and a letter not sent yet: a tenant who moved out may have a part held back, so his letter is not offered (no PDF,
   no Mark as sent — it would ask the whole result by bank) until the rows are read. His sheet reads them again when it
   opens, once, silently: read → the page and the sheet are drawn again with the held part */
const _srKauWait = (st, t) => !!SR.kauLost && !(st && st.res) && _srMovedOut(t);
async function _srKauAgain(m) {
  if (!SR.kauLost || !m || m._kau) return;
  m._kau = true;
  try {
    const k = await _ctlSupa.from('rnt_kaution').select('*');
    if (k.error || !SR.kauLost) return;
    SR.kaution = {}; (k.data || []).forEach(x => { if (x.tenant_id) SR.kaution[String(x.tenant_id)] = x; });
    SR.kauLost = false;
  } catch (e) { return; }
  if (ST.tab === 'rentals') stRenderRentals();
}
/* … and the ONE booking it makes, the NK result as it really happened (+ income · − expense, never clamped or turned):
   the part held back + what the tenant transferred − what you paid back (t: the transfer typed on the Money step).
   300 held · Nachzahlung 200, 100 paid back → +200 · Nachzahlung 450, 150 received → +450 (100 → +400, 0 → +300) ·
   Guthaben 50, 350 paid back → −50 (200 → +100, nothing → +300) · balanced, 300 paid back → 0 (nothing booked) */
const _srKauB = (k, t) => cxR(k.E + (k.T < -0.004 ? -1 : 1) * t);
/* The transfer that really moved, back from a booking (signed as T) — the done text is built from it */
const _srKauT = (k, b) => cxR((b ? _cxAbrDir(b) * (Number(b.amount) || 0) : 0) - k.E);
/* The 'Kaution held back' row of the Calculation: the transfer T the letter names (none: 'nothing to transfer'); once settled
   what really moved — back from the booking as the Money step says it (balanced, no booking: the held part went back) —
   in the words of Casa Castel (scKauRowTxt) */
function _srKauRowTxt(ti, T, done) {
  const r = ti.st && ti.st.res, bk = ti.st && ti.st.booking, kt = done && r ? _srKauOf({ st: ti.st, it: ti.it }) : null;
  const moved = !!kt && (!!bk || !r.dir || !r.amount), tr = moved ? _srKauT(kt, bk) : T;
  if (Math.abs(tr) < 0.005) return moved ? 'nothing transferred' : 'nothing to transfer';
  return moved ? (tr > 0 ? 'received ' : 'paid back ') + stEur(Math.abs(tr)) : (tr < 0 ? 'pay back to the tenant ' : 'tenant still pays ') + stEur(Math.abs(tr));
}
/* K1 (C4): an older WEG result "with the Hausgeld" booked as received → its record keeps 'zahlung' (and the open draft) */
async function _srWegViaPaid(x) {
  const rec = x.rec; if (!rec || rec.weg_via !== 'hausgeld') return;
  rec.weg_via = 'zahlung';
  if (SR.draft && SR.draft._ck === x.c.ck) SR.draft.weg_via = 'zahlung';
  await srSaveRow(rec, null, ['weg_via']);
}
/* Settled: the typed amount (0 is fine) → booking in Controlling today → the line is done */
async function _srSetAmount(ck, tid, weg, raw, btn, when) {
  const x = _srSetCtx(ck, tid, weg); if (!x) return;
  const res = x.st.res, kt = weg ? null : _srKauOf(x);       // K1: with the part of the Kaution held back (a balanced result too)
  if (!weg && _srKauLost(res)) return;                       // fin2: never booked as the whole result while the held part is not known
  if (!res || (!res.amount && !kt)) { stSay('Nothing to settle'); return; }
  const s = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!s) { stSay('Type the amount – 0 is fine'); return; }
  const parsed = cxParse(s);
  if (parsed === null || isNaN(parsed)) { stSay('That amount is not a number'); return; }
  // K1 (R2): with a held part the typed amount is the transfer → the booking = held part ± transfer, its sign kept: in the
  // result's direction (a minus amount when the money went the other way); a balanced result: where the money went
  const kv = kt ? _srKauB(kt, parsed) : null, bdir = kt && !res.dir ? (kv < 0 ? -1 : 1) : res.dir;
  const amt = kt ? cxR(res.dir ? res.dir * kv : Math.abs(kv)) : cxR(Math.abs(parsed)), b = x.st.booking || x.st.stale || null;   // K2 (31): a booking the other way round is turned
  const own = !kt || (!!res.dir && amt > 0);                 // your own entry in Controlling: never for a minus / balanced one
  let date = _srD(when) || cxToday(), linkedManual = null, took = null;
  if (btn) btn.disabled = true;
  const kau = res.via === 'kaution';                         // K1 (C6): a Kaution result stays one — it is booked as it is
  try {
    if (res.via !== 'zahlung' && !kau) {
      await _ctlSupa.from('abr_results').update({ settle_via: 'zahlung' }).eq('id', res.id); res.db.settle_via = 'zahlung';
      await _stUpsertSettlement(x.l, { settled_via: 'zahlung' });
      if (weg && res.via === 'hausgeld') await _srWegViaPaid(x);   // K1 (C4): the record says so too — the next autosave keeps it
    }
    const label = weg ? 'Hausgeld ' + x.c.per.label + ' · ' + (res.dir > 0 ? 'Guthaben from WEG' : 'Nachzahlung to WEG')
                      : 'NK ' + x.c.per.label + ' · ' + (x.ti ? _srTName(x.ti.t) : '') + ' · ' + (res.dir > 0 ? 'Nachzahlung' : res.dir ? 'Guthaben' : 'balanced');
    let mine = null;
    // K2: also for a booking the other way round (stale): your own entry in the new direction is the payment — the apps'
    // booking goes and your entry is linked (turning it as well counted the money twice)
    if (b && amt && own && ((Number(b.direction) === 1 ? 1 : -1) === res.dir || b === x.st.stale) && _stIsOwnBooking(b) && (mine = await _stFindOwnEntry(x.c.p.id, res, amt, weg))) {
      // C3c (as in Controlling): a typo corrected — the apps' booking gets the amount of your own unlinked entry → that
      // booking goes and your entry is the payment again (it counted twice: the corrected booking and your entry)
      await ctlDeleteOneTime(b.id);
      window._src.abrPay = (window._src.abrPay || []).filter(o => o.id !== b.id);
    }
    if (kt && !res.dir && Math.abs(kv) < 0.005) {
      if (b) await _stUndoBooking(b);                        // K1: balanced and the held part went back in full → nothing is booked
    } else if (b && !mine) {
      // Nov 2026 fix: the result changed direction since it was paid → its booking turns too (it kept the old one:
      // Controlling counted the money the wrong way and showed it on both sides)
      const f = { amount: amt, invoice_date: date };
      if ((Number(b.direction) === 1 ? 1 : -1) !== bdir) Object.assign(f, { direction: bdir, item: label });
      const d = await ctlUpdateOneTime(b.id, f);
      const i = (window._src.abrPay || []).findIndex(o => o.id === b.id); if (i >= 0) window._src.abrPay[i] = d;
    } else if (amt && own && (took = await _stTakeOwnEntry(x.c.p.id, res, amt, weg, mine))) {   // #6: already typed in Controlling → link it, no 2nd booking
      // C3c: the WEG line too — your own entry (also one you unlinked before, as Controlling's Soll does) · other years too
      linkedManual = took.o; date = String((took.row || linkedManual).invoice_date || date).slice(0, 10);
      if (took.row.id !== linkedManual.id) linkedManual = null;             // #1: booked meanwhile elsewhere → that booking is the payment
    } else {
      const d = await ctlAbrAdd({ property_id: x.c.p.id, invoice_date: date, item: label, amount: amt,
        kind: weg ? 'Hausgeldabrechnung' : 'NK-Abrechnung', direction: bdir, source_ref: 'abr:' + res.id });   // #1: booked meanwhile → that booking
      date = String(d.invoice_date || date).slice(0, 10);
    }
    await _stConfirmSettled(x.l, kau ? 'kaution' : 'zahlung', date);
  } catch (err) { stSay('Could not save — ' + (err.message || err)); if (btn) btn.disabled = false; return; }
  SR.setEdit = null; ctlSettlementInvalidate(); stSay(linkedManual && !weg ? 'Settled · linked to your entry in Controlling from ' + stDate(date) : 'Settled');
  _srAfterSettle(x);
}
/* Back to open: the booking in Controlling goes too (a skipped NK comes back as open) */
async function _srSetUndo(ck, tid, weg) {
  const x = _srSetCtx(ck, tid, weg); if (!x) return;
  const b = x.st.booking, skipped = !!(x.ti && x.ti.skipped);
  if (!(await stConfirm({ title: 'Back to open?', ok: 'Back to open',
    text: _stUndoText(b, stDe, v => stEur(cxR(v))) }))) return;
  try {
    if (skipped) await _stUpsertSettlement(x.l, { status: 'offen' });
    else {
      // K1: a Kaution result's line goes back to sent FIRST, then its booking — a failed second write never leaves it
      // 'settled' without its booking (it read as an older one confirmed 'via Kaution': a 0 € information row)
      const kauLine = !!(x.st.res && x.st.res.via === 'kaution');
      if (kauLine) await _stUpsertSettlement(x.l, { status: 'verschickt' });
      if (b) await _stUndoBooking(b);                                // own booking removed · your own entry only unlinked
      // K1 (C6): the way stays as stored — with the Kaution / with the rent is never turned into a bank transfer of the
      // full amount (the held part stays used once, nothing is counted twice)
      if (!kauLine) await _stUpsertSettlement(x.l, { status: 'verschickt' });   // back to sent: waiting again
    }
  } catch (err) { stSay('Could not undo — ' + (err.message || err)); return; }
  SR.setEdit = null; ctlSettlementInvalidate(); stSay('Back to open');
  if (SR.modal && SR.modal.view === 'tenant' && x.it && x.it.r && _srShowsTen(ck, tid, x.it.r.id)) {   // C6: not another tenant's pop-up opened meanwhile
    const again = _srYearModel(SR.year).find(y => y.ck === ck);
    const nit = again && again.items.find(y => y.r.tenant_id && x.it.r.tenant_id && String(y.r.tenant_id) === String(x.it.r.tenant_id) && _srD(y.r.period_from) === _srD(x.it.r.period_from));
    if (nit) SR.modal.tid = String(nit.r.id);
  }
  stRenderRentals();
}
/* Skip this NK (no letter, no result) — counts as done, undo brings it back */
async function _srSkipNk(ck, tid) {
  const x = _srSetCtx(ck, tid, false); if (!x) return;
  const key = _srLineKey(x.c, x.it); if (_srBusy.has(key)) return;                  // C6: a save of this line is on its way
  if (!(await stConfirm({ title: 'Skip this NK?', ok: 'Skip', text: 'No letter and no result – it counts as done. You can undo it later.' }))) return;
  if (_srBusy.has(key)) return;
  _srBusy.set(key, 'skip');
  let row;
  try {
    const res = x.st.res, b = x.st.booking;
    if (b) await _stUndoBooking(b);                             // own booking removed · your own entry only unlinked
    if (res) { await _ctlSupa.from('abr_results').update({ status: 'storniert' }).eq('id', res.id); res.db.status = 'storniert'; }
    row = await _stUpsertSettlement(x.l, { status: 'nicht durchgeführt', amount: null, direction: null, settled_via: null, result_id: null });
  } catch (err) { stSay('Could not save — ' + (err.message || err)); return; }
  finally { _srBusy.delete(key); }
  ctlSettlementInvalidate(); stSay('Skipped');
  if (_srShowsTen(ck, tid)) SR.modal.tid = String(row.id);    // C6: the line got its stored id — its pop-up stays on it (was: 'Not found')
  stRenderRentals();
}
/* After Settled: a settle window goes back to where it came from; a sheet stays open */
function _srAfterSettle(x) {
  const m = SR.modal;
  if (m && m.view === 'settle') {
    SR.modal = m.from === 'tracker' ? null : Object.assign({}, m, { view: m.back || 'nk' });
    if (SR.modal && SR.modal.view === 'tenant' && x.it && x.it.r) {           // the line id may have changed (virtual → stored)
      const again = _srYearModel(SR.year).find(y => y.ck === m.ck);
      const nit = again && again.items.find(y => y.r.tenant_id && x.it.r.tenant_id && String(y.r.tenant_id) === String(x.it.r.tenant_id) && _srD(y.r.period_from) === _srD(x.it.r.period_from));
      if (nit) SR.modal.tid = String(nit.r.id);
    }
  }
  stRenderRentals();
}

/* Save ① Jahresabrechnung */
async function _srHvSave4(btn, thenView) {
  _srCollect();
  const d = SR.draft, c = _srCards[SR.modal.ck]; if (!d || !c) return;
  // custom rows: match a catalogue name, else keep as "Sonstige"
  d.positions = (d.positions || []).filter(p => p.kind && (_srNum(p.amount) !== null || _srUnitAmt(d, Object.assign({}, p, { amount: null }), c.apt) !== null))
    .map(p => {
      if (p.label && !p.auto) { const k = _srByName(p.label); if (k) { p.kind = k.k; p.u = k.u; p.label = null; } }   // K2 (24): one rule with _srNamed (Dec 2026: not an automatic row)
      return p;
    });
  if (!d.period_from || !d.period_to || d.period_to < d.period_from) { stSay('Period: “to” is before “from”'); return; }
  if (_srDays(d.period_from, d.period_to) > 366) { stSay('More than 12 months: enter one Abrechnung per year'); return; }
  if (d.weg_direction && !(_srNum(d.weg_amount) > 0)) { stSay('Please enter the amount of the WEG result'); return; }
  if (!d.weg_direction) { d.weg_amount = null; d.weg_due = null; }
  if (d.weg_direction && !d.weg_via) d.weg_via = 'zahlung';
  const hgDef = _srHausgeldPaid(c, d);
  if (_srNum(d.keys.hg_paid) !== null && Math.abs(_srNum(d.keys.hg_paid) - hgDef) < 0.005) d.keys.hg_paid = null;   // equal to Rentals → keep following Rentals
  if (btn) btn.disabled = true;
  try {
    const clean = Object.assign({}, d); delete clean._ck;
    clean.keys = Object.assign({}, clean.keys || {}, { ja_v: 2 });
    const saved = await srSaveRow(clean, d);
    if (_srJaDone(saved, _srRecSummary(saved, c.apt))) await _srWriteWeg(c, saved);
    SR.draft = null; SR.costsOpen = false;
    if (thenView && SR.modal) SR.modal.view = thenView;
    stSay('Saved');
  } catch (err) {
    const msg = String((err && (err.message || err.code)) || err);
    stSay(/does not exist|42P01|relation|schema cache/i.test(msg) ? 'Please run the SQL (nk_abrechnung_rentals) first' : 'Could not save — ' + msg);
    if (btn) btn.disabled = false; return;
  }
  ctlSettlementInvalidate();
  stRenderRentals();
}

/* ── Events ── */
function _srOpen(modal) {
  SR.hvStep = null;                                          // Nov 2026: the Jahresabrechnung opens at its first open step
  const keepDraft = SR.modal && SR.draft && SR.draft._ck === modal.ck;
  SR.modal = Object.assign({ view: 'nk' }, modal);
  SR.briefOpen = false; SR.perEdit = false; SR.expEdit = false; SR.jaEdit = false;
  if (!keepDraft && (SR.modal.view === 'nk' || SR.modal.view === 'hv')) SR.draft = null;
  stRenderRentals();
}
async function _srCloseModal() {
  await _srAutoFlush();
  SR.modal = null; SR.draft = null; SR.dirty = false; SR.sel = null; SR.setEdit = null; SR.jaEdit = false;
  stRenderRentals(); return true;
}
function srOpenFromTracking(l) { return false; }             // the Tracking tab is gone; kept for older callers
function srIsRentalsLine() { return false; }
(function () {
  const host = document.getElementById('tab-rentals'); if (!host) return;
  host.addEventListener('click', async e => {
    if (e.target.matches('input:not([type="radio"]):not([type="checkbox"]), textarea, select')) return;
    const fs = e.target.closest('details[data-fold] > summary');      // Nov 2026: remember which cost lines of the NK pop-up are open
    if (fs) { const dd = fs.parentElement; SR['nkOpen' + dd.dataset.fold] = !dd.open; }
    const b = e.target.closest('[data-sr], [data-st]'); if (!b || b.disabled) return;
    if (b.matches('input[type="checkbox"]') && b.dataset.sr !== 'tick') return;
    if (b.dataset.st) {                                               // Abrechnungszeitraum row (shared helper)
      const a = b.dataset.st;
      if (a === 'perEdit') { ST.perEdit = Number(b.dataset.k); _srRerenderPanel(); }
      if (a === 'perCancel') { ST.perEdit = null; _srRerenderPanel(); }
      if (a === 'perSave') { await _stPeriodSave(Number(b.dataset.k)); }
      return;
    }
    const a = b.dataset.sr;
    // unsaved costs in a window: save them before moving on to a tenant, a PDF or Settle
    if (SR.modal && SR.dirty && ['openTen', 'pdfRow', 'settle'].includes(a) && ['nk', 'hv'].includes(SR.modal.view)) {
      const view = SR.modal.view; await _srHvSave4(null, view); SR.dirty = false;
    }
    // tracker
    if (a === 'year') { SR.year += Number(b.dataset.d); SR.modal = null; SR.draft = null; stRenderRentals(); return; }
    if (a === 'filter') { SR.filter = b.dataset.k; stRenderRentals(); return; }
    if (a === 'sumTen' || a === 'sumHg') { SR.modal = { view: a, from: 'tracker' }; stRenderRentals(); return; }
    if (a === 'nk') {                                                 // next Wohnung that needs work, else the first
      const list = Object.values(_srCards).map(c => _srCardInfo4(c));
      const next = list.find(i => i.k === 'open' && !i.c.running) || list.find(i => i.k === 'open') || list[0];
      if (next) _srOpen({ ck: next.c.ck, from: 'tracker' }); return;
    }
    if (a === 'open' || a === 'openNk') { e.stopPropagation(); _srOpen({ ck: b.dataset.k, view: 'nk', from: 'tracker' }); return; }
    if (a === 'openHv') { e.stopPropagation(); _srOpen({ ck: b.dataset.k, view: 'hv', from: 'tracker' }); return; }
    if (a === 'openTen') {
      e.stopPropagation();
      const c = _srCards[b.dataset.k]; if (!c) return;
      const rec = _srRec(c.p, c.per), sum = _srRecSummary(rec, c.apt);
      const it = c.items.find(x => String(x.r.id) === String(b.dataset.id));
      const ti = it ? _srTenInfo(c, it, rec, sum.ok && (_srJaDone(rec, sum) || !!_srLine(c, it).state.res)) : null;
      await _srAutoFlush();
      if (ti && ti.kind === 'ten' && ti.x) _srOpen({ ck: b.dataset.k, view: 'tenant', tid: b.dataset.id, from: SR.modal ? 'nk' : 'tracker' });
      else _srOpen({ ck: b.dataset.k, from: 'tracker' });
      return;
    }
    if (a === 'settle' && b.dataset.skip === '1') { e.stopPropagation(); await _srSkipNk(b.dataset.k, b.dataset.id); return; }
    if (a === 'setOk') { e.stopPropagation(); await _srSetAmount(b.dataset.k, b.dataset.id, b.dataset.w === '1', stSetVal(b), b); return; }
    if (a === 'setEdit') { e.stopPropagation(); SR.setEdit = b.dataset.w === '1' ? 'w:' + b.dataset.k : 't:' + b.dataset.k + ':' + b.dataset.id; _srRerenderPanel();
      const inp = document.querySelector('#srPanel input[data-stset="' + SR.setEdit + '"]'); if (inp) { inp.focus(); inp.select(); } return; }
    if (a === 'setCancel') { e.stopPropagation(); SR.setEdit = null; _srRerenderPanel(); return; }
    if (a === 'setUndo') { e.stopPropagation(); await _srSetUndo(b.dataset.k, b.dataset.id, b.dataset.w === '1'); return; }
    if (a === 'settle') {                                           // Oct 2026: no separate settle level — the item's own modal opens
      e.stopPropagation();
      SR.modal = b.dataset.w === '1' ? { ck: b.dataset.k, view: 'hv', from: 'tracker' } : { ck: b.dataset.k, view: 'tenant', tid: b.dataset.id || null, from: 'tracker' };
      SR.setEdit = null; SR.draft = null; stRenderRentals(); return;
    }
    if (a === 'payOn' || a === 'payOnW') {                          // the money switch: full amount, today (change it under "Payment details")
      e.stopPropagation();
      const weg = a === 'payOnW', x = _srSetCtx(b.dataset.k, weg ? null : b.dataset.id, weg);
      if (!x || !x.st || !x.st.res) { stSay(weg ? 'Add the result of the Jahresabrechnung first' : 'Send the letter first'); return; }
      const res = x.st.res, date = _srD(_srPayVal('date')) || cxToday();   // the day the money moved (default today)
      if (!weg && _srKauLost(res)) return;                         // fin2: the held part is not known yet (the step has no button)
      const kt = weg ? null : _srKauOf(x);                         // K1: part of the Kaution held back → the typed transfer is booked as held part ± it
      // settled with the rent: confirm, no booking (an older result 'via Kaution' with nothing held back too)
      if (!weg && res.via && res.via !== 'zahlung' && !kt && (res.via !== 'kaution' || !res.amount || !res.dir)) {
        b.disabled = true;
        try { await _stConfirmSettled(x.l, res.via, date); } catch (err) { stSay('Could not save — ' + (err.message || err)); b.disabled = false; return; }
        ctlSettlementInvalidate(); stSay('Settled'); _srAfterSettle(x); return;
      }
      await _srSetAmount(b.dataset.k, weg ? null : b.dataset.id, weg, _srPayVal('amt') ?? cxE2(kt ? Math.abs(kt.T) : res.amount), b, date); return;
    }
    if (a === 'tick') {
      e.preventDefault(); e.stopPropagation();
      const c = _srCards[b.dataset.k]; if (!c) return;
      const it = c.items.find(x => String(x.r.id) === String(b.dataset.id)); if (!it) return;
      const l = _srLine(c, it);
      if (l.state.res) { await _stReopen(l); ctlSettlementInvalidate(); stRenderRentals(); return; }   // untick = back to open (asks first)
      SR.sel = { kind: 'ten', ck: c.ck, tid: String(it.r.id) }; SR.modal = null;
      await _srSend(null); return;
    }
    if (a === 'pdfRow') {
      e.stopPropagation();
      SR.sel = { kind: 'ten', ck: b.dataset.k, tid: b.dataset.id };
      await _srPdf(b); return;
    }
    if (a === 'ask') {                                                // mailto opens the mail app; we log the date
      e.stopPropagation();
      if (SR.missing) return;
      const c = _srCards[b.dataset.k]; if (!c) return;
      const rec = _srRec(c.p, c.per) || _srBlankRec(c);
      const t = cxToday(), list = (rec.asked_on || []).map(_srD);
      if (!list.includes(t)) rec.asked_on = list.concat([t]);
      setTimeout(async () => { try { await srSaveRow(rec, null, ['asked_on']); stRenderRentals(); } catch (err) { stSay('Not saved — ' + (err.message || err)); } }, 400);
      return;
    }
    if (a === 'history') { e.stopPropagation(); _srOpen({ ck: b.dataset.k, view: 'history', from: 'tracker' }); return; }
    if (a === 'histYear') { SR.year = Number(b.dataset.y); SR.modal = null; SR.draft = null; stRenderRentals(); window.scrollTo(0, 0); return; }
    if (a === 'letterOpen') { e.stopPropagation(); await _srOpenLetter(b.dataset.id); return; }
    if (a === 'fold5') { SR.open[b.dataset.k] = !SR.open[b.dataset.k]; stRenderRentals(); return; }
    // modal
    if (!SR.modal) return;
    const c = _srCards[SR.modal.ck];
    if (a === 'close') { _srCloseModal(); return; }
    if (a === 'back') {
      const m = SR.modal;
      if (m.view === 'settle' && m.from === 'tracker') { SR.modal = null; SR.setEdit = null; stRenderRentals(); return; }
      SR.setEdit = null;
      SR.modal = Object.assign({}, m, { view: m.view === 'settle' ? (m.back || 'nk') : 'nk', weg: false });
      SR.briefOpen = false; SR.perEdit = false; stRenderRentals(); return;
    }
    if (a === 'pick') {
      const list = Object.values(_srCards), i = list.findIndex(x => x.ck === SR.modal.ck) + Number(b.dataset.d);
      if (list[i]) { await _srAutoFlush(); SR.dirty = false; SR.jaEdit = false; _srOpen({ ck: list[i].ck, view: SR.modal.view === 'hv' ? 'hv' : 'nk', from: SR.modal.from }); }
      return;
    }
    if (!c) return;
    if (a === 'costs') { _srCollect(); SR.costsOpen = !SR.costsOpen; _srRerenderPanel(); return; }
    if (a === 'hvStep') { _srCollect(); const n = Number(b.dataset.n); SR.hvStep = SR._hvOpen === n ? 0 : n; _srRerenderPanel(); return; }
    if (a === 'rowAdd') {
      _srCollect();
      const u = b.dataset.u === '1', p = _srNewPos(u ? 'sonst' : 'nu_sonst', SR.draft); p.label = '';
      SR.draft.positions.push(p); _srRerenderPanel(); _srAutoQueue();
      const ins = document.querySelectorAll('#srPanel .ct-name'); if (ins.length) ins[ins.length - 1].focus();
      return;
    }
    if (a === 'wegDir') { _srCollect(); SR.draft.weg_direction = Number(b.dataset.v); _srRerenderPanel(); _srAutoQueue(); return; }
    if (a === 'jaDone') { await _srJaComplete(b); return; }
    if (a === 'wegRecv') {
      const dt = (document.getElementById('srWegDate') || {}).value || cxToday(), am = (document.getElementById('srWegAmt') || {}).value;
      await _srSetAmount(b.dataset.k, null, true, am, b, dt); return;
    }
    if (a === 'jaTab') { _srCollect(); SR.jaTab = b.dataset.g; _srRerenderPanel(); return; }
    if (a === 'jaFold') { SR.jaOpen = Object.assign({}, SR.jaOpen, { [b.dataset.g]: !(SR.jaOpen && SR.jaOpen[b.dataset.g]) }); _srRerenderPanel(); return; }
    if (a === 'jaEdit') { SR.jaEdit = true; SR.draft = null; SR.costsOpen = false; _srRerenderPanel(); return; }
    if (a === 'hvSave' || a === 'nkSave') { await _srHvSave4(b); SR.dirty = false; return; }
    if (a === 'toNk') { if (SR.dirty) { await _srHvSave4(b, 'nk'); SR.dirty = false; } else { SR.modal.view = 'nk'; _srRerenderPanel(); } return; }
    if (a === 'toHv') { _srCollect(); await _srAutoFlush(); SR.modal.view = 'hv'; SR.jaEdit = _srJaDone(_srRec(c.p, c.per), _srRecSummary(_srRec(c.p, c.per), c.apt)); SR.costsOpen = true; _srRerenderPanel(); return; }
    if (a === 'nkAdd') {
      _srCollect();
      const p = _srNewPos('sonst', SR.draft);
      p.origin = 'nk'; p.u = true; p.label = '';
      SR.draft.positions.push(p); _srRerenderPanel(); _srAutoQueue();
      const ins = document.querySelectorAll('#srPanel .ct-name'); if (ins.length) ins[ins.length - 1].focus();
      return;
    }
    if (a === 'expEdit') { _srCollect(); SR.expEdit = true; _srRerenderPanel(); return; }
    if (a === 'expCancel') { SR.expEdit = false; _srRerenderPanel(); return; }
    if (a === 'expSave') {
      const v = document.getElementById('srExpM')?.value || '';
      const { error } = await _ctlSupa.from('ctrl_properties').update({ hv_expected_month: v ? Number(v) : null }).eq('id', c.p.id);
      if (error) { stSay(/hv_expected_month/.test(error.message || '') ? 'Please run the SQL first' : 'Failed — ' + error.message); return; }
      c.p.hv_expected_month = v ? Number(v) : null; SR.expEdit = false; stSay('Saved'); stRenderRentals(); return;
    }
    if (a === 'nd') {
      const it = c.items.find(x => String(x.r.id) === String(b.dataset.id)); if (!it) return;
      const key = _srLineKey(c, it); if (_srBusy.has(key)) return;   // C6: its save is on its way
      _srBusy.set(key, 'nd');
      try { await _stNotDone(_srLine(c, it)); } finally { _srBusy.delete(key); }
      ctlSettlementInvalidate(); stRenderRentals(); return;
    }
    // tenant view
    if (a === 'tenPerEdit') { SR.perEdit = true; _srRerenderPanel(); return; }
    if (a === 'tenPerCancel') { SR.perEdit = false; _srRerenderPanel(); return; }
    if (a === 'tenPerSave') {
      const it = c.items.find(x => String(x.r.id) === String(SR.modal.tid)); if (!it) return;
      const key = _srLineKey(c, it); if (_srBusy.has(key)) return;   // C6: its save is on its way
      const pf = _srD(document.getElementById('srTpF')?.value), pt = _srD(document.getElementById('srTpT')?.value);
      if (!pf || !pt || pt < pf) { stSay('Period: “to” is before “from”'); return; }
      let row;
      _srBusy.set(key, 'per');
      try {
        try { row = await _stUpsertSettlement(_srLine(c, it), { period_from: pf, period_to: pt, period_custom: true }); }
        catch (err) {
          if (/period_custom/.test(err.message || '')) { try { row = await _stUpsertSettlement(_srLine(c, it), { period_from: pf, period_to: pt }); } catch (e2) { stSay('Failed — ' + (e2.message || e2)); return; } }
          else { stSay('Failed — ' + (err.message || err)); return; }
        }
      } finally { _srBusy.delete(key); }
      ctlSettlementInvalidate();
      if (_srShowsTen(c.ck, it.r.id, row.id)) { SR.perEdit = false; SR.modal.tid = String(row.id); }   // C6: the pop-up may be closed or show another tenant by now
      stSay('Period saved'); stRenderRentals(); return;
    }
    if (a === 'vzUse') {
      const got = _srCollectTenant(); if (!got) return;
      if (b.dataset.v === 'soll') { const x = _srCalc(got.c, got.it, Object.assign({}, got.rec, { tenants: Object.assign({}, got.rec.tenants, { [String(got.it.r.tenant_id)]: Object.assign({}, got.ts, { vz: null }) }) })); got.ts.vz = x.vzSoll; }
      else got.ts.vz = null;
      _srQueueTenantSave(got.rec); _srRerenderPanel(); return;
    }
    if (a === 'brief') { const got = _srCollectTenant(); if (got) _srQueueTenantSave(got.rec); SR.briefOpen = !SR.briefOpen; _srRerenderPanel(); return; }
    if (a === 'pdf') { await _srPdf(b); return; }
    if (a === 'send') { await _srSend(b); return; }
    if (a === 'reopen') {
      const it = c.items.find(x => String(x.r.id) === String(SR.modal.tid)); if (!it) return;
      await _stReopen(_srLine(c, it)); ctlSettlementInvalidate(); stRenderRentals(); return;
    }
  });
  // row click anywhere (not on a control) opens the modal
  host.addEventListener('click', e => {
    if (e.defaultPrevented) return;
    const row = e.target.closest('.rk-row[data-sr]');
    if (!row || e.target.closest('button, a, input, label, select')) return;
    const k = row.dataset.k, id = row.dataset.id;
    if (row.dataset.sr === 'openTen') {
      const btn = row.querySelector('.rk-name'); if (btn) btn.click();
    } else if (row.dataset.sr === 'openHv') _srOpen({ ck: k, view: 'hv', from: 'tracker' });
  });
  host.addEventListener('change', async e => {
    const pay = e.target.closest('[data-srpay]');
    if (pay) { await _srPayEdit(pay); return; }
    const s = e.target.closest('[data-srs="pick"]');
    if (s) { await _srAutoFlush(); SR.dirty = false; SR.jaEdit = false; _srOpen({ ck: s.value, view: SR.modal && SR.modal.view === 'hv' ? 'hv' : 'nk', from: SR.modal ? SR.modal.from : 'tracker' }); return; }
    const nkcb = e.target.closest('[data-src="innk"]');
    if (nkcb && SR.draft) { _srCollect(); const p = SR.draft.positions[Number(nkcb.dataset.i)]; if (p) p.nk = nkcb.checked ? true : false; _srRerenderPanel(); _srAutoQueue(); return; }
    const cb = e.target.closest('[data-src="split"]');
    if (cb && SR.draft) { _srCollect(); const p = SR.draft.positions[Number(cb.dataset.i)]; if (p) p.split = cb.checked ? 'mieter' : 'tage'; _srRerenderPanel(); _srAutoQueue(); return; }
    if (e.target.closest('[data-srf]')) {
      _srCollect(); _srAutoQueue();
      if (e.target.dataset.srf === 'keys.hg_paid' || e.target.dataset.srf === 'weg_amount') stAfterTap(_srRerenderPanel);
      else if (SR.modal && SR.modal.view === 'nk') stAfterTap(_srRefreshNkTens);   // tenants only – the field you type in keeps its focus
      return;
    }
    const t = e.target.closest('[data-srt]');
    if (t) {
      t.dataset.touched = '1';                                // K2: you changed this field (_srCollectTenant keeps it)
      const res = _srRefreshTenant(); if (!res) return;
      _srQueueTenantSave(res.got.rec);
      if (_srSign(res.x) !== SR.sign || t.dataset.srt === 'date' || t.dataset.srt === 'vz') stAfterTap(_srRerenderPanel);
    }
  });
  host.addEventListener('input', e => {
    if (e.target.closest('[data-srf]')) { _srRefreshTotals(); _srAutoQueue(); }
    const t = e.target.closest('[data-srt]');
    if (t) t.dataset.touched = '1';                            // K2: typed in → kept (also when Mark as sent follows at once)
    if (t && (t.dataset.srt === 'vz' || t.dataset.srt.startsWith('direct.'))) _srRefreshTenant(true);
  });
  // phone keyboard "Next": jump to the next amount
  host.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const inp = e.target.closest('.ct-a input, .ct-name, .sr-amt input, .sr-er__n input'); if (!inp) return;
    e.preventDefault();
    const all = [...document.querySelectorAll('#srPanel .ct-name, #srPanel .ct-a input, #srPanel .sr-er__n input, #srPanel .sr-erlist .sr-amt input')];
    const i = all.indexOf(inp); if (all[i + 1]) all[i + 1].focus(); else inp.blur();
  });
})();

/* C6: each of these is one save from its first write to its last (settlements-tab-tracking.js) */
if (typeof ctlWriting === 'function') {
  _srSend = ctlWriting(_srSend); _srWriteWeg = ctlWriting(_srWriteWeg); _srSetAmount = ctlWriting(_srSetAmount);
  _srSetUndo = ctlWriting(_srSetUndo); _srSkipNk = ctlWriting(_srSkipNk);
}
