-- Handwerker-App: neuer Punkt Türprüfungen.
alter table public.hw_zeiteintraege drop constraint hw_zeiteintraege_typ_check;
alter table public.hw_zeiteintraege add constraint hw_zeiteintraege_typ_check
  check (typ in ('baustelle','ticket','tickets','dguv','sonstiges','rufbereitschaft','osmose','medizintechnik','sibe','containerrunde','spuelungen_vertretung','tuerpruefungen'));
