// Baut app/sortiment.json frisch von den Kategorieseiten auf aldi-sued.de (normales Sortiment mit Preisen und Bildern).
//
// Aufruf:
//   node scripts/fetch-sortiment.mjs                     liest die Kategorien von der Aldi Seite (GitHub Action)
//   node scripts/fetch-sortiment.mjs --out app/sortiment.json --delay 900
//   node scripts/fetch-sortiment.mjs --html pfad/zur/seite.html --cat Milch      nur eine gespeicherte Seite auswerten (Test)
//
// Höflich: eine Anfrage nach der anderen, Pause dazwischen, ein gewöhnlicher Browser-Kopf, keine Anmeldung.
// Kategorien stehen in sortiment-lib.mjs (CATEGORIES). Neue Kategorie = eine Zeile dort ergänzen und in
// genericFor() Suchwörter dazu schreiben, damit "Milch" auf der Liste die richtige Warengruppe trifft.
// Wird die Seite blockiert (HTTP 403) oder liefert zu wenig, bleibt die alte sortiment.json unverändert.
// Dann kann Claude die Seiten im Browser lesen und mit scripts/build-sortiment.mjs die Datei bauen.

import { readFile, writeFile } from 'node:fs/promises';
import { cleanSortiment } from './lib.mjs';
import { CATEGORIES, parseTiles, rowToProduct } from './sortiment-lib.mjs';

const BASE = process.env.ALDI_BASE || 'https://www.aldi-sued.de'; // ALDI_BASE nur für Tests
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const out = opt('out', 'app/sortiment.json');
const delay = Number(opt('delay', 900));
const maxPages = Number(opt('pages', 8));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'de-DE,de;q=0.9', accept: 'text/html' }, redirect: 'follow' });
      if (r.status === 403 || r.status === 429) throw Object.assign(new Error(`HTTP ${r.status} von ${new URL(url).host}: Aldi lässt dieses Skript nicht rein`), { fatal: true });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      if (e.fatal) throw e;
      last = e;
      await sleep(1500 * (i + 1));
    }
  }
  throw last;
}

const rows = [];
const seen = new Set();
const add = list => { let n = 0; for (const r of list) { if (seen.has(r.id) || !(r.price > 0)) continue; seen.add(r.id); rows.push(r); n++; } return n; };

if (opt('html')) {
  // Testweg: eine gespeicherte Kategorieseite auswerten
  add(parseTiles(await readFile(opt('html'), 'utf8'), opt('cat', 'Milch')));
} else {
  for (const [cat, path] of CATEGORIES) {
    let got = 0;
    for (let page = 1; page <= maxPages; page++) {
      const html = await get(`${BASE}${path}${page > 1 ? `?page=${page}` : ''}`);
      const tiles = parseTiles(html, cat);
      const n = add(tiles);
      got += n;
      if (tiles.length < 30 || n === 0) break; // 30 Kacheln pro Seite; weniger heißt letzte Seite
      await sleep(delay);
    }
    console.log(`${cat}: ${got}`);
    if (got === 0) throw new Error(`Kategorie "${cat}" lieferte nichts. Hat Aldi die Seite umgebaut? sortiment.json bleibt unverändert.`);
    await sleep(delay);
  }
}

const doc = cleanSortiment({ products: rows.map(rowToProduct) }, opt('html') ? 1 : 200);
doc.source = `${BASE}/produkte`;
await writeFile(out, JSON.stringify(doc) + '\n');
console.log(`${out}: ${doc.products.length} Produkte, ${doc.products.filter(p => p.img).length} mit Bild`);
