-- DGUV-Roadmap je Jahr. Bisher kam die Roadmap aus dguv_geraete.naechste_pruefung; sobald ein Gerät
-- neu geprüft wird, rutscht es ins nächste Jahr und fehlt im alten. dguv_roadmap hält jedes Jahr fest.
create table public.dguv_roadmap (
  geraet_id text not null,
  jahr int not null,
  faellig date not null,
  gebaeude text,
  ebene text,
  primary key (geraet_id, jahr)
);
alter table public.dguv_roadmap enable row level security;
create policy staff_all on public.dguv_roadmap for all to authenticated using (not is_hw()) with check (not is_hw());
revoke all on public.dguv_roadmap from anon;

-- Stand vor dem Einlesen der Prüflisten 2026 (nur für Rückfragen, kein Zugriff aus der App).
create table public.dguv_geraete_stand_2026 as select * from public.dguv_geraete;
alter table public.dguv_geraete_stand_2026 enable row level security;
revoke all on public.dguv_geraete_stand_2026 from anon, authenticated;

create function public.dguv_ebene(p_abteilung text) returns text language sql immutable set search_path = public as $$
  select case
    when p_abteilung !~ '^[A-Za-z][A-Za-z0-9]\.\d\d\.' then null
    when substr(p_abteilung, 4, 2) = '00' then 'E'
    when substr(p_abteilung, 4, 2)::int < 90 then substr(p_abteilung, 4, 2)::int || '.OG'
    else 100 - substr(p_abteilung, 4, 2)::int || '.UG' end
$$;

-- Gebäude aus dem Raumkürzel: Die Spalte GEBÄUDE in den Monatslisten ist uneinheitlich, ABTEILUNG nicht.
create function public.dguv_gebaeude(p_abteilung text, p_kunde text) returns text language sql immutable set search_path = public as $$
  select case
    when p_abteilung !~ '^[A-Za-z][A-Za-z0-9]\.\d\d\.' then null
    when p_kunde like '68 -%' then 'Reha-Klinik Lüdenscheid'
    when p_kunde like '007 -%' then 'Senioren Letmathe'
    else case upper(left(p_abteilung, 2))
      when 'H1' then 'H1 Verwaltung' when 'H2' then 'H2' when 'H3' then 'H3' when 'H4' then 'H4' when 'H5' then 'H5'
      when 'H6' then 'Senioren Lüdenscheid' when 'H7' then 'H7 Seminarzentrum' when 'H8' then 'Reha-Klinik Lüdenscheid'
      when 'HB' then 'HB Anbau West' when 'HD' then 'Dialyse Lüdenscheid' when 'HH' then 'KH Lüdenscheid'
      when 'HK' then 'KITA Kindertagesstätte' when 'HT' then 'H11 Tagespflege' when 'HW' then 'H10 Wohnheim'
      when 'IF' then 'Senioren Letmathe' when 'IR' then 'Reha-Klinik Iserlohn' when 'IZ' then 'Reha-Klinik Iserlohn'
      when 'LH' then 'Hospiz Mutter Teresa' when 'LK' then 'KH Letmathe' when 'LT' then 'Senioren Letmathe'
      when 'RH' then 'Reha Klink Hagen' when 'BR' then 'Reha Klink Hagen'
      when 'WK' then 'KH Werdohl' when 'WP' then 'Senioren Werdohl' end end
$$;

-- Bestehende Roadmap 2026 (und die schon geprüften Geräte 2027) unverändert übernehmen.
insert into public.dguv_roadmap
select id, extract(year from naechste_pruefung)::int, naechste_pruefung, gebaeude, coalesce(nullif(ebene, 'nan'), dguv_ebene(abteilung))
from public.dguv_geraete where naechste_pruefung >= '2026-01-01';

create function public.dguv_geraet_einordnen() returns trigger language plpgsql set search_path = public as $$
begin
  -- Ältere Liste überschreibt nie eine neuere Prüfung.
  if tg_op = 'UPDATE' and coalesce(new.letzte_pruefung, '-infinity') < old.letzte_pruefung then return null; end if;
  new.gebaeude := coalesce(dguv_gebaeude(new.abteilung, new.kundenbezeichnung), new.gebaeude);
  new.ebene := coalesce(dguv_ebene(new.abteilung), new.ebene);
  -- Nicht bestandene Geräte tragen in den Listen einen Termin im selben Jahr; sie gehören nicht in den Plan des Folgejahres.
  if new.naechste_pruefung is not null
     and (new.letzte_pruefung is null or extract(year from new.naechste_pruefung) > extract(year from new.letzte_pruefung)) then
    insert into dguv_roadmap values (new.id, extract(year from new.naechste_pruefung)::int, new.naechste_pruefung, new.gebaeude, new.ebene)
    on conflict (geraet_id, jahr) do update set faellig = excluded.faellig, gebaeude = excluded.gebaeude, ebene = excluded.ebene
    where excluded.faellig >= dguv_roadmap.faellig;
  elsif new.naechste_pruefung is not null then
    -- Zuletzt durchgefallen: ein früher eingetragener Folgetermin gilt nicht mehr.
    delete from dguv_roadmap where geraet_id = new.id and jahr > extract(year from new.naechste_pruefung);
  end if;
  return new;
end $$;
create trigger dguv_geraet_einordnen before insert or update on public.dguv_geraete
  for each row execute function public.dguv_geraet_einordnen();

-- Zusammengefasst statt 37.000 Einzelzeilen in den Browser.
create function public.dguv_roadmap_daten() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select to_char(faellig, 'YYYY-MM') as monat, coalesce(nullif(gebaeude, ''), 'Unbekannt') as gebaeude, coalesce(ebene, '') as ebene, count(*)::int as anzahl
    from dguv_roadmap group by 1, 2, 3) x
$$;
revoke execute on function public.dguv_roadmap_daten() from public, anon;
grant execute on function public.dguv_roadmap_daten() to authenticated;
