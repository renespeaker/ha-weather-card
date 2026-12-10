# ha-weather-card

Eine Wetterseite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer). Eine einzige Karte füllt die ganze Ansicht und beantwortet im Vorbeigehen: Regnet es, wann hört es auf oder fängt es an, wie kalt ist es, wie werden die nächsten Tage.

![Vorschau mit Beispieldaten](docs/vorschau.png)

*Vorschau mit Beispieldaten; das Radarbild ist hier simuliert.*

## Was die Karte zeigt

- **Jetzt:** Temperatur, gefühlte Temperatur und ein Aussagesatz wie „Regen bis ca. 02:00, danach trocken“.
- **Regen in den nächsten 60 Minuten:** Balken in 5-Minuten-Schritten aus dem Radar des Deutschen Wetterdienstes.
- **Radar:** Ausschnitt um den eigenen Standort, eine Stunde Rückblick und bis zu zwei Stunden Vorhersage, mit Schieber und Abspielknopf.
- **Nächste 12 Stunden** und **nächste Tage** aus der Wetter-Entität.
- **Kennzahlen:** Wind, Sonne, Regen der letzten 7 Tage, Luftdruck, Taupunkt.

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
    feels_like: sensor.openweathermap_feels_like_temperature
    dew_point: sensor.openweathermap_dew_point
    rain_sensor: sensor.openweathermap_rain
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

## Einstellungen

| Schlüssel | Pflicht | Bedeutung |
|---|---|---|
| `entity` | ja | Wetter-Entität (`weather.*`) für Zustand und Vorhersage |
| `temperature` | nein | Sensor für die aktuelle Temperatur, sonst Wert der Wetter-Entität |
| `feels_like` | nein | Sensor für die gefühlte Temperatur |
| `dew_point` | nein | Sensor für den Taupunkt |
| `rain_sensor` | nein | Regensensor in mm/h mit Langzeitstatistik, für „Regen 7 Tage“ |
| `radar` | nein | `false` schaltet das Radar und die Minutenbalken ab |
| `radar_km` | nein | Kantenlänge des Radarausschnitts in km, 20 bis 200, Standard 80 |
| `latitude`, `longitude` | nein | Standort fürs Radar, Standard ist der Standort aus Home Assistant |
| `home_label` | nein | Beschriftung des eigenen Standorts im Radar |
| `places` | nein | Orte im Radar: Liste aus `name`, `lat`, `lon` |
| `lines` | nein | Linien im Radar, z. B. ein Fluss: Liste aus `points` mit `[lat, lon]` |
| `days` | nein | Anzahl der Tage in der Vorschau, Standard 5 |
| `height` | nein | Höhe der Karte als CSS-Wert, Standard ist die Fensterhöhe ohne Kopfzeile |
| `radar_url` | nein | Andere Adresse für die Radarabfrage, z. B. ein eigener Zwischenspeicher |

Die Farben folgen dem Thema von Home Assistant, hell wie dunkel.

## Datenquellen

- Wetter und Vorhersage: die angegebene Wetter-Entität in Home Assistant.
- Radar und Minutenwerte: [Bright Sky](https://brightsky.dev/) mit dem Radarprodukt RV des Deutschen Wetterdienstes, 1-km-Raster, alle 5 Minuten, ohne Schlüssel. Der Browser des Panels ruft die Daten direkt ab und braucht dafür Internetzugang. Abdeckung: Deutschland.

## Entwicklung

```
npm test        # Tests der Rechenlogik
npm run build   # erzeugt dist/ha-weather-card.js aus src/
```
