# Wetterkarte – Bauplan

**Ziel:** Eine Karte `custom:ha-weather-card`, die die Wetteransicht des Wall Panels (1280 × 1024) ohne Scrollen füllt.

**Aufbau:** `src/logic.js` enthält die reine Rechenlogik (Aussagesatz, Rasterversatz, Radarauswertung) und ist mit `node --test` geprüft. `src/card.js` ist das Karten-Element. `build.mjs` fügt beides zu `dist/ha-weather-card.js` zusammen, ohne Abhängigkeiten.

**Entwurf:** `docs/superpowers/specs/2026-12-10-wetter-karte-design.md`

## Schritte

- [x] Rechenlogik mit Tests: `summarize`, `gridOffsetKm`, `parseRadar`, `homeSeries`, `bars60`, `rainColor`, `sumStatsMeans`
- [x] Karten-Element: Raster, Jetzt-Feld, Minutenbalken, Radar mit Schieber, 12 Stunden, Tage, Kennzahlen
- [x] Ersatzzustände: ohne Radar, ohne Vorhersage, ohne Regen
- [x] Sichtprüfung im Browser bei 1280 × 1024, hell und dunkel, mit simulierten Daten
- [ ] Prüfung am echten Panel: Radarabruf aus dem Browser, Schriftgrößen, Rechenlast
- [ ] Unwetterwarnungen, grafischer Editor (spätere Version)

## Worauf beim Prüfen zu achten ist

- Radarquelle nicht erreichbar oder vom Browser blockiert: Minutenfeld zeigt 3 Stunden, Radarfeld einen Hinweis.
- Wetter-Entität ohne stündliche oder tägliche Vorhersage: Felder zeigen „Keine Vorhersage verfügbar“.
- Standort außerhalb Deutschlands: Radar bleibt leer.
- Sensorwerte `unknown` oder `unavailable`: Kachel entfällt bzw. Wert der Wetter-Entität.
- Sehr kleine Fenster: Schrift skaliert mit der Kartenhöhe.
