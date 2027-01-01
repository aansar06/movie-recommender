-- The demo account's email-change lock (plan Section 21, A56).
--
-- A demo session could otherwise ask Supabase Auth to change the account's
-- email, and Auth emails the new address before saving anything, so strangers
-- could receive our emails. While `is_sso_user` is true, Auth refuses email and
-- password changes before sending anything (checked on local Supabase
-- 2027-01-01). It also refuses password sign-in, so POST /api/v1/demo/session
-- unlocks the account, signs in, and locks it again.
--
-- `is_sso_user` is an Auth internal column, not a documented setting. An
-- integration test fails if a demo session can change the email; if hosted
-- Supabase refuses these functions, A56's fallback drops the lock.

-- Both functions touch only accounts marked as the demo account in
-- app_metadata, which only the admin API can set. Run as their owner (security
-- definer) because the caller cannot update auth.users directly; search_path is
-- empty so every name below is schema-qualified and cannot be hijacked.
create or replace function private.lock_demo_account(demo_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update auth.users
  set is_sso_user = true
  where id = demo_user_id
    and raw_app_meta_data ->> 'demo' = 'true';
$$;

create or replace function private.unlock_demo_account(demo_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update auth.users
  set is_sso_user = false
  where id = demo_user_id
    and raw_app_meta_data ->> 'demo' = 'true';
$$;

-- Postgres grants EXECUTE to PUBLIC by default. Only the owner (the role the
-- API connects as locally) keeps it; Milestone 9 checks the hosted API role.
revoke all on function private.lock_demo_account(uuid) from public, anon, authenticated;
revoke all on function private.unlock_demo_account(uuid) from public, anon, authenticated;
