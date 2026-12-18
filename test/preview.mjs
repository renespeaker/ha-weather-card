// Vorschau-Bilder mit ausgedachten Beispieldaten: node test/preview.mjs  → docs/vorschau*.png
// Standort, Orte, Fluss, Radar, Blitze und Werte sind erfunden; alle Abrufe ins Netz werden hier beantwortet.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const card = readFileSync('dist/ha-weather-card.js', 'utf8');
const NOW = new Date('2026-12-17T17:45:00+01:00');
const HOME = { lat: 51.0, lon: 10.0 };
const HOUR = 3600000;
const PLACES = [
  { name: 'Musterstadt', lat: 51.06, lon: 10.12 },
  { name: 'Neudorf', lat: 51.09, lon: 9.93 },
  { name: 'Altstadt', lat: 50.95, lon: 10.12 },
  { name: 'Bergheim', lat: 51.22, lon: 10.05 },
  { name: 'Talhausen', lat: 50.86, lon: 9.86 },
  { name: 'Lindenau', lat: 51.0, lon: 10.36 },
  { name: 'Waldbach', lat: 50.98, lon: 9.7 },
];
const RIVER = [[50.7, 10.2], [50.82, 10.12], [50.93, 10.04], [51.0, 9.99], [51.08, 9.96], [51.18, 9.9], [51.3, 9.86]];

// ---------- Home-Assistant-Daten ----------
function makeHass({ dark = false, warn = false, storm = null } = {}) {
  const iso = (ms) => new Date(ms).toISOString();
  const t0 = NOW.getTime();
  const states = {
    'weather.forecast_home': { entity_id: 'weather.forecast_home', state: 'rainy', attributes: { temperature: 5.6, apparent_temperature: 3.1, dew_point: 3.9, humidity: 88, pressure: 1008, wind_speed: 26, wind_gust_speed: 48, wind_bearing: 250, cloud_coverage: 92, uv_index: 1, visibility: 9, temperature_unit: '°C', wind_speed_unit: 'km/h', pressure_unit: 'hPa', friendly_name: 'Wetter' } },
    'sun.sun': { entity_id: 'sun.sun', state: 'below_horizon', attributes: { next_rising: '2026-12-18T08:22:00+01:00', next_setting: '2026-12-18T16:28:00+01:00' } },
    'sensor.moon_phase': { entity_id: 'sensor.moon_phase', state: 'waxing_gibbous', attributes: {} },
    'sensor.regen': { entity_id: 'sensor.regen', state: '1.2', attributes: { unit_of_measurement: 'mm/h', state_class: 'measurement' } },
  };
  if (warn) {
    states['sensor.dwd_warnungen_aktuell'] = { entity_id: 'sensor.dwd_warnungen_aktuell', state: '1', attributes: { warning_count: 1, warning_1_name: 'STURMBÖEN', warning_1_headline: 'Amtliche WARNUNG vor STURMBÖEN', warning_1_level: 2, warning_1_start: iso(t0 - 2 * HOUR), warning_1_end: '2026-12-17T13:44:00+01:00', warning_1_color: '#ff9900' } };
    states['sensor.dwd_warnungen_aktuell'].attributes.warning_1_end = iso(t0 + 20 * HOUR);
  }
  if (storm) {
    // Gewitterzelle: Blitze in einem Band, jüngere näher an storm.to
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < storm.n; i++) {
      const age = rnd() * 30;
      const f = 1 - age / 30;
      const lat = storm.from[0] + (storm.to[0] - storm.from[0]) * f + (rnd() - 0.5) * 0.04;
      const lon = storm.from[1] + (storm.to[1] - storm.from[1]) * f + (rnd() - 0.5) * 0.06;
      const id = `geo_location.lightning_strike_${i}`;
      states[id] = { entity_id: id, state: '0', attributes: { source: 'blitzortung', latitude: lat, longitude: lon, publication_date: iso(t0 - age * 60000) } };
    }
  }
  const conds = ['rainy', 'rainy', 'rainy', 'rainy', 'cloudy', 'cloudy', 'partlycloudy', 'clear-night', 'clear-night', 'clear-night', 'partlycloudy', 'clear-night', 'clear-night', 'clear-night'];
  const temps = [8, 7, 7, 6, 6, 6, 5, 5, 4, 4, 4, 4, 4, 3];
  const rain = [0.4, 0.6, 1.1, 0.3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const prob = [90, 85, 80, 60, 30, 20, 10, 5, 5, 5, 0, 0, 0, 0];
  const start = new Date(NOW);
  start.setMinutes(0, 0, 0);
  const hourly = temps.map((t, i) => ({ datetime: iso(start.getTime() + i * HOUR), temperature: t, condition: conds[i], precipitation: rain[i], precipitation_probability: prob[i], wind_speed: 23 + Math.round(6 * Math.sin(i / 2)), wind_bearing: 250 }));
  const day = (d, cond, lo, hi, mm, p) => ({ datetime: iso(new Date(2026, 11, 17 + d, 12).getTime()), condition: cond, templow: lo, temperature: hi, precipitation: mm, precipitation_probability: p });
  const daily = [day(0, 'rainy', 2, 8, 3.2, 90), day(1, 'partlycloudy', 1, 6, 0, 10), day(2, 'rainy', -1, 3, 1.4, 60), day(3, 'sunny', -3, 5, 0, 0), day(4, 'cloudy', 3, 9, 0.2, 20)];
  const rainDays = [0, 1.5, 0, 13, 3.0, 0, 4.8];
  const statsFor = (id, msg) => {
    const out = [];
    const s = new Date(msg.start_time).getTime();
    for (let t = s; t < t0; t += HOUR) {
      if (id === 'sensor.regen') {
        const d = new Date(t);
        const k = 6 - Math.floor((new Date(NOW).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
        out.push({ start: t, end: t + HOUR, mean: (rainDays[k] || 0) / 24 + (d.getHours() === 99 ? 0 : 0) });
      } else out.push({ start: t, end: t + HOUR, mean: 1011.6 - (3.6 * (t - s)) / (t0 - s) });
    }
    return out;
  };
  return {
    states,
    entities: {},
    config: { latitude: HOME.lat, longitude: HOME.lon, unit_system: { temperature: '°C' } },
    themes: { darkMode: dark },
    language: 'de',
    callWS: async (msg) => (msg.type === 'recorder/statistics_during_period' ? Object.fromEntries(msg.statistic_ids.map((id) => [id, statsFor(id, msg)])) : null),
    connection: { subscribeMessage: async (cb, msg) => { setTimeout(() => cb({ forecast: msg.forecast_type === 'hourly' ? hourly : daily }), 10); return () => {}; } },
  };
}

// ---------- Antworten für die Abrufe ins Netz ----------
function radarJson(url) {
  const u = new URL(url);
  const from = new Date(u.searchParams.get('date')).getTime();
  const to = new Date(u.searchParams.get('last_date')).getTime();
  const N = 80;
  const radar = [];
  for (let t = from; t <= to; t += 300000) {
    const m = (t - NOW.getTime()) / 60000; // Minuten ab jetzt
    const cx = 32 + m * 0.12; // Front zieht nach Osten
    const grid = [];
    for (let y = 0; y < N; y++) {
      const row = [];
      for (let x = 0; x < N; x++) {
        const a = Math.exp(-(((x - cx) / 16) ** 2) - (((y - 42) / 13) ** 2)) * 30;
        const b = Math.exp(-(((x - cx - 30) / 5) ** 2) - (((y - 18) / 5) ** 2)) * 14;
        const v = Math.max(0, a + b - 3 - Math.max(0, m) * 0.12);
        row.push(Math.round(v));
      }
      grid.push(row);
    }
    radar.push({ timestamp: new Date(t).toISOString(), precipitation_5: grid });
  }
  return { radar, latlon_position: { x: 39.5, y: 39.5 } };
}
function omJson(url) {
  const start = Math.floor(NOW.getTime() / HOUR) * HOUR - HOUR;
  const time = Array.from({ length: 27 }, (_, i) => (start + i * HOUR) / 1000);
  if (url.includes('air-quality')) {
    const hourly = { time, alder_pollen: time.map((_, i) => (i > 6 ? 40 : 12)), birch_pollen: time.map(() => 2), grass_pollen: time.map(() => 0) };
    return { current: { european_aqi: 27, pm2_5: 8, pm10: 14, alder_pollen: 18, birch_pollen: 3, grass_pollen: 0 }, hourly };
  }
  return { hourly: { time, temperature_2m: time.map((_, i) => 8 - i * 0.3), precipitation: time.map((_, i) => (i < 5 ? 0.5 : 0)), precipitation_probability: [90, 90, 85, 80, 60, 30, 20, 10, 5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], wind_speed_10m: time.map((_, i) => 23 + Math.round(6 * Math.sin(i / 2))), wind_gusts_10m: time.map((_, i) => 43 + Math.round(10 * Math.sin(i / 2))), wind_direction_10m: time.map((_, i) => 240 + i * 3), uv_index: time.map(() => 0) } };
}
const WO = `<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;display:grid;place-items:center;background:#cfe3c9;font:14px system-ui;color:#3d5a3a">Platzhalter für das WetterOnline-Radar</body>`;

const shots = [
  ['docs/vorschau.png', { dark: false }, { radar_source: 'dwd' }],
  ['docs/vorschau-dunkel.png', { dark: true }, { radar_source: 'wetteronline' }],
  ['docs/vorschau-wind.png', { warn: true }, { radar_source: 'dwd' }, 'Wind'],
  ['docs/vorschau-gewitter.png', { storm: { n: 50, from: [51.22, 9.72], to: [51.16, 9.82] } }, { radar_source: 'dwd', lightning_km: 15 }],
  ['docs/vorschau-blitze.png', { storm: { n: 140, from: [50.93, 9.92], to: [51.02, 10.18] } }, { radar_source: 'dwd' }],
];
const browser = await chromium.launch();
for (const [file, opts, cfg, click] of shots) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1024 }, deviceScaleFactor: Number(process.env.DSF || 1), timezoneId: 'Europe/Berlin', locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('console', (m) => m.type() === 'error' && console.log('Browser:', m.text()));
  page.on('pageerror', (e) => console.log('Seitenfehler:', e.message));
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.includes('brightsky')) return route.fulfill({ json: radarJson(url) });
    if (url.includes('open-meteo')) return route.fulfill({ json: omJson(url) });
    if (url.includes('wo-cloud') || url.includes('wetteronline')) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: WO });
    if (url.startsWith('http')) return route.fulfill({ status: 404, body: '' });
    return route.continue();
  });
  const lib = `const NOW = new Date("${NOW.toISOString()}"); const HOUR = ${HOUR}; const HOME = ${JSON.stringify(HOME)}; ${makeHass.toString()}`;
  const conf = { entity: 'weather.forecast_home', theme: opts.dark ? 'dark' : 'light', height: '1024px', rain_sensor: 'sensor.regen', home_label: 'Zuhause', auto_places: false, places: PLACES, lines: [{ points: RIVER }], ...cfg };
  await page.goto('http://preview.local/');
  await page.setContent(`<html><head><meta charset="utf-8"></head><body style="margin:0"><div id="w" style="width:1280px;height:1024px"></div>
    <script>localStorage.clear();</script><script>${card}</script><script>${lib}
    const el = document.createElement('ha-weather-card');
    el.setConfig(${JSON.stringify(conf)});
    document.getElementById('w').appendChild(el);
    el.hass = makeHass(${JSON.stringify(opts)});
    </script></body></html>`);
  await page.waitForTimeout(1500);
  if (click) {
    await page.locator('ha-weather-card').getByRole('button', { name: click, exact: true }).click();
    await page.waitForTimeout(600);
  }
  await page.screenshot({ path: file });
  await ctx.close();
  console.log(file);
}
await browser.close();
