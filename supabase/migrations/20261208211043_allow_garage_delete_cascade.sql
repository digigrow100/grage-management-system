-- Keep the last-owner guard for existing garages, while allowing the
-- membership cascade after its parent garage has been deleted.
create or replace function private.guard_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_garage uuid;
  owner_added boolean := false;
  owner_removed boolean := false;
begin
  if tg_op = 'INSERT' then
    target_garage := new.garage_id;
    owner_added := new.role = 'owner';
  elsif tg_op = 'UPDATE' then
    if new.garage_id is distinct from old.garage_id or new.user_id is distinct from old.user_id then
      raise exception 'A membership cannot be moved to another garage or user.';
    end if;
    target_garage := old.garage_id;
    owner_added := old.role <> 'owner' and new.role = 'owner';
    owner_removed := old.role = 'owner' and new.role <> 'owner';
  else
    target_garage := old.garage_id;
    owner_removed := old.role = 'owner';
  end if;

  if owner_added or owner_removed then
    perform 1 from public.garage_settings where id = target_garage for update;
    if not found and tg_op = 'DELETE' then
      return old;
    end if;

    if auth.uid() is not null and not exists (
      select 1 from public.garage_members m
      where m.garage_id = target_garage and m.user_id = auth.uid() and m.role = 'owner'
    ) and not (tg_op = 'INSERT' and new.user_id = auth.uid() and not exists (
      select 1 from public.garage_members m where m.garage_id = target_garage
    )) then
      raise exception 'Only a garage owner can change ownership.' using errcode = '42501';
    end if;

    if owner_removed and not exists (
      select 1 from public.garage_members m
      where m.garage_id = target_garage and m.role = 'owner' and m.id <> old.id
    ) then
      raise exception 'A garage must always have at least one owner.';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;
