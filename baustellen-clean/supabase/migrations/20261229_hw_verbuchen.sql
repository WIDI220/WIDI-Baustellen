-- Verbucht einen genehmigten Eintrag der Handwerker-App in einem Schritt (Stunden, Fotos, Wochenplanung, Status).
-- Ist die Arbeit an dem Tag geplant, ersetzt die Buchung die Planung, damit die Stunden nicht doppelt zählen.
-- security invoker: Handwerker-Logins scheitern an der RLS.
create or replace function public.hw_verbuchen(p_id uuid, p_taetigkeit text) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  e public.hw_zeiteintraege;
  v_text text;
  v_plan uuid;
  v_buchung uuid;
  v_planbar boolean;
  v_fotos jsonb;
begin
  select * into e from public.hw_zeiteintraege where id = p_id for update;
  if e.id is null or e.status <> 'genehmigt' then
    raise exception 'Eintrag ist nicht genehmigt oder schon verbucht';
  end if;

  if e.typ = 'baustelle' and e.controlling_baustelle_id is not null then
    v_text := coalesce(nullif(btrim(e.beschreibung), ''), 'App-Eintrag: ' || e.mitarbeiter_name);
    select id into v_buchung from public.bs_stundeneintraege
     where baustelle_id = e.controlling_baustelle_id and mitarbeiter_id = e.controlling_employee_id
       and datum = e.datum and beschreibung = '[Planung]'
     order by created_at limit 1;
    if v_buchung is not null then
      update public.bs_stundeneintraege set stunden = e.stunden, beschreibung = v_text where id = v_buchung;
      update public.wochenplanung set stunden = e.stunden where bs_eintrag_id = v_buchung;
    else
      -- den Block in der Wochenplanung legt trg_stunden_to_wochenplanung an
      insert into public.bs_stundeneintraege (baustelle_id, mitarbeiter_id, datum, stunden, beschreibung)
      values (e.controlling_baustelle_id, e.controlling_employee_id, e.datum, e.stunden, v_text);
    end if;

    -- foto_vorher/foto_nachher stehen auch in fotos, daher nur bei alten Einträgen ohne fotos verwenden
    v_fotos := e.fotos;
    if v_fotos is null or jsonb_typeof(v_fotos) <> 'array' or v_fotos = '[]'::jsonb then
      select coalesce(jsonb_agg(jsonb_build_object('url', f.url, 'label', f.label)), '[]'::jsonb) into v_fotos
        from (values (e.foto_vorher, 'Vorher'), (e.foto_nachher, 'Nachher')) f(url, label) where f.url is not null;
    end if;
    insert into public.bs_fotos (baustelle_id, url, kategorie, datum, hochgeladen_von, beschreibung)
    select e.controlling_baustelle_id, f->>'url',
           case when lower(btrim(f->>'label')) in ('vorher','nachher','maengel','abnahme','fortschritt','fertig','beleg')
                then lower(btrim(f->>'label')) else 'sonstiges' end,
           e.datum, e.controlling_employee_id, coalesce(f->>'label', 'Foto') || ' – ' || e.mitarbeiter_name
      from jsonb_array_elements(v_fotos) f;
  else
    v_text := p_taetigkeit || ' – ' || coalesce(nullif(btrim(e.beschreibung), ''), e.mitarbeiter_name);
    v_planbar := e.typ in ('tickets','dguv','containerrunde','rufbereitschaft','osmose','medizintechnik','sibe','spuelungen_vertretung','tuerpruefungen');

    if v_planbar then
      -- Tickets und DGUV werden ohne interne Stunden geplant, die übrigen mit einer Buchung „[Planung]“
      select w.id, w.intern_eintrag_id into v_plan, v_buchung
        from public.wochenplanung w left join public.interne_stunden i on i.id = w.intern_eintrag_id
       where w.mitarbeiter_id = e.controlling_employee_id and w.datum = e.datum and w.typ = e.typ
         and (i.beschreibung like '%[Planung]' or (w.intern_eintrag_id is null and e.typ in ('tickets','dguv')))
       order by w.created_at limit 1;
    end if;

    if v_buchung is not null then
      update public.interne_stunden set stunden = e.stunden, beschreibung = v_text where id = v_buchung;
    else
      insert into public.interne_stunden (employee_id, datum, stunden, beschreibung)
      values (e.controlling_employee_id, e.datum, e.stunden, v_text) returning id into v_buchung;
    end if;
    if v_plan is not null then
      update public.wochenplanung set stunden = e.stunden, intern_eintrag_id = v_buchung where id = v_plan;
    elsif v_planbar then
      insert into public.wochenplanung (mitarbeiter_id, datum, typ, bezeichnung, stunden, intern_eintrag_id)
      values (e.controlling_employee_id, e.datum, e.typ, p_taetigkeit, e.stunden, v_buchung);
    end if;
  end if;
  update public.hw_zeiteintraege set status = 'verbucht', bearbeitet_am = now() where id = p_id;
end $$;
revoke execute on function public.hw_verbuchen(uuid, text) from public, anon;
grant execute on function public.hw_verbuchen(uuid, text) to authenticated;

-- Übergang für noch geöffnete ältere App-Fenster
create or replace function public.hw_verbuchen_intern(p_id uuid, p_taetigkeit text) returns void
language sql security invoker set search_path = '' as $$ select public.hw_verbuchen(p_id, p_taetigkeit) $$;
