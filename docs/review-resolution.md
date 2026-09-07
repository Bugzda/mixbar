# Umsetzung des App-Reviews vom 8. September 2026

Ausgangsstand: `0ec514513f31cc02a0638843ffaf17bcbbbe7d8f`.
Die acht Befunde wurden im lokalen Arbeitsbaum korrigiert. Der ursprüngliche
Reviewbericht bleibt außerhalb des Repositorys unverändert erhalten.

| Befund | Umsetzung | Regression |
| --- | --- | --- |
| R1: falsche Zubereitung | French 75, Gin Fizz, Russian Spring Punch und Suffering Bastard trennen Shaken und kohlensäurehaltiges Aufgießen. Tequila Sunrise behält den Farbverlauf. Black Russian verliert die fremden Topping-/Float-Schritte. Die übrigen Platzhalter wurden durch konkrete Schritte ersetzt. | Fachliche Rezeptprüfungen in `test/recipes.test.mjs`. |
| R2: falsche Mengen | Strukturierte Zahlen und Einheiten, gemeinsame Portionsskalierung inklusive Espresso, Zucker, Kräutern und Beilagen. cl-Ziele nur bei vollständiger Flüssigmenge vor Eis. Ausspülen und separate Beilagen sind von der Summe ausgeschlossen. | Bekannte Beispielmengen, Bereiche, feste Einheiten, unbekannte Toppings, ungültige Optionen sowie alle verfügbaren Rezeptoptionen. |
| R3: Zutaten widersprechen Anleitung | Blue Curaçao und Vanillezucker sind eigene Zutaten. Caipiroska und die Hausvariante Maracuja Caipirinha führen frische Limette und Zucker. Aviation-Beschreibung, Honig in Canchanchara und Saftzuordnung wurden korrigiert. Beim erneuten Quellenabgleich wurde auch der Martinique-Melasserum im Mai Tai vom dort fälschlich hinterlegten Rhum Agricole getrennt. | Positive und negative Bestandsbeispiele. |
| R4: Varianten verschwinden | Penicillin, IBA Tiki und Zombie führen getrennte Whisky-/Rumvarianten. Die Zusatzdetails sind im Dialog sichtbar. Spezifische Bestandsartikel können ausdrücklich hinterlegte allgemeine Kategorien erfüllen, niemals umgekehrt. | Breite Bestände erfüllen die getrennten Varianten nicht; vollständige Bestände schon. |
| R5: erlaubte Alternativen fehlen | Strukturierte Alternativen etwa Bourbon/Rye und Cognac/Brandy. Mengenzeilen, Fehlzutaten, Zähler und Sortierung verwenden dieselbe Gruppenlogik. Champagner und Prosecco sind getrennt und nur bei erlaubten Varianten austauschbar. | Alternatives Whiskey-Beispiel für Boulevardier, Old Fashioned und New York Sour; Gegenprobe Mint Julep. |
| R6: mobiler Ergebnisbutton | Eigene Aktion setzt den passenden Verfügbarkeitsmodus, leert Suche, Sammlung und Stil und verwirft eine ausstehende Suche. | App-Ereignistest plus Browserablauf mit vier widersprechenden Filtern. |
| R7: Dialog verliert Fokus | Stabiler Fokus-Schlüssel statt alter DOM-Referenz; Rückgabe nach Rendern an den neuen Öffner, an das nächste Rezept oder an die Katalogüberschrift. | App-Test für letzten entfernten Favoriten; native Browserprüfung für Öffner und leeren Favoritenfilter. |
| R8: beschädigter Speicher | Ausschließlich Strings werden migriert; `Map`-Lookup verhindert geerbte Eigenschaften. Speicherzugriffe bleiben abgesichert. | Kaputtes JSON, falscher Container, Objekte mit ungültigem `toString`, primitive Werte, unbekannte IDs und gesperrter Speicher. |

## Pflege

Die README beschreibt nun die wirklichen Routen, den lokalen Start, das
Mengenmodell und die Datenpflege. Der ungenutzte Root-Stylesheet wurde entfernt.
`data/catalog.json` und `scripts/build-data.mjs` machen die Erzeugung der
Browserdaten reproduzierbar. Der historische Web-Importer war nicht vorhanden;
neue Quelldaten werden fachlich geprüft und in die JSON-Datei übernommen.
Die App benötigt weiterhin keine externen JavaScript-Abhängigkeiten.

## Validierung

`npm run check` prüft die generierte Datei, App-Syntax und 15 Tests. Die
Regressionen umfassen 836 Rezept-Mengen-Kombinationen und 4.436 Kombinationen
von Pflichtzutaten. Alle 131 Rezept-IDs und die bisherigen 118 Zutaten-IDs
bleiben bestehen; der Zutatenkatalog wurde auf 133 Einträge erweitert.

Im lokalen Chromium-Browser wurden die Root-Weiterleitung, Mojito für zwei
Portionen, Negroni mit 24 cl Flüssigmenge und beide Fokusrückgaben erfolgreich
geprüft. Der mobile Ergebnisbutton zeigte bei 390 px nach Laden der 24 Basics
genau 29 mixbare Drinks, setzte alle vier widersprechenden Filter zurück und
erzeugte keinen horizontalen Seitenüberlauf. Die frühere Anzahl von 32 sinkt
durch den korrigierten Zutatenabgleich; es wurden keine Rezepte entfernt.
Die mobile Liste ließ sich in Schritten von 12 auf 24 und 29 Karten erweitern;
alle 29 waren mixbar. Nach Neuladen blieben die zwei Portionen, 24 Zutaten und
der Mixbar-Modus erhalten. Bei 320 × 640 px blieb auch der Penicillin-Dialog
ohne horizontalen Überlauf; Whiskyvarianten, Mengen und Rezeptende waren
lesbar und erreichbar. In diesen Abläufen wurden keine Warnungen oder Fehler
in der Browserkonsole erfasst.

Die Tests sichern die korrigierten Regeln und bekannten fachlichen Befunde.
Sie ersetzen keine vollständige neue Prüfung sämtlicher 102 IBA-Rezepte, keine
echten Mobilgeräte und keine Prüfung in Safari, Firefox oder mit Screenreader.
Veröffentlichung und Produktionshosting sind nicht Teil dieser lokalen Abnahme.

## Quellen der zusätzlichen fachlichen Korrekturen

Rezepte verlinken ihre Originalquellen im Katalog. Beispielsweise unterscheiden
die IBA-Seiten [Daiquiri](https://iba-world.com/iba-cocktail/daiquiri/) und
[Mojito](https://iba-world.com/iba-cocktail/mojito/) Barlöffel und Teelöffel;
[Irish Coffee](https://iba-world.com/iba-cocktail/irish-coffee/),
[Mint Julep](https://iba-world.com/iba-cocktail/mint-julep/) und
[Sherry Cobbler](https://iba-world.com/iba-cocktail/sherry-cobbler/) verwenden
ebenfalls Löffelmengen. Der
[Mai Tai](https://iba-world.com/iba-cocktail/mai-tai/) nennt ausdrücklich
Martinique-Rum aus Melasse. Die ergänzten Abläufe folgen
[Canchanchara](https://iba-world.com/iba-cocktail/canchanchara/),
[Paloma](https://iba-world.com/iba-cocktail/paloma/),
[Russian Spring Punch](https://iba-world.com/iba-cocktail/russian-spring-punch/),
[Suffering Bastard](https://iba-world.com/iba-cocktail/suffering-bastard/),
[Moscow Mule](https://iba-world.com/iba-cocktail/moscow-mule/) und
[Mimosa](https://iba-world.com/iba-cocktail/mimosa/). Abruf: 8. September 2026.
