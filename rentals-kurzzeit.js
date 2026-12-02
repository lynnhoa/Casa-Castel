/* ═══════════════════════════════════════════════════════════════════════════
 *  CASA CASTEL — KURZZEIT MIETVERTRAG (RENTALS / WOHNUNGSVERMIETUNG)
 *  Append this entire file to the end of rentals-tab-apartments.js
 *
 *  Adapted from kurzzeitMietvertragTemplate.ts (WG Zimmervermietung).
 *  Changes vs WG version:
 *    • Subtitle / header label  → WOHNUNG (not ZIMMER)
 *    • Mietobjekt kv            → Wohnungsgröße (not Zimmergröße)
 *    • Clause §2 NK text        → full §§1,2 BetrKV list (Hausverwaltung-safe)
 *    • Nutzungsrechte intro     → Wohnfläche wording (not Zimmer + Gemeinschaft)
 *    • Clause §6 Übergabe       → Wohnung wording
 *    • Everything else identical to WG kurzzeit structure.
 *
 *  Contains:
 *    _buildRentalKurzzeitData()       — data builder + Zahlungsplan compute
 *    _renderRentalKurzzeitHTML()      — 3-page PDF HTML
 *    _generateRentalKurzzeitPDF()     — html2canvas + jsPDF
 * ═══════════════════════════════════════════════════════════════════════════ */


/* ── DATA BUILDER ─────────────────────────────────────────────────────────── */

function _buildRentalKurzzeitData(apt, s, {
  mieterName, mieterAdr, mieterDob, mieterEmail, mieterTel = '',
  mieterName2 = '', mieterAdr2 = '', mieterDob2 = '', mieterEmail2 = '', mieterTel2 = '',
  mieterName3 = '', mieterAdr3 = '', mieterDob3 = '', mieterEmail3 = '', mieterTel3 = '',
  startVal, endVal, sigVal,
  kautionVal, kautionFael = '5',
}) {
  const fmt = d => {
    const dt = ccfDay(d);   // a YYYY-MM-DD field → that day on every phone (not UTC midnight)
    return String(dt.getDate()).padStart(2,'0') + '.' +
           String(dt.getMonth()+1).padStart(2,'0') + '.' +
           dt.getFullYear();
  };

  const p  = apt.pricing   || {};
  const sk = apt.schlussel || {};

  const r2 = v => Math.round(v * 100) / 100;
  // Pricing (Oct 2026): Pauschal (one amount, NK included, no settlement) or Kalt + NK
  // (Vorauszahlung, settled yearly) — exactly as the generator shows it (_aptKz).
  const kz = typeof _aptKz === 'function' ? _aptKz(p)
    : { mode: 'kalt_nk', kalt: Number(p.kurzzeit_kaltmiete) || 0, nk: Number(p.kurzzeit_nk) || 0, total: (Number(p.kurzzeit_kaltmiete) || 0) + (Number(p.kurzzeit_nk) || 0) };
  const kzMode = kz.mode;
  const kzKalt = kzMode === 'kalt_nk' ? kz.kalt : kz.total;
  const kzNk   = kzMode === 'kalt_nk' ? kz.nk : 0;
  const monatlMiete = r2(kz.total);

  // Date maths
  const start   = ccfDay(startVal);   // local noon: the same days and month shares on every phone
  const end     = ccfDay(endVal);
  const dimOf   = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const daysInFirstMonth = dimOf(start);
  const daysInLastMonth  = dimOf(end);
  const sameMonth = start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth();

  let ersterMonatAnteilig, letzterMonatAnteilig, ersterMonatTage = null, letzterMonatTage = null;
  if (sameMonth) {
    // Stay inside ONE calendar month: only the days of the stay, charged once
    const stay = end.getDate() - start.getDate() + 1;
    ersterMonatAnteilig  = stay !== daysInFirstMonth;
    ersterMonatTage      = ersterMonatAnteilig ? stay : null;
    letzterMonatAnteilig = false;
  } else {
    ersterMonatAnteilig  = start.getDate() !== 1;
    letzterMonatAnteilig = end.getDate()   !== daysInLastMonth;
    ersterMonatTage      = ersterMonatAnteilig  ? daysInFirstMonth - start.getDate() + 1 : null;
    letzterMonatTage     = letzterMonatAnteilig ? end.getDate() : null;
  }
  const ersterMonatTagespreis  = ersterMonatAnteilig  ? monatlMiete / daysInFirstMonth : null;
  const letzterMonatTagespreis = letzterMonatAnteilig ? monatlMiete / daysInLastMonth  : null;
  const ersterMonatBetrag  = ersterMonatAnteilig  ? r2(ersterMonatTagespreis  * ersterMonatTage)  : null;
  const letzterMonatBetrag = letzterMonatAnteilig ? r2(letzterMonatTagespreis * letzterMonatTage) : null;

  // Full calendar months inside the stay
  const fullMonthStart = new Date(start.getFullYear(), start.getMonth() + (ersterMonatAnteilig ? 1 : 0), 1);
  const fullMonthEndEx = new Date(end.getFullYear(),   end.getMonth()   + (letzterMonatAnteilig ? 0 : 1), 1);
  const fullMonths = sameMonth
    ? (ersterMonatAnteilig ? 0 : 1)
    : Math.max(0, (fullMonthEndEx.getFullYear() - fullMonthStart.getFullYear()) * 12 + (fullMonthEndEx.getMonth() - fullMonthStart.getMonth()));

  // Beige box = normal full-month Miete + NK; the whole stay is its own line
  const gesamtmiete = monatlMiete;
  const gesamtbetragMietzeit = r2((ersterMonatBetrag || 0) + (letzterMonatBetrag || 0) + fullMonths * monatlMiete);

  // Zahlungsplan
  const monthName = d => d.toLocaleString('de-DE', { month: 'long', year: 'numeric' });
  const fmtDate   = d => fmt(d);

  let zahlung1Betrag, zahlung1Beschreibung, usedFull;
  if (ersterMonatAnteilig) {
    usedFull             = fullMonths >= 1 ? 1 : 0;
    zahlung1Betrag       = r2(ersterMonatBetrag + usedFull * monatlMiete);
    zahlung1Beschreibung = `Anteil ${monthName(start)}` + (usedFull ? ` + ${monthName(fullMonthStart)}` : '');
  } else {
    usedFull             = 1;
    zahlung1Betrag       = monatlMiete;
    zahlung1Beschreibung = monthName(start);
  }
  const zahlung1Faellig = fmtDate(start);

  let letzteZahlungNoetig, letzteZahlungBetrag = null, letzteZahlungBeschreibung = '', lastUsesFull = 0;
  if (letzterMonatAnteilig) {
    letzteZahlungNoetig       = true;
    letzteZahlungBetrag       = letzterMonatBetrag;
    letzteZahlungBeschreibung = `Anteil ${monthName(end)}`;
  } else {
    letzteZahlungNoetig = fullMonths - usedFull >= 1;
    if (letzteZahlungNoetig) {
      letzteZahlungBetrag       = monatlMiete;
      letzteZahlungBeschreibung = monthName(end);
      lastUsesFull              = 1;
    }
  }
  const letzteZahlungFaellig = monthName(end);   // Dec 2026: due by the 3. Werktag of that month (§ 4), as in the Casa contract — no longer "am 01."

  const weitereAnzahl          = Math.max(0, fullMonths - usedFull - lastUsesFull);
  const weitereZahlungen       = weitereAnzahl > 0;
  const weitereZahlungenBetrag = weitereZahlungen ? monatlMiete : null;

  // Inventar
  const inventar = (apt.inventar || []).map(i => ({
    gegenstand: i.name || i.gegenstand || '',
    anzahl:     i.anzahl || 1,
  }));

  return {
    vermieterName:    s.vermieter_name    || '',
    vermieterAdresse: s.vermieter_adresse || '',
    vermieterEmail:   s.vermieter_email   || '',
    vermieterSig:     s.vermieter_name    || '',
    objektAdresse:    apt.adresse         || '',
    objektPLZOrt:     apt.plz_ort         || '',
    footerAdresse:    apt.adresse
                        ? apt.adresse + (apt.plz_ort ? ' \u00b7 ' + apt.plz_ort : '')
                        : (apt.plz_ort || ''),
    kontoinhaber:     s.kontoinhaber      || '',
    bankname:         s.bankname          || '',
    iban:             s.iban              || '',
    bic:              s.bic               || '',
    gerichtsstand:    apt.gerichtsstand    || '',
    unterschriftOrt:  apt.unterschrift_ort || (typeof ccPlaceOf === 'function' ? ccPlaceOf(apt.plz_ort) : ''),   // card, else the city of the property (never the Profile)
    mieterName,
    mieterAdresse:      mieterAdr   || '',
    mieterGeburtsdatum: mieterDob   || '',
    mieterEmail:        mieterEmail || '',
    mieterTel:          mieterTel   || '',
    wohnungName:        apt.name,
    wohnungsnummer:     apt.wohnungsnummer || '',
    wohnungFlaeche:     apt.flaeche_m2 || 0,
    etage:              apt.floor || '',
    gemeinschaftsraeume: '',   // apartments don't have shared-room lists
    mietbeginn:  startVal ? fmt(startVal) : '',
    mietende:    endVal   ? fmt(endVal)   : '',
    monatlMiete,
    kzKaltmiete: kzKalt,
    kzNk,
    kzMode,
    gesamtmiete,
    gesamtbetragMietzeit,
    letzteZahlungNoetig,
    ersterMonatAnteilig,
    letzterMonatAnteilig,
    ersterMonatTage,
    ersterMonatTagespreis,
    ersterMonatBetrag,
    letzterMonatTage,
    letzterMonatTagespreis,
    letzterMonatBetrag,
    weitereZahlungen,
    zahlung1Betrag,
    zahlung1Beschreibung,
    zahlung1Faellig,
    weitereZahlungenBetrag,
    letzteZahlungBetrag,
    letzteZahlungBeschreibung,
    letzteZahlungFaellig,
    kaution:              ccKaution(typeof _aptKzKautionOpts === 'function'    // base = cold rent (Pauschale − davon NK | Kaltmiete)
                            ? _aptKzKautionOpts(p, startVal, endVal, kautionVal)
                            : { contract: 'kurzzeit', mode: kzMode, kalt: kzKalt, nk: kzNk, rec: p, start: startVal, end: endVal, manual: kautionVal }).amount,
    kautionFaelText:      'sofort nach Vertragsunterzeichnung',   // Oct 2026: always sofort
    hausstuerschluessel:  sk.haustuerschluessel  ?? 1,
    wohnungsschluessel:   sk.wohnungsschluessel   ?? 1,
    briefkastenschluessel: sk.briefkastenschluessel ?? 0,
    energieklasse:        apt.energieklasse      || '',
    endenergiebedarf:     apt.endenergiebedarf   || '',
    energieausweisart:    apt.energieausweisart  || '',
    inventar,
    unterzeichnungsDatum: sigVal ? fmt(sigVal) : '',
    hasMieter2: !!(mieterName2 && mieterName2.trim()),
    mieterName2, mieterAdresse2: mieterAdr2, mieterGeburtsdatum2: mieterDob2, mieterEmail2, mieterTel2,
    hasMieter3: !!(mieterName3 && mieterName3.trim()),
    mieterName3, mieterAdresse3: mieterAdr3, mieterGeburtsdatum3: mieterDob3, mieterEmail3, mieterTel3,
  };
}


/* ── PDF HTML RENDERER ────────────────────────────────────────────────────── */

/* Oct 2026: a partial month is shown as "(16 Tage, Basis November)" like Casa Castel — a rounded day price never adds up to the cent */
const _KZ_MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
function _kzMonat(de) { const m = String(de || '').match(/^\d{1,2}\.(\d{1,2})\.\d{4}$/); return m ? _KZ_MONATE[Number(m[1]) - 1] : ''; }

function _renderRentalKurzzeitHTML(d) {

  const fmtN = n => Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const eur  = n => fmtN(n) + ' \u20ac';

  const CSS = `
    * { margin:0; padding:0; box-sizing:border-box; }
    html, body { background:#ffffff; }
    .page { position:relative; width:793.71px; height:1122.52px; background:#ffffff; overflow:hidden; }
    .hdr { position:absolute; top:0; left:0; right:0; height:83.15px; background:#f0e8da; display:flex; align-items:center; justify-content:space-between; padding:0 80px; }
    .hdr__wordmark { font-family:'Playfair Display',serif; font-size:26px; font-weight:400; color:#6e5128; letter-spacing:0.05em; line-height:1; }
    .hdr__room { text-align:right; display:flex; flex-direction:column; align-items:flex-end; gap:4px; }
    .hdr__room-label { font-family:'Lato',sans-serif; font-size:7px; font-weight:700; letter-spacing:0.16em; text-transform:uppercase; color:#8a6535; line-height:1; }
    .hdr__room-name { font-family:'Playfair Display',serif; font-size:12px; font-weight:400; color:#6e5128; line-height:1; }
    .ftr { position:absolute; left:80px; right:80px; bottom:32px; }
    .ftr__rule { border:none; border-top:0.6px solid #c9c2b8; margin-bottom:7px; }
    .ftr__row { display:flex; justify-content:space-between; font-family:'Lato',sans-serif; font-size:8px; font-weight:400; color:#6b645c; line-height:1; }
    .content { position:absolute; top:143.63px; left:80px; right:80px; bottom:110px; overflow:hidden; }
    .doc-title { font-family:'Playfair Display',serif; font-size:21px; font-weight:400; color:#1a1a1a; line-height:1.15; margin-bottom:28px; }
    .doc-subtitle { font-family:'Lato',sans-serif; font-size:9.5px; font-weight:400; color:#6b645c; margin-bottom:28px; }
    .sec { font-family:'Lato',sans-serif; font-size:7.5px; font-weight:700; letter-spacing:0.13em; text-transform:uppercase; color:#4a4540; margin-top:14px; padding-top:2px; padding-bottom:5px; border-bottom:0.7px solid #c9c2b8; }
    .sec--first { margin-top:0; }
    .sec--lg { font-size:8.5px; margin-top:22px; }
    .sec--lg.sec--first { margin-top:0; }
    .kv { display:flex; padding:3.5px 0; align-items:baseline; }
    .kv__k { font-family:'Lato',sans-serif; font-size:12px; font-weight:400; color:#6b645c; min-width:140px; flex-shrink:0; line-height:1.55; padding-right:10px; }
    .kv__v { font-family:'Lato',sans-serif; font-size:12px; font-weight:400; color:#1a1a1a; flex:1; line-height:1.55; }
    .kv-gap { height:10px; }
    .total-box { background:#f0e8d8; border-radius:3px; padding:9px 10px; display:flex; justify-content:space-between; align-items:center; margin-top:10px; margin-bottom:24px; }
    .total-box__label, .total-box__value { font-family:'Lato',sans-serif; font-size:10.5px; font-weight:700; color:#6e5128; line-height:1; }
    .note { font-family:'Lato',sans-serif; font-size:10.5px; font-weight:400; color:#2b2722; margin-top:10px; line-height:1.55; }
    .nk-intro { font-family:'Lato',sans-serif; font-size:12px; font-weight:400; color:#2b2722; line-height:1.55; margin-top:7px; margin-bottom:10px; }
    .nk-grid { display:grid; grid-template-columns:1fr 1fr; column-gap:24px; }
    .nk-item { font-family:'Lato',sans-serif; font-size:10.5px; font-weight:400; color:#2b2722; padding:2.5px 0; line-height:1.4; }
    .nk-item--full { grid-column:1/-1; border-bottom:none; }
    .clause { margin-top:8px; }
    .clause--first { margin-top:16px; }
    .clause__title { font-family:'Lato',sans-serif; font-size:12px; font-weight:700; color:#4a4540; margin-bottom:2px; line-height:1.4; }
    .clause__body { font-family:'Lato',sans-serif; font-size:12px; font-weight:400; color:#2b2722; line-height:1.55; }
    .inv-table { width:100%; border-collapse:collapse; margin-top:6px; }
    .inv-table th { font-family:'Lato',sans-serif; font-size:7.5px; font-weight:700; letter-spacing:0.12em; text-transform:uppercase; color:#4a4540; border-bottom:0.6px solid #c9c2b8; padding:3px 0 4px; text-align:left; white-space:nowrap; }
    .inv-table td { font-family:'Lato',sans-serif; font-size:12px; font-weight:400; color:#1a1a1a; padding:3.5px 0; line-height:1.55; }
    .comment-label { font-family:'Lato',sans-serif; font-size:7.5px; font-weight:700; letter-spacing:0.13em; text-transform:uppercase; color:#4a4540; margin-top:32px; padding-bottom:5px; border-bottom:0.7px solid #c9c2b8; }
    .comment-line { border-bottom:0.6px solid #c9c2b8; height:26px; margin-top:2px; }
    .sig-block { margin-top:40px; display:flex; flex-wrap:wrap; justify-content:space-between; }   /* Dec 2026: Mieter 2 / 3 on a second row */
    .sig-col { width:44%; }
    .sig-date-label { font-family:'Lato',sans-serif; font-size:9px; font-weight:400; color:#6b645c; margin-bottom:4px; }
    .sig-prefill { font-family:'Lato',Georgia,serif; font-size:10px; font-style:italic; font-weight:400; color:#2b2722; margin-bottom:4px; line-height:1.4; }
    .sig-write-gap { height:80px; }
    .sig-write-gap--short { height:54px; }
    .sig-ort-gap { height:20px; }
    .sig-ort-line { border:none; border-top:0.6px solid #2b2722; margin-bottom:5px; }
    .sig-line { border:none; border-top:0.6px solid #2b2722; margin-bottom:7px; }
    .sig-role { font-family:'Lato',sans-serif; font-size:9px; font-weight:700; color:#4a4540; }
    .sig-name { font-family:'Lato',sans-serif; font-size:9px; font-weight:400; color:#2b2722; margin-top:4px; }
  
    /* Mietbürgschaft page (cc-buergschaft.js): the same darker print as the Casa contracts */
    .cc-bg-page, .cc-bg-page p, .cc-bg-page span { color:#1a1a1a !important; font-weight:400 !important; }
    .cc-bg-page div[style*="font-size:9.5px"] { color:#6b645c !important; font-weight:400 !important; }
    .cc-bg-page > div:first-child { font-weight:700 !important; }
  `;

  const hdr = name => `<div class="hdr"><span class="hdr__wordmark">${name}</span>${d.wohnungsnummer ? `<div class="hdr__room"><span class="hdr__room-label">Wohnung</span><span class="hdr__room-name">${d.wohnungsnummer}</span></div>` : ''}</div>`;
  const ftr = n    => `<div class="ftr"><hr class="ftr__rule"/><div class="ftr__row"><span>${d.footerAdresse}</span><span>${n}</span></div></div>`;
  const kv  = (k,v)=> `<div class="kv"><span class="kv__k">${k}</span><span class="kv__v">${v}</span></div>`;
  const sec = (t,lg,first) => `<div class="sec${lg?' sec--lg':''}${first?' sec--first':''}">${t}</div>`;
  const cl  = (num,title,body,first) => `<div class="clause${first?' clause--first':''}"><div class="clause__title">\u00a7\u00a0${num}\u2002${title}</div><div class="clause__body">${body}</div></div>`;

  const hasMultiMieter = d.hasMieter2 || d.hasMieter3;

  const sigDate = d.unterzeichnungsDatum
    ? `<div class="sig-prefill">${[d.unterschriftOrt, d.unterzeichnungsDatum].filter(Boolean).join(', ')}</div><div class="sig-write-gap"></div>`
    : '<div class="sig-ort-gap"></div><hr class="sig-ort-line"/><div class="sig-date-label">Ort, Datum</div><div class="sig-write-gap sig-write-gap--short"></div>';

  const sigBlock = () => `<div class="sig-block">
    <div class="sig-col">
      ${sigDate}
      <hr class="sig-line"/>
      <div class="sig-role">Vermieter</div><div class="sig-name">${d.vermieterSig}</div>
    </div>
    <div class="sig-col">
      ${sigDate}
      <hr class="sig-line"/>
      <div class="sig-role">Mieter${hasMultiMieter ? ' 1' : ''}</div><div class="sig-name">${d.mieterName}</div>
    </div>
    ${d.hasMieter2 ? `<div class="sig-col" style="margin-top:28px;width:44%;">
      ${sigDate}
      <hr class="sig-line"/>
      <div class="sig-role">Mieter 2</div><div class="sig-name">${d.mieterName2}</div>
    </div>` : ''}
    ${d.hasMieter3 ? `<div class="sig-col" style="margin-top:28px;width:44%;">
      ${sigDate}
      <hr class="sig-line"/>
      <div class="sig-role">Mieter 3</div><div class="sig-name">${d.mieterName3}</div>
    </div>` : ''}
  </div>`;

  // Full §§ 1, 2 BetrKV list — same as Mietvertrag, broad / Hausverwaltung-safe
  const NK_ITEMS = [
    'Laufende öffentliche Lasten (Grundsteuer)',
    'Wasserversorgung',
    'Entwässerung / Abwasser',
    'Betrieb der zentralen Heizungsanlage inkl. Abgasanlage',
    'Betrieb der zentralen Warmwasserversorgungsanlage',
    'Verbundene Heizungs- &amp; Warmwasserversorgungsanlage',
    'Personen- oder Lastenaufzug',
    'Straßenreinigung &amp; Müllbeseitigung',
    'Gebäudereinigung &amp; Ungezieferbekämpfung',
    'Gartenpflege',
    'Beleuchtung (Gemeinschaftsflächen)',
    'Schornsteinreinigung',
    'Sach- &amp; Haftpflichtversicherung',
    'Hauswart',
    'Gemeinschaftsantennenanlage / Breitbandkabelnetz',
    'Einrichtungen für die Wäschepflege',
    'Winterdienst',
  ];
  const nkRows = NK_ITEMS.map(i => `<div class="nk-item">${i}</div>`).join('') +
    `<div class="nk-item nk-item--full">Sonstige Betriebskosten i.\u202fS.\u202fd. \u00a7\u00a02 Nr.\u00a017 BetrKV (insbes. Wartung Heizung, Enthärtungsanlage, sonstige Anlagen)</div>`;

  const invRows = d.inventar.length
    ? d.inventar.map(i => `<tr><td>${i.gegenstand}</td><td>${i.anzahl}</td></tr>`).join('')
    : `<tr><td colspan="2" style="color:#6b645c;font-size:10px;padding-top:6px;">Kein Inventar hinterlegt</td></tr>`;

  // ── PAGE 1: Parteien, Mietobjekt, Mietzeit & Mietzins, Zahlungsplan ───────

  const mieteTopBlock = `
    ${sec('Mietzeit',false,false)}
    ${kv('Mietbeginn',d.mietbeginn||'\u2014')}${kv('Mietende',d.mietende||'\u2014')}
    ${d.ersterMonatAnteilig ? kv('Anteil erster Monat', eur(d.ersterMonatBetrag) + '\u2002(' + d.ersterMonatTage + ' Tage, Basis ' + _kzMonat(d.mietbeginn) + ')') : ''}
    ${d.letzterMonatAnteilig ? kv('Anteil letzter Monat', eur(d.letzterMonatBetrag) + '\u2002(' + d.letzterMonatTage + ' Tage, Basis ' + _kzMonat(d.mietende) + ')') : ''}
    ${sec('Miete',true,false)}
    ${d.kzMode === 'kalt_nk'
      ? kv('Kaltmiete', eur(d.kzKaltmiete) + '\u2002/ Monat') + kv('NK-Vorauszahlung', eur(d.kzNk) + '\u2002/ Monat')
      : kv('Pauschalmiete', eur(d.monatlMiete) + '\u2002/ Monat (inkl. NK)')}
    <div class="total-box"><span class="total-box__label">Gesamtmiete monatlich:</span><span class="total-box__value">${eur(d.gesamtmiete)}</span></div>`;

  const mieteRestBlock = `
    ${sec('Zahlungsplan &amp; Bankverbindung',true,false)}
    ${kv('1. Zahlung', eur(d.zahlung1Betrag) + '\u2002(' + d.zahlung1Beschreibung + '), f\u00e4llig am ' + d.zahlung1Faellig)}
    ${d.weitereZahlungen ? kv('Weitere Zahlungen', eur(d.weitereZahlungenBetrag) + '\u2002monatlich, jeweils f\u00e4llig 3.\u00a0Werktag') : ''}
    ${d.letzteZahlungNoetig ? kv('Letzte Zahlung', eur(d.letzteZahlungBetrag) + '\u2002(' + d.letzteZahlungBeschreibung + '), f\u00e4llig bis 3.\u00a0Werktag ' + d.letzteZahlungFaellig) : ''}
    ${kv('Gesamtbetrag Mietzeit', eur(d.gesamtbetragMietzeit) + '\u2002(' + d.mietbeginn + ' \u2013 ' + d.mietende + ')')}
    ${kv('Kaution', d.kautionBestehend ? (d.kaution ? eur(d.kaution) + '\u2002(bereits geleistet)' : 'bereits geleistet') : eur(d.kaution) + '\u2002(f\u00e4llig ' + d.kautionFaelText + (d.kautionFaelText.startsWith('sofort') ? ')' : ' nach Unterzeichnung)'))}
    <div class="kv-gap"></div>
    ${kv('Kontoinhaber',d.kontoinhaber)}${d.bankname?kv('Bank',d.bankname):''}${kv('IBAN',d.iban)}${kv('BIC',d.bic)}
    <p class="note">Alle Zahlungen per \u00dcberweisung. Verwendungszweck: ${d.wohnungName} \u2013 Miete Monat Jahr / Kaution.</p>`;

  const page1 = `<div class="pdf-page page">
  ${hdr(d.wohnungName)}${ftr(1)}
  <div class="content">
    <div class="doc-title">Kurzzeitmietvertrag</div>
    ${sec('Vermieter',false,true)}
    ${kv('Name',d.vermieterName)}${kv('Adresse',d.vermieterAdresse)}
    ${d.vermieterEmail?kv('E-Mail',d.vermieterEmail):''}
    ${sec('Mieter'+(hasMultiMieter?' 1':''),false,false)}
    ${kv('Name',d.mieterName)}
    ${kv('Adresse',d.mieterAdresse||'')}
    ${kv('Geburtsdatum',d.mieterGeburtsdatum||'')}
    ${kv('E-Mail',d.mieterEmail||'')}
    ${d.mieterTel ? kv('Telefon',d.mieterTel) : ''}
    ${d.hasMieter2 ? sec('Mieter 2',false,false) : ''}
    ${d.hasMieter2 ? kv('Name',d.mieterName2) : ''}
    ${d.hasMieter2 ? kv('Adresse',d.mieterAdresse2||'') : ''}
    ${d.hasMieter2 ? kv('Geburtsdatum',d.mieterGeburtsdatum2||'') : ''}
    ${d.hasMieter2 ? kv('E-Mail',d.mieterEmail2||'') : ''}
    ${d.hasMieter2 && d.mieterTel2 ? kv('Telefon',d.mieterTel2) : ''}
    ${d.hasMieter3 ? sec('Mieter 3',false,false) : ''}
    ${d.hasMieter3 ? kv('Name',d.mieterName3) : ''}
    ${d.hasMieter3 ? kv('Adresse',d.mieterAdresse3||'') : ''}
    ${d.hasMieter3 ? kv('Geburtsdatum',d.mieterGeburtsdatum3||'') : ''}
    ${d.hasMieter3 ? kv('E-Mail',d.mieterEmail3||'') : ''}
    ${d.hasMieter3 && d.mieterTel3 ? kv('Telefon',d.mieterTel3) : ''}
    ${sec('Mietobjekt',false,false)}
    ${kv('Adresse',d.objektAdresse)}${d.wohnungsnummer ? kv('Wohnungsnummer',d.wohnungsnummer) : ''}${kv('PLZ / Ort',d.objektPLZOrt)}${kv('Bezeichnung',d.wohnungName)}
    ${d.etage ? kv('Etage',d.etage) : ''}
    ${kv('Wohnungsgr\u00f6\u00dfe',(Number(d.wohnungFlaeche) > 0 ? 'ca.\u00a0'+(typeof ccM2 === 'function' ? ccM2(d.wohnungFlaeche) : String(d.wohnungFlaeche).replace('.', ','))+'\u00a0m\u00b2' : '\u2014'))}
    ${d.inventar.length ? kv('M\u00f6blierung','M\u00f6bliert\u2002\u00b7\u2002Inventar siehe Anlage\u00a0A') : ''}
    ${mieteTopBlock}
  </div>
</div>`;

  // PAGE 1B — always: Zahlungsplan & Bankverbindung
  const page1b = `<div class="pdf-page page">
  ${hdr(d.wohnungName)}${ftr(2)}
  <div class="content">
    ${mieteRestBlock}
  </div>
</div>`;

  const pageOffset = 1;

  // ── PAGE 2: NK-Liste + Klauseln §1–§8 ─────────────────────────────────────

  const page2 = `<div class="pdf-page page">
  ${hdr(d.wohnungName)}${ftr(2+pageOffset)}
  <div class="content">
    ${sec('Betriebskosten gem. \u00a7\u00a7\u00a01,\u00a02 BetrKV',true,true)}
    <p class="nk-intro">${d.kzMode === 'kalt_nk'
      ? 'Neben der Kaltmiete trägt der Mieter anteilig folgende Betriebskosten gemäß §§\u00a01,\u00a02 BetrKV in ihrer jeweils geltenden Fassung. Umlageschlüssel: wie in der Jahresabrechnung der Eigentümergemeinschaft (\u00a7\u00a0556a Abs.\u00a03 BGB), sonst nach Wohnfläche; verbrauchsabhängige Kosten nach Verbrauch. Heizung und Warmwasser werden nach den Vorschriften der Heizkostenverordnung abgerechnet. Entstehen nach Vertragsschluss neue Betriebskosten i.\u202fS.\u202fd. BetrKV, können diese vom Vermieter auf den Mieter umgelegt werden.'
      : 'In der monatlichen Pauschalmiete sind sämtliche nachfolgenden Betriebskosten (\u00a7\u00a7\u00a01, 2 BetrKV) bereits enthalten. Eine gesonderte Umlage oder Nachforderung erfolgt nicht; die Auflistung dient der Transparenz.'}</p>
    <div class="nk-grid">${nkRows}</div>
    ${rntContractClauses(d, 'kurzzeit', eur, cl)}
  </div>
</div>`;

  // ── PAGE 3: Anmerkungen, Unterschriften (the page flow moves §§ here when page 2 is full) ──

  const page3 = `<div class="pdf-page page">
  ${hdr(d.wohnungName)}${ftr(3+pageOffset)}
  <div class="content">
    <div class="sigwrap"><!-- Dec 2026: Anmerkungen + signatures move to a next page together (as Casa .sigwrap) -->
    <div class="comment-label">Sonstige Anmerkungen</div>
    <div class="comment-line"></div><div class="comment-line"></div>
    <div class="comment-line"></div><div class="comment-line"></div>
    <div class="comment-line"></div>
    ${sigBlock()}
    </div>
  </div>
</div>`;

  const page4 = !d.inventar.length ? '' : `<div class="pdf-page page">
  ${hdr(d.wohnungName)}${ftr(4+pageOffset)}
  <div class="content">
    ${sec('Anlage A \u2014 Inventar',true,true)}
    <table class="inv-table">
      <thead><tr><th>Gegenstand</th><th>Anzahl</th></tr></thead>
      <tbody>${invRows}</tbody>
    </table>
  </div>
</div>`;

  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"/>
<title>Kurzzeitmietvertrag \u2014 ${d.wohnungName}</title>
<style>${CC_PDF_FONTS}</style><style>${CSS}</style></head>
<body>${page1}${page1b}${page2}${page3}${page4}</body></html>`;
}


/* ── PDF GENERATOR ────────────────────────────────────────────────────────── */

async function _generateRentalKurzzeitPDF() {
  const container = document.getElementById('_pdfRenderContainer');
  if (!container) return;
  const pages = container.querySelectorAll('.pdf-page');
  if (!pages.length) return;
  const { jsPDF } = window.jspdf;
  const pdf  = new jsPDF({ unit:'px', format:'a4', orientation:'portrait' });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();
  for (let i = 0; i < pages.length; i++) {
    const canvas = await html2canvas(pages[i], { scale:2, useCORS:true, backgroundColor:'#ffffff', logging:false });
    if (i > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pdfW, pdfH);
  }
  const wohnungName = container.querySelector('.hdr__room-name')?.textContent?.trim() || 'Wohnung';
  const mieterName  = [...(container.querySelectorAll('.kv__v')||[])]
    .find(el => el.previousElementSibling?.textContent?.includes('Name'))
    ?.textContent?.trim() || 'Mieter';
  await ccOpenPdf(pdf, `Kurzzeitmiete_${wohnungName}_${mieterName.replace(/\s+/g,'_')}.pdf`);   // Phase 1
}
