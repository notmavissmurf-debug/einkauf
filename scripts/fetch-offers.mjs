#!/usr/bin/env node
// Holt die ALDI SÜD Angebote der aktuellen Woche und schreibt app/offers.json.
// Läuft jeden Montag automatisch auf GitHub (siehe .github/workflows/app.yml).
// Bei jedem Fehler bleibt die alte offers.json unverändert und das Skript endet mit Exit-Code 1.
//
// Quelle: die öffentliche Produktsuche, die auch aldi-sued.de selbst benutzt (asl.api.aldi-sued.de, ohne Login).
//   Wochenangebote:  categoryKey=1588161426582123
//   Tagesangebote:   promotionKey=YYYY-MM-DD (z. B. Montag, Donnerstag, Freitag, Samstag)
//   Dauerhaft günstig: categoryKey=1588161425467260
// Höflich: wenige Abrufe (ca. 12), 1,2 Sekunden Pause, eigener User-Agent, nacheinander.

import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cleanOffers, berlinDate, weekOf } from './lib.mjs';
import { genericFor, unitFrom, IMG_BASE } from './sortiment-lib.mjs';

export const BASE = 'https://www.aldi-sued.de';
const API = 'https://asl.api.aldi-sued.de/commerce/v3/product-search';
const QUERY = 'currency=EUR&serviceType=walk-in&servicePoint=B384&sort=relevance';
const CAT_WEEK = '1588161426582123';
const CAT_PERM = '1588161425467260';
const UA = 'Mozilla/5.0 (compatible; Einkauf-App, privat, 1 Abruf pro Woche)';
const PAUSE = 1200;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function get(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'de-DE,de;q=0.9' } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}

/** Eine Seite der Produktsuche, mit zwei Wiederholungen bei Serverfehlern. */
async function api(params) {
  const url = `${API}?${QUERY}&${params}`;
  let last = '';
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', 'accept-language': 'de-DE,de;q=0.9' } });
      if (r.ok) return await r.json();
      last = 'HTTP ' + r.status;
      if (![429, 500, 502, 503, 504].includes(r.status)) break;
    } catch (e) { last = e.message; }
    await sleep(3000 * i);
  }
  throw new Error(`Aldi-Produktsuche (${params.split('&')[0]}): ${last}`);
}

/** Alle Treffer (bis max), 60 pro Seite. */
async function listAll(params, max = 300) {
  const out = [];
  let total = Infinity;
  for (let off = 0; off < Math.min(total, max); off += 60) {
    const j = await api(`${params}&limit=60&offset=${off}`);
    const data = Array.isArray(j.data) ? j.data : [];
    total = Number(j.meta && j.meta.pagination && j.meta.pagination.totalCount);
    if (!Number.isFinite(total)) total = data.length;
    out.push(...data);
    if (!data.length) break;
    await sleep(PAUSE);
  }
  return out;
}

const TOP_DROG = new Set(['Drogerie & Kosmetik', 'Haushaltsartikel', 'Tierbedarf', 'Babyartikel']);
const TOP_FOOD = new Set(['Alkoholische Getränke', 'Asiatische Vielfalt', 'Backwaren, Aufstriche & Cerealien', 'Backzutaten, Mehl & Zucker',
  'Bayrischer Genuss', 'Fleisch & Fisch', 'Getränke', 'Grillen', 'Griechischer Genuss', 'Italienischer Genuss', 'Käse',
  'Konserven & Fertiggerichte', 'Milchprodukte & Eier', 'Nudeln, Reis & Hülsenfrüchte', 'Proteinprodukte', 'Saucen, Öle & Gewürze',
  'Süßigkeiten & salzige Snacks', 'Tiefkühlung', 'Wurst & Aufschnitt', 'Vegetarisch & Vegan']);
/* Diese Sammel-Kategorien sagen nichts über die Art: Steht nur sie da, ist es meist Essen. */
const TOP_MIXED = new Set(['Bio-Produkte', 'Fairtrade-Produkte', 'Markenprodukte', 'Neuheiten', 'XXL', 'Produkte unter 1 €', 'Advent', 'Weihnachtsartikel']);

/** food, drogerie (Drogerie, Haushalt, Tierbedarf) oder nonfood, aus den Hauptkategorien des Produkts. */
export function kindOf(cats) {
  const tops = new Set((cats || []).filter(c => c && c.name && !String(c.urlSlugText || '').includes('/')).map(c => c.name));
  const all = [...tops];
  if (all.some(t => TOP_DROG.has(t))) return 'drogerie';
  if (all.some(t => TOP_FOOD.has(t))) return 'food';
  if (all.length && all.every(t => TOP_MIXED.has(t))) return 'food';
  return 'nonfood';
}

const SCOPE = new Set(['Milch', 'Butter & Margarine', 'Eier', 'Naturjoghurt & Skyr', 'Toastbrot', 'Brot', 'Schnittkäse', 'Reibekäse', 'Geflügel',
  'Hackfleisch', 'Schinken', 'Nudeln & Pasta', 'Kartoffelprodukte', 'TK Pizza & Baguettes', 'Pommes, Wedges & Kroketten', 'Eis', 'Cola',
  'Saft, Nektar & Smoothies', 'Mineralwasser', 'Kaffee', 'Papier & Tücher', 'Waschmittel', 'Zahnpflegeprodukte']);

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const eurOf = s => { const m = /(\d+(?:[.,]\d+)?)/.exec(String(s || '')); return m ? Number(m[1].replace(',', '.')) : null; };

/** Ein Treffer der Produktsuche als Angebot im Schema aus CLAUDE.md. null, wenn etwas Wichtiges fehlt. */
export function mapItem(p) {
  if (!p || !p.sku || !p.name || !p.price) return null;
  const price = Number(p.price.amountRelevant != null ? p.price.amountRelevant : p.price.amount) / 100;
  if (!(price > 0)) return null;
  let name = String(p.name).trim();
  let size = String(p.sellingSize || '').trim();
  if (size) {
    const stripped = name.replace(new RegExp(`\\s+${escRe(size)}(?=,|$)`), '').trim();
    name = stripped || name;
  } else {
    const m = /\s+(\d+(?:[.,]\d+)?\s?(?:g|kg|ml|l))$/i.exec(name);
    if (m) { size = m[1]; name = name.slice(0, m.index).trim(); }
  }
  name = name.replace(/[,\s]+$/, '');
  const cats = Array.isArray(p.categories) ? p.categories : [];
  const kind = kindOf(cats);
  const scope = cats.map(c => c && c.name).find(n => SCOPE.has(n)) || '';
  const g = genericFor(scope, name);
  const o = { brand: String(p.brandName || '').trim(), name, size, price: Math.round(price * 100) / 100, kind };
  const old = eurOf(p.price.wasPriceDisplay);
  if (old && old > o.price) o.old = old;
  const unit = unitFrom(p.price.comparisonDisplay, size, name, o.price);
  if (unit) o.unit = unit;
  o.limited = (p.badges || []).some(b => (b.items || []).some(i => i && i.displayText === 'Aktion'));
  if (g.generic) o.generic = g.generic;
  if (g.tags && g.tags.length) o.tags = g.tags;
  if (p.urlSlugText) o.url = `${BASE}/produkt/${p.urlSlugText}-${p.sku}`;
  const assets = Array.isArray(p.assets) ? p.assets : [];
  const asset = assets.find(a => a && a.assetType === 'FR01') || assets[0];
  const um = asset && /\/scaleWidth\/(?:\{width\}|\d+)\/([0-9a-f-]{36})\//.exec(String(asset.url || ''));
  if (um) o.img = IMG_BASE + um[1];
  return o;
}

/** Treffer in Angebote verwandeln. Doppelte Artikel (gleiche Nummer) zählen nur in der ersten Gruppe, Aktionsware ohne Essen ist gedeckelt. */
function toItems(list, seen, nonfoodCap) {
  const out = [];
  let nf = 0;
  for (const p of list) {
    if (seen.has(p.sku)) continue;
    const it = mapItem(p);
    if (!it) continue;
    if (it.kind === 'nonfood') { if (nf >= nonfoodCap) continue; nf++; }
    seen.add(p.sku);
    out.push(it);
  }
  return out;
}

const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dm = iso => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;

/**
 * Gruppen der Woche: Wochenangebote (Mo bis Sa), Tagesangebote (ab Montag, Donnerstag, Freitag, Samstag usw.),
 * Dauerhaft günstig. Reihenfolge wie auf aldi-sued.de.
 */
export async function scrapeGroups(week) {
  const seen = new Set();
  const groups = [];

  const wk = await listAll(`categoryKey=${CAT_WEEK}`);
  if (!wk.length) throw new Error('Die Wochenangebote sind leer (Aldi hat die Woche noch nicht umgestellt?).');
  groups.push({ type: 'week', label: `Wochenangebote Mo ${dm(week.from)} bis Sa ${dm(week.to)}`, from: week.from, to: week.to, items: toItems(wk, seen, 12) });

  for (let d = week.from; d <= week.to; d = addDays(d, 1)) {
    const list = await listAll(`promotionKey=${d}`);
    if (!list.length) { await sleep(PAUSE); continue; }
    const wd = WD[new Date(Date.parse(d + 'T12:00:00Z')).getUTCDay()];
    groups.push({ type: 'day', label: `Ab ${wd} ${dm(d)}`, from: d, items: toItems(list, seen, 8) });
  }

  const perm = (await api(`categoryKey=${CAT_PERM}&limit=60&offset=0`)).data || [];
  const permItems = toItems(perm, seen, 0).slice(0, 24);
  if (permItems.length) groups.push({ type: 'perm', label: 'Dauerhaft günstiger', items: permItems });

  return groups.filter(g => g.items.length);
}

/** Am Sonntag gilt schon die neue Woche (ab Montag). */
export function targetWeek(today = berlinDate()) {
  const dow = new Date(Date.parse(today + 'T12:00:00Z')).getUTCDay();
  return weekOf(dow === 0 ? addDays(today, 1) : today);
}

async function main() {
  const week = targetWeek();
  const groups = await scrapeGroups(week);
  const doc = cleanOffers({ week, groups, source: BASE + '/de/angebote.html' });
  await writeFile(new URL('../app/offers.json', import.meta.url), JSON.stringify(doc));
  const n = doc.groups.reduce((s, g) => s + g.items.length, 0);
  console.log(`OK: ${n} Angebote für KW ${week.kw} (${week.from} bis ${week.to}) gespeichert: ` + doc.groups.map(g => `${g.label} ${g.items.length}`).join(', '));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error('FEHLER:', e.message); process.exit(1); });
}
