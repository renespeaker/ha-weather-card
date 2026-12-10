# Wetterkarte fürs Wall Panel – Entwurf

Stand: 10.12.2026 · Status: freigegeben, Version 0.1.0 gebaut

## Absicht

Die Wetteransicht soll im Vorbeigehen am Wall Panel beantworten: Regnet es, wann fängt es an oder hört es auf, wie kalt ist es, wie werden die nächsten Tage.

## Ziele

- Eine Karte `custom:ha-weather-card`, die eine Panel-Ansicht füllt und auf 1280 × 1024 (quer) ohne Scrollen passt.
- Ein Aussagesatz ganz oben, aus den Daten abgeleitet.
- Regen in drei Zeitstufen, jede genau einmal: 60 Minuten, 12 Stunden, 5 Tage.
- Radar eng um den eigenen Standort (Standard 80 km), mit Rückblick und Vorhersage.
- Heller und dunkler Modus über das Thema von Home Assistant.
- Einbindung über HACS.

## Nicht-Ziele

Verlaufsdiagramme über Wochen, Uhr und Datum, Unwetterwarnungen und ein grafischer Editor gehören nicht zu Version 1.

## Anti-Ziele

- Eigene Entitäten oder Koordinaten fest im Code.
- Leere Flächen oder Fehlertexte bei Ausfall einer Quelle.
- Eine Karte, die auf dem Panel scrollt.

## Wege, die zur Wahl standen

| Weg | Urteil |
|---|---|
| A. Eigene Karte im Repo | Gewählt: einheitlicher Look, festes Raster, Aussagesatz möglich |
| B. Vorhandene Karten neu anordnen | Schnell, bleibt Stückwerk ohne Aussagesatz |
| C. Mischung aus eigener und fremden Karten | Stilbruch bleibt |

## Aufbau

Zwei Spalten, vier Zeilen: oben „Jetzt“ und „Regen 60 Minuten“, in der Mitte links das Radar über zwei Zeilen, rechts „12 Stunden“ und „Tage“, unten die Kennzahlen.

## Aussagesatz, Rangfolge

1. Es regnet und hört innerhalb der Radarvorhersage auf: „Regen noch ca. 25 Minuten“.
2. Es regnet, Ende später: „Regen bis ca. 02:00, danach trocken“, sonst „Regen hält an“.
3. Trocken, Regen laut Radar: „Regen in ca. 40 Minuten“ bzw. „Regen setzt gleich ein“.
4. Trocken, Regen laut Stundenvorhersage innerhalb von 24 Stunden: „Trocken bis ca. 17:00“.
5. Sonst „Heute trocken“ (vor 15 Uhr) bzw. „Trocken bis morgen“.

Zweite Zeile: Tiefstwert der Nacht (15 bis 6 Uhr) bzw. Höchstwert des Tages. Bei Schnee oder Schneeregen ersetzt das Wort den „Regen“.

## Datenquellen

| Feld | Quelle | Ersatz bei Ausfall |
|---|---|---|
| Jetzt | Wetter-Entität, optional eigene Sensoren | Werte der Wetter-Entität |
| 12 Stunden, Tage | Abo `weather/subscribe_forecast` | Hinweis „Keine Vorhersage verfügbar“ |
| Regen 60 Minuten | Bright Sky `/radar` (DWD RV), Mittel aus 3 × 3 km am Standort | Nächste 3 Stunden aus der Stundenvorhersage |
| Radarbild | Dieselbe Antwort, von der Karte gezeichnet | Bis 20 Minuten das letzte Bild, danach Hinweis |
| Regen 7 Tage | Stundenstatistik des Regensensors (mm/h), aufsummiert | Kachel entfällt |
| Wind, Luftdruck, Taupunkt, Sonne | Wetter-Entität, Sensor, `sun.sun` | Kachel entfällt |

RainViewer schied aus, weil die freie Stufe seit 1.1.2026 keine Vorhersage und nur noch Zoom 7 bietet.

## Offen

- Radarabruf direkt aus dem Browser des Panels ist am echten Gerät zu prüfen.
- Schriftgrößen und Rechenlast am Panel prüfen.
