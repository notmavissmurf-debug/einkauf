// Gemeinsame Helfer für die Daten-Skripte. Die App (app/index.html) nutzt dieselbe keyOf-Regel.

export const keyOf = s => String(s || '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set(['food', 'drogerie', 'nonfood']);
const round = n => Math.round(n * 100) / 100;

/** Heutiges Datum in Köln als YYYY-MM-DD. */
export function berlinDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Aldi-Woche zu einem Datum: Montag bis Samstag plus ISO-Kalenderwoche. */
export function weekOf(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const wd = (new Date(t).getUTCDay() + 6) % 7; // Mo = 0
  const mon = new Date(t - wd * 864e5);
  const sat = new Date(mon.getTime() + 5 * 864e5);
  const thu = new Date(mon.getTime() + 3 * 864e5);
  const doy = (thu - Date.UTC(thu.getUTCFullYear(), 0, 1)) / 864e5;
  const f = x => x.toISOString().slice(0, 10);
  return { kw: Math.floor(doy / 7) + 1, from: f(mon), to: f(sat) };
}

function cleanItem(it) {
  if (!it || typeof it.name !== 'string' || !it.name.trim()) return null;
  const price = Number(it.price);
  if (!(price > 0 && price < 5000)) return null;
  const o = { brand: String(it.brand || '').trim(), name: it.name.trim(), size: String(it.size || '').trim(), price: round(price) };
  const old = Number(it.old);
  if (old > price) o.old = round(old);
  if (it.unit) o.unit = String(it.unit).trim();
  if (it.generic) o.generic = String(it.generic).trim();
  const tags = [...new Set((Array.isArray(it.tags) ? it.tags : []).map(keyOf).filter(Boolean))].slice(0, 6);
  if (tags.length) o.tags = tags;
  if (typeof it.url === 'string' && /^https:\/\/www\.aldi-sued\.de\/\S+$/.test(it.url)) o.url = it.url;
  /* Produktbild (og:image der Produktseite). Die App tauscht die Breite im Link selbst aus (/scaleWidth/<px>/). */
  if (typeof it.img === 'string' && /^https:\/\/dm\.emea\.cms\.aldi\.cx\/is\/image\/\S+$/.test(it.img) && !/["'<>\s]/.test(it.img)) o.img = it.img;
  return o;
}

/**
 * Prüft und säubert ein Angebots-Dokument (Schema siehe CLAUDE.md).
 * Wirft einen Fehler, wenn es verdächtig wenig oder kaputt ist, damit die alte Datei bleibt.
 */
export function cleanOffers(doc, minItems = 10) {
  if (!doc || !Array.isArray(doc.groups)) throw new Error('groups fehlt');
  const w = doc.week || {};
  if (!ISO.test(w.from || '') || !ISO.test(w.to || '')) throw new Error('week.from/week.to fehlt');
  const groups = [];
  let n = 0;
  for (const g of doc.groups) {
    if (!g || !Array.isArray(g.items)) continue;
    const items = [];
    for (const raw of g.items) {
      const o = cleanItem(raw);
      if (!o) continue;
      o.kind = KINDS.has(raw.kind) ? raw.kind : 'nonfood';
      o.limited = !!raw.limited;
      items.push(o);
    }
    if (!items.length) continue;
    const og = { type: ['week', 'day', 'perm'].includes(g.type) ? g.type : 'day', label: String(g.label || '').trim(), items };
    if (og.type !== 'perm' && ISO.test(g.from || '')) og.from = g.from;
    if (og.type === 'week' && ISO.test(g.to || '')) og.to = g.to;
    groups.push(og);
    n += items.length;
  }
  if (n < minItems) throw new Error(`Nur ${n} gültige Angebote gefunden, das ist verdächtig wenig. offers.json bleibt unverändert.`);
  const out = { v: 1, updatedAt: Date.now(), source: doc.source || 'https://www.aldi-sued.de/de/angebote.html', week: { kw: Number(w.kw) || null, from: w.from, to: w.to }, groups };
  if (typeof doc.prospekt === 'string' && /^https:\/\//.test(doc.prospekt)) out.prospekt = doc.prospekt;
  return out;
}

/** Prüft und säubert sortiment.json: normales Aldi-Sortiment mit Preisen für die Produktauswahl in der App. */
export function cleanSortiment(doc, minItems = 200) {
  if (!doc || !Array.isArray(doc.products)) throw new Error('products fehlt');
  const seen = new Set();
  const products = [];
  for (const raw of doc.products) {
    const o = cleanItem(raw);
    if (!o || raw.id == null) continue;
    const id = String(raw.id);
    if (seen.has(id)) continue;
    seen.add(id);
    products.push({ id, ...o, kind: KINDS.has(raw.kind) ? raw.kind : 'food' });
  }
  if (products.length < minItems) throw new Error(`Nur ${products.length} Produkte gefunden. sortiment.json bleibt unverändert.`);
  return { v: 1, updatedAt: Date.now(), products };
}

/**
 * Prüft und säubert tram.json: Soll-Abfahrten pro Kalendertag in Minuten seit Mitternacht.
 * days: { "YYYY-MM-DD": { hin:[min,...], rueck:[min,...] } }
 */
export function cleanTram(doc, minDays = 3) {
  if (!doc || typeof doc.days !== 'object' || !doc.days) throw new Error('days fehlt');
  if (!ISO.test(doc.from || '') || !ISO.test(doc.to || '')) throw new Error('from/to fehlt');
  const ride = Math.round(Number(doc.ride));
  if (!(ride >= 1 && ride <= 30)) throw new Error('Fahrzeit unplausibel: ' + doc.ride);
  const days = {};
  let withTrips = 0;
  for (const k of Object.keys(doc.days).sort()) {
    if (!ISO.test(k)) continue;
    const one = {};
    for (const dir of ['hin', 'rueck']) {
      const a = Array.isArray(doc.days[k][dir]) ? doc.days[k][dir] : [];
      one[dir] = [...new Set(a.map(Number).filter(m => Number.isInteger(m) && m >= 0 && m < 1440))].sort((x, y) => x - y);
    }
    if (one.hin.length) withTrips++;
    days[k] = one;
  }
  if (withTrips < minDays) throw new Error(`Nur ${withTrips} Tage mit Abfahrten, das ist verdächtig wenig. tram.json bleibt unverändert.`);
  const st = o => ({ stop: String(o && o.stop || '').slice(0, 80), toStop: String(o && o.toStop || '').slice(0, 80) });
  return { v: 1, line: String(doc.line || '5').slice(0, 6), ride, generated: ISO.test(doc.generated || '') ? doc.generated : doc.from, from: doc.from, to: doc.to, hin: st(doc.hin), rueck: st(doc.rueck), source: String(doc.source || '').slice(0, 120), days };
}

/**
 * Prüft busy.json: typische Auslastung der Filiale laut Google pro Wochentag und Stunde.
 * hours: { "1": { "8": 35, "9": 48, ... }, ... }  (1 = Montag ... 6 = Samstag), Werte 0 bis 100.
 */
export function cleanBusy(doc) {
  if (!doc || typeof doc.hours !== 'object' || !doc.hours) throw new Error('hours fehlt');
  const hours = {};
  let n = 0;
  for (const wd of ['1', '2', '3', '4', '5', '6', '0']) {
    const src = doc.hours[wd];
    if (!src || typeof src !== 'object') continue;
    const one = {};
    for (const h of Object.keys(src)) {
      const hh = Number(h), v = Number(src[h]);
      if (Number.isInteger(hh) && hh >= 0 && hh < 24 && Number.isFinite(v) && v >= 0 && v <= 100) { one[hh] = Math.round(v); n++; }
    }
    if (Object.keys(one).length) hours[wd] = one;
  }
  if (n < 20) throw new Error(`Nur ${n} Stundenwerte, das ist zu wenig für ein Wochenprofil.`);
  return { v: 1, place: String(doc.place || '').slice(0, 120), source: String(doc.source || 'Google Maps, Beliebte Zeiten').slice(0, 120), fetched: ISO.test(doc.fetched || '') ? doc.fetched : null, hours };
}
