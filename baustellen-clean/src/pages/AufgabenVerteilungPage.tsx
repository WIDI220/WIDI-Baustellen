import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { getLocalSession } from '@/pages/AuthPage';
import { feiertageNRW } from '@/lib/zeiterfassung';
import { TAETIGKEITEN } from '@/lib/taetigkeiten';
import { toast } from 'sonner';
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Trash2, BellOff } from 'lucide-react';

type Status = 'offen' | 'gesehen' | 'in_arbeit' | 'problem' | 'erledigt';
interface Rueckmeldung { id: string; datum: string; status: Status; text: string | null; fotos: { url: string; label: string }[]; erstellt_am: string; stunden: number | null; hw_zeiteintraege: { status: string; stunden: number } | null; }
export interface Zuweisung { id: string; employee_id: string; status: Status; gesehen_am: string | null; erledigt_am: string | null; aufgaben_rueckmeldungen: Rueckmeldung[]; }
export interface Aufgabe { id: string; titel: string; beschreibung: string | null; typ: string | null; ab_datum: string; faellig_am: string | null; erstellt_am: string; baustellen: { name: string } | null; aufgaben_zuweisungen: Zuweisung[]; }
interface TagZeile { zuweisung_id: string; employee_id: string; abwesend: boolean; gemeldet: boolean; }

export const STATUS: Record<Status, { label: string; farbe: string; bg: string }> = {
  offen:     { label: 'Nicht gesehen', farbe: '#475569', bg: '#f1f5f9' },
  gesehen:   { label: 'Gesehen',       farbe: '#1d4ed8', bg: '#eff6ff' },
  in_arbeit: { label: 'In Arbeit',     farbe: '#b45309', bg: '#fffbeb' },
  problem:   { label: 'Problem',       farbe: '#b91c1c', bg: '#fef2f2' },
  erledigt:  { label: 'Erledigt',      farbe: '#047857', bg: '#ecfdf5' },
};
export const TYPEN: Record<string, string> = {
  baustelle: 'Baustelle', tickets: 'Tickets', dguv: 'DGUV',
  ...Object.fromEntries(Object.entries(TAETIGKEITEN).map(([k, t]) => [k, t.label])),
};
export const iso = (d: Date) => d.toLocaleDateString('sv-SE');
const alsDatum = (s: string) => new Date(s + 'T12:00');
export const kurz = (s: string) => alsDatum(s).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', ...(s.slice(0, 4) !== String(new Date().getFullYear()) && { year: 'numeric' }) });
const lang = (s: string) => alsDatum(s).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const dauer = (ab: string, bis: string) => {
  let n = 0, tage = 0;
  for (const d = alsDatum(ab); iso(d) <= bis; d.setDate(d.getDate() + 1)) { tage++; if (d.getDay() % 6 && !feiertageNRW(d.getFullYear())[iso(d)]) n++; }
  return `${tage} Tag${tage > 1 ? 'e' : ''}, davon ${n} von Montag bis Freitag ohne Feiertage`;
};
const uhrzeit = (s: string) => new Date(s).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

const feld: React.CSSProperties = { width: '100%', padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14, background: '#fff', color: '#0f172a', fontFamily: 'inherit' };
const karte: React.CSSProperties = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 };
const knopf: React.CSSProperties = { padding: '10px 16px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' };
const knopfHaupt: React.CSSProperties = { ...knopf, background: '#be185d', borderColor: '#be185d', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 6 };

export function Marke({ label, farbe, bg }: { label: string; farbe: string; bg: string }) {
  return <span style={{ fontSize: 12, fontWeight: 700, color: farbe, background: bg, padding: '3px 9px', borderRadius: 6, whiteSpace: 'nowrap' }}>{label}</span>;
}

export const std = (n: number) => `${Number(n).toLocaleString('de-DE')} h`;
// Gemeldete Stunden zählen erst nach der Freigabe in den Stunden-Anfragen
export const freigabe = (r: Rueckmeldung) => !r.hw_zeiteintraege ? 'Zeiteintrag gelöscht'
  : ({ offen: 'Freigabe offen', genehmigt: 'genehmigt, noch nicht verbucht', verbucht: 'verbucht', abgelehnt: 'abgelehnt' } as Record<string, string>)[r.hw_zeiteintraege.status];

// Abgelehnte Stunden zählen nicht mit
export const summe = (z: Zuweisung) => z.aufgaben_rueckmeldungen.reduce((s, r) => s + (r.hw_zeiteintraege && r.hw_zeiteintraege.status !== 'abgelehnt' ? Number(r.stunden) : 0), 0);

export function Meldung({ r, mitDatum }: { r: Rueckmeldung; mitDatum?: boolean }) {
  return (
    <div style={{ marginTop: 8, fontSize: 14, color: '#334155' }}>
      <span style={{ color: '#64748b', fontSize: 13 }}>{mitDatum && `${kurz(r.datum)}, `}{uhrzeit(r.erstellt_am)} Uhr · </span>
      <strong style={{ color: STATUS[r.status].farbe }}>{STATUS[r.status].label}</strong>
      {r.stunden && <span> · <strong>{std(r.stunden)}</strong> ({freigabe(r)})</span>}
      {r.text && <p style={{ margin: '2px 0 0', whiteSpace: 'pre-wrap' }}>{r.text}</p>}
      {r.fotos.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          {r.fotos.map(f => <a key={f.url} href={f.url} target="_blank" rel="noreferrer"><img src={f.url} alt={f.label} style={{ width: 96, height: 72, objectFit: 'cover', borderRadius: 6 }} /></a>)}
        </div>
      )}
    </div>
  );
}

// Aufgaben vergibt nur Pascal; dieselbe Regel steht in der Datenbank (ist_aufgaben_chef)
export const istAufgabenChef = () => getLocalSession()?.email?.toLowerCase() === 'p.paredis@widi-hellersen.de';

export const useAufgaben = () => useQuery({
  queryKey: ['aufgaben'], enabled: istAufgabenChef(), refetchInterval: 60000,
  queryFn: async () => {
    const { data, error } = await supabase.from('aufgaben')
      .select('*, baustellen(name), aufgaben_zuweisungen(*, aufgaben_rueckmeldungen(*, hw_zeiteintraege(status, stunden)))').order('erstellt_am', { ascending: false });
    if (error) throw error;
    return data as Aufgabe[];
  },
});

interface Mitarbeiter { id: string; name: string; hatPush: boolean }

function NeueAufgabe({ mitarbeiter, onFertig }: { mitarbeiter: Mitarbeiter[]; onFertig: (gespeichert: boolean) => void }) {
  const [f, setF] = useState({ titel: '', beschreibung: '', typ: '', baustelle_id: '', ab: iso(new Date()), faellig: '' });
  const [gewaehlt, setGewaehlt] = useState<string[]>([]);
  const [speichert, setSpeichert] = useState(false);
  const { data: baustellen = [] } = useQuery({
    queryKey: ['aufgaben-baustellen'],
    queryFn: async () => (await supabase.from('baustellen').select('id,name').not('status', 'in', '(abgeschlossen,abgerechnet)').order('name')).data ?? [],
  });
  const umschalten = (id: string) => setGewaehlt(g => g.includes(id) ? g.filter(x => x !== id) : [...g, id]);
  const ohnePush = mitarbeiter.filter(m => gewaehlt.includes(m.id) && !m.hatPush).map(m => m.name);

  const speichern = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.faellig && f.faellig < f.ab) { toast.error('Das Ende liegt vor dem Start'); return; }
    if (!gewaehlt.length) { toast.error('Bitte mindestens einen Mitarbeiter wählen'); return; }
    setSpeichert(true);
    const { error } = await supabase.rpc('aufgabe_anlegen', {
      p_titel: f.titel, p_beschreibung: f.beschreibung, p_typ: f.typ || null, p_baustelle: f.typ === 'baustelle' ? f.baustelle_id : null,
      p_ab: f.ab, p_faellig: f.faellig || null, p_employees: gewaehlt,
    });
    setSpeichert(false);
    if (error) { toast.error(error.message); return; }
    toast.success(gewaehlt.length === 1 ? 'Aufgabe vergeben' : `Aufgabe an ${gewaehlt.length} Mitarbeiter vergeben`);
    onFertig(true);
  };

  const Beschriftung = ({ fuer, children }: { fuer: string; children: string }) =>
    <label htmlFor={fuer} style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#475569', marginBottom: 4 }}>{children}</label>;

  return (
    <form onSubmit={speichern} style={{ ...karte, display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 20 }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Neue Aufgabe</h2>
      <div>
        {Beschriftung({ fuer: 'a-titel', children: 'Aufgabe' })}
        <input id="a-titel" required autoFocus value={f.titel} onChange={e => setF({ ...f, titel: e.target.value })} placeholder="z. B. Osmoseanlage Salz auffüllen" style={feld} />
      </div>
      <div>
        {Beschriftung({ fuer: 'a-text', children: 'Beschreibung (optional)' })}
        <textarea id="a-text" rows={3} value={f.beschreibung} onChange={e => setF({ ...f, beschreibung: e.target.value })} style={{ ...feld, resize: 'vertical' }} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
        <div>
          {Beschriftung({ fuer: 'a-typ', children: 'Tätigkeit (optional)' })}
          <select id="a-typ" value={f.typ} onChange={e => setF({ ...f, typ: e.target.value })} style={feld}>
            <option value="">Keine</option>
            {Object.entries(TYPEN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {f.typ === 'baustelle' && (
          <div>
            {Beschriftung({ fuer: 'a-bs', children: 'Baustelle' })}
            <select id="a-bs" required value={f.baustelle_id} onChange={e => setF({ ...f, baustelle_id: e.target.value })} style={feld}>
              <option value="">Bitte wählen</option>
              {(baustellen as any[]).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        )}
        <div>
          {Beschriftung({ fuer: 'a-ab', children: 'Ab' })}
          <input id="a-ab" type="date" required value={f.ab} onChange={e => setF({ ...f, ab: e.target.value })} style={feld} />
        </div>
        <div>
          {Beschriftung({ fuer: 'a-bis', children: 'Bis / fällig am (optional)' })}
          <input id="a-bis" type="date" aria-describedby="a-zeitraum" value={f.faellig} onChange={e => setF({ ...f, faellig: e.target.value })} style={feld} />
        </div>
      </div>
      {f.ab && f.faellig && (f.faellig < f.ab
        ? <p id="a-zeitraum" role="alert" style={{ margin: 0, fontSize: 14, color: '#b91c1c' }}>Das Ende ({lang(f.faellig)}) liegt vor dem Start. Stimmt das Jahr?</p>
        : <p id="a-zeitraum" style={{ margin: 0, fontSize: 14, color: '#475569' }}>Läuft von {lang(f.ab)} bis {lang(f.faellig)}: {dauer(f.ab, f.faellig)}.</p>)}
      <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
        <legend style={{ fontSize: 13, fontWeight: 600, color: '#475569', marginBottom: 6 }}>Mitarbeiter</legend>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {mitarbeiter.map(m => {
            const an = gewaehlt.includes(m.id);
            return (
              <button key={m.id} type="button" aria-pressed={an} onClick={() => umschalten(m.id)}
                style={{ ...knopf, padding: '8px 12px', display: 'inline-flex', alignItems: 'center', gap: 6, ...(an ? { background: '#fdf2f8', borderColor: '#be185d', color: '#9d174d' } : {}) }}>
                {m.name}{!m.hatPush && <BellOff size={13} aria-label="Benachrichtigungen aus" style={{ color: '#94a3b8' }} />}
              </button>
            );
          })}
        </div>
        {ohnePush.length > 0 && <p style={{ margin: '8px 0 0', fontSize: 13, color: '#92400e' }}>Benachrichtigungen noch nicht eingeschaltet: {ohnePush.join(', ')}. Die Aufgabe steht trotzdem in der Zeiterfassung.</p>}
      </fieldset>
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="submit" disabled={speichert} style={{ ...knopfHaupt, opacity: speichert ? 0.6 : 1 }}>{speichert ? 'Wird vergeben...' : 'Aufgabe vergeben'}</button>
        <button type="button" onClick={() => onFertig(false)} style={knopf}>Abbrechen</button>
      </div>
    </form>
  );
}

export default function AufgabenVerteilungPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const heute = iso(new Date());
  const [ansicht, setAnsicht] = useState<'tag' | 'alle'>('tag');
  const [tag, setTag] = useState(heute);
  const [formOffen, setFormOffen] = useState(false);
  const [mitErledigten, setMitErledigten] = useState(false);

  const { data: aufgaben = [], isLoading, error } = useAufgaben();
  const { data: tagZeilen = [] } = useQuery({
    queryKey: ['aufgaben-tag', tag], refetchInterval: 60000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('aufgaben_tag', { p_datum: tag });
      if (error) throw error;
      return data as TagZeile[];
    },
  });
  const { data: mitarbeiter = [] } = useQuery({
    queryKey: ['aufgaben-mitarbeiter'],
    queryFn: async () => {
      const [e, l, p] = await Promise.all([
        supabase.from('employees').select('id,name').order('name'),
        supabase.from('handwerker_logins').select('employee_id').eq('aktiv', true),
        supabase.from('push_abos').select('employee_id'),
      ]);
      const mitLogin = new Set((l.data ?? []).map((x: any) => x.employee_id));
      const mitPush = new Set((p.data ?? []).map((x: any) => x.employee_id));
      return (e.data ?? []).map((x: any) => ({ id: x.id, name: x.name, hatPush: mitPush.has(x.id), hatLogin: mitLogin.has(x.id) }));
    },
  });
  const name = (id: string) => mitarbeiter.find(m => m.id === id)?.name ?? '…';
  const neuLaden = () => { qc.invalidateQueries({ queryKey: ['aufgaben'] }); qc.invalidateQueries({ queryKey: ['aufgaben-tag'] }); };

  const loeschen = async (a: Aufgabe) => {
    const n = a.aufgaben_zuweisungen.reduce((s, z) => s + z.aufgaben_rueckmeldungen.length, 0);
    if (!window.confirm(`Aufgabe „${a.titel}“ endgültig löschen?${n ? ` ${n} Rückmeldung${n > 1 ? 'en gehen' : ' geht'} mit verloren.` : ''}`)) return;
    const { error } = await supabase.from('aufgaben').delete().eq('id', a.id);
    if (error) toast.error(error.message); else neuLaden();
  };

  // ── Tagesübersicht ──
  const ft = feiertageNRW(alsDatum(tag).getFullYear())[tag];
  const wochentag = alsDatum(tag).getDay();
  const frei = !!ft || wochentag === 0 || wochentag === 6;
  const zuId = new Map(aufgaben.flatMap(a => a.aufgaben_zuweisungen.map(z => [z.id, { a, z }] as const)));
  const zeilen = tagZeilen.flatMap(t => { const x = zuId.get(t.zuweisung_id); return x ? [{ ...t, ...x, heute: x.z.aufgaben_rueckmeldungen.filter(r => r.datum === tag).sort((p, q) => p.erstellt_am.localeCompare(q.erstellt_am)) }] : []; });
  const erwartet = zeilen.filter(z => z.gemeldet || (!z.abwesend && !frei));
  const fehlt = erwartet.filter(z => !z.gemeldet);
  const letzte = (z: typeof zeilen[number]) => z.heute[z.heute.length - 1]?.status;
  const probleme = zeilen.filter(z => letzte(z) === 'problem').length;
  const erledigt = zeilen.filter(z => letzte(z) === 'erledigt').length;
  const proMa = [...new Set(zeilen.map(z => z.employee_id))].sort((a, b) => name(a).localeCompare(name(b)))
    .map(id => ({ id, zeilen: zeilen.filter(z => z.employee_id === id) }));
  const verschieben = (n: number) => { const d = alsDatum(tag); d.setDate(d.getDate() + n); setTag(iso(d)); };

  const istFertig = (a: Aufgabe) => a.aufgaben_zuweisungen.every(z => z.status === 'erledigt');
  const liste = aufgaben.filter(a => mitErledigten || !istFertig(a));

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', fontFamily: "'Inter', system-ui, sans-serif", color: '#0f172a' }}>
      <header style={{ background: '#fff', borderBottom: '1px solid #e2e8f0', padding: '16px 24px' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <button onClick={() => navigate('/')} style={{ ...knopf, display: 'inline-flex', alignItems: 'center', gap: 6 }}><ArrowLeft size={15} /> Startseite</button>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, flex: 1 }}>Aufgaben</h1>
          {!formOffen && <button onClick={() => setFormOffen(true)} style={knopfHaupt}><Plus size={16} /> Neue Aufgabe</button>}
        </div>
      </header>

      <main style={{ maxWidth: 1000, margin: '0 auto', padding: 24 }}>
        {formOffen && <NeueAufgabe mitarbeiter={mitarbeiter.filter(m => m.hatLogin)} onFertig={ok => { setFormOffen(false); if (ok) neuLaden(); }} />}

        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          {([['tag', 'Rückmeldungen am Tag'], ['alle', 'Alle Aufgaben']] as const).map(([k, l]) => (
            <button key={k} aria-pressed={ansicht === k} onClick={() => setAnsicht(k)}
              style={{ ...knopf, ...(ansicht === k ? { background: '#0f172a', borderColor: '#0f172a', color: '#fff' } : {}) }}>{l}</button>
          ))}
        </div>

        {error ? <p role="alert" style={{ ...karte, color: '#b91c1c' }}>Aufgaben konnten nicht geladen werden: {(error as Error).message}</p>
        : isLoading ? <p style={{ color: '#64748b' }}>Lädt...</p>
        : ansicht === 'tag' ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <button aria-label="Tag zurück" onClick={() => verschieben(-1)} style={{ ...knopf, padding: 10 }}><ChevronLeft size={16} /></button>
              <input type="date" aria-label="Tag" value={tag} onChange={e => e.target.value && setTag(e.target.value)} style={{ ...feld, width: 160 }} />
              <button aria-label="Tag vor" onClick={() => verschieben(1)} style={{ ...knopf, padding: 10 }}><ChevronRight size={16} /></button>
              {tag !== heute && <button onClick={() => setTag(heute)} style={knopf}>Heute</button>}
              <span style={{ fontSize: 14, color: '#475569', marginLeft: 8 }}>
                {alsDatum(tag).toLocaleDateString('de-DE', { weekday: 'long' })}{ft && `, ${ft}`}
              </span>
            </div>
            {zeilen.length > 0 && (
              <p style={{ fontSize: 16, margin: '0 0 16px' }}>
                <strong>{erwartet.length - fehlt.length} von {erwartet.length}</strong> Rückmeldungen da
                {erledigt > 0 && <>, <span style={{ color: '#047857', fontWeight: 600 }}>{erledigt} erledigt</span></>}
                {probleme > 0 && <>, <span style={{ color: '#b91c1c', fontWeight: 600 }}>{probleme} mit Problem</span></>}
              </p>
            )}
            {proMa.length === 0 ? <p style={{ ...karte, color: '#64748b', textAlign: 'center', padding: 40 }}>Für diesen Tag sind keine Aufgaben offen.</p> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {proMa.map(({ id, zeilen }) => (
                  <section key={id} style={karte}>
                    <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{name(id)}</h2>
                    {zeilen.map(({ a, z, heute: meldungen, abwesend }) => (
                      <div key={z.id} style={{ borderTop: '1px solid #e2e8f0', marginTop: 12, paddingTop: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
                          <span style={{ fontSize: 15, fontWeight: 600 }}>{a.titel}{a.baustellen && <span style={{ fontWeight: 400, color: '#64748b' }}> · {a.baustellen.name}</span>}</span>
                          {meldungen.length === 0 && (abwesend ? <Marke label="Abwesend" farbe="#475569" bg="#f1f5f9" /> : frei ? <Marke label="Frei" farbe="#475569" bg="#f1f5f9" />
                            : <Marke label={tag < heute ? 'Keine Rückmeldung' : tag === heute ? 'Noch keine Rückmeldung' : 'Geplant'} farbe={tag < heute ? '#b91c1c' : '#475569'} bg={tag < heute ? '#fef2f2' : '#f1f5f9'} />)}
                        </div>
                        {meldungen.map(r => <Meldung key={r.id} r={r} />)}
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 12, color: '#475569' }}>
              <input type="checkbox" checked={mitErledigten} onChange={e => setMitErledigten(e.target.checked)} /> Erledigte anzeigen
            </label>
            {liste.length === 0 ? <p style={{ ...karte, color: '#64748b', textAlign: 'center', padding: 40 }}>Keine offenen Aufgaben. Lege oben eine neue an.</p> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {liste.map(a => {
                  const ueberfaellig = !istFertig(a) && a.faellig_am && a.faellig_am < heute;
                  return (
                    <section key={a.id} style={karte}>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                        <div style={{ flex: 1 }}>
                          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{a.titel}</h2>
                          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                            {[a.typ && TYPEN[a.typ], a.baustellen?.name, `ab ${kurz(a.ab_datum)}`].filter(Boolean).join(' · ')}
                            {a.faellig_am && <span style={ueberfaellig ? { color: '#b91c1c', fontWeight: 600 } : undefined}> · {ueberfaellig ? 'überfällig seit' : 'bis'} {kurz(a.faellig_am)}</span>}
                          </p>
                          {a.beschreibung && <p style={{ margin: '6px 0 0', fontSize: 14, whiteSpace: 'pre-wrap', color: '#334155' }}>{a.beschreibung}</p>}
                        </div>
                        <button aria-label={`Aufgabe ${a.titel} löschen`} title="Löschen" onClick={() => loeschen(a)} style={{ ...knopf, padding: 8, color: '#b91c1c' }}><Trash2 size={15} /></button>
                      </div>
                      {[...a.aufgaben_zuweisungen].sort((x, y) => name(x.employee_id).localeCompare(name(y.employee_id))).map(z => (
                        <div key={z.id} style={{ borderTop: '1px solid #e2e8f0', marginTop: 12, paddingTop: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                            <span style={{ fontSize: 14, fontWeight: 600 }}>{name(z.employee_id)}{summe(z) > 0 && <span style={{ fontWeight: 400, color: '#64748b' }}> · {std(summe(z))} gemeldet</span>}</span>
                            <Marke {...STATUS[z.status]} />
                          </div>
                          {[...z.aufgaben_rueckmeldungen].sort((p, q) => q.erstellt_am.localeCompare(p.erstellt_am)).map(r => <Meldung key={r.id} r={r} mitDatum />)}
                        </div>
                      ))}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
