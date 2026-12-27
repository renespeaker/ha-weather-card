# Wetterkarte fürs Wall Panel

Eine Wetterseite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer). Eine einzige Karte füllt die ganze Ansicht und beantwortet im Vorbeigehen: Regnet es, wann hört es auf oder fängt es an, wie kalt ist es, wie werden die nächsten Tage.

![Vorschau mit Beispieldaten, hell, DWD-Radar](docs/vorschau.png)

![Vorschau mit Beispieldaten, dunkel, WetterOnline-Radar](docs/vorschau-dunkel.png)

![Vorschau mit Warnung und Winddiagramm](docs/vorschau-wind.png)

![Vorschau mit Gewitter in der Ferne](docs/vorschau-gewitter.png)

*Vorschau mit ausgedachten Beispieldaten: Standort, Orte, Fluss, Radar und Blitze sind erfunden, die WetterOnline-Fläche ist ein Platzhalter.*

Die Karte hat dasselbe Aussehen wie die anderen Wall-Panel-Karten (`ha-start2-card`, `ha-traffic-card`, `ha-cam-card` …): gleiche Kopfzeile, Farben, Schrift, Kartenecken und Überschriften, hell und dunkel, siehe [docs/design-system.md](docs/design-system.md). Sie ist fest auf 1280 × 1024 entworfen und skaliert sich als Ganzes auf die Fläche, die sie bekommt, ohne Rollbalken.

## Was die Karte zeigt

- **Jetzt:** Temperatur, gefühlte Temperatur und ein Aussagesatz wie „Regen bis ca. 02:00, danach trocken“.
- **Regen in den nächsten 60 Minuten:** Balken in 5-Minuten-Schritten aus dem Radar des Deutschen Wetterdienstes, daneben der Regen der letzten 7 Tage mit Wert je Tag.
- **Radar:** umschaltbar zwischen **WetterOnline** (eingebettetes Regenradar von wetteronline.de, Standard) und **DWD** (eigene Zeichnung, eine Stunde Rückblick und bis zu zwei Stunden Vorhersage, Schieber und Abspielknopf). Die Wahl bleibt am Gerät gespeichert.
- **Pollen und Luft:** EU-Luftqualitätsindex und Pollenbelastung jetzt und morgen aus Open-Meteo (CAMS), oder aus den Sensoren der Integration „DWD Pollenflug“, wenn es sie gibt.
- **Nächste 12 Stunden:** drei Diagramme zum Umschalten: Temperatur, Niederschlag (Menge und Wahrscheinlichkeit) und Wind (Mittelwind, Böen, Richtung). Nach zwei Minuten springt die Ansicht auf Temperatur zurück.
- **Nächste Tage:** Symbol, Regenmenge und -wahrscheinlichkeit, Temperaturspanne als farbiger Balken (blau kalt, gelb mild, orange warm).
- **Kacheln:** Wind mit Kompass und Beaufort, Luftfeuchte mit Taupunkt, Luftdruck mit 3-Stunden-Tendenz, Sonne mit Tagbogen, UV-Index, dazu eigene Sensoren, Bewölkung und Sicht, solange Platz ist.
- **Alltagshinweise** unter dem Aussagesatz: Glätte oder Frost bis morgen früh, „Wäsche trocknet draußen“, „Gutes Lüftungswetter“ (dafür `indoor_temperature` und `indoor_humidity` eintragen).
- **Gewitter live** aus der Integration „Blitzortung“: Blitze der letzten Stunde als Symbole im DWD-Radar und ein Hinweis wie „Gewitter 8 km entfernt, zieht heran“.
- **Gewitter-Radar:** Blitzt es im Umkreis (Standard 30 km), erscheint in der Radar-Kachel der Knopf **Blitze** und schaltet von selbst auf eine eigene Blitzkarte um: Blitze als rote Punkte, die mit dem Alter blasser werden, neue Einschläge blitzen kurz auf, darunter blass der Regen. Daneben stehen der nächste Blitz (Entfernung, Richtung, wie lange her), die Zahl der Blitze in 15 Minuten, Zugrichtung mit Tempo und der Trend, darunter die Blitze pro Minute. Ist der letzte Blitz älter als `lightning_max_age` Minuten, geht die Kachel zurück aufs Regenradar. WetterOnline und DWD bleiben per Knopf wählbar. Der Knopf **Blitze** ist immer da: ohne Gewitter zeigt er die leere Blitzkarte und springt nach zwei Minuten zurück aufs Regenradar.

  ![Gewitter-Radar](docs/vorschau-blitze.png)

- **Orte im Radar automatisch** aus OpenStreetMap rund um den Standort von Home Assistant; `places` im YAML ersetzt sie.
- **Amtliche Warnungen** des DWD als farbiges Band ganz oben, nur wenn eine Warnung gilt.

Fällt eine Quelle aus, zeigt das Feld einen ruhigen Ersatz: ohne Radar erscheinen die nächsten 3 Stunden aus der Stundenvorhersage, fehlende Kennzahlen entfallen.

## Einbau über HACS

1. HACS → Menü oben rechts → **Benutzerdefinierte Repositories**.
2. `https://github.com/renespeaker/ha-weather-card` eintragen, Typ **Dashboard**.
3. „ha-weather-card“ herunterladen und den Browser neu laden.

Ohne HACS: `dist/ha-weather-card.js` nach `/config/www/` kopieren und unter Einstellungen → Dashboards → Ressourcen als `/local/ha-weather-card.js` (JavaScript-Modul) eintragen.

## Ansicht anlegen

Die Karte braucht eine Ansicht vom Typ **Panel (eine Karte)**:

```yaml
type: panel
title: Wetter
path: wetter
icon: mdi:weather-partly-rainy
cards:
  - type: custom:ha-weather-card
    entity: weather.forecast_home
    theme: light
    home_label: Zuhause
    radar_km: 80
    lines:                  # optional, z. B. ein Fluss: Punkte als [Breite, Länge]
      - points: [[50.82, 10.12], [50.93, 10.04], [51.0, 9.99], [51.08, 9.96], [51.18, 9.9]]
```

## Einrichten ohne YAML

Die Karte hat einen grafischen Editor: im Dashboard „Karte hinzufügen“ → „Wetterkarte fürs Wall Panel“. Standort, Radar, Orte, Pollen und Sensoren ergeben sich aus Home Assistant; nötig ist nur die Wetter-Entität.

## Sensoren

Die Karte sucht die Sensoren der OpenWeatherMap-Integration (`sensor.openweathermap_…`) selbst: Temperatur, gefühlte Temperatur, Taupunkt, Luftfeuchte, Luftdruck, Wind, Böen, Windrichtung, UV-Index, Bewölkung, Sicht und Regen. Was fehlt, nimmt sie aus der Wetter-Entität; was es dort auch nicht gibt, entfällt. Ebenso findet sie einen Warnsensor der Integration „DWD Weather Warnings“ (bevorzugt den für aktuelle Warnungen).

Jeder Wert lässt sich im YAML auf einen anderen Sensor legen, z. B. eine eigene Wetterstation, oder mit `false` abschalten:

```yaml
    temperature: sensor.garten_temperatur
    humidity: sensor.garten_luftfeuchte
    uv_index: false
    sensors:
      - entity: sensor.zisterne_fuellstand
        name: Zisterne
        icon: mdi:water-well
      - entity: sensor.pollenflug_graeser
        name: Gräserpollen
```

Unter `sensors` stehen beliebige weitere Sensoren als Kacheln. Es passen bis zu sechs Kacheln in die untere Reihe (`tiles`); die Reihenfolge ist Wind, Luftfeuchte, Luftdruck, Sonne, UV, 7 Tage Regen, dann die eigenen Sensoren, dann Bewölkung und Sicht.

## Einstellungen

| Schlüssel | Pflicht | Bedeutung |
|---|---|---|
| `entity` | ja | Wetter-Entität (`weather.*`) für Zustand und Vorhersage |
| `theme` | nein | `light`, `dark` oder `auto` (folgt Home Assistant), Standard `light` wie bei der Startseite |
| `temperature`, `feels_like`, `dew_point`, `humidity`, `pressure`, `wind_speed`, `wind_gust`, `wind_bearing`, `uv_index`, `cloud_coverage`, `visibility` | nein | Sensor für diesen Wert, `false` schaltet ihn ab; ohne Angabe gefundener OpenWeatherMap-Sensor bzw. Wert der Wetter-Entität |
| `rain_sensor` | nein | Regensensor in mm/h mit Langzeitstatistik, für „7 Tage Regen“ |
| `warnings` | nein | Warnsensor der DWD-Integration, `false` schaltet das Warnband ab |
| `sensors` | nein | Weitere Kacheln: Liste aus `entity`, optional `name`, `icon`, `unit`, `digits`, `note` |
| `tiles` | nein | Anzahl der Kacheln unten, 1 bis 8, Standard 6 |
| `auto_sensors` | nein | `false` schaltet die Suche nach OpenWeatherMap-Sensoren ab |
| `sensor_prefix` | nein | Anfang der gesuchten Sensornamen, Standard `sensor.openweathermap_` |
| `radar` | nein | `false` schaltet das Radar und die Minutenbalken ab |
| `radar_source` | nein | `wetteronline` (Standard) oder `dwd`, Startwert des Radar-Umschalters |
| `wetteronline_url` | nein | Eigene Adresse für das WetterOnline-Radar, Standard ist der Ausschnitt um den Standort |
| `open_meteo` | nein | `false` schaltet den Abruf bei Open-Meteo ab (Wind- und Regenwahrscheinlichkeit als Ersatz, UV, Pollen, Luft) |
| `pollen` | nein | `false` blendet „Pollen und Luft“ aus |
| `auto_places` | nein | `false` schaltet die automatischen Ortsnamen im DWD-Radar ab |
| `hints` | nein | `false` schaltet die Alltagshinweise ab |
| `indoor_temperature`, `indoor_humidity` | nein | Sensoren drinnen, für den Lüftungshinweis |
| `lightning` | nein | `false` blendet Gewitter aus Blitzortung aus |
| `lightning_km` | nein | Umkreis in km, ab dem das Gewitter-Radar erscheint, 5 bis 100, Standard 30 |
| `lightning_max_age` | nein | Wie alt gezeigte Blitze höchstens sind, in Minuten, 5 bis 120, Standard 30; so lange nach dem letzten Blitz bleibt das Gewitter-Radar stehen |
| `moon` | nein | Mondphasen-Sensor, Standard `sensor.moon_phase` (Integration „Mond“) |
| `radar_km` | nein | Kantenlänge des Radarausschnitts in km, 20 bis 200, Standard 80 |
| `latitude`, `longitude` | nein | Standort fürs Radar, Standard ist der Standort aus Home Assistant |
| `home_label` | nein | Beschriftung des eigenen Standorts im Radar |
| `places` | nein | Orte im Radar: Liste aus `name`, `lat`, `lon` |
| `lines` | nein | Linien im Radar, z. B. ein Fluss: Liste aus `points` mit `[lat, lon]` |
| `days` | nein | Anzahl der Tage in der Vorschau, Standard 5 |
| `height` | nein | Höhe der Karte als CSS-Wert, Standard `calc(100vh - var(--header-height, 56px))` |
| `radar_url` | nein | Andere Adresse für die Radarabfrage, z. B. ein eigener Zwischenspeicher |

Die Luftdrucktendenz und die 7-Tage-Balken kommen aus der Langzeitstatistik von Home Assistant; Sensoren ohne Statistik lassen diese Teile weg.

## Datenquellen

- Wetter und Vorhersage: die angegebene Wetter-Entität in Home Assistant.
- Radar und Minutenwerte: [Bright Sky](https://brightsky.dev/) mit dem Radarprodukt RV des Deutschen Wetterdienstes, 1-km-Raster, alle 5 Minuten, ohne Schlüssel. Der Browser des Panels ruft die Daten direkt ab und braucht dafür Internetzugang. Abdeckung: Deutschland.
- [Open-Meteo](https://open-meteo.com/): Stundenwerte für Wind, Böen, Windrichtung, Regenwahrscheinlichkeit und UV, wo die Wetter-Entität sie nicht hat; Pollen und Luftqualität aus CAMS. Frei für private Nutzung, ohne Schlüssel. Pollen gibt es nur in Europa und nur in der Saison.
- WetterOnline: nur das eingebettete Radar. WetterOnline bietet keine offene Daten-Schnittstelle, Zahlen kommen deshalb nicht von dort.
- Blitzortung: über die gleichnamige HACS-Integration, falls eingerichtet.
- [OpenStreetMap](https://www.openstreetmap.org/copyright) über die Overpass-API: Ortsnamen fürs Radar, einmal abgerufen und 30 Tage am Gerät gespeichert.

## Entwicklung

```
npm test               # Tests der Rechenlogik
npm run build          # erzeugt dist/ha-weather-card.js aus src/
node test/preview.mjs  # Vorschaubilder in docs/ (braucht Playwright)
node test/reopen.mjs   # prüft, dass das Radar beim Wiederkommen gefüllt ist (braucht Playwright)
```
