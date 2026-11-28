// Hilfsfunktionen für das Aldi-Sortiment: Zeilen aus den Kategorieseiten in sortiment.json-Produkte verwandeln.
// Ohne Abhängigkeiten, läuft mit Node 20.
import { keyOf } from './lib.mjs';

export const IMG_BASE = 'https://dm.emea.cms.aldi.cx/is/image/aldiprodeu/product/jpg/scaleWidth/1296/';

const UMLAUT = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
/** Aldi-URL-Slug aus Marke und Name: "GOLDÄHREN" + "Weizen-Sandwichtoast 750 g" → goldaehren-weizen-sandwichtoast-750-g */
export const slugOf = s => String(s || '').toLowerCase().replace(/[äöüß]/g, c => UMLAUT[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const num = s => { const m = /(\d+(?:[.,]\d+)?)/.exec(String(s || '')); return m ? Number(m[1].replace(',', '.')) : null; };
const fmtEur = v => v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Grundpreis als Text "3,96 €/kg". Nimmt den Vergleichspreis der Kachel ("(1,59 €/1 kg)"); fehlt er
 * (Aldi zeigt ihn nicht, wenn die Packung genau 1 kg oder 1 l hat), wird er aus Größe und Preis berechnet.
 */
export function unitFrom(cmp, size, name, price) {
  const c = String(cmp || '').replace(/ /g, ' ').trim();
  const m = /^\(?\s*(\d+(?:[.,]\d+)?)\s*€\s*\/\s*(\d+(?:[.,]\d+)?)?\s*([A-Za-zäöüÄÖÜ]+)\s*\)?$/.exec(c);
  if (m) {
    const n = m[2] ? Number(m[2].replace(',', '.')) : 1;
    const per = n === 1 ? '' : (Number.isInteger(n) ? String(n) + ' ' : String(n).replace('.', ',') + ' ');
    return `${m[1].replace('.', ',')} €/${per}${m[3].toLowerCase()}`;
  }
  const both = `${size || ''} ${name || ''}`;
  const sheets = /(\d+)\s*x\s*(\d+)\s*Blatt/i.exec(both);
  if (sheets && price > 0) return `${fmtEur(price / (Number(sheets[1]) * Number(sheets[2])) * 100)} €/100 blatt`;
  const pack = /(\d+)er[-\s]?(?:Pack|Packung)\b/i.exec(both);
  if (pack && price > 0 && !/\d\s*(kg|g|l|ml)\b/i.test(both)) return `${fmtEur(price / Number(pack[1]))} €/Stück`;
  const sm = /(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml)\b/i.exec(both);
  if (sm && price > 0) {
    let amt = Number(sm[1].replace(',', '.'));
    const u = sm[2].toLowerCase();
    if (u === 'g') { amt /= 1000; }
    if (u === 'ml') { amt /= 1000; }
    if (amt > 0) return `${fmtEur(price / amt)} €/${u === 'g' || u === 'kg' ? 'kg' : 'l'}`;
  }
  return '';
}

const STOP = new Set(['mit', 'und', 'von', 'der', 'die', 'das', 'aus', 'fuer', 'ohne', 'oder', 'pack', 'packung', 'stueck', 'rollen', 'blatt', 'lagig', 'extra', 'klassik', 'classic', 'natur', 'frisch', 'frische', 'frischer', 'fett', 'fettarm', 'fettarme', 'fettarmer', 'milder', 'mild', 'original', 'premium', 'variation', 'variationen', 'spezialitaeten', 'gourmet', 'finest', 'cuisine']);
/* Suchwörter aus dem Hauptnamen (alles vor dem ersten ", "): die Sorte hinter dem Komma ("Toastbrot 500 g, Butter") zählt nicht, sonst wäre Buttertoast "Butter". */
const nameTokens = name => [...new Set(keyOf(String(name || '').split(/,\s/)[0]).split(' ').filter(w => w.length >= 4 && !/\d/.test(w) && !STOP.has(w)))];

/**
 * Oberbegriff (generic) und Suchwörter je Kategorie und Name. Die App bevorzugt Treffer mit genau passendem Suchwort,
 * darum steht das Alltagswort ("Milch", "Butter") immer als Erstes in tags. Weitere Kategorien einfach ergänzen.
 * Rückgabe: { generic, tags[] }; ohne Regel gibt es nur Wörter aus dem Namen.
 */
export function genericFor(cat, name) {
  const n = String(name || '').toLowerCase();
  const has = re => re.test(n);
  let g = '', t = [], drop = [];
  switch (cat) {
    case 'Milch':
      if (has(/butter\s*milch|buttermilch/)) { g = 'Buttermilch'; t = ['buttermilch']; drop = ['milch']; }
      else if (!has(/kondens|sahne|schmand|kakao|molke|milchreis|ayran|kefir|joghurt|drink|pudding|schoko|hafer|soja|mandel|hafer/)) {
        g = 'Milch'; t = ['milch'];
        if (has(/h-milch|haltbar/)) t.push('h-milch'); if (has(/vollmilch/)) t.push('vollmilch'); if (has(/laktosefrei/)) t.push('laktosefreie milch');
      } else if (has(/sahne/)) { g = 'Sahne'; t = ['sahne']; drop = ['milch']; }
      else drop = ['milch'];
      break;
    case 'Butter & Margarine':
      if (has(/butterschmalz/)) { g = 'Butterschmalz'; t = ['butterschmalz']; drop = ['butter']; }
      else if (has(/butter/) && !has(/butterkeks|buttermilch/)) { g = 'Butter'; t = ['butter']; }
      else if (has(/streichfein|extrazarte/)) { g = 'Streichfett'; t = ['streichfett', 'streichfein']; }
      else if (has(/margarine|rama|pflanzen-margarine/)) { g = 'Margarine'; t = ['margarine']; }
      else if (has(/pflanzenfett/)) { g = 'Pflanzenfett'; t = ['pflanzenfett']; }
      break;
    case 'Eier':
      if (has(/bunte|gekocht|advent|oster|färb|faerb/)) drop = ['eier', 'ei'];
      else { g = 'Eier'; t = ['eier', 'ei']; }
      break;
    case 'Naturjoghurt & Skyr':
      if (has(/drink|ayran|kefir/)) drop = ['skyr', 'joghurt', 'jogurt'];
      else if (has(/quarkcreme/)) { g = 'Quarkcreme'; t = ['quarkcreme']; drop = ['joghurt', 'jogurt']; }
      else if (has(/quark/)) { g = 'Quark'; t = ['quark']; }
      else { g = has(/skyr/) ? 'Skyr' : 'Joghurt'; t = has(/skyr/) ? ['skyr', 'joghurt'] : ['joghurt', 'jogurt']; }
      break;
    case 'Toastbrot':
      if (has(/toast|sandwich/) && !has(/brötchen|broetchen|bagel|wrap|flatbread/)) { g = 'Toastbrot'; t = ['toastbrot', 'toast']; }
      break;
    case 'Brot': g = 'Brot'; t = ['brot']; break;
    case 'Schnittkäse': g = 'Käse'; t = ['kaese', 'scheibenkaese', 'kaesescheiben']; break;
    case 'Reibekäse': g = 'Käse'; t = ['kaese', 'reibekaese']; break;
    case 'Geflügel':
      if (has(/hähnchen|haehnchen|huhn|chicken|nugget/)) { g = 'Hähnchen'; t = ['haehnchen', 'chicken', 'huhn']; }
      else if (has(/pute/)) { g = 'Pute'; t = ['pute', 'putenfleisch']; }
      else { g = 'Geflügel'; t = ['gefluegel']; }
      break;
    case 'Hackfleisch':
      if (has(/hackfleisch/)) { g = 'Hackfleisch'; t = ['hackfleisch', 'hack']; }
      break;
    case 'Schinken':
      if (has(/speck|bacon/)) { g = 'Speck'; t = ['speck', 'speckwuerfel', 'bacon']; } else { g = 'Schinken'; t = ['schinken']; }
      break;
    case 'Nudeln & Pasta': g = 'Nudeln'; t = ['nudeln', 'pasta']; break;
    case 'Kartoffelprodukte': g = 'Kartoffelprodukte'; t = ['kartoffelprodukte']; if (has(/bratkartoffel/)) t.unshift('bratkartoffeln'); if (has(/püree|pueree/)) t.unshift('kartoffelpueree'); if (has(/knödel|knoedel/)) t.unshift('knoedel'); break;
    case 'TK Pizza & Baguettes':
      if (has(/pizza|ofenfrische|suprema|piccolini|picco belli|gigante/)) { g = 'Pizza'; t = ['pizza']; }
      else if (has(/baguette/)) { g = 'Baguette'; t = ['baguette']; }
      else if (has(/flammkuchen/)) { g = 'Flammkuchen'; t = ['flammkuchen']; }
      break;
    case 'Pommes, Wedges & Kroketten':
      if (has(/rösti|roesti/)) { g = 'Rösti'; t = ['roesti']; }
      else { g = 'Pommes'; t = ['pommes', 'pommes frites']; if (has(/wedges/)) t.push('wedges'); if (has(/krokett/)) t.push('kroketten'); }
      break;
    case 'Eis': g = 'Eis'; t = ['eis', 'speiseeis']; break;
    case 'Cola': g = 'Cola'; t = ['cola']; break;
    case 'Saft, Nektar & Smoothies':
      if (has(/schorle/)) { g = 'Schorle'; t = ['schorle']; if (has(/apfel/)) t.unshift('apfelschorle'); drop = ['saft']; }
      else if (has(/smoothie/)) { g = 'Smoothie'; t = ['smoothie']; drop = ['saft']; }
      else if (has(/nektar|getränk|getraenk|activ|shot|ingwer/)) { drop = ['saft']; }
      else {
        g = 'Saft'; t = ['saft'];
        if (has(/apfel/) && !has(/apfel-(?!direkt|saft)/)) t.unshift('apfelsaft');
        else if (has(/orange/) && !has(/orange-|-orange/)) t.unshift('orangensaft');
        else if (has(/multi/)) t.unshift('multivitaminsaft');
        else if (has(/traube/)) t.unshift('traubensaft');
      }
      break;
    case 'Mineralwasser': g = 'Mineralwasser'; t = ['mineralwasser', 'wasser']; break;
    case 'Kaffee':
      if (has(/filter/)) drop = ['kaffee'];
      else { g = 'Kaffee'; t = ['kaffee']; if (has(/bohnen|bohne/)) t.push('kaffeebohnen'); }
      break;
    case 'Papier & Tücher':
      if (has(/feucht/)) drop = ['toilettenpapier'];
      else if (has(/toilettenpapier|klopapier/)) { g = 'Toilettenpapier'; t = ['toilettenpapier', 'klopapier', 'wc papier']; }
      else if (has(/küchen|kuechen/)) { g = 'Küchenrolle'; t = ['kuechenrolle', 'kuechenpapier']; }
      else if (has(/taschentücher|taschentuecher/)) { g = 'Taschentücher'; t = ['taschentuecher']; }
      break;
    case 'Waschmittel':
      if (has(/weichspüler|weichspueler|spüler|spueler|vernel|lenor/)) { g = 'Weichspüler'; t = ['weichspueler']; }
      else if (has(/pfleger|fleck|geruch|duftperlen|schaum/)) { drop = ['waschmittel']; }
      else { g = 'Waschmittel'; t = ['waschmittel']; }
      break;
    case 'Zahnpflegeprodukte':
      if (has(/zahnpasta|zahncreme/)) { g = 'Zahnpasta'; t = ['zahnpasta', 'zahncreme']; }
      else if (has(/zahnbürste|zahnbuerste/)) { g = 'Zahnbürste'; t = ['zahnbuerste']; }
      break;
    default: break;
  }
  const dropK = new Set(drop.map(keyOf));
  const tags = [...new Set([...t.map(keyOf), ...nameTokens(name).slice(0, 3)])].filter(x => !dropK.has(x)).slice(0, 6);
  const o = { tags };
  if (g) o.generic = g;
  return o;
}

/** Die ausgewerteten Kategorien (Reihenfolge = Nummer in den Rohzeilen) mit ihrem Pfad auf aldi-sued.de. */
export const CATEGORIES = [
  ['Milch', '/produkte/milchprodukte-eier/milch/k/1588161425467094'],
  ['Butter & Margarine', '/produkte/milchprodukte-eier/butter-margarine/k/1588161425467099'],
  ['Eier', '/produkte/milchprodukte-eier/eier/k/1588161425467100'],
  ['Naturjoghurt & Skyr', '/produkte/milchprodukte-eier/naturjoghurt-skyr/k/1588161425467097'],
  ['Toastbrot', '/produkte/backwaren-aufstriche-cerealien/toastbrot/k/1588161425467103'],
  ['Brot', '/produkte/backwaren-aufstriche-cerealien/brot/k/1588161425467102'],
  ['Schnittkäse', '/produkte/kaese/schnittkaese/k/1588161425467084'],
  ['Reibekäse', '/produkte/kaese/reibekaese/k/1588161425467091'],
  ['Geflügel', '/produkte/fleisch-fisch/gefluegel/k/1588161425467059'],
  ['Hackfleisch', '/produkte/fleisch-fisch/hackfleisch/k/1588161425467061'],
  ['Schinken', '/produkte/wurst-aufschnitt/schinken/k/1588161425467081'],
  ['Nudeln & Pasta', '/produkte/nudeln-reis-huelsenfruechte/nudeln-pasta/k/1588161425467116'],
  ['Kartoffelprodukte', '/produkte/nudeln-reis-huelsenfruechte/kartoffelprodukte/k/1588161425467118'],
  ['TK Pizza & Baguettes', '/produkte/tiefkuehlung/tk-pizza-baguettes/k/1588161425467146'],
  ['Pommes, Wedges & Kroketten', '/produkte/tiefkuehlung/pommes-wedges-kroketten/k/1588161425467148'],
  ['Eis', '/produkte/tiefkuehlung/eis/k/1588161425467153'],
  ['Cola', '/produkte/getraenke/cola/k/1588161425467175'],
  ['Saft, Nektar & Smoothies', '/produkte/getraenke/saft-nektar-smoothies/k/1588161425467196'],
  ['Mineralwasser', '/produkte/getraenke/mineralwasser/k/1588161425467192'],
  ['Kaffee', '/produkte/getraenke/kaffee/k/1588161425467193'],
  ['Papier & Tücher', '/produkte/haushaltsartikel/papier-tuecher/k/1588161425467213'],
  ['Waschmittel', '/produkte/haushaltsartikel/waschmittel/k/1588161425467231'],
  ['Zahnpflegeprodukte', '/produkte/drogerie-kosmetik/zahnpflegeprodukte/k/1588161425467243'],
];
const DROGERIE = new Set(['Papier & Tücher', 'Waschmittel', 'Zahnpflegeprodukte']);

/** Aldi-Artikelnummer ohne führende Nullen (kürzer in der JSON-Datei, eindeutig bleibt sie trotzdem). */
const shortId = id => String(id).replace(/^0+(?=\d)/, '');

/** Eine Rohzeile (aus Kategorieseite) in ein Produkt für cleanSortiment verwandeln. */
export function rowToProduct(r) {
  const price = Number(r.price);
  const id = shortId(r.id);
  const o = { id, brand: r.brand || '', name: r.name, size: r.size || '', price, kind: r.kind || (DROGERIE.has(r.cat) ? 'drogerie' : 'food') };
  const old = Number(r.old);
  if (old > price) o.old = old;
  const unit = unitFrom(r.cmp, r.size, r.name, price);
  if (unit) o.unit = unit;
  Object.assign(o, genericFor(r.cat, r.name));
  const slug = r.slug || `${slugOf(`${r.brand} ${r.name}`)}-${id.padStart(18, '0')}`;
  o.url = `https://www.aldi-sued.de/produkt/${slug}`;
  if (/^[0-9a-f-]{36}$/.test(r.uuid || '')) o.img = IMG_BASE + r.uuid;
  return o;
}

/**
 * Kompakte Rohzeilen lesen (eine Zeile je Produkt, getrennt mit |):
 *   id|kategorieNr|marke|name|größe|vergleichspreis|preis|alterPreis|bildId|slugAbweichung
 */
export function parseRaw(text) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    const f = line.split('|');
    if (f.length < 9) throw new Error(`Rohzeile unvollständig: ${line.slice(0, 60)}`);
    const cat = CATEGORIES[Number(f[1])];
    if (!cat) throw new Error(`Unbekannte Kategorie in: ${line.slice(0, 60)}`);
    rows.push({ id: f[0], cat: cat[0], brand: f[2], name: f[3], size: f[4], cmp: f[5], price: Number(f[6]), old: f[7] ? Number(f[7]) : 0, uuid: f[8], slug: f[9] || '' });
  }
  return rows;
}

/** Kachel-HTML einer Aldi-Kategorieseite in Rohzeilen zerlegen (für fetch-sortiment.mjs). */
export function parseTiles(html, cat) {
  const out = [];
  const gridStart = html.indexOf('product-grid');
  const part = gridStart >= 0 ? html.slice(gridStart) : html;
  const chunks = part.split('class="product-tile"').slice(1);
  const text = (c, cls) => {
    const m = new RegExp(`class="${cls}[^"]*"[^>]*>([\\s\\S]*?)</div>`).exec(c);
    return m ? m[1].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() : '';
  };
  /* Preisblock: erster Betrag = aktueller Preis, zweiter (durchgestrichen) = alter Preis. Pfand zählt nicht. */
  const amounts = c => {
    const i = c.indexOf('data-test="product-tile__price"');
    if (i < 0) return [];
    const j = c.indexOf('</a>', i);
    const block = c.slice(i, j < 0 ? i + 2000 : j)
      .replace(/<span[^>]*base-price__deposit[^>]*>[\s\S]*?<\/span>/g, ' ')
      .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ');
    return [...block.split(/pfand/i)[0].matchAll(/(\d+(?:,\d{1,2})?)\s*€/g)].map(m => Number(m[1].replace(',', '.')));
  };
  for (const c of chunks) {
    const hm = /href="(\/produkt\/([^"]+?)-(\d{18}))"/.exec(c);
    if (!hm) continue;
    const [price, old] = amounts(c);
    const img = /scaleWidth\/\d+\/([0-9a-f-]{36})/.exec(c);
    const row = {
      id: hm[3], cat, slug: `${hm[2]}-${hm[3]}`,
      brand: text(c, 'product-tile__brandname'), name: text(c, 'product-tile__name'),
      size: text(c, 'product-tile__unit-of-measurement'), cmp: text(c, 'product-tile__comparison-price'),
      price: price ?? NaN, uuid: img ? img[1] : '',
    };
    if (old > price) row.old = old;
    out.push(row);
  }
  return out;
}
