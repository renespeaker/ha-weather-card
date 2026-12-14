# ha-weather-card

Eine Wetterseite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer). Eine einzige Karte füllt die ganze Ansicht und beantwortet im Vorbeigehen: Regnet es, wann hört es auf oder fängt es an, wie kalt ist es, wie werden die nächsten Tage.

![Vorschau mit Beispieldaten, hell](docs/vorschau.png)

![Vorschau mit Beispieldaten, dunkel](docs/vorschau-dunkel.png)

*Vorschau mit Beispieldaten; das Radarbild ist hier simuliert.*

Seit 0.2.0 hat die Karte dasselbe Aussehen wie die Startseite (`ha-start2-card`): gleiche Farben, Schrift, Kartenecken und Überschriften, hell und dunkel. Sie ist fest auf 1280 × 1024 entworfen und skaliert sich als Ganzes auf die Fläche, die sie bekommt, ohne Rollbalken.

## Was die Karte zeigt

- **Jetzt:** Temperatur, gefühlte Temperatur und ein Aussagesatz wie „Regen bis ca. 02:00, danach trocken“.
- **Regen in den nächsten 60 Minuten:** Balken in 5-Minuten-Schritten aus dem Radar des Deutschen Wetterdienstes.
- **Radar:** Ausschnitt um den eigenen Standort, eine Stunde Rückblick und bis zu zwei Stunden Vorhersage, mit Schieber und Abspielknopf.
- **Nächste 12 Stunden** und **nächste Tage** aus der Wetter-Entität.
- **Nächste 12 Stunden:** Wettersymbol je Stunde, Temperaturkurve, Niederschlagsmenge und Regenwahrscheinlichkeit; Nachtstunden sind leicht abgesetzt.
- **Nächste Tage:** Symbol, Regenmenge und -wahrscheinlichkeit, Temperaturspanne als farbiger Balken (blau kalt, gelb mild, orange warm).
- **Kacheln:** Wind mit Kompass und Beaufort, Luftfeuchte mit Taupunkt, Luftdruck mit 3-Stunden-Tendenz, Sonne mit Tagbogen, UV-Index, Regen der letzten 7 Tage als Balken, dazu eigene Sensoren, Bewölkung und Sicht, solange Platz ist.
- **Amtliche Warnungen** des DWD als farbiges Band ganz oben, nur wenn eine Warnung gilt.

Fällt eine Quelle aus, zeigt das Feld einen ruhigen Ersatz: ohne Radar erscheinen die nächsten 3 Stunden aus der Stundenvorhersage, fehlende Kennzahlen entfallen.

## Einbau über HACS

1. HACS → Menü oben rechts → **Benutzerdefinierte Repositories**.
2. `https://github.com/renespeaker/ha-weather-card` eintragen, Typ **Dashboard**.
3. „Wetterkarte fürs Wall Panel“ herunterladen und den Browser neu laden.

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
    home_label: Vilich
    radar_km: 80
    places:
      - { name: Köln, lat: 50.9375, lon: 6.9603 }
      - { name: Bonn, lat: 50.7374, lon: 7.0982 }
      - { name: Siegburg, lat: 50.7998, lon: 7.2075 }
      - { name: Euskirchen, lat: 50.6612, lon: 6.7872 }
      - { name: Bad Honnef, lat: 50.6450, lon: 7.2270 }
    lines:
      - points: [[50.565, 7.275], [50.578, 7.23], [50.645, 7.215], [50.675, 7.19], [50.735, 7.11], [50.775, 7.07], [50.826, 7.0], [50.885, 7.03], [50.938, 6.97], [51.02, 6.97], [51.1, 6.85]]
```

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

## Entwicklung

```
npm test        # Tests der Rechenlogik
npm run build   # erzeugt dist/ha-weather-card.js aus src/
```
