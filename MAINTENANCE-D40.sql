-- ═══ Maintenance · D40: a return in the PDFs "ohne Rückgaben" only when you add it (Dec 2026 · safe to run twice) ═══
-- The four PDF buttons (Rechnungsübersicht, Invoices, Kostenübersicht, Invoices of an entry) offer
-- "mit Rückgaben" · "ohne Rückgaben" when the list has returns.
--   mit Rückgaben  = every return, as before (its own line, taken off the receipt; its slip in Invoices)
--   ohne Rückgaben = only the returns you add (switch "Add to ohne PDF" on the return's row in the entry):
--                    such a return is a line of its own and is taken off its receipt, as in "mit";
--                    every other return is left out — its receipt shows its full price
--   pdf_ohne false = not added (the default: no return is in "ohne", run this file and nothing is added)
--   pdf_ohne true  = added
-- Only these Maintenance PDFs read it. Controlling, Settlements (its own switch settle_count), the Kaution card and
-- the app's Kosten do not change. Without this file the switches do not show and "ohne" has no returns.
alter table public.maint_costs add column if not exists pdf_ohne boolean not null default false;
comment on column public.maint_costs.pdf_ohne is
  'Maintenance PDFs "ohne Rückgaben" (Dec 2026): true = this return is shown there and taken off its receipt. Receipts ignore it.';
notify pgrst, 'reload schema';

-- check: the column is there · how many returns are added
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'maint_costs' and column_name = 'pdf_ohne') as column_ok,
  (select count(*) from public.maint_costs where return_of is not null) as returns,
  (select count(*) from public.maint_costs where return_of is not null and pdf_ohne) as returns_added;
