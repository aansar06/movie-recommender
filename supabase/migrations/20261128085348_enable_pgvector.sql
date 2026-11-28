-- Enable pgvector for movie vectors and nearest-movie search (plan Sections 3, 6 and 8).
--
-- Installed into the `extensions` schema, Supabase's convention for extensions,
-- so its types and functions stay out of `public`, the schema Supabase's
-- auto-generated API exposes.
-- `if not exists` makes this safe on a database where the extension is already on.
create extension if not exists vector with schema extensions;
