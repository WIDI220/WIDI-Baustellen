-- Wird eine Baustellen-Buchung gelöscht, verschwindet ihr Block in der Wochenplanung mit.
alter table public.wochenplanung add constraint wochenplanung_bs_eintrag_id_fkey
  foreign key (bs_eintrag_id) references public.bs_stundeneintraege(id) on delete cascade;
create index if not exists wochenplanung_bs_eintrag_id_idx on public.wochenplanung (bs_eintrag_id);
