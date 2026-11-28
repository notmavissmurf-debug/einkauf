// Baut app/sortiment.json aus einer Rohdatei (eine Zeile je Produkt, getrennt mit |, siehe parseRaw in sortiment-lib.mjs).
// Aufruf: node scripts/build-sortiment.mjs rohdatei.txt [--out app/sortiment.json]
// Das ist der Weg, wenn die Kategorieseiten von Aldi nicht direkt per Skript erreichbar sind
// (Claude liest sie dann im Browser und legt die Rohzeilen ab). Sonst reicht fetch-sortiment.mjs.
import { readFile, writeFile } from 'node:fs/promises';
import { cleanSortiment } from './lib.mjs';
import { parseRaw, rowToProduct } from './sortiment-lib.mjs';

const a = process.argv.slice(2);
const oi = a.indexOf('--out');
const out = oi >= 0 ? a.splice(oi, 2)[1] : 'app/sortiment.json';
if (!a[0]) { console.error('Aufruf: node scripts/build-sortiment.mjs rohdatei.txt [--out app/sortiment.json]'); process.exit(2); }
const rows = parseRaw(await readFile(a[0], 'utf8'));
const doc = cleanSortiment({ products: rows.map(rowToProduct) });
doc.source = 'https://www.aldi-sued.de/produkte';
await writeFile(out, JSON.stringify(doc) + '\n');
console.log(`${out}: ${doc.products.length} Produkte (${rows.length} Zeilen), ${doc.products.filter(p => p.img).length} mit Bild`);
