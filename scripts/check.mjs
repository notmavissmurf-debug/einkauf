#!/usr/bin/env node
// Schnelltest: prüft app/offers.json (und sortiment.json, falls vorhanden) gegen das Schema.
import { readFile } from 'node:fs/promises';
import { cleanOffers, cleanSortiment, cleanTram, cleanBusy, weekOf, berlinDate } from './lib.mjs';

const read = async f => JSON.parse(await readFile(new URL('../app/' + f, import.meta.url), 'utf8'));
let ok = true;
try {
  const o = cleanOffers(await read('offers.json'));
  console.log(`offers.json ok: KW ${o.week.kw}, ${o.groups.length} Gruppen, ${o.groups.reduce((n, g) => n + g.items.length, 0)} Angebote`);
} catch (e) { ok = false; console.error('offers.json:', e.message); }
try {
  const s = cleanSortiment(await read('sortiment.json'));
  console.log(`sortiment.json ok: ${s.products.length} Produkte`);
} catch (e) { if (e.code === 'ENOENT') console.log('sortiment.json: noch nicht vorhanden (optional)'); else { ok = false; console.error('sortiment.json:', e.message); } }
try {
  const tr = cleanTram(await read('tram.json'));
  const old = tr.to < berlinDate();
  console.log(`tram.json ${old ? 'ABGELAUFEN' : 'ok'}: ${Object.keys(tr.days).length} Tage (${tr.from} bis ${tr.to}), Fahrzeit ${tr.ride} Min`);
  if (old) console.log('  Hinweis: Fahrplan ist abgelaufen, die App zeigt dann nur den KVB-Link.');
} catch (e) { if (e.code === 'ENOENT') console.log('tram.json: noch nicht vorhanden (optional)'); else { ok = false; console.error('tram.json:', e.message); } }
try {
  const b = cleanBusy(await read('busy.json'));
  console.log(`busy.json ok: ${Object.keys(b.hours).length} Wochentage, Stand ${b.fetched || '?'}`);
} catch (e) { if (e.code === 'ENOENT') console.log('busy.json: noch nicht vorhanden (optional)'); else { ok = false; console.error('busy.json:', e.message); } }
const t = weekOf('2026-11-27');
if (t.kw !== 48 || t.from !== '2026-11-23' || t.to !== '2026-11-28') { ok = false; console.error('weekOf falsch', t); }
const t2 = weekOf('2027-01-01');
if (t2.kw !== 53 || t2.from !== '2026-12-28') { ok = false; console.error('weekOf Jahreswechsel falsch', t2); }
process.exit(ok ? 0 : 1);
