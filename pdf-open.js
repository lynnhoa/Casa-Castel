/* ─────────────────────────────────────────────────────────────
   REAL ESTATE MANAGEMENT — PDF OPEN + GENERATOR DRAFTS
   pdf-open.js   (loaded by landlord.html, rentals-index.html, settlements.html,
                  maintenance.html and controlling.html)

   WHY THIS FILE EXISTS
   The old PDF code moved the app page itself to the PDF (pdf.save /
   download link). On iPhone that unloads the app, so closing the PDF
   restarted it and sent you to the login page with the form gone.

   HOW IT WORKS NOW
   1. The PDF is created once (print quality, low memory).
   2. It is stored for a few minutes in the private "pdf-temp" storage
      (only a logged-in landlord can read it) and opened with a
      10-minute link:
        · iPhone  → the iPhone's own full-page PDF viewer opens ON TOP of
                    the app (Share → Save to Files / Mail, Done → back)
        · Computer → the browser's PDF viewer opens in a new tab
      The app page is never replaced, so everything you typed stays.
   3. The PDF tab / viewer is opened AT THE MOMENT you tap "Generate PDF"
      (showing "Creating PDF…"), and the finished PDF is loaded into it.
      Phones and browsers only allow opening directly from a tap — creating
      the PDF takes a few seconds, so waiting would get it blocked.
      (A "PDF ready" sheet is only a last resort if even that is blocked.)
      Installed app (home-screen icon): the app page is never replaced; after
      creating, the Generate button becomes "Open PDF" (iPhone viewer on top of
      the app, X brings you back) + "Save / Share" (real file name).
   4. If the temporary storage is not reachable, the iPhone share menu
      (or a normal download on the computer) is used instead.
   5. Generator drafts: what you type in a generator is kept for 2 hours
      (cleared on Cancel / logout) and restored if the app ever restarts.

   Public API:
     ccRenderPagesToPdf(container, opts) → jsPDF (one render per .pdf-page; opts: strict, only, onPage, pageSec)
     ccPdfStylesReady(container)     → waits until a PDF box's own styles + fonts are in (before measuring it)
     ccPdfFontsLoad(all)             → loads the PDF fonts in the app page (all: also puts CC_PDF_FONTS_ALL into <head>)
     CC_PDF_FONTS / CC_PDF_FONTS_ALL → the PDF fonts' @font-face rules (fonts/pdf/) for a template's <style>
     ccOpenPdf(pdfOrBlob, filename)  → opens the PDF as described above
     ccOpenUrl(url, label)           → opens an existing (signed) link
     ccDraftAutoSave(key, root, metaFn) / ccDraftGet(key)
     ccDraftApply(root, draft) / ccDraftClear(key) / ccDraftClearAll()
   Depends on: supabase-client.js (sbL), html2canvas (lib/html2canvas-1.4.1-cc.min.js), jsPDF, fonts/pdf/*.woff2
   ───────────────────────────────────────────────────────────── */

const CC_PDF_BUCKET        = 'pdf-temp';
const CC_PDF_LINK_SECONDS  = 1800;           // the opening link works for 30 minutes
const CC_PDF_KEEP_MINUTES  = 40;             // older temporary PDFs are deleted (after the link has expired)
const CC_DRAFT_MAX_MS      = 2 * 60 * 60 * 1000;   // generator drafts: 2 hours
const CC_DRAFT_PREFIX      = 'cc_draft_';
const CC_APT_DRAFT_KEY     = 'rnt_apt_contract_draft';   // existing Rentals apartments draft

/* ── FILE NAME ──────────────────────────────────────────────
   ASCII only (Übergabeprotokoll → Uebergabeprotokoll): iOS and some
   browsers mishandle umlauts in file names.                      */
/* Uniform file name for every generated PDF:
     Dokument _ [Einzug|Auszug] _ Objekt _ [Mieter] .pdf
   Empty parts are left out (no "Los_Angeles_Los_Angeles" when no tenant is typed).
   ccPdfSafeName() then turns umlauts/spaces into iPhone-safe characters.   */
function ccPdfFileName(...parts) {
  return parts.map(p => String(p == null ? '' : p).trim()).filter(Boolean).join('_') + '.pdf';
}
function ccPdfSafeName(name) {
  let n = String(name || 'document.pdf')
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/\.pdf$/i.test(n)) n += '.pdf';
  return n || 'document.pdf';
}

/* ── RENDER ─────────────────────────────────────────────────
   Every .pdf-page (794×1123 px) becomes one A4 page. One render per
   page at 3× (sharp in print) and each canvas is released straight away.
   Options (D25; Dec 2026: `only` is the default for every PDF, only: false = the old whole-app copy):
     only: true   → the hidden copy html2canvas makes for a page holds just that
                    page: not the app around it (pop-ups, thumbnails, lists) and no
                    other page's photos. html2canvas makes a fresh copy for EVERY
                    page and, on the iPhone, waits until every image in it has loaded
                    again, with no time limit — with the whole app copied that was all
                    thumbnails + all photos, again for each page (very slow, or stuck).
     onPage(k, n) → called before page k of n is rendered (status line)
     pageSec      → time limit per page → Error('timeout:page:k:n')            */
/* Nov 2026 · nothing cut on the iPhone. The PDF is measured on the live pages (page flow, strict check) but
   drawn from html2canvas's copy of them. On the iPhone (Safari / WebKit) a template <style> that @imports its
   Google Fonts is left out COMPLETELY until that import has arrived: measured too early, the pages had no size
   and no clipping box, nothing moved, and the drawn copy then cut the text (a Rentals Mietvertrag lost
   § 10–§ 15). Now: (1) ccFlowPages waits until the PDF's own styles are in (ccPdfStylesReady); (2) every drawn
   copy is checked again (onclone) — text cut there that the live check did not see means "measured ≠ drawn":
   the pages are measured and drawn once more; if it still happens, the PDF is not created (strict or not). */
async function ccRenderPagesToPdf(container, opts = {}) {
  _ccBlankOutBroken(container);
  await ccPdfFontsLoad();
  for (let attempt = 0; ; attempt++) {
    try { await ccFlowPages(container); } catch (e) { console.warn('[pdf] page flow skipped:', e); }
    _ccEllipsis(container);
    const pages = container ? container.querySelectorAll('.pdf-page') : [];
    if (!pages.length) { _ccCloseWaitingTab(); throw new Error('no .pdf-page nodes rendered'); }
    // strict (Rentals): never hand out a PDF with text that does not show — like the Casa Castel contracts
    const cut = ccFlowCheck(container);
    if (opts.strict && cut.length) {
      _ccCloseWaitingTab();
      console.error('[pdf] text outside the page area:', cut);
      throw _ccCutError(cut);
    }
    try { return await _ccRender(pages, opts, new Set(cut.map(_ccCutKey))); }
    catch (e) {
      if (e && e.ccDrawnCut && attempt < 1) { console.warn('[pdf] drawn page differs from the measured one — measuring again:', e.ccDrawnCut); continue; }
      _ccCloseWaitingTab();
      if (e && e.ccDrawnCut) { console.error('[pdf] text cut on the drawn page:', e.ccDrawnCut); throw _ccCutError(e.ccDrawnCut); }
      throw e;
    }
  }
}
const _ccCutKey = x => x.page + '|' + x.text;
const _ccCutError = cut => new Error('Some text did not fit on page ' + cut[0].page + ' ("' + cut[0].text + '"). The PDF was not created — nothing may go missing.');
// known = what the live check already reported (non-strict documents keep that as before); anything else cut on the
// drawn copy → Error with .ccDrawnCut
/* Dec 2026 · text where it belongs. html2canvas finds a text line's baseline with a 1-px <img> in a hidden <div> on the
   page's <body>. casa-castel.css makes every <img> a block, so that <img> fell below the line and every PDF text was
   drawn about one line-height too low (~7 px): "Gesamtmiete monatlich" sat on the bottom edge of its box, the name in
   the header band sat low. Maintenance already did this for its own PDFs (maintenance.js, maint-cost-pdf.js). */
function _ccTextBaselineFix() {
  if (document.getElementById('ccH2cBaseline')) return;
  const st = document.createElement('style');
  st.id = 'ccH2cBaseline';
  st.textContent = 'body > div[style*="visibility: hidden"] > img { display:inline !important; }';
  document.head.appendChild(st);
}
async function _ccRender(pages, opts, known) {
  const { jsPDF } = window.jspdf;
  _ccTextBaselineFix();
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  for (let i = 0; i < pages.length; i++) {
    if (i > 0) pdf.addPage();
    if (typeof opts.onPage === 'function') { try { opts.onPage(i + 1, pages.length); } catch (e) {} }
    const shot = html2canvas(pages[i], {
      scale: opts.scale || 3, useCORS: true, backgroundColor: '#ffffff',   // 3× = sharp print (was 2×)
      width: 794, height: 1123, windowWidth: 794,
      // Dec 2026 · only this page in html2canvas's copy (was: a copy of the whole app for every page — 0.75 s a page in
      // Casa Castel, more the more the app holds; on the iPhone it also waited for every app image) · opts.only === false: the old way
      ...(opts.only !== false ? { ignoreElements: _ccOnlyThisPage(pages[i]) } : {}),
      onclone: (doc, el) => {                             // the copy that is really drawn (styles and fonts loaded)
        const pg = el && el.closest ? el.closest('.pdf-page') : null;
        const cut = pg ? _ccPageCut(pg, i + 1).filter(x => !(known && known.has(_ccCutKey(x)))) : [];
        if (cut.length) {
          document.querySelectorAll('iframe.html2canvas-container').forEach(f => f.remove());
          const e = new Error('drawn page differs'); e.ccDrawnCut = cut; throw e;
        }
      },
    });
    const canvas = opts.pageSec ? await _ccPageLimit(shot, opts.pageSec, i + 1, pages.length) : await shot;
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297);   // was 0.85
    canvas.width = 0; canvas.height = 0;   // free the memory right away
  }
  return pdf;
}
/* only: what the copy of one page keeps — <head>, every <style>/<link> (and what holds it, e.g. the
   PDF's own <style> in the box), the page itself and its ancestors. Other pages stay as empty blocks
   (same layout, none of their photos); everything else of the app is left out. html2canvas places the
   page by where it sits in the copy, so leaving things out cannot shift it. */
function _ccOnlyThisPage(page) {
  const body = document.body, keep = new Set();
  body.querySelectorAll('style, link').forEach(st => { for (let n = st; n && n !== body; n = n.parentElement) keep.add(n); });
  return el => {
    if (!body.contains(el) || keep.has(el) || el.contains(page) || page.contains(el)) return false;
    const pg = el.closest('.pdf-page');
    return !pg || pg !== el;
  };
}
/* pageSec: one page may take at most `sec` seconds; a stuck copy is removed so it frees its memory */
function _ccPageLimit(shot, sec, k, n) {
  let t;
  return Promise.race([shot, new Promise((_, rej) => {
    t = setTimeout(() => {
      document.querySelectorAll('iframe.html2canvas-container').forEach(f => f.remove());
      rej(new Error(`timeout:page:${k}:${n}`));
    }, sec * 1000);
  })]).finally(() => clearTimeout(t));
}

/* ── AUTOMATIC PAGE FLOW (nothing is cut off) ──────────────
   Every PDF page is a fixed A4 block; text that does not fit used to be cut
   off at the bottom (Verwendungszweck, rent lines, Mietzeit with 2–3 tenants,
   long inventory lists). Before rendering, each page is measured:
   · what does not fit moves on — to the top of the next page (what then no longer
     fits there moves on in turn), or onto a new page with the same header and
     footer when there is no next page or it starts a part of its own (Anlage);
   · a section moves together with its heading (never a heading alone at the
     bottom), so bank details or signatures are not torn apart;
   · long tables (inventory, meters) continue on the next page, header repeated;
   · page numbers in the footer are renumbered afterwards.            */
const CC_FLOW_HEADINGS = '.sec, .doc-title, .doc-subtitle, [data-keep-next]';   // [data-keep-next]: a heading that moves with what follows it
function _ccFlowKids(content) {
  return [...content.children].filter(k => {
    const cs = getComputedStyle(k);
    return cs.display !== 'none' && cs.position !== 'absolute' && cs.position !== 'fixed';
  });
}
function _ccFlowLimit(content) {
  const r = content.getBoundingClientRect();
  return r.top + content.clientHeight;
}
// The lowest point of a block — including anything that hangs out of it
function _ccBottom(el) {
  let b = el.getBoundingClientRect().bottom;
  el.querySelectorAll('*').forEach(d => {
    const cs = getComputedStyle(d);
    if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') return;
    const r = d.getBoundingClientRect();
    if (r.height > 0 && r.bottom > b) b = r.bottom;
  });
  return b;
}
// A block taller than what is left on the page and nothing else can move (one long
// paragraph, one big wrapper): split it — a wrapper at its first part that does not
// fit, a text at the last sentence (else word) that still fits. Returns the
// continuation (same tag and classes) or null.
function _ccSplitBlock(el, limit) {
  const parts = [...el.children].filter(k => getComputedStyle(k).display !== 'none' && getComputedStyle(k).position !== 'absolute');
  if (parts.length > 1) {
    const i = parts.findIndex(k => _ccBottom(k) > limit + 0.5);
    if (i > 0) {
      const clone = el.cloneNode(false); clone.removeAttribute('id'); clone.setAttribute('data-cc-continued', '1');
      parts.slice(i).forEach(k => clone.appendChild(k));
      return clone;
    }
    if (i === 0) {
      const inner = _ccSplitBlock(parts[0], limit);
      if (inner) {
        const clone = el.cloneNode(false); clone.removeAttribute('id'); clone.setAttribute('data-cc-continued', '1');
        clone.appendChild(inner); parts.slice(1).forEach(k => clone.appendChild(k));
        return clone;
      }
    }
  }
  return _ccSplitText(el, limit);
}
// Every text line of a block above the line (3 px: the font's own line box, as in the cut check)
function _ccTextFits(el, limit) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    if (!n.textContent.trim()) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const rc of r.getClientRects()) if (rc.height > 0 && rc.bottom > limit + 3) return false;
  }
  return true;
}
function _ccSplitText(el, limit) {
  const texts = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) if (n.textContent.trim()) texts.push(n);
  const below = (node, off) => { const r = document.createRange(); r.setStart(node, off); r.setEnd(node, Math.min(off + 1, node.length));
    const rc = [...r.getClientRects()].pop(); return rc ? rc.bottom > limit + 0.5 : false; };
  const ti = texts.findIndex(t => below(t, Math.max(0, t.length - 1)));
  if (ti < 0) return null;
  const t = texts[ti];
  let lo = 0, hi = t.length - 1;                       // first character that falls below the line
  while (lo < hi) { const mid = (lo + hi) >> 1; if (below(t, mid)) hi = mid; else lo = mid + 1; }
  const txt = t.textContent;
  let cut = -1;
  // Dec 2026: a typed line break first (one entry of a list stays whole: not "… auf ca." / "40 cm …"), if one is near
  if (/^pre/.test(getComputedStyle(t.parentElement).whiteSpace))
    for (let i = lo; i > 0 && i > lo - 600; i--) { if (txt[i - 1] === '\n') { cut = i; break; } }
  if (cut <= 0) for (let i = lo; i > 0; i--) { if (/[.;:!?]/.test(txt[i - 1]) && /\s/.test(txt[i] || ' ')) { cut = i; break; } }   // sentence end
  if (cut <= 0) for (let i = lo; i > 0; i--) { if (/\s/.test(txt[i - 1])) { cut = i; break; } }                        // else a word
  if (cut <= 0 && ti === 0) return null;                // nothing fits on this page at all
  const r = document.createRange();
  if (cut > 0) r.setStart(t, cut); else r.setStartBefore(t);
  r.setEndAfter(el.lastChild);
  const tail = r.extractContents();
  const clone = el.cloneNode(false); clone.removeAttribute('id'); clone.setAttribute('data-cc-continued', '1');
  clone.appendChild(tail);
  // a continued sentence starts flush: drop the leading space
  const fw = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT); const f = fw.nextNode(); if (f) f.textContent = f.textContent.replace(/^\s+/, '');
  return clone;
}
// After the flow: every piece of text inside the page area? Returns what would be cut.
/* Dec 2026 · a line shortened on purpose (CSS text-overflow: ellipsis — the letter's one-line return address "name ·
   address"): html2canvas draws no "…", and the strict check counted the hidden rest as cut text, so a Rentals Kündigung
   with a long sender was refused. Such a line now gets its text itself shortened to fit, ending in "…". Every other
   text is checked as before. */
function _ccEllipsis(container) {
  if (!container) return;
  const doc = container.ownerDocument || document, win = doc.defaultView || window;
  container.querySelectorAll('.pdf-page *').forEach(el => {
    if (el.children.length || el.scrollWidth <= el.clientWidth + 0.5) return;
    const cs = win.getComputedStyle(el);
    if (cs.textOverflow !== 'ellipsis' || cs.overflowX === 'visible') return;
    const full = el.textContent;
    const fits = n => { el.textContent = full.slice(0, n).trimEnd() + '\u2026'; return el.scrollWidth <= el.clientWidth + 0.5; };
    let lo = 0, hi = full.length - 1;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
    fits(lo);
  });
}
function ccFlowCheck(container) {
  const cut = [];
  [...container.querySelectorAll('.pdf-page')].forEach((pg, i) => cut.push(..._ccPageCut(pg, i + 1)));
  return cut;
}
// One page — the live one, or html2canvas's copy of it (its own document and window)
function _ccPageCut(pg, pageNo) {
  const cut = [];
  const c = pg.querySelector(':scope > .content'); if (!c) return cut;
  const doc = pg.ownerDocument || document, win = doc.defaultView || window;
  const cr = c.getBoundingClientRect();
  const w = doc.createTreeWalker(c, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement; if (!el) continue;
    const cs = win.getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || el.offsetParent === null && cs.position !== 'fixed') continue;
    // boxes between the text and the page area that cut what hangs out of them
    const clips = [];
    for (let a = el; a && a !== c; a = a.parentElement) {
      const ac = win.getComputedStyle(a);
      if (ac.overflow !== 'visible' || ac.overflowY !== 'visible' || ac.overflowX !== 'visible') clips.push(a.getBoundingClientRect());
    }
    const r = doc.createRange(); r.selectNodeContents(n);
    for (const rc of r.getClientRects()) {
      if (rc.width < 0.5 || rc.height < 0.5) continue;
      // 3 px: the font's own line box (tall capitals, descenders) — not text that is cut
      const outside = b => rc.bottom > b.bottom + 3 || rc.top < b.top - 3 || rc.right > b.right + 1.5 || rc.left < b.left - 1.5;
      if (outside(cr) || clips.some(outside)) { cut.push({ page: pageNo, text: n.textContent.trim().slice(0, 40) }); break; }
    }
  }
  return cut;
}
// Splits a table (or a block holding one table) at the first row that does not
// fit. Returns the continuation block (header rows kept), or null.
function _ccSplitTable(el, limit) {
  const table = el.tagName === 'TABLE' ? el : el.querySelector('table');
  if (!table) return null;
  const dataRows = t => [...t.querySelectorAll('tr')].filter(tr => !tr.closest('thead') && !tr.querySelector('th'));
  const rows = dataRows(table);
  const r = rows.findIndex(tr => tr.getBoundingClientRect().bottom > limit + 0.5);
  if (r <= 0) return null;
  const clone = el.cloneNode(true);
  const cTable = clone.tagName === 'TABLE' ? clone : clone.querySelector('table');
  // continuation keeps only the table (no repeated title text around it) — except a title marked
  // [data-cc-repeat] (Nov 2026: the Teil B "B1 · Kleinreparaturen" / "B2 · Schäden" bar of the NK letter)
  if (clone !== cTable) {
    let n = cTable;
    while (n && n !== clone) {
      [...n.parentElement.children].forEach(sib => { if (sib !== n && !sib.contains(cTable) && !sib.hasAttribute('data-cc-repeat')) sib.remove(); });
      n = n.parentElement;
    }
  }
  dataRows(cTable).slice(0, r).forEach(tr => tr.remove());
  rows.slice(r).forEach(tr => tr.remove());
  clone.setAttribute('data-cc-continued', '1');
  return clone;
}
function _ccCanReceive(content) {
  const first = _ccFlowKids(content)[0];
  if (!first) return true;
  if (first.matches('.doc-title')) return false;                         // a new document part
  return !/^\s*Anlage/i.test(first.textContent || '');                  // an annex starts its own page
}
/* Dec 2026 · when blocks are moved to the top of a page:
   _ccHandOverFirst — the page's old first block keeps no "x--first" class that gave it LESS space above (a heading or §
     planned to open the page sat glued to what is now in front of it); a "--first" that gives more space (the first §
     after a list) stays.
   _ccOpensPage — the moved block that now opens the page gets its kind's page-start spacing ("x--first" where the
     template makes it smaller) and no extra inline space above it (the Übergabe's Schlüsselübergabe has 64 px) —
     never more space than it had. */
const _ccTopOf = el => parseFloat(getComputedStyle(el).marginTop) || 0;
function _ccHandOverFirst(oldFirst) {
  if (!oldFirst || !oldFirst.classList) return;
  [...oldFirst.classList].filter(c => /--first$/.test(c)).forEach(c => {
    const was = _ccTopOf(oldFirst);
    oldFirst.classList.remove(c);
    if (_ccTopOf(oldFirst) <= was) oldFirst.classList.add(c);
  });
}
function _ccOpensPage(el) {
  if (!el || !el.classList) return;
  const was = _ccTopOf(el), inline = el.style.marginTop;
  if (inline) el.style.marginTop = '';
  [...el.classList].filter(c => !/--/.test(c)).forEach(c => {
    const f = c + '--first';
    if (el.classList.contains(f)) return;
    const before = _ccTopOf(el);
    el.classList.add(f);
    if (_ccTopOf(el) >= before) el.classList.remove(f);
  });
  if (inline && _ccTopOf(el) > was) el.style.marginTop = inline;
}
/* Dec 2026 · what moves on goes to the top of the next page, and what then no longer fits there flows on from that page
   in turn (the loop in ccFlowPages comes to it next) — no page that holds only the moved part (§ 7 alone on a page, two
   meter rows alone on a page). A new page only when there is no next page or it starts a part of its own (an Anlage, a
   new document). */
function _ccPlaceAfter(container, pg, moved) {
  const pages = [...container.querySelectorAll('.pdf-page')];
  const next = pages[pages.indexOf(pg) + 1];
  const nextContent = next && next.querySelector(':scope > .content');
  if (nextContent && _ccCanReceive(nextContent)) {
    const oldFirst = _ccFlowKids(nextContent)[0];
    const anchor = nextContent.firstChild;
    moved.forEach(m => nextContent.insertBefore(m, anchor));
    _ccHandOverFirst(oldFirst);
    _ccOpensPage(moved[0]);
    return;
  }
  const np = pg.cloneNode(true);
  const npc = np.querySelector(':scope > .content');
  npc.innerHTML = '';
  moved.forEach(m => npc.appendChild(m));
  pg.after(np);
  _ccOpensPage(moved[0]);
}
function _ccRenumberPages(container) {
  const pages = [...container.querySelectorAll('.pdf-page')];
  const spans = pages.map(p => p.querySelector('.ftr__row > span:last-child'));
  // Nov 2026: pages at the end without a footer (the Mietbürgschaft) do not stop the numbering of the pages before
  // them — a long Rentals contract with Bürgschaft read "1, 1, 2, 3, 3, 4, 5"
  let n = spans.length; while (n > 0 && !spans[n - 1]) n--;
  const run = spans.slice(0, n);
  if (run.length && run.every(sp => sp && /^\s*\d+\s*$/.test(sp.textContent)))
    run.forEach((sp, i) => { sp.textContent = String(i + 1); });
  // letters: "Seite x von y" and "Belegliste (Seite 3)" — numbered again after every flow (also a second one)
  pages.forEach((pg, i) => { const a = pg.querySelector('.pgn'), b = pg.querySelector('.pgt'); if (a) a.textContent = String(i + 1); if (b) b.textContent = String(pages.length); });
  container.querySelectorAll('[data-pgref]').forEach(el => {
    const t = container.querySelector('[data-pg="' + el.dataset.pgref + '"]'), i = t ? pages.indexOf(t.closest('.pdf-page')) : -1;
    if (i >= 0) el.textContent = String(i + 1);
  });
}
/* Nov 2026 · the PDF's own <style> (page size, the .content box, its fonts) must be in before anything is measured.
   On the iPhone a <style> whose @import (Google Fonts) is still loading is not applied at all — so: wait until every
   @import in the box has its style sheet (at most CC_STYLE_WAIT_MS), lay the pages out, then wait for their fonts.
   (Since Dec 2026 the PDF fonts have no @import any more — the wait stays as a safety net.) */
const CC_STYLE_WAIT_MS = 10000;
/* Dec 2026 · the PDF fonts (Playfair Display · Lato) come from the app itself (fonts/pdf/, the very files Google serves an
   iPhone — Lato v25, Playfair Display v40, SIL Open Font Licence, see fonts/pdf/OFL-*.txt), no longer from Google: no
   waiting for Google before a page is measured or drawn (the iPhone left out a <style> while its @import loaded, and
   html2canvas's copy of every page asked Google again). The same families, weights, styles, character ranges and
   font-display as Google's CSS. [family, style, weight, file, range]
   The files are cached for a year (vercel.json): never change one in place — a new font version gets new file names. */
const CC_PDF_FONT_FACES = [
  ['Lato', 'italic', 300, 'lato-300-italic-latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'],
  ['Lato', 'italic', 300, 'lato-300-italic-latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Lato', 'italic', 400, 'lato-400-italic-latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'],
  ['Lato', 'italic', 400, 'lato-400-italic-latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Lato', 'normal', 300, 'lato-300-latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'],
  ['Lato', 'normal', 300, 'lato-300-latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Lato', 'normal', 400, 'lato-400-latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'],
  ['Lato', 'normal', 400, 'lato-400-latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Lato', 'normal', 700, 'lato-700-latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'],
  ['Lato', 'normal', 700, 'lato-700-latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Playfair Display', 'normal', 400, 'playfair-display-cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'],
  ['Playfair Display', 'normal', 400, 'playfair-display-vietnamese', 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'],
  ['Playfair Display', 'normal', 400, 'playfair-display-latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'],
  ['Playfair Display', 'normal', 400, 'playfair-display-latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
  ['Playfair Display', 'normal', 500, 'playfair-display-cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'],
  ['Playfair Display', 'normal', 500, 'playfair-display-vietnamese', 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'],
  ['Playfair Display', 'normal', 500, 'playfair-display-latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF'],
  ['Playfair Display', 'normal', 500, 'playfair-display-latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
];
const _ccFontCss = list => list.map(f => "@font-face{font-family:'" + f[0] + "';font-style:" + f[1] + ';font-weight:' + f[2] +
  ";font-display:swap;src:url(fonts/pdf/" + f[3] + ".woff2) format('woff2');unicode-range:" + f[4] + ';}').join('');
// The PDF fonts, for a <style> of their own in front of the template's CSS (`<style>${CC_PDF_FONTS}</style><style>${CSS}</style>`):
// Playfair Display 400/500 + Lato 300/400/700/300 italic — as before (no Lato 400 italic: the templates never had it)
const CC_PDF_FONTS = _ccFontCss(CC_PDF_FONT_FACES.filter(f => !(f[0] === 'Lato' && f[1] === 'italic' && f[2] === 400)));
// + Lato 400 italic: the Casa contracts (cc-contract-master.js) and Maintenance (maintenance.js) always had it
const CC_PDF_FONTS_ALL = _ccFontCss(CC_PDF_FONT_FACES);
/* The PDF's fonts loaded in the app page itself, before anything is measured or drawn. html2canvas paints on a canvas
   of the app page: a face only its copy has loaded is painted there with the fallback font (words run into each other).
   all = true (Casa contracts, Maintenance): first puts CC_PDF_FONTS_ALL into <head>, as their Google <link> did.
   Loads only faces the page already declares, so no PDF gets a face it did not have. Waits here at most
   CC_FONT_WAIT_MS (a file that does not answer is then waited for later, as before); a missing file counts as done
   (fallback font, as before). */
const CC_FONT_WAIT_MS = 6000;
const CC_FONT_SAMPLE = 'Aa\u0100\u0410\u1EA0';          // latin, latin-ext, cyrillic, vietnamese: every part of a face
function ccPdfFontsLoad(all) {
  if (all && !document.getElementById('cc-pdf-fonts')) {
    const st = document.createElement('style'); st.id = 'cc-pdf-fonts'; st.textContent = CC_PDF_FONTS_ALL; document.head.appendChild(st);
  }
  if (!document.fonts || !document.fonts.load) return Promise.resolve();
  const specs = ['300', '400', '700', 'italic 300', 'italic 400'].map(w => w + ' 12px Lato').concat(['400 12px "Playfair Display"', '500 12px "Playfair Display"']);
  return Promise.race([Promise.all(specs.map(x => document.fonts.load(x, CC_FONT_SAMPLE).catch(() => null))),
    new Promise(r => setTimeout(r, CC_FONT_WAIT_MS))]);
}
function _ccStylesPending(container) {
  return [...container.querySelectorAll('style, link[rel~="stylesheet"]')].some(el => {
    if (!el.isConnected) return false;
    const sh = el.sheet;
    if (!sh) return true;                                  // not loaded yet
    let rules;
    try { rules = sh.cssRules; } catch (e) { return false; }   // a loaded sheet from another site
    return [...rules].some(r => r.type === 3 && !r.styleSheet);   // 3 = @import, still loading
  });
}
async function ccPdfStylesReady(container) {
  // a failed or refused import also counts as arrived (the browser then uses the fallback fonts) — only a hanging
  // one waits the whole time
  for (let k = 0; _ccStylesPending(container) && k < CC_STYLE_WAIT_MS / 50; k++) await new Promise(r => setTimeout(r, 50));
  void container.offsetHeight;                             // laid out with its styles → its fonts start loading
  try { if (document.fonts) await document.fonts.ready; } catch (e) {}
}
async function ccFlowPages(container) {
  if (!container) return;
  await ccPdfStylesReady(container);
  let guard = 0;
  // at most 200 moves + 4 per page (Dec 2026: a move can flow on through every later page)
  const room = () => guard < 200 + 4 * container.querySelectorAll('.pdf-page').length;
  for (let i = 0; i < container.querySelectorAll('.pdf-page').length && room(); i++) {
    const pg = container.querySelectorAll('.pdf-page')[i];
    const content = pg.querySelector(':scope > .content');
    if (!content) continue;
    content.style.overflowWrap = 'anywhere';            // a very long word / e-mail wraps instead of running off the page
    for (let round = 0; round < 40 && room(); round++, guard++) {
      const limit = _ccFlowLimit(content);
      const kids = _ccFlowKids(content);
      const idx = kids.findIndex(k => _ccBottom(k) > limit + 0.5);
      if (idx < 0) break;
      const el = kids[idx];
      let moved = null;
      // 1) a table that partly fits → continue its rows on the next page
      if (el.getBoundingClientRect().top < limit - 30) {
        const cont = _ccSplitTable(el, limit);
        if (cont) moved = [cont, ...kids.slice(idx + 1)];
      }
      // 2) a block that can never fit on one page (one huge paragraph): it starts right here, under
      //    its heading, and continues on the next page — never a heading alone on a page
      if (!moved && (_ccBottom(el) - el.getBoundingClientRect().top) > content.clientHeight - 2
          && el.getBoundingClientRect().top < limit - 40) {
        const cont = _ccSplitBlock(el, limit);
        if (cont) moved = [cont, ...kids.slice(idx + 1)];
      }
      if (!moved) {
        // 3) move the whole section (from its heading) — unless it is very long
        let start = idx;
        for (let s = idx; s >= 0; s--) { if (kids[s].matches(CC_FLOW_HEADINGS)) { start = s; break; } }
        const pageH = content.clientHeight;
        if (start === 0 || (limit - kids[start].getBoundingClientRect().top) > pageH * 0.5) start = idx;
        while (start > 0 && kids[start - 1].matches(CC_FLOW_HEADINGS)) start--;   // never leave a heading alone
        if (start === 0) {
          if (kids.length > 1 && idx > 0) {                                  // page starts with this section
            // Dec 2026: only its heading(s) stand before it, so moving it on would leave the heading alone on this
            // page (a long "Allgemeine Bemerkungen") — it is split here instead, under its heading
            if (kids.slice(0, idx).every(k => k.matches(CC_FLOW_HEADINGS))) {
              const cont = _ccSplitBlock(el, limit);
              if (cont) moved = [cont, ...kids.slice(idx + 1)];
              else if (_ccBottom(el) - limit <= 6 && _ccTextFits(el, limit)) {   // all its text fits, only the empty
                moved = kids.slice(idx + 1);                                     // line space below reaches past the
                if (!moved.length) break;                                        // line: it stays, what follows moves
              }
            }
            if (!moved) start = idx;
          } else {                                                             // one block taller than the page: split it
            const cont = _ccSplitBlock(el, limit);
            if (!cont) break;
            moved = [cont, ...kids.slice(idx + 1)];
          }
        }
        if (!moved) moved = kids.slice(start);
      }
      if (!moved.length) break;
      _ccPlaceAfter(container, pg, moved);
    }
  }
  _ccRenumberPages(container);
}

/* ── OPEN THE PDF TAB RIGHT AT THE TAP ───────────────────────
   Every "Generate PDF" button and every document "View" button opens its
   tab/viewer immediately (a tap is the only moment phones allow it). The
   tab shows "Creating PDF…" until the finished PDF is loaded into it. */
const CC_PDF_TRIGGERS = '#contractPdfBtn, #aptKzPdfBtn, #aptGwPdfBtn, #aptMvPdfBtn, #aptUebergPdfBtn, '
                      + '#pkMvPdfBtn, #pkUebergPdfBtn, [onclick*="ViewDoc("], [data-cc-pdf]';   // [data-cc-pdf]: Settlements
const CC_WAITING_PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Creating PDF…</title></head>' +
  '<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#F5F2ED;' +
  'font-family:-apple-system,BlinkMacSystemFont,Inter,Helvetica,Arial,sans-serif;color:#3A3530;">' +
  '<div style="text-align:center;padding:24px;"><p style="font-size:17px;margin:0 0 6px;">Creating PDF…</p>' +
  '<p style="font-size:13px;margin:0;color:#9A8E7E;">It opens here in a moment.</p>' +
  '<p id="slow" style="display:none;font-size:13px;margin:14px 0 0;color:#9A8E7E;">Taking longer than usual? ' +
  'Switch back to the app for a moment — the PDF then opens here.</p></div>' +
  '<script>setTimeout(function(){var e=document.getElementById("slow");if(e)e.style.display="block";},20000);<\/script>' +
  '</body></html>';
let _ccPending = null;   // { win, timer } — the tab opened at the tap, waiting for its PDF

/* Installed app (home-screen icon): the app page is NEVER replaced (that made the
   iPhone restart the app at the login page when the viewer was closed). Instead the
   Generate button turns into "Open PDF" + "Save / Share" — see _ccShowReady. */
let _ccLastTrigger = null;   // the Generate button that was tapped
const CC_STANDALONE = (() => {
  try { return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; }
  catch (e) { return false; }
})();
const CC_PDF_RETURN_KEY = 'cc_pdf_return';   // set while the PDF viewer is open (installed app)
const CC_PDF_RETURN_MS  = 15 * 60 * 1000;

document.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target.closest(CC_PDF_TRIGGERS) : null;
  if (!t || t.disabled || t.classList.contains('off')) return;
  if (_ccCapture) return;                                // Approve: the PDF comes back to the app, no tab
  _ccLastTrigger = t;
  if (CC_STANDALONE) return;                             // installed app: see _ccShowReady
  _ccOpenWaitingTab();
}, true);   // capture: runs before the button's own handler, still inside the tap

function _ccOpenWaitingTab() {
  if (_ccPending && _ccPending.win && !_ccPending.win.closed) return;
  let win = null;
  try { win = window.open('', '_blank'); } catch (e) { win = null; }
  if (!win) { _ccPending = null; return; }
  try { win.document.open(); win.document.write(CC_WAITING_PAGE); win.document.close(); } catch (e) {}
  _ccPending = { win, timer: setTimeout(_ccCloseWaitingTab, 3 * 60 * 1000) };   // never leave it hanging
}
function _ccTakeWaitingTab() {
  const p = _ccPending; _ccPending = null;
  if (p) clearTimeout(p.timer);
  return (p && p.win && !p.win.closed) ? p.win : null;
}
function _ccCloseWaitingTab() {
  const w = _ccTakeWaitingTab();
  if (w) { try { w.close(); } catch (e) {} }
}
// A generator that stops (missing field, error message) → close the waiting tab first,
// so you land back in the app where the message is shown.
(function () {
  const nativeAlert = window.alert;
  window.alert = function (msg) { _ccCloseWaitingTab(); return nativeAlert.call(window, msg); };
})();

/* ── OPEN A FINISHED PDF ─────────────────────────────────── */
async function ccOpenPdf(pdfOrBlob, filename) {
  const name = ccPdfSafeName(filename);
  const blob = (pdfOrBlob && typeof pdfOrBlob.output === 'function')
    ? pdfOrBlob.output('blob') : pdfOrBlob;
  if (_ccCapture) { const c = _ccCapture; _ccCapture = null; c.done({ blob, name }); return; }
  try { if (typeof window.ccOnPdfReady === 'function') window.ccOnPdfReady(blob, name); } catch (e) {}   // contract flow: this draft = the version to approve
  const url = await _ccUploadTempPdf(blob, name);
  if (CC_STANDALONE) return _ccShowReady(url, blob, name);
  const res = url ? ccOpenUrl(url, name) : _ccFallbackDeliver(blob, name);
  _ccPdfOpened();
  return res;
}

/* ── INSTALLED APP: "Open PDF" + "Save / Share" in place of Generate ──
   The iPhone only opens its viewer ON TOP of the app from a tap, so the ready
   PDF gets one button: tap → viewer over the app → X → generator untouched. */
function _ccShowReady(url, blob, name) {
  const trigger = (_ccLastTrigger && document.contains(_ccLastTrigger)) ? _ccLastTrigger : null;
  _ccLastTrigger = null;
  const footer = trigger && trigger.parentElement;
  if (!footer) {                                        // no generator footer (should not happen)
    if (url) { _ccShowSheet({ title: 'PDF ready', name, href: url, action: 'Open PDF' }); return 'sheet'; }
    return _ccFallbackDeliver(blob, name);
  }
  _ccClearReady(footer);
  const box = document.createElement('div');
  box.className = 'cc-pdf-ready';
  box.style.cssText = 'display:flex;gap:8px;flex:1;justify-content:flex-end;align-items:center;';
  if (url) {
    const open = document.createElement('a');
    open.className = 'cc-pdf-ready__open';
    open.href = url; open.target = '_blank'; open.rel = 'noopener';
    open.innerHTML = '<i class="ti ti-file-text"></i> Open PDF';
    // Safety net: if the iPhone ever reloads the app while the viewer is open,
    // you still come back into this generator (marker is dropped on normal return).
    open.addEventListener('click', () => {
      // Seen → back in the app the footer shows Draft PDF again (+ Approve for contracts)
      setTimeout(() => { _ccClearReady(footer); _ccPdfOpened(); }, 400);
      // time | the generator that made this PDF (its overlay) → only that generator reopens on return
      const who = (footer.closest && footer.closest('.rm-overlay') || {}).id || '';
      try { sessionStorage.setItem(CC_PDF_RETURN_KEY, Date.now() + '|' + who); } catch (e) {}
      const back = () => {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', back);
        try { sessionStorage.removeItem(CC_PDF_RETURN_KEY); } catch (e) {}
      };
      setTimeout(() => document.addEventListener('visibilitychange', back), 500);
    });
    open.style.cssText = 'flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:48px;padding:0 16px;' +
      'border-radius:var(--cc-r-md,10px);background:#B8976A;color:#fff;font-weight:500;font-size:13px;text-decoration:none;white-space:nowrap;';
    box.appendChild(open);
  }
  // No Save / Share here: the iPhone PDF viewer has its own share button
  trigger.style.display = 'none';
  footer.appendChild(box);
  // Anything changed in the generator → this PDF is outdated → Generate button back
  const sheet = footer.closest('.rm-sheet') || footer.parentElement;
  const reset = e => {
    if (e && box.contains(e.target)) return;
    try { window.dispatchEvent(new CustomEvent('cc-pdf-outdated')); } catch (x) {}
    sheet.removeEventListener('input', reset, true);
    sheet.removeEventListener('change', reset, true);
    _ccClearReady(footer);
  };
  sheet.addEventListener('input', reset, true);
  sheet.addEventListener('change', reset, true);
  setTimeout(() => { if (box.isConnected) reset(); }, 25 * 60 * 1000);   // link valid 30 min
  return 'ready';
}
/* The PDF was shown (browser tab opened, or Open PDF tapped in the installed app) */
function _ccPdfOpened() { try { window.dispatchEvent(new CustomEvent('cc-pdf-opened')); } catch (e) {} }
function _ccClearReady(footer) {
  footer.querySelectorAll('.cc-pdf-ready').forEach(b => b.remove());
  footer.querySelectorAll(CC_PDF_TRIGGERS).forEach(b => { if (b.style.display === 'none') b.style.display = ''; });
}
// iPhone share menu with the real file name (Save to Files, Mail, Print); computer: download

/* ── OPEN A LINK (new tab / iPhone viewer on top of the app) ── */
function ccOpenUrl(url, label) {
  const waiting = _ccTakeWaitingTab();                 // opened at the tap → just load the PDF into it
  if (waiting) { try { waiting.location.replace(url); return 'opened'; } catch (e) {} }
  let win = null;
  try { win = window.open(url, '_blank'); } catch (e) { win = null; }
  if (win) return 'opened';
  // Last resort (the tap-time tab could not be opened, e.g. pop-ups fully
  // disabled): one-tap sheet. If the app page went to the background, it opened.
  setTimeout(() => {
    if (document.visibilityState === 'hidden' || document.hidden) return;
    _ccShowSheet({ title: 'PDF ready', name: label, href: url, action: 'Open PDF' });
  }, 700);
  return 'sheet';
}

/* ── TEMPORARY PRIVATE STORAGE ───────────────────────────── */
async function _ccUploadTempPdf(blob, name) {
  if (typeof sbL === 'undefined' || !sbL || !sbL.storage || !blob) return null;
  try {
    _ccCleanupTempPdfs();                                   // background, not awaited
    const folder = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    const path   = folder + '/' + name;
    const store  = sbL.storage.from(CC_PDF_BUCKET);
    const up = await store.upload(path, blob, { contentType: 'application/pdf', upsert: false });
    if (up && up.error) { console.warn('[pdf] temporary upload failed:', up.error.message); return null; }
    const { data, error } = await store.createSignedUrl(path, CC_PDF_LINK_SECONDS);
    if (error || !data || !data.signedUrl) { console.warn('[pdf] link failed:', error && error.message); return null; }
    return data.signedUrl;
  } catch (e) {
    console.warn('[pdf] temporary link failed:', e);
    return null;
  }
}

let _ccCleanupRunning = false;
async function _ccCleanupTempPdfs() {
  if (_ccCleanupRunning || typeof sbL === 'undefined' || !sbL || !sbL.storage) return;
  _ccCleanupRunning = true;
  try {
    const store  = sbL.storage.from(CC_PDF_BUCKET);
    const cutoff = Date.now() - CC_PDF_KEEP_MINUTES * 60 * 1000;
    const { data: folders } = await store.list('', { limit: 100 });
    for (const f of folders || []) {
      const ts = parseInt(f.name, 10);
      if (!ts || ts > cutoff) continue;
      const { data: files } = await store.list(f.name, { limit: 20 });
      const paths = (files || []).map(x => f.name + '/' + x.name);
      if (paths.length) await store.remove(paths);
    }
  } catch (e) { /* cleanup is best effort */ }
  finally { _ccCleanupRunning = false; }
}

/* ── FALLBACK (temporary storage not reachable) ──────────── */
async function _ccFallbackDeliver(blob, name) {
  const waiting = _ccTakeWaitingTab();                 // show the local copy in the tab opened at the tap
  if (waiting) {
    try { waiting.location.replace(URL.createObjectURL(blob)); return 'opened'; } catch (e) {}
  }
  let file = null;
  try { file = new File([blob], name, { type: 'application/pdf' }); } catch (e) { file = null; }
  // iPhone / iPad: the iPhone share menu (Save to Files, Mail, …)
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; }
    catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';     // user closed the menu
      _ccShowSheet({ title: 'PDF ready', name, action: 'Save / Share PDF',
        onTap: () => navigator.share({ files: [file], title: name }).catch(() => {}) });
      return 'sheet';
    }
  }
  // Computer: normal download (never replaces the app page)
  const bUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = bUrl; a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(bUrl); a.remove(); }, 60000);
  return 'downloaded';
}

/* ── "PDF READY" SHEET (one tap when automatic opening was blocked) ── */
function _ccShowSheet({ title, name, href, action, onTap }) {
  document.getElementById('ccPdfSheet')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'ccPdfSheet';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;justify-content:center;';
  const esc_ = s => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const btnStyle = 'display:flex;align-items:center;justify-content:center;gap:8px;height:48px;border-radius:10px;font-size:14px;font-weight:500;text-decoration:none;cursor:pointer;font-family:inherit;';
  wrap.innerHTML =
    '<div style="width:100%;max-width:480px;background:var(--cc-surface,#fff);border-radius:14px 14px 0 0;padding:20px 20px calc(20px + env(safe-area-inset-bottom,0px));box-shadow:0 -4px 24px rgba(0,0,0,.12);">' +
      '<p style="font-size:10px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--cc-taupe,#8a8175);margin:0 0 4px;">' + esc_(title) + '</p>' +
      '<p style="font-size:13px;color:var(--cc-ink,#1e1b18);margin:0 0 16px;word-break:break-all;">' + esc_(name) + '</p>' +
      (href
        ? '<a id="ccPdfSheetGo" href="' + esc_(href) + '" target="_blank" rel="noopener" style="' + btnStyle + 'background:var(--cc-ink,#1e1b18);color:#fff;">' + esc_(action) + '</a>'
        : '<button id="ccPdfSheetGo" type="button" style="' + btnStyle + 'width:100%;border:none;background:var(--cc-ink,#1e1b18);color:#fff;">' + esc_(action) + '</button>') +
      '<button id="ccPdfSheetClose" type="button" style="' + btnStyle + 'width:100%;margin-top:8px;border:0.5px solid var(--cc-rule,#e0dad0);background:none;color:var(--cc-taupe,#8a8175);">Close</button>' +
    '</div>';
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
  wrap.querySelector('#ccPdfSheetClose').addEventListener('click', close);
  wrap.querySelector('#ccPdfSheetGo').addEventListener('click', () => {
    if (onTap) onTap();
    setTimeout(close, 300);
  });
}

/* ── GENERATOR DRAFTS (2 hours) ──────────────────────────────
   Keeps what you type in a generator, so a restarted app can reopen the
   same generator with everything filled in. Stored only on this device,
   cleared on Cancel / close / logout and after 2 hours.            */
function _ccIsActive(el) {
  return el.classList.contains('active') || el.classList.contains('active-fael')
      || el.classList.contains('active-mindest') || el.dataset.active === '1';
}
function _ccOptSelector(el) {
  const cls = [...el.classList].find(c => !/^active/.test(c));
  if (!cls || el.dataset.val === undefined) return null;
  return '.' + CSS.escape(cls) + '[data-val="' + CSS.escape(el.dataset.val) + '"]';
}
function ccDraftSnapshot(root) {
  const fields = {}, radios = {}, modes = {}, actives = [];
  root.querySelectorAll('input[id], textarea[id], select[id]').forEach(el => {
    if (el.type === 'radio' || el.type === 'file') return;
    fields[el.id] = el.type === 'checkbox' ? (el.checked ? '__on__' : '__off__') : el.value;
  });
  root.querySelectorAll('input[type=radio]:checked').forEach(r => { if (r.name) radios[r.name] = r.value; });
  root.querySelectorAll('[id][data-mode]').forEach(el => { modes[el.id] = el.dataset.mode; });
  // Two-state switches kept in data-state (e.g. Mieter: Prefill / Manuell)
  const states = {};
  root.querySelectorAll('[id][data-state]').forEach(el => { states[el.id] = el.dataset.state; });
  root.querySelectorAll('[data-val]').forEach(el => {
    if (_ccIsActive(el)) { const sel = _ccOptSelector(el); if (sel) actives.push(sel); }
  });
  // Oct 2026: which fields still follow the rule (data-auto, e.g. the Kaution) — restored as such
  const autos = [...root.querySelectorAll('input[id][data-auto], textarea[id][data-auto], select[id][data-auto]')].map(el => el.id);
  return { fields, radios, modes, actives, states, autos };
}
function ccDraftSave(key, root, meta) {
  if (!root || !meta) return;
  try { localStorage.setItem(key, JSON.stringify({ ts: Date.now(), meta, ...ccDraftSnapshot(root) })); }
  catch (e) { /* never block the app */ }
}
function ccDraftGet(key) {
  try {
    const d = JSON.parse(localStorage.getItem(key) || 'null');
    if (!d) return null;
    if (Date.now() - (d.ts || 0) > CC_DRAFT_MAX_MS) { localStorage.removeItem(key); return null; }
    return d;
  } catch (e) { return null; }
}
function ccDraftClear(key) { try { localStorage.removeItem(key); } catch (e) {} }
function ccDraftClearAll() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (k.indexOf(CC_DRAFT_PREFIX) === 0 || k === CC_APT_DRAFT_KEY) keys.push(k);
    }
    keys.forEach(k => localStorage.removeItem(k));
  } catch (e) {}
}
// Saves while typing (debounced). metaFn() returns null when the generator is closed.
function ccDraftAutoSave(key, root, metaFn) {
  if (!root) return;
  root._ccDraftBinding = { key, metaFn };
  if (root._ccDraftWired) return;
  root._ccDraftWired = true;
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const b = root._ccDraftBinding; if (!b) return;
      const meta = b.metaFn(); if (meta) ccDraftSave(b.key, root, meta);
    }, 400);
  };
  ['input', 'change', 'click'].forEach(ev => root.addEventListener(ev, save, true));
}
// Refills a reopened generator: toggles first, then option buttons, then values.
async function ccDraftApply(root, d) {
  if (!root || !d) return;
  const own = el => el && root.contains(el);
  const applyModes = () => Object.entries(d.modes || {}).forEach(([id, mode]) => {
    const el = document.getElementById(id);
    for (let i = 0; i < 3 && own(el) && el.dataset.mode !== mode; i++) el.click();
  });
  applyModes();
  // Mieter Prefill / Manuell first — switching it may clear the tenant fields, which are refilled below
  Object.entries(d.states || {}).forEach(([id, state]) => {
    const el = document.getElementById(id);
    for (let i = 0; i < 2 && own(el) && el.dataset.state !== state; i++) el.click();
  });
  (d.actives || []).forEach(sel => {
    try { const el = root.querySelector(sel); if (el && !_ccIsActive(el)) el.click(); } catch (e) {}
  });
  Object.entries(d.fields || {}).forEach(([id, val]) => {
    const el = document.getElementById(id); if (!own(el)) return;
    if (el.type === 'checkbox') el.checked = (val === '__on__'); else el.value = val;
    el.dispatchEvent(new Event('input',  { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  applyModes();                                   // value changes can reset toggles
  Object.entries(d.radios || {}).forEach(([name, val]) => {
    try {
      const r = root.querySelector('input[type=radio][name="' + CSS.escape(name) + '"][value="' + CSS.escape(val) + '"]');
      if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    } catch (e) {}
  });
  // Oct 2026: a field that followed the rule (Kaution …) keeps following it; one you typed stays as typed.
  // Drafts saved before this update have no list → unchanged behaviour.
  if (Array.isArray(d.autos)) {
    const auto = new Set(d.autos);
    Object.keys(d.fields || {}).forEach(id => {
      const el = document.getElementById(id); if (!own(el)) return;
      if (auto.has(id)) el.setAttribute('data-auto', '1'); else el.removeAttribute('data-auto');
    });
    // recalculate from the restored rent / dates (each only acts on its own open generator)
    ['ccgUpdate', '_aptKzUpdateKaution', '_aptGwUpdateKaution'].forEach(fn => {
      try { if (typeof window[fn] === 'function') window[fn](); } catch (e) {}
    });
  }
}


/* ── HELPERS FOR THE GENERATORS ──────────────────────────── */
/* Missing contract dates: warn, don't block. You may leave a date empty on purpose
   and write it by hand — the PDF then shows a line to fill in. Cancel = back to the form. */
const CC_BLANK_DATE = '__.__.____';
async function ccConfirmMissingDates(labels) {
  const miss = (labels || []).filter(Boolean);
  if (!miss.length) return true;
  const ok = typeof ccConfirm === 'function'
    ? await ccConfirm(miss.join(' and ') + ' missing — create anyway?', 'The PDF keeps a line to fill in by hand.', 'Create anyway')
    : confirm(miss.join(' und ') + ' fehlt \u2013 trotzdem erstellen?\n\nIm PDF bleibt eine Linie zum Ausfüllen von Hand.');
  if (!ok && typeof ccCancelPdf === 'function') ccCancelPdf();
  return ok;
}
/* Übergabe: "+ Mieter hinzufügen" — reveals Mieter 2, then Mieter 3 (like the contract generators) */
function ccUbAddTenant(prefix) {
  for (const n of [2, 3]) {
    const w = document.getElementById(`${prefix}-t${n}-wrap`);
    if (w && w.style.display === 'none') { w.style.display = ''; document.getElementById(`${prefix}-mieter-name${n}`)?.focus(); break; }
  }
  ccUbSyncAddBtn(prefix);
}
function ccUbSyncAddBtn(prefix) {
  const anyHidden = [2, 3].some(n => document.getElementById(`${prefix}-t${n}-wrap`)?.style.display === 'none');
  const b = document.getElementById(`${prefix}-addbtn`);
  if (b) b.style.display = anyHidden ? 'flex' : 'none';
}
/* After a draft / template restore: show Mieter 2/3 if they have a name */
function ccUbRevealFilled(prefix) {
  [2, 3].forEach(n => {
    const i = document.getElementById(`${prefix}-mieter-name${n}`), w = document.getElementById(`${prefix}-t${n}-wrap`);
    if (i && w && i.value.trim()) w.style.display = '';
  });
  ccUbSyncAddBtn(prefix);
}

/* Dates you left empty → a line to fill in by hand (only the keys that belong in THIS contract) */
function ccBlankFill(d, keys) {
  if (!d) return d;
  const empty = v => v === undefined || v === null || v === '' || v === '\u2014' || /NaN|Invalid/.test(String(v));
  (keys || []).forEach(k => { if (empty(d[k])) d[k] = CC_BLANK_DATE; });
  if (Array.isArray(d.staffeln)) d.staffeln.forEach(x => { if (x && empty(x.datum)) x.datum = CC_BLANK_DATE; });
  return d;
}
/* Safety net for every PDF: a value that could not be calculated (a date is missing) is
   printed as a line to fill in — never "NaN", "Invalid Date" or "undefined". */
function _ccBlankOutBroken(root) {
  if (!root) return;
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = n.nodeValue;
    if (!/NaN|Invalid Date|undefined/.test(t)) continue;
    n.nodeValue = t.replace(/NaN\.NaN\.NaN/g, CC_BLANK_DATE).replace(/Invalid Date/g, CC_BLANK_DATE)
                   .replace(/-?NaN(,NaN)?/g, '______').replace(/undefined/g, '______');
  }
}
// A generator that stops without creating a PDF → close the waiting tab.
function ccCancelPdf() { _ccCloseWaitingTab(); if (_ccCapture) { const c = _ccCapture; _ccCapture = null; c.done(null); } }

/* Contract flow "Approve": run a generator's own PDF code, but hand the finished
   PDF back instead of opening it (same pages, same file name as Draft PDF).
   Resolves { blob, name } — or null when the generator stopped (a question
   answered with Cancel, an error). */
let _ccCapture = null;
function ccCapturePdf(run, ms) {
  return new Promise(resolve => {
    let t = null;
    const alert0 = window.alert;
    const done = v => { clearTimeout(t); window.alert = alert0; _ccCapture = null; resolve(v); };
    _ccCapture = { done };
    t = setTimeout(() => done(null), ms || 90000);
    const onErr = () => { if (_ccCapture && _ccCapture.done === done) done(null); };
    window.alert = m => { alert0.call(window, m); onErr(); };   // the generator reported a problem → stop waiting
    try { Promise.resolve(run()).catch(onErr); } catch (e) { onErr(); }
  });
}

// True once, right after the PDF viewer was closed (installed app).
// src = the caller's generator overlay: a PDF made by another generator is left for that one's
// loader (Rentals loads Apartments and Parking at the same time — the faster one must not take it).
function ccCameBackFromPdf(src) {
  let v = '';
  try { v = sessionStorage.getItem(CC_PDF_RETURN_KEY) || ''; } catch (e) {}
  const [t, who] = String(v).split('|');
  if (src && who && who !== src) return false;
  try { sessionStorage.removeItem(CC_PDF_RETURN_KEY); } catch (e) {}
  const ts = +t || 0;
  return ts > 0 && Date.now() - ts < CC_PDF_RETURN_MS;
}

/* Unfinished contract: never forced open. A small bar offers it; the
   generator only opens when you tap "Continue". */
function ccOfferDraft({ label, ts, onContinue, onDiscard }) {
  document.getElementById('ccDraftOffer')?.remove();
  const mins = ts ? Math.max(1, Math.round((Date.now() - ts) / 60000)) : 0;
  const bar = document.createElement('div');
  bar.id = 'ccDraftOffer';
  bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:9000;' +
    'max-width:520px;margin:0 auto;background:#fff;border:1px solid #E5DFD6;border-radius:12px;' +
    'box-shadow:0 6px 24px rgba(58,53,48,.14);padding:12px 14px;display:flex;align-items:center;gap:10px;' +
    'font-family:inherit;font-size:13px;color:#3A3530;';
  const txt = document.createElement('div');
  txt.style.cssText = 'flex:1;min-width:0;line-height:1.35;';
  txt.innerHTML = '<div style="font-weight:600;">Unfinished contract</div><div style="color:#9A8E7E;font-size:12px;"></div>';
  txt.lastChild.textContent = label + (mins ? ' · ' + mins + ' min ago' : '');
  const btnGo = document.createElement('button');
  btnGo.type = 'button'; btnGo.textContent = 'Continue';
  btnGo.style.cssText = 'border:0;border-radius:8px;background:#B8976A;color:#fff;padding:8px 12px;font:inherit;font-weight:600;cursor:pointer;';
  const btnX = document.createElement('button');
  btnX.type = 'button'; btnX.textContent = 'Discard';
  btnX.style.cssText = 'border:0;background:none;color:#9A8E7E;padding:8px 4px;font:inherit;cursor:pointer;';
  btnGo.onclick = () => { bar.remove(); try { onContinue && onContinue(); } catch (e) {} };
  btnX.onclick  = () => { bar.remove(); try { onDiscard && onDiscard(); } catch (e) {} };
  bar.append(txt, btnGo, btnX);
  document.body.appendChild(bar);
}
function ccDismissDraftOffer() { document.getElementById('ccDraftOffer')?.remove(); }

// Temporary PDFs are also cleaned up whenever the app opens (not only on the next PDF).
setTimeout(() => { try { _ccCleanupTempPdfs(); } catch (e) {} }, 6000);


/* ── GENERATOR SHEETS: stable size, page behind stays still ──
   The iPhone reports the screen height inconsistently in the installed app
   (first open, keyboard, returning from the viewer), which made a generator
   briefly fill the whole screen. Sheets use the dynamic screen height, and the
   page behind an open sheet is locked so it cannot move along. */
(function () {
  const css = document.createElement('style');
  css.textContent =
    'html.cc-sheet-open, html.cc-sheet-open body { overflow:hidden !important; overscroll-behavior:none; }' +
    '.rm-sheet__body { overscroll-behavior:contain; }';
  document.head.appendChild(css);
  const sync = () => document.documentElement.classList.toggle('cc-sheet-open', !!document.querySelector('.rm-overlay.open'));
  const start = () => {
    new MutationObserver(sync).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
    sync();
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
