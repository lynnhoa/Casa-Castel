/* ─────────────────────────────────────────────────────────────
   RENTALS — APARTMENTS TAB
   rentals-tab-apartments.js

   Full apartment management:
   - Card list with expand/collapse, drag-to-sort (SortableJS)
   - Per-section inline edit (Identity, Miete, Verwaltung, Zähler, Schlüssel)
   - Vacant / occupied toggle
   - Inventar modal (Anlage A)
   - Contract modals: Kurzzeitmiete, Mietvertrag, Übergabeprotokoll
     (PDF generation — coming next build)
   - Delete with confirmation

   Depends on: rentals-constants.js, rentals-supabase-client.js
   ───────────────────────────────────────────────────────────── */


/* ── INJECT HTML ─────────────────────────────────────────── */
document.getElementById('tab-apartments').innerHTML = `

  <div class="rp-hdr">
    <h1 class="cc-h1">Apartments</h1>
    <button class="rp-add-btn" id="aptAddBtn">
      <i class="ti ti-plus"></i> Add
    </button>
  </div>

  <!-- Summary line (small): SOLL — the asking rent of every apartment -->
  <div class="cc-sum2" id="aptSummary" style="display:none"></div>

  <div class="rp-list" id="aptList"></div>

  <!-- ══ INVENTAR MODAL ══ -->
  <div class="rm-overlay" id="aptInventarOverlay">
    <div class="rm-sheet">
      <div class="rm-sheet__hdr">
        <div>
          <div class="rm-sheet__title">Inventar</div>
          <div class="rm-sheet__sub" id="aptInventarSubtitle"></div>
        </div>
        <button class="rm-sheet__close" id="aptInventarClose"><i class="ti ti-x"></i></button>
      </div>
      <div class="rm-sheet__body">
        <div class="inv-list" id="aptInventarList"></div>
        <button class="inv-add-btn" id="aptInventarAddRow">
          <i class="ti ti-plus"></i> Add item
        </button>
      </div>
      <div class="rm-sheet__footer">
        <button class="rm-btn--ghost" id="aptInventarCancel">Cancel</button>
        <button class="rm-btn--primary cc-save cc-save--create" id="aptInventarSave">Save</button>
      </div>
    </div>
  </div>

  <!-- ══ CONTRACT MODAL ══ -->
  <div class="rm-overlay" id="aptContractOverlay">
    <div class="rm-sheet rm-sheet--tall">
      <div class="rm-sheet__hdr">
        <div>
          <div class="rm-contract-type" id="aptContractTypeLbl"></div>
          <div class="rm-sheet__title" id="aptContractTitleLbl"></div>
          <div class="rm-sheet__sub" id="aptContractSubLbl"></div>
        </div>
        <button class="rm-sheet__close" id="aptContractClose"><i class="ti ti-x"></i></button>
      </div>
      <div class="rm-sheet__body" id="aptContractBody"></div>
      <div class="rm-sheet__footer" id="aptContractFooter"></div>
    </div>
  </div>

  <!-- ══ HAUSGELD HISTORY MODAL ══ -->
  <div class="rm-overlay" id="aptHGModal" onclick="_aptHGModalOutside(event)">
    <div class="rm-sheet" style="max-height:70vh">
      <div class="rm-sheet__hdr">
        <div style="flex:1;min-width:0">
          <div class="rm-sheet__title">Verlauf</div>
          <div class="rm-sheet__sub" id="aptHGModalSub"></div>
        </div>
        <button class="rm-sheet__close" onclick="_aptHGModalClose()"><i class="ti ti-x"></i></button>
      </div>
      <div class="rm-sheet__body" id="aptHGModalBody"></div>
      <div class="rm-sheet__footer">
        <button class="rm-btn--ghost" onclick="_aptHGModalClose()">Close</button>
      </div>
    </div>
  </div>

  <!-- ══ CONFIRM DELETE ══ -->
  <div class="rm-confirm-overlay" id="aptConfirmOverlay">
    <div class="rm-confirm-box">
      <div class="rm-confirm-icon"><i class="ti ti-alert-triangle"></i></div>
      <div class="rm-confirm-title">Delete apartment</div>
      <div class="rm-confirm-body" id="aptConfirmBody"></div>
      <div class="rm-confirm-btns">
        <button class="rm-btn--cancel" id="aptConfirmCancel">Cancel</button>
        <button class="rm-btn--danger" id="aptConfirmOk"><i class="ti ti-trash"></i> Delete</button>
      </div>
    </div>
  </div>
`;

/* The generator lives on the page itself, not inside the Apartments tab: opened from Tenants
   (Übergabe, Renew) it appears right over Tenants — the Apartments page never shows first (as Casa) */
{ const el = document.getElementById('aptContractOverlay'); if (el) document.body.appendChild(el); }


/* ── STYLES ──────────────────────────────────────────────── */
(function() {
  if (document.getElementById('apt-tab-styles-v2')) return;
  const s = document.createElement('style');
  s.id = 'apt-tab-styles-v2';
  s.textContent = `
/* Page header */
.rp-hdr { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; padding-top:24px; }
.rp-title { font-family:'Cormorant Garamond',Georgia,serif; font-size:32px; font-weight:300; color:var(--cc-ink); }
.rp-add-btn {
  display:flex; align-items:center; gap:6px; padding:8px 14px; min-height:34px;
  background:var(--cc-ink); color:var(--cc-white); border:none; border-radius:var(--cc-r-md);
  font-size:11px; font-weight:500; letter-spacing:.07em; text-transform:uppercase;
  font-family:inherit; cursor:pointer;
}

/* Summary */
.rp-summary { display:flex; align-items:center; justify-content:space-between; padding:10px 14px; margin-bottom:12px; background:var(--cc-white); border:var(--cc-border); border-radius:var(--cc-r-lg); }
.rp-summary__label { font-size:9px; font-weight:600; letter-spacing:.12em; text-transform:uppercase; color:var(--cc-taupe); margin-bottom:2px; }
.rp-summary__breakdown { font-size:11px; color:var(--cc-stone); }
.rp-summary__total { font-family:'Cormorant Garamond',Georgia,serif; font-size:22px; font-weight:400; color:var(--cc-ink); text-align:right; }
.rp-summary__sub { font-size:10px; color:var(--cc-stone); text-align:right; }

/* Card list */
.rp-list { display:flex; flex-direction:column; gap:8px; padding-bottom:40px; }

/* ── Apartments tab in the Casa Castel layout (same as Rooms) ── */
#tab-apartments .rp-hdr { padding-top:0; margin-bottom:20px; }
#tab-apartments .rp-add-btn { min-height:36px; font-size:12px; border-radius:var(--cc-r-sm); }
#tab-apartments .rp-add-btn i { font-size:14px; }
html .cc-sumline { display:flex; flex-direction:column; gap:8px; padding:2px 0 0; margin:0 0 18px; background:none; border:none; }
html .cc-sumline__top { display:flex; justify-content:center; align-items:baseline; gap:6px; flex-wrap:wrap; padding:0; font-size:12px; color:#9A8E7E; text-align:center; }
html .cc-sumline__top b { font-size:10.5px; font-weight:600; letter-spacing:.14em; text-transform:uppercase; color:#8A6535; }
html .cc-sumline__top b::after { content:'·'; margin-left:6px; color:#C8BFB0; letter-spacing:0; }
html .cc-sumline__vals { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:4px; padding:0; }
html .apt-sumline .cc-sumline__vals { grid-template-columns:repeat(2, minmax(0, 1fr)); }
html .cc-sumline__vals > div { min-width:0; text-align:center; }
html .cc-sumline__vals span { display:block; font-size:9.5px; letter-spacing:.14em; text-transform:uppercase; color:#A89C8C; margin:0 0 2px; }
html .cc-sumline__vals b { display:block; font-size:15px; font-weight:600; line-height:1.25; color:var(--cc-charcoal); white-space:nowrap; }
#tab-apartments .apt-hdr { padding:16px 16px 14px 12px; }
#tab-apartments .apt-drag { display:flex; align-items:center; justify-content:center; width:26px; height:26px; font-size:15px; margin-top:4px; }
#tab-apartments .apt-hdr__namerow { align-items:baseline; justify-content:space-between; flex-wrap:nowrap; margin-bottom:0; }
#tab-apartments .apt-hdr__addr { font-size:12px; color:var(--cc-taupe); margin:3px 0 0; }
#tab-apartments .apt-hdr__who { display:flex; align-items:center; gap:4px 10px; flex-wrap:wrap; margin-top:6px; font-size:13px; color:#9A8E7E; }
#tab-apartments .apt-hdr__who .apt-hdr__rent { font-size:13px; color:#9A8E7E; margin:0; }
#tab-apartments .apt-hdr__who .apt-hdr__rent strong { color:var(--cc-charcoal); font-weight:500; }
#tab-apartments .apt-hdr__who .apt-hdr__rent--vacant { font-size:13px; }
#tab-apartments .apt-chevron { font-size:18px; }
#tab-apartments .apt-card.apt--open { box-shadow:0 4px 24px rgba(30,27,24,.10); }
#tab-apartments .apt-section--miete { border-left:none; padding-left:14px; }
.rc-brow { display:flex; gap:12px; align-items:flex-start; padding:12px 0; border-top:var(--cc-border); }
.apt-sec-read > .rc-brow:first-child { border-top:none; padding-top:6px; }
.rc-brow__bar { flex:0 0 4px; align-self:stretch; border-radius:2px; }
.rc-brow__bar--kurzzeit { background:#B9A6D6; } .rc-brow__bar--mietvertrag { background:#8FA88F; } .rc-brow__bar--gewerbe { background:#85B7EB; }
.rc-brow__main { flex:1 1 auto; min-width:0; }
.rc-brow__t { font-size:11px; letter-spacing:.1em; text-transform:uppercase; color:#8A6535; }
.rc-brow__big { font-size:18px; font-weight:600; color:var(--cc-ink); margin-top:2px; }
.rc-brow__big span { font-size:13px; font-weight:400; color:#7A6F62; }
.rc-brow__none { font-size:14px; font-weight:400; color:#7A6F62; font-style:italic; margin-top:2px; }
.rc-brow__sub { font-size:13px; color:#7A6F62; line-height:1.5; }
.rc-brow__note { font-size:12px; color:#9A8E7E; }
.rc-brow__btns { flex:0 0 auto; display:flex; flex-direction:column; gap:6px; }
.apt-kz-seg { margin:2px 0 10px; } .apt-kz-hint { font-size:12px; color:#7A6F62; line-height:1.4; padding-top:8px; }
.rc-brow__go { min-height:36px; padding:0 12px; border-radius:var(--cc-r-md); font-family:inherit; font-size:13px; background:var(--cc-white); cursor:pointer; white-space:nowrap; border:.5px solid var(--cc-ink); color:var(--cc-ink); font-weight:500; }

/* SortableJS */
.sortable-ghost  { opacity:.3; background:var(--cc-surface)!important; border:1px dashed var(--cc-stone)!important; }
.sortable-chosen { box-shadow:0 8px 32px rgba(30,27,24,.16)!important; z-index:10; position:relative; }

/* ── CARD ── */
.apt-card {
  background:var(--cc-white); border:var(--cc-border); border-radius:var(--cc-r-lg);
  overflow:hidden; transition:box-shadow .2s;
}
.apt-card.apt--open { box-shadow:0 4px 24px rgba(30,27,24,.08); }

/* Header */
.apt-hdr {
  display:flex; align-items:flex-start; gap:10px;
  padding:14px 16px; cursor:pointer; user-select:none;
}
.apt-drag {
  color:var(--cc-stone); font-size:14px; flex-shrink:0; opacity:.4;
  margin-top:4px; cursor:grab; touch-action:none;
}
.apt-drag:hover { opacity:.9; }
.apt-hdr__info { flex:1; min-width:0; }
.apt-hdr__namerow { display:flex; align-items:center; gap:8px; margin-bottom:3px; flex-wrap:wrap; }
.apt-hdr__name { font-family:'Cormorant Garamond',Georgia,serif; font-size:22px; font-weight:400; color:var(--cc-ink); line-height:1.1; }
.apt-status-badge { font-size:9px; font-weight:600; letter-spacing:.07em; text-transform:uppercase; padding:3px 9px; border-radius:var(--cc-r-pill); flex-shrink:0; }
.apt-status--occupied { background:#EAF3DE; color:#27500A; border:.5px solid #9AC87A; }
.apt-status--vacant   { background:#F5F0EB; color:#8C6A3A; border:.5px solid #D4A87A; }
.apt-hdr__addr { font-size:10px; color:var(--cc-stone); margin-bottom:3px; }
.apt-hdr__tags { display:flex; gap:5px; flex-wrap:wrap; margin-bottom:5px; }
.apt-tag { font-size:9px; font-weight:500; letter-spacing:.08em; text-transform:uppercase; padding:2px 7px; border-radius:20px; }
.apt-tag--apt { background:var(--cc-surface); color:var(--cc-taupe); border:.5px solid var(--cc-rule); }
.apt-tag--gew { background:#E6F1FB; color:#0C447C; border:.5px solid #85B7EB; }
.apt-hdr__rent { font-size:12px; color:var(--cc-charcoal); margin-top:2px; }
.apt-hdr__rent strong { color:var(--cc-gold); font-weight:500; }
.apt-hdr__rent--vacant { color:var(--cc-stone); font-style:italic; font-size:12px; }
.apt-chevron { color:var(--cc-stone); font-size:16px; transition:transform .22s cubic-bezier(.32,.72,0,1); flex-shrink:0; margin-top:4px; }
.apt--open .apt-chevron { transform:rotate(90deg); }

/* Body */
.apt-body { display:none; border-top:var(--cc-border); }
.apt--open .apt-body { display:block; }

/* Actions strip */
.apt-actions { display:flex; gap:6px; padding:8px 14px; border-bottom:var(--cc-border); }
.apt-act {
  height:28px; display:flex; align-items:center; gap:4px; padding:0 12px;
  border-radius:var(--cc-r-pill); font-size:9px; font-weight:600; letter-spacing:.07em;
  text-transform:uppercase; cursor:pointer; font-family:inherit; background:none;
  -webkit-tap-highlight-color:transparent; white-space:nowrap;
}
.apt-act:active { opacity:.7; }
.apt-act--mark-vacant   { color:#8C6A3A; border:.5px solid #D4A87A; }
.apt-act--mark-occupied { color:#27500A; border:.5px solid #9AC87A; }

/* Sections */
.apt-section { padding:11px 14px; border-bottom:var(--cc-border); position:relative; }
.apt-section--miete { padding:11px 14px 11px 12px; border-bottom:var(--cc-border); border-left:3px solid var(--cc-gold); position:relative; }
.apt-stitle { font-size:9px; font-weight:600; letter-spacing:.11em; text-transform:uppercase; color:var(--cc-stone); margin-bottom:7px; }
.apt-row { display:flex; justify-content:space-between; align-items:baseline; padding:3px 0; gap:12px; }
.apt-row__k { font-size:11px; color:var(--cc-taupe); flex-shrink:0; }
.apt-row__v { font-size:12px; color:var(--cc-charcoal); text-align:right; }
.apt-row__v--gold { color:var(--cc-gold); font-weight:500; }
.apt-row__v--muted { color:var(--cc-stone); font-size:11px; }
.apt-row__v--mono { font-family:'Courier New',monospace; font-size:11px; color:var(--cc-charcoal); }

/* Meter groups */
.apt-meter-group { margin-bottom:8px; }
.apt-meter-group:last-of-type { margin-bottom:0; }
.apt-meter-group__title {
  font-size:9px; font-weight:600; letter-spacing:.1em; text-transform:uppercase;
  color:var(--cc-taupe); margin-bottom:4px; display:flex; align-items:center; gap:4px;
}

/* Section edit button */
.apt-section-edit { display:flex; justify-content:flex-end; margin-top:10px; }
.apt-sec-edit-btn {
  display:flex; align-items:center; gap:4px; height:26px; padding:0 10px;
  background:none; border:.5px solid var(--cc-rule); border-radius:6px;
  font-size:10px; font-weight:500; letter-spacing:.06em; text-transform:uppercase;
  color:var(--cc-taupe); cursor:pointer; font-family:inherit;
}
.apt-sec-edit-btn:hover { border-color:var(--cc-stone); }

/* Edit field styles */
.apt-edit-active { background:var(--cc-white); }
.apt-field { display:flex; flex-direction:column; gap:4px; margin-bottom:10px; }
.apt-field:last-child { margin-bottom:0; }
.apt-field__label { font-size:10px; font-weight:500; letter-spacing:.09em; text-transform:uppercase; color:var(--cc-taupe); }
.apt-input {
  width:100%; min-height:38px; padding:8px 10px; background:var(--cc-bg);
  border:var(--cc-border); border-radius:var(--cc-r-md); font-family:inherit;
  font-size:13px; font-weight:300; color:var(--cc-charcoal); outline:none;
  transition:border-color .15s; -webkit-appearance:none;
}
.apt-input:focus { border-color:var(--cc-charcoal); }
.apt-input::placeholder { color:var(--cc-stone); }
.apt-input--mono { font-family:'Courier New',monospace; font-size:12px; }
.apt-field-row { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px; }
.apt-field-row .apt-field { margin-bottom:0; }
.apt-field-row { align-items:end; }   /* fields stay on one line when a label wraps (e.g. Grundsteuer) */

/* Save/cancel row */
.apt-save-row { display:flex; justify-content:flex-end; gap:8px; margin-top:12px; }
.apt-btn--cancel {
  height:36px; padding:0 16px; background:none; border:.5px solid var(--cc-rule);
  border-radius:var(--cc-r-md); font-size:11px; font-weight:500; letter-spacing:.07em;
  text-transform:uppercase; color:var(--cc-taupe); cursor:pointer; font-family:inherit;
}
.apt-btn--save {
  height:36px; padding:0 20px; background:var(--cc-ink); color:var(--cc-white);
  border:none; border-radius:var(--cc-r-md); font-size:11px; font-weight:500;
  letter-spacing:.07em; text-transform:uppercase; cursor:pointer; font-family:inherit;
}
.apt-btn--save:disabled { opacity:.5; cursor:not-allowed; }

/* Stepper */
.apt-stepper { display:flex; align-items:center; border:var(--cc-border); border-radius:var(--cc-r-md); overflow:hidden; width:fit-content; }
.apt-stepper button { width:34px; height:34px; background:var(--cc-surface); border:none; font-size:16px; color:var(--cc-charcoal); cursor:pointer; font-family:inherit; display:flex; align-items:center; justify-content:center; }
.apt-stepper__v { min-width:36px; text-align:center; font-size:13px; padding:0 4px; color:var(--cc-charcoal); }

/* Kaution toggle */
.apt-toggle-row { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; }
.apt-tlabel { font-size:13px; color:var(--cc-charcoal); }
.cc-sw { position:relative; width:40px; height:24px; flex-shrink:0; }
.cc-sw input { opacity:0; width:0; height:0; }
.cc-sw__t { position:absolute; inset:0; background:var(--cc-rule); border-radius:12px; transition:background .2s; cursor:pointer; }
.cc-sw__t::after { content:''; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:white; transition:transform .2s; box-shadow:0 1px 3px rgba(0,0,0,.15); }
.cc-sw input:checked + .cc-sw__t { background:var(--cc-ink); }
.cc-sw input:checked + .cc-sw__t::after { transform:translateX(16px); }

/* Pricing toggle */
.apt-pricing-toggle { display:flex; border:var(--cc-border); border-radius:var(--cc-r-pill); overflow:hidden; background:var(--cc-surface); width:fit-content; margin-bottom:10px; }
.apt-pricing-toggle button { padding:7px 16px; font-size:10px; font-weight:500; letter-spacing:.07em; text-transform:uppercase; border:none; background:transparent; color:var(--cc-stone); cursor:pointer; font-family:inherit; transition:background .15s,color .15s; }
.apt-pricing-toggle button.active { background:var(--cc-ink); color:var(--cc-white); }

/* Keys */
.apt-keys { display:flex; flex-wrap:wrap; gap:8px; }
.apt-key { display:flex; align-items:center; gap:4px; font-size:11px; color:var(--cc-taupe); background:var(--cc-surface); padding:4px 10px; border-radius:20px; border:.5px solid var(--cc-rule); }

/* Inventar row */
.apt-inv-row { display:flex; align-items:center; justify-content:space-between; padding:11px 16px; border-bottom:var(--cc-border); }
.apt-inv-label { font-size:11px; font-weight:500; color:var(--cc-charcoal); }
.apt-inv-count { font-size:10px; color:var(--cc-taupe); margin-top:1px; }
.apt-inv-btn {
  font-size:10px; font-weight:500; letter-spacing:.07em; text-transform:uppercase;
  color:var(--cc-taupe); background:none; border:.5px solid var(--cc-rule);
  border-radius:var(--cc-r-md); padding:5px 12px; cursor:pointer; font-family:inherit;
  display:flex; align-items:center; gap:4px;
}

/* Contracts */
.apt-contracts { padding:11px 14px; }
.apt-contracts-title { font-size:9px; font-weight:600; letter-spacing:.11em; text-transform:uppercase; color:var(--cc-stone); margin-bottom:8px; }
.apt-doc-row { display:flex; align-items:center; gap:7px; margin-bottom:6px; }
.apt-doc-row:last-child { margin-bottom:0; }
.apt-doc-btn {
  flex:1; height:40px; display:flex; align-items:center; justify-content:space-between;
  padding:0 13px; background:#F5EFE6; color:#5C3D1E; border:.5px solid #D4B896;
  border-radius:var(--cc-r-md); font-family:inherit; font-size:13px; font-weight:500; cursor:pointer;
}
.apt-doc-btn i { font-size:13px; color:#B8956A; opacity:.8; }
.apt-doc-toggle {
  display:flex; background:var(--cc-surface); border:.5px solid var(--cc-rule);
  border-radius:var(--cc-r-pill); padding:3px; gap:2px; height:40px; align-items:center; flex-shrink:0;
}
.apt-doc-toggle button {
  height:100%; padding:0 10px; font-size:9px; font-weight:600; letter-spacing:.08em;
  text-transform:uppercase; border:none; cursor:pointer; font-family:inherit;
  color:var(--cc-taupe); background:none; border-radius:var(--cc-r-pill); transition:all .15s;
}
.apt-doc-toggle button.active { background:var(--cc-white); color:var(--cc-charcoal); box-shadow:0 1px 3px rgba(30,27,24,.10); }

/* Card footer delete */
.apt-card-footer { display:flex; justify-content:flex-end; padding:10px 14px; border-top:var(--cc-border); background:var(--cc-surface); }
.apt-delete-btn {
  display:flex; align-items:center; gap:5px; padding:6px 12px; background:transparent;
  border:.5px solid #EAC4BB; border-radius:var(--cc-r-md); color:#C4705A;
  font-size:10px; font-weight:500; letter-spacing:.06em; text-transform:uppercase;
  cursor:pointer; font-family:inherit;
}

/* HV link */
.apt-hv-link { font-size:12px; color:var(--cc-gold); text-decoration:none; }

/* ── OVERLAYS ── */
.rm-overlay {
  display:none; position:fixed; inset:0; z-index:400;
  align-items:flex-end; justify-content:center;
  /* prevent overlay itself from scrolling horizontally */
  overflow:hidden;
}
.rm-overlay.open { display:flex; background:rgba(30,27,24,.22); backdrop-filter:blur(2px); }
.rm-sheet {
  width:100%; max-width:500px;
  /* iOS: dynamic screen height (dvh) must come AFTER the vh fallback, else vh wins
     and the sheet can briefly fill the whole screen in the installed app */
  max-height:90vh; max-height:calc(90dvh - env(safe-area-inset-top, 0px));
  background:var(--cc-white); border-radius:20px 20px 0 0;
  display:flex; flex-direction:column;
  animation:rmSheetUp .26s cubic-bezier(.32,.72,0,1);
  /* prevent sheet itself from causing horizontal scroll */
  overflow:hidden;
}
.rm-sheet--tall { max-height:92vh; max-height:calc(92dvh - env(safe-area-inset-top, 0px)); }
@keyframes rmSheetUp { from{transform:translateY(40px);opacity:0;} to{transform:none;opacity:1;} }
.rm-sheet__hdr { display:flex; align-items:flex-start; justify-content:space-between; padding:20px 20px 14px; border-bottom:var(--cc-border); flex-shrink:0; }
.rm-contract-type { font-size:9px; font-weight:500; letter-spacing:.11em; text-transform:uppercase; color:var(--cc-gold); margin-bottom:3px; }
.rm-sheet__title { font-family:'Cormorant Garamond',Georgia,serif; font-size:22px; font-weight:300; color:var(--cc-ink); }
.rm-sheet__sub { font-size:12px; color:var(--cc-taupe); margin-top:2px; }
.rm-sheet__close { width:30px; height:30px; display:flex; align-items:center; justify-content:center; background:var(--cc-surface); border:var(--cc-border); border-radius:50%; color:var(--cc-taupe); font-size:13px; cursor:pointer; flex-shrink:0; }
.rm-sheet__body {
  flex:1; overflow-y:auto; overflow-x:hidden;
  -webkit-overflow-scrolling:touch;
  overscroll-behavior:contain;
  padding:16px 20px;
  /* prevent wide children from pushing sheet width */
  width:100%; box-sizing:border-box;
}
.rm-sheet__footer {
  padding:12px 16px;
  padding-bottom:max(16px,env(safe-area-inset-bottom,16px));
  border-top:var(--cc-border); flex-shrink:0;
  display:flex; align-items:center; gap:10px;
  /* ensure footer is never cut off on iPhone notch */
  position:relative; z-index:1;
}
.rm-btn--ghost { flex-shrink:0; height:48px; padding:0 16px; background:none; border:none; color:var(--cc-stone); font-size:13px; cursor:pointer; font-family:inherit; }
.rm-btn--primary { flex:1; height:48px; background:var(--cc-ink); color:var(--cc-white); border:none; border-radius:var(--cc-r-md); font-size:13px; font-weight:500; display:flex; align-items:center; justify-content:center; gap:6px; cursor:pointer; font-family:inherit; }
.rm-btn--primary:disabled { opacity:.45; cursor:not-allowed; }
.rm-btn--cancel { flex-shrink:0; height:48px; padding:0 16px; background:none; border:none; color:var(--cc-stone); font-size:13px; cursor:pointer; font-family:inherit; }
.rm-btn--pdf { flex:1; height:48px; background:var(--cc-ink); color:var(--cc-white); border:none; border-radius:var(--cc-r-md); font-size:13px; font-weight:500; display:flex; align-items:center; justify-content:center; gap:8px; cursor:pointer; font-family:inherit; }
.rm-btn--pdf:disabled { opacity:.45; cursor:not-allowed; }

/* Contract body elements */
.rm-prefilled { background:var(--cc-bg); border:var(--cc-border); border-radius:var(--cc-r-md); padding:12px 14px; margin-bottom:14px; width:100%; box-sizing:border-box; overflow:hidden; }
.rm-prefilled__title { font-size:9px; font-weight:500; letter-spacing:.1em; text-transform:uppercase; color:var(--cc-stone); margin-bottom:8px; }
.rm-pre-row { display:flex; gap:8px; padding:3px 0; font-size:12px; min-width:0; }
.rm-pre-row span:first-child { color:var(--cc-stone); min-width:80px; max-width:100px; flex-shrink:0; }
.rm-pre-row span:last-child { word-break:break-word; min-width:0; }
.rm-kaution-row { display:flex; align-items:flex-end; justify-content:space-between; padding:10px 14px; background:var(--cc-gold-lt); border-radius:var(--cc-r-md); margin-bottom:14px; gap:12px; min-width:0; width:100%; box-sizing:border-box; }
.rm-kaution-lbl { font-size:9px; font-weight:500; letter-spacing:.1em; text-transform:uppercase; color:#9A6A2A; margin-bottom:2px; }
.rm-kaution-rule { font-size:11px; color:#7A5A2A; }
.rm-fields-title { font-size:9px; font-weight:500; letter-spacing:.1em; text-transform:uppercase; color:var(--cc-taupe); margin-bottom:10px; margin-top:6px; }
.rm-field { display:flex; flex-direction:column; gap:4px; margin-bottom:10px; }
.rm-field:last-child { margin-bottom:0; }
.rm-field label { font-size:10px; font-weight:500; letter-spacing:.09em; text-transform:uppercase; color:var(--cc-taupe); }
.rm-input { width:100%; min-height:30px; padding:4px 10px; background:var(--cc-bg); border:var(--cc-border); border-radius:var(--cc-r-md); font-family:inherit; font-size:16px; font-weight:300; color:var(--cc-charcoal); outline:none; box-sizing:border-box; -webkit-appearance:none; }
.rm-input:focus { border-color:var(--cc-charcoal); }
.rm-input::placeholder { color:var(--cc-stone); }
.rm-field-row { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.rm-field-row .rm-field { margin-bottom:0; }
.rm-field--toggle { background:var(--cc-bg); border:var(--cc-border); border-radius:var(--cc-r-md); padding:10px 12px; margin-bottom:10px; }
.rm-toggle-row { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.rm-toggle-label { font-size:10px; font-weight:500; letter-spacing:.09em; text-transform:uppercase; color:var(--cc-taupe); margin-bottom:2px; }
.rm-toggle-sub { font-size:12px; color:var(--cc-stone); }
.rm-pill-toggle { display:flex; align-items:center; gap:8px; background:none; border:none; cursor:pointer; padding:0; flex-shrink:0; }
.rm-pill-toggle__track { position:relative; width:40px; height:22px; background:var(--cc-stone); border-radius:11px; transition:background .2s; flex-shrink:0; }
.rm-pill-toggle[data-mode="voll"] .rm-pill-toggle__track,
.rm-pill-toggle[data-mode="befristet"] .rm-pill-toggle__track,
.rm-pill-toggle[data-mode="ja"] .rm-pill-toggle__track { background:var(--cc-charcoal); }
.rm-pill-toggle__knob { position:absolute; top:3px; left:3px; width:16px; height:16px; background:#fff; border-radius:50%; transition:transform .2s; }
.rm-pill-toggle[data-mode="voll"] .rm-pill-toggle__knob,
.rm-pill-toggle[data-mode="befristet"] .rm-pill-toggle__knob,
.rm-pill-toggle[data-mode="ja"] .rm-pill-toggle__knob { transform:translateX(18px); }
.rm-pill-toggle__lbl { font-size:12px; font-weight:500; color:var(--cc-charcoal); min-width:52px; }

/* Zähler table in modal */
.rm-zaehler-table { width:100%; border-collapse:collapse; margin-bottom:14px; }
.rm-zaehler-table th { font-size:9px; font-weight:600; letter-spacing:.1em; text-transform:uppercase; color:var(--cc-stone); border-bottom:.5px solid var(--cc-rule); padding:3px 0 6px; text-align:left; }
.rm-zaehler-table td { font-size:12px; color:var(--cc-charcoal); padding:6px 0; border-bottom:.5px solid var(--cc-surface); vertical-align:middle; }
.rm-zaehler-table tr:last-child td { border-bottom:none; }
.rm-zaehler-nr { font-family:'Courier New',monospace; font-size:10px; color:var(--cc-stone); }
.rm-zaehler-input { width:100%; min-height:34px; padding:6px 10px; background:var(--cc-bg); border:var(--cc-border); border-radius:6px; font-family:inherit; font-size:13px; color:var(--cc-charcoal); outline:none; }
.rm-zaehler-input:focus { border-color:var(--cc-charcoal); }
.rm-zaehler-input::placeholder { color:var(--cc-stone); }

/* Kaution fälligkeit pills */
.rm-fael-btn { font-size:11px; padding:4px 10px; border-radius:20px; border:.5px solid var(--cc-rule); background:none; cursor:pointer; font-family:inherit; color:var(--cc-charcoal); }
.rm-fael-btn.active { border-color:var(--cc-charcoal); background:var(--cc-charcoal); color:#fff; }

/* Inventar modal */
.inv-list { display:flex; flex-direction:column; border:var(--cc-border); border-radius:var(--cc-r-md); overflow:hidden; margin-bottom:8px; }
.inv-row { display:flex; align-items:center; gap:8px; padding:8px 12px; border-bottom:.5px solid var(--cc-rule); background:var(--cc-bg); }
.inv-row:last-child { border-bottom:none; }
.inv-name { flex:1; min-height:32px; background:transparent; border:none; font-family:inherit; font-size:13px; color:var(--cc-charcoal); outline:none; }
.inv-qty { width:48px; min-height:32px; background:var(--cc-white); border:var(--cc-border); border-radius:6px; text-align:center; font-family:inherit; font-size:13px; color:var(--cc-charcoal); outline:none; }
.inv-rm { width:24px; height:24px; display:flex; align-items:center; justify-content:center; background:none; border:none; color:var(--cc-stone); font-size:13px; flex-shrink:0; cursor:pointer; }
.inv-rm:hover { color:#C4705A; }
.inv-add-btn { display:flex; align-items:center; gap:6px; width:100%; min-height:36px; padding:0 12px; background:var(--cc-white); border:.5px dashed var(--cc-rule); border-radius:var(--cc-r-md); font-size:11px; font-weight:500; letter-spacing:.07em; text-transform:uppercase; color:var(--cc-taupe); cursor:pointer; font-family:inherit; }

/* Confirm dialog */
.rm-confirm-overlay { display:none; position:fixed; inset:0; z-index:600; align-items:center; justify-content:center; padding:24px; }
.rm-confirm-overlay.open { display:flex; background:rgba(30,27,24,.3); backdrop-filter:blur(3px); }
.rm-confirm-box { background:var(--cc-white); border-radius:var(--cc-r-lg); padding:28px 24px 24px; max-width:320px; width:100%; box-shadow:0 24px 60px rgba(30,27,24,.18); animation:confirmPop .2s cubic-bezier(.32,.72,0,1); }
@keyframes confirmPop { from{transform:scale(.94);opacity:0;} to{transform:scale(1);opacity:1;} }
.rm-confirm-icon { font-size:28px; color:#C4705A; margin-bottom:12px; }
.rm-confirm-title { font-family:'Cormorant Garamond',Georgia,serif; font-size:20px; font-weight:400; color:var(--cc-ink); margin-bottom:6px; }
.rm-confirm-body { font-size:13px; color:var(--cc-taupe); line-height:1.6; margin-bottom:20px; }
.rm-confirm-btns { display:flex; align-items:center; gap:10px; }
.rm-btn--danger { flex:1; height:48px; background:#C4705A; color:var(--cc-white); border:none; border-radius:var(--cc-r-md); font-size:13px; font-weight:500; display:flex; align-items:center; justify-content:center; gap:8px; cursor:pointer; font-family:inherit; }

/* Coming soon placeholder */
.rm-coming-soon { display:flex; flex-direction:column; align-items:center; text-align:center; padding:32px 20px; }
.rm-coming-soon i { font-size:36px; color:var(--cc-stone); margin-bottom:12px; }
.rm-coming-soon h3 { font-family:'Cormorant Garamond',Georgia,serif; font-size:22px; font-weight:300; color:var(--cc-ink); margin-bottom:6px; }
.rm-coming-soon p { font-size:13px; color:var(--cc-taupe); line-height:1.6; }

/* ── RESPONSIVE ── */

/* iPad (768px+) and Desktop (1024px+): modals centered, not bottom-sheet */
@media(min-width:701px) {
  /* Modal: center-aligned dialog instead of bottom sheet */
  .rm-overlay { align-items:center; }
  .rm-sheet {
    border-radius:var(--cc-r-lg) !important;
    max-height:82vh !important;
    max-height:82dvh !important;
    width:calc(100% - 48px);
    max-width:560px;
  }
  .rm-sheet--tall {
    max-height:88vh !important;
    max-height:88dvh !important;
  }
  /* Card list: single column on all screens (matches rooms tab) */
  /* Summary bar wider */
  .rp-summary { margin-bottom:16px; }
  /* Card headers */
  .apt-hdr { padding:16px 18px; }
  #tab-apartments .apt-hdr { padding:18px 18px 16px 14px; }
  .apt-actions { padding:10px 16px; }
  /* 2-col field rows in modals on wider screens */
  .rm-field-row { grid-template-columns:1fr 1fr; }
}

/* Desktop (1024px+): wider modal */
@media(min-width:1024px) {
  .rm-sheet {
    max-width:600px;
  }
}


/* ── HAUSGELD HISTORY ── */
.apt-hg-sec { border-bottom:var(--cc-border); }
.apt-hg-body { padding:10px 14px 0; }
.apt-hg-header { display:flex; align-items:center; gap:8px; margin-bottom:10px; }
.apt-hg-lbl { font-size:9px; font-weight:500; letter-spacing:.11em; text-transform:uppercase; color:var(--cc-taupe); flex:1; }
.apt-hg-verlauf-btn { font-size:10px; color:var(--cc-stone); text-decoration:underline; text-underline-offset:2px; background:none; border:none; cursor:pointer; font-family:inherit; padding:0; -webkit-tap-highlight-color:transparent; }
.apt-hg-add-btn { display:inline-flex; align-items:center; gap:4px; border-radius:var(--cc-r-pill); font-weight:500; font-family:inherit; cursor:pointer; height:24px; padding:0 9px; font-size:10px; border:.5px solid var(--cc-rule); background:none; color:var(--cc-taupe); }
.apt-hg-current { display:flex; align-items:center; gap:8px; padding:7px 10px; background:var(--cc-surface); border-radius:var(--cc-r-sm); margin-bottom:10px; }
.apt-hg-cur-amount { font-size:13px; font-weight:500; color:var(--cc-charcoal); flex:1; }
.apt-hg-cur-since { font-size:10px; color:var(--cc-stone); white-space:nowrap; }
.apt-hg-row { display:flex; flex-direction:column; gap:6px; padding:8px 0; border-bottom:var(--cc-border); }
.apt-hg-row:last-of-type { border-bottom:none; }
.apt-hg-row-top { display:flex; align-items:center; gap:8px; }
.apt-hg-date { font-size:11px; color:var(--cc-taupe); flex:1; }
.apt-hg-amount { font-size:13px; font-weight:500; color:var(--cc-charcoal); }
.apt-hg-amount.past { font-weight:400; color:var(--cc-stone); }
.apt-hg-pills { display:flex; gap:5px; flex-wrap:wrap; padding-left:20px; }
.apt-hg-pill { display:inline-flex; align-items:center; gap:3px; font-size:10px; font-weight:500; padding:2px 8px; border-radius:var(--cc-r-pill); white-space:nowrap; cursor:default; font-family:inherit; border:none; }
.apt-hg-pill.done { background:#EAF3DE; color:#27500A; }
.apt-hg-pill.pending { background:var(--cc-surface); color:var(--cc-stone); border:.5px solid var(--cc-rule); cursor:pointer; -webkit-tap-highlight-color:transparent; }
.apt-hg-pill.pending:active { opacity:.7; }
.apt-hg-pill i { font-size:10px; }
.apt-hg-add-form { display:flex; align-items:center; gap:6px; padding-top:8px; border-top:var(--cc-border); margin-top:4px; flex-wrap:wrap; padding-bottom:10px; }
.apt-hg-add-form input { font-size:12px; padding:5px 8px; border-radius:var(--cc-r-sm); border:.5px solid var(--cc-gold); background:var(--cc-white); color:var(--cc-charcoal); font-family:inherit; outline:none; width:120px; }
.apt-hg-add-form input[type=number], .apt-hg-add-form input[data-cc-num] { width:90px; }
.apt-hg-status-pill { display:inline-flex; align-items:center; gap:3px; font-size:9px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; padding:3px 8px; border-radius:var(--cc-r-pill); background:#FAEEDA; color:#633806; border:.5px solid #EF9F27; }
/* Mieter prefill pill toggle (shared with Casa Castel pattern) */
.ub-mieter-pill { position:relative; width:44px; height:26px; background:var(--cc-ink); border-radius:13px; cursor:pointer; transition:background .25s; flex-shrink:0; }
.ub-mieter-pill[data-state="manual"] { background:var(--cc-rule); }
.ub-mieter-pill__knob { position:absolute; top:3px; left:3px; width:20px; height:20px; background:#ffffff; border-radius:50%; box-shadow:0 1px 4px rgba(0,0,0,0.18); transition:transform .25s cubic-bezier(.32,.72,0,1); }
.ub-mieter-pill[data-state="manual"] .ub-mieter-pill__knob { transform:translateX(18px); }
.rnt-group-hdr { font-size:9px; font-weight:600; letter-spacing:.14em; text-transform:uppercase; color:var(--cc-stone); padding:4px 2px 6px; margin-top:8px; }
.rnt-group-hdr:first-child { margin-top:0; }

/* ── 3.5 FIELD ALIGNMENT ──
   No up/down arrows in number fields (same as Rooms), Zähler delete button
   as tall as its field, Miete content in line with other sections. */
.apt-input[type=number]::-webkit-inner-spin-button,
.apt-input[type=number]::-webkit-outer-spin-button { -webkit-appearance:none; margin:0; }
.apt-input[type=number] { -moz-appearance:textfield; }
[data-zaehler-id] > .apt-field:last-child > button, [data-new-zaehler] > .apt-field:last-child > button { width:38px !important; height:38px !important; border-radius:var(--cc-r-md) !important; }
.apt-section--miete { padding-left:11px; }
/* ── CHOPPED-OFF FIXES — nothing may run past the screen edge ──
   Generator 2-field rows (Mietbeginn / Mietende): both halves may shrink,
   date fields never grow wider than their half. */
.rm-field-row { grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
.rm-field-row > .rm-field { min-width:0; }
.rm-field-row .rm-input, .rm-input[type=date], .rm-input.cc-date { min-width:0; max-width:100%; width:100%; box-sizing:border-box; }
/* Name and PLZ / Ort: one per row (long names / places were cut) */
.apt-field-row { grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
.apt-field-row > .apt-field { min-width:0; }
/* n10: #tab-apartments + !important, or cc-cards.css (two halves, !important) wins */
#tab-apartments .apt-field-row:has(input[data-f="name"]), #tab-apartments .apt-field-row:has(input[data-f="plz_ort"]) { grid-template-columns:minmax(0,1fr) !important; }
/* Zähler: meter number uses the full width, delete button beside it */
#tab-apartments .apt-field-row[data-zaehler-id] { grid-template-columns:minmax(0,1fr) 38px !important; }
.apt-field-row[data-zaehler-id] > .apt-field:last-child { padding-top:0 !important; justify-content:flex-end; }
  `;
  document.head.appendChild(s);
})();


/* ── HELPERS ─────────────────────────────────────────────── */
function aptEsc(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* Resolve active tenant profile for an apartment — checks cache first,
   falls back to a direct Supabase query if tenants tab hasn't loaded yet. */
async function _aptResolveTenantProfile(aptId) {
  // Preloaded tenant records → instant, no database round-trip
  const fromRec = typeof rntProfileFromRecords === 'function' ? rntProfileFromRecords('apt', aptId) : null;
  if (fromRec) return fromRec;
  if (typeof _rntGetProfile === 'function') {
    const cached = _rntGetProfile(aptId);
    if (cached && (cached.firstName || cached.lastName)) {
      return {
        ...cached,
        tenant1: { firstName: cached.firstName, lastName: cached.lastName, email: cached.email, phone: cached.phone, birthday: cached.birthday, address: cached.address },
        tenant2: cached.tenant2 ? { ...cached.tenant2, address: cached.tenant2.address || '' } : null,
        tenant3: cached.tenant3 ? { ...cached.tenant3, address: cached.tenant3.address || '' } : null,
      };
    }
  }
  if (typeof sbL === 'undefined') return {};
  try {
    const { data } = await sbL
      .from('rnt_tenant_records')
      .select('first_name,last_name,email,phone,birthday,address,first_name_2,last_name_2,email_2,phone_2,birthday_2,address_2,first_name_3,last_name_3,email_3,phone_3,birthday_3,address_3')
      .eq('apartment_id', aptId)
      .eq('status', 'active')
      .order('mietbeginn', { ascending: false })
      .limit(1)
      .single();
    if (!data) return {};
    const tenant1 = {
      firstName: data.first_name || '', lastName: data.last_name || '',
      email: data.email || '', phone: data.phone || '',
      birthday: data.birthday || '', address: data.address || '',
    };
    const tenant2 = (data.first_name_2 || data.last_name_2) ? {
      firstName: data.first_name_2 || '', lastName: data.last_name_2 || '',
      email: data.email_2 || '', phone: data.phone_2 || '',
      birthday: data.birthday_2 || '', address: data.address_2 || '',
    } : null;
    const tenant3 = (data.first_name_3 || data.last_name_3) ? {
      firstName: data.first_name_3 || '', lastName: data.last_name_3 || '',
      email: data.email_3 || '', phone: data.phone_3 || '',
      birthday: data.birthday_3 || '', address: data.address_3 || '',
    } : null;
    return { ...tenant1, tenant1, tenant2, tenant3 };
  } catch { return {}; }
}


/* ── KURZZEIT PRICE (Oct 2026) ───────────────────────────────
   Kurzzeit is Pauschal (one amount, no NK-Abrechnung) or Kalt + NK (Vorauszahlung,
   settled yearly) — kurzzeit_pricing. Pauschal is saved as kurzzeit_kaltmiete = Pauschale,
   kurzzeit_nk = 0. Rows from before the type existed (Kaltmiete + Nebenkostenpauschale,
   never settled) read as one Pauschale = the sum. No Kurzzeit price → the generator
   starts from the Mietvertrag rent as one Pauschale ("set" stays false: card shows Not set). */
const _aptR2 = v => Math.round((Number(v) || 0) * 100) / 100;
function _aptKz(p) {
  p = p || {};
  const k = Number(p.kurzzeit_kaltmiete) || 0, n = Number(p.kurzzeit_nk) || 0;
  if (!(k || n)) { const t = _aptR2((Number(p.kaltmiete) || 0) + (Number(p.nk_pauschale) || 0)); return { mode: 'pauschal', kalt: t, nk: 0, total: t, set: false }; }
  if (p.kurzzeit_pricing === 'kalt_nk') return { mode: 'kalt_nk', kalt: k, nk: n, total: _aptR2(k + n), set: true };
  return { mode: 'pauschal', kalt: _aptR2(k + n), nk: 0, total: _aptR2(k + n), set: true };
}
/* Pauschal: "davon NK" = the part above the normal cold rent (the card's Mietvertrag Kaltmiete), min. 0 */
function _aptKzNkIncl(p, total) {
  const K = Number((p || {}).kaltmiete) || 0;
  return K > 0 ? Math.max(0, _aptR2((Number(total) || 0) - K)) : 0;
}

/* ── KAUTION (shared rule in kaution.js) ─────────────────────
   Base is always the cold rent: Kalt + NK → Kaltmiete · Pauschal → Pauschale − davon NK
   (the generator's own "davon NK" when it is open, else from the card's Kaltmiete). */
function _aptKzKautionOpts(p, start = null, end = null, manual = null) {
  p = p || {};
  const kz = _aptKz(p);
  if (kz.mode === 'kalt_nk') return { contract: 'kurzzeit', mode: 'kalt_nk', kalt: kz.kalt, nk: kz.nk, rec: p, start, end, manual };
  const inc  = p._kzNkIncl != null ? Math.min(Number(p._kzNkIncl) || 0, kz.total) : _aptKzNkIncl(p, kz.total);
  const cold = Math.max(0, _aptR2(kz.total - inc));
  return { contract: 'kurzzeit', mode: inc > 0 ? 'kalt_nk' : 'pauschal', kalt: cold, nk: inc, rec: p, start, end, manual };
}

/* Kurzzeit generator: Kaution follows the dates until you type your own value */
function _aptKzUpdateKaution() {
  const apt = _aptContractApt(appApartments.find(a => a.id === _aptContractId));
  if (!apt) return;
  const start = document.getElementById('apt-cm-start')?.value;
  const end   = document.getElementById('apt-cm-end')?.value;
  const k     = ccKaution(_aptKzKautionOpts(apt.pricing, start, end));
  const inp   = document.getElementById('apt-cm-kaution');
  if (inp && inp.hasAttribute('data-auto')) inp.value = k.amount;
  const ruleEl = document.getElementById('apt-cm-kaution-rule');
  if (ruleEl) ruleEl.textContent = k.rule;
}

/* Gewerbe generator: Kaution follows the Kaltmiete field until you type your own value */
function _aptGwUpdateKaution() {
  const inp = document.getElementById('apt-gw-kaution');
  if (!inp || !inp.hasAttribute('data-auto')) return;
  const apt  = appApartments.find(a => a.id === _aptContractId);
  const kalt = parseFloat(document.getElementById('apt-gw-kalt')?.value) || 0;
  inp.value = ccKaution({ contract: 'gewerbe', kalt, rec: apt?.pricing }).amount || '';
}

/* ── SHARED: Tenant block with prefill toggle (N=1,2,3) ──────────
   prefix: 'mv' | 'gw' | 'cm' — distinguishes modal field IDs
   n: 1, 2, or 3
   profile: {firstName,lastName,email,phone,birthday,address} or null
   required: whether this is the mandatory first tenant (no remove button) */
function _aptTenantBlockHTML(prefix, n, profile, { required = false, aptName = '' } = {}) {
  let tName  = profile ? [profile.firstName, profile.lastName].filter(Boolean).join(' ') : '';
  let tEmail = profile?.email   || '';
  let tAdr   = profile?.address || '';
  let tDob   = profile?.birthday || '';
  if (tDob && tDob.includes('-') && tDob.length === 10) {
    const [_y,_m,_d] = tDob.split('-');
    tDob = `${_d}.${_m}.${_y}`;
  }
  const pillId   = `apt-${prefix}${n}-pill`;
  const manualId = `apt-${prefix}${n}-manuallbl`;
  const label    = n === 1 ? `${aptEsc(aptName)} Mieter` : `Mieter ${n}`;

  const removeBtn = required ? '' : `<button type="button" onclick="_aptRemoveTenantBlock('${prefix}',${n})" style="font-size:11px;color:var(--cc-stone);background:none;border:none;cursor:pointer;font-family:inherit;text-transform:none;letter-spacing:0;margin-left:auto;">Entfernen</button>`;

  const inner = `
    <div class="rm-fields-title" style="display:flex;align-items:center;gap:10px;${n>1?'margin-top:6px;':''}">
      <span>${n === 1 ? 'Mieterdaten' : `Mieterdaten — Mieter ${n}`}</span>
      ${removeBtn}
    </div>
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
      <span style="font-size:11px;color:var(--cc-taupe);font-weight:400;">${label}</span>
      <div class="ub-mieter-pill" id="${pillId}"
        data-state="${profile ? 'room' : 'manual'}"
        data-prefix="${prefix}" data-n="${n}"
        data-tenant-name="${aptEsc(tName)}"
        data-tenant-email="${aptEsc(tEmail)}"
        data-tenant-adr="${aptEsc(tAdr)}"
        data-tenant-dob="${aptEsc(tDob)}"
        data-tenant-tel="${aptEsc(profile?.phone||'')}"
        onclick="_toggleAptTenantPill('${prefix}',${n})">
        <div class="ub-mieter-pill__knob"></div>
      </div>
      <span style="font-size:11px;color:var(--cc-stone);" id="${manualId}">Manuell</span>
    </div>
    <div class="rm-field"><label>Name</label><input class="rm-input" id="apt-${prefix}-name${n>1?n:''}" value="${aptEsc(tName)}" placeholder="Vor- und Nachname…"/></div>
    <div class="rm-field"><label>Adresse</label><input class="rm-input" id="apt-${prefix}-adr${n>1?n:''}" value="${aptEsc(tAdr)}" placeholder="Aktuelle Adresse…"/></div>
    <div class="rm-field"><label>Geburtsdatum</label><input class="rm-input" id="apt-${prefix}-dob${n>1?n:''}" value="${aptEsc(tDob)}" placeholder="TT.MM.JJJJ" oninput="_autoFormatGermanDate(event)"/></div>
    <div class="rm-field"><label>E-Mail</label><input class="rm-input" id="apt-${prefix}-email${n>1?n:''}" type="email" value="${aptEsc(tEmail)}" placeholder="mieter@beispiel.de"/></div>
    <div class="rm-field"><label>Telefon <span style="font-size:9px;color:var(--cc-stone);text-transform:none;letter-spacing:0;">(optional)</span></label><input class="rm-input" id="apt-${prefix}-tel${n>1?n:''}" type="tel" value="${aptEsc(profile?.phone||'')}" placeholder="+49 …"/></div>`;

  if (n === 1) return inner;
  return `<div id="apt-${prefix}${n}-wrap" style="display:${profile ? '' : 'none'};">${inner}</div>`;
}

function _aptAddTenantBtnHTML(prefix, tenant2, tenant3) {
  const allFull = !!(tenant2 && tenant3);
  return `
    <button type="button" id="apt-${prefix}-addbtn" onclick="_aptAddTenantBlock('${prefix}')"
      style="font-size:11px;padding:6px 12px;border-radius:6px;border:.5px solid var(--cc-rule);background:none;color:var(--cc-taupe);cursor:pointer;font-family:inherit;display:${allFull ? 'none' : 'flex'};align-items:center;gap:6px;margin-top:4px;margin-bottom:10px;">
      <i class="ti ti-plus" style="font-size:13px;"></i> Mieter hinzuf\u00fcgen
    </button>`;
}

function _toggleAptTenantPill(prefix, n) {
  const pill      = document.getElementById(`apt-${prefix}${n}-pill`);
  const manualLbl = document.getElementById(`apt-${prefix}${n}-manuallbl`);
  if (!pill) return;
  const sfx = n > 1 ? n : '';
  const nameEl  = document.getElementById(`apt-${prefix}-name${sfx}`);
  const adrEl   = document.getElementById(`apt-${prefix}-adr${sfx}`);
  const dobEl   = document.getElementById(`apt-${prefix}-dob${sfx}`);
  const emailEl = document.getElementById(`apt-${prefix}-email${sfx}`);
  const telEl   = document.getElementById(`apt-${prefix}-tel${sfx}`);
  const isRoom = pill.dataset.state === 'room';
  if (isRoom) {
    pill.dataset.state = 'manual';
    if (nameEl)  nameEl.value  = '';
    if (adrEl)   adrEl.value   = '';
    if (dobEl)   dobEl.value   = '';
    if (emailEl) emailEl.value = '';
    if (telEl)   telEl.value   = '';
    nameEl?.focus();
    if (manualLbl) manualLbl.style.color = 'var(--cc-charcoal)';
  } else {
    pill.dataset.state = 'room';
    if (nameEl)  nameEl.value  = pill.dataset.tenantName  || '';
    if (adrEl)   adrEl.value   = pill.dataset.tenantAdr   || '';
    if (dobEl)   dobEl.value   = pill.dataset.tenantDob   || '';
    if (emailEl) emailEl.value = pill.dataset.tenantEmail || '';
    if (telEl)   telEl.value   = pill.dataset.tenantTel   || '';
    if (manualLbl) manualLbl.style.color = 'var(--cc-stone)';
  }
}

function _aptAddTenantBlock(prefix) {
  const wrap2 = document.getElementById(`apt-${prefix}2-wrap`);
  const wrap3 = document.getElementById(`apt-${prefix}3-wrap`);
  const addBtn = document.getElementById(`apt-${prefix}-addbtn`);
  if (wrap2 && wrap2.style.display === 'none') {
    wrap2.style.display = '';
    document.getElementById(`apt-${prefix}-name2`)?.focus();
  } else if (wrap3 && wrap3.style.display === 'none') {
    wrap3.style.display = '';
    document.getElementById(`apt-${prefix}-name3`)?.focus();
  }
  if (wrap3 && wrap3.style.display !== 'none' && addBtn) addBtn.style.display = 'none';
}

function _aptRemoveTenantBlock(prefix, n) {
  const wrap = document.getElementById(`apt-${prefix}${n}-wrap`);
  if (!wrap) return;
  wrap.style.display = 'none';
  wrap.querySelectorAll('input').forEach(inp => inp.value = '');
  const pill = document.getElementById(`apt-${prefix}${n}-pill`);
  if (pill) pill.dataset.state = 'manual';
  const addBtn = document.getElementById(`apt-${prefix}-addbtn`);
  if (addBtn) addBtn.style.display = '';
}

function _aptReadTenantBlock(prefix, n) {
  const wrap = n > 1 ? document.getElementById(`apt-${prefix}${n}-wrap`) : null;
  if (n > 1 && (!wrap || wrap.style.display === 'none')) {
    return { name: '', adr: '', dob: '', email: '', tel: '' };
  }
  const sfx = n > 1 ? n : '';
  return {
    name:  document.getElementById(`apt-${prefix}-name${sfx}`)?.value.trim()  || '',
    adr:   document.getElementById(`apt-${prefix}-adr${sfx}`)?.value.trim()   || '',
    dob:   document.getElementById(`apt-${prefix}-dob${sfx}`)?.value.trim()   || '',
    email: document.getElementById(`apt-${prefix}-email${sfx}`)?.value.trim() || '',
    tel:   document.getElementById(`apt-${prefix}-tel${sfx}`)?.value.trim()   || '',
  };
}


/* Auto-insert dots while typing a German date: 13011992 → 13.01.1992
   Shared by apartments and parking tabs (apartments loads first). */
function _autoFormatGermanDate(e) {
  const input  = e.target;
  const digits = input.value.replace(/\D/g, '').slice(0, 8);
  let out = digits;
  if (digits.length > 4) out = digits.slice(0,2) + '.' + digits.slice(2,4) + '.' + digits.slice(4);
  else if (digits.length > 2) out = digits.slice(0,2) + '.' + digits.slice(2);
  if (input.value !== out) {
    input.value = out;
    try { input.setSelectionRange(out.length, out.length); } catch(_) {}
  }
}
function aptFmtEUR(n) {
  const num = Number(n);
  if (!num && num !== 0) return '—';
  return num.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

function aptFmtEURCompact(n) {
  const num = Number(n);
  if (!num && num !== 0) return '—';
  return num.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';   // 1.200,00 €
}


/* ── DATA STORE ──────────────────────────────────────────── */
let appApartments = [];     // array of apartment objects (joined from all tables)
let _aptSbClient  = null;   // set below after Supabase is confirmed
let _aptHausgeld  = {};     // apt_id → [{id, apt_id, effective_date, amount, weg_notified, notified_date, hv_adjusted, adjusted_date}]
let _aptLoadedOk  = false;  // "No apartments yet" only after a load that worked (not after a failed one)


/* ── LOAD ────────────────────────────────────────────────── */
async function loadApartments() {
  _aptSbClient = typeof sbL !== 'undefined' ? sbL : null;
  if (!_aptSbClient) { console.warn('[apartments] No Supabase client'); _renderAptList(); return; }

  // B18: tenant rents load at the same time → cards drawn ONCE with the real rent
  const _warm = typeof rntWarmTenants === 'function' ? rntWarmTenants() : null;

  let ok = true;
  const _tick0 = _aptOrderTick;   // a drag after this load was sent keeps its order (the load may answer late)
  try {
    const res = await Promise.all([
      _aptSbClient.from('rentals_apartments').select('*').order('sort_order'),
      _aptSbClient.from('rentals_pricing').select('*'),
      _aptSbClient.from('rentals_verwaltung').select('*'),
      _aptSbClient.from('rentals_zaehler').select('*').order('sort_order'),
      _aptSbClient.from('rentals_schlussel').select('*'),
      _aptSbClient.from('rentals_inventar').select('*').order('sort_order'),
      _aptSbClient.from('rentals_hausgeld_history').select('*').order('effective_date', { ascending: false }),
    ]);
    // A query that failed (weak signal) → keep what is on screen: never an empty list or empty prices
    const bad = res.find(r => r && r.error);
    if (bad) throw bad.error;
    const [
      { data: apts },
      { data: pricing },
      { data: verwaltung },
      { data: zaehler },
      { data: schlussel },
      { data: inventar },
      { data: hausgeld },
    ] = res;

    // Join all tables by apartment_id
    appApartments = (apts || []).map(a => ({
      ...a,
      pricing:    (pricing    || []).find(p => p.apartment_id === a.id) || {},
      verwaltung: (verwaltung || []).find(v => v.apartment_id === a.id) || {},
      zaehler:    (zaehler    || []).filter(z => z.apartment_id === a.id),
      schlussel:  (schlussel  || []).find(s => s.apartment_id === a.id) || {},
      inventar:   (inventar   || []).filter(i => i.apartment_id === a.id),
    }));
    _aptOrderKeep(_tick0);   // a drag being saved right now, or made while this load was on its way, keeps its order

    // Build hausgeld store keyed by apt_id, already DESC from DB
    _aptHausgeld = {};
    (hausgeld || []).forEach(e => {
      if (!_aptHausgeld[e.apt_id]) _aptHausgeld[e.apt_id] = [];
      _aptHausgeld[e.apt_id].push(e);
    });
    _aptLoadedOk = true;
  } catch(e) {
    ok = false;
    console.error('[apartments] Load failed:', e);
  }

  if (_warm) await Promise.race([Promise.resolve(_warm).catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
  _aptRenderIfChanged();
  _aptInitSortable();
  if (ok) _aptRestoreContractDraft();   // after a load that worked (a failed one keeps the draft for the next)
  return ok;   // false → the tab loads again on its next visit (_rtLoad)
}


/* ── RENDER LIST ─────────────────────────────────────────── */
/* SOLL of one apartment = the asking rent of its current contract type (like Casa Castel Rooms):
   someone on Kurzzeit → the Kurzzeit price (if set), otherwise Mietvertrag / Gewerbe — vacant ones too. */
function _aptSoll(a) {
  const p = a.pricing || {};
  const kalt = Number(p.kaltmiete) || 0, nk = Number(p.nk_pauschale) || 0;
  const rec  = typeof rntCurrentRecOf === 'function' ? rntCurrentRecOf('apt', a.id) : null;
  const type = rec && typeof rntContractType === 'function' ? rntContractType(rec) : null;
  if (a.zimmer_type !== 'Gewerbefläche' && type === 'kurzzeit' && _aptKz(p).set) {
    const kz = _aptKz(p);   // Pauschal counts fully as rent (NK 0), like Controlling
    return { kalt: kz.mode === 'pauschal' ? kz.total : kz.kalt, nk: kz.mode === 'pauschal' ? 0 : kz.nk, kaution: ccKaution(_aptKzKautionOpts(p)).amount || 0 };
  }
  return { kalt, nk, kaution: ccKaution({ contract: 'mietvertrag', mode: 'kalt_nk', kalt, nk, rec: p }).amount || 0 };
}
function _updateAptSummary() {
  const bar = document.getElementById('aptSummary');
  if (!bar) return;
  if (!appApartments.length) { bar.style.display = 'none'; return; }
  let kalt = 0, nk = 0, kau = 0, occupied = 0;
  appApartments.forEach(a => {
    if (!a.vacant) occupied++;
    const s = _aptSoll(a);
    kalt += s.kalt; nk += s.nk; kau += s.kaution;
  });
  bar.innerHTML = `<div class="cc-sum2__meta"><b>Soll</b><span>${occupied} / ${appApartments.length} belegt</span></div>
    <div class="cc-sum2__vals"><span><i>Kalt</i>${aptFmtEURCompact(kalt)}</span><span><i>NK</i>${aptFmtEURCompact(nk)}</span><span><i>Kaution</i>${aptFmtEURCompact(kau)}</span></div>`;
  bar.style.display = 'flex';
}

function _renderAptList() {
  const list = document.getElementById('aptList');
  if (!list) return;
  if (!appApartments.length) {
    list.innerHTML = _aptLoadedOk ? `<p style="font-size:13px;color:var(--cc-stone);font-style:italic;padding:20px 0">No apartments yet. Add your first apartment.</p>` : '';
    _updateAptSummary();
    return;
  }
  const wohnungen  = appApartments.filter(a => a.zimmer_type !== 'Gewerbefläche');
  const gewerbe    = appApartments.filter(a => a.zimmer_type === 'Gewerbefläche');
  const bothExist  = wohnungen.length && gewerbe.length;
  let html = '';
  if (wohnungen.length) {                                          // no "Wohnungen" label: the title says it
    html += wohnungen.map(a => _aptCardHTML(a)).join('');
  }
  if (gewerbe.length) {
    if (bothExist) html += `<div class="rnt-group-hdr" style="margin-top:16px;">Gewerbeflächen</div>`;
    html += gewerbe.map(a => _aptCardHTML(a)).join('');
  }
  const _open = new Set([...list.querySelectorAll('.apt-card.apt--open')].map(c => c.dataset.id));
  _aptCardCache = {};
  appApartments.forEach(a => { _aptCardCache[a.id] = _aptCardHTML(a); });
  // B26: sections open in edit mode (any apartment) and open Hausgeld add forms keep what was typed
  const _keep = typeof ccKeepForms === 'function' ? ccKeepForms(list, '.apt-edit-active[id]') : [];
  const _hg = [...list.querySelectorAll('.apt-hg-add-form')].map(f => ({ f, id: (f.closest('.apt-card') || {}).dataset?.id }));
  list.innerHTML = html;
  if (_keep.length) ccPutForms(list, _keep);
  _hg.forEach(x => { const c = x.id && list.querySelector(`.apt-card[data-id="${x.id}"]`); if (c) _aptPutHgForm(c, x.id, x.f, _keep); });
  _open.forEach(id => list.querySelector(`.apt-card[data-id="${id}"]`)?.classList.add('apt--open'));   // open cards stay open
  _updateAptSummary();
}

/* After a (background) load: repaint only if the data really changed and you
   are not in the middle of editing here — otherwise the screen stays as it is. */
let _aptRenderedSig = null;
function _aptRenderIfChanged() {
  const sig  = ccStableJSON([appApartments, _aptHausgeld]);
  const list = document.getElementById('aptList');
  const shown = !!(list && list.querySelector('.apt-card'));
  if (shown && sig === _aptRenderedSig) return;
  if (shown && typeof _rtBusy === 'function' && _rtBusy('apartments')) return;
  if (shown && _aptPatchCards(list)) { _aptRenderedSig = sig; return; }   // no full redraw → no glitch
  _renderAptList();
  _aptRenderedSig = sig;
}

/* B18: refresh from the Tenants side — only changed cards are redrawn */
function _aptRefreshCards() {
  const list = document.getElementById('aptList');
  if (!list || !list.querySelector('.apt-card')) return;
  if (typeof _rtBusy === 'function' && _rtBusy('apartments')) return;
  if (!_aptPatchCards(list)) _renderAptList();
  _aptRenderedSig = ccStableJSON([appApartments, _aptHausgeld]);
}

/* Each card's HTML as last drawn (id → html) */
let _aptCardCache = {};

/* Same cards in the same order → redraw only the cards whose content changed.
   Returns false when cards were added / removed / moved (then a full redraw). */
function _aptPatchCards(list) {
  const isGw  = a => a.zimmer_type === 'Gewerbefläche';
  const order = [...appApartments.filter(a => !isGw(a)), ...appApartments.filter(isGw)];
  const cards = [...list.querySelectorAll('.apt-card[data-id]')];
  if (cards.length !== order.length) return false;
  if (!cards.every((c, i) => String(c.dataset.id) === String(order[i].id))) return false;
  const bothExist = order.some(isGw) && order.some(a => !isGw(a));
  if (list.querySelectorAll('.rnt-group-hdr').length !== (bothExist ? 1 : 0)) return false;   // only "Gewerbeflächen"
  let changed = 0;
  order.forEach((a, i) => {
    const html = _aptCardHTML(a);
    if (_aptCardCache[a.id] === html) return;          // looks the same → leave it alone
    ccSwapCard(cards[i], html, 'apt--open');
    _aptCardCache[a.id] = html;
    changed++;
  });
  if (changed) _aptInitSortable();
  _updateAptSummary();
  return true;
}


/* ── CARD HTML ───────────────────────────────────────────── */
function _aptCardHTML(a) {
  const p  = a.pricing    || {};
  const v  = a.verwaltung || {};
  const sk = a.schlussel  || {};
  const zaehler  = a.zaehler  || [];
  const inventar = a.inventar || [];
  const vacant   = a.vacant;

  // Header rent line
  const kalt = Number(p.kaltmiete) || 0;
  const nk   = Number(p.nk_pauschale) || 0;
  const warm = kalt + nk;
  // Occupied: the tenant's real rent · vacant: the asking rent (labelled)
  const _cur = typeof rntCurrentRentOf === 'function' ? rntCurrentRentOf('apt', a.id) : null;
  const rentHTML = _cur
    ? _cur.mode === 'pauschal'
      ? `<strong>${aptFmtEURCompact(_cur.total)}</strong> pauschal`   // n9: as the Tenants card (no Kalt + 0 € NK)
      : `<strong>${aptFmtEURCompact(_cur.total)}</strong> warm · ${aptFmtEURCompact(_cur.kalt)} + ${aptFmtEURCompact(_cur.nk)} NK`
    : (kalt || nk)
      ? `Asking rent <strong>${aptFmtEURCompact(warm)}</strong> warm`
      : `<span class="apt-hdr__rent--vacant">No asking rent set</span>`;

  // Kaution
  const _kMv = ccKaution({ contract: 'mietvertrag', mode: 'kalt_nk', kalt, nk, rec: p });
  const kautionAmt = _kMv.amount;

  // Kurzzeit
  const kzP    = _aptKz(p);
  const _kzO = _aptKzKautionOpts(p);
  const _kKz = ccKaution(_kzO);
  const kzKaution = _kKz.amount;

  // Zähler grouped by type category
  const meterGroups = _groupZaehler(zaehler);

  // Inventar count
  const invCount = inventar.length;

  return `
<div class="apt-card${vacant ? '' : ''}" data-id="${a.id}" data-name="${aptEsc(a.name)}">

  <!-- HEADER -->
  <div class="apt-hdr" onclick="if(!event.target.closest('.apt-drag'))_aptToggle(this.closest('.apt-card'))">
    <i class="ti ti-grip-vertical apt-drag"></i>
    <div class="apt-hdr__info">
      <div class="apt-hdr__namerow">
        <span class="apt-hdr__name">${aptEsc(a.name)}</span>
        <span class="apt-status-badge ${vacant ? 'apt-status--vacant' : 'apt-status--occupied'}">
          ${vacant ? 'Vacant' : 'Occupied'}
        </span>
      </div>
      ${a.adresse || a.wohnungsnummer ? `<div class="apt-hdr__addr">${aptEsc([a.adresse, a.wohnungsnummer].filter(Boolean).join(' \u00b7 '))}</div>` : ''}
      <div class="apt-hdr__who">
        ${a.zimmer_type ? `<span class="apt-tag ${a.zimmer_type === 'Gewerbefläche' ? 'apt-tag--gew' : 'apt-tag--apt'}">${aptEsc(a.zimmer_type)}</span>` : ''}
        <span class="apt-hdr__rent">${rentHTML}</span>
      </div>
      <div id="apt-hg-hdr-${a.id}">${_aptHGHeaderPill(a.id)}</div>
    </div>
    <i class="ti ti-chevron-right apt-chevron"></i>
  </div>

  <!-- BODY -->
  <div class="apt-body">

    <!-- occupied / vacant is automatic (tenant move-in / move-out) -->

    <!-- 1. IDENTITY -->
    <div class="apt-section" id="apt-identity-${a.id}">
      <div class="apt-stitle">Property</div>
      <!-- READ -->
      <div class="apt-sec-read">
        <div class="apt-row"><span class="apt-row__k">Name</span><span class="apt-row__v">${aptEsc(a.name)}</span></div>
        <div class="apt-row"><span class="apt-row__k">Adresse</span><span class="apt-row__v">${aptEsc(a.adresse || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">Wohnungsnummer</span><span class="apt-row__v">${aptEsc(a.wohnungsnummer || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">PLZ / Ort</span><span class="apt-row__v">${aptEsc(a.plz_ort || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">Gerichtsstand</span><span class="apt-row__v">${aptEsc(a.gerichtsstand || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">Unterzeichnung</span><span class="apt-row__v">${aptEsc(a.unterschrift_ort || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">Heizungsart</span><span class="apt-row__v">${aptEsc(a.heizungsart || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">Rooms</span><span class="apt-row__v">${aptEsc(a.zimmer_type || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">Floor</span><span class="apt-row__v">${aptEsc(a.floor || '—')}</span></div>
        <div class="apt-row"><span class="apt-row__k">Size</span><span class="apt-row__v">${a.flaeche_m2 ? ccM2(a.flaeche_m2) + ' m²' : '—'}</span></div>
        <div class="apt-row"><span class="apt-row__k">Energieklasse</span><span class="apt-row__v">${aptEsc(a.energieklasse || '—')}</span></div>
        <div class="apt-section-edit">
          <button class="apt-sec-edit-btn" onclick="_aptEnterSection('identity','${a.id}')">
            <i class="ti ti-pencil" style="font-size:10px"></i> Edit
          </button>
        </div>
      </div>
      <!-- EDIT (hidden) -->
      <div class="apt-sec-edit" style="display:none">
        <div class="apt-field-row">
          <div class="apt-field"><div class="apt-field__label">Name</div><input class="apt-input" data-f="name" value="${aptEsc(a.name)}"/></div>
          <div class="apt-field"><div class="apt-field__label">Floor</div><input class="apt-input" data-f="floor" value="${aptEsc(a.floor||'')}"/></div>
        </div>
        <div class="apt-field"><div class="apt-field__label">Adresse</div><input class="apt-input" data-f="adresse" value="${aptEsc(a.adresse||'')}"/></div>
        <div class="apt-field"><div class="apt-field__label">Wohnungsnummer</div><input class="apt-input" data-f="wohnungsnummer" value="${aptEsc(a.wohnungsnummer||'')}" placeholder="z. B. WHG 03"/></div>
        <div class="apt-field-row">
          <div class="apt-field"><div class="apt-field__label">PLZ / Ort</div><input class="apt-input" data-f="plz_ort" value="${aptEsc(a.plz_ort||'')}" placeholder="55246 Mainz-Kostheim"/></div>
          <div class="apt-field"><div class="apt-field__label">Gerichtsstand</div><input class="apt-input" data-f="gerichtsstand" value="${aptEsc(a.gerichtsstand||'')}" placeholder="z.B. Wiesbaden"/></div>
        </div>
        <div class="apt-field"><div class="apt-field__label">Unterzeichnungsort</div><input class="apt-input" data-f="unterschrift_ort" value="${aptEsc(a.unterschrift_ort||'')}" placeholder="z.B. Wiesbaden"/></div>
        <div class="apt-field-row">
          <div class="apt-field"><div class="apt-field__label">Size m²</div><input class="apt-input" type="number" data-cc-num="auto" data-f="flaeche_m2" value="${a.flaeche_m2||''}"/></div>
          <div class="apt-field"><div class="apt-field__label">Rooms</div>
            <select class="apt-input" data-f="zimmer_type">
              ${['1 Zimmer','2 Zimmer','3 Zimmer','4 Zimmer','Gewerbefläche'].map(t =>
                `<option ${a.zimmer_type===t?'selected':''}>${t}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="apt-field"><div class="apt-field__label">Heizungsart</div>
          <select class="apt-input" data-f="heizungsart">
            ${['Zentralheizung','Fernwärme','Etagenheizung'].map(t =>
              `<option ${a.heizungsart===t?'selected':''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="apt-field-row">
          <div class="apt-field"><div class="apt-field__label">Energieklasse</div><input class="apt-input" data-f="energieklasse" value="${aptEsc(a.energieklasse||'')}" placeholder="z.B. C"/></div>
          <div class="apt-field"><div class="apt-field__label">Endenergiebedarf</div><input class="apt-input" data-f="endenergiebedarf" value="${aptEsc(a.endenergiebedarf||'')}" placeholder="kWh/m²·a"/></div>
        </div>
        <div class="apt-field"><div class="apt-field__label">Energieausweisart</div><input class="apt-input" data-f="energieausweisart" value="${aptEsc(a.energieausweisart||'')}" placeholder="Bedarfsausweis / Verbrauchsausweis"/></div>
        <div class="apt-save-row">
          <button class="apt-btn--cancel" onclick="_aptCancelSection('identity','${a.id}')">Cancel</button>
          <button class="apt-btn--save cc-save" onclick="_aptSaveIdentity('${a.id}')">Save</button>
        </div>
      </div>
    </div>

    <!-- 2. MIETE -->
    <div class="apt-section--miete" id="apt-miete-${a.id}">
      <div class="apt-stitle">Asking rent</div>
      <!-- READ -->
      <div class="apt-sec-read">
        ${_aptAskBlocksHTML(a, [
          a.zimmer_type !== 'Gewerbefläche'
            ? { title: 'Kurzzeit', bar: 'kurzzeit', set: kzP.set, pausch: kzP.mode === 'pauschal', total: kzP.total, kalt: kzP.kalt, nk: kzP.nk, kaution: kzKaution,
                note: _kKz.source === 'override' ? 'Individuell' : (_kzO.mode === 'pauschal' ? '1× Pauschale' : '1× Kalt') + ' · from 3 months 3×', go: 'kurzzeit', btn: 'Kurzzeitmiete' } : null,
          { title: a.zimmer_type === 'Gewerbefläche' ? 'Gewerbe' : 'Mietvertrag', bar: a.zimmer_type === 'Gewerbefläche' ? 'gewerbe' : 'mietvertrag',
            set: !!(kalt || nk), kalt, nk, kaution: kautionAmt,
            note: _kMv.source === 'override' ? 'Individuell' : '3× Kalt', go: 'mietvertrag',
            btn: a.zimmer_type === 'Gewerbefläche' ? 'Gewerbemietvertrag' : 'Mietvertrag' },
        ])}
        <div class="apt-section-edit">
          <button class="apt-sec-edit-btn" onclick="_aptEnterSection('miete','${a.id}')">
            <i class="ti ti-pencil" style="font-size:10px"></i> Edit
          </button>
        </div>
      </div>
      <!-- EDIT -->
      <div class="apt-sec-edit" style="display:none">
        <div class="apt-stitle" style="margin-top:2px">Mietvertrag</div>
        <div class="apt-field-row">
          <div class="apt-field"><div class="apt-field__label">Kaltmiete (€)</div><input class="apt-input" type="number" data-cc-num="2" data-f="kaltmiete" value="${p.kaltmiete ?? ''}"/></div>
          <div class="apt-field"><div class="apt-field__label">Nebenkosten (€)</div><input class="apt-input" type="number" data-cc-num="2" data-f="nk_pauschale" value="${p.nk_pauschale ?? ''}"/></div>
        </div>
        <div class="apt-toggle-row">
          <span class="apt-tlabel">Individuelle Kaution</span>
          <label class="cc-sw"><input type="checkbox" data-f="kaution_override" ${p.kaution_override?'checked':''} onchange="_aptToggleKautionOverride(this)"/><span class="cc-sw__t"></span></label>
        </div>
        <div data-kautionfield style="${p.kaution_override?'':'display:none'}">
          <div class="apt-field"><div class="apt-field__label">Kaution (€)</div><input class="apt-input" type="number" data-cc-num="2" data-f="kaution_default" value="${p.kaution_default ?? ''}"/></div>
        </div>
        ${a.zimmer_type !== 'Gewerbefläche' ? `
        <div class="apt-stitle" style="margin-top:10px">Kurzzeit</div>
        <div class="cc-seg apt-kz-seg" role="radiogroup" aria-label="Kurzzeit" data-kzmode="${kzP.mode}">
          <button type="button" class="cc-seg__opt${kzP.mode === 'pauschal' ? ' is-on' : ''}" role="radio" onclick="_aptKzMode(this,'pauschal')">Pauschal</button>
          <button type="button" class="cc-seg__opt${kzP.mode === 'kalt_nk' ? ' is-on' : ''}" role="radio" onclick="_aptKzMode(this,'kalt_nk')">Kalt + NK</button>
        </div>
        <div class="apt-field-row" data-kzgroup="pauschal"${kzP.mode === 'pauschal' ? '' : ' style="display:none !important"'}>
          <div class="apt-field"><div class="apt-field__label">Pauschalmiete (€)</div><input class="apt-input" type="number" data-cc-num="2" data-kz="pauschale" value="${kzP.set && kzP.mode === 'pauschal' ? kzP.total : ''}"/></div>
          <div class="apt-field"><div class="apt-field__label">&nbsp;</div><div class="apt-kz-hint">no NK-Abrechnung · price can change per contract</div></div>
        </div>
        <div class="apt-field-row" data-kzgroup="kalt_nk"${kzP.mode === 'kalt_nk' ? '' : ' style="display:none !important"'}>
          <div class="apt-field"><div class="apt-field__label">Kaltmiete (€)</div><input class="apt-input" type="number" data-cc-num="2" data-kz="kalt" value="${kzP.set && kzP.mode === 'kalt_nk' ? kzP.kalt : ''}"/></div>
          <div class="apt-field"><div class="apt-field__label">NK-Vorauszahlung (€)</div><input class="apt-input" type="number" data-cc-num="2" data-kz="nk" value="${kzP.set && kzP.mode === 'kalt_nk' ? kzP.nk : ''}"/></div>
        </div>` : ''}
        <div class="apt-save-row">
          <button class="apt-btn--cancel" onclick="_aptCancelSection('miete','${a.id}')">Cancel</button>
          <button class="apt-btn--save cc-save" onclick="_aptSaveMiete('${a.id}')">Save</button>
        </div>
      </div>
    </div>

    <!-- 3. VERWALTUNG -->
    <div class="apt-section" id="apt-verwaltung-${a.id}">
      <div class="apt-stitle">Costs & Hausverwaltung</div>
      <!-- READ -->
      <div class="apt-sec-read">
        ${v.hausverwaltung ? `<div class="apt-row"><span class="apt-row__k">Hausverwaltung</span><span class="apt-row__v">${aptEsc(v.hausverwaltung)}</span></div>` : ''}
        ${v.hv_email ? `<div class="apt-row"><span class="apt-row__k">E-Mail</span><span class="apt-row__v"><a class="apt-hv-link" href="mailto:${aptEsc(v.hv_email)}">${aptEsc(v.hv_email)}</a></span></div>` : ''}
        ${v.hv_telefon ? `<div class="apt-row"><span class="apt-row__k">Telefon</span><span class="apt-row__v">${aptEsc(v.hv_telefon)}</span></div>` : ''}
        ${v.grundsteuer_mtl ? `<div class="apt-row"><span class="apt-row__k">Grundsteuer</span><span class="apt-row__v">${aptFmtEURCompact(v.grundsteuer_mtl)} / Quartal</span></div>` : ''}
        ${v.strom_provider ? `<div class="apt-row"><span class="apt-row__k">Strom Provider</span><span class="apt-row__v">${aptEsc(v.strom_provider)}</span></div>` : ''}
        ${!v.hausverwaltung && !v.hv_email && !v.hv_telefon && !v.grundsteuer_mtl && !v.strom_provider ? `<div class="apt-row"><span class="apt-row__v apt-row__v--muted">—</span></div>` : ''}
        <div class="apt-section-edit">
          <button class="apt-sec-edit-btn" onclick="_aptEnterSection('verwaltung','${a.id}')">
            <i class="ti ti-pencil" style="font-size:10px"></i> Edit
          </button>
        </div>
      </div>
      <!-- EDIT -->
      <div class="apt-sec-edit" style="display:none">
        <div class="apt-field"><div class="apt-field__label">Hausverwaltung</div><input class="apt-input" data-vf="hausverwaltung" value="${aptEsc(v.hausverwaltung||'')}"/></div>
        <div class="apt-field-row">
          <div class="apt-field"><div class="apt-field__label">E-Mail</div><input class="apt-input" type="email" data-vf="hv_email" value="${aptEsc(v.hv_email||'')}"/></div>
          <div class="apt-field"><div class="apt-field__label">Telefon</div><input class="apt-input" type="tel" data-vf="hv_telefon" value="${aptEsc(v.hv_telefon||'')}"/></div>
        </div>
        <!-- Hausgeld: only in the Hausgeld timeline below · Abrechnungszeitraum: set in Settlements -->
        <div class="apt-field-row">
          <div class="apt-field"><div class="apt-field__label">Grundsteuer (€/Quartal)</div><input class="apt-input" type="number" data-cc-num="2" data-vf="grundsteuer_mtl" value="${v.grundsteuer_mtl ?? ''}"/></div>
          <div class="apt-field"><div class="apt-field__label">Strom Provider</div><input class="apt-input" data-vf="strom_provider" value="${aptEsc(v.strom_provider||'')}"/></div>
        </div>
        <div class="apt-save-row">
          <button class="apt-btn--cancel" onclick="_aptCancelSection('verwaltung','${a.id}')">Cancel</button>
          <button class="apt-btn--save cc-save" onclick="_aptSaveVerwaltung('${a.id}')">Save</button>
        </div>
      </div>
    </div>

    <!-- 3b. HAUSGELD HISTORY -->
    ${_aptHGSectionHTML(a.id)}

    <!-- 4. ZÄHLER -->
    <div class="apt-section" id="apt-zaehler-${a.id}">
      <div class="apt-stitle">Meters</div>
      <!-- READ -->
      <div class="apt-sec-read">
        ${meterGroups.length ? meterGroups.map(g => `
          <div class="apt-meter-group">
            <div class="apt-meter-group__title"><i class="ti ${g.icon}"></i> ${g.label}</div>
            ${g.meters.map(m => `
              <div class="apt-row">
                <span class="apt-row__k">${aptEsc(m.subLabel || 'Nr.')}</span>
                <span class="apt-row__v apt-row__v--mono">${aptEsc(m.zaehler_nr || '—')}</span>
              </div>`).join('')}
          </div>`).join('')
        : `<div class="apt-row"><span class="apt-row__v" style="color:var(--cc-stone);font-style:italic">Not set</span></div>`}
        <div class="apt-section-edit">
          <button class="apt-sec-edit-btn" onclick="_aptEnterSection('zaehler','${a.id}')">
            <i class="ti ti-pencil" style="font-size:10px"></i> Edit
          </button>
        </div>
      </div>
      <!-- EDIT -->
      <div class="apt-sec-edit" style="display:none">
        <div id="apt-zaehler-edit-rows-${a.id}">
          ${zaehler.map(z => `
            <div class="apt-field-row" data-zaehler-id="${z.id}">
              <div class="apt-field">
                <div class="apt-field__label">${aptEsc(z.typ)}</div>
                <input class="apt-input apt-input--mono" data-zf="zaehler_nr" value="${aptEsc(z.zaehler_nr||'')}"/>
              </div>
              <div class="apt-field" style="justify-content:flex-end;padding-top:18px">
                <button onclick="this.closest('[data-zaehler-id]').remove()" style="width:32px;height:32px;background:none;border:.5px solid var(--cc-rule);border-radius:6px;cursor:pointer;color:var(--cc-stone);display:flex;align-items:center;justify-content:center">
                  <i class="ti ti-trash" style="font-size:12px"></i>
                </button>
              </div>
            </div>`).join('')}
        </div>
        <button onclick="_aptAddZaehlerRow('${a.id}')" style="display:flex;align-items:center;gap:6px;width:100%;min-height:36px;padding:0 12px;background:var(--cc-white);border:.5px dashed var(--cc-rule);border-radius:var(--cc-r-md);font-size:11px;font-weight:500;letter-spacing:.07em;text-transform:uppercase;color:var(--cc-taupe);cursor:pointer;font-family:inherit;margin-top:8px;">
          <i class="ti ti-plus"></i> Add meter
        </button>
        <div class="apt-save-row">
          <button class="apt-btn--cancel" onclick="_aptCancelSection('zaehler','${a.id}')">Cancel</button>
          <button class="apt-btn--save cc-save" onclick="_aptSaveZaehler('${a.id}')">Save</button>
        </div>
      </div>
    </div>

    <!-- 5. SCHLÜSSEL -->
    <div class="apt-section" id="apt-schlussel-${a.id}">
      <div class="apt-stitle">Keys</div>
      <!-- READ -->
      <div class="apt-sec-read">
        <div class="apt-keys">
          <div class="apt-key"><i class="ti ti-home"></i> Haustür ×${sk.haustuerschluessel ?? 1}</div>
          <div class="apt-key"><i class="ti ti-key"></i> ${a.zimmer_type === 'Gewerbefläche' ? 'Mietfläche' : 'Wohnung'} ×${sk.wohnungsschluessel ?? 1}</div>
          ${(sk.briefkastenschluessel > 0) ? `<div class="apt-key"><i class="ti ti-mail"></i> Briefkasten ×${sk.briefkastenschluessel}</div>` : ''}
        </div>
        <div class="apt-section-edit">
          <button class="apt-sec-edit-btn" onclick="_aptEnterSection('schlussel','${a.id}')">
            <i class="ti ti-pencil" style="font-size:10px"></i> Edit
          </button>
        </div>
      </div>
      <!-- EDIT -->
      <div class="apt-sec-edit" style="display:none">
        <div class="apt-field-row">
          <div class="apt-field">
            <div class="apt-field__label">Haustür</div>
            <div class="apt-stepper">
              <button onclick="_aptStep(this,-1)">−</button>
              <span class="apt-stepper__v" data-sf="haustuerschluessel">${sk.haustuerschluessel ?? 1}</span>
              <button onclick="_aptStep(this,1)">+</button>
            </div>
          </div>
          <div class="apt-field">
            <div class="apt-field__label">${a.zimmer_type === 'Gewerbefläche' ? 'Mietfläche' : 'Wohnung'}</div>
            <div class="apt-stepper">
              <button onclick="_aptStep(this,-1)">−</button>
              <span class="apt-stepper__v" data-sf="wohnungsschluessel">${sk.wohnungsschluessel ?? 1}</span>
              <button onclick="_aptStep(this,1)">+</button>
            </div>
          </div>
        </div>
        <div class="apt-field">
          <div class="apt-field__label">Briefkasten</div>
          <div class="apt-stepper">
            <button onclick="_aptStep(this,-1)">−</button>
            <span class="apt-stepper__v" data-sf="briefkastenschluessel">${sk.briefkastenschluessel ?? 0}</span>
            <button onclick="_aptStep(this,1)">+</button>
          </div>
        </div>
        <div class="apt-save-row">
          <button class="apt-btn--cancel" onclick="_aptCancelSection('schlussel','${a.id}')">Cancel</button>
          <button class="apt-btn--save cc-save" onclick="_aptSaveSchlussel('${a.id}')">Save</button>
        </div>
      </div>
    </div>

    <!-- 6. INVENTAR -->
    <div class="apt-inv-row">
      <div>
        <div class="apt-inv-label">Inventar · Anlage A</div>
        <div class="apt-inv-count">${invCount} ${invCount === 1 ? 'Gegenstand' : 'Gegenstände'}</div>
      </div>
      <button class="apt-inv-btn" onclick="_aptOpenInventar('${a.id}')">
        <i class="ti ti-list"></i> Edit
      </button>
    </div>


    <!-- Übergabeprotokoll (Einzug / Auszug): on the Tenants card · Contracts: in the Asking rent blocks -->

    <!-- FOOTER: delete -->
    <div class="apt-card-footer">
      <button class="apt-delete-btn" onclick="_aptConfirmDelete('${a.id}','${aptEsc(a.name)}')">
        <i class="ti ti-trash"></i> ${a.zimmer_type === 'Gewerbefläche' ? 'Delete Gewerbefläche' : 'Delete apartment'}
      </button>
    </div>

  </div>
</div>`;
}


/* ── ASKING RENT BLOCKS (Casa Castel layout) ─────────────────
   Same values and rows as the old table: monthly · Kaltmiete · Nebenkosten · Kaution (+ note).
   A price that is not set shows "Not set" — the block and its contract
   button always stay, exactly as the old "Create contracts" buttons did. */
function _aptAskBlocksHTML(a, cols) {
  const f = n => aptFmtEURCompact(Number(n) || 0);
  return cols.filter(Boolean).map((c, i) => `
        <div class="rc-brow">
          <div class="rc-brow__bar rc-brow__bar--${c.bar}"></div>
          <div class="rc-brow__main"><div class="rc-brow__t">${c.title}</div>
            ${c.set && c.pausch
              ? `<div class="rc-brow__big">${f(c.total)} <span>pauschal</span></div>
            <div class="rc-brow__sub">no NK-Abrechnung</div>
            <div class="rc-brow__sub">Kaution ${f(c.kaution)}</div>
            ${c.note ? `<div class="rc-brow__sub rc-brow__note">${c.note}</div>` : ''}`
              : c.set
              ? `<div class="rc-brow__big">${f((Number(c.kalt) || 0) + (Number(c.nk) || 0))} <span>monthly</span></div>
            <div class="rc-brow__sub">Kaltmiete ${f(c.kalt)}</div>
            <div class="rc-brow__sub">Nebenkosten ${f(c.nk)}</div>
            <div class="rc-brow__sub">Kaution ${f(c.kaution)}</div>
            ${c.note ? `<div class="rc-brow__sub rc-brow__note">${c.note}</div>` : ''}`
              : `<div class="rc-brow__none">Not set</div>`}
          </div>
          <div class="rc-brow__btns"><button type="button" class="rc-brow__go" onclick="_aptOpenContract('${c.go}','${a.id}')">${c.btn} ›</button></div>
        </div>`).join('');
}


/* ── METER GROUPING HELPER ───────────────────────────────── */
function _groupZaehler(zaehler) {
  const categories = [
    { key: 'Strom',       icon: 'ti-bolt',          label: 'Strom',       types: ['Strom'] },
    { key: 'Gas',         icon: 'ti-flame',          label: 'Gas',         types: ['Gas'] },
    { key: 'Heizung',     icon: 'ti-flame',          label: 'Heizung',     types: ['Heizung Bad','Heizung 1','Heizung 2','Heizung 3'] },
    { key: 'Warmwasser',  icon: 'ti-droplet',        label: 'Warmwasser',  types: ['Warmwasser','Warmwasser Bad','Warmwasser Küche'] },
    { key: 'Kaltwasser',  icon: 'ti-droplet-half-2', label: 'Kaltwasser',  types: ['Kaltwasser','Kaltwasser Bad','Kaltwasser Küche'] },
    { key: 'Wasser',      icon: 'ti-droplet',        label: 'Wasser',      types: ['Wasser'] },
  ];

  const groups = [];
  categories.forEach(cat => {
    const meters = zaehler.filter(z => cat.types.includes(z.typ));
    if (!meters.length) return;
    groups.push({
      label: cat.label,
      icon:  cat.icon,
      meters: meters.map(m => ({
        ...m,
        subLabel: meters.length === 1 ? 'Nr.' : m.typ,
      })),
    });
  });
  return groups;
}


/* ── CARD INTERACTIONS ───────────────────────────────────── */
function _aptToggle(card) {
  if (card.classList.contains('apt--open') && typeof ccKeepPlace === 'function') {   // Oct 2026: closing keeps the header in place
    ccKeepPlace(card, () => card.classList.remove('apt--open'));
    return;
  }
  card.classList.toggle('apt--open');
  if (card.classList.contains('apt--open')) {
    requestAnimationFrame(() => {
      const top    = card.getBoundingClientRect().top + window.scrollY;
      const header = document.querySelector('.cc-header')?.offsetHeight || 100;
      window.scrollTo({ top: top - header - 8, behavior: 'smooth' });
    });
  }
}

/* Einzug / Auszug of the Übergabe button (the button sits on the Tenants card).
   Kept per unit, so it never depends on which tab is on screen. 0 = Einzug (default) · 1 = Auszug */
const _aptEU = {};
function _aptSetEU(aptId, idx, btn) {
  _aptEU[aptId] = idx ? 1 : 0;
  document.querySelectorAll('[id="apt-eu-' + aptId + '"]').forEach(tog =>
    tog.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', i === _aptEU[aptId])));
}
function _aptEuIsEinzug(aptId) { return !_aptEU[aptId]; }


/* ── SECTION EDIT ────────────────────────────────────────── */
function _aptEnterSection(section, aptId) {
  const el = document.getElementById(`apt-${section}-${aptId}`);
  if (!el) return;
  el.querySelector('.apt-sec-read').style.display = 'none';
  el.querySelector('.apt-sec-edit').style.display = '';
  el.classList.add('apt-edit-active');
  el.querySelector('.apt-input, .apt-stepper__v')?.focus?.();
}

function _aptCancelSection(section, aptId) {
  const el = document.getElementById(`apt-${section}-${aptId}`);
  if (!el) return;
  // B26: discard the edits of THIS section only — other open sections keep what was typed
  _aptRerenderCard(aptId, section);
}


/* ── SAVE: IDENTITY ──────────────────────────────────────── */
async function _aptSaveIdentity(aptId) {
  const el  = document.getElementById(`apt-identity-${aptId}`);
  const apt = appApartments.find(a => a.id === aptId);
  if (!el || !apt) return;

  const data = {};
  el.querySelectorAll('[data-f]').forEach(inp => {
    const k = inp.dataset.f;
    data[k] = ccIsNumInput(inp) ? (inp.value !== '' ? parseFloat(inp.value) : null) : inp.value;
  });

  // Direct save: card first, database in the background (direct-save.js)
  const before = {};
  Object.keys(data).forEach(k => { before[k] = apt[k]; });
  Object.assign(apt, data);
  _aptRerenderCard(aptId, 'identity');
  if (!_aptSbClient) return;
  ccQueueWrite('apt-' + aptId, () => _aptSbClient.from('rentals_apartments').update(data).eq('id', aptId))
    .then(({ error }) => {
      if (!error) return;
      Object.assign(apt, before);
      _aptRerenderCard(aptId);
      ccSaveFailed(error, 'apartment identity');
    });
}


/* ── DIRECT SAVE for a 1:1 row (pricing / verwaltung / schlüssel) ──
   Card updates at once; the write runs in the background (queued per row,
   one retry). A missing row is inserted once; later saves wait for it. */
function _aptDirectSaveRow(aptId, key, table, data) {
  const apt = appApartments.find(a => a.id === aptId);
  if (!apt) return;
  const hadRow = !!(apt[key] && Object.keys(apt[key]).length);
  const before = hadRow ? { ...apt[key] } : null;
  if (hadRow) Object.assign(apt[key], data); else apt[key] = { apartment_id: aptId, ...data };
  _aptRerenderCard(aptId, { pricing: 'miete', verwaltung: 'verwaltung', schlussel: 'schlussel' }[key]);
  if (!_aptSbClient) return;
  ccQueueWrite('apt-' + key + '-' + aptId, () => {
    const rowId = apt[key]?.id;     // read at write time: an earlier insert may have set it
    return rowId
      ? _aptSbClient.from(table).update(data).eq('id', rowId)
      : _aptSbClient.from(table).insert({ apartment_id: aptId, ...data }).select().single();
  }).then(async res => {
    if (res.error && 'kurzzeit_pricing' in data && /kurzzeit_pricing/i.test(res.error.message || '')) {
      // the Kurzzeit type column is missing (SQL not run yet): save the prices, read them as Pauschal for now
      const d2 = { ...data }; delete d2.kurzzeit_pricing;
      const rowId = apt[key]?.id;
      res = rowId ? await _aptSbClient.from(table).update(d2).eq('id', rowId)
                  : await _aptSbClient.from(table).insert({ apartment_id: aptId, ...d2 }).select().single();
      if (!res.error) {
        if (data.kurzzeit_pricing === 'kalt_nk') ccToast('Kalt + NK for Kurzzeit needs the SQL from the update — saved, shown as Pauschal until then', true);
        delete apt[key].kurzzeit_pricing; _aptRerenderCard(aptId);
      }
    }
    if (res.error) {
      apt[key] = before || {};
      _aptRerenderCard(aptId);
      ccSaveFailed(res.error, 'apartment ' + key);
      return;
    }
    if (res.data && res.data.id && !apt[key].id) apt[key].id = res.data.id;
  });
}


/* ── SAVE: MIETE ─────────────────────────────────────────── */
async function _aptSaveMiete(aptId) {
  const el = document.getElementById(`apt-miete-${aptId}`);
  if (!el) return;
  const data = {};
  el.querySelectorAll('[data-f]').forEach(inp => {
    const k = inp.dataset.f;
    if (inp.type === 'checkbox') data[k] = inp.checked;
    else if (ccIsNumInput(inp)) data[k] = inp.value !== '' ? parseFloat(inp.value) : null;
    else data[k] = inp.value;
  });
  // Kurzzeit: Pauschal → kurzzeit_kaltmiete = Pauschale, NK 0 · Kalt + NK → both fields
  const seg = el.querySelector('[data-kzmode]');
  if (seg) {
    const mode = seg.dataset.kzmode === 'kalt_nk' ? 'kalt_nk' : 'pauschal';
    const num = q => { const i = el.querySelector(q); return i && i.value !== '' ? parseFloat(i.value) : null; };
    if (mode === 'pauschal') { const t = num('[data-kz="pauschale"]'); data.kurzzeit_kaltmiete = t; data.kurzzeit_nk = t == null ? null : 0; }
    else { data.kurzzeit_kaltmiete = num('[data-kz="kalt"]'); data.kurzzeit_nk = num('[data-kz="nk"]'); }
    data.kurzzeit_pricing = mode;
  }
  _aptDirectSaveRow(aptId, 'pricing', 'rentals_pricing', data);
}
/* Kurzzeit type in the editor: Pauschal | Kalt + NK */
function _aptKzMode(btn, mode) {
  const seg = btn.closest('[data-kzmode]'); if (!seg) return;
  seg.dataset.kzmode = mode;
  seg.querySelectorAll('.cc-seg__opt').forEach(o => { const on = o === btn; o.classList.toggle('is-on', on); o.setAttribute('aria-checked', on ? 'true' : 'false'); });
  const wrap = seg.parentElement;
  // !important: the card CSS shows every .apt-field-row as a grid with !important — a plain display:none lost to it
  wrap.querySelectorAll('[data-kzgroup]').forEach(g => {
    if (g.dataset.kzgroup === mode) g.style.removeProperty('display'); else g.style.setProperty('display', 'none', 'important');
  });
}


/* ── SAVE: VERWALTUNG ────────────────────────────────────── */
async function _aptSaveVerwaltung(aptId) {
  const el = document.getElementById(`apt-verwaltung-${aptId}`);
  if (!el) return;
  const data = {};
  el.querySelectorAll('[data-vf]').forEach(inp => {
    const k = inp.dataset.vf;
    data[k] = ccIsNumInput(inp) ? (inp.value !== '' ? parseFloat(inp.value) : null) : inp.value;
  });
  _aptDirectSaveRow(aptId, 'verwaltung', 'rentals_verwaltung', data);
}


/* ── SAVE: ZÄHLER ────────────────────────────────────────── */
/* B27 (Oct 2026) — meters
   · a meter is removed ONLY with 🗑. An empty number keeps the meter ("number unknown", saved as '').
     Bug 2: an emptied number — or an added meter without number — made the meter silently disappear.
   · the database gets only the differences: changed meters updated (same id), new ones inserted (their
     real id comes back into the app), meters removed with 🗑 deleted — LAST, and only those.
     Bug 3: "delete all meters, insert all again" — a dropped connection in between left the flat with none.
   · still not saved after the one retry → the meters are read back: the screen shows what is really saved */
let _aptZTmp = 0;
async function _aptSaveZaehler(aptId) {
  const el  = document.getElementById(`apt-zaehler-${aptId}`);
  const apt = appApartments.find(a => a.id === aptId);
  if (!el || !apt) return;

  // 1 · the form, top to bottom (= sort order). An existing row keeps its meter object (and with it its id).
  const before = apt.zaehler || [];
  const beforeCopy = before.map(z => ({ ...z }));                       // only if the read-back fails
  const byId = new Map(before.map(z => [String(z.id), z]));
  const next = [], reused = new Set();
  el.querySelectorAll('[data-zaehler-id], [data-new-zaehler]').forEach(row => {
    const isNew = row.hasAttribute('data-new-zaehler');
    const old   = isNew ? null : byId.get(String(row.dataset.zaehlerId)) || null;
    const typ   = String(isNew ? (row.querySelector('[data-zf="typ"]')?.value || '')
                               : (old ? old.typ : (row.querySelector('.apt-field__label')?.textContent || ''))).trim();
    if (!typ) return;
    const data = { typ, zaehler_nr: String(row.querySelector('[data-zf="zaehler_nr"]')?.value || '').trim(), sort_order: next.length };
    if (old && !reused.has(old)) { reused.add(old); next.push(Object.assign(old, data)); }
    else next.push({ id: 'tmp-' + (++_aptZTmp), _tmp: true, apartment_id: aptId, ...data });
  });
  const removed = before.filter(z => !reused.has(z));                    // taken out with 🗑

  // 2 · the screen at once
  apt.zaehler = next;
  _aptRerenderCard(aptId, 'zaehler');
  if (!_aptSbClient) return;

  // 3 · the database — only the differences (queued per flat; ccQueueWrite tries once more on an error)
  const plan = next.map(o => ({ obj: o, data: { typ: o.typ, zaehler_nr: o.zaehler_nr, sort_order: o.sort_order } }));
  ccQueueWrite('apt-zaehler-' + aptId, () => _aptZaehlerSync(aptId, plan, removed)).then(async res => {
    if (!res || !res.error) return;
    console.error('[apartments] meters:', res.error);
    await _aptZaehlerReload(aptId, beforeCopy);
    if (typeof ccToast === 'function') ccToast('Meters not fully saved — connection problem. Shown is what is saved now — please check and save again.', true);
  });
}
/* One save → the database. Safe to run twice (the retry): it reads the flat's meters first, and a meter
   it already finds (same type + number, e.g. an insert whose answer got lost) is taken instead of a duplicate. */
async function _aptZaehlerSync(aptId, plan, removed) {
  const db = _aptSbClient, T = 'rentals_zaehler';
  const cur = await db.from(T).select('*').eq('apartment_id', aptId);
  if (cur.error) return cur;
  const rows = cur.data || [];
  const inDb = new Map(rows.map(r => [String(r.id), r]));
  const same = (a, b) => String(a ?? '') === String(b ?? '');
  const known = new Set(plan.filter(p => !p.obj._tmp).map(p => String(p.obj.id)));
  const goneIds = new Set((removed || []).filter(z => !z._tmp).map(z => String(z.id)));
  const keep = new Set();
  // 1 · updates (only what changed) and inserts — nothing is deleted before all of this is safe
  for (const p of plan) {
    let row = p.obj._tmp ? null : inDb.get(String(p.obj.id)) || null;
    if (!row) {
      row = rows.find(r => !keep.has(String(r.id)) && !known.has(String(r.id)) && !goneIds.has(String(r.id)) &&
                           same(r.typ, p.data.typ) && same(r.zaehler_nr, p.data.zaehler_nr)) || null;
      if (row) _aptZaehlerSetId(p.obj, row.id);
    }
    if (row) {
      keep.add(String(row.id));
      const ch = {};
      ['typ', 'zaehler_nr', 'sort_order'].forEach(k => { if (!same(row[k], p.data[k])) ch[k] = p.data[k]; });
      if (Object.keys(ch).length) { const u = await db.from(T).update(ch).eq('id', row.id); if (u.error) return u; }
      continue;
    }
    const ins = await db.from(T).insert({ apartment_id: aptId, ...p.data }).select().single();
    if (ins.error) return ins;
    if (ins.data && ins.data.id != null) { _aptZaehlerSetId(p.obj, ins.data.id); keep.add(String(ins.data.id)); }
  }
  // 2 · deletes LAST — only the meters removed with 🗑 (never one the app doesn't know, e.g. added elsewhere)
  const del = [...goneIds].filter(id => inDb.has(id) && !keep.has(id));
  if (del.length) { const d = await db.from(T).delete().in('id', del); if (d.error) return d; }
  return { error: null };
}
/* The real id (from the database) into the meter object — and into rows already drawn with the temporary id */
function _aptZaehlerSetId(obj, id) {
  const old = obj.id;
  obj.id = id; delete obj._tmp;
  if (String(old) !== String(id))
    document.querySelectorAll(`[data-zaehler-id="${String(old).replace(/"/g, '')}"]`).forEach(r => { r.dataset.zaehlerId = id; });
}
/* The flat's meters as saved in the database (after a failed save) — the old list only if even that fails */
async function _aptZaehlerReload(aptId, fallback) {
  const apt = appApartments.find(a => a.id === aptId); if (!apt) return;
  try {
    const r = await _aptSbClient.from('rentals_zaehler').select('*').eq('apartment_id', aptId).order('sort_order');
    if (r.error) throw r.error;
    apt.zaehler = r.data || [];
  } catch (e) { apt.zaehler = fallback; }
  _aptRerenderCard(aptId);
}


/* ── ADD ZÄHLER ROW ──────────────────────────────────────── */
const _APT_METER_TYPES = ['Strom','Gas','Wasser','Warmwasser','Warmwasser Bad','Warmwasser Küche','Kaltwasser','Kaltwasser Bad','Kaltwasser Küche','Heizung Bad','Heizung 1','Heizung 2','Heizung 3'];

function _aptAddZaehlerRow(aptId) {
  const container = document.getElementById(`apt-zaehler-edit-rows-${aptId}`);
  if (!container) return;
  const div = document.createElement('div');
  div.setAttribute('data-new-zaehler', '1');
  div.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 38px;gap:8px;margin-bottom:10px;align-items:end;';
  div.innerHTML = `
    <div class="apt-field">
      <div class="apt-field__label">Typ</div>
      <select class="apt-input" data-zf="typ">
        ${_APT_METER_TYPES.map(t => `<option>${t}</option>`).join('')}
      </select>
    </div>
    <div class="apt-field">
      <div class="apt-field__label">Zählernummer</div>
      <input class="apt-input apt-input--mono" data-zf="zaehler_nr" placeholder="Nr…"/>
    </div>
    <div class="apt-field" style="justify-content:flex-end">
      <button type="button" onclick="this.closest('[data-new-zaehler]').remove()" aria-label="Remove meter" style="width:32px;height:32px;background:none;border:.5px solid var(--cc-rule);border-radius:6px;cursor:pointer;color:var(--cc-stone);display:flex;align-items:center;justify-content:center">
        <i class="ti ti-trash" style="font-size:12px"></i>
      </button>
    </div>`;
  container.appendChild(div);
  div.querySelector('input').focus();
}


/* ── SAVE: SCHLÜSSEL ─────────────────────────────────────── */
async function _aptSaveSchlussel(aptId) {
  const el = document.getElementById(`apt-schlussel-${aptId}`);
  if (!el) return;
  const data = {};
  el.querySelectorAll('[data-sf]').forEach(span => {
    data[span.dataset.sf] = parseInt(span.textContent, 10) || 0;
  });
  _aptDirectSaveRow(aptId, 'schlussel', 'rentals_schlussel', data);
}


/* ── TOAST ───────────────────────────────────────────────── */
function _aptToast(msg, isError) {
  const ex = document.getElementById('apt-toast');
  if (ex) ex.remove();
  const t = document.createElement('div');
  t.id = 'apt-toast';
  t.textContent = msg;
  t.style.cssText = `position:fixed;bottom:max(28px,env(safe-area-inset-bottom,28px));left:50%;transform:translateX(-50%);background:${isError ? '#A32D2D' : 'var(--cc-ink)'};color:var(--cc-white);font-family:inherit;font-size:12px;font-weight:500;letter-spacing:.02em;padding:8px 18px;border-radius:var(--cc-r-pill);z-index:600;white-space:nowrap;pointer-events:none;transition:opacity .3s`;
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 2200);
}


/* ── STEPPER ─────────────────────────────────────────────── */
function _aptStep(btn, delta) {
  const val = btn.parentElement.querySelector('.apt-stepper__v');
  let n = parseInt(val.textContent) + delta;
  if (n < 0) n = 0;
  val.textContent = n;
}


/* ── KAUTION OVERRIDE TOGGLE ─────────────────────────────── */
function _aptToggleKautionOverride(chk) {
  const field = chk.closest('[id^="apt-miete-"]').querySelector('[data-kautionfield]');
  if (field) field.style.display = chk.checked ? '' : 'none';
}


/* ── RERENDER CARD ───────────────────────────────────────── */
/* B26: sections open in edit mode keep everything typed — only `except` (the section just saved or
   cancelled, 'hg' = the Hausgeld add form) is drawn fresh. Was: the whole card from the saved data,
   so typing in Identity was lost when Miete was saved / cancelled or Vacant was tapped. */
function _aptRerenderCard(aptId, except) {
  const apt  = appApartments.find(a => a.id === aptId);
  const card = document.querySelector(`.apt-card[data-id="${aptId}"]`);
  if (!apt || !card) return;
  const keep = typeof ccKeepForms === 'function'
    ? ccKeepForms(card, '.apt-edit-active[id]', el => !!except && el.id === `apt-${except}-${aptId}`) : [];
  const hgForm = except === 'hg' ? null : card.querySelector('.apt-hg-add-form');
  const newDiv = document.createElement('div');
  newDiv.innerHTML = _aptCardCache[aptId] = _aptCardHTML(apt);   // remembered as drawn
  const newCard = newDiv.firstElementChild;
  newCard.classList.add('apt--open');
  card.parentNode.insertBefore(newCard, card);
  card.remove();
  if (keep.length) ccPutForms(newCard, keep);
  _aptPutHgForm(newCard, aptId, hgForm, keep);
  _aptInitSortable();
  _updateAptSummary();
}
/* An open Hausgeld add form (it has no id) back into the redrawn card — unless it travelled inside a kept section */
function _aptPutHgForm(root, aptId, form, keep) {
  if (!form || (keep || []).some(k => k.contains(form))) return;
  const body = root.querySelector(`[id="apt-hg-sec-${aptId}"] .apt-hg-body`) || root.querySelector('.apt-hg-body');
  if (body) body.insertBefore(form, body.querySelector('.cc-sec-foot') || null);
}


/* ── HAUSGELD HISTORY ────────────────────────────────────── */

/* Hausgeld works exactly like Staffelmiete (Tenants tab) and uses the same
   components: the current rate + the next step on the card, a "Noted" pill
   that switches instantly (tap again to undo), delete, and a Verlauf sheet
   that updates in place. Store: _aptHausgeld[aptId], newest first. */
function _aptHGFmt(d) { if (!d) return ''; const [y, m, day] = d.split('-'); return `${day}.${m}.${y}`; }
/* Newest first — always sorted here, never relying on the order the database sent */
function _aptHGSorted(aptId) {
  return (_aptHausgeld[aptId] || []).slice().sort((a, b) => String(b.effective_date).localeCompare(String(a.effective_date)));
}
/* A step counts as adjusted once it has started (Oct 2026) — no "Noted?" to-do for old steps.
   German calendar day, compared as YYYY-MM-DD (a step starting today has started). */
const _aptHGIso = e => String(e && e.effective_date || '').slice(0, 10);
const _aptHGStarted = e => _aptHGIso(e) <= ccTodayISO();

function _aptHGPill(e, aptId) {
  if (_aptHGStarted(e)) return `<span class="tn-nkv-pill done" data-hg-noted="${e.id}"><i class="ti ti-check" aria-hidden="true"></i> Noted</span>`;   // started = adjusted
  const on = !!e.weg_notified;
  return `<button type="button" class="tn-nkv-pill ${on ? 'done' : 'pending'}" data-hg-noted="${e.id}"
    aria-pressed="${on}" onclick="_aptHGToggleNoted('${e.id}','${aptId}')">
    <i class="ti ti-check" aria-hidden="true"></i> ${on ? 'Noted' : 'Noted?'}</button>`;
}
function _aptHGDelBtn(e, aptId) {
  return `<button class="tn-icon-btn" style="color:var(--cc-stone);flex-shrink:0" aria-label="Löschen"
    onclick="_aptHGDelete('${e.id}','${aptId}')">
    <i class="ti ti-trash" style="font-size:13px" aria-hidden="true"></i></button>`;
}
/* Card pill: the next Hausgeld change that has not started yet, with its date.
   Information, not a to-do — it disappears by itself on the start date. */
function _aptHGHeaderPill(aptId) {
  const next = _aptHGSorted(aptId).filter(e => !_aptHGStarted(e)).pop();   // newest first → last = nearest
  return next ? `<div class="apt-hdr__pills" style="margin-top:5px"><span class="apt-hg-status-pill"><i class="ti ti-clock" style="font-size:9px" aria-hidden="true"></i> Hausgeld ${aptFmtEURCompact(next.amount)} ab ${_aptHGFmt(_aptHGIso(next))}</span></div>` : '';
}

function _aptHGSectionHTML(aptId) {
  const entries = _aptHGSorted(aptId);                    // newest first
  const current = entries.find(_aptHGStarted) || null;
  const future  = entries.filter(e => !_aptHGStarted(e));
  const next    = future.length ? future[future.length - 1] : null;   // nearest upcoming step

  const curDisplay = current
    ? `<div class="tn-nkv-current">
        <i class="ti ti-building-estate" style="font-size:15px;color:var(--cc-stone)" aria-hidden="true"></i>
        <span class="tn-nkv-cur-amount">${aptFmtEUR(current.amount)}&thinsp;/&thinsp;mo</span>
        <span class="tn-nkv-cur-since">seit ${_aptHGFmt(current.effective_date)}</span>
        ${_aptHGDelBtn(current, aptId)}
      </div>
      ${''/* D19: nicht-umlagefähig share no longer needed — _aptHGNuBtn kept, not shown */}
      <div class="tn-nkv-pills" style="margin:6px 0 2px">${_aptHGPill(current, aptId)}</div>`
    : (entries.length ? '' : `<p class="apt-empty" style="padding:3px 0 10px;font-size:12px;color:var(--cc-stone);font-style:italic">No rate entered yet.</p>`);

  const nextRow = next ? `
    <div class="tn-nkv-row" id="apt-hg-row-${next.id}">
      <div class="tn-nkv-top">
        <i class="ti ti-clock" style="font-size:13px;color:var(--cc-gold);flex-shrink:0" aria-hidden="true"></i>
        <span class="tn-nkv-date">ab ${_aptHGFmt(next.effective_date)}</span>
        <span class="tn-nkv-amount">${aptFmtEUR(next.amount)}</span>
        ${_aptHGDelBtn(next, aptId)}
      </div>
      <div class="tn-nkv-pills">${_aptHGPill(next, aptId)}</div>
    </div>` : '';

  return `
<div class="apt-hg-sec" id="apt-hg-sec-${aptId}">
  <div class="apt-hg-body">
    <div class="apt-hg-header">
      <span class="apt-hg-lbl">Hausgeld</span>
      ${entries.length > 1 ? `<button class="apt-hg-verlauf-btn" onclick="_aptHGOpenModal('${aptId}')">Verlauf</button>` : ''}
      <button class="apt-hg-add-btn" onclick="_aptHGAdd('${aptId}')">
        <i class="ti ti-plus" style="font-size:11px" aria-hidden="true"></i> Add
      </button>
    </div>
    ${curDisplay}
    ${nextRow}
  </div>
</div>`;
}

let _aptHGVerlaufApt = null;   // apartment whose Verlauf sheet is open (refreshed in place)
function _aptHGOpenModal(aptId) {
  _aptHGVerlaufApt = aptId;
  const entries = _aptHGSorted(aptId).reverse();          // oldest first, like Staffel
  const apt     = appApartments.find(a => a.id === aptId);
  const rows = entries.map(e => {
    const isFuture = !_aptHGStarted(e);
    return `
      <div class="tn-nkv-row" style="padding:7px 16px">
        <div class="tn-nkv-top">
          <i class="ti ${isFuture ? 'ti-clock' : 'ti-circle-check'}" style="font-size:13px;color:${isFuture ? 'var(--cc-gold)' : 'var(--cc-green,#3B6D11)'};flex-shrink:0" aria-hidden="true"></i>
          <span class="tn-nkv-date">${isFuture ? 'ab' : 'seit'} ${_aptHGFmt(e.effective_date)}</span>
          <span class="${e.weg_notified || !isFuture ? 'tn-nkv-amount past' : 'tn-nkv-amount'}">${aptFmtEUR(e.amount)}</span>
          ${_aptHGDelBtn(e, aptId).replace('flex-shrink:0"', 'flex-shrink:0;margin-left:4px"')}
        </div>
        <div class="tn-nkv-pills">${_aptHGPill(e, aptId)}</div>
      </div>`;
  }).join('');
  document.getElementById('aptHGModalSub').textContent = apt ? apt.name : '';
  const body = document.getElementById('aptHGModalBody');
  const top  = body.scrollTop;
  body.innerHTML = rows || `<p style="padding:12px 16px;font-size:12px;color:var(--cc-stone);font-style:italic">Keine Einträge.</p>`;
  body.scrollTop = top;
  document.getElementById('aptHGModal').classList.add('open');
}
function _aptHGRefreshVerlauf(aptId) {
  if (_aptHGVerlaufApt === aptId && document.getElementById('aptHGModal')?.classList.contains('open')) _aptHGOpenModal(aptId);
}

function _aptHGModalClose() {
  document.getElementById('aptHGModal').classList.remove('open');
}
let _aptHGMouseDownOnOverlay = false;
document.getElementById('aptHGModal')?.addEventListener('mousedown', e => {
  _aptHGMouseDownOnOverlay = (e.target === document.getElementById('aptHGModal'));
});
function _aptHGModalOutside(e) {
  if (_aptHGMouseDownOnOverlay && e.target === document.getElementById('aptHGModal')) _aptHGModalClose();
  _aptHGMouseDownOnOverlay = false;
}

/* D1: nicht umlagefähiger Anteil (Verwaltung, Rücklage …) from the Wirtschaftsplan — tap to set */
function _aptHGNuBtn(e, aptId) {
  const v = e.nicht_umlagefaehig;
  return `<button type="button" class="tn-nkv-pill ${v != null ? 'done' : 'pending'}" style="margin:4px 0 2px"
    onclick="_aptHGSetNu('${e.id}','${aptId}')">davon nicht umlagefähig: ${v != null ? aptFmtEUR(v) : 'eintragen'}</button>`;
}
async function _aptHGSetNu(id, aptId) {
  const e = (_aptHausgeld[aptId] || []).find(x => String(x.id) === String(id));
  if (!e || !_aptSbClient) return;
  const cur = e.nicht_umlagefaehig != null ? String(e.nicht_umlagefaehig).replace('.', ',') : '';
  const inp = await ccPrompt('Nicht umlagefähig', 'Davon nicht umlagefähig (€ / Monat, laut Wirtschaftsplan)', cur, 'Save');
  if (inp === null) return;
  const v = inp.trim() === '' ? null : (typeof ccParseEUR === 'function' ? ccParseEUR(inp) : parseFloat(inp.replace(',', '.')));
  if (v !== null && (isNaN(v) || v < 0)) return;
  const before = e.nicht_umlagefaehig;
  e.nicht_umlagefaehig = v;
  _aptRerenderCard(aptId);
  const { error } = await _aptSbClient.from('rentals_hausgeld_history').update({ nicht_umlagefaehig: v }).eq('id', id);
  if (error) {
    e.nicht_umlagefaehig = before;
    _aptRerenderCard(aptId);
    if (typeof ccToast === 'function') ccToast(/nicht_umlagefaehig/.test(error.message || '') ? 'Bitte zuerst das SQL-Update ausführen' : 'Speichern fehlgeschlagen', true);
  }
}

function _aptHGAdd(aptId) {
  const sec = document.getElementById(`apt-hg-sec-${aptId}`);
  if (!sec) return;
  if (sec.querySelector('.apt-hg-add-form')) { sec.querySelector('input[type=date]')?.focus(); return; }
  const body = sec.querySelector('.apt-hg-body');
  const form = document.createElement('div');
  form.className = 'apt-hg-add-form cc-add-form';
  form.innerHTML = `
    <div class="cc-add-grid">
      <label class="cc-add-f"><span class="tn-flbl">Gültig ab</span><input type="date" id="apt-hg-date-${aptId}" value=""/></label>
      <label class="cc-add-f"><span class="tn-flbl">Hausgeld €</span><input type="number" data-cc-num="2" id="apt-hg-amount-${aptId}" placeholder="0,00" step="0.01" min="0"/></label>
    </div>
    <div class="cc-add-slot">
      <button type="button" class="cc-add-btn" onclick="this.closest('.cc-add-form').remove()">Cancel</button>
      <button type="button" class="cc-add-btn is-primary" onclick="_aptHGConfirmAdd('${aptId}')">Save</button>
    </div>`;
  body.insertBefore(form, body.querySelector('.cc-sec-foot') || null);
  form.querySelector('input[type=date]').focus();
}

async function _aptHGConfirmAdd__run(aptId) {
  const dateInp   = document.getElementById(`apt-hg-date-${aptId}`);
  const amountInp = document.getElementById(`apt-hg-amount-${aptId}`);
  const date   = dateInp?.value?.trim();
  const amount = parseFloat(amountInp?.value);
  if (!date || isNaN(amount) || amount <= 0) { dateInp?.focus(); return; }
  if (!_aptSbClient) return;

  const nuV = parseFloat(document.getElementById(`apt-hg-nu-${aptId}`)?.value);
  const row = { apt_id: aptId, effective_date: date, amount, weg_notified: false, hv_adjusted: false };
  if (!isNaN(nuV)) row.nicht_umlagefaehig = nuV;   // D1: from the Wirtschaftsplan
  // one retry like every other save (a cold iPhone connection often fails only the first attempt)
  const ins = () => ccPersist(() => _aptSbClient.from('rentals_hausgeld_history').insert(row).select().single());
  let { data, error } = await ins();
  if (error && 'nicht_umlagefaehig' in row && /nicht_umlagefaehig/.test(String(error.message || ''))) {   // SQL not run yet
    delete row.nicht_umlagefaehig;
    ({ data, error } = await ins());
  }
  if (error || !data) { ccSaveFailed(error, 'Hausgeld'); return; }   // the form stays open with what was typed

  if (!_aptHausgeld[aptId]) _aptHausgeld[aptId] = [];
  _aptHausgeld[aptId].unshift(data);
  _aptHausgeld[aptId].sort((a,b) => b.effective_date.localeCompare(a.effective_date));
  _aptRerenderCard(aptId, 'hg');                       // the add form closes · other open sections stay
  _aptHGRefreshVerlauf(aptId);
  _aptHGHint(aptId, data.effective_date);
}

/* Phase 4 · After a Hausgeld change: offer to check the tenant's NK-Vorauszahlung.
   Only a hint — nothing changes by itself. */
function _aptHGHint(aptId, date) {
  const cur = typeof rntCurrentRentOf === 'function' ? rntCurrentRentOf('apt', aptId) : null;
  const body = document.querySelector(`#apt-hg-sec-${aptId} .apt-hg-body`);
  if (!cur || !cur.name || !body) return;
  body.querySelector('.cc-hint')?.remove();
  const d = String(date || '').slice(0, 10).split('-');
  body.insertAdjacentHTML('beforeend', `<div class="cc-hint">
    <span>Hausgeld changes from ${d[2]}.${d[1]}.${d[0]} — check the NK-Vorauszahlung of <strong>${aptEsc(cur.name)}</strong>?</span>
    <span class="cc-hint__btns"><button type="button" onclick="ccOpenTenantCard('apt','${aptId}')">Open tenant</button>
    <button type="button" aria-label="Dismiss" onclick="this.closest('.cc-hint').remove()"><i class="ti ti-x"></i></button></span></div>`);
}
/* Open a unit's card in the Tenants tab (used by hints) */
function ccOpenTenantCard(kind, id) {
  if (typeof switchTab === 'function') switchTab('tenants');
  const cid = 'tc-' + (kind === 'apt' ? 'apt_' : 'pk_') + String(id).replace(/-/g, '').slice(0, 12);
  let n = 0;
  const t = setInterval(() => {
    const card = document.getElementById(cid);
    if (card || ++n > 40) {
      clearInterval(t); if (!card) return;
      if (!card.classList.contains('open')) card.querySelector('.tn-hdr-wrap')?.click();
      setTimeout(() => { card.scrollIntoView({ block: 'start' }); window.scrollBy(0, -120); }, 150);
    }
  }, 150);
}

/* ── "Noted" — tap to set, tap again to undo ────────────────────
   Instant: pill (card + Verlauf) and the amber header pill switch at once;
   the database write runs in the background (one retry). If it fails the
   pill switches back and a red message says so. */
function _aptHGRefreshUI(id, aptId) {
  const entry = (_aptHausgeld[aptId] || []).find(e => e.id === id);
  if (entry) document.querySelectorAll(`[data-hg-noted="${id}"]`).forEach(el => { el.outerHTML = _aptHGPill(entry, aptId); });
  const hdr = document.getElementById('apt-hg-hdr-' + aptId);
  if (hdr) hdr.innerHTML = _aptHGHeaderPill(aptId);
  _aptHGRefreshVerlauf(aptId);
}

function _aptHGToggleNoted(id, aptId) {
  const entry = (_aptHausgeld[aptId] || []).find(e => e.id === id);
  if (!entry || !_aptSbClient) return;
  const prev = { on: !!entry.weg_notified, date: entry.notified_date ?? null };
  const on   = !prev.on;
  entry.weg_notified  = on;
  entry.notified_date = on ? ccTodayISO() : null;
  _aptHGRefreshUI(id, aptId);   // instant

  const payload = { weg_notified: on, notified_date: entry.notified_date };
  ccQueueWrite('hausgeld:' + id, () => _aptSbClient.from('rentals_hausgeld_history').update(payload).eq('id', id))
    .then(r => {
      if (!r || !r.error) return;
      entry.weg_notified  = prev.on;
      entry.notified_date = prev.date;
      _aptHGRefreshUI(id, aptId);
      ccSaveFailed(r.error, 'Hausgeld noted');
    });
}

async function _aptHGDelete(id, aptId) {
  if (!_aptSbClient) return;
  const { error } = await _aptSbClient.from('rentals_hausgeld_history').delete().eq('id', id);
  if (error) { ccSaveFailed(error, 'Hausgeld delete'); return; }
  if (_aptHausgeld[aptId]) _aptHausgeld[aptId] = _aptHausgeld[aptId].filter(e => e.id !== id);
  _aptRerenderCard(aptId);
  _aptHGRefreshVerlauf(aptId);
}

// Old names, kept so nothing that still calls them breaks


/* ── TOGGLE VACANT ───────────────────────────────────────── */
/* Mark as vacant / occupied — instant, saved in the background (red message + undo if it fails) */


/* ── INVENTAR MODAL ──────────────────────────────────────── */
let _aptInventarId = null;

function _aptOpenInventar(aptId) {
  _aptInventarId = aptId;
  const apt = appApartments.find(a => a.id === aptId);
  document.getElementById('aptInventarSubtitle').textContent = (apt?.name || '') + ' · Anlage A';

  const list  = document.getElementById('aptInventarList');
  const items = apt?.inventar || [];
  list.innerHTML = items.map(i => `
    <div class="inv-row">
      <input class="inv-name" value="${aptEsc(i.name)}"/>
      <input class="inv-qty" type="number" value="${i.anzahl ?? 1}" min="1"/>
      <button class="inv-rm" onclick="this.closest('.inv-row').remove()"><i class="ti ti-trash"></i></button>
    </div>`).join('');

  document.getElementById('aptInventarOverlay').classList.add('open');
}

document.getElementById('aptInventarClose')?.addEventListener('click', () => {
  document.getElementById('aptInventarOverlay').classList.remove('open');
  _aptInventarId = null;
});

document.getElementById('aptInventarCancel')?.addEventListener('click', () => {
  document.getElementById('aptInventarOverlay').classList.remove('open');
  _aptInventarId = null;
});

let _aptInventarMouseDownOnOverlay = false;
document.getElementById('aptInventarOverlay')?.addEventListener('mousedown', e => {
  _aptInventarMouseDownOnOverlay = (e.target === document.getElementById('aptInventarOverlay'));
});
document.getElementById('aptInventarOverlay')?.addEventListener('click', e => {
  if (_aptInventarMouseDownOnOverlay && e.target === document.getElementById('aptInventarOverlay')) {
    document.getElementById('aptInventarOverlay').classList.remove('open');
    _aptInventarId = null;
  }
  _aptInventarMouseDownOnOverlay = false;
});

document.getElementById('aptInventarAddRow')?.addEventListener('click', () => {
  const list = document.getElementById('aptInventarList');
  const row  = document.createElement('div');
  row.className = 'inv-row';
  row.innerHTML = `<input class="inv-name" placeholder="Gegenstand…"/><input class="inv-qty" type="number" value="1" min="1"/><button class="inv-rm" onclick="this.closest('.inv-row').remove()"><i class="ti ti-trash"></i></button>`;
  list.appendChild(row);
  row.querySelector('input').focus();
});

document.getElementById('aptInventarSave')?.addEventListener('click', async () => {
  if (!_aptInventarId) return;
  const aptId    = _aptInventarId;
  const rows     = document.querySelectorAll('#aptInventarList .inv-row');
  const inventar = [];
  rows.forEach((row, i) => {
    const name   = row.querySelector('.inv-name').value.trim();
    const anzahl = parseInt(row.querySelector('.inv-qty').value, 10) || 1;
    if (name) inventar.push({ name, anzahl, sort_order: i, apartment_id: aptId });
  });

  const btn = document.getElementById('aptInventarSave');
  btn.textContent = 'Saving…'; btn.disabled = true;

  let saved = inventar;
  if (_aptSbClient) {
    // The whole list is written in one go by id (queued per flat, one retry); the sheet stays open with
    // what you typed if that fails. The first items take the old rows' ids (changed in place), extra items
    // get their id here — once, so a retry or a lost answer can't double them. (Only a table with number
    // ids would have to number new rows itself.)
    const oldIds = (appApartments.find(a => a.id === aptId)?.inventar || []).map(i => i.id).filter(id => id != null);
    const numIds = appApartments.some(a => (a.inventar || []).some(r => /^\d+$/.test(String(r.id))));
    inventar.forEach((r, i) => { if (i < oldIds.length) r.id = oldIds[i]; else if (!numIds) r.id = _aptNewId(); });
    const res = await ccQueueWrite('apt-inv-' + aptId, () => _aptInventarSync(aptId, inventar, oldIds));
    if (res.error) {
      console.error('[apartments] Save inventar failed:', res.error, inventar);
      // the card shows what is really saved (e.g. a write that got through although its answer was lost)
      const back = await _aptSbClient.from('rentals_inventar').select('*').eq('apartment_id', aptId).order('sort_order');
      const a = appApartments.find(x => x.id === aptId);
      if (!back.error && a) { a.inventar = back.data || []; _aptRerenderCard(aptId); }
      ccToast('Inventar not saved — connection problem. Please try again.', true);
      btn.textContent = 'Save'; btn.disabled = false;
      return;
    }
    if (res.data && res.data.length) saved = res.data;
  }

  const apt = appApartments.find(a => a.id === aptId);
  if (apt) apt.inventar = saved;

  btn.textContent = 'Save'; btn.disabled = false;
  if (_aptInventarId === aptId) {             // only close the sheet this save belongs to
    document.getElementById('aptInventarOverlay').classList.remove('open');
    _aptInventarId = null;
  }
  _aptRerenderCard(aptId);
  document.getElementById('cc-save-toast')?.remove();       // an earlier "not saved" never stays on top of "Saved"
  if (typeof ccSavedToast === 'function') ccSavedToast();
});
/* One Inventar save → the database, never empty and never doubled: the list is ONE upsert by id (all or
   nothing, safe to repeat), then the flat's other rows (items taken off the list, leftovers of an earlier
   try) are deleted. If that delete fails, at worst removed items are still there. Returns { data } or { error }. */
function _aptNewId() {
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
async function _aptInventarSync(aptId, inventar, oldIds) {
  const db = _aptSbClient, T = 'rentals_inventar';
  const withId = inventar.filter(r => r.id != null), noId = inventar.filter(r => r.id == null);
  if (withId.length) {
    const up = await db.from(T).upsert(withId).select();
    if (up.error) return up;
  }
  let added = [];
  if (noId.length) {                           // number ids only: the database numbers the extra rows
    const ins = await db.from(T).insert(noId).select();
    if (ins.error) return ins;
    added = ins.data || [];
  }
  const keep = new Set([...withId, ...added].map(r => String(r.id)));
  // the flat's other rows: read from the database when every new row's id is known, else the old list
  const cur = added.length === noId.length ? await db.from(T).select('id').eq('apartment_id', aptId) : { error: 'ids unknown' };
  const gone = (cur.error ? oldIds : (cur.data || []).map(r => r.id)).filter(id => !keep.has(String(id)));
  if (gone.length) {
    const del = await db.from(T).delete().in('id', gone);
    if (del.error) return del;
  }
  return { data: [...withId, ...added].sort((a, b) => a.sort_order - b.sort_order), error: null };
}


/* ── CONTRACT MODAL ──────────────────────────────────────── */
/* ═══ CONTRACT DRAFT — survives the iOS PDF hand-off ═══════════════════════
   (Phase 1: PDFs now open ON TOP of the app, so this draft is a safety net.)
   On iPhone, pdf.save() handed the file to the system viewer; iOS may unload
   and relaunch the app when the user taps X. The auth gate keeps the session
   alive, but the open contract form lived only in page memory. So: the exact
   moment Generate PDF is tapped, the whole form is snapshotted to
   localStorage; after the next apartments load, the contract is reopened and
   refilled so the user lands back on the PDF generator with everything typed.
   Draft is cleared on any deliberate close (Cancel / ✕ / backdrop) and
   expires after 30 minutes. Failure of save or restore is always silent and
   never blocks the app. */
const _APT_DRAFT_KEY    = 'rnt_apt_contract_draft';
const _APT_DRAFT_MAX_MS = 2 * 60 * 60 * 1000;   // Phase 1: kept for 2 hours

/* Every generator field (used by the draft safety net AND by contract templates) */
function _aptContractSnapshot() {
    const body = document.getElementById('aptContractBody');
    const fields = {};
    body.querySelectorAll('input[id], textarea[id], select[id]').forEach(el => {
      if (el.type === 'radio') return;                       // radios saved by name below
      if (el.type === 'checkbox') { fields[el.id] = el.checked ? '__on__' : '__off__'; }
      else fields[el.id] = el.value;
    });
    const radios = {};
    body.querySelectorAll('input[type=radio]:checked').forEach(r => { if (r.name) radios[r.name] = r.value; });
    const modes = {};
    body.querySelectorAll('[id][data-mode]').forEach(el => { modes[el.id] = el.dataset.mode; });
    const pills = {};
    body.querySelectorAll('[id][data-state]').forEach(el => { pills[el.id] = el.dataset.state; });
    const fael = {};
    body.querySelectorAll('.rm-fael-btn.active[data-prefix]').forEach(b => {
      fael[b.dataset.prefix] = b.dataset.val || b.textContent.trim();
    });
    const wraps = {};
    ['cm','mv','gw'].forEach(pre => [2,3].forEach(n => {
      const w = document.getElementById(`apt-${pre}${n}-wrap`);
      if (w) wraps[`${pre}${n}`] = (w.style.display !== 'none');
    }));
    const staffel = {};
    ['mv','gw'].forEach(pre => {
      const rows = body.querySelectorAll(`.apt-${pre}-staffel-row`);
      if (rows.length) staffel[pre] = [...rows].map(r => r.querySelector(`.apt-${pre}-staffel-betrag`)?.value || '');
    });
    // Gewerbe: the chosen Szenario (S1 / S2 / S3) — kept in the 2 h draft and in templates
    const szenario = body.querySelector('.apt-gw-szenario-btn.active')?.dataset.s || null;
    return { fields, radios, modes, pills, fael, wraps, staffel, szenario };
}

function _aptSaveContractDraft() {
  try {
    const body = document.getElementById('aptContractBody');
    if (!body || !_aptContractId || !_aptContractType) return;
    const snap = _aptContractSnapshot();
    // Übergabe: Einzug/Auszug is chosen on the card, not in the sheet
    let euLabel = null;
    if (_aptContractType === 'ueberg') {
      euLabel = _aptEuIsEinzug(_aptContractId) ? 'Einzug' : 'Auszug';
    }

    localStorage.setItem(_APT_DRAFT_KEY, JSON.stringify({
      ts: Date.now(), aptId: _aptContractId, type: _aptContractType,
      ...snap, euLabel,
      renew: _aptContractRenew ? { ..._aptContractRenew } : null,   // a renewal comes back as that renewal
    }));
  } catch (e) { console.warn('[apt draft] save skipped:', e); }
}

function _aptClearContractDraft() {
  try { localStorage.removeItem(_APT_DRAFT_KEY); } catch (e) {}
}

let _aptDraftRestoreTried = false;
/* Unfinished generator: land on the tab; the generator only opens right after
   closing the PDF viewer (installed app) or when you tap "Continue". */
async function _aptRestoreContractDraft() {
  if (_aptDraftRestoreTried) return;
  _aptDraftRestoreTried = true;
  const d = _aptReadContractDraft();
  if (!d) return;
  const apt = appApartments.find(a => a.id === d.aptId);
  if (typeof ccCameBackFromPdf === 'function' && ccCameBackFromPdf('aptContractOverlay')) return _aptReopenContractDraft(d);
  if (typeof ccOfferDraft !== 'function') return;
  if (document.querySelector('#aptContractOverlay.open, #pkContractOverlay.open')) return;   // a generator is open: no bar over it (the draft stays for the next start)
  ccOfferDraft({
    label: ({ mietvertrag:'Mietvertrag', kurzzeit:'Kurzzeitmietvertrag', ueberg:'Übergabeprotokoll', gewerbe:'Gewerbemietvertrag' }[d.type] || 'Contract') + ' · ' + (apt?.name || 'Apartment'),
    ts: d.ts,
    onContinue: () => _aptReopenContractDraft(_aptReadContractDraft() || d),
    onDiscard:  () => {
      _aptClearContractDraft();
      if (d.type === 'ueberg' && typeof ccUbForget === 'function') ccUbForget('apt-ub', d.aptId + ':' + d.euLabel);   // its photos go too
    },
  });
}
function _aptReadContractDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(_APT_DRAFT_KEY) || 'null'); } catch (e) {}
  if (!d || !d.aptId || !d.type) return null;
  if (Date.now() - (d.ts || 0) > _APT_DRAFT_MAX_MS) { _aptClearContractDraft(); return null; }
  if (!appApartments.find(a => a.id === d.aptId)) { _aptClearContractDraft(); return null; }
  return d;
}
async function _aptReopenContractDraft(d) {
  if (!d) return;
  try {
    const tabEl = document.getElementById('tab-apartments');
    if (tabEl && tabEl.style.display === 'none' && typeof switchTab === 'function') switchTab('apartments');
    // Übergabe: restore the card's Einzug/Auszug choice BEFORE opening,
    // because _aptOpenContract reads it from the card
    if (d.type === 'ueberg' && d.euLabel) _aptSetEU(d.aptId, d.euLabel === 'Auszug' ? 1 : 0);

    window._ccfSkipFormRestoreOnce = true;   // this path fills the form — the 30-day memory stays out
    await _aptOpenContract(d.type, d.aptId, d.renew || undefined);   // renewal: title, locked For line, first Kaution
    await new Promise(r => setTimeout(r, 80));   // let setTimeout(0) wiring inside _aptOpenContract run

    // 0) Gewerbe Szenario first — it decides which Gewerbe fields are shown
    if (d.szenario && typeof _aptGwSetSzenario === 'function' && document.querySelector('.apt-gw-szenario-btn')) _aptGwSetSzenario(d.szenario);

    // 1) Tenant blocks 2/3 — mirror _aptAddTenantBlock without stealing focus
    ['cm','mv','gw'].forEach(pre => {
      const w2 = document.getElementById(`apt-${pre}2-wrap`);
      const w3 = document.getElementById(`apt-${pre}3-wrap`);
      const addBtn = document.getElementById(`apt-${pre}-addbtn`);
      if (d.wraps?.[`${pre}2`] && w2) w2.style.display = '';
      if (d.wraps?.[`${pre}3`] && w3) { w3.style.display = ''; if (addBtn) addBtn.style.display = 'none'; }
    });

    // 2) Pill toggles (data-mode) — replay via their own click handlers
    Object.entries(d.modes || {}).forEach(([id, mode]) => {
      const btn = document.getElementById(id);
      if (!btn || btn.dataset.mode === mode) return;
      btn.click();
      if (btn.dataset.mode !== mode) btn.dataset.mode = mode;   // fallback
    });

    // 3) Mieter source pills (data-state room/manual)
    Object.entries(d.pills || {}).forEach(([id, state]) => {
      const el = document.getElementById(id);
      if (!el || el.dataset.state === state) return;
      el.click?.();
      if (el.dataset.state !== state) el.dataset.state = state;
    });

    // 4) Kaution-Fälligkeit pills
    Object.entries(d.fael || {}).forEach(([prefix, val]) => {
      document.querySelectorAll(`.rm-fael-btn[data-prefix="${prefix}"]`).forEach(b => {
        const v = b.dataset.val || b.textContent.trim();
        if (v === val && !b.classList.contains('active')) b.click();
      });
    });

    // 5) All field values (start date must be in before staffel rows are added)
    Object.entries(d.fields || {}).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = (val === '__on__');
      else el.value = val;
    });
    // A restored Kaution stays exactly as it was (no auto-recalculation afterwards)
    ['apt-cm-kaution', 'apt-gw-kaution'].forEach(id => {
      if (d.fields && id in d.fields) document.getElementById(id)?.removeAttribute('data-auto');
    });
    Object.entries(d.radios || {}).forEach(([name, val]) => {
      const r = document.querySelector(`input[name="${CSS.escape(name)}"][value="${CSS.escape(val)}"]`);
      if (r) r.checked = true;
    });

    // 6) Staffel rows — recreate via the app's own add functions, then refill
    Object.entries(d.staffel || {}).forEach(([pre, betraege]) => {
      const addFn = pre === 'mv' ? (typeof _aptMvAddStaffel === 'function' && _aptMvAddStaffel)
                                 : (typeof _aptGwAddStaffel === 'function' && _aptGwAddStaffel);
      const container = document.getElementById(`apt-${pre}-staffel-rows`);
      if (!container || !addFn) return;
      let guard = 0;
      while (container.querySelectorAll(`.apt-${pre}-staffel-row`).length < betraege.length && guard++ < 6) {
        const before = container.querySelectorAll(`.apt-${pre}-staffel-row`).length;
        addFn(true);
        if (container.querySelectorAll(`.apt-${pre}-staffel-row`).length === before) break;
      }
      container.querySelectorAll(`.apt-${pre}-staffel-betrag`).forEach((inp, i) => {
        if (betraege[i] !== undefined) inp.value = betraege[i];
      });
    });

    // 7) Dependent recalculations
    if (typeof ccUbRevealFilled === 'function') ccUbRevealFilled('apt-ub');   // Übergabe: show restored Mieter 2/3
    if (typeof _aptUpdateMvGrundDetail === 'function') _aptUpdateMvGrundDetail();
    if (typeof _aptMvCalcStaffelDates  === 'function') _aptMvCalcStaffelDates();
    // Gewerbe: Endet am, Staffel dates and the S3 dates (the values above were set without events)
    if (typeof _aptGwCalcDates === 'function' && document.getElementById('apt-gw-start')) _aptGwCalcDates();
    // Warmmiete / Gesamtmiete lines follow the restored rent (a restored Anfangsmiete stays as it was)
    if (typeof ccfMieteRefresh === 'function' && document.getElementById('ccf-miete')) ccfMieteRefresh();
    { const mvAnf = document.getElementById('apt-mv-staffel-anfang'), mvM = typeof ccfMieteGet === 'function' ? ccfMieteGet() : null;   // n14: follows from the restored Kaltmiete on
      if (mvAnf && mvM) mvAnf.dataset.kref = String(mvM.kalt || 0); }
    const gwAnf = document.getElementById('apt-gw-staffel-anfang'), gwAnfV = gwAnf?.value;
    if (typeof _aptGwCalcGesamt === 'function' && document.getElementById('apt-gw-kalt')) { _aptGwCalcGesamt(); if (gwAnf) gwAnf.value = gwAnfV; }
    if (typeof _aptGwCalcVerl === 'function' && document.getElementById('apt-gw-neue-kalt')?.value) _aptGwCalcVerl('kalt');
  } catch (e) {
    console.warn('[apt draft] restore failed, discarding:', e);
    _aptClearContractDraft();
  }
}

let _aptContractId   = null;
let _aptContractType = null;
let _aptContractRenew = null;   // set when opened from Tenants → Documents → "N. Verlängerung" → Create

/* The apartment as the generator should see it: for a renewal the renewal's own rent
   replaces the asking rent (nothing is saved on the apartment). */
function _aptContractApt(apt) {
  const m = apt && typeof ccfMieteGet === 'function' && apt.id === _aptContractId ? ccfMieteGet() : null;
  if (m && (_aptContractType === 'kurzzeit' || _aptContractType === 'mietvertrag') && apt.zimmer_type !== 'Gewerbefläche') {
    const p = { ...(apt.pricing || {}) };
    if (_aptContractType === 'kurzzeit') {
      if (m.mode === 'pauschal') { p.kurzzeit_pricing = 'pauschal'; p.kurzzeit_kaltmiete = m.total; p.kurzzeit_nk = 0; p._kzNkIncl = m.nk; }
      else { p.kurzzeit_pricing = 'kalt_nk'; p.kurzzeit_kaltmiete = m.kalt; p.kurzzeit_nk = m.nk; }
    }
    else { p.kaltmiete = m.kalt; p.nk_pauschale = m.nk; }
    return { ...apt, pricing: p };
  }
  const rn = _aptContractRenew;
  if (!apt || !rn || rn.aptId !== apt.id) return apt;
  const p = { ...(apt.pricing || {}) };
  if (_aptContractType === 'kurzzeit') {
    if (rn.mode === 'pauschal') { p.kurzzeit_pricing = 'pauschal'; p.kurzzeit_kaltmiete = Number(rn.total) || Number(rn.kalt) || 0; p.kurzzeit_nk = 0;
      if (rn.nkIncl != null) p._kzNkIncl = Number(rn.nkIncl) || 0; }   // Nov 2026: the tenancy's own "davon NK", never the apartment's price
    else { p.kurzzeit_pricing = 'kalt_nk'; p.kurzzeit_kaltmiete = Number(rn.kalt) || 0; p.kurzzeit_nk = Number(rn.nk) || 0;
      p._kzNkIncl = Number(rn.nk) || 0; }   // switched to Pauschal: "davon NK" = the tenancy's NK
  }
  else if (rn.mode === 'pauschal') {   // Pauschal renewal as a Mietvertrag: Kaltmiete = Pauschale − davon NK, NK = davon NK
    const t = Number(rn.total) || Number(rn.kalt) || 0, i = Math.min(Number(rn.nkIncl) || 0, t);
    p.kaltmiete = Math.round((t - i) * 100) / 100; p.nk_pauschale = i;
  }
  else { p.kaltmiete = Number(rn.kalt) || 0; p.nk_pauschale = Number(rn.nk) || 0; }
  return { ...apt, pricing: p };
}
/* Renewal: dates filled in + a note on top saying which rent the contract uses */
function _aptApplyRenew(type, apt) {
  const rn = _aptContractRenew;
  if (!rn || (type !== 'kurzzeit' && type !== 'mietvertrag')) return;
  const pre = type === 'kurzzeit' ? 'apt-cm' : 'apt-mv';
  const set = (id, v) => {
    const el = document.getElementById(id); if (!el || !v) return;
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  set(pre + '-start', rn.start);
  set(pre + '-end', rn.end);   // Mietvertrag: used only if you choose "befristet"
  const t = document.getElementById('aptContractTitleLbl');
  if (t) t.textContent = `${rn.label} \u2014 ${apt.name}`;
}

async function _aptOpenContract(type, aptId, renew) {
  if (typeof ccDismissDraftOffer === 'function') ccDismissDraftOffer();   // you opened a generator yourself
  _aptContractId   = aptId;
  _aptContractType = type;
  _aptContractRenew = renew && renew.aptId === aptId ? renew : null;
  { const b0 = document.getElementById('aptContractBody'); if (b0) b0.innerHTML = ''; }   // no stale Miete block
  const apt = _aptContractApt(appApartments.find(a => a.id === aptId));
  if (!apt) return;

  const p  = apt.pricing    || {};
  const sk = apt.schlussel  || {};

  const typeLbl  = document.getElementById('aptContractTypeLbl');
  const titleLbl = document.getElementById('aptContractTitleLbl');
  const subLbl   = document.getElementById('aptContractSubLbl');
  const body     = document.getElementById('aptContractBody');
  const footer   = document.getElementById('aptContractFooter');

  const aptInfo = [apt.zimmer_type, apt.heizungsart, apt.flaeche_m2 ? ccM2(apt.flaeche_m2) + ' m²' : ''].filter(Boolean).join(' · ');
  subLbl.textContent = aptInfo;
  // the sheet appears at once; the form follows as soon as the tenant data is there
  titleLbl.textContent = apt.name; footer.innerHTML = '';
  body.innerHTML = '<p class="ccf-hint" style="padding:24px 0;text-align:center">Loading…</p>';
  document.getElementById('aptContractOverlay').classList.add('open');

  if (type === 'kurzzeit') {
    typeLbl.textContent  = 'Kurzzeitmiete';
    titleLbl.textContent = apt.name;
    const kzP = _aptKz(p);
    const kzK = ccKaution(_aptKzKautionOpts(p));
    const _kzProfile = await _aptResolveTenantProfile(apt.id);
    body.innerHTML = _aptBodyKurzzeit(apt, p, sk, kzP, null, kzK, _kzProfile);
    footer.innerHTML = `<button class="rm-btn--cancel" id="aptContractCancelBtn">Cancel</button><button class="rm-btn--pdf" id="aptKzPdfBtn"><i class="ti ti-file-text"></i> Draft PDF</button>`;

    setTimeout(() => {
      ['apt-cm-start', 'apt-cm-end'].forEach(id => {
        const el = document.getElementById(id);
        el?.addEventListener('change', _aptKzUpdateKaution);
        el?.addEventListener('input',  _aptKzUpdateKaution);
      });
      document.getElementById('aptKzPdfBtn')?.addEventListener('click', async () => {
        _aptSaveContractDraft();
        const apt2        = _aptContractApt(appApartments.find(a => a.id === _aptContractId));
        if (!apt2) { if (typeof ccCancelPdf === 'function') ccCancelPdf(); return; }
        const t1cm        = _aptReadTenantBlock('cm', 1);
        const mieterName  = t1cm.name;
        const mieterAdr   = t1cm.adr;
        const mieterDob   = t1cm.dob;
        const mieterEmail = t1cm.email;
        const mieterTel   = t1cm.tel;
        const t2cm        = _aptReadTenantBlock('cm', 2);
        const t3cm        = _aptReadTenantBlock('cm', 3);
        const startVal    = document.getElementById('apt-cm-start')?.value;
        const endVal      = document.getElementById('apt-cm-end')?.value;
        const sigVal      = document.getElementById('apt-cm-sig')?.value;
        const kautionVal  = document.getElementById('apt-cm-kaution')?.value;
        const kautionFael = _aptReadKautionFael('cm');
        if (!(await ccConfirmMissingDates([!startVal && 'Mietbeginn', !endVal && 'Mietende']))) return;
        const btn = document.getElementById('aptKzPdfBtn');
        if (btn) { btn.innerHTML = '<i class="ti ti-loader"></i> Generating\u2026'; btn.disabled = true; }
        try {
          if (typeof loadSettings === 'function') await loadSettings();
          if (typeof settingsMissing === 'function' && settingsMissing()) { if (btn) { btn.innerHTML = '<i class="ti ti-file-text"></i> Draft PDF'; btn.disabled = false; } return; }   // never a PDF with blank Vermieter / bank
          const data = _buildRentalKurzzeitData(apt2, appSettings, {
            mieterName, mieterAdr, mieterDob, mieterEmail, mieterTel,
            mieterName2: t2cm.name, mieterAdr2: t2cm.adr, mieterDob2: t2cm.dob, mieterEmail2: t2cm.email, mieterTel2: t2cm.tel,
            mieterName3: t3cm.name, mieterAdr3: t3cm.adr, mieterDob3: t3cm.dob, mieterEmail3: t3cm.email, mieterTel3: t3cm.tel,
            startVal, endVal, sigVal, kautionVal, kautionFael,
          });
          if (typeof ccfContractData === 'function') ccfContractData(data, kautionVal);
          ccBlankFill(data, ['mietbeginn', 'mietende']);   // empty dates → line to fill in by hand
          const html = _renderRentalKurzzeitHTML(data);
          let container = document.getElementById('_pdfRenderContainer');
          if (container) container.remove();
          container = document.createElement('div');
          container.id = '_pdfRenderContainer';
          container.style.cssText = 'position:fixed;top:0;left:-9999px;width:794px;background:#ffffff;z-index:-1;font-size:11.33px;';
          container.innerHTML = html;
          document.body.appendChild(container);
          await document.fonts.ready;
          await new Promise(r => setTimeout(r, 300));
          const filename = ccPdfFileName('Mietvertrag_befristet', apt2.name, mieterName);
          await _aptGenericPdfAction(container, filename, btn, '<i class="ti ti-file-text"></i> Draft PDF');
        } catch(err) {
          console.error('[Kurzzeit PDF]', err);
          alert('PDF generation failed. Please try again.');
          if (btn) { btn.innerHTML = '<i class="ti ti-file-text"></i> Draft PDF'; btn.disabled = false; }
        }
      });
    }, 0);

  } else if (type === 'mietvertrag') {
    const isGewerbe = apt.zimmer_type === 'Gewerbefläche';
    typeLbl.textContent  = isGewerbe ? 'Gewerbemietvertrag' : 'Mietvertrag';
    titleLbl.textContent = apt.name;
    const kalt   = Number(p.kaltmiete) || 0;
    const nk     = Number(p.nk_pauschale) || 0;
    const _mvK    = ccKaution({ contract: isGewerbe ? 'gewerbe' : 'mietvertrag', mode: 'kalt_nk', kalt, nk, rec: p });
    const kaution = _mvK.amount;
    const _mvProfile = await _aptResolveTenantProfile(apt.id);

    if (isGewerbe) {
      body.innerHTML = _aptBodyGewerbe(apt, p, sk, kalt, nk, kaution, _mvProfile);
        footer.innerHTML = `<button class="rm-btn--cancel" id="aptContractCancelBtn">Cancel</button><button class="rm-btn--pdf" id="aptGwPdfBtn"><i class="ti ti-file-text"></i> Draft PDF</button>`;
      setTimeout(() => {
        _aptGwInitInteractions();
        document.getElementById('aptGwPdfBtn')?.addEventListener('click', async () => {
          _aptSaveContractDraft();
          const apt2 = appApartments.find(a => a.id === _aptContractId);
          if (!apt2) { if (typeof ccCancelPdf === 'function') ccCancelPdf(); return; }

          // Read all fields
          const szenario       = document.querySelector('.apt-gw-szenario-btn.active')?.dataset.s || 'S1';
          const nutzungSelect  = document.getElementById('apt-gw-nutzung-select')?.value;
          const nutzungFrei    = document.getElementById('apt-gw-nutzung-frei')?.value.trim();
          const nutzungszweck  = nutzungSelect === 'Sonstige' ? nutzungFrei : nutzungSelect;
          const etage          = apt2.floor || '';
          const moebliert      = document.getElementById('apt-gw-moebliert-btn')?.dataset.mode === 'ja';
          const t1 = _aptReadTenantBlock('gw', 1);
          const mieterName     = t1.name;
          const mieterAdr      = t1.adr;
          const mieterDob      = t1.dob;
          const mieterEmail    = t1.email;
          const mieterTel      = t1.tel;
          const t2 = _aptReadTenantBlock('gw', 2);
          const mieterName2    = t2.name;
          const mieterAdr2     = t2.adr;
          const mieterDob2     = t2.dob;
          const mieterEmail2   = t2.email;
          const mieterTel2     = t2.tel;
          const t3 = _aptReadTenantBlock('gw', 3);
          const mieterName3    = t3.name;
          const mieterAdr3     = t3.adr;
          const mieterDob3     = t3.dob;
          const mieterEmail3   = t3.email;
          const mieterTel3     = t3.tel;
          const startVal       = document.getElementById('apt-gw-start')?.value;
          const festNum        = parseInt(document.getElementById('apt-gw-fest-num')?.value) || 0;
          const festUnit       = document.getElementById('apt-gw-fest-unit')?.value || 'Jahre';
          const kaltmiete      = parseFloat(document.getElementById('apt-gw-kalt')?.value) || 0;
          const nkVZ           = parseFloat(document.getElementById('apt-gw-nk')?.value) || 0;
          const kautionVal     = ccKaution({ contract: 'gewerbe', kalt: kaltmiete, rec: apt2.pricing,
                                   manual: document.getElementById('apt-gw-kaution')?.value }).amount;
          const kautionFael    = _aptReadKautionFael('gw');
          const sigVal         = document.getElementById('apt-gw-sig')?.value;
          const sonderkAn      = document.getElementById('apt-gw-sonderk-btn')?.dataset.mode === 'ja';
          const sonderkEnde    = document.getElementById('apt-gw-sonderk-ende')?.value || '';

          // Validate
          if (!(await ccConfirmMissingDates([!startVal && 'Mietbeginn']))) return;
          if (sonderkAn && !sonderkEnde) {
            alert('Bitte Datum für das vorzeitige Vertragsende wählen (§ 2 Abs. 7).');
            return;
          }
          // S1 fields
          let kuendigungsfrist = 6;
          let staffeln = [];
          let staffelAn = false;
          if (szenario === 'S1') {
            kuendigungsfrist = parseInt(document.getElementById('apt-gw-kuendfrist')?.value) || 6;
          }
          if (szenario === 'S1' || szenario === 'S3') {
            staffelAn = document.getElementById('apt-gw-staffel-btn')?.dataset.mode === 'ja';
            if (staffelAn) {
              const rows = document.querySelectorAll('.apt-gw-staffel-row');
              for (const row of rows) {
                const betrag = parseFloat(row.querySelector('.apt-gw-staffel-betrag')?.value) || 0;
                const datum = row.querySelector('.apt-gw-staffel-datum')?.textContent?.trim();
                staffeln.push({ datum, betrag });
              }
            }
          }

          // S3 fields
          let verlaengerungJahre = 0, ankuendigungMonate = 6, neueKaltmiete = 0;
          if (szenario === 'S3') {
            verlaengerungJahre  = parseInt(document.getElementById('apt-gw-verl-jahre')?.value) || 0;
            ankuendigungMonate  = parseInt(document.getElementById('apt-gw-ankuend')?.value) || 6;
            neueKaltmiete       = parseFloat(document.getElementById('apt-gw-neue-kalt')?.value) || 0;
          }

          const btn = document.getElementById('aptGwPdfBtn');
          if (btn) { btn.innerHTML = '<i class="ti ti-loader"></i> Generating\u2026'; btn.disabled = true; }
          try {
            if (typeof loadSettings === 'function') await loadSettings();
            if (typeof settingsMissing === 'function' && settingsMissing()) { if (btn) { btn.innerHTML = '<i class="ti ti-file-text"></i> Draft PDF'; btn.disabled = false; } return; }   // never a PDF with blank Vermieter / bank
            const data = _buildGewerbeMietvertragData(apt2, appSettings, {
              szenario, nutzungszweck, etage, moebliert,
              mieterName, mieterAdr, mieterDob, mieterEmail, mieterTel,
              mieterName2, mieterAdr2, mieterDob2, mieterEmail2, mieterTel2,
              mieterName3, mieterAdr3, mieterDob3, mieterEmail3, mieterTel3,
              startVal, festNum, festUnit, kaltmiete, nkVZ,
              kautionVal, kautionFael, sigVal,
              sonderkAn, sonderkEnde,
              kuendigungsfrist, staffelAn, staffeln,
              verlaengerungJahre, ankuendigungMonate, neueKaltmiete,
            });
            if (typeof ccfContractData === 'function') ccfContractData(data, document.getElementById('apt-gw-kaution')?.value);
            ccBlankFill(data, ['mietbeginn'].concat(szenario === 'S2' ? ['mietende'] : [], szenario === 'S3' ? ['ankuendigungBis'] : []));
            const html = _renderGewerbeMietvertragHTML(data);
            let container = document.getElementById('_pdfRenderContainer');
            if (container) container.remove();
            container = document.createElement('div');
            container.id = '_pdfRenderContainer';
            container.style.cssText = 'position:fixed;top:0;left:-9999px;width:794px;background:#ffffff;z-index:-1;font-size:11.33px;';
            container.innerHTML = html;
            document.body.appendChild(container);
            await document.fonts.ready;
            await new Promise(r => setTimeout(r, 300));
            const filename = ccPdfFileName('Gewerbemietvertrag', apt2.name, mieterName);
            await _aptGenericPdfAction(container, filename, btn, '<i class="ti ti-file-text"></i> Draft PDF');
          } catch(err) {
            console.error('[Gewerbe PDF]', err);
            alert('PDF generation failed. Please try again.');
            if (btn) { btn.innerHTML = '<i class="ti ti-file-text"></i> Draft PDF'; btn.disabled = false; }
          }
        });
      }, 0);

    } else {
    body.innerHTML = _aptBodyMietvertrag(apt, p, sk, kalt, nk, kaution, _mvProfile);
    footer.innerHTML = `<button class="rm-btn--cancel" id="aptContractCancelBtn">Cancel</button><button class="rm-btn--pdf" id="aptMvPdfBtn"><i class="ti ti-file-text"></i> Draft PDF</button>`;
    setTimeout(() => {
      document.getElementById('aptMvPdfBtn')?.addEventListener('click', async () => {
        _aptSaveContractDraft();
        const apt2              = _aptContractApt(appApartments.find(a => a.id === _aptContractId));
        if (!apt2) { if (typeof ccCancelPdf === 'function') ccCancelPdf(); return; }
        const mieterName        = document.getElementById('apt-mv-name')?.value.trim();
        const mieterAdr         = document.getElementById('apt-mv-adr')?.value.trim();
        const mieterDob         = document.getElementById('apt-mv-dob')?.value.trim();
        const mieterEmail       = document.getElementById('apt-mv-email')?.value.trim();
        const mieterTel         = document.getElementById('apt-mv-tel')?.value.trim() || '';
        const t2 = _aptReadTenantBlock('mv', 2);
        const t3 = _aptReadTenantBlock('mv', 3);
        const startVal          = document.getElementById('apt-mv-start')?.value;
        const sigVal            = document.getElementById('apt-mv-sig')?.value;
        const kautionFael       = _aptReadKautionFael('mv');
        const befristet         = document.getElementById('apt-mv-befristung-btn')?.dataset.mode === 'befristet';
        const endVal            = befristet ? document.getElementById('apt-mv-end')?.value : null;
        const grundVal          = befristet ? (document.querySelector('input[name="apt-mv-grund"]:checked')?.value || '') : '';
        const eigenbedarfPerson = grundVal === 'eigenbedarf' ? document.getElementById('apt-mv-eigenbedarf-person')?.value.trim() : '';
        if (!(await ccConfirmMissingDates([!startVal && 'Mietbeginn', befristet && !endVal && 'Mietende']))) return;
        if (befristet && grundVal === 'eigenbedarf' && !eigenbedarfPerson) {
          alert('Bitte Eigenbedarfsperson angeben (gesetzliche Pflicht).'); return;
        }
        const btn = document.getElementById('aptMvPdfBtn');
        if (btn) { btn.innerHTML = '<i class="ti ti-loader"></i> Generating\u2026'; btn.disabled = true; }
        try {
          if (typeof loadSettings === 'function') await loadSettings();
          if (typeof settingsMissing === 'function' && settingsMissing()) { if (btn) { btn.innerHTML = '<i class="ti ti-file-text"></i> Draft PDF'; btn.disabled = false; } return; }   // never a PDF with blank Vermieter / bank
          const aptRoom = {
            ...apt2,
            name:               apt2.name,
            flaeche_m2:         apt2.flaeche_m2,
            gemeinschaftsraeume: [],
            haustuerschluessel:  apt2.schlussel?.haustuerschluessel ?? 1,
            zimmerschluessel:    apt2.schlussel?.wohnungsschluessel ?? 1,
            briefkastenschluessel: apt2.schlussel?.briefkastenschluessel ?? 0,
            kaltmiete:           apt2.pricing?.kaltmiete,
            nk_pauschale:        apt2.pricing?.nk_pauschale,
            mietvertrag_pricing: 'kalt_nk',
            kaution_override:    apt2.pricing?.kaution_override,
            kaution_default:     apt2.pricing?.kaution_default,
            inventar:            apt2.inventar || [],
          };
          const staffelAn = document.getElementById('apt-mv-staffel-btn')?.dataset.mode === 'ja';
          const staffeln = [];
          if (staffelAn) {
            document.querySelectorAll('.apt-mv-staffel-row').forEach(row => {
              const betrag = parseFloat(row.querySelector('.apt-mv-staffel-betrag')?.value) || 0;
              const datum  = row.querySelector('.apt-mv-staffel-datum')?.textContent?.trim();
              if (betrag && datum && datum !== '—') staffeln.push({ datum, betrag });
            });
          }
          // n14: the Anfangsmiete only counts for a Staffelmiete with steps (as § 4 and Approve) — else the Miete block's Kaltmiete
          const anfangsmiete = staffeln.length ? (parseFloat(document.getElementById('apt-mv-staffel-anfang')?.value) || null) : null;
          const data = _buildRentalMietvertragData(aptRoom, appSettings, {
            mieterName, mieterAdr, mieterDob, mieterEmail, mieterTel, startVal, sigVal,
            mieterName2: t2.name, mieterAdr2: t2.adr, mieterDob2: t2.dob, mieterEmail2: t2.email, mieterTel2: t2.tel,
            mieterName3: t3.name, mieterAdr3: t3.adr, mieterDob3: t3.dob, mieterEmail3: t3.email, mieterTel3: t3.tel,
            befristet, endVal, grundVal, eigenbedarfPerson, kautionFael,
            kautionVal: document.getElementById('apt-mv-kaution')?.value,
            staffelAn, staffeln, anfangsmiete,
          });
          if (typeof ccfContractData === 'function') ccfContractData(data, document.getElementById('apt-mv-kaution')?.value);
          ccBlankFill(data, ['mietbeginn'].concat(data.befristet ? ['mietende'] : []));
          const html = _renderRentalMietvertragHTML(data);
          let container = document.getElementById('_pdfRenderContainer');
          if (container) container.remove();
          container = document.createElement('div');
          container.id = '_pdfRenderContainer';
          container.style.cssText = 'position:fixed;top:0;left:-9999px;width:794px;background:#ffffff;z-index:-1;font-size:11.33px;';
          container.innerHTML = html;
          document.body.appendChild(container);
          await document.fonts.ready;
          await new Promise(r => setTimeout(r, 300));
          const filename = ccPdfFileName('Mietvertrag', apt2.name, mieterName);
          await _aptGenericPdfAction(container, filename, btn, '<i class="ti ti-file-text"></i> Draft PDF');
        } catch(err) {
          console.error('[Mietvertrag PDF]', err);
          alert('PDF error: ' + (err && err.message ? err.message : String(err)));
          if (btn) { btn.innerHTML = '<i class="ti ti-file-text"></i> Draft PDF'; btn.disabled = false; }
        }
      });
      document.getElementById('apt-mv-start')?.addEventListener('input', _aptUpdateMvMonatToggle);
    }, 0);
    } // end Wohnraum else

  } else if (type === 'ueberg') {
    const isEinzug = _aptEuIsEinzug(aptId);
    typeLbl.textContent  = 'Übergabeprotokoll';
    titleLbl.textContent = (isEinzug ? 'Einzug' : 'Auszug') + ' — ' + apt.name;
    const _ubProfile = await _aptResolveTenantProfile(apt.id);
    body.innerHTML = _aptBodyUeberg(apt, sk, isEinzug, _ubProfile);
    footer.innerHTML = `<button class="rm-btn--cancel" id="aptContractCancelBtn">Cancel</button><button class="rm-btn--pdf" id="aptUebergPdfBtn"><i class="ti ti-file-text"></i> Draft PDF</button>`;
    setTimeout(() => {
      document.getElementById('aptUebergPdfBtn')?.addEventListener('click', () => {
        _aptSaveContractDraft();
        aptGenerateUebergPDF(isEinzug);
      });
    }, 0);
  }

  // Wire cancel
  setTimeout(() => {
    document.getElementById('aptContractCancelBtn')?.addEventListener('click', () => {
      _aptClearContractDraft();
      document.getElementById('aptContractOverlay').classList.remove('open');
    });
  }, 0);

  _aptSetupFlow(type, apt);    // For line, Miete block, Draft PDF / Approve (cc-contract-flow.js)
  _aptApplyRenew(type, apt);   // opened from Tenants › Renew → dates of the renewal

  document.getElementById('aptContractOverlay').classList.add('open');
}

document.getElementById('aptContractClose')?.addEventListener('click', () => {
  document.getElementById('aptContractOverlay').classList.remove('open');
});
let _aptContractMouseDownOnOverlay = false;
document.getElementById('aptContractOverlay')?.addEventListener('mousedown', e => {
  _aptContractMouseDownOnOverlay = (e.target === document.getElementById('aptContractOverlay'));
});
document.getElementById('aptContractOverlay')?.addEventListener('click', e => {
  if (_aptContractMouseDownOnOverlay && e.target === document.getElementById('aptContractOverlay')) {
    document.getElementById('aptContractOverlay').classList.remove('open');
  }
  _aptContractMouseDownOnOverlay = false;
});



/* ── CONTRACT FLOW (cc-contract-flow.js) — Apartments generators ──
   Draft PDF = the generator's own PDF (nothing saved). Approve = the same PDF
   + summary → tenant (For), rent history, Staffel, Kaution Soll, Zählerstände,
   Documents › Unsigned.                                                     */
function _aptFlowFields(pfx) {
  const b = (n, sfx) => ({ name: `apt-${pfx}-name${sfx}`, adr: `apt-${pfx}-adr${sfx}`, dob: `apt-${pfx}-dob${sfx}`,
                           email: `apt-${pfx}-email${sfx}`, tel: `apt-${pfx}-tel${sfx}`, wrap: n > 1 ? `apt-${pfx}${n}-wrap` : null });
  return { ...b(1, ''), kaution: `apt-${pfx}-kaution`, t2: b(2, '2'), t3: b(3, '3'), addBtn: `apt-${pfx}-addbtn` };
}
const _APT_UB_FIELDS = { name: 'apt-ub-mieter-name', adr: 'apt-ub-mieter-adr',
  t2: { name: 'apt-ub-mieter-name2', adr: 'apt-ub-mieter-adr2', wrap: 'apt-ub-t2-wrap' },
  t3: { name: 'apt-ub-mieter-name3', adr: 'apt-ub-mieter-adr3', wrap: 'apt-ub-t3-wrap' }, addBtn: 'apt-ub-addbtn' };
function _aptStaffelRows(pfx) {
  if (document.getElementById(`apt-${pfx}-staffel-btn`)?.dataset.mode !== 'ja') return [];
  return [...document.querySelectorAll(`.apt-${pfx}-staffel-row`)].map(row => ({
    betrag: ccfNum(row.querySelector(`.apt-${pfx}-staffel-betrag`)?.value),
    datum: row.querySelector(`.apt-${pfx}-staffel-datum`)?.textContent?.trim() })).filter(x => x.betrag && x.datum && x.datum !== '—');
}
function _aptSetupFlow(type, apt) {
  if (typeof ccfSetupGenerator !== 'function') return;
  const unit = 'apt:' + apt.id;
  const rn = _aptContractRenew;
  const isGw = type === 'mietvertrag' && apt.zimmer_type === 'Gewerbefläche';
  if (type === 'ueberg') {
    const isEinzug = _aptEuIsEinzug(apt.id);
    ccfSetupGenerator({ body: 'aptContractBody', footer: 'aptContractFooter', draftId: 'aptUebergPdfBtn', mode: 'ueberg', unit,
      occasion: isEinzug ? 'einzug' : 'auszug', fields: _APT_UB_FIELDS,
      read: () => {
        const a2 = appApartments.find(a => a.id === _aptContractId) || apt;
        const readings = ccfMetersFromZaehler(a2.zaehler).map(m => ({ meter: m.meter, meter_no: m.no || null, unit: m.unit,
          value: ccfNum(document.getElementById('apt-ub-z-' + m.id)?.value) }));
        return { kind: 'ueberg', occasion: isEinzug ? 'einzug' : 'auszug', room: unit, forId: ccfForValue(),
          date: document.getElementById('apt-ub-datum')?.value || '', newAddress: isEinzug ? '' : (document.getElementById('apt-ub-neue-adr')?.value || '').trim(), readings };
      } });
    return;
  }
  const pfx = type === 'kurzzeit' ? 'cm' : isGw ? 'gw' : 'mv';
  const f = _aptFlowFields(pfx);
  const pr = apt.pricing || {};
  const kz = _aptKz(pr);                                      // Kurzzeit: Pauschal | Kalt + NK, switchable per contract
  const kzTot = kz.mode === 'pauschal' ? kz.total : _aptR2(kz.kalt + kz.nk);
  // "davon NK": a renewal's own NK part (Nov 2026) — else from the apartment's Kaltmiete as before
  const kzInc = pr._kzNkIncl != null ? Math.min(Number(pr._kzNkIncl) || 0, kzTot) : _aptKzNkIncl(pr, kzTot);
  const own = rn && pr._kzNkIncl != null;   // a renewal: both options start from the tenancy's own rent, never the apartment's
  const kzOther = { pauschal: { a: kzTot, b: kzInc },
                    kalt_nk:  { a: kz.mode === 'kalt_nk' ? kz.kalt : own ? _aptR2(kzTot - kzInc) : (Number(pr.kaltmiete) || kz.total),
                                b: kz.mode === 'kalt_nk' ? kz.nk : own ? kzInc : (Number(pr.nk_pauschale) || 0) } };
  const miete = isGw ? null : type === 'kurzzeit' ? {
    // a renewal's "davon NK" never follows the apartment's Kaltmiete (no auto fill) — a new contract's does, as before
    anchor: '.rm-kaution-row', mode: kz.mode, fixedMode: false, pauschTotal: true, nkRef: rn ? null : (Number(pr.kaltmiete) || 0), pre: kzOther,
    kalt: kzOther[kz.mode].a, nk: kzOther[kz.mode].b,
    note: rn ? 'Prefilled with the current rent — type the new one if it changes.' : 'Prefilled from the apartment’s Kurzzeit price — type the price agreed for this stay.',
    onChange: () => { if (typeof _aptKzUpdateKaution === 'function') _aptKzUpdateKaution(); },
  } : {
    anchor: '.rm-kaution-row', mode: 'kalt_nk', fixedMode: true,
    kalt: Number(pr.kaltmiete) || 0,
    nk:   Number(pr.nk_pauschale) || 0,
    note: rn ? 'Prefilled with the current rent — type the new one if it changes.' : 'Prefilled from the apartment’s rent — change it for this contract.',
    onChange: () => {
      if (type === 'kurzzeit') { if (typeof _aptKzUpdateKaution === 'function') _aptKzUpdateKaution(); return; }
      const inp = document.getElementById('apt-mv-kaution'), m = ccfMieteGet();
      if (inp && inp.hasAttribute('data-auto') && m) {
        const a2 = _aptContractApt(appApartments.find(a => a.id === _aptContractId));
        inp.value = ccKaution({ contract: 'mietvertrag', mode: 'kalt_nk', kalt: m.kalt, nk: m.nk, rec: a2.pricing }).amount;
      }
      // n14: the Staffel Anfangsmiete follows the Kaltmiete typed here while it still says the one before (as Gewerbe) —
      // an Anfangsmiete of your own stays
      const anf = document.getElementById('apt-mv-staffel-anfang');
      if (anf && m) {
        const ref = anf.dataset.kref !== undefined ? Number(anf.dataset.kref) : (Number(pr.kaltmiete) || 0);
        if (Math.abs((ccfNum(anf.value) || 0) - ref) < 0.005) anf.value = m.kalt || '';
        anf.dataset.kref = String(m.kalt || 0);
      }
    } };
  // Oct 2026: a new contract — the Kaution follows the Kaltmiete typed here (3× Kalt or the card's individual Kaution);
  // only your own typing stops it. Renewal / existing tenant: ccfSetupGenerator sets their Kaution and stops it.
  const mk = document.getElementById('apt-mv-kaution');
  if (mk && !mk._ccAutoWired) {
    mk._ccAutoWired = true;
    mk.setAttribute('data-auto', '1');
    mk.addEventListener('input', e => { if (e.isTrusted) mk.removeAttribute('data-auto'); });
  }
  ccfSetupGenerator({ body: 'aptContractBody', footer: 'aptContractFooter',
    draftId: type === 'kurzzeit' ? 'aptKzPdfBtn' : isGw ? 'aptGwPdfBtn' : 'aptMvPdfBtn', mode: 'contract', unit, renew: rn,
    fields: f, switchTo: rn && rn.tid ? (type === 'kurzzeit' ? 'mietvertrag' : 'kurzzeit') : null, miete,
    read: () => {
      const v = id => document.getElementById(id)?.value || '';
      let rent, start, end, staffel = [];
      const gwSz = isGw ? document.querySelector('.apt-gw-szenario-btn.active')?.dataset.s : null;
      if (isGw) {
        const k = ccfNum(v('apt-gw-kalt')) || 0, n = ccfNum(v('apt-gw-nk')) || 0;
        rent = { mode: 'kalt_nk', kalt: k, nk: n, total: k + n };
        start = v('apt-gw-start');
        // S2 ends on its own: Mietbeginn + Festlaufzeit − 1 day (the same maths as the PDF and "Endet am").
        // S1 / S3 run on after that date (it is only the Mindestlaufzeit) → no Contract end.
        end = gwSz === 'S2' ? _aptGwEndIso(start, parseInt(v('apt-gw-fest-num')) || 0, v('apt-gw-fest-unit') || 'Jahre') : null;
        staffel = gwSz === 'S1' || gwSz === 'S3' ? _aptStaffelRows('gw') : [];   // S2 has no Staffel in the contract
      } else {
        rent = ccfMieteGet() || { mode: 'kalt_nk', kalt: 0, nk: 0, total: 0 };
        start = v(`apt-${pfx}-start`);
        if (type === 'kurzzeit') end = v('apt-cm-end');
        else {
          end = document.getElementById('apt-mv-befristung-btn')?.dataset.mode === 'befristet' ? v('apt-mv-end') : null;
          staffel = _aptStaffelRows('mv');
          const anf = ccfNum(v('apt-mv-staffel-anfang'));
          if (staffel.length && anf > 0) rent = { ...rent, kalt: anf, total: anf + rent.nk };
        }
      }
      return { kind: 'contract', ctype: type === 'kurzzeit' ? 'kurzzeit' : 'mietvertrag', room: unit, forId: ccfForValue(), renew: rn,
        tenant: ccfReadTenant(f), coTenants: ccfReadCoTenants(f), start, end, rent, staffel, staffelTable: 'rnt_staffelmiete_history',
        first_month: 'anteilig', last_month: 'anteilig',
        endLabel: isGw ? 'the Festlaufzeit' : undefined,   // Gewerbe has no Mietende field — its end comes from the Festlaufzeit
        needsEnd: isGw ? gwSz === 'S2' : (type === 'kurzzeit' || document.getElementById('apt-mv-befristung-btn')?.dataset.mode === 'befristet'),   // #37
        docLabel: isGw ? 'Gewerbemietvertrag' : type === 'kurzzeit' ? 'Mietvertrag befristet' : 'Mietvertrag' };
    } });
}

/* ── CONTRACT BODY: KURZZEIT ─────────────────────────────── */
function _aptBodyKurzzeit(apt, p, sk, kzP, _unused, kzK, profile = {}) {
  const tenant1 = profile.tenant1 || { firstName: profile.firstName, lastName: profile.lastName, email: profile.email, phone: profile.phone, birthday: profile.birthday, address: profile.address };
  const tenant2 = profile.tenant2 || null;
  const tenant3 = profile.tenant3 || null;
  const rentDisplay = kzP.mode === 'pauschal'
    ? `${aptFmtEURCompact(kzP.total)} pauschal / Monat`
    : `${aptFmtEURCompact(kzP.kalt)} kalt + ${aptFmtEURCompact(kzP.nk)} NK / Monat`;

  return `
    <div class="rm-prefilled">
      <div class="rm-prefilled__title">Pre-filled from apartment</div>
      <div class="rm-pre-row"><span>Apartment</span><span>${aptEsc(apt.name)}</span></div>
      <div class="rm-pre-row"><span>Adresse</span><span>${aptEsc(apt.adresse || '—')}</span></div>
      <div class="rm-pre-row"><span>PLZ / Ort</span><span>${aptEsc(apt.plz_ort || '—')}</span></div>
      <div class="rm-pre-row"><span>Etage</span><span>${aptEsc(apt.floor || '—')}</span></div>
      <div class="rm-pre-row"><span>Gerichtsstand</span><span>${aptEsc(apt.gerichtsstand || '—')}</span></div>
      <div class="rm-pre-row"><span>Unterzeichnung</span><span>${aptEsc(apt.unterschrift_ort || '—')}</span></div>
      <div class="rm-pre-row"><span>Size</span><span>${apt.flaeche_m2 ? ccM2(apt.flaeche_m2) + ' m²' : '—'}</span></div>
      <div class="rm-pre-row"><span>Miete</span><span>${rentDisplay}</span></div>
      <div class="rm-pre-row"><span>Schlüssel</span><span>Haustür ×${sk.haustuerschluessel ?? 1} · Wohnung ×${sk.wohnungsschluessel ?? 1}</span></div>
    </div>

    <div class="rm-kaution-row" style="align-items:flex-end;gap:12px">
      <div>
        <div class="rm-kaution-lbl">Kaution</div>
        <div class="rm-kaution-rule" id="apt-cm-kaution-rule">${aptEsc(kzK.rule)}</div>
      </div>
      <input class="rm-input" id="apt-cm-kaution" type="number" data-cc-num="2" style="width:90px;text-align:right;font-size:13px" value="${kzK.amount}" placeholder="€" data-auto="1" oninput="this.removeAttribute('data-auto')"/>
    </div>

    ${_aptTenantBlockHTML('cm', 1, tenant1, { required: true, aptName: apt.name })}
    ${_aptTenantBlockHTML('cm', 2, tenant2, { required: false })}
    ${_aptTenantBlockHTML('cm', 3, tenant3, { required: false })}
    ${_aptAddTenantBtnHTML('cm', tenant2, tenant3)}
    <div class="rm-field-row" style="margin-bottom:10px">
      <div class="rm-field"><label>Mietbeginn *</label><input class="rm-input" id="apt-cm-start" type="date" onclick="try{this.showPicker()}catch(e){}"/></div>
      <div class="rm-field"><label>Mietende *</label><input class="rm-input" id="apt-cm-end" type="date" onclick="try{this.showPicker()}catch(e){}"/></div>
    </div>
    <div class="rm-field"><label>Unterzeichnungsdatum <span style="font-size:9px;color:var(--cc-stone);text-transform:none;letter-spacing:0">(optional)</span></label><input class="rm-input" id="apt-cm-sig" type="date" onclick="try{this.showPicker()}catch(e){}"/></div>`;
}


/* ── CONTRACT BODY: MIETVERTRAG ──────────────────────────── */
function _aptBodyMietvertrag(apt, p, sk, kalt, nk, kaution, profile = {}) {
  const tenant1 = profile.tenant1 || { firstName: profile.firstName, lastName: profile.lastName, email: profile.email, phone: profile.phone, birthday: profile.birthday, address: profile.address };
  const tenant2 = profile.tenant2 || null;
  const tenant3 = profile.tenant3 || null;
  return `
    <div class="rm-prefilled">
      <div class="rm-prefilled__title">Pre-filled from apartment</div>
      <div class="rm-pre-row"><span>Apartment</span><span>${aptEsc(apt.name)}</span></div>
      <div class="rm-pre-row"><span>Adresse</span><span>${aptEsc(apt.adresse || '—')}</span></div>
      <div class="rm-pre-row"><span>PLZ / Ort</span><span>${aptEsc(apt.plz_ort || '—')}</span></div>
      <div class="rm-pre-row"><span>Etage</span><span>${aptEsc(apt.floor || '—')}</span></div>
      <div class="rm-pre-row"><span>Gerichtsstand</span><span>${aptEsc(apt.gerichtsstand || '—')}</span></div>
      <div class="rm-pre-row"><span>Unterzeichnung</span><span>${aptEsc(apt.unterschrift_ort || '—')}</span></div>
      <div class="rm-pre-row"><span>Miete</span><span>${aptFmtEURCompact(kalt)} kalt + ${aptFmtEURCompact(nk)} NK</span></div>
      <div class="rm-pre-row"><span>Gesamtmiete</span><span>${aptFmtEURCompact(kalt + nk)} / Monat</span></div>
      <div class="rm-pre-row"><span>Schlüssel</span><span>Haustür ×${sk.haustuerschluessel ?? 1} · Wohnung ×${sk.wohnungsschluessel ?? 1}</span></div>
    </div>

    <div class="rm-kaution-row" style="align-items:flex-end;gap:12px">
      <div>
        <div class="rm-kaution-lbl">Kaution (§ 551 BGB)</div>
        <div class="rm-kaution-rule">${ccKautionOverride(p) !== null ? 'Individuelle Kaution (Karte)' : '3 × Kaltmiete'}</div>
      </div>
      <input class="rm-input" id="apt-mv-kaution" type="number" data-cc-num="2" style="width:90px;text-align:right;font-size:13px" value="${kaution}" placeholder="€"/>
    </div>

    ${_aptTenantBlockHTML('mv', 1, tenant1, { required: true, aptName: apt.name })}
    ${_aptTenantBlockHTML('mv', 2, tenant2, { required: false })}
    ${_aptTenantBlockHTML('mv', 3, tenant3, { required: false })}
    ${_aptAddTenantBtnHTML('mv', tenant2, tenant3)}

    <div class="rm-fields-title" style="margin-top:6px">Mietzeit</div>
    <div class="rm-field"><label>Mietbeginn *</label><input class="rm-input" id="apt-mv-start" type="date" onclick="try{this.showPicker()}catch(e){}" oninput="_aptMvCalcStaffelDates()"/></div>

    <div class="rm-field--toggle">
      <div class="rm-toggle-row">
        <div>
          <div class="rm-toggle-label">Befristet</div>
          <div class="rm-toggle-sub" id="apt-mv-befristung-sub">Unbefristet</div>
        </div>
        <button type="button" class="rm-pill-toggle" id="apt-mv-befristung-btn" data-mode="unbefristet" onclick="_aptToggleMvBefristung()">
          <span class="rm-pill-toggle__track"><span class="rm-pill-toggle__knob"></span></span>
          <span class="rm-pill-toggle__lbl" id="apt-mv-befristung-lbl">Nein</span>
        </button>
      </div>
    </div>

    <div id="apt-mv-befristung-details" style="display:none">
      <div class="rm-field"><label>Mietende *</label><input class="rm-input" id="apt-mv-end" type="date" onclick="try{this.showPicker()}catch(e){}"/></div>
      <div class="rm-field">
        <label>Befristungsgrund (§ 575 BGB — Pflicht)</label>
        <div style="display:flex;flex-direction:column;gap:7px;margin-top:4px">
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:300;color:var(--cc-charcoal);text-transform:none;letter-spacing:0">
            <input type="radio" name="apt-mv-grund" value="eigenbedarf" checked style="accent-color:var(--cc-ink)" onchange="_aptUpdateMvGrundDetail()"/> Eigenbedarf
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:300;color:var(--cc-charcoal);text-transform:none;letter-spacing:0">
            <input type="radio" name="apt-mv-grund" value="abriss" style="accent-color:var(--cc-ink)" onchange="_aptUpdateMvGrundDetail()"/> Abriss / wesentliche Umbaumaßnahmen
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:300;color:var(--cc-charcoal);text-transform:none;letter-spacing:0">
            <input type="radio" name="apt-mv-grund" value="dienst" style="accent-color:var(--cc-ink)" onchange="_aptUpdateMvGrundDetail()"/> Dienstwohnung
          </label>
        </div>
      </div>
      <div class="rm-field" id="apt-mv-eigenbedarf-wrap">
        <label>Eigenbedarfsperson * <span style="font-size:9px;color:var(--cc-stone);text-transform:none;letter-spacing:0;font-weight:400">(Pflicht nach BGH)</span></label>
        <input class="rm-input" id="apt-mv-eigenbedarf-person" placeholder="z.B. Tochter des Vermieters…"/>
      </div>
    </div>

    <div class="rm-field" style="margin-top:4px">
      <label>Unterzeichnungsdatum <span style="font-size:9px;color:var(--cc-stone);text-transform:none;letter-spacing:0">(optional)</span></label>
      <input class="rm-input" id="apt-mv-sig" type="date" onclick="try{this.showPicker()}catch(e){}"/>
    </div>

    <div id="apt-mv-staffel-wrap" style="margin-top:6px;">
      <div class="rm-field--toggle">
        <div class="rm-toggle-row">
          <div>
            <div class="rm-toggle-label">Staffelmiete</div>
            <div class="rm-toggle-sub" id="apt-mv-staffel-sub">Keine Staffelung</div>
          </div>
          <button type="button" class="rm-pill-toggle" id="apt-mv-staffel-btn" data-mode="nein" onclick="_aptMvToggleStaffel()">
            <span class="rm-pill-toggle__track"><span class="rm-pill-toggle__knob"></span></span>
            <span class="rm-pill-toggle__lbl" id="apt-mv-staffel-lbl">Nein</span>
          </button>
        </div>
      </div>
      <div id="apt-mv-staffel-body" style="display:none">
        <div class="rm-field-row" style="margin-bottom:8px;">
          <div class="rm-field">
            <label>Intervall</label>
            <div style="display:flex;align-items:center;gap:8px;">
              <input class="rm-input" id="apt-mv-staffel-intervall" type="number" min="1" value="2" style="width:60px;-webkit-appearance:textfield;appearance:textfield;" oninput="_aptMvCalcStaffelDates()"/>
              <span style="font-size:12px;color:var(--cc-stone);">Jahr(e)</span>
            </div>
          </div>
        </div>
        <div style="font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--cc-stone);margin-bottom:6px;">Anfangsmiete</div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <input class="rm-input" id="apt-mv-staffel-anfang" type="number" data-cc-num="2" step="0.01" value="${kalt||''}" placeholder="800,00" style="width:120px;-webkit-appearance:textfield;appearance:textfield;"/>
          <span style="font-size:11px;color:var(--cc-stone);">€ / Monat</span>
          <span style="font-size:11px;color:var(--cc-taupe);" id="apt-mv-staffel-anfang-ab">ab Mietbeginn</span>
        </div>
        <div id="apt-mv-staffel-rows"></div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap;">
          <button type="button" id="apt-mv-staffel-add-btn" onclick="_aptMvAddStaffel()" disabled style="font-size:11px;padding:4px 12px;border-radius:20px;border:.5px solid var(--cc-rule);background:none;cursor:not-allowed;font-family:inherit;color:var(--cc-stone);opacity:.5;">+ Staffel</button>
          <button type="button" id="apt-mv-staffel-remove-btn" onclick="_aptMvRemoveStaffel()" style="font-size:11px;padding:4px 12px;border-radius:20px;border:.5px solid var(--cc-rule);background:none;cursor:not-allowed;font-family:inherit;color:var(--cc-stone);opacity:.5;">− Staffel</button>
          <span id="apt-mv-staffel-add-hint" style="font-size:10.5px;color:var(--cc-stone);font-style:italic;">Bitte zuerst Mietbeginn ausfüllen</span>
        </div>
      </div>
    </div>`;
}


/* ── WOHNUNGEN: Staffelmiete Toggle / Calc / Add / Remove ── */
function _aptMvToggleStaffel() {
  const btn  = document.getElementById('apt-mv-staffel-btn');
  const lbl  = document.getElementById('apt-mv-staffel-lbl');
  const sub  = document.getElementById('apt-mv-staffel-sub');
  const body = document.getElementById('apt-mv-staffel-body');
  if (!btn) return;
  const on = btn.dataset.mode === 'nein';
  btn.dataset.mode = on ? 'ja'   : 'nein';
  lbl.textContent  = on ? 'Ja'   : 'Nein';
  sub.textContent  = on ? 'Aktiv': 'Keine Staffelung';
  if (body) body.style.display = on ? '' : 'none';
  if (on) {
    // Ensure 4 staffel rows are open by default (add() caps at 4, so this tops up)
    for (let i = 0; i < 4; i++) _aptMvAddStaffel(true);
  }
}

function _aptMvCalcStaffelDates() {
  const startVal  = document.getElementById('apt-mv-start')?.value;
  const intervall = parseInt(document.getElementById('apt-mv-staffel-intervall')?.value) || 1;
  // first step = Mietbeginn + intervall, then every <intervall> years after the step before (YYYY-MM-DD, any time zone)
  const startIso     = startVal ? ccfIso(startVal) : null;
  const staffelStart = startIso ? ccfAddYears(startIso, intervall) : null;
  const addBtn  = document.getElementById('apt-mv-staffel-add-btn');
  const addHint = document.getElementById('apt-mv-staffel-add-hint');
  if (addBtn) {
    addBtn.disabled      = !staffelStart;
    addBtn.style.cursor  = staffelStart ? 'pointer'            : 'not-allowed';
    addBtn.style.color   = staffelStart ? 'var(--cc-charcoal)' : 'var(--cc-stone)';
    addBtn.style.opacity = staffelStart ? '1'                  : '.5';
  }
  if (addHint) addHint.style.display = staffelStart ? 'none' : '';
  const remBtn = document.getElementById('apt-mv-staffel-remove-btn');
  if (remBtn) {
    const canRemove = document.querySelectorAll('.apt-mv-staffel-row').length > 0;
    remBtn.style.color   = canRemove ? 'var(--cc-charcoal)' : 'var(--cc-stone)';
    remBtn.style.cursor  = canRemove ? 'pointer'            : 'not-allowed';
    remBtn.style.opacity = canRemove ? '1'                  : '.5';
  }
  if (staffelStart) {
    const rows  = document.querySelectorAll('.apt-mv-staffel-row');
    const dates = ccfStaffelDates(staffelStart, intervall, rows.length);
    rows.forEach((row, i) => {
      const dateLbl = row.querySelector('.apt-mv-staffel-datum');
      if (dateLbl) dateLbl.textContent = ccfFmt(dates[i]);
    });
  } else document.querySelectorAll('.apt-mv-staffel-datum').forEach(l => { l.textContent = '\u2014'; });   // no Mietbeginn → no old dates
}

function _aptMvAddStaffel(force) {
  const startVal = document.getElementById('apt-mv-start')?.value;
  if (!force && !startVal) return;
  const container = document.getElementById('apt-mv-staffel-rows');
  if (!container) return;
  const count = container.querySelectorAll('.apt-mv-staffel-row').length;
  if (count >= 4) return;
  const miete = Number(document.getElementById('apt-mv-staffel-anfang')?.value) || 0;
  const row = document.createElement('div');
  row.className = 'apt-mv-staffel-row';
  row.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:8px;';
  row.innerHTML = `
    <input class="rm-input apt-mv-staffel-betrag" type="number" data-cc-num="2" step="0.01"
      placeholder="${miete ? (miete + (count+1)*10).toFixed(2) : (800 + count*10) + '.00'}"
      style="width:120px;-webkit-appearance:textfield;appearance:textfield;"/>
    <span style="font-size:11px;color:var(--cc-stone);">€ ab</span>
    <span class="apt-mv-staffel-datum" style="font-size:11px;font-weight:500;color:var(--cc-charcoal);">—</span>`;
  container.appendChild(row);
  _aptMvCalcStaffelDates();
}

function _aptMvRemoveStaffel() {
  const container = document.getElementById('apt-mv-staffel-rows');
  if (!container) return;
  const rows = container.querySelectorAll('.apt-mv-staffel-row');
  if (rows.length > 0) rows[rows.length - 1].remove();
  _aptMvCalcStaffelDates();
}


/* ══════════════════════════════════════════════════════════════
   GEWERBEMIETVERTRAG — MODAL BODY + INTERACTIONS
══════════════════════════════════════════════════════════════ */

function _aptBodyGewerbe(apt, p, sk, kalt, nk, kaution, profile = {}) {
  const kaltFmt = n => Number(n||0).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' €';
  const schluessel = `Haustür \u00d7${sk.haustuerschluessel??1} \u00b7 Mietfläche \u00d7${sk.wohnungsschluessel??1}`;

  return `
    <div class="rm-prefilled">
      <div class="rm-prefilled__title">Pre-filled from apartment</div>
      <div class="rm-pre-row"><span>Name</span><span>${aptEsc(apt.name)}</span></div>
      <div class="rm-pre-row"><span>Adresse</span><span>${aptEsc(apt.adresse||'—')}</span></div>
      <div class="rm-pre-row"><span>PLZ / Ort</span><span>${aptEsc(apt.plz_ort||'—')}</span></div>
      <div class="rm-pre-row"><span>Fläche</span><span>${apt.flaeche_m2?ccM2(apt.flaeche_m2)+' m²':'—'}</span></div>
      <div class="rm-pre-row"><span>Kaltmiete</span><span>${kaltFmt(kalt)}</span></div>
      <div class="rm-pre-row"><span>Gerichtsstand</span><span>${aptEsc(apt.gerichtsstand||'—')}</span></div>
      <div class="rm-pre-row"><span>Schlüssel</span><span>${aptEsc(schluessel)}</span></div>
    </div>

    <div class="rm-fields-title">Vertragsmodell</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">
      <button type="button" class="apt-gw-szenario-btn active" data-s="S1"
        onclick="_aptGwSetSzenario('S1')"
        style="font-size:11px;padding:5px 12px;border-radius:20px;border:.5px solid var(--cc-charcoal);background:var(--cc-charcoal);color:#fff;cursor:pointer;font-family:inherit;">
        S1 · Mindestlaufzeit
      </button>
      <button type="button" class="apt-gw-szenario-btn" data-s="S2"
        onclick="_aptGwSetSzenario('S2')"
        style="font-size:11px;padding:5px 12px;border-radius:20px;border:.5px solid var(--cc-rule);background:none;color:var(--cc-charcoal);cursor:pointer;font-family:inherit;">
        S2 · Befristet Ende
      </button>
      <button type="button" class="apt-gw-szenario-btn" data-s="S3"
        onclick="_aptGwSetSzenario('S3')"
        style="font-size:11px;padding:5px 12px;border-radius:20px;border:.5px solid var(--cc-rule);background:none;color:var(--cc-charcoal);cursor:pointer;font-family:inherit;">
        S3 · Verlängerungsoption
      </button>
    </div>

    <div class="rm-fields-title">Mietobjekt</div>
    <div class="rm-field">
      <label>Nutzungszweck</label>
      <select class="rm-input" id="apt-gw-nutzung-select" onchange="_aptGwNutzungChange()">
        <option value="">— bitte wählen —</option>
        <option>Büro / Bürofläche</option>
        <option>Praxis / Gesundheitswesen</option>
        <option>Einzelhandel</option>
        <option>Lager / Logistik</option>
        <option>Gastronomie</option>
        <option>Ausstellungsfläche</option>
        <option>Produktion / Werkstatt</option>
        <option>Sonstige</option>
      </select>
    </div>
    <div class="rm-field" id="apt-gw-nutzung-frei-wrap" style="display:none;">
      <label>Nutzungszweck (Freitext) <span style="color:#c0392b;font-weight:700;">*</span></label>
      <input class="rm-input" id="apt-gw-nutzung-frei" placeholder="z.B. Kosmetikstudio…"/>
    </div>
    <div class="rm-field--toggle">
      <div class="rm-toggle-row">
        <div>
          <div class="rm-toggle-label">Möbliert</div>
          <div class="rm-toggle-sub" id="apt-gw-moebliert-sub">Ohne Inventar</div>
        </div>
        <button type="button" class="rm-pill-toggle" id="apt-gw-moebliert-btn" data-mode="nein" onclick="_aptGwToggleMoebliert()">
          <span class="rm-pill-toggle__track"><span class="rm-pill-toggle__knob"></span></span>
          <span class="rm-pill-toggle__lbl" id="apt-gw-moebliert-lbl">Nein</span>
        </button>
      </div>
    </div>

    ${_aptTenantBlockHTML('gw', 1, profile.tenant1 || { firstName: profile.firstName, lastName: profile.lastName, email: profile.email, phone: profile.phone, birthday: profile.birthday, address: profile.address }, { required: true, aptName: apt.name })}
    ${_aptTenantBlockHTML('gw', 2, profile.tenant2 || null, { required: false })}
    ${_aptTenantBlockHTML('gw', 3, profile.tenant3 || null, { required: false })}
    ${_aptAddTenantBtnHTML('gw', profile.tenant2, profile.tenant3)}
    <div class="rm-fields-title" style="margin-top:6px;">Mietzeit</div>
    <div class="rm-field"><label>Mietbeginn</label><input class="rm-input" id="apt-gw-start" type="date" onclick="try{this.showPicker()}catch(e){}" oninput="_aptGwCalcDates()"/></div>
    <div class="rm-field-row">
      <div class="rm-field">
        <label>Festlaufzeit</label>
        <input class="rm-input" id="apt-gw-fest-num" type="number" min="1" placeholder="2" style="-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcDates()"/>
      </div>
      <div class="rm-field">
        <label>&nbsp;</label>
        <select class="rm-input" id="apt-gw-fest-unit" onchange="_aptGwCalcDates()">
          <option value="Jahre">Jahre</option>
          <option value="Monate">Monate</option>
        </select>
      </div>
    </div>
    <div id="apt-gw-enddatum-display" style="font-size:12px;color:var(--cc-taupe);margin-bottom:12px;display:none;">
      Endet am: <strong id="apt-gw-enddatum-val"></strong>
    </div>

    <div id="apt-gw-s1-fields">
      <div class="rm-field">
        <label>Kündigungsfrist danach</label>
        <div style="display:flex;align-items:center;gap:8px;">
          <input class="rm-input" id="apt-gw-kuendfrist" type="number" min="1" value="6" style="width:70px;-webkit-appearance:textfield;appearance:textfield;"/>
          <span style="font-size:12px;color:var(--cc-stone);">Monate zum Quartalsende</span>
        </div>
      </div>
    </div>

    <div id="apt-gw-s3-fields" style="display:none;">
      <div class="rm-field-row">
        <div class="rm-field">
          <label>Verlängerung um</label>
          <input class="rm-input" id="apt-gw-verl-jahre" type="number" min="1" placeholder="2" style="-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcDates()"/>
        </div>
        <div class="rm-field">
          <label>&nbsp;</label>
          <input class="rm-input" value="Jahre" disabled style="color:var(--cc-stone);background:var(--cc-bg);"/>
        </div>
      </div>
      <div class="rm-field">
        <label>Ankündigungsfrist</label>
        <div style="display:flex;align-items:center;gap:8px;">
          <input class="rm-input" id="apt-gw-ankuend" type="number" min="1" value="6" style="width:70px;-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcDates()"/>
          <span style="font-size:12px;color:var(--cc-stone);">Monate vor Ende</span>
        </div>
      </div>
      <div id="apt-gw-s3-dates-display" style="display:none;margin-bottom:12px;background:var(--cc-bg);border:var(--cc-border);border-radius:var(--cc-r-sm);padding:10px 12px;">
        <div style="font-size:11px;color:var(--cc-stone);margin-bottom:4px;">Mieter muss bis: <strong id="apt-gw-ankuend-display"></strong> mitteilen</div>
        <div style="font-size:11px;color:var(--cc-stone);">Verlängerung bis: <strong id="apt-gw-verl-bis-display"></strong></div>
      </div>
      <div class="rm-field-row">
        <div class="rm-field">
          <label>Neue Kaltmiete</label>
          <input class="rm-input" id="apt-gw-neue-kalt" type="number" data-cc-num="2" step="0.01" placeholder="950,00" style="-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcVerl('kalt')"/>
        </div>
        <div class="rm-field">
          <label>oder Erhöhung %</label>
          <input class="rm-input" id="apt-gw-erhöhung-pct" type="number" data-cc-num="auto" step="0.1" placeholder="5" style="-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcVerl('pct')"/>
        </div>
      </div>
      <div id="apt-gw-neue-kalt-display" style="font-size:12px;color:var(--cc-taupe);margin-bottom:12px;display:none;">
        Neue Gesamtmiete ab Verlängerung: <strong id="apt-gw-neue-gesamt-val"></strong>
      </div>
    </div>

    <div id="apt-gw-staffel-wrap">
      <div class="rm-field--toggle" style="margin-top:6px;">
        <div class="rm-toggle-row">
          <div>
            <div class="rm-toggle-label">Staffelmiete</div>
            <div class="rm-toggle-sub" id="apt-gw-staffel-sub">Aktiv</div>
          </div>
          <button type="button" class="rm-pill-toggle" id="apt-gw-staffel-btn" data-mode="ja" onclick="_aptGwToggleStaffel()">
            <span class="rm-pill-toggle__track"><span class="rm-pill-toggle__knob"></span></span>
            <span class="rm-pill-toggle__lbl" id="apt-gw-staffel-lbl">Ja</span>
          </button>
        </div>
      </div>
      <div id="apt-gw-staffel-body">
        <div class="rm-field-row" style="margin-bottom:8px;">
          <div class="rm-field">
            <label>Intervall</label>
            <div style="display:flex;align-items:center;gap:8px;">
              <input class="rm-input" id="apt-gw-staffel-intervall" type="number" min="1" value="2" style="width:60px;-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcDates()"/>
              <span style="font-size:12px;color:var(--cc-stone);">Jahr(e)</span>
            </div>
          </div>
        </div>
        <div style="font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--cc-stone);margin-bottom:6px;">Anfangsmiete (während Festlaufzeit)</div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <input class="rm-input" id="apt-gw-staffel-anfang" type="number" data-cc-num="2" step="0.01" value="${kalt||''}" placeholder="800,00" style="width:120px;-webkit-appearance:textfield;appearance:textfield;"/>
          <span style="font-size:11px;color:var(--cc-stone);">€ / Monat</span>
          <span style="font-size:11px;color:var(--cc-taupe);" id="apt-gw-staffel-anfang-ab">ab Mietbeginn</span>
        </div>
        <div id="apt-gw-staffel-rows"></div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap;">
          <button type="button" id="apt-gw-staffel-add-btn" onclick="_aptGwAddStaffel()" disabled style="font-size:11px;padding:4px 12px;border-radius:20px;border:.5px solid var(--cc-rule);background:none;cursor:not-allowed;font-family:inherit;color:var(--cc-stone);opacity:.5;">+ Staffel</button>
          <button type="button" id="apt-gw-staffel-remove-btn" onclick="_aptGwRemoveStaffel()" style="font-size:11px;padding:4px 12px;border-radius:20px;border:.5px solid var(--cc-rule);background:none;cursor:not-allowed;font-family:inherit;color:var(--cc-stone);opacity:.5;">− Staffel</button>
          <span id="apt-gw-staffel-add-hint" style="font-size:10.5px;color:var(--cc-stone);font-style:italic;">Bitte zuerst Mietbeginn &amp; Festlaufzeit ausfüllen</span>
        </div>
      </div>
    </div>

    <div class="rm-fields-title" style="margin-top:10px;">Miete &amp; Kaution</div>
    <div class="rm-field-row">
      <div class="rm-field">
        <label>Kaltmiete</label>
        <input class="rm-input" id="apt-gw-kalt" type="number" data-cc-num="2" step="0.01" value="${kalt||''}" placeholder="800,00" style="-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcGesamt()"/>
      </div>
      <div class="rm-field">
        <label>Nebenkosten VZ</label>
        <input class="rm-input" id="apt-gw-nk" type="number" data-cc-num="2" step="0.01" value="${nk||''}" placeholder="150,00" style="-webkit-appearance:textfield;appearance:textfield;" oninput="_aptGwCalcGesamt()"/>
      </div>
    </div>
    <div id="apt-gw-gesamt-display" style="font-size:12px;color:var(--cc-taupe);margin-bottom:12px;">
      Gesamtmiete: <strong id="apt-gw-gesamt-val">${kalt||nk ? aptFmtEURCompact((kalt||0)+(nk||0)) : '—'}</strong> / Monat
    </div>
    <div class="rm-field">
      <label>Kaution</label>
      <input class="rm-input" id="apt-gw-kaution" type="number" data-cc-num="2" step="0.01" value="${kaution || ''}" placeholder="3 × Kaltmiete" data-auto="1" oninput="this.removeAttribute('data-auto')" style="-webkit-appearance:textfield;appearance:textfield;"/>
    </div>

    <div class="rm-field--toggle">
      <div class="rm-toggle-row">
        <div>
          <div class="rm-toggle-label">Sonderkündigungsrecht (§ 2 Abs. 7)</div>
          <div class="rm-toggle-sub" id="apt-gw-sonderk-sub">Ohne Klausel Nutzungserweiterung</div>
        </div>
        <button type="button" class="rm-pill-toggle" id="apt-gw-sonderk-btn" data-mode="nein" onclick="_aptGwToggleSonderk()">
          <span class="rm-pill-toggle__track"><span class="rm-pill-toggle__knob"></span></span>
          <span class="rm-pill-toggle__lbl" id="apt-gw-sonderk-lbl">Nein</span>
        </button>
      </div>
    </div>
    <div class="rm-field" id="apt-gw-sonderk-ende-wrap" style="display:none;">
      <label>Vorzeitiges Vertragsende bei Versagung <span style="font-size:9px;color:var(--cc-stone);text-transform:none;letter-spacing:0;">(z.B. 31.07.2027)</span></label>
      <input class="rm-input" id="apt-gw-sonderk-ende" type="date" onclick="try{this.showPicker()}catch(e){}"/>
    </div>

    <div class="rm-field" style="margin-top:4px;">
      <label>Unterzeichnungsdatum <span style="font-size:9px;color:var(--cc-stone);text-transform:none;letter-spacing:0;">(optional)</span></label>
      <input class="rm-input" id="apt-gw-sig" type="date" onclick="try{this.showPicker()}catch(e){}"/>
    </div>`;
}

/* ── GEWERBE: Szenario Switch ─────────────────────────── */
function _aptGwSetSzenario(s) {
  document.querySelectorAll('.apt-gw-szenario-btn').forEach(btn => {
    const active = btn.dataset.s === s;
    btn.style.background    = active ? 'var(--cc-charcoal)' : 'none';
    btn.style.color         = active ? '#fff' : 'var(--cc-charcoal)';
    btn.style.borderColor   = active ? 'var(--cc-charcoal)' : 'var(--cc-rule)';
    btn.classList.toggle('active', active);   // the PDF + date calculation read this marker (was never moved → always S1)
  });
  const s1 = document.getElementById('apt-gw-s1-fields');
  const s3 = document.getElementById('apt-gw-s3-fields');
  const sw = document.getElementById('apt-gw-staffel-wrap');
  if (s1) s1.style.display = s === 'S1' ? '' : 'none';
  if (s3) s3.style.display = s === 'S3' ? '' : 'none';
  if (sw) sw.style.display = (s === 'S1' || s === 'S3') ? '' : 'none';
  _aptGwCalcDates();
}

/* ── GEWERBE: Nutzungszweck Freifeld ──────────────────── */
function _aptGwNutzungChange() {
  const sel  = document.getElementById('apt-gw-nutzung-select')?.value;
  const wrap = document.getElementById('apt-gw-nutzung-frei-wrap');
  if (wrap) wrap.style.display = sel === 'Sonstige' ? '' : 'none';
}

/* ── GEWERBE: Möbliert Toggle ─────────────────────────── */
function _aptGwToggleMoebliert() {
  const btn = document.getElementById('apt-gw-moebliert-btn');
  const lbl = document.getElementById('apt-gw-moebliert-lbl');
  const sub = document.getElementById('apt-gw-moebliert-sub');
  if (!btn) return;
  const on = btn.dataset.mode === 'nein';
  btn.dataset.mode  = on ? 'ja'  : 'nein';
  lbl.textContent   = on ? 'Ja' : 'Nein';
  sub.textContent   = on ? 'Inventar wird als Anlage A eingefügt' : 'Ohne Inventar';
}

/* ── GEWERBE: Sonderkündigungsrecht Toggle (§2 Abs. 7) ── */
function _aptGwToggleSonderk() {
  const btn  = document.getElementById('apt-gw-sonderk-btn');
  const lbl  = document.getElementById('apt-gw-sonderk-lbl');
  const sub  = document.getElementById('apt-gw-sonderk-sub');
  const wrap = document.getElementById('apt-gw-sonderk-ende-wrap');
  if (!btn) return;
  const on = btn.dataset.mode === 'nein';
  btn.dataset.mode  = on ? 'ja'  : 'nein';
  lbl.textContent   = on ? 'Ja' : 'Nein';
  sub.textContent   = on ? 'Kündigungsrecht bei Versagung der Nutzungserweiterung' : 'Ohne Klausel Nutzungserweiterung';
  if (wrap) wrap.style.display = on ? '' : 'none';
}

/* ── GEWERBE: Staffelmiete Toggle ─────────────────────── */
function _aptGwToggleStaffel() {
  const btn  = document.getElementById('apt-gw-staffel-btn');
  const lbl  = document.getElementById('apt-gw-staffel-lbl');
  const sub  = document.getElementById('apt-gw-staffel-sub');
  const body = document.getElementById('apt-gw-staffel-body');
  if (!btn) return;
  const on = btn.dataset.mode === 'nein';
  btn.dataset.mode   = on ? 'ja'   : 'nein';
  lbl.textContent    = on ? 'Ja'   : 'Nein';
  sub.textContent    = on ? 'Aktiv': 'Keine Staffelung';
  if (body) body.style.display = on ? '' : 'none';
  if (on) {
    // Ensure 4 staffel rows are open by default (add() caps at 4, so this tops up)
    for (let i = 0; i < 4; i++) _aptGwAddStaffel(true);
  }
}

/* ── GEWERBE: Date calculations ───────────────────────── */
/* End of the Festlaufzeit as YYYY-MM-DD (Mietbeginn + Festlaufzeit − 1 day) — the PDF builder's maths (_gwTermDates) */
function _aptGwEndIso(startVal, festNum, festUnit) {
  const t = _gwTermDates(startVal, festNum, festUnit);
  return t ? t.end : null;
}
function _aptGwCalcDates() {
  const startVal  = document.getElementById('apt-gw-start')?.value;
  const festNum   = parseInt(document.getElementById('apt-gw-fest-num')?.value) || 0;
  const festUnit  = document.getElementById('apt-gw-fest-unit')?.value || 'Jahre';
  const intervall = parseInt(document.getElementById('apt-gw-staffel-intervall')?.value) || 1;

  // Calculate Mietende (YYYY-MM-DD, the same rule as the PDF)
  const verlJahre  = parseInt(document.getElementById('apt-gw-verl-jahre')?.value) || 0;
  const ankuendMon = parseInt(document.getElementById('apt-gw-ankuend')?.value) || 0;
  const term = _gwTermDates(startVal, festNum, festUnit, ankuendMon, verlJahre);
  const mietende = term ? term.end : null;
  if (mietende) {
    const endDisp = document.getElementById('apt-gw-enddatum-display');
    const endVal  = document.getElementById('apt-gw-enddatum-val');
    if (endDisp && endVal) { endDisp.style.display = ''; endVal.textContent = ccfFmt(mietende); }
  } else {
    const endDisp = document.getElementById('apt-gw-enddatum-display');
    if (endDisp) endDisp.style.display = 'none';   // no Mietbeginn / Festlaufzeit → no "Endet am"
  }

  // Gate "+ Staffel" button until Mietbeginn & Festlaufzeit are known
  const addBtn  = document.getElementById('apt-gw-staffel-add-btn');
  const addHint = document.getElementById('apt-gw-staffel-add-hint');
  if (addBtn) {
    addBtn.disabled = !mietende;
    addBtn.style.cursor   = mietende ? 'pointer' : 'not-allowed';
    addBtn.style.color    = mietende ? 'var(--cc-charcoal)' : 'var(--cc-stone)';
    addBtn.style.opacity  = mietende ? '1' : '.5';
  }
  if (addHint) addHint.style.display = mietende ? 'none' : '';
  const remBtn = document.getElementById('apt-gw-staffel-remove-btn');
  if (remBtn) {
    const canRemove = document.querySelectorAll('.apt-gw-staffel-row').length > 0;
    remBtn.style.color   = canRemove ? 'var(--cc-charcoal)' : 'var(--cc-stone)';
    remBtn.style.cursor  = canRemove ? 'pointer'            : 'not-allowed';
    remBtn.style.opacity = canRemove ? '1'                  : '.5';
  }

  // Staffel dates — start from mietende + 1 day
  const szenario = document.querySelector('.apt-gw-szenario-btn.active')?.dataset.s;
  // Dec 2026 · S3: the steps are the rent during the extension — a step that would start after its end gets no date and
  // its amount field is off (kept, back on when the extension is made longer); the contract never prints it
  const lastDay = szenario === 'S3' && mietende && term.verlBis ? term.verlBis : null;
  const rows = document.querySelectorAll('.apt-gw-staffel-row');
  const dates = mietende ? ccfStaffelDates(term.next, intervall, rows.length) : [];   // day after mietende, then every intervall years after the step before
  rows.forEach((row, i) => {
    const out = !!(lastDay && dates[i] && dates[i] > lastDay);
    const dateLbl = row.querySelector('.apt-gw-staffel-datum');
    if (dateLbl) dateLbl.textContent = mietende && !out ? ccfFmt(dates[i]) : '\u2014';   // no end date → no old dates
    const inp = row.querySelector('.apt-gw-staffel-betrag');
    if (inp) inp.disabled = out;
    row.style.opacity = out ? '.45' : '';
  });

  // S3 dates
  if (szenario === 'S3' && mietende) {
    const s3disp      = document.getElementById('apt-gw-s3-dates-display');
    const ankuendDisp = document.getElementById('apt-gw-ankuend-display');
    const verlBisDisp = document.getElementById('apt-gw-verl-bis-display');

    if (verlJahre && ankuendMon && s3disp) {
      s3disp.style.display = '';
      if (ankuendDisp) ankuendDisp.textContent = ccfFmt(term.ank);
      if (verlBisDisp) verlBisDisp.textContent = ccfFmt(term.verlBis);
    } else if (s3disp) {
      s3disp.style.display = 'none';
    }
  } else {
    const s3disp = document.getElementById('apt-gw-s3-dates-display');
    if (s3disp) s3disp.style.display = 'none';   // no Mietbeginn / Festlaufzeit → no old option dates on screen
  }
}

/* ── GEWERBE: Staffel add / remove ───────────────────── */
function _aptGwAddStaffel(force) {
  const startVal = document.getElementById('apt-gw-start')?.value;
  const festNum  = parseInt(document.getElementById('apt-gw-fest-num')?.value) || 0;
  if (!force && (!startVal || !festNum)) return; // need Mietbeginn & Festlaufzeit to compute Staffel dates
  const container = document.getElementById('apt-gw-staffel-rows');
  if (!container) return;
  const count = container.querySelectorAll('.apt-gw-staffel-row').length;
  if (count >= 4) return;
  const row = document.createElement('div');
  row.className = 'apt-gw-staffel-row';
  row.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:8px;';
  row.innerHTML = `
    <input class="rm-input apt-gw-staffel-betrag" type="number" data-cc-num="2" step="0.01"
      placeholder="${850 + count*50}.00"
      style="width:120px;-webkit-appearance:textfield;appearance:textfield;"
      oninput="_aptGwCalcGesamt()"/>
    <span style="font-size:11px;color:var(--cc-stone);">€ ab</span>
    <span class="apt-gw-staffel-datum" style="font-size:11px;font-weight:500;color:var(--cc-charcoal);">—</span>`;
  container.appendChild(row);
  _aptGwCalcDates();
}

function _aptGwRemoveStaffel() {
  const container = document.getElementById('apt-gw-staffel-rows');
  if (!container) return;
  const rows = container.querySelectorAll('.apt-gw-staffel-row');
  if (rows.length > 0) rows[rows.length - 1].remove();
  _aptGwCalcDates();
}

/* ── GEWERBE: Gesamt live ────────────────────────────── */
function _aptGwCalcGesamt() {
  const kalt = parseFloat(document.getElementById('apt-gw-kalt')?.value) || 0;
  const nk   = parseFloat(document.getElementById('apt-gw-nk')?.value)   || 0;
  const el   = document.getElementById('apt-gw-gesamt-val');
  if (el) el.textContent = (kalt || nk)
    ? (kalt + nk).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' €'
    : '—';
  // Also sync Anfangsmiete if staffel is on
  const anfang = document.getElementById('apt-gw-staffel-anfang');
  if (anfang && !anfang.dataset.edited) anfang.value = kalt || '';
  _aptGwUpdateKaution();   // Kaution follows Kaltmiete until typed by hand
}

/* ── GEWERBE: S3 Prozent ↔ Betrag ───────────────────── */
function _aptGwCalcVerl(source) {
  const kalt    = parseFloat(document.getElementById('apt-gw-kalt')?.value) || 0;
  const nk      = parseFloat(document.getElementById('apt-gw-nk')?.value)   || 0;
  const pctEl   = document.getElementById('apt-gw-erhöhung-pct');
  const kaltEl  = document.getElementById('apt-gw-neue-kalt');
  const dispEl  = document.getElementById('apt-gw-neue-kalt-display');
  const gestEl  = document.getElementById('apt-gw-neue-gesamt-val');
  if (!pctEl || !kaltEl) return;

  let neueKalt = 0;
  if (source === 'pct') {
    const pct = parseFloat(pctEl.value) || 0;
    neueKalt = kalt * (1 + pct / 100);
    kaltEl.value = neueKalt ? neueKalt.toFixed(2) : '';
  } else {
    neueKalt = parseFloat(kaltEl.value) || 0;
    const pct = kalt ? ((neueKalt - kalt) / kalt * 100) : 0;
    pctEl.value = pct ? pct.toFixed(1) : '';
  }
  if (dispEl && gestEl && neueKalt) {
    dispEl.style.display = '';
    gestEl.textContent = (neueKalt + nk).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' €';
  } else if (dispEl) {
    dispEl.style.display = 'none';
  }
}

/* ── GEWERBE: Init all interactions after body inject ── */
function _aptGwInitInteractions() {
  // Start with S1 active
  _aptGwSetSzenario('S1');
  // Add 4 staffel rows by default
  for (let i = 0; i < 4; i++) _aptGwAddStaffel(true);
  // Sync Anfangsmiete with kaltmiete field
  document.getElementById('apt-gw-kalt')?.addEventListener('input', () => {
    const anfang = document.getElementById('apt-gw-staffel-anfang');
    if (anfang && !anfang.dataset.edited) {
      anfang.value = document.getElementById('apt-gw-kalt')?.value || '';
    }
  });
  document.getElementById('apt-gw-staffel-anfang')?.addEventListener('input', function() {
    this.dataset.edited = '1';
  });
}

function _aptToggleMvBefristung() {
  const btn     = document.getElementById('apt-mv-befristung-btn');
  const lbl     = document.getElementById('apt-mv-befristung-lbl');
  const sub     = document.getElementById('apt-mv-befristung-sub');
  const details = document.getElementById('apt-mv-befristung-details');
  if (!btn) return;
  const on = btn.dataset.mode === 'unbefristet';
  btn.dataset.mode      = on ? 'befristet'  : 'unbefristet';
  lbl.textContent       = on ? 'Ja'         : 'Nein';
  sub.textContent       = on ? 'Befristet'  : 'Unbefristet';
  details.style.display = on ? ''           : 'none';
}

function _aptUpdateMvGrundDetail() {
  const val  = document.querySelector('input[name="apt-mv-grund"]:checked')?.value;
  const wrap = document.getElementById('apt-mv-eigenbedarf-wrap');
  if (wrap) wrap.style.display = val === 'eigenbedarf' ? '' : 'none';
}

function _aptUpdateMvMonatToggle() {
  // placeholder — erster Monat logic in PDF build
  _aptMvCalcStaffelDates();
}

function _toggleAptUbMieter() {
  const pill      = document.getElementById('aptUbMieterPill');
  const manualLbl = document.getElementById('aptUbMieterManualLbl');
  if (!pill) return;
  const isRoom = pill.dataset.state === 'room';
  if (isRoom) {
    pill.dataset.state = 'manual';
    document.getElementById('apt-ub-mieter-name').value = '';
    document.getElementById('apt-ub-mieter-adr').value  = '';
    document.getElementById('apt-ub-mieter-name').focus();
    if (manualLbl) manualLbl.style.color = 'var(--cc-charcoal)';
  } else {
    pill.dataset.state = 'room';
    document.getElementById('apt-ub-mieter-name').value = pill.dataset.tenantName || '';
    document.getElementById('apt-ub-mieter-adr').value  = pill.dataset.tenantAdr  || '';
    if (manualLbl) manualLbl.style.color = 'var(--cc-stone)';
  }
}


/* ── CONTRACT BODY: ÜBERGABEPROTOKOLL ───────────────────── */
function _aptBodyUeberg(apt, sk, isEinzug, profile = {}) {
  const _aptUbTenantName = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
  const _aptUbTenantAdr  = profile.address || '';
  const _aptUbHasTenant  = !!_aptUbTenantName;
  const _ubT2 = profile.tenant2 || null;
  const _ubT3 = profile.tenant3 || null;
  const _ubT2Name = _ubT2 ? [_ubT2.firstName, _ubT2.lastName].filter(Boolean).join(' ') : '';
  const _ubT2Adr  = _ubT2 ? (_ubT2.address || '') : '';
  const _ubT3Name = _ubT3 ? [_ubT3.firstName, _ubT3.lastName].filter(Boolean).join(' ') : '';
  const _ubT3Adr  = _ubT3 ? (_ubT3.address || '') : '';
  const zaehler = apt.zaehler || [];

  const zaehlerRows = zaehler.map(z => `
    <tr>
      <td>${aptEsc(z.typ)}</td>
      <td class="rm-zaehler-nr">${aptEsc(z.zaehler_nr || '—')}</td>
      <td><input class="rm-zaehler-input" id="apt-ub-z-${z.id}" placeholder="Stand…"/></td>
    </tr>`).join('');

  return `
    ${apt.zimmer_type === 'Gewerbefläche' ? `
    <div class="rm-field"><label>Nutzungszweck</label><input class="rm-input" id="apt-ub-nutzungszweck" placeholder="z.B. Büro, Lagerfläche…"/></div>
    ` : ''}
    <div class="rm-fields-title">Mieter</div>
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
      <span style="font-size:11px;color:var(--cc-taupe);font-weight:400;" id="aptUbMieterRoomLbl">${aptEsc(apt.name)} Mieter</span>
      <div class="ub-mieter-pill" id="aptUbMieterPill"
        data-state="room"
        data-tenant-name="${aptEsc(_aptUbTenantName)}"
        data-tenant-adr="${aptEsc(_aptUbTenantAdr)}"
        onclick="_toggleAptUbMieter()">
        <div class="ub-mieter-pill__knob"></div>
      </div>
      <span style="font-size:11px;color:var(--cc-stone);" id="aptUbMieterManualLbl">Manuell</span>
    </div>
    <div class="rm-field"><label>${(_ubT2 || _ubT3) ? 'Mieter 1 Name' : 'Mieter Name'}</label><input class="rm-input" id="apt-ub-mieter-name" value="${aptEsc(_aptUbTenantName)}" placeholder="Vor- und Nachname…"/></div>
    <div class="rm-field"><label>${(_ubT2 || _ubT3) ? 'Mieter 1 Adresse' : 'Mieter Adresse'}</label><input class="rm-input" id="apt-ub-mieter-adr" value="${aptEsc(_aptUbTenantAdr)}" placeholder="Aktuelle Adresse…"/></div>

    <div id="apt-ub-t2-wrap" style="${_ubT2 ? '' : 'display:none'}">
    <div class="rm-field"><label>Mieter 2 Name</label><input class="rm-input" id="apt-ub-mieter-name2" value="${aptEsc(_ubT2Name)}" placeholder="Vor- und Nachname…"/></div>
    <div class="rm-field"><label>Mieter 2 Adresse</label><input class="rm-input" id="apt-ub-mieter-adr2" value="${aptEsc(_ubT2Adr)}" placeholder="Aktuelle Adresse…"/></div>
    </div>
    <div id="apt-ub-t3-wrap" style="${_ubT3 ? '' : 'display:none'}">
    <div class="rm-field"><label>Mieter 3 Name</label><input class="rm-input" id="apt-ub-mieter-name3" value="${aptEsc(_ubT3Name)}" placeholder="Vor- und Nachname…"/></div>
    <div class="rm-field"><label>Mieter 3 Adresse</label><input class="rm-input" id="apt-ub-mieter-adr3" value="${aptEsc(_ubT3Adr)}" placeholder="Aktuelle Adresse…"/></div>
    </div>
    <button type="button" id="apt-ub-addbtn" onclick="ccUbAddTenant('apt-ub')"
      style="font-size:11px;padding:6px 12px;border-radius:6px;border:.5px solid var(--cc-rule);background:none;color:var(--cc-taupe);cursor:pointer;font-family:inherit;display:${(_ubT2 && _ubT3) ? 'none' : 'flex'};align-items:center;gap:6px;margin-top:4px;margin-bottom:12px;">
      <i class="ti ti-plus" style="font-size:13px;"></i> Mieter hinzuf\u00fcgen
    </button>
    <div class="rm-field"><label>Übergabedatum</label><input class="rm-input" id="apt-ub-datum" type="text" placeholder="TT.MM.JJJJ"/></div>
    ${!isEinzug ? `
    <div class="rm-field"><label>Neue Adresse des Mieters</label><input class="rm-input" id="apt-ub-neue-adr" placeholder="Neue Adresse nach Auszug…"/></div>` : ''}

    <div class="rm-field" style="margin-top:4px">
      <label>Mängelbeschreibung / Zustand</label>
      <textarea class="rm-input" id="apt-ub-maengel" rows="3" style="resize:vertical;line-height:1.5" placeholder="${apt.zimmer_type === 'Gewerbefläche' ? 'Zustand der Mietfläche bei Übergabe…' : 'Zustand der Wohnung bei Übergabe…'}"></textarea>
    </div>

    <div class="rm-fields-title" style="margin-top:6px">Zählerstände</div>
    ${zaehler.length ? `
    <table class="rm-zaehler-table">
      <thead><tr><th style="width:28%">Art</th><th style="width:36%">Nummer</th><th>Stand</th></tr></thead>
      <tbody>${zaehlerRows}</tbody>
    </table>` : `<p style="font-size:12px;color:var(--cc-stone);font-style:italic;margin-bottom:14px">Keine Zähler hinterlegt — in Identität Zähler hinzufügen</p>`}

    <div class="rm-fields-title">Schlüsselübergabe</div>
    <div class="rm-field-row" style="margin-bottom:10px">
      <div class="rm-field"><label>Haustür</label><input class="rm-input" id="apt-ub-haustur" type="number" value="${sk.haustuerschluessel ?? 1}" min="0"/></div>
      <div class="rm-field"><label>${apt.zimmer_type === 'Gewerbefläche' ? 'Mietfläche' : 'Wohnungstür'}</label><input class="rm-input" id="apt-ub-wohnungtur" type="number" value="${sk.wohnungsschluessel ?? 1}" min="0"/></div>
      <div class="rm-field"><label>Briefkasten</label><input class="rm-input" id="apt-ub-briefkasten" type="number" value="${sk.briefkastenschluessel ?? 0}" min="0"/></div>
    </div>

    <div class="rm-field">
      <label>Allgemeine Bemerkungen</label>
      <textarea class="rm-input" id="apt-ub-bemerkungen" rows="3" style="resize:vertical;line-height:1.5" placeholder="Sonstige Anmerkungen…"></textarea>
    </div>
    ${typeof ccUbPhotosHTML === 'function' ? ccUbPhotosHTML('apt-ub', apt.id + ':' + (isEinzug ? 'Einzug' : 'Auszug')) : ''}
    <div class="rm-field" style="margin-top:4px">
      <label>Unterzeichnungsdatum</label>
      <input class="rm-input" id="apt-ub-sig" type="date" onclick="try{this.showPicker()}catch(e){}"/>
    </div>`;
}


/* ── KAUTION FÄLLIGKEIT HELPER ───────────────────────────── */


/* ── ADD APARTMENT ───────────────────────────────────────── */
document.getElementById('aptAddBtn')?.addEventListener('click', () => {
  const list   = document.getElementById('aptList');
  const tempId = 'new-' + Date.now();

  const blank = {
    id: tempId, name: '', adresse: '', zimmer_type: '1 Zimmer', heizungsart: 'Zentralheizung',
    floor: '', flaeche_m2: null, wohnungsnummer: '', energieklasse: '', endenergiebedarf: '', energieausweisart: '',
    vacant: true, active: true,
    pricing: {}, verwaltung: {}, zaehler: [], schlussel: {}, inventar: [],
  };

  const div = document.createElement('div');
  div.innerHTML = _aptCardHTML(blank);
  const card = div.firstElementChild;
  card.classList.add('apt--open');
  list.insertBefore(card, list.firstChild);
  card.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Open identity section for editing immediately
  const identitySection = card.querySelector(`#apt-identity-${tempId}`);
  // The flat exists only after this Property Save: until then the card has only this section
  // (Asking rent, Costs, Hausgeld, Meters, Keys, Inventar, contracts and Delete come with the saved card)
  card.querySelectorAll('.apt-body > *').forEach(e => { if (e !== identitySection) e.remove(); });
  if (identitySection) {
    identitySection.querySelector('.apt-sec-read').style.display = 'none';
    identitySection.querySelector('.apt-sec-edit').style.display = '';
    identitySection.querySelector('.apt-input')?.focus();
  }

  // Override save for new card
  const saveBtn = identitySection?.querySelector('.apt-btn--save');
  // New unit: this Save creates it → always dark SAVE, "Saving…" while waiting
  if (saveBtn) { saveBtn.classList.add('cc-save--create'); delete saveBtn.dataset.ccSave; saveBtn.textContent = 'Save'; }
  if (saveBtn) {
    saveBtn.onclick = async () => {
      const name = identitySection.querySelector('[data-f="name"]')?.value.trim();
      if (!name) { alert('Name is required.'); return; }

      const data = { vacant: true, active: true, sort_order: appApartments.length };   // new = vacant (like Rooms / Parking)
      identitySection.querySelectorAll('[data-f]').forEach(inp => {
        const k = inp.dataset.f;
        data[k] = ccIsNumInput(inp) ? (inp.value !== '' ? parseFloat(inp.value) : null) : inp.value;
      });

      saveBtn.textContent = 'Saving…'; saveBtn.disabled = true;

      if (_aptSbClient) {
        const { data: newApt, error } = await _aptSbClient.from('rentals_apartments').insert(data).select().single();
        if (error || !newApt) { saveBtn.textContent = 'Error'; saveBtn.disabled = false; return; }
        // No empty price / costs / keys rows here: the first Save of each section inserts its row and keeps
        // its id (_aptDirectSaveRow). Empty rows made here were a second row that every later load read instead.
        appApartments.push({ ...newApt, pricing: {}, verwaltung: {}, zaehler: [], schlussel: {}, inventar: [] });
      }

      card.remove();
      _renderAptList();
      // the saved flat stays open: its other sections (Asking rent, Costs, Keys …) are there to fill in now
      if (_aptSbClient) list.querySelector(`.apt-card[data-id="${appApartments[appApartments.length - 1].id}"]`)?.classList.add('apt--open');
      _aptInitSortable();
    };
  }

  // Cancel for new card
  const cancelBtn = identitySection?.querySelector('.apt-btn--cancel');
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      card.style.transition = 'opacity .15s';
      card.style.opacity = '0';
      setTimeout(() => card.remove(), 150);
    };
  }
});


/* ── DELETE ──────────────────────────────────────────────── */
let _aptPendingDeleteId = null;

function _aptConfirmDelete(aptId, name) {
  _aptPendingDeleteId = aptId;
  const a = appApartments.find(x => String(x.id) === String(aptId));
  const title = document.querySelector('#aptConfirmOverlay .rm-confirm-title');
  if (title) title.textContent = a && a.zimmer_type === 'Gewerbefläche' ? 'Delete Gewerbefläche' : 'Delete apartment';
  document.getElementById('aptConfirmBody').innerHTML =
    `This will permanently delete <strong>${aptEsc(name)}</strong> and all linked data. This cannot be undone.`;
  document.getElementById('aptConfirmOverlay').classList.add('open');
}

document.getElementById('aptConfirmCancel')?.addEventListener('click', () => {
  document.getElementById('aptConfirmOverlay').classList.remove('open');
  _aptPendingDeleteId = null;
});

document.getElementById('aptConfirmOk')?.addEventListener('click', async () => {
  if (!_aptPendingDeleteId) return;
  const btn = document.getElementById('aptConfirmOk');
  const id  = _aptPendingDeleteId;
  btn.disabled = true;

  if (_aptSbClient) {
    // Cascade deletes via FK on delete cascade · one retry; still refused → the flat and its card stay
    const { error } = await ccPersist(() => _aptSbClient.from('rentals_apartments').delete().eq('id', id));
    if (error) {
      document.getElementById('aptConfirmOverlay').classList.remove('open');
      _aptPendingDeleteId = null;
      btn.disabled = false;
      console.error('[apartments] delete failed:', error);
      ccToast('Not deleted — connection problem. Please try again.', true);
      return;
    }
  }

  appApartments = appApartments.filter(a => a.id !== id);
  delete _aptHausgeld[id];
  document.getElementById('aptConfirmOverlay').classList.remove('open');
  _aptPendingDeleteId = null;
  btn.disabled = false;

  _renderAptList();
  _aptRenderedSig = ccStableJSON([appApartments, _aptHausgeld]);   // the next load must not see "nothing changed"
  _aptInitSortable();
});


/* ── KAUTION FÄLLIGKEIT READER ───────────────────────────── */
function _aptReadKautionFael(prefix) {
  return 'sofort';   // Oct 2026: Kaution always due right after signing (no choice any more)
}


/* ── CONTRACT PDF PREVIEW — close wiring (overlay is static in index.html) ── */
document.getElementById('aptCPdfPreviewClose')?.addEventListener('click', () => {
  document.getElementById('aptContractPdfPreviewOverlay').style.display = 'none';
  document.getElementById('aptContractOverlay')?.classList.add('open');
});

/* Shared helper — renders all .pdf-page nodes from container into jsPDF,
   shows desktop preview overlay or saves directly on mobile.
   Resets btnEl to resetHtml when done. */
async function _aptGenericPdfAction(container, filename, btnEl, resetHtml) {
  // Phase 1: one render at print quality, then the PDF opens on top of the app
  // (iPhone PDF viewer / new browser tab) — no preview, no pdf.save() that
  // replaced the app page. The contract sheet (apartment OR parking) simply
  // stays open underneath with everything typed.
  try {
    const pdf = await ccRenderPagesToPdf(container, { strict: true });   // Rentals: never a PDF with hidden text
    if (btnEl) btnEl.innerHTML = '<i class="ti ti-loader"></i> Opening PDF\u2026';
    await ccOpenPdf(pdf, filename);
  } finally {
    container.remove();
    if (btnEl) { btnEl.innerHTML = resetHtml; btnEl.disabled = false; }
  }
}


/* ── SORTABLE ────────────────────────────────────────────── */
function _aptInitSortable() {
  if (typeof Sortable === 'undefined') return;
  const list = document.getElementById('aptList');
  if (!list || list._sortable) return;

  list._sortable = Sortable.create(list, {
    animation: 180,
    handle: '.apt-drag',
    delay: 150,
    delayOnTouchOnly: true,
    touchStartThreshold: 5,
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    onEnd(evt) {
      _aptSaveOrder([...evt.to.querySelectorAll('.apt-card[data-id]')].map(c => c.dataset.id).filter(Boolean));
    }
  });
}

/* Drag order (Nov 2026): the new order is really saved (each write awaited, one retry) and kept in
   appApartments, so no redraw brings the old one back. Not saved → the order from before the drag
   comes back (screen and database) with the usual "Not saved". An unsaved new card is not counted. */
let _aptOrderTick = 0, _aptOrderPending = 0, _aptOrderBase = null, _aptOrderWant = null;
function _aptOrderSort() { appApartments.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)); }
function _aptOrderKeep(tick0) {     // a load while a drag is being saved (or sent before it) keeps the dragged order
  if (!(_aptOrderPending || tick0 !== _aptOrderTick) || !_aptOrderWant) return;
  appApartments.forEach(a => { const o = _aptOrderWant.get(String(a.id)); if (o !== undefined) a.sort_order = o; });
  _aptOrderSort();
}
async function _aptSaveOrder(domIds) {
  const k = String;
  const ids = domIds.filter(id => appApartments.some(a => k(a.id) === k(id)));
  if (!ids.length || !_aptSbClient) return;
  if (!_aptOrderPending) _aptOrderBase = new Map(appApartments.map(a => [k(a.id), a.sort_order]));
  _aptOrderWant = new Map(ids.map((id, i) => [k(id), i]));
  appApartments.forEach(a => { const o = _aptOrderWant.get(k(a.id)); if (o !== undefined) a.sort_order = o; });
  _aptOrderSort();
  _aptRenderedSig = ccStableJSON([appApartments, _aptHausgeld]);   // the screen already shows this order
  const tick = ++_aptOrderTick;
  _aptOrderPending++;
  let res = [];
  try {
    res = await Promise.all(ids.map((id, i) => ccQueueWrite('apt-' + id,
      () => _aptSbClient.from('rentals_apartments').update({ sort_order: i }).eq('id', id))));
  } finally { _aptOrderPending--; }
  const bad = res.find(r => r && r.error);
  if (!bad || tick !== _aptOrderTick) return;        // saved — or a newer drag saves the whole order itself
  _aptOrderWant = null;                              // not saved: never put back by a later load
  const base = _aptOrderBase || new Map();
  appApartments.forEach(a => { const o = base.get(k(a.id)); if (o !== undefined) a.sort_order = o; });
  _aptOrderSort();
  ids.forEach(id => { const o = base.get(k(id)); if (o !== undefined)   // rows that did save go back too
    ccQueueWrite('apt-' + id, () => _aptSbClient.from('rentals_apartments').update({ sort_order: o }).eq('id', id)); });
  _renderAptList();
  _aptRenderedSig = ccStableJSON([appApartments, _aptHausgeld]);
  _aptInitSortable();
  ccSaveFailed(bad.error, 'apartment order');
}


/* ── KURZZEIT PDF BUILDER ─────────────────────────────── */
/*  Moved to rentals-kurzzeit.js (loaded after this file in
    rentals-index.html). Single source of truth now:
    rentals-kurzzeit.js.                                       */


/* ── MIETVERTRAG PDF BUILDER ────────────────────────────── */
/*  Moved to rentals-mietvertrag.js (loaded after this file in
    rentals-index.html). The duplicate definitions that used to live
    here shipped an older 3-page layout in which § 9 fell off the
    bottom of page 2 and Anlage A was a cramped table.
    Single source of truth now: rentals-mietvertrag.js.            */

/* ── HAUSGELD PREFILL SQL ────────────────────────────────────
   Run once in Supabase SQL editor after creating the table.
   Replace apt_id values with actual UUIDs from rentals_apartments.

CREATE TABLE rentals_hausgeld_history (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  apt_id           uuid NOT NULL REFERENCES rentals_apartments(id) ON DELETE CASCADE,
  effective_date   date NOT NULL,
  amount           numeric(10,2) NOT NULL,
  weg_notified     boolean NOT NULL DEFAULT false,
  notified_date    date,
  hv_adjusted      boolean NOT NULL DEFAULT false,
  adjusted_date    date,
  created_at       timestamptz DEFAULT now()
);
CREATE INDEX ON rentals_hausgeld_history(apt_id, effective_date DESC);
ALTER TABLE rentals_hausgeld_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anon_all" ON rentals_hausgeld_history FOR ALL TO anon USING (true) WITH CHECK (true);

-- Prefill: Kostheim → 293 € from 01.07.2026
INSERT INTO rentals_hausgeld_history (apt_id, effective_date, amount, weg_notified, hv_adjusted)
VALUES (
  (SELECT id FROM rentals_apartments WHERE name = 'Kostheim' LIMIT 1),
  '2026-07-01', 293.00, false, false
);

-- Prefill: Kaiser-W-R 17 → 187 € from 01.08.2026
INSERT INTO rentals_hausgeld_history (apt_id, effective_date, amount, weg_notified, hv_adjusted)
VALUES (
  (SELECT id FROM rentals_apartments WHERE name = 'Kaiser-W-R 17' LIMIT 1),
  '2026-08-01', 187.00, false, false
);
   ──────────────────────────────────────────────────────────── */


/* ── DRAFT AUTOSAVE WHILE TYPING (Phase 1) ─────────────────────
   The draft used to be written only when "Generate PDF" was tapped.
   Now it is kept up to date while typing (debounced), so nothing is
   lost even if the app restarts before a PDF was generated. */
(function _aptWireDraftAutosave() {
  const body = document.getElementById('aptContractBody');
  if (!body || body._aptDraftWired) return;
  body._aptDraftWired = true;
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.getElementById('aptContractOverlay')?.classList.contains('open')) _aptSaveContractDraft();
    }, 400);
  };
  ['input', 'change', 'click'].forEach(ev => body.addEventListener(ev, save, true));
})();


/* ── Double-tap lock (ccOnce in direct-save.js): these add a new row ── */
async function _aptHGConfirmAdd(...args) { return ccOnce('_aptHGConfirmAdd', () => _aptHGConfirmAdd__run(...args)); }
