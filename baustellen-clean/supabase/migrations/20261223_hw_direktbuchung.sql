-- Handwerker-App: Rufbereitschaft, Osmoseanlage, Medizintechnik und SiBe werden
-- ohne Freigabe direkt als interne Stunden gebucht.
alter table public.hw_zeiteintraege drop constraint hw_zeiteintraege_typ_check;
alter table public.hw_zeiteintraege add constraint hw_zeiteintraege_typ_check
  check (typ in ('baustelle','ticket','dguv','sonstiges','rufbereitschaft','osmose','medizintechnik','sibe'));

-- security definer: Handwerker dürfen interne_stunden per RLS nicht selbst beschreiben.
-- AFTER statt BEFORE: die RLS-Regel hw_own_insert verlangt beim Einfügen status = 'offen'.
create or replace function public.hw_direkt_verbuchen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.interne_stunden (employee_id, datum, stunden, beschreibung)
  values (new.controlling_employee_id, new.datum, new.stunden,
    case new.typ when 'rufbereitschaft' then 'Rufbereitschaft' when 'osmose' then 'Osmoseanlage'
                 when 'medizintechnik' then 'Medizintechnik' when 'sibe' then 'SiBe' end
    || ' – ' || coalesce(nullif(btrim(new.beschreibung), ''), new.mitarbeiter_name));
  update public.hw_zeiteintraege set status = 'verbucht', bearbeitet_am = now() where id = new.id;
  return null;
end $$;
revoke execute on function public.hw_direkt_verbuchen() from public, anon, authenticated;

create trigger hw_direkt_verbuchen after insert on public.hw_zeiteintraege
  for each row when (new.status = 'offen' and new.typ in ('rufbereitschaft','osmose','medizintechnik','sibe'))
  execute function public.hw_direkt_verbuchen();
