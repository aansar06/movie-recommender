-- Close Supabase's public email sign-up (plan Section 21, A52).
--
-- Email accounts are created only by the API (POST /api/v1/auth/signup) through
-- Auth's admin API, which does not run this hook. Anyone calling Auth's public
-- /signup or /otp endpoints to create an email account is refused, so nobody
-- can plant a password on someone else's address. Google sign-ups carry the
-- provider "google" and pass. Turned on by [auth.hook.before_user_created] in
-- supabase/config.toml; the hosted project turns it on in the dashboard (M9).

-- A schema the Data API does not expose (config.toml [api] schemas), so the
-- function cannot be called over HTTP.
create schema if not exists private;

create or replace function private.before_user_created(event jsonb)
returns jsonb
language sql
stable
as $$
  select case
    when event -> 'user' -> 'app_metadata' ->> 'provider' = 'email' then
      jsonb_build_object(
        'error', jsonb_build_object(
          'http_code', 403,
          'message', 'Sign up through the app.'
        )
      )
    else '{}'::jsonb
  end;
$$;

-- Only Supabase Auth may run it. Postgres grants EXECUTE to PUBLIC by default.
revoke all on function private.before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
