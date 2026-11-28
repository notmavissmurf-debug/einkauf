# Einkauf

Deine Einkaufsliste als App fürs iPhone: Liste nach Gängen, zu jedem Eintrag das günstigste Produkt bei Aldi mit Bild und Namen, Erinnerungen („Klopapier zuletzt vor 3 Wochen gekauft“), Aldi-Süd-Angebote der Woche, „Wann muss ich los?“ mit eingebettetem KVB-Live-Board (Verspätungen, Ausfälle) und Fahrplan der Linie 5, dazu dein eigener Verlauf und die typische Auslastung laut Google, wann es im Laden voll ist.

## So geht es weiter

1. Diesen Ordner auf deinen Rechner entpacken.
2. Terminal öffnen, in den Ordner wechseln und Claude Code starten:
   ```
   cd einkauf-app
   claude
   ```
3. Zu Claude Code sagen: **„Lies CLAUDE.md und arbeite die Schritte ab.“**

Claude Code legt dann mit dir das GitHub-Repo an, schaltet GitHub Pages ein und baut das Skript, das jeden Montag die Aldi-Angebote holt. Der Fahrplan kommt automatisch aus den offenen Daten des VRS. Am Ende hast du eine Adresse wie `https://deinname.github.io/einkauf/`, die du in Safari öffnest und über Teilen → „Zum Home-Bildschirm“ als App installierst.

## Gut zu wissen

- Deine Liste liegt nur auf deinem iPhone. Unter Einstellungen kannst du eine Kopie ziehen.
- Ohne Internet funktioniert die App weiter, nur Angebote und das Live-Board brauchen Netz.
- Das Live-Board zeigt Echtzeit der KVB. Die Auslastung laut Google ist ein Durchschnitt, kein Live-Wert.
- Fahrplandaten: Open Data des VRS (CC BY 4.0).
- Das Sortiment (721 Produkte mit Bild) liegt in `app/sortiment.json` und wird jeden Montag von der GitHub Action erneuert.
- Kosten: keine. GitHub Pages und GitHub Actions sind für so ein Projekt kostenlos.
