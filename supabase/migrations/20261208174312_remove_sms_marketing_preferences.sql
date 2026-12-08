-- SMS reminders and marketing communications are no longer offered.
-- Keep email_opt_in for email reminders and updates.
set local lock_timeout = '5s';

alter table public.customers
  drop column if exists sms_opt_in,
  drop column if exists marketing_opt_in;
