#!/usr/bin/env node
// Holt die ALDI SÜD Angebote der aktuellen Woche und schreibt app/offers.json.
// Läuft jeden Montag automatisch auf GitHub (siehe .github/workflows/app.yml).
// Bei jedem Fehler bleibt die alte offers.json unverändert und das Skript endet mit Exit-Code 1.

import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cleanOffers, berlinDate, weekOf } from './lib.mjs';

export const BASE = 'https://www.aldi-sued.de';
const UA = 'Mozilla/5.0 (compatible; Einkauf-App, privat, 1 Abruf pro Woche)';

export async function get(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'de-DE,de;q=0.9' } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}

/**
 * TODO (Claude Code, siehe CLAUDE.md Schritt 3):
 * Liest die Angebotsseiten und gibt die Gruppen im Schema aus CLAUDE.md zurück, z. B.
 * [{ type: 'week', label: 'Wochenangebote Mo 30.11. bis Sa 5.12.', from: '2026-11-30', to: '2026-12-05', items: [...] },
 *  { type: 'day', label: 'Ab Donnerstag 3.12.', from: '2026-12-03', items: [...] },
 *  { type: 'perm', label: 'Dauerhaft günstiger', items: [...] }]
 * Quellen: https://www.aldi-sued.de/de/angebote.html und die Tagesseiten https://www.aldi-sued.de/angebote/YYYY-MM-DD
 */
export async function scrapeGroups(week) {
  throw new Error('scrapeGroups() ist noch nicht gebaut. Siehe CLAUDE.md, Schritt 3.');
}

async function main() {
  const week = weekOf(berlinDate());
  const groups = await scrapeGroups(week);
  const doc = cleanOffers({ week, groups, source: BASE + '/de/angebote.html' });
  await writeFile(new URL('../app/offers.json', import.meta.url), JSON.stringify(doc));
  console.log(`OK: ${doc.groups.reduce((n, g) => n + g.items.length, 0)} Angebote für KW ${week.kw} (${week.from} bis ${week.to}) gespeichert.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error('FEHLER:', e.message); process.exit(1); });
}
