import * as XLSX from 'xlsx';

// Liest eine DGUV-Prüfliste (Monatsdatei .xlsx/.xlsm oder .csv) für die Roadmap.
// Die Blätter Pivot, Tabelle2 und Tabelle3 werden übersprungen: Es zählt das Blatt mit ID und NÄCHSTE PRÜFUNG.

const text = (v: unknown) => String(v ?? '').trim();

function datum(v: unknown): string | null {
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` : null;
  }
  const m = text(v).match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function csvText(buf: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

export function leseDguvListe(buf: ArrayBuffer, dateiname: string) {
  const wb = /\.(csv|txt)$/i.test(dateiname)
    ? XLSX.read(csvText(buf), { type: 'string', raw: true })
    : XLSX.read(buf, { type: 'array' });

  for (const name of wb.SheetNames) {
    const zeilen = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '' });
    const kopf = (zeilen[0] ?? []).map(h => text(h).toUpperCase());
    const sp = (titel: string) => kopf.indexOf(titel);
    if (sp('ID') < 0 || sp('NÄCHSTE PRÜFUNG') < 0) continue;

    const wert = (z: unknown[], titel: string) => text(z[sp(titel)]) || null;
    // Ein Gerät kann in einer Datei mehrfach stehen; die letzte Prüfung zählt.
    const proId = new Map<string, ReturnType<typeof geraet>>();
    const geraet = (z: unknown[]) => ({
      id: text(z[sp('ID')]).replace(/[\s.]/g, ''),
      bezeichnung: wert(z, 'BEZEICHNUNG'),
      intervall_monate: parseInt(text(z[sp('INTERVALL (MONATE)')])) || 12,
      letzte_pruefung: datum(z[sp('LETZTE PRÜFUNG')]),
      letzter_pruefer: wert(z, 'LETZTER PRÜFER'),
      naechste_pruefung: datum(z[sp('NÄCHSTE PRÜFUNG')]),
      abteilung: wert(z, 'ABTEILUNG'),
      kostenstelle: wert(z, 'KOSTENSTELLE'),
      gebaeude: wert(z, 'GEBÄUDE'),
      ebene: wert(z, 'EBENE'),
      liegenschaft: wert(z, 'LIEGENSCHAFT'),
      kundenbezeichnung: wert(z, 'KUNDEN-ID') ?? wert(z, 'KUNDENBEZEICHNUNG'),
      aktiv: true,
    });
    for (const z of zeilen.slice(1)) {
      const g = geraet(z);
      const alt = proId.get(g.id);
      if (g.id && g.letzte_pruefung && !(alt && alt.letzte_pruefung! > g.letzte_pruefung)) proId.set(g.id, g);
    }
    return [...proId.values()];
  }
  throw new Error('Kein Blatt mit den Spalten ID und NÄCHSTE PRÜFUNG gefunden.');
}
