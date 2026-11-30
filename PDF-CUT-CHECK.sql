-- ═══ PDF check · stored PDFs that may be cut (30.11.2026 · READ ONLY · nothing is changed · one list) ═══
-- Why: on iPhone / iPad / Mac (Safari) a PDF made by the apps could lose text at the bottom of a page, without any
--      message (seen: a Rentals Mietvertrag where § 10–§ 15 are missing). This lists every STORED PDF of the kinds
--      that could be cut — open each one and do the check in the column "check". Newest first.
--      Only these kinds can be cut: Rentals contracts (Mietvertrag, Mietvertrag befristet, Gewerbe, Parkplatz,
--      Verlängerung), every Übergabeprotokoll (Casa Castel + Rentals) and the Maintenance Berichte.
--      Never cut this way (so not listed): Casa Castel contracts, Kündigungsbestätigungen, NK-Abrechnungen.
--
-- HOW TO RUN (Supabase › SQL Editor): paste this whole file and press Run. It is one SELECT — nothing is changed.
--
-- One row = one stored PDF:
--     app        Casa Castel · Rentals · Maintenance
--     unit       Casa: the room · Rentals: the flat / Gewerbe unit / parking spot · Maintenance: property · room
--     tenant     the tenant(s) of that document
--     document   the name the app shows (Mietvertrag, Kurzzeitmietvertrag, Gewerbemietvertrag, Parkplatz-Mietvertrag,
--                Verlängerung ab …, Übergabe Einzug / Auszug, Kündigungsbestätigung, NK-Abrechnung …, Schadensbericht …)
--     copy       unsigned (app copy)     the PDF the app saved on Approve / Create (you may have replaced it)
--                signed (your scan)      your upload of the signed copy — the tenant may have signed a cut print
--                own copy (your upload)  an NK-Abrechnung you uploaded yourself in Documents
--                sent letter (app copy)  the NK letter Settlements kept when you tapped "Mark as sent"
--                report (app copy)       a Schadens- / Renovierungsbericht / Bericht saved in Maintenance
--     stored     date and time it was saved (German time)
--     check      what must be in the PDF — if it is missing, the copy is cut (make it again with Draft PDF + Approve)
--     file       the file name · storage    where it lies in Supabase Storage (bucket/path)
--
-- Which tables (all are in your project): tenant_documents + tenant_records (Casa Castel) · rnt_tenant_documents +
--     rnt_tenant_records + rentals_apartments + rentals_parking (Rentals) · rent_periods (UPDATE.sql § 1, only to name
--     the contract type) · nk_letters (SETTLEMENTS-CASA.sql) · maint_docs + maint_cases (MAINTENANCE.sql).
-- Not listed (never made by the apps, so never cut this way): the tenant's own Kündigung, photos, receipts,
--     invoices, provider contracts, the Preisliste and the house guides. PDFs only opened or shared (Draft PDF,
--     Create PDF, Kostenübersicht) are not stored, so there is nothing to find for them.
--
-- DATE: only PDFs saved on or after 29.10.2026 — the oldest app version that can still be checked, and it already
--     had the problem. To list older copies too, change 2026-10-29 in the line marked "◀ since" to 2000-01-01.
--     A PDF without a saved date is always listed (last).

with params as (
  select date '2026-10-29' as since                                                    -- ◀ since
),
-- ── Casa Castel + Rentals: the tenants' Documents (both tables are written the same way, cc-contract-flow.js) ──
tdocs as (
  select 'casa'::text as app, d.tenant_id::text as tid, d.type::text as type, coalesce(nullif(to_jsonb(d) ->> 'variant', ''), 'signed') as variant,
         d.file_url::text as path, 'tenant-documents'::text as bucket, to_jsonb(d) as dj
  from tenant_documents d
  union all
  select 'rentals', d.tenant_id::text, d.type::text, coalesce(nullif(to_jsonb(d) ->> 'variant', ''), 'signed'),
         d.file_url::text, 'rnt-tenant-documents', to_jsonb(d)
  from rnt_tenant_documents d
),
tdocs2 as (
  select x.*,
         coalesce(x.dj ->> 'uploaded_at', x.dj ->> 'created_at') as stored_txt,
         substring(x.type from '^(?:verlaengerung|nk)_(\d{4}-\d{2}-\d{2})$') as day   -- Verlängerung ab … / NK period start
  from tdocs x
  where x.type <> 'kuendigung'                    -- the tenant's own Kündigung: their letter, not made by the app
),
tenant_rows as (
  -- Casa Castel
  select x.app, x.tid, x.type, x.variant, x.path, x.bucket, x.stored_txt, x.day,
         coalesce(nullif(btrim(tj ->> 'room'), ''), split_part(x.path, '/', 1)) as unit,
         coalesce(nullif(btrim(concat_ws(' ', tj ->> 'first_name', tj ->> 'last_name')), ''), nullif(btrim(tj ->> 'name'), ''),
                  '— (tenant deleted)') as tenant,
         tj ->> 'contract_type' as rec_ct, false as gewerbe, false as parking
  from tdocs2 x
  left join tenant_records t on t.id::text = x.tid
  left join lateral (select to_jsonb(t) as tj) j on true
  where x.app = 'casa'
  union all
  -- Rentals (up to 3 tenants on one contract)
  select x.app, x.tid, x.type, x.variant, x.path, x.bucket, x.stored_txt, x.day,
         coalesce(case when r.parking_id is not null then nullif(btrim(concat_ws(' ', p.name, p.parking_type)), '') else a.name end,
                  split_part(x.path, '/', 1)),
         coalesce(nullif(concat_ws(', ',
                    nullif(btrim(concat_ws(' ', rj ->> 'first_name',   rj ->> 'last_name')),   ''),
                    nullif(btrim(concat_ws(' ', rj ->> 'first_name_2', rj ->> 'last_name_2')), ''),
                    nullif(btrim(concat_ws(' ', rj ->> 'first_name_3', rj ->> 'last_name_3')), '')), ''),
                  '— (tenant deleted)'),
         rj ->> 'contract_type', coalesce(to_jsonb(a) ->> 'zimmer_type', '') = 'Gewerbefläche', r.parking_id is not null
  from tdocs2 x
  left join rnt_tenant_records r on r.id::text = x.tid
  left join lateral (select to_jsonb(r) as rj) j on true
  left join rentals_apartments a on a.id::text = r.apartment_id::text
  left join rentals_parking p on p.id::text = r.parking_id::text
  where x.app = 'rentals'
),
tenant_list as (
  select case t.app when 'casa' then 'Casa Castel' else 'Rentals' end as app, t.unit, t.tenant,
         case
           when t.type = 'mietvertrag' and t.parking then 'Parkplatz-Mietvertrag'
           when t.type = 'mietvertrag' and t.gewerbe then 'Gewerbemietvertrag'
           when t.type = 'mietvertrag' and t.app = 'rentals'
                and coalesce(fc.contract_type, t.rec_ct) = 'kurzzeit'          then 'Mietvertrag befristet'
           when t.type = 'mietvertrag'                                         then 'Mietvertrag'
           when t.type = 'kurzzeitmietvertrag'                                 then 'Mietvertrag befristet'
           when t.type = 'kurzzeitvertrag'                                     then 'Kurzzeitmietvertrag'
           when t.type = 'parkplatz_mietvertrag'                               then 'Parkplatz-Mietvertrag'
           when t.type = 'uebergabeprotokoll'                                  then 'Übergabeprotokoll'
           when t.type = 'einzug'                                              then 'Übergabe Einzug'
           when t.type = 'auszug'                                              then 'Übergabe Auszug'
           when t.type = 'kuendigungsbestaetigung'                             then 'Kündigungsbestätigung'
           when t.type like 'verlaengerung\_%' and t.day is not null then
             'Verlängerung ab ' || substr(t.day, 9, 2) || '.' || substr(t.day, 6, 2) || '.' || left(t.day, 4) ||
             case when t.parking then ' (Parkplatz-Mietvertrag)'
                  when t.gewerbe then ' (Gewerbemietvertrag)'
                  when rn.contract_type = 'kurzzeit' then case t.app when 'casa' then ' (Kurzzeitmietvertrag)' else ' (Mietvertrag befristet)' end
                  when rn.contract_type is not null then ' (Mietvertrag)'
                  else '' end
           when t.type like 'nk\_%' and t.day is not null then
             'NK-Abrechnung (period from ' || substr(t.day, 9, 2) || '.' || substr(t.day, 6, 2) || '.' || left(t.day, 4) || ')'
           else t.type
         end as document,
         case when t.type like 'nk\_%' and t.day is not null then 'own copy (your upload)'
              when t.variant = 'unsigned' then 'unsigned (app copy)'
              else 'signed (your scan)' end as copy,
         t.stored_txt, nullif(regexp_replace(t.path, '^.*/', ''), '') as file, t.bucket || '/' || t.path as storage
  from tenant_rows t
  -- the contract type of the first contract (Rentals: Mietvertrag or Mietvertrag befristet — as the app names it)
  left join lateral (select rp.contract_type from rent_periods rp
                     where rp.app = t.app and rp.tenant_id::text = t.tid and rp.contract_type in ('mietvertrag', 'kurzzeit')
                     order by rp.valid_from limit 1) fc on t.type = 'mietvertrag'
  -- the contract type of a Verlängerung (the renewal's rent entry from that day)
  left join lateral (select rp.contract_type from rent_periods rp
                     where rp.app = t.app and rp.tenant_id::text = t.tid and to_char(rp.valid_from, 'YYYY-MM-DD') = t.day
                     order by (rp.kind = 'renewal') desc limit 1) rn on t.type like 'verlaengerung\_%'
),
-- ── Settlements: NK letters kept on "Mark as sent" (Casa Castel, Rentals, hand-made letters of the Dashboard) ──
nk_list as (
  select case when n.app = 'casa' or (n.app = 'manual' and n.property_id = 7) then 'Casa Castel' else 'Rentals' end as app,
         coalesce(nullif(btrim(n.unit_label), ''), '—') as unit,
         coalesce(nullif(btrim(n.tenant_name), ''), '—') as tenant,
         'NK-Abrechnung ' || coalesce(to_char(n.period_from, 'DD.MM.YYYY') || '–' || to_char(n.period_to, 'DD.MM.YYYY'), n.year::text) ||
           case when n.app = 'manual' then ' (Settlements Dashboard)' else '' end as document,
         'sent letter (app copy)'::text as copy,
         coalesce(to_jsonb(n) ->> 'sent_at', to_jsonb(n) ->> 'created_at') as stored_txt,
         coalesce(nullif(n.file_name, ''), regexp_replace(n.file_path, '^.*/', '')) as file,
         'nk-letters/' || n.file_path as storage
  from nk_letters n
),
-- ── Maintenance: Schadensbericht / Renovierungsbericht / Bericht saved by the app (not your own uploads) ──
mt_list as (
  select 'Maintenance'::text as app,
         coalesce(nullif(concat_ws(' · ', nullif(btrim(c.property_name), ''),
                                         coalesce(nullif(btrim(cj ->> 'report_room'), ''), nullif(btrim(cj ->> 'area'), ''))), ''), '—') as unit,
         coalesce(nullif(btrim(cj ->> 'report_mieter'), ''), '—') as tenant,
         case d.doc_type when 'schadenbericht' then 'Schadensbericht' when 'renovierungsbericht' then 'Renovierungsbericht' else 'Bericht' end ||
           coalesce(' ' || nullif(btrim(cj ->> 'report_no'), ''), '') || coalesce(' · ' || nullif(btrim(c.title), ''), '') as document,
         'report (app copy)'::text as copy,
         coalesce(dj ->> 'created_at', dj ->> 'doc_date') as stored_txt,
         coalesce(nullif(d.file_name, ''), regexp_replace(d.file_path, '^.*/', '')) as file,
         'maintenance-docs/' || d.file_path as storage
  from maint_docs d
  cross join lateral (select to_jsonb(d) as dj) jd
  left join maint_cases c on c.id = d.case_id
  left join lateral (select to_jsonb(c) as cj) jc on true
  where d.doc_type in ('schadenbericht', 'renovierungsbericht', 'bericht')
    and coalesce((dj ->> 'generated')::boolean, false)
),
all_rows as (
  select app, unit, tenant, document, copy, stored_txt, file, storage from tenant_list
  union all select app, unit, tenant, document, copy, stored_txt, file, storage from mt_list
),
dated as (
  select r.*,
         case when r.stored_txt ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}(:?\d{2})?)?$'
              then r.stored_txt::timestamptz end as stored_at,                  -- date and time (UTC in the table)
         case when r.stored_txt ~ '^\d{4}-\d{2}-\d{2}$' then r.stored_txt::date end as stored_day   -- a bare date
  from all_rows r
),
dated2 as (
  select d.*, coalesce((d.stored_at at time zone 'Europe/Berlin')::date, d.stored_day) as day from dated d
)
select app, unit, tenant, document, copy,
       coalesce(to_char(stored_at at time zone 'Europe/Berlin', 'DD.MM.YYYY HH24:MI'), to_char(stored_day, 'DD.MM.YYYY'),
                '— (no date saved)') as stored,
       case
         when document like 'Übergabe%' then
           'Page 1: Zählerstände table with every meter · last page: a signature line for the Vermieter and for every Mieter '
           || '(a black square instead of a tick at Einzug/Auszug = made with the fault)'
         when app = 'Maintenance' then 'Before "Fotodokumentation": "Ort, Datum", the signature line and "Unterschrift"'
         when document like '%Parkplatz%' then 'Under ZAHLUNG & BANKVERBINDUNG: IBAN, BIC and "Alle Zahlungen per Überweisung. Verwendungszweck: …"'
         when document like '%Gewerbe%' then 'Page 1: the MIETZEIT block (Mietbeginn, Festlaufzeit) · § 7 Kleinreparaturen: last sentence fully readable'
         else 'The page before SONSTIGE ANMERKUNGEN ends with § 15 Sonstige Vereinbarungen (or § 16 Energieausweis)'
       end as check,
       file, storage
from dated2, params
where (day is null or day >= params.since)
  and (app <> 'Casa Castel' or document like 'Übergabe%')                    -- Casa Castel: only the Übergabeprotokolle
  and document not like 'Kündigungsbestätigung%' and document not like 'NK-Abrechnung%'
order by day desc nulls last, stored_at desc nulls last, app, unit, tenant, document, copy;
