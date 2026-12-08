-- Preserve paid invoices while their garage exists. Permit FK cascade only
-- after the parent garage has already been removed in the same transaction.
create or replace function private.protect_paid_invoice_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not exists (select 1 from public.garage_settings where id = old.garage_id) then
    return old;
  end if;
  if old.status = 'paid' or exists (
    select 1 from public.invoice_payments where invoice_id = old.id
  ) then
    raise exception 'Invoices with recorded payments cannot be deleted.';
  end if;
  return old;
end;
$function$;
