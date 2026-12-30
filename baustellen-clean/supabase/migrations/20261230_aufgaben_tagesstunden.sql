-- Tagesstunden direkt in der Rückmeldung. Sie legen einen offenen Zeiteintrag an und zählen erst nach Freigabe.
alter table public.aufgaben_rueckmeldungen
  add column stunden numeric check (stunden > 0 and stunden <= 24),
  add column zeiteintrag_id uuid references public.hw_zeiteintraege(id) on delete set null;
create index aufgaben_rueckmeldungen_zeiteintrag_idx on public.aufgaben_rueckmeldungen (zeiteintrag_id);

drop function public.aufgabe_rueckmelden(uuid, text, text, jsonb);
create function public.aufgabe_rueckmelden(p_zuweisung uuid, p_status text, p_text text, p_fotos jsonb, p_datum date default null, p_stunden numeric default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  z public.aufgaben_zuweisungen;
  a public.aufgaben;
  v_text text := nullif(btrim(p_text), '');
  v_heute date := (now() at time zone 'Europe/Berlin')::date;
  v_datum date := coalesce(p_datum, (now() at time zone 'Europe/Berlin')::date);
  v_letzte date;
  v_name text;
  v_eintrag uuid;
begin
  select * into z from public.aufgaben_zuweisungen
   where id = p_zuweisung and employee_id = public.hw_employee_id() for update;
  if z.id is null then raise exception 'Aufgabe nicht gefunden'; end if;
  if z.status = 'erledigt' then raise exception 'Aufgabe ist schon erledigt'; end if;
  if p_status = 'problem' and v_text is null then raise exception 'Bitte das Problem kurz beschreiben'; end if;
  select * into a from public.aufgaben where id = z.aufgabe_id;
  if v_datum > v_heute then raise exception 'Der Tag liegt in der Zukunft'; end if;
  if v_datum < least(a.ab_datum, v_heute) then raise exception 'Der Tag liegt vor dem Start der Aufgabe'; end if;
  select max(datum) into v_letzte from public.aufgaben_rueckmeldungen where zuweisung_id = z.id;
  if p_status = 'erledigt' and v_datum < v_letzte then raise exception 'Für einen späteren Tag gibt es schon eine Rückmeldung'; end if;

  if p_stunden is not null then
    select coalesce(max(l.name), max(e.name)) into v_name
      from public.employees e left join public.handwerker_logins l on l.employee_id = e.id and l.aktiv where e.id = z.employee_id;
    insert into public.hw_zeiteintraege (controlling_employee_id, mitarbeiter_name, controlling_baustelle_id, datum, typ, beschreibung, stunden, fotos, status)
    values (z.employee_id, v_name, a.baustelle_id, v_datum, coalesce(a.typ, 'sonstiges'), a.titel || coalesce(' – ' || v_text, ''), p_stunden, coalesce(p_fotos, '[]'::jsonb), 'offen')
    returning id into v_eintrag;
  end if;
  insert into public.aufgaben_rueckmeldungen (zuweisung_id, datum, status, text, fotos, stunden, zeiteintrag_id)
  values (z.id, v_datum, p_status, v_text, coalesce(p_fotos, '[]'::jsonb), p_stunden, v_eintrag);

  -- Nachgetragene Tage ändern den aktuellen Stand nicht
  if v_letzte is null or v_datum >= v_letzte then
    update public.aufgaben_zuweisungen
       set status = p_status, gesehen_am = coalesce(gesehen_am, now()),
           erledigt_am = case when p_status = 'erledigt' then case when v_datum = v_heute then now() else (v_datum + time '12:00') at time zone 'Europe/Berlin' end end
     where id = z.id;
  end if;
  if p_status = 'problem' then
    perform public.push_senden(
      (select array_agg(l.employee_id) from public.handwerker_logins l join public.employees e on e.id = l.employee_id where e.name = 'Paredis Pascal'),
      'Problem gemeldet',
      (select e.name from public.employees e where e.id = z.employee_id) || ': ' || a.titel || ' – ' || left(v_text, 120));
  end if;
end $$;
revoke execute on function public.aufgabe_rueckmelden(uuid, text, text, jsonb, date, numeric) from public, anon;
grant execute on function public.aufgabe_rueckmelden(uuid, text, text, jsonb, date, numeric) to authenticated;
