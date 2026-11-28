# Einkauf: Übergabe an Claude Code

Diese Datei ist die Arbeitsanweisung für Claude Code. Malte startet Claude Code in diesem Ordner und sagt: „Lies CLAUDE.md und arbeite die Schritte ab.“

## Worum es geht

Malte (Köln, iPhone) will eine echte App für seine Einkaufsliste, ohne jedes Mal Claude zu öffnen. Die App ist fertig gebaut als installierbare Web-App (PWA) in `app/`. Sie läuft komplett im Browser, speichert alles lokal auf dem iPhone und liest vier Datendateien aus demselben Ordner:

- `app/offers.json`: Aldi-Süd-Angebote der Woche (Pflicht, wird jeden Montag per GitHub Action aktualisiert)
- `app/sortiment.json`: normales Aldi-Sortiment mit Preisen und Produktbildern (wichtig: Die App wählt daraus zu jedem Listeneintrag automatisch das günstigste passende Produkt und zeigt Bild und Namen, siehe Schritt 4)
- `app/tram.json`: Fahrplan Linie 5 für die nächsten Wochen (optional, aus dem VRS-GTFS gebaut, siehe Schritt 5)
- `app/busy.json`: typische Auslastung der Aldi-Filiale laut Google Maps, je Wochentag und Stunde (optional, siehe Schritt 5)

Filiale: ALDI SÜD, Mathias-Brüggen-Straße 112, 50829 Köln (Google Place ID `ChIJybYZPw8wv0cRl0W-ylTyUgE`), Mo bis Sa 8 bis 21 Uhr.
Bahn: Malte startet an der KVB-Haltestelle „Alter Flughafen Butzweilerhof“ (KVB-Nummer 274), Linie 5 Richtung „Sparkasse Am Butzweilerhof“, 2 Stationen. Live-Abfahrten von KVB: https://www.kvb.koeln/qr/274/ (in der App verlinkt). Malte will einen echten Live-Tracker wie in der KVB-App (Verspätungen, Ausfälle). Den liefert die App als eingebettetes KVB-Board (siehe Schritt 5).

## Dateien

```
app/index.html            Die ganze App in einer Datei (HTML, CSS, JS, kein Build-Schritt)
app/sw.js                 Service Worker: offline, Daten-JSON immer zuerst aus dem Netz
app/manifest.webmanifest  Name, Icon, Vollbild für „Zum Home-Bildschirm“
app/icons/                App-Icons (Apple Touch Icon 180, 192, 512, maskable 512)
app/offers.json           Startdaten: echte Angebote KW 48 (23. bis 28.11.2026)
app/tram.json             Fahrplan Linie 5 (Soll), wird vom Fahrplan-Skript gebaut. Fehlt die Datei, läuft die App ohne Fahrplan weiter
app/busy.json             Google-Auslastung (typisch, nicht live). Fehlt die Datei, nutzt die App nur Maltes eigenen Verlauf
scripts/lib.mjs           keyOf(), weekOf(), cleanOffers(), cleanSortiment(): Schema-Prüfung
scripts/fetch-offers.mjs  Angebots-Abruf. scrapeGroups() FEHLT NOCH (Schritt 3)
scripts/fetch-tram.mjs    Baut app/tram.json aus dem VRS-GTFS (ohne Pfad lädt es die Zip selbst, mit Pfad nimmt es eine lokale Zip)
scripts/check.mjs         Schnelltest der Datendateien (läuft auch in der Action)
.github/workflows/app.yml Bei Push: App veröffentlichen. Montags 03:17 UTC: Angebote und Fahrplan holen, committen, veröffentlichen
```

## Schritt 1: Voraussetzungen prüfen

- `node -v` mindestens 20, `git`, `gh` (GitHub CLI). Fehlt `gh`, Malte beim Installieren helfen (`brew install gh` auf dem Mac).
- `gh auth status`; falls nicht eingeloggt: `gh auth login` zusammen mit Malte. Hat er noch keinen GitHub-Account, ihn einen anlegen lassen.
- `node scripts/check.mjs` muss „offers.json ok“ melden.

## Schritt 2: Repo anlegen und GitHub Pages einschalten

1. `git init -b main && git add -A && git commit -m "Einkauf-App"`
2. `gh repo create einkauf --public --source . --push` (Pages ist im kostenlosen Plan nur für öffentliche Repos verfügbar. Im Code steht nur die Filialadresse und die Haltestelle, keine Privatadresse. Maltes Wohnadresse gibt er nur in der App unter Einstellungen ein, sie bleibt auf dem iPhone. Bitte nie persönliche Daten committen.)
3. Pages auf „GitHub Actions“ stellen: `gh api -X POST repos/{owner}/einkauf/pages -f build_type=workflow` (falls schon vorhanden: `-X PUT`).
4. Die Action läuft beim Push. `gh run watch` und prüfen, dass `https://<user>.github.io/einkauf/` die App zeigt.
5. Prüfen, ob die verwendeten Action-Versionen (`checkout@v4`, `setup-node@v4`, `configure-pages@v5`, `upload-pages-artifact@v3`, `deploy-pages@v4`) noch aktuell sind, sonst anheben.

## Schritt 3: Angebots-Skript bauen (Hauptaufgabe)

`scrapeGroups(week)` in `scripts/fetch-offers.mjs` implementieren. Es gibt Gruppen im Schema unten zurück; `cleanOffers()` prüft und säubert alles und verhindert, dass bei einem Fehler Müll online geht.

Quellen (öffentlich, ohne Login):
- Wochenübersicht: `https://www.aldi-sued.de/de/angebote.html` (Gruppen: „Wochenangebote Mo bis Sa“, „Ab Montag“, „Ab Donnerstag“, „Wochenende ab Freitag“, „Ab Samstag“, „Dauerhaft günstiger“)
- Tagesseiten: `https://www.aldi-sued.de/angebote/YYYY-MM-DD` (z. B. `/angebote/2026-11-30`)
- Produktseiten: `https://www.aldi-sued.de/produkt/<slug>-<18-stellige Nummer>`
- Prospekt: `https://prospekt.aldi-sued.de/kw48-26-op-mp` (Muster kann sich ändern)

Vorgehen:
1. Rohes HTML mit `curl` holen und ansehen. Die Seite ist eine Nuxt-App: Daten stecken wahrscheinlich als JSON im HTML (`__NUXT_DATA__`, `window.__NUXT__`, JSON-LD) oder kommen von einer JSON-API, die die Seite selbst aufruft. Die stabilste Quelle nehmen, nicht CSS-Klassen raten.
2. Pro Artikel abbilden: brand, name, size, price (Zahl in Euro), old (Statt-Preis, nur wenn angezeigt), unit (Grundpreis-Text wie „6,49 €/kg“), limited (Hinweis „nur in begrenzter Anzahl“), url, img (Produktbild, siehe Schritt 4), kind (`food` = Lebensmittel und Getränke, `drogerie` = Drogerie, Haushalt, Papier, Tierfutter, `nonfood` = alles andere; am besten aus Aldis Kategorie ableiten), tags (2 bis 4 Suchwörter, z. B. das Kernwort des Produktnamens „Toilettenpapier“ → `toilettenpapier`), generic (optional, Alltagswort wie „Butter“).
3. Gruppen-Daten: `type` `week` (mit `from`/`to`), `day` (mit `from`), `perm` (ohne Datum). `week` kommt von `weekOf(berlinDate())`.
4. Testen: `node scripts/fetch-offers.mjs`, dann `node scripts/check.mjs`. Mindestens 5 zufällige Artikel mit der Website vergleichen (Preis, Name, Gruppe). Die Datei `app/offers.json` vom 27.11.2026 ist eine von Hand geprüfte Referenz für KW 48: Preise und Gruppen dort stimmen.
5. In GitHub testen: `gh workflow run app.yml`, dann `gh run watch`. Achtung: Aldi könnte GitHub-Server blockieren (HTTP 403). Dann Fallback mit Malte besprechen: (a) das Skript läuft wöchentlich auf seinem Mac (launchd) und pusht, oder (b) er behält die bestehende Claude-Aufgabe „Aldi Angebote Update“, die schon zuverlässig Angebote liest, und lässt sie stattdessen `app/offers.json` ins Repo schreiben.
6. Höflich bleiben: ein Abruf pro Woche, wenige Seiten, kein paralleles Abrufen, eigener User-Agent. `/suche` ist laut robots.txt gesperrt, nicht benutzen.
7. Prüfen, ob geplante Workflows nach 60 Tagen ohne Aktivität deaktiviert werden und ob die wöchentlichen Bot-Commits dagegen helfen. Sonst eine einfache Lösung einbauen.

Schema `app/offers.json` (die App liest genau das):
```json
{"v":1,"updatedAt":1795812537263,"source":"https://www.aldi-sued.de/de/angebote.html","prospekt":"https://...",
 "week":{"kw":48,"from":"2026-11-23","to":"2026-11-28"},
 "groups":[{"type":"week","label":"Wochenangebote Mo 23.11. bis Sa 28.11.","from":"2026-11-23","to":"2026-11-28",
   "items":[{"brand":"MEINE METZGEREI","name":"Hackfleisch Gemischt XXL","size":"800 g","price":5.19,"old":6.49,"unit":"6,49 €/kg",
             "kind":"food","limited":true,"generic":"Hackfleisch","tags":["hackfleisch","hack"],"url":"https://www.aldi-sued.de/produkt/...","img":"https://dm.emea.cms.aldi.cx/is/image/aldiprodeu/product/jpg/scaleWidth/1296/<uuid>/<Name>"}]}]}
```
Tags folgen `keyOf()` aus `scripts/lib.mjs` (klein, ä→ae, ö→oe, ü→ue, ß→ss, alles andere zu Leerzeichen). Die App hat zusätzlich eine Synonymliste (Klopapier = Toilettenpapier, Chicken = Hähnchen usw.) und erkennt deutsche Wortenden („Markenbutter“ passt zu „Butter“).

## Schritt 4: Sortiment mit Preisen und Bildern (jetzt Kernfunktion)

Malte will: Schreibt er „Milch“ auf den Zettel, zeigt die App das **günstigste** passende Produkt im Laden mit Bild und Namens-Tag, damit er es im Regal wiederfindet und vergleichen kann. Antippen des Bildes öffnet ein Blatt mit großem Bild, Preis, Grundpreis, Link zu Aldi und den weiteren Treffern (dort kann er ein anderes Produkt festlegen). Das ist in `app/index.html` fertig und getestet (`ranked()`, `cheapest()`, `openProduct()`). Die Daten liegen schon bei: `app/sortiment.json` (721 Aldi-Süd-Produkte, Stand 28.11.2026, alle mit Bild, Preis, Grundpreis und Oberbegriff). Aktualisieren geht auf zwei Wegen:
1. `node scripts/fetch-sortiment.mjs` (Crawler über 23 Kategorien in `CATEGORIES` in `scripts/sortiment-lib.mjs`, 30 Produkte pro Seite, `?page=N`, 1 Sekunde Pause). Die Action ruft ihn jeden Montag auf. Bei HTTP 403/429 oder leerer Kategorie bricht er ab und lässt die alte Datei stehen.
2. Fallback, falls Aldi GitHub-Server blockiert: Kategorieseiten im Browser abrufen, pro Produkt eine Zeile `id|katIndex|marke|name|größe|grundpreis|preis|alterPreis|bildUuid|slugOverride` schreiben und `node scripts/build-sortiment.mjs rohdatei.txt` ausführen.
`genericFor(cat, name)` in `scripts/sortiment-lib.mjs` vergibt den Oberbegriff (Milch, Butter, Spaghetti …) mit `drop`-Regeln gegen Fehltreffer (Buttertoast ist keine Butter, Skyr Drink kein Skyr). Neue Kategorien oder Begriffe dort ergänzen und `node test_sortiment.mjs` laufen lassen.

Schema: `{"v":1,"updatedAt":...,"products":[{"id":"000000000000202682","brand":"MILSANI","name":"Deutsche Markenbutter","size":"250 g","price":0.99,"unit":"3,96 €/kg","kind":"food","tags":["butter"],"url":"https://www.aldi-sued.de/produkt/...","img":"https://dm.emea.cms.aldi.cx/is/image/aldiprodeu/product/jpg/scaleWidth/1296/0c2893c8-a6ef-4437-9a94-673a20ee9db9/Deutsche%20Markenbutter%20250%20g"}]}`

Wichtig für die Qualität der Auswahl:
- `id` muss über Wochen stabil sein (die Artikelnummer aus der URL eignet sich). Festgelegte Produkte merkt sich die App über die id.
- `img`: Auf jeder Produktseite steht das Bild als `og:image` (Host `dm.emea.cms.aldi.cx`, Pfad enthält `/scaleWidth/<Breite>/`). Den Link unverändert speichern. Die App tauscht die Breite selbst aus (160 px in der Liste, 600 px im Blatt). `cleanItem()` in `scripts/lib.mjs` lässt nur diesen Host durch.
- `unit`: Grundpreis im Format „3,96 €/kg“, „1,09 €/l“, „0,22 €/Stück“. Die App vergleicht nach Grundpreis, wenn mehrere Treffer dieselbe Einheit haben, sonst nach Packungspreis.
- `tags`: 2 bis 4 Suchwörter, das Kernwort immer dabei („Milch“ → `milch`). Treffer mit genau passendem Tag oder Oberbegriff (`generic`) gehen vor Treffern, die nur als Wortteil passen (so landet „Milch“ nicht bei Kokosmilch, wenn es echte Milch gibt). Also lieber ein sauberer Tag als viele lose.
- Quelle: Kategorieseiten unter `https://www.aldi-sued.de/produkte/...` (z. B. `/produkte/haushaltsartikel/papier-tuecher/k/1588161425467213`), Produktseiten unter `/produkt/<slug>-<Nummer>`.
- Prüfen: nach dem Lauf `node scripts/check.mjs`, dann die App lokal öffnen, „Milch“, „Butter“, „Eier“, „Nudeln“, „Toilettenpapier“ eintippen und kontrollieren, dass jeweils ein sinnvolles Produkt mit Bild erscheint. Mindestens 5 Produkte stichprobenartig mit der Aldi-Seite vergleichen (Preis, Name, Bild).
- Aldi könnte GitHub-Server blockieren (HTTP 403). Dann läuft das Skript auf Maltes Rechner oder über eine geplante Claude-Aufgabe, siehe Schritt 3, Punkt 5.
- Höflich bleiben: wenige Abrufe, kein paralleles Abrufen, eigener User-Agent, einmal pro Woche. `/suche` ist laut robots.txt gesperrt.

Ohne `sortiment.json` läuft die App weiter: Dann kommen Preis, Bild und Name nur aus den Wochenangeboten (`img` auch dort eintragen), alles andere zeigt keinen Vorschlag.

## Schritt 5: Bahn live, Fahrplan und Google-Auslastung

Das ist in `app/index.html` schon gebaut und getestet. Es fehlen nur die Daten.

**Live-Board.** Im Tab „Losgehen“ (Modus Bahn) bettet die App die offizielle KVB-Abfahrtstafel als Frame ein: `https://auskunft.kvb.koeln/?P=SQ&input=Alter%20Flughafen%20Butzweilerhof&start=1`. Das ist dieselbe Anzeige wie in der KVB-App, mit LIVE-Markierung, Verspätungen und durchgestrichenen Ausfällen. Sie lädt sich alle 2 Minuten neu und beim Zurückkehren in die App. Nicht versuchen, die HAFAS-Schnittstelle (`/gate`) von Hand anzusprechen: Das ist keine freigegebene Schnittstelle. Der Frame ist der erlaubte Weg. Zum Prüfen: Frame in einem Browser öffnen, es müssen Abfahrten der Haltestelle „Köln Ossendorf Alter Flughafen Butzweilerhof“ mit LIVE-Tags erscheinen. Falls die KVB den Frame sperrt (Header `X-Frame-Options` oder `frame-ancestors` in der Antwort), zeigt die App weiter den Fahrplan und den Link; dann mit Malte besprechen.

**Fahrplan (`app/tram.json`).** Quelle: VRS-GTFS, Open Data unter CC BY 4.0, täglich aktualisiert: `http://download.vrsinfo.de/gtfs/GTFS_VRS_mit_SPNV.zip`. Mit `node scripts/fetch-tram.mjs` (lädt selbst) oder `node scripts/fetch-tram.mjs <zip>` entsteht `app/tram.json` für die nächsten 42 Tage, Linie 5, von „Alter Flughafen Butzweilerhof“ Richtung „Sparkasse Am Butzweilerhof“ und zurück. Danach prüfen: Halte- und Zielname in der Ausgabe, Fahrzeit (ca. 3 Minuten) und 3 Abfahrten stichprobenartig gegen die KVB-Seite. Die GitHub Action holt den Fahrplan jeden Montag neu. Zum Fahrplanwechsel im Dezember ändern sich die Zeiten. Die App warnt, wenn der Fahrplan abgelaufen ist. Die Quelle (VRS, CC BY 4.0) steht im Hinweistext der App.

Schema: `{"v":1,"line":"5","ride":3,"generated":"2026-11-27","from":"2026-11-27","to":"2027-01-07","hin":{"stop":"...","toStop":"..."},"rueck":{"stop":"...","toStop":"..."},"days":{"2026-11-27":{"hin":[300,310,...],"rueck":[...]}}}`. Die Zahlen sind Minuten seit Mitternacht, Fahrten nach Mitternacht gehören zum echten Kalendertag.

**Google-Auslastung (`app/busy.json`).** Google gibt „Beliebte Zeiten“ nicht als freie Schnittstelle her und hat keinen Live-Feed für Apps, also gibt es nur typische Werte. Sie lassen sich aus der Google-Maps-Seite der Filiale (Place ID oben) ablesen, wenn man eingeloggt ist. Schema: `{"v":1,"place":"ALDI SÜD Mathias-Brüggen-Straße 112","source":"Google Maps, Beliebte Zeiten","fetched":"2026-11-27","hours":{"1":{"8":20,"9":35,...},...}}` (Schlüssel 0 bis 6 = Sonntag bis Samstag, Stunde 0 bis 23, Wert 0 bis 100). Die App zeigt daraus „Laut Google …“ im Losgehen-Tab und blasse Felder im Verlauf. Maltes eigenes Feedback (Verlauf) bleibt die Hauptquelle, Google füllt nur Lücken.

## Schritt 6: Malte beim Installieren helfen

1. Auf dem iPhone in **Safari** `https://<user>.github.io/einkauf/` öffnen.
2. Teilen-Symbol → „Zum Home-Bildschirm“ → Hinzufügen. Ab jetzt öffnet sie sich wie eine App, im Vollbild, auch offline.
3. Liste übernehmen: entweder einfach die Liste ins Eingabefeld einfügen (eine Sache pro Zeile wird automatisch getrennt) oder in der Claude-Version unter Einstellungen „Daten kopieren“ und in der neuen App unter Einstellungen „Daten einfügen“.
4. In der App unter Einstellungen seine Adresse eintragen (für die Routen-Links) und nach dem ersten Einkauf die Wegzeiten anpassen.
5. Wenn das Angebots-Skript auf GitHub zuverlässig läuft: Malte daran erinnern, im Claude-Chat die alte geplante Aufgabe „Aldi Angebote Update“ ausschalten zu lassen, damit sie keine Claude-Nutzung mehr kostet.

## Regeln für Änderungen an der App

- `app/index.html` bleibt eine einzelne Datei ohne Build-Schritt und ohne Frameworks.
- Oberfläche auf Deutsch. Keine Gedankenstriche als Satztrenner in Texten (Maltes Wunsch): Komma, Doppelpunkt, Punkt oder Klammer nutzen.
- Bei jeder Änderung an App-Dateien die Cache-Version `V` in `app/sw.js` hochzählen (steht jetzt auf `einkauf-v5`), sonst sieht Malte die alte Version.
- Auf 390 px Breite (iPhone) testen, hell und dunkel. Alle Daten aus JSON sind Text, nie HTML (die App escaped alles über `esc()`).
- Speichern läuft über localStorage (`einkauf.v1.*`). Das Datenformat der Kopie (`{"app":"einkauf",...}`) nicht brechen.
