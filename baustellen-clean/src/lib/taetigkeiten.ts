// Tätigkeiten der Zeiterfassung, die in der Wochenplanung planbar sind und als interne Stunden gebucht werden.
// Schlüssel und Bezeichnung müssen zu TYP in der Handwerker-App und zu hw_verbuchen_intern passen.
export const TAETIGKEITEN = {
  containerrunde:        { label: 'Containerrunde',       farbe: '#0e7490' },
  rufbereitschaft:       { label: 'Rufbereitschaft',      farbe: '#be185d' },
  osmose:                { label: 'Osmoseanlage',         farbe: '#0284c7' },
  medizintechnik:        { label: 'Medizintechnik',       farbe: '#7e22ce' },
  sibe:                  { label: 'SiBe',                 farbe: '#b45309' },
  spuelungen_vertretung: { label: 'Spülungen Vertretung', farbe: '#0f766e' },
  tuerpruefungen:        { label: 'Türprüfungen',         farbe: '#4d7c0f' },
} as const;
export type Taetigkeit = keyof typeof TAETIGKEITEN;

export const farbeZuTaetigkeit = (label: string): string =>
  Object.values(TAETIGKEITEN).find(t => t.label === label)?.farbe ?? '#64748b';
