# Package 2 notes — delete this folder before the next package 2 PR (bring it back on the branch after the merge)

Package 1 (Kaution, six wrong Settlements calculations) is merged: PR #67, main c1b8774.
Package 2 A + B (12 items: letters + saved dates) is merged: PR #68, main d507335 (20.11.2026), re-check PR #69, main 779da20 (21.11.2026) —
items 32, 33, 34, 35, 37, 42, 39, 41, 36, 40 (A) and 29, 57 (B), plus the review fixes (Rentals sent letter keeps its
date, a line sent with "NK-Abrechnung erstellen" opens that archived letter, "1 day" on Rentals screens).

Still open: the other package 2 items, in `k2-items.json` (all except the 12 above), split into 10 small packages (owner OK 22.11.2026):
  1 Casa added tenants 53, 54 — DONE (PR #71, main 1dddd1f) · 2 Settlements↔Controlling 30, 31 — DONE (PR #72, main 6524785) · 3 Casa Pauschal+Kalt/NK 52, 56, PRE-SHEET-PERIOD — DONE (PR #73, main 423a47f) ·
  4 'Former tenant' switches 43, 44 — DONE, owner chose A: switch removed, letters unchanged (PR #74, main 4cdb8f3) · 5 Rentals JA/WEG status 55, 48, 50, 47 + WEG balanced text — DONE (PR #75, main f5d5dc4) · 6 Rentals NK window numbers 22, 23, 24 — DONE (PR #76, main 8a98511) ·
  7 Rentals tiles/lists 45, 49, 38 — DONE (PR #78, main 3acbaf5) · 8 Dashboard 46, 51, 58 — DONE, owner chose A for 51 (PR #83, main 2b161d7) · 9 words 60, 61, 62, 64, 65 — DONE (PR #84, main 221f43d) · 10 Kaution card leftovers + lost taps after typing — DONE (PR #85, main 159e1a2). All 10 packages of package 2 are merged.
The most important ones (money / buttons: 53, 30, 31) are done, and packages 3 (52, 56, sheet period), 4 (43, 44) 5 (55, 48, 50, 47) and 6 (22, 23, 24). The rest: wrong numbers on screen only, wrong words only,
buttons / statuses.

Package 5 (PR #75) also fixed the Controlling text of a paid WEG result corrected to "balanced": it now reads "the
Abrechnung is now balanced" (was "a Guthaben of 0,00 € – settle it again in Settlements"). The booking stays on purpose
(the money went out; delete it in Controlling if it did not). Notes for later: sdRentals().steps (Dashboard) is computed
but never drawn — its 'Frist soon' text has no visible effect. Also known since package 2: a line whose Ist was cleared BEFORE PR #72 still says
'erledigt' (the fix works from the next clearing) — no repair planned unless the owner asks.

After package 2 (owner 29.11.2026): Tenants · Documents — a year skipped in Settlements stands out in the NK lines (grey
"skipped" pill by the year, "skipped in Settlements", plain "⏭ Skipped" in the Settlements column, also with an own copy) —
PR #86, main a66bd4b (Casa + Rentals, cc-nk-settle.js _ccNkDocsInner + .ccf-cell--skip in cc-contract-flow.js).

PDFs cut on the iPhone (owner 30.11.2026, Kaiserstr. 36 WHG 507 Mietvertrag ended at § 9) — PR #87, main 3f9f027.
Cause: WebKit leaves out a whole <style> while its Google Fonts @import loads; flow + strict check measured unstyled pages,
html2canvas drew the styled copy → clipped. Fix: fonts in their own <style> (CC_PDF_FONTS) in the 8 templates (Rentals
Mietvertrag / Kurzzeit / Gewerbe / Parking, Übergabe Wohnung + Parking, Casa Übergabe in tab-rooms.js, Schadensbericht);
ccPdfStylesReady before measuring (flow, ccUbAddPhotoPages, mtSbMake); onclone check of every drawn page (retry once, then
the existing "did not fit" error); _ccRenumberPages skips trailing pages without footer (Bürgschaft: was 1,1,2,3,3…) and
renumbers .pgn/.pgt/[data-pgref]. Not affected: Casa contracts (cc-contract-master), Kündigung, NK letters, cost PDFs.
Owner: PDF-CUT-CHECK.sql (read only) lists stored PDFs of the affected kinds with what to check. Sweep scripts (REPO=<tree>):
scratchpad sweep/rentals/run.js, sweep/casa/run-all.sh, sweep/other/run-all.sh; WebKit emulation mv10/ui/lib.js webkitImport.
Not done: real-iPhone check of one nearly full page; Rentals Kündigung refuses a sender line longer than the window (main too).

PDF text too low (owner 01.12.2026: "Gesamtmiete monatlich" on the box's bottom edge) — PR #88, main 84ab7de. casa-castel.css
img{display:block} broke html2canvas FontMetrics (its 1-px baseline <img> fell below the line) → all PDF text 7–9 px too
low. pdf-open.js _ccRender adds once: body > div[style*="visibility: hidden"] > img { display:inline !important } (the rule
Maintenance already used). Every PDF: same pages, text 6–7 px higher (= the layout); Maintenance identical.
Scripts: scratchpad gesamt/t3.js, t4.js + offset.py (PDF vs browser layout), cmp2.py (page-by-page vs main).

Owner question 01.12.2026 (answered, nothing built): "Minderung only after written notice" is void for Wohnraum
(§ 536 Abs. 4 BGB); §2 Mängelanzeige + §4 Aufrechnung/Zurückbehaltung with 1-month Textform notice (§ 556b Abs. 2) are in.
Owner 01.12.2026 (in CLAUDE.md owner decisions since PR #89): no Mindestlaufzeit / Kündigungsverzicht and no
Schönheitsreparaturen in the Rentals Wohnung contract (declined: "Only B"); Gewerbe stays as it is (its "Rückgabe bei
Vertragsende" covers repainting); Kleinreparaturen stay 150 € per repair in all contracts.

Maintenance receipt photos (owner: "1.1 jumps to 1.9" — by design: receipts without a file are not in the Invoices PDF) —
PR #89, main a6976bd. Fixed: photos lost when leaving / closing the app during "Uploading" (they wait on the device:
IndexedDB 'mt-drafts'/'kv', key 'up:<receipt id>', row ids fixed beforehand; mtUpResume stores them at the next start, each
file once; each stored file comes off the entry at once, mtUpDone); Save right after the camera's Done waits for the photo
(MT_SHOTS); lost answers (23505 on <table>_pkey = stored, mtDupRow; the receipt is written again with the form); Move to
Kosten failing → the Rechnung comes back to the receipt; "Not deleted" on a failed removal; a PDF named "Rechnung RE.2025"
stored as .pdf; a 0 € receipt kept in "ohne Rückgaben"; Invoices PDF with only unusable files says so. Review round: a new
Save takes the files still waiting (never overwrites them); a Rechnung in another receipt stays there; no duplicates after
Save + next + app close (mtDraftOffer leaves out waiting photos); photos back in the form after a failed upload are in the
draft before the entry goes; device store max 3 s on Save (mtKvSoon). Scripts (REPO hard-coded): scratchpad mtinv/audit/t-*.js
("FAIL" = old bug gone), mtinv/upload/t1-scen.js, t3-extra.js, t6-resume.js, mtinv/review/r1–r7 + r2b.
Not done: real-iPhone check (camera → Save at once; close the app while "Uploading", reopen). Left as it is (older): a paged
read that fails loads only the first 1000 file rows, console warning only (t-save S7).

Open-bugs package (owner 02.12.2026 "fix 1-6") — PR #90, main 545b786:
1 Archive message kept visible (both apps; Casa also when the letter could not be drawn and after the last letter of a run:
  _srArchive / scArchive return the text, the send says it). 2 Casa sent figures: Mark as sent keeps tenants[key].as_sent
  (sum, vz, saldoA, b1, b2, teilB, lines); scSentFigs → pop-up + Gesamtverrechnung per Zimmer; a letter sent before: Share =
  result − Teil B + Paid, no cost lines, "as sent"; Paid changed → "as sent", no fold; manual (Dashboard) letters untouched.
3 Rentals _rntKaltNKSpan (as Casa _tnKaltNKSpan), &f= link for Rentals, settlements-ui opens that part (never Pauschal);
  _ccNksIsNk: Pauschal rows no NK lines on the card. 4 "letter ready" → "to send". 5 Receipt named like a list cost: kind set
  in _srAutoNkItems; _srNkAutoNext / _srRetPatchDraft sync kind + u (sig too); saves (_srCleanRec, _srHvSave4) no longer map
  auto rows; the sync job re-checks a sent / sending letter (_srBusy, _srLetterOut, rows st.res) before saving. Side effect:
  the auto Grundsteuer row keeps label "Grundsteuer" (was null → sync/autosave ping-pong). 6 pdf-open _ccEllipsis: a CSS
  ellipsis line (.addr__ret) gets "…" in its text → long sender no longer refuses the Rentals Kündigung.
Tests: scratchpad pkg11/<item>/ (repros), pkg11/reg/run.sh + run2.sh (173 Settlements suites base vs new: 11 intended DIFF,
rerun 173/173 SAME), smoke 12 pages 0 errors. Still left (rare, on purpose): Casa two switches in one year (card shows the
first part), Draft PDF missing a change made while it is drawn, Renovierung numbers vs PDF order, old 'erledigt' lines,
01.07.–30.06. manual letters' year, Maintenance first-1000-files fallback.

PDF speed (owner 02.12.2026 "Build") — PR #91, main 88426bd (cache tag PF1):
1 pdf-open _ccRender: html2canvas copies only the page (ignoreElements = _ccOnlyThisPage, default; only:false = old way).
2 PDF fonts from fonts/pdf/ (14 woff2 = Google's iPhone files, OFL texts): CC_PDF_FONT_FACES → CC_PDF_FONTS (set A, templates)
  / CC_PDF_FONTS_ALL (+ Lato 400 italic: Casa contracts, Maintenance); ccPdfFontsLoad(all) loads them in the APP page first
  (html2canvas paints on an app-page canvas: a face only the copy had → fallback; that squashed the Rentals Bürgschaft hints).
  nk-letter / cc-kuendigung use CC_PDF_FONTS; Google kept only as a fallback. vercel.json /fonts immutable 1 year — never
  change a font file in place (new name). mtPdfFonts: after ccPdfFontsLoad the old uncapped band-face wait (canvas band).
3 lib/html2canvas-1.4.1-cc.min.js (+ MIT text): one change — resolve at the copy's load event when already complete (the
  50 ms interval became ~1 s per page in Safari's background tab). Loaded by landlord / rentals-index / settlements +
  maintenance.js mtLoadScript.
Tests: scratchpad pkg12/pix.sh <tree> + pixcmp.py (55 PDFs: 53 same, 2 = Bürgschaft fix), mtaudit/t-pix.js (invoices +
Kostenübersicht same; FONTFILE_DELAY=8000 same), matrix4.sh + table3.py (timings: Casa Mietvertrag 5.5 → 1.4 s, background
tab 16.2 → 1.3 s, Google hanging: never → ~1.5 s). Not done: real iPhone check (owner), vercel.app not reachable from here.
Left (owner's call, pre-existing): Bürgschaft hints print Lato 300 #8a8580 (the [style*="font-size:9.5px"] rule does not
match in the copy); Casa Übergabe "Ort, Datum" italic 300 vs 400 depends on a contract made earlier in the session; Rentals
contract buttons' 300 ms pause (≈1 s in a background tab); PDF size/upload unchanged.

Divider above Warmmiete removed (owner 02.12.2026, Rentals Mietvertrag form) — PR #92, main 33ed0d4: .ccf-warm no border-top
(cc-contract-flow.js, tag DV1); Casa's .cg override never had it. The rent prefill = the apartment card's Asking rent
(Edit → Mietvertrag Kaltmiete / Nebenkosten); the generator never writes back to the apartment.

PDF content audit + fixes (owner 02.12.2026 "check every pdf", then "Fix all") — PR #93, main 743556f. Audit: 66 PDFs /
323 pages, workflow wf_820f42d1-349, results scratchpad pkg13/audit/result.json. 17 items fixed:
signatures 2-3 tenants on a 2nd row (Wohnung/Kurzzeit flex-wrap); KNK Art 30.5 / Für 21.5 mm; Controlling rows never split
(rowPageBreak avoid) + KNK heading moves with its first row; long property names (_cxPdfTitle / _cxPdfClip) and hyphen
breaks (_cxPdfHyph, fixed-width columns only); Gewerbe Briefkasten key; Kurzzeit last payment "fällig bis 3. Werktag
<Monat>"; "§§ 1, 2 BetrKV"; Gewerbe S3 Staffel step after verlBis greyed out (form) + never printed; Bürgschaft filled value
wraps; .inv-table th nowrap; Gewerbe header Nutzungszweck max 45 % + "…" (padding 3px/-3px keeps descenders); parking
Übergabe .sig-group; Rentals .sigwrap (Anmerkungen + signatures); Gewerbe one .clause-grp per §.
Page flow (pdf-open.js): cascade — moved content always on top of the next receivable page, that page flows on (new page
only without one / Anlage / doc-title); _ccHandOverFirst drops an x--first only when it gave LESS space (.clause--first
52/16 px in Wohnung/Kurzzeit = more → kept); _ccOpensPage = page-start spacing for a moved block that opens a page (drops
an inline margin-top only if smaller); a block under its opening heading is split there, a block whose text fits (box
over by <= 6 px) stays; pre-wrap text splits at a typed line break first. Guard 200 + 4 per page.
Tests: pix.sh px3 vs main3 (26 changed, all reviewed; strict check clean), ctl-pdf.js px2-ctl, mtaudit same, 2 review
workflows (wf_6365229d-621, wf_839f606d-ea1). Gewerbe Kleinreparaturen 200 € left as is (design notes: Gewerbe 200 €).
Known, not fixed (pre-existing, owner not asked): Anlage A continuation page has no title; Bürgschaft names Mieter 1 only;
footer of a single-property Controlling export runs off with names >= ~105 chars; tab-rooms.js old _renderKurzzeitHTML /
_renderMietvertragHTML are dead copies (still "§§1" / "fällig am").

Maintenance "ohne Rückgaben" = only the returns you add (owner 03.12.2026) — PR #94, main 9dd08f1. MAINTENANCE-D40.sql
(maint_costs.pdf_ohne bool default false; owner must run it; without it: no switches, "ohne" = receipts only). Switch on a
return row ("Add to ohne PDF" / "✓ In ohne PDF", mtRetPdfHTML / mtRetPdf: optimistic + mtTry, waits while MT.busy,
450 ms double-tap guard, focus kept with mtFine). mtCpOhneRows (was mtCpNetRows) = receipts + added returns, every line in
its own year, for all 4 buttons; Invoices follow the lines. mtCostGross (red hint) = receipts − added returns.
mtCpYearHasRet: only returns dated in the year. "mit" identical to main. Owner decision in CLAUDE.md (total can be above
what was paid). Tests: scratchpad pkg12/mtaudit/t-ret.js (NOCOL=1 = SQL not run), review wf_500dfd53-ba6.

Package 10 (PR #85, main 159e1a2): NK hint kept whole; Soll line not drawn while the "Kaution Soll" field shows it, German
sentences English ('Individuell · Karte' and the shared rule text kept: same labels as Rooms / Apartments / Parking / generator);
Archive in taupe; the Kaution row is one write (Received / Refund with kept · settled · NK · Received on · Reason; the list is
drawn with the new amounts at the Save tap, as main's first write did; the K1b put-back compares the amounts too — a landed
write is taken by the card, NP1); Rentals settled wording as Casa (+ 'balanced'); stAfterTap (settlements-tab-tracking.js):
a redraw caused by leaving a field waits until the tap is over (Rentals NK / JA / tenant view, Casa house costs, Dashboard);
letter drawings queued (ccPdfOneAtATime in nk-letter.js + Rentals _srLetterBlob), PDF busy look per letter (ST_PDF entries).
Not a bug (kept): "slow jumps" (one redraw when the save is done). Left as on main (review, refuted): a Save that ends with
the form open (typed while "Saving…") refreshes the list only for Received / Refund, not for Settled on / a first Save.

Known since package 9 (PR #84), older than it — FIXED in package 10 (PR #85): the lost first tap on a tenant row.
- Rentals NK window: right after typing an amount, with the keyboard still up, the first tap on a tenant row under
  "Who carries it" does not open it — the field's change handler redraws #srNkTens (_srRefreshNkTens) under the
  finger; the second tap works. Same on main 2b161d7. Repro: scratchpad k2p9/fc2/mob/m4-touch-tenant.js.
- #62 as built: a typed NK-only Grundsteuer replaces the automatic one only once it has an amount (the rule
  _srCleanRec / _srNkAutoNext keep); the replaced automatic row stays in place, struck through, unticked and locked,
  until the next sync removes it. Free names ("Grundsteuer B") do not replace it (existing name matching).

Known since package 7 (PR #78), older than it, left as it is:
- A letter sent BEFORE PR #78 has no ts.as_sent: its window keeps the live calculation below the sent result (no
  figures are made up). Letters sent from PR #78 on keep their figures (ts.as_sent: at, sum, vz, src, lines).
- With no archived copy at all (archive failed) and costs corrected after the send, "Open letter (PDF)" draws the
  letter from today's costs (same as before). Possible later fix: keep the button off / draw from ts.as_sent.
- Not applied from the audit: renaming the chip 'letter ready' → 'to send'.

Other work merged the same day (not package 2): PR #77 kitchen chat — the red missed line wraps inside the chat,
a late proof's photos show once (under the week it arrives in; the week it was for keeps a compact "↑ Late proof" line).
PR #79 photos (main e1f6f01): in-app camera that stays open + swipe view with delete for the 3 Übergabeprotokolle and the
Schadensbericht; photos kept per protocol until Approve / Cancel / Discard; Approve no longer saves an old Draft after photo
changes; Beschreibung kept on ✕. Noted, older than it: a change made while a Draft PDF is still being created (or Mediathek
photos still being read) is missing from that Draft; Renovierung list numbers vs PDF order (Vorher first).
To check on the owner's iPhone: camera permission, sideways, after a call, Casa ↔ Rentals, a 24-photo protocol through Approve.
PR #80 (main 8108f50): Rentals Übergabeprotokoll / Renew open right over Tenants — the generators live on the page (as Casa);
before, the Apartments / Parking list flashed first (tab switch + 80 ms) and the app jumped back on close.
PR #81 (main 9cdaf01): Maintenance receipts as the Übergabe — Camera from the first photo (no "Next part"), thumbnails with ×, large
view; × on the camera strip (receipts + Übergabe; not the Bericht camera, which stores at once); file names "Beleg <No.> <Shop> <What> <Date>"
(return "Rückgabe …", "(2)"), set on every save. Owner to check on the iPhone: camera, strip ×, names after save.
PR #82 (main c9a9279): the Schadensbericht camera has the × too (owner 26.11.): waiting → never stored, being stored → deleted
when stored, stored → row + files deleted at once (no question). Owner: "+ Receipt" does NOT open the camera by itself (keep).

Known since package 6 (PR #76), older than it, left as it is (fixes would change letters or move costs from the tenants):
- A one-off typed by hand as exactly a list name (e.g. 'Heizkosten') and marked for the NK is stored by the sync as kind
  'sonst' with that label; a later save of the record maps it to 'heizung'. With heating meters, the letter then splits it
  by meters while the open window keeps the days split until reopened, and the letter depends on whether a save happened.
  Repro: scratchpad k2p6/rv/openwin/w4b-auto-heat-meters.js. Proper fix = one rule for auto rows (owner decision).

Known since package 3 (PR #73), all rare, left as they were:
- A Casa tenant who switches twice in one NK year (Kalt + NK → Pauschal → Kalt + NK): the card shows and skips only the
  first Kalt + NK part; Settlements has a second line that stays open (fix would be one due item per stretch, matched by
  period_from). Review script: scratchpad k2p3/review/t1.js case A.
- A skip the OLD card rule saved on a Pauschal part (period 01.02.–31.12.) stays there: the card says 'skipped', Settlements
  keeps the Kalt + NK line open. The owner can mark that line 'not done' in Settlements. No repair planned.
- Rentals card (not checked, candidate for package 6/7): a flat tenant who switches Pauschal ↔ Kalt + NK in one period
  may get the same label as Casa had (Pauschal months included), and the Rentals link (&p=&t=) opens the tenant's first
  item, which can be the Pauschal part. Casa's fix (_tnKaltNKSpan / f=) was not applied to Rentals.
- Package 4 (PR #74): the manual letter's moved-out mark (d.former, no switch any more) comes only from a tenant picked
  from the app (sdPickTenant) and goes only when that tenant is replaced by another typed name or another property
  (SD.leftPick in sdInput/sdChange). Old drafts keep their stored value. Casa letters never used it (du: same text).
- Manual NK letters (NK-Abrechnung erstellen) store covers_year = the year of the letter's own end date (since #29 the
  tenant's own days), not the year the period ends — only matters for 01.07.–30.06. periods.

- `k2-items.json`: the 38 items (Rentals 16, Casa Castel 11, Dashboard / Tracking 11) — 12 of them done in PR #68.
- `k2-map.json`: the technical map of those items and its review.
- `settlements-bugs-validated.json`: the 51 validated Settlements bugs the list came from.
- `addendum-k1-walkthrough.json`: 8 more candidates seen in package 1's last checks (RNT-LEERSTAND-PERIOD = item 22).
  Main shows them too; check each again before fixing.

Plan agreed with the owner: smaller PRs by area, each merged the same day; items that only change text get a quick check.
Repro scripts of the audit: scratchpad rt/sb/<area>/… (REPO=<tree> node …), see each item's audit.repro.
