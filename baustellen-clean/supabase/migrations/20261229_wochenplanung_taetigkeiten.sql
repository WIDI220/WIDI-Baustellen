-- Tätigkeiten der Zeiterfassung und Feiertage in der Wochenplanung.
alter table public.wochenplanung drop constraint wochenplanung_typ_check;
alter table public.wochenplanung add constraint wochenplanung_typ_check
  check (typ in ('baustelle','tickets','intern','dguv','begehung','extern','urlaub','krank','feiertag',
                 'containerrunde','rufbereitschaft','osmose','medizintechnik','sibe','spuelungen_vertretung','tuerpruefungen'));

-- Geplante Tätigkeiten zählen sofort als interne Stunden. Löscht man die Buchung, verschwindet der Block mit.
alter table public.wochenplanung add column intern_eintrag_id uuid references public.interne_stunden(id) on delete cascade;
create index wochenplanung_intern_eintrag_id_idx on public.wochenplanung (intern_eintrag_id);

-- Verbucht einen genehmigten Eintrag der Handwerker-App als interne Stunden. Ist die Tätigkeit an dem Tag
-- geplant, ersetzt die Buchung die Planung, damit die Stunden nicht doppelt zählen; sonst entsteht ein neuer Block.
-- security invoker: Handwerker-Logins scheitern an der RLS von interne_stunden.
create function public.hw_verbuchen_intern(p_id uuid, p_taetigkeit text) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  e public.hw_zeiteintraege;
  v_text text;
  v_plan uuid;
  v_intern uuid;
  v_planbar boolean;
begin
  select * into e from public.hw_zeiteintraege where id = p_id for update;
  if e.id is null or e.status <> 'genehmigt' then
    raise exception 'Eintrag ist nicht genehmigt oder schon verbucht';
  end if;
  v_text := p_taetigkeit || ' – ' || coalesce(nullif(btrim(e.beschreibung), ''), e.mitarbeiter_name);
  v_planbar := e.typ in ('containerrunde','rufbereitschaft','osmose','medizintechnik','sibe','spuelungen_vertretung','tuerpruefungen');

  if v_planbar then
    select w.id, i.id into v_plan, v_intern
      from public.wochenplanung w join public.interne_stunden i on i.id = w.intern_eintrag_id
     where w.mitarbeiter_id = e.controlling_employee_id and w.datum = e.datum and w.typ = e.typ
       and i.beschreibung like '%[Planung]'
     order by w.created_at limit 1;
  end if;

  if v_plan is not null then
    update public.interne_stunden set stunden = e.stunden, beschreibung = v_text where id = v_intern;
    update public.wochenplanung set stunden = e.stunden where id = v_plan;
  else
    insert into public.interne_stunden (employee_id, datum, stunden, beschreibung)
    values (e.controlling_employee_id, e.datum, e.stunden, v_text) returning id into v_intern;
    if v_planbar then
      insert into public.wochenplanung (mitarbeiter_id, datum, typ, bezeichnung, stunden, intern_eintrag_id)
      values (e.controlling_employee_id, e.datum, e.typ, p_taetigkeit, e.stunden, v_intern);
    end if;
  end if;
  update public.hw_zeiteintraege set status = 'verbucht', bearbeitet_am = now() where id = p_id;
end $$;
revoke execute on function public.hw_verbuchen_intern(uuid, text) from public, anon;
grant execute on function public.hw_verbuchen_intern(uuid, text) to authenticated;
