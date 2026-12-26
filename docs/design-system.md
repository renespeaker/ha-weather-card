# Gemeinsames Aussehen der Wall-Panel-Karten

Gilt für alle Wall-Panel-Karten.

- **Fläche:** fest 1280 × 1024 entworfen, als Ganzes per `transform: scale()` auf die verfügbare Fläche skaliert und mittig gesetzt. Kein Scrollen.
- **Raster:** 16 px Rand, 12 px Abstand zwischen Karten, Kartenecken 12 px, innere Felder 8–10 px.
- **Schrift:** `Inter, Roboto, system-ui, sans-serif`; Überschriften 11–12 px, fett, Großbuchstaben, 1 px Sperrung, gedämpfte Farbe; Zahlen fett mit `tabular-nums`.
- **Thema:** `theme: light | dark | auto`, Standard `light`.

| Token | Hell | Dunkel | Zweck |
|---|---|---|---|
| `--bg` | #F2F4F6 | #0F1418 | Hintergrund |
| `--card` | #FFFFFF | #182028 | Karten |
| `--inner` | #EEF1F4 | #1F2933 | Felder in Karten, Spuren |
| `--line` | #D9DFE5 | #26313B | Linien |
| `--text` | #16202A | #E8EEF2 | Text |
| `--muted` | #55626E | #9AA8B4 | Nebentext, Überschriften |
| `--border` | #B5C0CA | #33414D | Knöpfe |
| `--accent` | #F2B544 | #F2B544 | Hervorhebung, Sonne |
| `--good` / `--warn` / `--bad` | #1E9E7A / #C98A00 / #D64545 | #5FD4B1 / #F2B544 / #FF6B6B | Zustände; `--bad` auch für Gewitter und Blitze (Wetterkarte) |
| `--rain` | #3D8FE6 | #6CB6FF | nur Niederschlag |
| `--temp` | #E07B39 | #FF9F5A | Temperaturkurve |
| `--motion` | #E07B39 | #FF9F5A | Bewegung (Kamerakarte, gleiche Werte wie `--temp`) |
| `--ring` | #7C4DDB | #B49CFF | nur Klingel (Kamerakarte) |

Knöpfe: 44–46 px hoch, Rand `--border`, Ecken 10 px. Ein Blau steht nur für Regen, Violett nur für die Klingel. Eine neue Bedeutung bekommt eine eigene Farbe, statt eine belegte zu teilen.

**Umschalter:** Die aktive Auswahl ist überall mit `--text` gefüllt, die Schrift darauf ist `--card`.

**Kopfzeile:** Zwei Bauarten sind erlaubt: A mit der Lage als Überschrift (112 px hoch) und B mit dem Thema als Überschrift (96 px hoch, Uhr rechts).

## Personen

Eine Person hat auf allen Karten dieselbe Farbe (`ha-cal-card`, `ha-weekend-card`, `ha-live-card`). Reihenfolge der Personen: #8A8FD6 (Violett), #B5915E (Braun), #6FA38C (Grün), #C98572 (Terrakotta). Schule ist #5E9FA6, KiTa #C2789A, Familie #8C939C.

## Flug-Karte: Farben je Art (ha-flights-card, ab 0.2.0)

Eigene Töne, damit sie nicht mit den Zustandsfarben, dem Regen-Blau, dem Bewegungs-Orange oder dem Klingel-Violett verwechselt werden. Sie stehen nur für die Art eines Flugs, nie für gut/schlecht.

| Token | Hell | Dunkel | Zweck |
|---|---|---|---|
| `--police` | #2F45B5 | #8796FF | Polizei (Indigo, nicht das Regen-Blau) |
| `--rescue` | #C4162F | #FF5C72 | Rettung (Karminrot; `--bad` bleibt für Notfall/Fehler) |
| `--adac` | #FFC400 | #FFD43B | ADAC-Luftrettung, immer gefüllt mit dunkler Schrift |
| `--military` | #5F7A1F | #A8C657 | Militär (Oliv, nicht das Grün von `--good`) |
| `--cargo` | #8A5A2B | #D29A62 | Fracht (DHL, UPS, Post …), Braun, nicht das Orange für Bewegung |
| `--drone` | #B0308F | #F07AD6 | Drohne (Magenta, nicht das Violett der Klingel) |

`--accent` (Gelb) markiert in der Flug-Karte das ausgewählte bzw. nächste Flugzeug nur als **Ring**, nie als Füllung – so bleibt es von ADAC-Gelb unterscheidbar. Notfall-Squawk nutzt `--bad` und blinkt. „Tief über uns“ und „Kommt auf uns zu“ nutzen `--warn` und lassen den Kopf aufleuchten.

Quelle: `ha-flights-card/docs/design-system.md`.
