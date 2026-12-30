// Selbsttest: npx esbuild src/lib/aufgabenTage.test.ts --bundle --platform=node | node
import { aufgabeAmTag as t } from './aufgabenTage';
const assert = { equal: (ist: unknown, soll: unknown) => { if (ist !== soll) throw new Error(`${ist} statt ${soll}`); } };
const a = { ab_datum: '2026-12-30', faellig_am: '2027-01-08' }, m = (datum: string, status: any, h = '10') => ({ datum, status, erstellt_am: `${datum}T${h}` });
const H = '2027-01-04';
assert.equal(t(a, null, [], '2026-12-29', H, false, false), null);
assert.equal(t(a, null, [], '2026-12-30', H, false, false), 'ohne_meldung');
assert.equal(t(a, null, [], '2027-01-01', H, true, false), null);
assert.equal(t(a, null, [], '2027-01-04', H, false, false), 'geplant');
assert.equal(t(a, null, [], '2027-01-08', H, false, false), 'geplant');
assert.equal(t(a, null, [], '2027-01-11', H, false, false), null);
assert.equal(t(a, null, [], '2027-01-11', '2027-01-12', false, false), 'ueberfaellig');
assert.equal(t(a, null, [m('2027-01-04', 'in_arbeit', '09'), m('2027-01-04', 'problem')], '2027-01-04', H, false, false), 'problem');
assert.equal(t(a, '2027-01-05', [m('2027-01-05', 'erledigt')], '2027-01-05', '2027-01-06', false, false), 'erledigt');
assert.equal(t(a, '2027-01-05', [], '2027-01-06', '2027-01-06', false, false), null);
assert.equal(t({ ab_datum: '2027-01-02', faellig_am: null }, null, [], '2027-01-02', '2027-01-02', true, false), 'geplant');
assert.equal(t({ ab_datum: '2026-12-30', faellig_am: null }, null, [], '2027-01-05', H, false, false), null);
// Samstag 02.01. und Feiertag 01.01.: eingeplant, solange der Tag nicht vorbei ist
assert.equal(t(a, null, [], '2027-01-02', '2026-12-30', false, true), 'geplant');
assert.equal(t(a, null, [], '2027-01-02', '2027-01-02', false, true), 'geplant');
assert.equal(t(a, null, [], '2027-01-02', H, false, true), null);
assert.equal(t(a, null, [m('2027-01-02', 'in_arbeit')], '2027-01-02', H, false, true), 'in_arbeit');
assert.equal(t(a, null, [], '2027-01-02', '2026-12-30', true, true), null);
console.log('ok');
