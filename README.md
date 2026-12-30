# MIXBAR

Zeigt, welche Cocktails mit den vorhandenen Flaschen gehen, welche Zutat am
meisten Drinks dazubringt und wie sich die Mengen auf 1 bis 6 Portionen
umrechnen. Der Katalog enthält 102 IBA-Rezepte und
29 Hausbar-Varianten. Zutaten und Favoriten bleiben im Browser.

## Lokal starten

Im Repository-Verzeichnis mit Python 3:

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

[Lokale App öffnen](http://127.0.0.1:4173/). `/` leitet nach `/mixbar/` weiter.
Bei GitHub Pages unter dem Projektpfad `/mixbar/` liegt die App entsprechend
unter `/mixbar/mixbar/`. ES-Module benötigen einen HTTP-Server; die HTML-Datei
nicht direkt per `file://` öffnen.

Die zentrale [App-Auswahl auf bugzda.github.io](https://bugzda.github.io/) bleibt
im separaten Repository `Bugzda/Bugzda.github.io`. Ihr MIXBAR-Eintrag verweist
auf `/mixbar/` und öffnet damit weiterhin diese App. Dieses Repository
veröffentlicht ausschließlich den MIXBAR-Projektpfad über GitHub Pages
(`main`, Repository-Root).

Bei einer neuen Veröffentlichung die Versionskennungen am App-Script und
Stylesheet in `mixbar/index.html` sowie an den Modulimporten in `mixbar/app.js`
aktualisieren. So werden zusammengehörige Dateien auch bei bestehendem
Browser-Cache gemeinsam neu geladen.

## Prüfen und Daten erzeugen

Node.js 22 oder neuer. Es werden keine npm-Pakete benötigt.

```sh
npm run build   # validiert den Katalog und erzeugt mixbar/data.js
npm run check   # prüft Aktualität, Syntax und alle Regressionstests
```

`data/catalog.json` ist die bearbeitbare Datenquelle. `mixbar/data.js` ist das
deterministisch erzeugte Browser-Modul und wird mit eingecheckt. Zum Ausliefern
sind nur `index.html` und der Ordner `mixbar/` erforderlich.

## Rezepte pflegen

1. Das Rezept anhand der unter `source` verlinkten IBA-Seite prüfen oder als
   eigene Variante der Sammlung `Hausbar` zuordnen.
2. Zutaten und Zubereitung gemeinsam in `data/catalog.json` aktualisieren.
   Quellenhinweise zu Varianten nicht als zusätzliche Zubereitungsschritte
   übernehmen. Kohlensäurehaltige Zutaten beim Shaken ausdrücklich ausnehmen.
3. `sourceCheckedAt` nur nach Prüfung der betreffenden Originalseite setzen.
   Die Katalogbasis stammt vom 10. Juli 2026; die Korrekturen vom 8. September
   sind keine neue Prüfung des gesamten IBA-Verzeichnisses. Am 30. Dezember 2026
   wurden Mengen, Zubereitung, Glas und Garnitur aller 102 IBA-Rezepte mit den
   Originalseiten verglichen (`provenance.ibaComparedAt`).
4. Bei einer Fehlerkorrektur einen fachlichen Regressionstest ergänzen,
   `npm run build` und `npm run check` ausführen. JSON, generiertes Modul und
   Tests gemeinsam versionieren.

Der frühere Web-Importer war nicht im Repository enthalten. Die bisherige
Datensammlung wurde in die neue kanonische JSON-Datei überführt. Der Generator
reproduziert sie vollständig ohne Netzabruf; neue Quellen werden bewusst
redaktionell übernommen, damit unklare Einheiten und Varianten nicht erneut
automatisch zusammenfallen.

## Mengen und Verfügbarkeit

- `amount: { value, unit, max? }` beschreibt skalierbare Mengen. `max` ist die
  obere Grenze eines Bereichs, etwa 2–3 Ingwerscheiben. Einheiten stehen in
  `mixbar/recipe-logic.js`. `amountText` wird nur für unbestimmte Angaben wie
  „auffüllen“ verwendet und gilt je Glas. Beide Felder schließen sich aus.
- `component`: `main` ist die Grundmischung, `top` das Aufgießen, `float` die
  aufgelegte Schicht, `rinse` das Ausspülen, `side` eine separat servierte Zutat.
  Numerische Mengen aller Komponenten skalieren mit den Portionen.
- 1, 2, 4 oder 6 Portionen sind für jedes Rezept möglich. Die Auswahl oben ist
  die Vorgabe für neu geöffnete Rezepte; die Auswahl im Rezept gilt nur dort.
- Flüssigmengen in cl werden nur angeboten, wenn alle Zutaten im Getränk
  eindeutig und ohne optionale Mengen in ml angegeben sind. Die Summe enthält
  gemessene Toppings und Floats, aber weder Eis/Schmelzwasser noch Ausspülen und
  Beilagen. Es handelt sich nicht um das fertige Glasvolumen. cl-Zielmengen
  werden je Zutat auf 2,5 ml gerundet; der Dialog nennt die tatsächliche Summe
  und das Vielfache einer Portion. Portionen werden nie gerundet.
- `splash` („Schuss“) ist ein kleiner Aufguss, `dash` („Spritzer“) die wenigen
  Tropfen aus einer Bitters-Flasche. Beide nicht verwechseln.
- `near` in der Rezeptlogik bedeutet: höchstens zwei Pflichtzutaten fehlen und
  mindestens eine ist vorhanden. Der Reiter „1 fehlt“ ist enger: Er zeigt nur
  Drinks, die eine einzige zusätzliche Zutat vollständig macht, gruppiert nach
  dieser Zutat. `alwaysAvailable: true` (Wasser) zählt nie als Zutat.
- `alternatives: [id, …]` erlaubt Ersatz ausschließlich bei der jeweiligen
  Rezeptzutat. Alle Varianten einer solchen Anforderung zählen gemeinsam als
  eine Pflichtzutat. `optional: true` beeinflusst die Verfügbarkeit nicht.
- `satisfies: [id, …]` am Bestandsartikel erlaubt eine ausdrücklich hinterlegte
  Spezialisierung in eine Richtung: Islay Scotch erfüllt allgemeinen Scotch;
  allgemeiner Scotch erfüllt keinen Islay oder Blended Scotch. Die Beziehung
  ist direkt, nicht transitiv. Frische Limette, Zitrone und Orange erfüllen
  ihren Saft, der Saft aber nicht die Frucht. Zwei im Rezept benötigte Varianten bleiben zwei
  Anforderungen. Rezeptspezifische Details erscheinen zusätzlich im Dialog.

Vorhandene Zutaten- und Favoritenlisten bleiben erhalten. Unbekannte oder
beschädigte Einträge werden ignoriert; bekannte alte Kaffee-/Sahnelikör-IDs
werden migriert. Blue Curaçao wird als eigene Zutat erhalten. Frühere
Zusammenfassungen lassen sich nicht zuverlässig rückwärts aufteilen: Bereits
als Triple Sec gespeicherter Blue Curaçao und unter Prosecco gespeicherter
Champagner müssen bei Bedarf einmal in der Bar berichtigt werden. Neue
Varianten werden nicht automatisch als vorhanden angenommen. Die alte
Zielvolumen-Einstellung wird nicht als Portionszahl interpretiert.

## Oberfläche und Bilder

- Handys öffnen das Rezept als Vollbild-Dialog, ab 900 px Breite steht es in
  einer festen Spalte neben der Liste. Beide zeigen dasselbe Element
  (`#dialogContent`). Die Zurück-Geste schließt auf dem Handy Rezept und Bar.
- `mixbar/detail-notes.js` übersetzt die englischen Originalangaben aus `detail`
  in kurze deutsche Hinweise. Ein leerer Eintrag heißt: reine Übersetzung des
  Zutatennamens, wird nicht angezeigt. Nicht gelistete Angaben erscheinen
  unverändert.
- Jeder Drink hat drei Dateien in `mixbar/drinks/`: `<id>-800.avif`,
  `<id>-400.avif` und `<id>-400.jpg` als Rückfall. Die Bilder sind berechnet
  (Glas, Füllmenge und Farbe aus dem Rezept), keine Fotos. Ihr Hintergrund ist
  exakt `#b5e3f6`; wer `--table` in `styles.css` ändert, braucht neue Bilder.
  Ein Test prüft, dass zu jedem Rezept alle drei Dateien vorhanden sind.
- Die Schriften Boldonse und Figtree lädt die Seite von Google Fonts.

## Browser-Abnahme

Die automatisierten Tests prüfen Mengen, Zutatenlogik, Daten, Speicherung und
App-Ereignisse mit einem kleinen DOM-Adapter. Die native Dialogbedienung und
das Layout zusätzlich im Browser prüfen:

1. Mojito öffnen, zwei Portionen wählen: Rum 9 cl, Limette 4 cl, Minze 12
   Zweige, Zucker 4 TL. Keine cl-Zielmenge anbieten. Negroni auf 24 cl:
   jeweils 8 cl Gin, Campari und Wermut.
2. Mojito im Dialog favorisieren und schließen: Fokus kehrt zur Kachel
   zurück. Unter „Gemerkt“ den letzten Favoriten im Dialog entfernen und
   schließen: Fokus liegt auf der Katalogüberschrift.
3. Bei 390 px „Gemerkt“, Suche, Liste und Art einschränken, „Meine Bar“
   öffnen und die Grundausstattung laden. „29 Drinks zeigen“ muss alle und
   nur die mixbaren Drinks öffnen und widersprechende Filter zurücksetzen.
4. Bei 320 px Penicillin öffnen: beide Scotch-Varianten, Mengen und Details
   müssen lesbar sein. Seite und Dialog dürfen horizontal nicht überlaufen.
5. Auswahl und Favoriten neu laden, Tastaturbedienung, Browserkonsole und
   mehrseitigen Katalog prüfen. Ein zweiter Browser bzw. echtes Mobilgerät
   bleibt sinnvoll; die bisherigen Abnahmen liefen lokal in Chromium.

Die Umsetzung der acht Review-Befunde ist in [docs/review-resolution.md](docs/review-resolution.md) dokumentiert.
