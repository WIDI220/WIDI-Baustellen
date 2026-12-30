export interface TagMeldung { datum: string; erstellt_am: string; status: 'in_arbeit' | 'problem' | 'erledigt' | 'offen' | 'gesehen'; }
export type TagStand = 'in_arbeit' | 'problem' | 'erledigt' | 'geplant' | 'ueberfaellig' | 'ohne_meldung';

/**
 * Wie eine Aufgabe an einem Tag in der Wochenplanung steht, null = gar nicht.
 * Sie läuft vom Start bis zur Fälligkeit und danach weiter bis heute, solange sie nicht erledigt ist.
 * abwesend (Urlaub, Krank): nur Tage mit Rückmeldung sowie Start und Fälligkeit bleiben sichtbar.
 * freiwillig (Wochenende, Feiertag): wird eingeplant, eine fehlende Rückmeldung gilt aber nicht als Lücke.
 */
export function aufgabeAmTag(
  a: { ab_datum: string; faellig_am: string | null }, erledigtTag: string | null,
  meldungen: TagMeldung[], tag: string, heute: string, abwesend: boolean, freiwillig: boolean,
): TagStand | null {
  const amTag = meldungen.filter(m => m.datum === tag).sort((x, y) => x.erstellt_am.localeCompare(y.erstellt_am));
  if (amTag.length) return amTag[amTag.length - 1].status as TagStand;
  const plan = a.faellig_am ?? a.ab_datum;
  const ende = erledigtTag ?? (plan > heute ? plan : heute);
  if (tag < a.ab_datum || tag > ende) return null;
  if (abwesend) return tag === a.ab_datum || tag === a.faellig_am ? 'geplant' : null;
  if (freiwillig && tag < heute) return null;
  if (a.faellig_am && tag > a.faellig_am) return 'ueberfaellig';
  return tag < heute ? 'ohne_meldung' : 'geplant';
}
