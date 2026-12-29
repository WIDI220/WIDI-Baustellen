-- Aufgaben an Mitarbeiter verteilen, tägliche Rückmeldungen und Push auf die Tablets.
create extension if not exists pg_cron;

-- Nur Pascal vergibt Aufgaben und sieht die Rückmeldungen.
create function public.ist_aufgaben_chef() returns boolean
language sql stable set search_path = '' as $$
  select not public.is_hw() and coalesce(auth.jwt()->>'email', '') = 'p.paredis@widi-hellersen.de'
$$;

create table public.aufgaben (
  id uuid primary key default gen_random_uuid(),
  titel text not null check (btrim(titel) <> ''),
  beschreibung text,
  typ text check (typ in ('baustelle','tickets','dguv','containerrunde','rufbereitschaft','osmose','medizintechnik','sibe','spuelungen_vertretung','tuerpruefungen')),
  baustelle_id uuid references public.baustellen(id) on delete set null,
  ab_datum date not null default (now() at time zone 'Europe/Berlin')::date,
  faellig_am date,
  erstellt_am timestamptz not null default now(),
  check (faellig_am >= ab_datum)
);
create table public.aufgaben_zuweisungen (
  id uuid primary key default gen_random_uuid(),
  aufgabe_id uuid not null references public.aufgaben(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  status text not null default 'offen' check (status in ('offen','gesehen','in_arbeit','problem','erledigt')),
  gesehen_am timestamptz,
  erledigt_am timestamptz,
  unique (aufgabe_id, employee_id)
);
create index aufgaben_zuweisungen_employee_idx on public.aufgaben_zuweisungen (employee_id);
create table public.aufgaben_rueckmeldungen (
  id uuid primary key default gen_random_uuid(),
  zuweisung_id uuid not null references public.aufgaben_zuweisungen(id) on delete cascade,
  datum date not null default (now() at time zone 'Europe/Berlin')::date,
  status text not null check (status in ('in_arbeit','problem','erledigt')),
  text text,
  fotos jsonb not null default '[]'::jsonb,
  erstellt_am timestamptz not null default now()
);
create index aufgaben_rueckmeldungen_zuweisung_idx on public.aufgaben_rueckmeldungen (zuweisung_id, datum);
create table public.push_abos (
  endpoint text primary key,
  employee_id uuid not null references public.employees(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  erstellt_am timestamptz not null default now()
);
create index push_abos_employee_idx on public.push_abos (employee_id);
-- Schlüssel für den Push-Versand; kein Zugriff über die API, nur Datenbank und Edge Function.
create table public.push_config (
  einzige boolean primary key default true check (einzige),
  geheimnis text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  vapid_public text,
  vapid_private text
);
insert into public.push_config default values;

alter table public.aufgaben enable row level security;
alter table public.aufgaben_zuweisungen enable row level security;
alter table public.aufgaben_rueckmeldungen enable row level security;
alter table public.push_abos enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
revoke all on public.aufgaben, public.aufgaben_zuweisungen, public.aufgaben_rueckmeldungen, public.push_abos from anon;

create policy chef_all on public.aufgaben for all to authenticated using (public.ist_aufgaben_chef()) with check (public.ist_aufgaben_chef());
create policy chef_all on public.aufgaben_zuweisungen for all to authenticated using (public.ist_aufgaben_chef()) with check (public.ist_aufgaben_chef());
create policy chef_all on public.aufgaben_rueckmeldungen for all to authenticated using (public.ist_aufgaben_chef()) with check (public.ist_aufgaben_chef());
create policy chef_select on public.push_abos for select to authenticated using (public.ist_aufgaben_chef());
create policy hw_select on public.aufgaben_zuweisungen for select to authenticated using (public.is_hw() and employee_id = public.hw_employee_id());
create policy hw_select on public.aufgaben for select to authenticated using (public.is_hw() and exists (select 1 from public.aufgaben_zuweisungen z where z.aufgabe_id = aufgaben.id and z.employee_id = public.hw_employee_id()));
create policy hw_select on public.aufgaben_rueckmeldungen for select to authenticated using (public.is_hw() and exists (select 1 from public.aufgaben_zuweisungen z where z.id = zuweisung_id and z.employee_id = public.hw_employee_id()));

-- ── Push ────────────────────────────────────────────────────
create function public.push_senden(p_employees uuid[], p_titel text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.push_abos where employee_id = any(p_employees)) then
    perform net.http_post(
      url := 'https://uclsqnpqvphdbeutzzuu.supabase.co/functions/v1/push-senden',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-geheimnis', (select geheimnis from public.push_config)),
      body := jsonb_build_object('employees', p_employees, 'titel', p_titel, 'text', p_text),
      timeout_milliseconds := 20000);
  end if;
end $$;

create function public.push_public_key() returns text
language sql stable security definer set search_path = '' as $$ select vapid_public from public.push_config $$;

create function public.push_abo_speichern(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_hw() or public.hw_employee_id() is null then raise exception 'Kein Mitarbeiter-Login'; end if;
  -- nur echte Push-Dienste, sonst könnte ein Login den Server beliebige Adressen aufrufen lassen
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/' then
    raise exception 'Unbekannter Push-Dienst';
  end if;
  insert into public.push_abos (endpoint, employee_id, p256dh, auth)
  values (p_endpoint, public.hw_employee_id(), p_p256dh, p_auth)
  on conflict (endpoint) do update set employee_id = excluded.employee_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

create function public.push_abo_loeschen(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_abos where endpoint = p_endpoint and employee_id = public.hw_employee_id()
$$;

create function public.push_test() returns void
language sql security definer set search_path = '' as $$
  select public.push_senden(array[public.hw_employee_id()], 'Test', 'Benachrichtigungen funktionieren auf diesem Tablet.')
$$;

-- ── Aufgaben ────────────────────────────────────────────────
create function public.aufgabe_anlegen(p_titel text, p_beschreibung text, p_typ text, p_baustelle uuid, p_ab date, p_faellig date, p_employees uuid[]) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  if coalesce(cardinality(p_employees), 0) = 0 then raise exception 'Bitte mindestens einen Mitarbeiter wählen'; end if;
  insert into public.aufgaben (titel, beschreibung, typ, baustelle_id, ab_datum, faellig_am)
  values (btrim(p_titel), nullif(btrim(p_beschreibung), ''), p_typ, p_baustelle, p_ab, p_faellig) returning id into v_id;
  insert into public.aufgaben_zuweisungen (aufgabe_id, employee_id) select v_id, unnest(p_employees);
  return v_id;
end $$;

create function public.aufgabe_zugewiesen_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select a.titel, a.ab_datum, a.faellig_am, array_agg(n.employee_id) emps
             from neu n join public.aufgaben a on a.id = n.aufgabe_id group by a.id loop
    perform public.push_senden(r.emps, 'Neue Aufgabe', r.titel
      || case when r.ab_datum > (now() at time zone 'Europe/Berlin')::date then ' · ab ' || to_char(r.ab_datum, 'DD.MM.') else '' end
      || case when r.faellig_am is not null then ' · fällig ' || to_char(r.faellig_am, 'DD.MM.') else '' end);
  end loop;
  return null;
end $$;
create trigger aufgabe_zugewiesen_push after insert on public.aufgaben_zuweisungen
  referencing new table as neu for each statement execute function public.aufgabe_zugewiesen_push();

create function public.aufgaben_gesehen() returns void
language sql security definer set search_path = '' as $$
  update public.aufgaben_zuweisungen set status = 'gesehen', gesehen_am = now()
   where employee_id = public.hw_employee_id() and status = 'offen'
$$;

create function public.aufgabe_rueckmelden(p_zuweisung uuid, p_status text, p_text text, p_fotos jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare z public.aufgaben_zuweisungen; v_text text := nullif(btrim(p_text), '');
begin
  select * into z from public.aufgaben_zuweisungen
   where id = p_zuweisung and employee_id = public.hw_employee_id() for update;
  if z.id is null then raise exception 'Aufgabe nicht gefunden'; end if;
  if z.status = 'erledigt' then raise exception 'Aufgabe ist schon erledigt'; end if;
  if p_status = 'problem' and v_text is null then raise exception 'Bitte das Problem kurz beschreiben'; end if;
  insert into public.aufgaben_rueckmeldungen (zuweisung_id, status, text, fotos)
  values (z.id, p_status, v_text, coalesce(p_fotos, '[]'::jsonb));
  update public.aufgaben_zuweisungen
     set status = p_status, gesehen_am = coalesce(gesehen_am, now()), erledigt_am = case when p_status = 'erledigt' then now() end
   where id = z.id;
  if p_status = 'problem' then
    perform public.push_senden(
      (select array_agg(l.employee_id) from public.handwerker_logins l join public.employees e on e.id = l.employee_id where e.name = 'Paredis Pascal'),
      'Problem gemeldet',
      (select e.name from public.employees e where e.id = z.employee_id) || ': ' || (select a.titel from public.aufgaben a where a.id = z.aufgabe_id) || ' – ' || left(v_text, 120));
  end if;
end $$;

-- Wer an einem Tag eine Rückmeldung schuldet (Tagesübersicht und Erinnerung)
create function public.aufgaben_tag(p_datum date) returns table (zuweisung_id uuid, employee_id uuid, abwesend boolean, gemeldet boolean)
language sql stable security invoker set search_path = '' as $$
  select z.id, z.employee_id,
         exists (select 1 from public.mitarbeiter_abwesenheiten m where m.employee_id = z.employee_id and m.datum = p_datum),
         exists (select 1 from public.aufgaben_rueckmeldungen r where r.zuweisung_id = z.id and r.datum = p_datum)
    from public.aufgaben_zuweisungen z join public.aufgaben a on a.id = z.aufgabe_id
   where a.ab_datum <= p_datum
     and (z.erledigt_am is null or (z.erledigt_am at time zone 'Europe/Berlin')::date >= p_datum)
$$;

-- Läuft stündlich: Erinnerung Mo–Do 14 Uhr, Fr 13 Uhr; eine Stunde später die Zusammenfassung an Pascal.
create function public.aufgaben_tagesablauf(p_jetzt timestamptz default now()) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_ort timestamp := p_jetzt at time zone 'Europe/Berlin';
  v_tag date := v_ort::date;
  v_wt int := extract(isodow from v_ort);
  v_erinnern int := case when v_wt = 5 then 13 else 14 end;
  v_emps uuid[];
  v_soll int; v_ist int; v_problem int;
begin
  if v_wt > 5 or public.feiertag_nrw(v_tag) then return 'frei'; end if;
  if extract(hour from v_ort) = v_erinnern then
    select array_agg(distinct t.employee_id) into v_emps from public.aufgaben_tag(v_tag) t where not t.gemeldet and not t.abwesend;
    if v_emps is null then return 'alle gemeldet'; end if;
    perform public.push_senden(v_emps, 'Rückmeldung fehlt', 'Bitte gib noch kurz Bescheid, wie weit du mit deinen Aufgaben bist.');
    return 'erinnert: ' || cardinality(v_emps);
  elsif extract(hour from v_ort) = v_erinnern + 1 then
    select count(*), count(*) filter (where t.gemeldet) into v_soll, v_ist from public.aufgaben_tag(v_tag) t where t.gemeldet or not t.abwesend;
    if v_soll = 0 then return 'keine Aufgaben'; end if;
    select count(distinct r.zuweisung_id) into v_problem from public.aufgaben_rueckmeldungen r where r.datum = v_tag and r.status = 'problem';
    perform public.push_senden((select array_agg(e.id) from public.employees e where e.name = 'Paredis Pascal'), 'Aufgaben heute',
      v_ist || ' von ' || v_soll || ' Rückmeldungen da' || case when v_problem > 0 then ', ' || v_problem || ' mit Problem' else '' end || '.');
    return v_ist || '/' || v_soll || ' p' || v_problem;
  end if;
  return 'nichts';
end $$;

revoke execute on function public.push_senden(uuid[], text, text), public.aufgabe_zugewiesen_push(), public.aufgaben_tagesablauf(timestamptz) from public, anon, authenticated;
revoke execute on function public.push_public_key(), public.push_abo_speichern(text, text, text), public.push_abo_loeschen(text), public.push_test(),
  public.aufgabe_anlegen(text, text, text, uuid, date, date, uuid[]), public.aufgaben_gesehen(), public.aufgabe_rueckmelden(uuid, text, text, jsonb), public.aufgaben_tag(date) from public, anon;
grant execute on function public.push_public_key(), public.push_abo_speichern(text, text, text), public.push_abo_loeschen(text), public.push_test(),
  public.aufgabe_anlegen(text, text, text, uuid, date, date, uuid[]), public.aufgaben_gesehen(), public.aufgabe_rueckmelden(uuid, text, text, jsonb), public.aufgaben_tag(date) to authenticated;

select cron.schedule('aufgaben-tagesablauf', '0 10-15 * * 1-5', 'select public.aufgaben_tagesablauf()');
