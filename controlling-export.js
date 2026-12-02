/* ─────────────────────────────────────────────────────────────
   CONTROLLING — EXPORT (One-off invoices of one year): Excel · PDF A4
   controlling-export.js

   Export panel in One-off: Format (Excel · PDF) · Objekte (alle · eines)
   Both formats come from ONE data function (cxInvoiceData) → identical numbers:
     Nr. · Produkt · Geschäft · Preis · Rechnungsdatum
     · sorted by Rechnungsdatum, Nr. = 1, 2, 3 … per property in that order
     · Rein (refund) → negative Preis · NK / Hausgeld Abrechnungen are not included
   Excel  Rechnungen_2026[_Objekt].xlsx — one sheet per property, Summe as formula,
          € format, real dates, filter; iPhone share sheet
   PDF    Rechnungen_2026[_Objekt].pdf — A4 portrait, real text (sharp, small,
          searchable): overview page (all properties), then one page per property,
          column heads repeat on every page, "Seite x von y".
          Opens like the contracts (pdf-open.js): iPhone viewer on top of the app;
          installed app → "Open PDF" + "Save / Share" appear in place of the button.
   Libraries load in the background when the panel opens, so the tap can open
   the viewer / share sheet right away (iPhone only allows that from a tap).
   ───────────────────────────────────────────────────────────── */

'use strict';

const CX_XLSX_URL   = window.CX_XLSX_URL   || 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const CX_JSPDF_URL  = window.CX_JSPDF_URL  || 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const CX_ATABLE_URL = window.CX_ATABLE_URL || 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js';
const _cxLibs = {};
function _cxLoadScript(url) {
  if (_cxLibs[url]) return _cxLibs[url];
  _cxLibs[url] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.onload = () => resolve();
    s.onerror = () => { delete _cxLibs[url]; reject(new Error('Bibliothek konnte nicht geladen werden')); };
    document.head.appendChild(s);
  });
  return _cxLibs[url];
}
function cxXlsxPreload() { return window.XLSX ? Promise.resolve() : _cxLoadScript(CX_XLSX_URL); }
function cxPdfPreload() {
  const ready = () => window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable;
  if (ready()) return Promise.resolve();
  return (window.jspdf ? Promise.resolve() : _cxLoadScript(CX_JSPDF_URL)).then(() => ready() ? null : _cxLoadScript(CX_ATABLE_URL));
}
const _cxPdfReady = () => !!(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable);

/* ── the one data source for Excel and PDF ── */
function cxInvoiceData(year, pid) {
  const rows = (window._ctrl.one_time || []).filter(o =>
    !(typeof CX_ABR_KINDS !== 'undefined' && CX_ABR_KINDS.includes(o.kind)) && Number(String(o.invoice_date || '').slice(0, 4)) === year &&
    !(typeof ctlIsCasaJa === 'function' && ctlIsCasaJa(o)) &&          // Fix 3: Casa Jahresabrechnungen are Abrechnungen, not invoices
    (!pid || Number(o.property_id) === Number(pid)));
  const order = window._ctrl.properties.slice().sort((a, b) => (b.active === a.active ? 0 : a.active ? -1 : 1) || a.id - b.id);
  const groups = [];
  for (const p of order) {
    const list = rows.filter(o => Number(o.property_id) === p.id)
      .sort((a, b) => String(a.invoice_date).localeCompare(String(b.invoice_date)) || (Number(a.id) || 0) - (Number(b.id) || 0));
    if (!list.length) continue;
    // Kaufnebenkosten (Notar, Grundbuch, Grunderwerbsteuer, Makler) get their own list and sum: part of the purchase
    const mk = arr => { let nr = 0, total = 0;
      const items = arr.map(o => {
        const price = Math.round((Number(o.direction) === 1 ? -1 : 1) * (Number(o.amount) || 0) * 100) / 100;
        total += price;
        return { nr: ++nr, item: o.item || '', company: o.company || '', price, date: String(o.invoice_date).slice(0, 10) };
      });
      // Nov 2026 fix: "Rechnungen" counts invoices only — refunds, bonuses and "paid to you directly" lines are listed
      // (they lower the Summe) but are no Rechnung; the count said 12 where the One-off tab says 10 invoices
      // #16 (Nov 2026): paid (Bezahlt) and back (Zurück) apart too — the One-off cards show the same three figures
      const f = _cxOtFig(arr);
      return { items, total: Math.round(total * 100) / 100, nInv: f.nInv, paid: f.paid, back: f.back }; };
    const reg = mk(list.filter(o => o.kind !== 'Kaufnebenkosten')), knk = mk(list.filter(o => o.kind === 'Kaufnebenkosten'));
    groups.push({ p, items: reg.items, total: reg.total, nInv: reg.nInv, paid: reg.paid, back: reg.back, knk: knk.items, knkTotal: knk.total });
  }
  return groups;
}
/* properties that have invoices in the year (for the Objekte choice) */
function cxInvoiceProps(year) { return cxInvoiceData(year, null).map(g => g.p); }

function _cxExportName(year, pid, ext) {
  const p = pid ? ctlProp(Number(pid)) : null;
  const base = ['Rechnungen', year, p ? p.name : ''].filter(Boolean).join('_');
  return base.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss').replace(/[^\x00-\x7F]/g, c => _CX_TR[c] || c)   // x4: Ł → L, ı → i in file names too
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^_+|_+$/g, '') + '.' + ext;
}
const _cxSay = t => { if (typeof ctlToast === 'function') ctlToast(t); };
const _CX_OFFLINE = 'Could not load – check the internet connection';   // #13: messages in English, like the year export

/* ── EXCEL ─────────────────────────────────────────────────── */
function _cxSheetName(name, used) {
  let n = String(name || 'Objekt').replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Objekt';
  const base = n; let i = 2;
  while (used.has(n.toLowerCase())) { const suf = ' (' + i++ + ')'; n = base.slice(0, 31 - suf.length) + suf; }
  used.add(n.toLowerCase());
  return n;
}
function cxBuildInvoiceWorkbook(year, pid) {
  const X = window.XLSX, wb = X.utils.book_new(), used = new Set();
  const groups = cxInvoiceData(year, pid);
  let lines = 0;
  for (const g of groups) {
    lines += g.items.length + g.knk.length;                        // #11: income lines (bonus, refund) are exported too
    const dt = d => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
    const aoa = [['Nr.', 'Produkt', 'Geschäft', 'Preis', 'Rechnungsdatum']];
    for (const it of g.items) aoa.push([it.nr, it.item, it.company, it.price, dt(it.date)]);
    const last = aoa.length;
    // #16: something came back (refund, return, bonus) → Bezahlt and Zurück above the Summe (netto), as the One-off card
    const split = g.back > 0 && g.items.length > 0;
    if (g.items.length) {                                            // C3: only Kaufnebenkosten → no empty table, no 'Summe 0,00 €'
      aoa.push([]);
      if (split) { aoa.push(['', 'Bezahlt', '', null, '']); aoa.push(['', 'Zurück', '', null, '']); }
      aoa.push(['', split ? 'Summe (netto)' : 'Summe', '', null, '']);
    }
    const sumRow = aoa.length - 1;                                   // 0-based row of the Summe
    let kFirst = 0, kLast = 0;
    if (g.knk.length) {                                              // Kaufnebenkosten: own block, own sum (not in the Summe above)
      aoa.push([]);
      aoa.push(['', 'Kaufnebenkosten (Anschaffungsnebenkosten, nicht im Cashflow)', '', '', '']);
      kFirst = aoa.length + 1;
      for (const it of g.knk) aoa.push([it.nr, it.item, it.company, it.price, dt(it.date)]);
      kLast = aoa.length;
      aoa.push(['', 'Summe Kaufnebenkosten', '', null, '']);
    }
    const ws = X.utils.aoa_to_sheet(aoa, { cellDates: true });
    if (split) {
      ws[X.utils.encode_cell({ r: sumRow - 2, c: 3 })] = { t: 'n', f: 'SUMIF(D2:D' + last + ',">0")', v: g.paid };
      ws[X.utils.encode_cell({ r: sumRow - 1, c: 3 })] = { t: 'n', f: 'SUMIF(D2:D' + last + ',"<0")', v: -g.back };
    }
    if (g.items.length) ws[X.utils.encode_cell({ r: sumRow, c: 3 })] = { t: 'n', f: 'SUM(D2:D' + last + ')', v: g.total };
    if (g.knk.length) ws[X.utils.encode_cell({ r: kLast, c: 3 })] = { t: 'n', f: 'SUM(D' + kFirst + ':D' + kLast + ')', v: g.knkTotal };
    for (let r = 1; r < aoa.length; r++) {
      const c = ws[X.utils.encode_cell({ r, c: 3 })]; if (c && c.t === 'n') c.z = '#,##0.00 "€";-#,##0.00 "€"';
      const d = ws[X.utils.encode_cell({ r, c: 4 })]; if (d && (d.t === 'd' || d.t === 'n')) d.z = 'dd.mm.yyyy';
    }
    ws['!cols'] = [{ wch: 5 }, { wch: 36 }, { wch: 24 }, { wch: 12 }, { wch: 15 }];
    if (g.items.length) ws['!autofilter'] = { ref: 'A1:E' + last };   // C3: no filter over the Kaufnebenkosten alone
    X.utils.book_append_sheet(wb, ws, _cxSheetName(g.p.name, used));
  }
  return { wb, lines, name: _cxExportName(year, pid, 'xlsx') };
}
async function cxExportInvoices(year, pid) {
  if (!window.XLSX) {
    _cxSay('Preparing the Excel …');
    try { await cxXlsxPreload(); _cxSay('Ready – tap again'); } catch (e) { _cxSay(_CX_OFFLINE); }
    return;
  }
  const { wb, lines, name } = cxBuildInvoiceWorkbook(year, pid);
  if (!lines) { _cxSay('No invoices in ' + year); return; }
  const data = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellDates: true });
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const file = typeof File === 'function' ? new File([data], name, { type }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  _cxSay(name + ' exported');
}

/* ── PDF (A4 portrait, real text) ─────────────────────────── */
const _CX_PDF = { ink: [61, 48, 39], txt: [58, 53, 48], mut: [154, 142, 126], line: [232, 226, 216], head: [243, 238, 230], acc: [184, 151, 106], neg: [165, 80, 56] };
// standard PDF fonts only know Latin-1 (+ €): no narrow spaces, typographic quotes are replaced
// #12: letters outside Latin-1 are written without their accent (Şahin → Sahin, Łukasz → Lukasz), not dropped; ⅓ → 1/3
const _CX_TR = { 'ł': 'l', 'Ł': 'L', 'ı': 'i', 'İ': 'I', 'đ': 'd', 'Đ': 'D', 'ħ': 'h', 'Ħ': 'H', 'ŧ': 't', 'Ŧ': 'T', 'ŋ': 'n', 'Ŋ': 'N', 'ĸ': 'k', 'ſ': 's', 'œ': 'oe', 'Œ': 'OE', 'ƒ': 'f' };
const _cxPdfTxt = s => String(s == null ? '' : s).replace(/[\u202f\u00a0]/g, ' ').replace(/[„“”]/g, '"').replace(/[‚‘’]/g, "'")
  .replace(/[^\x20-\x7E\u00A0-\u00FF€–—•…]/g, c => _CX_TR[c] || c.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\u2044/g, '/'))
  .replace(/[^\x20-\x7E\u00A0-\u00FF€–—•…]/g, '');
const _cxPdfEur = n => (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const _cxPdfDate = iso => iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '';
/* Dec 2026 · long property names and company names in the PDFs:
   _cxPdfClip  — a one-line text shortened with "…" to fit maxW mm (the running header never runs into "Stand …")
   _cxPdfTitle — the page title gets smaller (down to 14 pt) and only then takes a second line; never off the page
   _cxPdfHyph  — a word wider than its column breaks after one of its hyphens ("Schwarzenberger-" / "Oppenheimer"),
                 not in the middle of a letter run (current font); other words are left to the table */
const _cxPdfClip = (doc, s, maxW, charSpace) => {
  const w = t => doc.getTextWidth(t) + (charSpace || 0) * t.length;
  if (w(s) <= maxW) return s;
  let n = s.length;
  while (n > 1 && w(s.slice(0, n).trimEnd() + '…') > maxW) n--;
  return s.slice(0, n).trimEnd() + '…';
};
const _cxPdfTitle = (doc, t, x, y, maxW) => {
  doc.setFont('times', 'normal');
  let size = 22; doc.setFontSize(size);
  while (size > 14 && doc.getTextWidth(t) > maxW) doc.setFontSize(size -= 0.5);
  if (doc.getTextWidth(t) <= maxW) { doc.text(t, x, y); return; }
  const lines = doc.splitTextToSize(t, maxW);
  const two = [lines[0], _cxPdfClip(doc, lines.slice(1).join(' '), maxW)];
  doc.text(two, x, y - size * doc.getLineHeightFactor() * 25.4 / 72);   // the second line on the usual line
};
const _cxPdfHyph = (doc, text, w) => String(text).split('\n').map(par => par.split(' ').map(word => {
  if (doc.getTextWidth(word) <= w) return word;
  const parts = word.replace(/-/g, '-\u0000').split('\u0000').filter(Boolean);   // "Verwaltungs-" alone: nothing to break at
  if (parts[0] === '-' && parts.length > 1) parts.splice(0, 2, '-' + parts[1]);     // a leading "-" stays with its word
  if (parts.length < 2) return word;
  const out = []; let cur = '';
  parts.forEach(p => {
    if (cur && doc.getTextWidth(cur + p) > w) { out.push(cur); cur = p; } else cur += p;
  });
  out.push(cur);
  return out.join('\n');
}).join(' ')).join('\n');
// in a table's didParseCell: a body cell of a column with a fixed width gets _cxPdfHyph
const _cxPdfHyphCell = (doc, d, colStyles) => {
  const cs = colStyles[d.column.index];
  if (d.section !== 'body' || !cs || typeof cs.cellWidth !== 'number') return;
  const cp = d.cell.styles.cellPadding, pad = typeof cp === 'number' ? 2 * cp : (cp.left || 0) + (cp.right || 0);
  doc.setFont(d.cell.styles.font || 'helvetica', d.cell.styles.fontStyle || 'normal'); doc.setFontSize(d.cell.styles.fontSize);
  const txt = (d.cell.text || []).join('\n'), hy = _cxPdfHyph(doc, txt, cs.cellWidth - pad - 0.05);
  if (hy !== txt) d.cell.text = hy.split('\n');
};

function cxBuildInvoicePdf(year, pid) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const C = _CX_PDF, W = 210, M = 18;
  const groups = cxInvoiceData(year, pid);
  const stand = _cxPdfDate(cxToday());
  const single = pid ? ctlProp(Number(pid)) : null;
  const titleOf = () => 'Rechnungen ' + year + (single ? ' · ' + single.name : '');

  const pageTitle = (t, sub) => {
    doc.setTextColor(...C.ink);
    _cxPdfTitle(doc, _cxPdfTxt(t), M, 34, W - 2 * M);
    if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.mut); doc.text(_cxPdfTxt(sub), M, 41); }
  };
  // foot: one row, or several (#16: Bezahlt · Zurück · Summe (netto) — the rule above the first, the last one bold)
  // negCols: the amount columns whose negative values are shown in the refund colour (default: the price / Summe column)
  const table = (startY, head, body, foot, colStyles, negCols) => {
    const feet = foot ? (Array.isArray(foot[0]) ? foot : [foot]) : null, neg = negCols || [head.length === 5 ? 3 : 2];
    return doc.autoTable({
      startY, head: [head], body, foot: feet || undefined, showFoot: 'lastPage',
      margin: { left: M, right: M, top: 26, bottom: 20 },
      theme: 'plain', rowPageBreak: 'avoid',                                                   // Dec 2026: a row never splits over two pages
      styles: { font: 'helvetica', fontSize: 9, textColor: C.txt, cellPadding: { top: 2.2, bottom: 2.2, left: 2, right: 2 }, lineColor: C.line, lineWidth: { bottom: 0.2 }, overflow: 'linebreak' },
      headStyles: { fillColor: C.head, textColor: C.mut, fontStyle: 'bold', fontSize: 7.5, lineWidth: 0 },
      footStyles: { fontStyle: 'bold', textColor: C.ink, fontSize: 9.5, lineWidth: { top: 0.4 }, lineColor: C.acc },
      columnStyles: colStyles,
      didParseCell: d => {
        const cs = colStyles[d.column.index];
        _cxPdfHyphCell(doc, d, colStyles);
        if (cs && cs.halign && d.section !== 'body') d.cell.styles.halign = cs.halign;          // heads + Summe line up with their column
        if (d.section === 'body' && neg.includes(d.column.index) && String(d.cell.raw).startsWith('-')) d.cell.styles.textColor = C.neg;
        if (d.section === 'foot' && feet.length > 1) {                                          // #16: Bezahlt / Zurück plain, Summe (netto) bold
          const lastRow = d.row.index === feet.length - 1;
          if (!lastRow) { d.cell.styles.fontStyle = 'normal'; d.cell.styles.fontSize = 9; d.cell.styles.textColor = C.txt; }
          if (d.row.index > 0) d.cell.styles.lineWidth = 0;
          if (neg.includes(d.column.index) && String(d.cell.raw).startsWith('-')) d.cell.styles.textColor = C.neg;
        }
      },
    });
  };

  // Page 1 · overview (all properties) — a single-property export starts with its table
  if (!single) {
    pageTitle('Rechnungen ' + year, 'Alle Objekte · Stand ' + stand);
    const tot = groups.reduce((s, g) => s + g.total, 0), n = groups.reduce((s, g) => s + g.nInv, 0);
    const kTot = groups.reduce((s, g) => s + g.knkTotal, 0), hasK = groups.some(g => g.knk.length);
    // #16: something came back somewhere → Bezahlt · Zurück · Netto per property (as the One-off cards); else as before
    const hasB = groups.some(g => g.back > 0);
    const paid = groups.reduce((s, g) => s + g.paid, 0), back = groups.reduce((s, g) => s + g.back, 0);
    const zur = v => v > 0 ? _cxPdfEur(-v) : '–';
    if (hasB) table(50, ['Objekt', 'Rechnungen', 'Bezahlt', 'Zurück', 'Netto'].concat(hasK ? ['Kaufnebenkosten'] : []),
      groups.map(g => [_cxPdfTxt(g.p.name), String(g.nInv), _cxPdfEur(g.paid), zur(g.back), _cxPdfEur(g.total)].concat(hasK ? [g.knk.length ? _cxPdfEur(g.knkTotal) : '–'] : [])),
      ['Gesamt', String(n), _cxPdfEur(paid), zur(back), _cxPdfEur(tot)].concat(hasK ? [_cxPdfEur(kTot)] : []),
      hasK ? { 1: { halign: 'right', cellWidth: 21 }, 2: { halign: 'right', cellWidth: 27 }, 3: { halign: 'right', cellWidth: 25 }, 4: { halign: 'right', cellWidth: 27 }, 5: { halign: 'right', cellWidth: 29 } }
           : { 1: { halign: 'right', cellWidth: 24 }, 2: { halign: 'right', cellWidth: 31 }, 3: { halign: 'right', cellWidth: 29 }, 4: { halign: 'right', cellWidth: 31 } },
      [3, 4]);
    else if (hasK) table(50, ['Objekt', 'Rechnungen', 'Summe', 'Kaufnebenkosten'],
      groups.map(g => [_cxPdfTxt(g.p.name), String(g.nInv), _cxPdfEur(g.total), g.knk.length ? _cxPdfEur(g.knkTotal) : '–']),
      ['Gesamt', String(n), _cxPdfEur(tot), _cxPdfEur(kTot)],
      { 1: { halign: 'right', cellWidth: 26 }, 2: { halign: 'right', cellWidth: 32 }, 3: { halign: 'right', cellWidth: 36 } });
    else table(50, ['Objekt', 'Rechnungen', 'Summe'],
      groups.map(g => [_cxPdfTxt(g.p.name), String(g.nInv), _cxPdfEur(g.total)]),
      ['Gesamt', String(n), _cxPdfEur(tot)],
      { 1: { halign: 'right', cellWidth: 30 }, 2: { halign: 'right', cellWidth: 38 } });
    if (hasK) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...C.mut);
      doc.text(_cxPdfTxt('Kaufnebenkosten (Notar, Grundbuch, Grunderwerbsteuer, Makler) sind Anschaffungsnebenkosten und ' + (hasB ? 'in Bezahlt, Zurück und Netto' : 'in der Summe') + ' nicht enthalten.'),
        M, doc.lastAutoTable.finalY + 8, { maxWidth: W - 2 * M });
    }
  }
  const pageProp = {};                                    // page → property (continuation pages keep its name in the header)
  groups.forEach((g, i) => {
    if (!single || i > 0) doc.addPage();
    const first = doc.getNumberOfPages();
    pageTitle(g.p.name, [g.nInv ? g.nInv + (g.nInv === 1 ? ' Rechnung' : ' Rechnungen') : '',
      g.knk.length ? g.knk.length + ' Kaufnebenkosten' : '', String(year), 'Stand ' + stand].filter(Boolean).join(' · '));
    const cols = { 0: { cellWidth: 11, textColor: C.mut }, 2: { cellWidth: 42 }, 3: { halign: 'right', cellWidth: 27 }, 4: { halign: 'right', cellWidth: 29 } };
    let y = 50;
    if (g.items.length) {
      table(y, ['Nr.', 'Produkt', 'Geschäft', 'Preis', 'Rechnungsdatum'],
        g.items.map(it => [String(it.nr), _cxPdfTxt(it.item), _cxPdfTxt(it.company), _cxPdfEur(it.price), _cxPdfDate(it.date)]),
        g.back > 0 ? [['', 'Bezahlt', '', _cxPdfEur(g.paid), ''], ['', 'Zurück', '', _cxPdfEur(-g.back), ''], ['', 'Summe (netto)', '', _cxPdfEur(g.total), '']]   // #16
                   : ['', 'Summe', '', _cxPdfEur(g.total), ''], cols);
      y = doc.lastAutoTable.finalY + 14;
    }
    if (g.knk.length) {                                    // Kaufnebenkosten: own table, own sum, clearly labelled
      // Dec 2026: a row never splits over two pages — the heading moves to a new page with its first row (and the Summe of
      // a single row) when they would not fit under it: never "Kaufnebenkosten" alone at the bottom of a page
      const k0 = g.knk[0], wd = [11, W - 2 * M - 109, 42, 27, 29];
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      const lines = [String(k0.nr), _cxPdfTxt(k0.item), _cxPdfTxt(k0.company), _cxPdfEur(k0.price), _cxPdfDate(k0.date)]
        .map((t, i) => doc.splitTextToSize(_cxPdfHyph(doc, t, wd[i] - 4.05), wd[i] - 4).length);
      const need = 9 + 7.5 + 4.4 + Math.max(...lines) * 9 * 25.4 / 72 * doc.getLineHeightFactor() + (g.knk.length === 1 ? 8.5 : 0) + 1;
      if (y > 235 || y + need > 297 - 20) { doc.addPage(); y = 34; }
      doc.setFont('times', 'normal'); doc.setFontSize(14); doc.setTextColor(...C.ink);
      doc.text('Kaufnebenkosten', M, y);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...C.mut);
      doc.text(_cxPdfTxt('Anschaffungsnebenkosten · nicht im Cashflow' + (g.items.length ? ', nicht in der Summe oben' : '')), M, y + 5);   // C3: no Summe above → not mentioned
      table(y + 9, ['Nr.', 'Produkt', 'Geschäft', 'Preis', 'Rechnungsdatum'],
        g.knk.map(it => [String(it.nr), _cxPdfTxt(it.item), _cxPdfTxt(it.company), _cxPdfEur(it.price), _cxPdfDate(it.date)]),
        ['', 'Summe Kaufnebenkosten', '', _cxPdfEur(g.knkTotal), ''], cols);
    }
    for (let pg = first; pg <= doc.getNumberOfPages(); pg++) pageProp[pg] = g.p.name;
  });

  // header + footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...C.mut);
    const hdr = 'Rechnungen ' + year + (pageProp[i] ? ' · ' + pageProp[i] : '');
    doc.text(_cxPdfClip(doc, _cxPdfTxt(hdr.toUpperCase()), W - 2 * M - doc.getTextWidth('Stand ' + stand) - 6, 0.6), M, 14, { charSpace: 0.6 });
    doc.text('Stand ' + stand, W - M, 14, { align: 'right' });
    doc.setDrawColor(...C.line); doc.setLineWidth(0.2); doc.line(M, 17, W - M, 17);
    doc.text(_cxPdfTxt(titleOf()) + ' · Seite ' + i + ' von ' + pages, W / 2, 287, { align: 'center' });
  }
  return { doc, count: groups.reduce((s, g) => s + g.nInv + g.knk.length, 0), name: _cxExportName(year, pid, 'pdf') };
}

/* Tap on "PDF erstellen" (btn = the tapped button; its parent gets "Open PDF" + "Save / Share" in the installed app) */
async function cxExportInvoicesPdf(year, pid, btn) {
  if (typeof window.sbL === 'undefined' && typeof _ctlSupa !== 'undefined') window.sbL = _ctlSupa;   // pdf-open.js uses sbL (temp storage)
  if (!_cxPdfReady()) {
    _cxSay('Preparing the PDF …');
    try { await cxPdfPreload(); _cxSay('Ready – tap again'); } catch (e) { _cxSay(_CX_OFFLINE); }
    return;
  }
  const pre = cxInvoiceData(year, pid);
  if (!pre.length) { _cxSay('No invoices in ' + year); return; }
  const viaViewer = typeof ccOpenPdf === 'function';
  if (viaViewer) {                                        // same behaviour as the contracts
    try { _ccLastTrigger = btn || null; } catch (e) {}
    if (typeof CC_STANDALONE !== 'undefined' && !CC_STANDALONE && typeof _ccOpenWaitingTab === 'function') _ccOpenWaitingTab();   // still inside the tap
  }
  let out;
  try { out = cxBuildInvoicePdf(year, pid); }
  catch (e) { if (typeof _ccCloseWaitingTab === 'function') _ccCloseWaitingTab(); _cxSay('PDF failed – ' + String(e.message || e).slice(0, 80)); return; }
  if (viaViewer) { await ccOpenPdf(out.doc, out.name); return; }
  const blob = out.doc.output('blob');                    // without pdf-open.js: share sheet / download
  const file = typeof File === 'function' ? new File([blob], out.name, { type: 'application/pdf' }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: out.name }); } catch (e) {} return; }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = out.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/* ══ KAUFNEBENKOSTEN · every year, per purchase (for the Steuerberater) ══════════════
   One PDF / Excel: every line (Art · Kauf/Grundschuld · Beschreibung · Firma · Datum · Betrag — Betrag last, under it the sums),
   the sum, subtotals per Art, and Kauf vs Grundschuld (Notar / Grundbuch without it = still open). */
const _CX_KNK_ORDER = ['Makler', 'Notar', 'Grundbuch', 'Grunderwerbsteuer', 'Sonstiges'];
function cxKnkData(pid) {
  const rows = typeof cxKnkRows === 'function' ? cxKnkRows(pid || null) : [];
  const r2 = v => Math.round(v * 100) / 100;
  const groups = [];
  for (const p of window._ctrl.properties.slice().sort((a, b) => a.id - b.id)) {
    const list = rows.filter(o => Number(o.property_id) === p.id);
    if (!list.length) continue;
    let nr = 0;
    const items = list.map(o => ({ nr: ++nr, type: o.knk_type || '', part: o.knk_type === 'Notar' || o.knk_type === 'Grundbuch' ? (o.knk_part || '') : '',
      item: o.item || '', company: o.company || '', date: String(o.invoice_date).slice(0, 10),
      price: r2((Number(o.direction) === 1 ? -1 : 1) * (Number(o.amount) || 0)) }));
    const sum = f => r2(items.filter(f).reduce((s, i) => s + i.price, 0));
    const total = sum(() => true);
    const byType = _CX_KNK_ORDER.concat(['']).map(t => ({ t: t || 'ohne Art', sum: sum(i => i.type === t) })).filter(x => x.sum);
    const grund = sum(i => i.part === 'Grundschuld');
    const open = sum(i => !i.type || ((i.type === 'Notar' || i.type === 'Grundbuch') && !i.part));
    const years = [...new Set(items.map(i => i.date.slice(0, 4)))].sort();
    groups.push({ p, items, total, byType, grund, open, kauf: r2(total - grund - open), years });
  }
  return groups;
}
const _cxKnkPartLbl = i => i.part === 'Grundschuld' ? 'Grundschuld' : i.part === 'Kauf' ? 'Kauf' : ((i.type === 'Notar' || i.type === 'Grundbuch') ? 'offen' : '');
function _cxKnkName(pid, ext) {
  const p = pid ? ctlProp(Number(pid)) : null;
  const base = 'Kaufnebenkosten_' + (p ? p.name : 'alle_Objekte');
  return base.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss').replace(/[^\x00-\x7F]/g, c => _CX_TR[c] || c)   // x4: Ł → L, ı → i in file names too
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_{2,}/g, '_').replace(/^_+|_+$/g, '') + '.' + ext;
}

function cxBuildKnkPdf(pid) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const C = _CX_PDF, W = 210, M = 18;
  const groups = cxKnkData(pid), stand = _cxPdfDate(cxToday()), single = pid ? ctlProp(Number(pid)) : null;
  const yrs = g => g.years.length > 1 ? g.years[0] + '–' + g.years[g.years.length - 1] : g.years[0];
  const pageTitle = (t, sub) => {
    doc.setTextColor(...C.ink); _cxPdfTitle(doc, _cxPdfTxt(t), M, 34, W - 2 * M);
    if (sub) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...C.mut); doc.text(_cxPdfTxt(sub), M, 41); }
  };
  const table = (startY, head, body, foot, colStyles, amtCol) => doc.autoTable({
    startY, head: [head], body, foot: foot ? [foot] : undefined, showFoot: 'lastPage',
    margin: { left: M, right: M, top: 26, bottom: 20 }, theme: 'plain', rowPageBreak: 'avoid',   // Dec 2026: a row never splits over two pages
    styles: { font: 'helvetica', fontSize: 8.6, textColor: C.txt, cellPadding: { top: 2, bottom: 2, left: 1.8, right: 1.8 }, lineColor: C.line, lineWidth: { bottom: 0.2 }, overflow: 'linebreak' },
    headStyles: { fillColor: C.head, textColor: C.mut, fontStyle: 'bold', fontSize: 7.3, lineWidth: 0 },
    footStyles: { fontStyle: 'bold', textColor: C.ink, fontSize: 9.3, lineWidth: { top: 0.4 }, lineColor: C.acc },
    columnStyles: colStyles,
    didParseCell: d => {
      const cs = colStyles[d.column.index];
      _cxPdfHyphCell(doc, d, colStyles);
      if (cs && cs.halign && d.section !== 'body') d.cell.styles.halign = cs.halign;
      if (d.section === 'body' && d.column.index === amtCol && String(d.cell.raw).startsWith('-')) d.cell.styles.textColor = C.neg;
    },
  });
  const note = (y, t) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.3); doc.setTextColor(...C.mut); doc.text(_cxPdfTxt(t), M, y, { maxWidth: W - 2 * M }); };

  if (!single) {
    pageTitle('Kaufnebenkosten', 'Alle Objekte · alle Jahre · Stand ' + stand);
    const tot = groups.reduce((s, g) => s + g.total, 0), n = groups.reduce((s, g) => s + g.items.length, 0);
    table(50, ['Objekt', 'Jahre', 'Posten', 'Summe'],
      groups.map(g => [_cxPdfTxt(g.p.name), yrs(g), String(g.items.length), _cxPdfEur(g.total)]),
      ['Gesamt', '', String(n), _cxPdfEur(tot)],
      { 1: { cellWidth: 28 }, 2: { halign: 'right', cellWidth: 20 }, 3: { halign: 'right', cellWidth: 34 } }, 3);
    note(doc.lastAutoTable.finalY + 8, 'Anschaffungsnebenkosten je Kauf: Makler, Notar, Grundbuch, Grunderwerbsteuer. Kauf / Grundschuld laut Rechnung; die steuerliche Behandlung klärt der Steuerberater.');
  }
  const pageProp = {};
  groups.forEach((g, i) => {
    if (!single || i > 0) doc.addPage();
    const first = doc.getNumberOfPages();
    pageTitle(g.p.name, 'Kaufnebenkosten · ' + yrs(g) + ' · ' + g.items.length + ' Posten · Stand ' + stand);
    table(50, ['Nr.', 'Art', 'Für', 'Beschreibung', 'Firma', 'Datum', 'Betrag'],
      g.items.map(it => [String(it.nr), _cxPdfTxt(it.type || '–'), _cxKnkPartLbl(it), _cxPdfTxt(it.item), _cxPdfTxt(it.company), _cxPdfDate(it.date), _cxPdfEur(it.price)]),
      ['', 'Summe', '', '', '', '', _cxPdfEur(g.total)],
      // Dec 2026: Art 30.5 / Für 21.5 mm — "Grunderwerbsteuer" and "Grundschuld" fit on one line (were cut "Grunderwerbste / uer")
      { 0: { cellWidth: 9, textColor: C.mut }, 1: { cellWidth: 30.5 }, 2: { cellWidth: 21.5 }, 4: { cellWidth: 30 }, 5: { halign: 'right', cellWidth: 19.5 }, 6: { halign: 'right', cellWidth: 23 } }, 6);
    let y = doc.lastAutoTable.finalY + 12;
    if (y > 225) { doc.addPage(); y = 34; }
    doc.setFont('times', 'normal'); doc.setFontSize(13); doc.setTextColor(...C.ink); doc.text('Zusammenfassung', M, y);
    const rows = g.byType.map(x => ['nach Art · ' + x.t, _cxPdfEur(x.sum)])
      .concat([['davon Kauf (Anschaffungsnebenkosten)', _cxPdfEur(g.kauf)], ['davon Grundschuld (Finanzierung)', _cxPdfEur(g.grund)]])
      .concat(g.open ? [['davon noch nicht zugeordnet (Notar / Grundbuch)', _cxPdfEur(g.open)]] : []);
    table(y + 4, ['', 'Betrag'], rows, ['Kaufnebenkosten gesamt', _cxPdfEur(g.total)], { 1: { halign: 'right', cellWidth: 34 } }, 1);
    for (let pg = first; pg <= doc.getNumberOfPages(); pg++) pageProp[pg] = g.p.name;
  });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...C.mut);
    doc.text(_cxPdfClip(doc, _cxPdfTxt(('Kaufnebenkosten' + (pageProp[i] ? ' · ' + pageProp[i] : '')).toUpperCase()), W - 2 * M - doc.getTextWidth('Stand ' + stand) - 6, 0.6), M, 14, { charSpace: 0.6 });
    doc.text('Stand ' + stand, W - M, 14, { align: 'right' });
    doc.setDrawColor(...C.line); doc.setLineWidth(0.2); doc.line(M, 17, W - M, 17);
    doc.text(_cxPdfTxt('Kaufnebenkosten' + (single ? ' · ' + single.name : '')) + ' · Seite ' + i + ' von ' + pages, W / 2, 287, { align: 'center' });
  }
  return { doc, count: groups.reduce((s, g) => s + g.items.length, 0), name: _cxKnkName(pid, 'pdf') };
}

function cxBuildKnkWorkbook(pid) {
  const X = window.XLSX, wb = X.utils.book_new(), used = new Set();
  const groups = cxKnkData(pid);
  let count = 0;
  const eur = '#,##0.00 "€";-#,##0.00 "€"';
  for (const g of groups) {
    count += g.items.length;
    const aoa = [['Nr.', 'Art', 'Für', 'Beschreibung', 'Firma', 'Datum', 'Betrag']];   // Betrag last, like the PDF
    for (const it of g.items) aoa.push([it.nr, it.type, _cxKnkPartLbl(it), it.item, it.company,
      new Date(Number(it.date.slice(0, 4)), Number(it.date.slice(5, 7)) - 1, Number(it.date.slice(8, 10))), it.price]);
    const last = aoa.length;
    aoa.push([]); aoa.push(['', 'Summe', '', '', '', '', null]);
    aoa.push([]);
    g.byType.forEach(x => aoa.push(['', 'nach Art · ' + x.t, '', '', '', '', x.sum]));
    aoa.push(['', 'davon Kauf (Anschaffungsnebenkosten)', '', '', '', '', g.kauf]);
    aoa.push(['', 'davon Grundschuld (Finanzierung)', '', '', '', '', g.grund]);
    if (g.open) aoa.push(['', 'davon noch nicht zugeordnet (Notar / Grundbuch)', '', '', '', '', g.open]);
    const ws = X.utils.aoa_to_sheet(aoa, { cellDates: true });
    ws[X.utils.encode_cell({ r: last + 1, c: 6 })] = { t: 'n', f: 'SUM(G2:G' + last + ')', v: g.total };
    for (let r = 1; r < aoa.length; r++) {
      const c = ws[X.utils.encode_cell({ r, c: 6 })]; if (c && c.t === 'n') c.z = eur;
      const d = ws[X.utils.encode_cell({ r, c: 5 })]; if (d && (d.t === 'd' || d.t === 'n')) d.z = 'dd.mm.yyyy';
    }
    ws['!cols'] = [{ wch: 5 }, { wch: 18 }, { wch: 12 }, { wch: 42 }, { wch: 24 }, { wch: 12 }, { wch: 13 }];
    ws['!autofilter'] = { ref: 'A1:G' + last };
    X.utils.book_append_sheet(wb, ws, _cxSheetName(g.p.name, used));
  }
  return { wb, count, name: _cxKnkName(pid, 'xlsx') };
}

async function cxExportKnk(pid) {
  if (!window.XLSX) {
    _cxSay('Preparing the Excel …');
    try { await cxXlsxPreload(); _cxSay('Ready – tap again'); } catch (e) { _cxSay(_CX_OFFLINE); }
    return;
  }
  const { wb, count, name } = cxBuildKnkWorkbook(pid);
  if (!count) { _cxSay('No Kaufnebenkosten'); return; }
  const data = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellDates: true });
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const file = typeof File === 'function' ? new File([data], name, { type }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(new Blob([data], { type })), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  _cxSay(name + ' exported');
}

/* Tap on "Create PDF" with Kaufnebenkosten chosen — same delivery as the invoice PDF */
async function cxExportKnkPdf(pid, btn) {
  if (typeof window.sbL === 'undefined' && typeof _ctlSupa !== 'undefined') window.sbL = _ctlSupa;
  if (!_cxPdfReady()) {
    _cxSay('Preparing the PDF …');
    try { await cxPdfPreload(); _cxSay('Ready – tap again'); } catch (e) { _cxSay(_CX_OFFLINE); }
    return;
  }
  if (!cxKnkData(pid).length) { _cxSay('No Kaufnebenkosten'); return; }
  const viaViewer = typeof ccOpenPdf === 'function';
  if (viaViewer) {
    try { _ccLastTrigger = btn || null; } catch (e) {}
    if (typeof CC_STANDALONE !== 'undefined' && !CC_STANDALONE && typeof _ccOpenWaitingTab === 'function') _ccOpenWaitingTab();
  }
  let out;
  try { out = cxBuildKnkPdf(pid); }
  catch (e) { if (typeof _ccCloseWaitingTab === 'function') _ccCloseWaitingTab(); _cxSay('PDF failed – ' + String(e.message || e).slice(0, 80)); return; }
  if (viaViewer) { await ccOpenPdf(out.doc, out.name); return; }
  const blob = out.doc.output('blob');
  const file = typeof File === 'function' ? new File([blob], out.name, { type: 'application/pdf' }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: out.name }); } catch (e) {} return; }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = out.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
