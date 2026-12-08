-- Labour hours can be fractional; invoices must preserve that quantity.
alter table public.invoice_line_items
  alter column quantity type numeric(10, 2)
  using quantity::numeric(10, 2);
