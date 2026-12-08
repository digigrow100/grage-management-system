create or replace function public.create_booking_request(
  p_token text,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_vehicle_registration text,
  p_vehicle_make text,
  p_vehicle_model text,
  p_job_type text,
  p_preferred_date date,
  p_preferred_time time,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_garage_id uuid;
  v_enabled boolean;
  v_timezone text;
  v_id uuid;
begin
  select gs.id, gs.booking_widget_enabled, gs.timezone into v_garage_id, v_enabled, v_timezone
  from garage_settings gs
  where gs.booking_widget_token = p_token;

  if v_garage_id is null then
    raise exception 'Invalid booking link.';
  end if;

  if not v_enabled then
    raise exception 'This garage is not currently accepting online booking requests.';
  end if;

  if p_customer_name is null or btrim(p_customer_name) = '' then
    raise exception 'Name is required.';
  end if;

  if nullif(btrim(coalesce(p_customer_email, '')), '') is null
     and nullif(btrim(coalesce(p_customer_phone, '')), '') is null then
    raise exception 'An email address or phone number is required.';
  end if;

  if nullif(btrim(coalesce(p_customer_email, '')), '') is not null
     and btrim(p_customer_email) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid email address.';
  end if;

  if nullif(btrim(coalesce(p_customer_phone, '')), '') is not null
     and (btrim(p_customer_phone) !~ '^[+]?[0-9() .-]+$'
          or length(regexp_replace(p_customer_phone, '[^0-9]', '', 'g')) not between 7 and 15) then
    raise exception 'Enter a valid phone number.';
  end if;

  if p_preferred_time is not null and p_preferred_date is null then
    raise exception 'Choose a preferred date when entering a time.';
  end if;

  if p_preferred_date is not null
     and p_preferred_date < (now() at time zone coalesce(v_timezone, 'Europe/London'))::date then
    raise exception 'Preferred date cannot be in the past.';
  end if;

  if p_job_type not in (
    'vehicle_recovery', 'diagnostic', 'oil_service', 'full_service', 'mot',
    'tyre_replacement', 'vehicle_storage', 'mobile_tyre_fitting',
    'battery_replacement', 'other'
  ) then
    raise exception 'Invalid job type.';
  end if;

  insert into booking_requests (
    garage_id, customer_name, customer_email, customer_phone,
    vehicle_registration, vehicle_make, vehicle_model, job_type,
    preferred_date, preferred_time, notes
  ) values (
    v_garage_id, btrim(p_customer_name), nullif(btrim(p_customer_email), ''), nullif(btrim(p_customer_phone), ''),
    nullif(upper(btrim(p_vehicle_registration)), ''), nullif(btrim(p_vehicle_make), ''), nullif(btrim(p_vehicle_model), ''),
    p_job_type, p_preferred_date, p_preferred_time, nullif(btrim(p_notes), '')
  )
  returning id into v_id;

  return v_id;
end;
$$;
