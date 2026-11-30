-- Supabase Cron and pg_net run the private cleanup gate. The URL is configured per environment.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
