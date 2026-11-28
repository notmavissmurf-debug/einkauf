// Baut app/tram.json aus dem offiziellen VRS-Fahrplan (GTFS, CC BY 4.0).
//
// Aufruf:
//   node scripts/fetch-tram.mjs                       lädt die Datei selbst herunter (GitHub Action)
//   node scripts/fetch-tram.mjs pfad/zu/GTFS.zip      nutzt eine schon vorhandene Datei
// Optionen:
//   --out app/tram.json   --days 42   --from 2026-11-28   --line 5
//   --hin "Alter Flughafen Butzweilerhof"   --rueck "Sparkasse Am Butzweilerhof"
//
// "hin"   = Bahnen, die an der Starthaltestelle abfahren und danach an der Zielhaltestelle halten.
// "rueck" = Bahnen, die an der Zielhaltestelle abfahren und danach an der Starthaltestelle halten.
// Es sind Soll-Zeiten (Fahrplan). Verspätungen und Ausfälle kennt diese Datei nicht.

import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync, writeFileSync, createWriteStream, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { berlinDate, cleanTram } from './lib.mjs';

const GTFS_URL = 'http://download.vrsinfo.de/gtfs/GTFS_VRS_mit_SPNV.zip';

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) o[a.slice(2)] = argv[++i];
    else o._.push(a);
  }
  return o;
}

function splitCsv(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Liest eine Tabelle aus dem Zip als Strom und ruft onRow(zeile als Objekt) auf. */
async function readTable(zip, name, onRow) {
  const p = spawn('unzip', ['-p', zip, name], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  p.stderr.on('data', d => { err += d; });
  const rl = createInterface({ input: p.stdout, crlfDelay: Infinity });
  let head = null, n = 0;
  for await (let line of rl) {
    if (head === null) { head = splitCsv(line.replace(/^﻿/, '')).map(s => s.trim()); continue; }
    if (!line) continue;
    const c = splitCsv(line);
    const row = {};
    for (let i = 0; i < head.length; i++) row[head[i]] = c[i] ?? '';
    onRow(row);
    n++;
  }
  const code = await new Promise(r => p.on('close', r));
  if (code !== 0 && n === 0) throw new Error(`${name} nicht lesbar: ${err.trim() || 'unzip-Fehler ' + code}`);
  return n;
}

const secs = t => { const m = /^(\d+):(\d{2}):(\d{2})$/.exec(t.trim()); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : null; };
const ymd = s => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
const utc = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const isoOf = t => new Date(t).toISOString().slice(0, 10);
const norm = s => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

async function download(url) {
  const dir = mkdtempSync(join(tmpdir(), 'gtfs-'));
  const file = join(dir, 'gtfs.zip');
  const res = await fetch(url, { headers: { 'User-Agent': 'einkauf-app (privates Projekt, 1 Abruf pro Woche)' } });
  if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
  return file;
}

export async function build(zip, opt = {}) {
  const line = String(opt.line ?? '5');
  const nameA = norm(opt.hin ?? 'Alter Flughafen Butzweilerhof');
  const nameB = norm(opt.rueck ?? 'Sparkasse Am Butzweilerhof');
  const days = Math.max(7, Math.min(90, parseInt(opt.days ?? '42', 10)));
  const from = opt.from ?? berlinDate();
  const to = isoOf(utc(from) + (days - 1) * 864e5);

  // 1. Haltestellen
  const A = new Map(), B = new Map(); // stop_id -> stop_name
  await readTable(zip, 'stops.txt', r => {
    const n = norm(r.stop_name || '');
    if (n.includes(nameA)) A.set(r.stop_id, r.stop_name);
    else if (n.includes(nameB)) B.set(r.stop_id, r.stop_name);
  });
  if (!A.size) throw new Error(`Haltestelle "${opt.hin ?? 'Alter Flughafen Butzweilerhof'}" nicht gefunden`);
  if (!B.size) throw new Error(`Haltestelle "${opt.rueck ?? 'Sparkasse Am Butzweilerhof'}" nicht gefunden`);

  // 2. Halte an diesen Haltestellen
  const atA = new Map(), atB = new Map(); // trip_id -> {seq, dep}
  await readTable(zip, 'stop_times.txt', r => {
    const isA = A.has(r.stop_id), isB = !isA && B.has(r.stop_id);
    if (!isA && !isB) return;
    const dep = secs(r.departure_time || r.arrival_time || '');
    if (dep == null) return;
    (isA ? atA : atB).set(r.trip_id, { seq: parseInt(r.stop_sequence, 10), dep, arr: secs(r.arrival_time || '') ?? dep });
  });

  const hin = [], rueck = [];
  for (const [t, a] of atA) {
    const b = atB.get(t);
    if (!b) continue;
    if (a.seq < b.seq) hin.push({ t, dep: a.dep, rideSec: b.arr - a.dep });
    else if (b.seq < a.seq) rueck.push({ t, dep: b.dep });
  }

  // 3. Linie und Betriebstage
  const wanted = new Set([...hin, ...rueck].map(x => x.t));
  const tripInfo = new Map();
  await readTable(zip, 'trips.txt', r => { if (wanted.has(r.trip_id)) tripInfo.set(r.trip_id, { route: r.route_id, service: r.service_id }); });
  const routeNames = new Map();
  await readTable(zip, 'routes.txt', r => routeNames.set(r.route_id, (r.route_short_name || '').trim()));
  const onLine = id => { const i = tripInfo.get(id); return i && routeNames.get(i.route) === line; };
  const H = hin.filter(x => onLine(x.t)), R = rueck.filter(x => onLine(x.t));
  if (!H.length) throw new Error(`Keine Fahrten der Linie ${line} von "${[...A.values()][0]}" nach "${[...B.values()][0]}" im Fahrplan`);

  const services = new Map(); // service_id -> {days:[So..Sa als 0/1], start, end}
  const added = new Map(), removed = new Map(); // service_id -> Set(iso)
  const need = new Set([...H, ...R].map(x => tripInfo.get(x.t).service));
  if (existsInZip(zip, 'calendar.txt')) await readTable(zip, 'calendar.txt', r => {
    if (!need.has(r.service_id)) return;
    services.set(r.service_id, { d: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].map(k => r[k] === '1'), start: ymd(r.start_date), end: ymd(r.end_date) });
  });
  if (existsInZip(zip, 'calendar_dates.txt')) await readTable(zip, 'calendar_dates.txt', r => {
    if (!need.has(r.service_id)) return;
    const m = r.exception_type === '1' ? added : r.exception_type === '2' ? removed : null;
    if (!m) return;
    if (!m.has(r.service_id)) m.set(r.service_id, new Set());
    m.get(r.service_id).add(ymd(r.date));
  });
  const runs = (sid, iso) => {
    if (removed.get(sid)?.has(iso)) return false;
    if (added.get(sid)?.has(iso)) return true;
    const s = services.get(sid);
    if (!s || iso < s.start || iso > s.end) return false;
    return s.d[new Date(utc(iso)).getUTCDay()];
  };

  // 4. Pro Kalendertag die Abfahrtsminuten (Fahrten nach Mitternacht zählen zum echten Datum)
  const out = {};
  const add = (key, list) => {
    for (let d = utc(from) - 864e5; d <= utc(to); d += 864e5) {
      const iso = isoOf(d);
      for (const x of list) {
        if (!runs(tripInfo.get(x.t).service, iso)) continue;
        const real = isoOf(d + Math.floor(x.dep / 86400) * 864e5);
        if (real < from || real > to) continue;
        const min = Math.floor((x.dep % 86400) / 60);
        ((out[real] ??= { hin: [], rueck: [] })[key]).push(min);
      }
    }
  };
  add('hin', H); add('rueck', R);
  for (const v of Object.values(out)) for (const k of ['hin', 'rueck']) v[k] = [...new Set(v[k])].sort((a, b) => a - b);

  const rides = H.map(x => x.rideSec / 60).sort((a, b) => a - b);
  const ride = Math.max(1, Math.round(rides[Math.floor(rides.length / 2)]));
  const doc = {
    v: 1, line, ride,
    generated: berlinDate(), from, to,
    hin: { stop: [...A.values()][0], toStop: [...B.values()][0] },
    rueck: { stop: [...B.values()][0], toStop: [...A.values()][0] },
    source: 'VRS GTFS (CC BY 4.0), Soll-Fahrplan',
    days: out,
  };
  return cleanTram(doc);
}

function existsInZip(zip, name) {
  try { return execFileSync('unzip', ['-Z1', zip], { maxBuffer: 1 << 24 }).toString().split('\n').includes(name); } catch { return false; }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('fetch-tram.mjs')) {
  const o = args(process.argv.slice(2));
  const out = o.out || 'app/tram.json';
  try {
    const zip = o._[0] || await download(GTFS_URL);
    if (!existsSync(zip)) throw new Error('Datei nicht gefunden: ' + zip);
    console.log(`GTFS: ${zip} (${(statSync(zip).size / 1e6).toFixed(1)} MB)`);
    const doc = await build(zip, o);
    const n = Object.keys(doc.days).length;
    const first = Object.values(doc.days)[0];
    writeFileSync(out, JSON.stringify(doc));
    console.log(`${out}: ${n} Tage (${doc.from} bis ${doc.to}), Fahrzeit ${doc.ride} Min, ${doc.hin.stop} → ${doc.hin.toStop}`);
    console.log(`Beispiel ${Object.keys(doc.days)[0]}: hin ${first.hin.length}, zurück ${first.rueck.length}`);
  } catch (e) {
    console.error('Fahrplan nicht aktualisiert:', e.message);
    process.exit(1);
  }
}
