-- Passwörter verwaltet nur Supabase Auth. Die alte Spalte nimmt keine Passwörter mehr an.
alter table public.app_users alter column password_hash set default '-';
alter table public.app_users add constraint app_users_kein_klartext check (password_hash in ('', '-'));
