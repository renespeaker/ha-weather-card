/* ha-weather-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Rechenlogik der Wetterkarte, ohne Zugriff auf Browser oder Home Assistant.

const WET_MMH = 0.2; // ab dieser Intensität gilt ein 5-Minuten-Schritt als nass
const WET_HOURLY_MM = 0.1; // ab dieser Menge gilt eine Stunde als nass

const WET_CONDITIONS = ['rainy', 'pouring', 'snowy', 'snowy-rainy', 'hail', 'lightning-rainy'];

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => {
  const x = new Date(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
};

function fmtNum(v, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '–';
  return Number(v).toLocaleString('de-DE', {
    useGrouping: false,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function precipWord(condition) {
  if (condition === 'snowy') return 'Schnee';
  if (condition === 'snowy-rainy') return 'Schneeregen';
  return 'Regen';
}

function compass(bearing) {
  if (typeof bearing === 'string' && bearing.trim() !== '' && Number.isNaN(Number(bearing))) {
    return bearing;
  }
  const b = Number(bearing);
  if (bearing === null || bearing === undefined || bearing === '' || Number.isNaN(b)) return '';
  const names = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  return names[Math.round((((b % 360) + 360) % 360) / 45) % 8];
}

const round5 = (min) => Math.max(5, Math.round(min / 5) * 5);

function normHourly(hourly) {
  return (hourly || [])
    .map((h) => ({
      t: new Date(h.datetime).getTime(),
      mm: Number(h.precipitation) || 0,
      cond: h.condition,
      temp: h.temperature,
    }))
    .filter((h) => !Number.isNaN(h.t))
    .sort((a, b) => a.t - b.t);
}

function subline(now, hrs) {
  const hour = now.getHours();
  const end = new Date(now);
  let night = false;
  if (hour >= 15 || hour < 6) {
    night = true;
    if (hour >= 15) end.setDate(end.getDate() + 1);
    end.setHours(8, 0, 0, 0);
  } else {
    end.setHours(20, 0, 0, 0);
  }
  const temps = hrs
    .filter((h) => h.t + 3600000 > now.getTime() && h.t <= end.getTime())
    .map((h) => Number(h.temp))
    .filter((v) => !Number.isNaN(v));
  if (!temps.length) return '';
  return night
    ? `Tiefstwert heute Nacht ${fmtNum(Math.min(...temps))}°`
    : `Höchstwert heute ${fmtNum(Math.max(...temps))}°`;
}

// Leitet den Aussagesatz ab. nowcast: [{t (ms), mmh}] oder null, hourly: Vorhersage aus Home Assistant.
function summarize({ now, nowcast, hourly, conditionNow }) {
  const t0 = now.getTime();
  const hrs = normHourly(hourly);
  const future = (nowcast || [])
    .filter((p) => p.t >= t0 - 5 * 60000)
    .sort((a, b) => a.t - b.t);
  const hasNowcast = future.length >= 3;
  const current = hrs.find((h) => h.t <= t0 && h.t + 3600000 > t0);
  const later = hrs.filter((h) => h.t > t0 && h.t <= t0 + 24 * 3600000);
  const sub = subline(now, hrs);

  let rainingNow;
  if (hasNowcast) rainingNow = future[0].mmh >= WET_MMH;
  else if (current) rainingNow = current.mm >= WET_HOURLY_MM || WET_CONDITIONS.includes(conditionNow);
  else rainingNow = WET_CONDITIONS.includes(conditionNow);

  const word = precipWord(current ? current.cond : conditionNow);

  if (rainingNow) {
    if (hasNowcast) {
      for (let i = 1; i < future.length; i++) {
        const dry = future[i].mmh < WET_MMH;
        const nextDry = i + 1 >= future.length ? false : future[i + 1].mmh < WET_MMH;
        if (dry && nextDry) {
          return { headline: `${word} noch ca. ${round5((future[i].t - t0) / 60000)} Minuten`, sub };
        }
      }
    }
    const horizon = hasNowcast ? future[future.length - 1].t : t0;
    const dryHour = later.find((h) => h.t + 3600000 > horizon && h.mm < WET_HOURLY_MM);
    if (dryHour) return { headline: `${word} bis ca. ${hhmm(dryHour.t)}, danach trocken`, sub };
    return { headline: `${word} hält an`, sub };
  }

  if (hasNowcast) {
    const wet = future.find((p) => p.mmh >= WET_MMH);
    if (wet) {
      const min = (wet.t - t0) / 60000;
      const w = precipWord(current ? current.cond : conditionNow);
      if (min <= 5) return { headline: `${w} setzt gleich ein`, sub };
      return { headline: `${w} in ca. ${round5(min)} Minuten`, sub };
    }
  }
  const horizon = hasNowcast ? future[future.length - 1].t : t0;
  const wetHour = later.find((h) => h.t + 3600000 > horizon && h.mm >= WET_HOURLY_MM);
  if (wetHour) return { headline: `Trocken bis ca. ${hhmm(wetHour.t)}`, sub };
  return { headline: now.getHours() < 15 ? 'Heute trocken' : 'Trocken bis morgen', sub };
}

// DWD-Radarraster: polarstereografisch, 1 km je Bildpunkt. Liefert den Versatz eines Ortes
// zum Bezugspunkt in Bildpunkten (dx nach rechts, dy nach unten).
function gridOffsetKm(homeLat, homeLon, lat, lon) {
  const R = 6370.04;
  const rad = Math.PI / 180;
  const proj = (la, lo) => {
    const m = (1 + Math.sin(60 * rad)) / (1 + Math.sin(la * rad));
    return {
      x: R * m * Math.cos(la * rad) * Math.sin((lo - 10) * rad),
      y: -R * m * Math.cos(la * rad) * Math.cos((lo - 10) * rad),
    };
  };
  const h = proj(homeLat, homeLon);
  const p = proj(lat, lon);
  return { dx: p.x - h.x, dy: -(p.y - h.y) };
}

// Bright-Sky-Antwort in Zeitreihe am Bezugspunkt umrechnen (Mittel aus 3 x 3 Bildpunkten).
function homeSeries(frames, pos) {
  return (frames || []).map((f) => {
    const g = f.grid;
    const cy = Math.round(pos.y);
    const cx = Math.round(pos.x);
    let sum = 0;
    let n = 0;
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        if (g[y] && typeof g[y][x] === 'number') {
          sum += g[y][x];
          n++;
        }
      }
    }
    const v = n ? sum / n : 0;
    return { t: f.t, mmh: v * 0.01 * 12 };
  });
}

function parseRadar(json) {
  const frames = (json && json.radar ? json.radar : [])
    .filter((r) => Array.isArray(r.precipitation_5) && r.precipitation_5.length)
    .map((r) => ({ t: new Date(r.timestamp).getTime(), grid: r.precipitation_5 }))
    .filter((f) => !Number.isNaN(f.t))
    .sort((a, b) => a.t - b.t);
  if (!frames.length) return null;
  const h = frames[0].grid.length;
  const w = frames[0].grid[0].length;
  const lp = json.latlon_position;
  const pos = lp && typeof lp.x === 'number' ? { x: lp.x, y: lp.y } : { x: (w - 1) / 2, y: (h - 1) / 2 };
  return { frames, w, h, pos };
}

// Zwölf 5-Minuten-Balken ab jetzt.
function bars60(series, now) {
  const t0 = now.getTime();
  return (series || []).filter((p) => p.t > t0 - 5 * 60000).slice(0, 12);
}

function nearestIndex(frames, t) {
  let best = 0;
  let bd = Infinity;
  (frames || []).forEach((f, i) => {
    const d = Math.abs(f.t - t);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

// Farbe eines Radar-Bildpunkts nach Intensität in mm/h: [r, g, b, a]
function rainColor(mmh) {
  if (mmh < 0.1) return [0, 0, 0, 0];
  if (mmh < 0.5) return [133, 183, 235, 110];
  if (mmh < 1.5) return [85, 150, 225, 150];
  if (mmh < 4) return [40, 110, 205, 185];
  if (mmh < 10) return [20, 70, 165, 215];
  if (mmh < 25) return [110, 60, 180, 230];
  return [200, 50, 140, 240];
}

function sumStatsMeans(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  return rows.reduce((s, r) => s + (Number(r.mean) || 0), 0);
}

function next12Hours(hourly, now) {
  const t0 = now.getTime();
  return normHourly(hourly)
    .filter((h) => h.t + 3600000 > t0)
    .slice(0, 13);
}

// ---------- Zusätzliche Sensoren ----------

// Schlüssel der Karte → Endung der Sensoren, die die OpenWeatherMap-Integration anlegt.
const OWM_KEYS = {
  temperature: 'temperature',
  feels_like: 'feels_like_temperature',
  dew_point: 'dew_point',
  humidity: 'humidity',
  pressure: 'pressure',
  wind_speed: 'wind_speed',
  wind_gust: 'wind_gust',
  wind_bearing: 'wind_bearing',
  uv_index: 'uv_index',
  cloud_coverage: 'cloud_coverage',
  visibility: 'visibility',
  rain_sensor: 'rain',
};

// Sucht vorhandene Sensoren mit gegebenem Präfix, z. B. sensor.openweathermap_humidity.
function discoverSensors(states, prefix = 'sensor.openweathermap_') {
  const out = {};
  if (!states || !prefix) return out;
  for (const [key, suffix] of Object.entries(OWM_KEYS)) {
    const id = `${prefix}${suffix}`;
    if (states[id]) out[key] = id;
  }
  const warn = Object.keys(states)
    .filter((id) => id.startsWith('sensor.') && states[id].attributes && 'warning_count' in states[id].attributes)
    .sort((a, b) => Number(/current|aktuell/.test(b)) - Number(/current|aktuell/.test(a)));
  if (warn.length) out.warnings = warn[0];
  return out;
}

// Amtliche Warnungen aus der DWD-Integration (dwd_weather_warnings).
function warningInfo(state) {
  if (!state || !state.attributes) return null;
  const a = state.attributes;
  const count = Number(a.warning_count) || 0;
  const list = [];
  for (let i = 1; i <= count; i++) {
    const head = a[`warning_${i}_headline`] || a[`warning_${i}_name`];
    if (!head) continue;
    list.push({
      headline: String(head),
      level: Number(a[`warning_${i}_level`]) || Number(state.state) || 1,
      end: a[`warning_${i}_end`] || null,
    });
  }
  if (!list.length) return null;
  list.sort((x, y) => y.level - x.level);
  return { ...list[0], more: list.length - 1 };
}

const BFT = [
  [1, 'Windstill'], [6, 'Leiser Zug'], [12, 'Leichte Brise'], [20, 'Schwache Brise'], [29, 'Mäßige Brise'],
  [39, 'Frische Brise'], [50, 'Starker Wind'], [62, 'Steifer Wind'], [75, 'Stürmisch'], [89, 'Sturm'],
  [103, 'Schwerer Sturm'], [118, 'Orkanartig'], [Infinity, 'Orkan'],
];
function toKmh(v, unit) {
  const n = Number(v);
  if (v === null || v === undefined || Number.isNaN(n)) return null;
  if (unit === 'm/s') return n * 3.6;
  if (unit === 'mph') return n * 1.609;
  if (unit === 'kn') return n * 1.852;
  return n;
}
function beaufort(kmh) {
  if (kmh === null || kmh === undefined || Number.isNaN(Number(kmh))) return '';
  return BFT.find((b) => Number(kmh) < b[0])[1];
}

function uvLevel(uv) {
  const n = Number(uv);
  if (uv === null || uv === undefined || Number.isNaN(n)) return null;
  if (n < 3) return { name: 'niedrig', step: 0 };
  if (n < 6) return { name: 'mäßig', step: 1 };
  if (n < 8) return { name: 'hoch', step: 2 };
  if (n < 11) return { name: 'sehr hoch', step: 3 };
  return { name: 'extrem', step: 4 };
}

// Sonnenstand des heutigen (bzw. nach Sonnenuntergang des morgigen) Tages.
function sunWindow(now, nextRising, nextSetting) {
  const t = now.getTime();
  let rise = new Date(nextRising).getTime();
  const set = new Date(nextSetting).getTime();
  if (Number.isNaN(rise) || Number.isNaN(set)) return null;
  const day = set < rise; // Sonne steht am Himmel: nächster Untergang kommt vor nächstem Aufgang
  if (day) rise -= 86400000;
  const progress = day ? Math.max(0, Math.min(1, (t - rise) / (set - rise))) : null;
  return { rise, set, progress, length: set - rise, tomorrow: !day && new Date(rise).getDate() !== now.getDate() };
}

const statT = (r) => (typeof r.start === 'number' ? r.start : new Date(r.start).getTime());

// Stundenmittel (mm/h) zu Tagessummen der letzten n Tage, heute eingeschlossen.
function dailyBuckets(rows, now, n = 7) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    days.push({ day: d.getTime(), end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(), mm: 0 });
  }
  for (const r of rows) {
    const t = statT(r);
    const b = days.find((d) => t >= d.day && t < d.end);
    if (b) b.mm += Number(r.mean) || 0;
  }
  return days.map(({ day, mm }) => ({ day, mm }));
}

// Luftdrucktendenz aus Stundenmitteln: Änderung über die letzten 3 Stunden.
function pressureTrend(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const s = [...rows].sort((a, b) => statT(a) - statT(b));
  const last = s[s.length - 1];
  const ref = s.find((r) => statT(last) - statT(r) <= 3 * 3600000) || s[0];
  const d = (Number(last.mean) || 0) - (Number(ref.mean) || 0);
  if (statT(last) === statT(ref)) return null;
  const word = d >= 3 ? 'stark steigend' : d >= 1 ? 'steigend' : d <= -3 ? 'stark fallend' : d <= -1 ? 'fallend' : 'gleichbleibend';
  return { delta: d, word, dir: d >= 1 ? 1 : d <= -1 ? -1 : 0 };
}

// Farbe zu einer Temperatur, für Tagesbalken und Temperaturkurve.
const TSTOPS = [[-10, [76, 126, 243]], [0, [108, 182, 255]], [8, [95, 196, 170]], [16, [242, 181, 68]], [25, [240, 138, 60]], [35, [214, 69, 69]]];
function tempColor(t) {
  const v = Number(t);
  if (Number.isNaN(v)) return 'rgb(150,160,170)';
  if (v <= TSTOPS[0][0]) return `rgb(${TSTOPS[0][1].join(',')})`;
  for (let i = 1; i < TSTOPS.length; i++) {
    const [t1, c1] = TSTOPS[i];
    const [t0, c0] = TSTOPS[i - 1];
    if (v <= t1) {
      const k = (v - t0) / (t1 - t0);
      return `rgb(${c0.map((c, j) => Math.round(c + (c1[j] - c) * k)).join(',')})`;
    }
  }
  return `rgb(${TSTOPS[TSTOPS.length - 1][1].join(',')})`;
}

// ---------- Weitere Dienste: WetterOnline, Open-Meteo, Pollen, Mond ----------

// WetterOnline bietet keine Daten-Schnittstelle, aber ein einbettbares Radar.
function woRadarUrl(lat, lon) {
  return `https://radar.wo-cloud.com/mobile/wr/compact?wrx=${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}&wrm=`;
}

function openMeteoUrls(lat, lon) {
  const ll = `latitude=${Number(lat).toFixed(3)}&longitude=${Number(lon).toFixed(3)}`;
  return {
    forecast: `https://api.open-meteo.com/v1/forecast?${ll}&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index&forecast_hours=26&past_hours=1&timeformat=unixtime&wind_speed_unit=kmh`,
    air: `https://air-quality-api.open-meteo.com/v1/air-quality?${ll}&current=european_aqi,pm2_5,pm10,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen&hourly=alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen&forecast_days=3&timeformat=unixtime`,
  };
}

// Open-Meteo-Stundenwerte in Liste umbauen: [{t, temp, mm, prob, wind, gust, dir, uv}]
function parseOmHourly(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time)) return null;
  const v = (k, i) => (Array.isArray(h[k]) && typeof h[k][i] === 'number' ? h[k][i] : null);
  return h.time.map((s, i) => ({
    t: s * 1000, temp: v('temperature_2m', i), mm: v('precipitation', i), prob: v('precipitation_probability', i),
    wind: v('wind_speed_10m', i), gust: v('wind_gusts_10m', i), dir: v('wind_direction_10m', i), uv: v('uv_index', i),
  }));
}

const POLLEN = [
  { key: 'alder', name: 'Erle', limits: [1, 15, 90] },
  { key: 'birch', name: 'Birke', limits: [1, 15, 90] },
  { key: 'grass', name: 'Gräser', limits: [1, 20, 50] },
  { key: 'mugwort', name: 'Beifuß', limits: [1, 10, 50] },
  { key: 'ragweed', name: 'Ambrosia', limits: [1, 10, 50] },
];
const LEVELS = ['keine', 'gering', 'mittel', 'hoch'];

function pollenLevel(grains, limits) {
  const g = Number(grains);
  if (grains === null || grains === undefined || Number.isNaN(g)) return null;
  if (g < limits[0]) return 0;
  if (g < limits[1]) return 1;
  if (g < limits[2]) return 2;
  return 3;
}

// Pollen und Luftqualität aus Open-Meteo: je Art Stufe jetzt und Höchststufe morgen.
function parseAir(json, now) {
  if (!json) return null;
  const cur = json.current || {};
  const h = json.hourly || {};
  const t = Array.isArray(h.time) ? h.time.map((s) => s * 1000) : [];
  const tStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const tEnd = tStart + 86400000;
  const pollen = POLLEN.map((p) => {
    const arr = h[`${p.key}_pollen`] || [];
    const tomorrow = t.map((x, i) => (x >= tStart && x < tEnd ? arr[i] : null)).filter((x) => typeof x === 'number');
    return {
      name: p.name,
      now: pollenLevel(cur[`${p.key}_pollen`], p.limits),
      tomorrow: tomorrow.length ? pollenLevel(Math.max(...tomorrow), p.limits) : null,
    };
  }).filter((p) => p.now !== null || p.tomorrow !== null);
  const aqi = typeof cur.european_aqi === 'number' ? cur.european_aqi : null;
  return { pollen, aqi, pm25: cur.pm2_5 ?? null, pm10: cur.pm10 ?? null };
}

function aqiLevel(aqi) {
  if (aqi === null || aqi === undefined) return null;
  const bands = [[20, 'gut'], [40, 'ordentlich'], [60, 'mäßig'], [80, 'schlecht'], [100, 'sehr schlecht'], [Infinity, 'extrem schlecht']];
  const i = bands.findIndex((b) => aqi < b[0]);
  return { step: i, name: bands[i][1] };
}

// Sensoren der Integration „DWD Pollenflug“ (Werte 0 bis 3 in halben Schritten).
const DWD_POLLEN = { erle: 'Erle', hasel: 'Hasel', esche: 'Esche', birke: 'Birke', graeser: 'Gräser', roggen: 'Roggen', beifuss: 'Beifuß', ambrosia: 'Ambrosia' };
function dwdPollen(states, prefix = 'sensor.pollenflug_') {
  const out = [];
  for (const [id, s] of Object.entries(states || {})) {
    if (!id.startsWith(prefix)) continue;
    const word = id.slice(prefix.length).split('_')[0];
    if (!DWD_POLLEN[word]) continue;
    const v = Number(s.state);
    if (Number.isNaN(v)) continue;
    const tm = Number(s.attributes && (s.attributes.state_tomorrow ?? s.attributes.tomorrow));
    const lvl = (x) => (x <= 0 ? 0 : x <= 1 ? 1 : x <= 2 ? 2 : 3);
    out.push({ name: DWD_POLLEN[word], now: lvl(v), tomorrow: Number.isNaN(tm) ? null : lvl(tm) });
  }
  return out;
}

const MOON = {
  new_moon: 'Neumond', waxing_crescent: 'zunehmende Sichel', first_quarter: 'erstes Viertel', waxing_gibbous: 'zunehmender Mond',
  full_moon: 'Vollmond', waning_gibbous: 'abnehmender Mond', last_quarter: 'letztes Viertel', waning_crescent: 'abnehmende Sichel',
};
// Beleuchteter Anteil 0..1 und zu-/abnehmend, für das Mondsymbol.
function moonShape(phase) {
  const order = Object.keys(MOON);
  const i = order.indexOf(phase);
  if (i < 0) return null;
  return { lit: [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25][i], waxing: i > 0 && i < 4 };
}

// ---------- Orte, Alltagshinweise, Gewitter ----------

function distKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

function overpassUrl(lat, lon, km) {
  const q = `[out:json][timeout:20];node(around:${Math.round(km * 1000)},${Number(lat).toFixed(4)},${Number(lon).toFixed(4)})[place~"^(city|town)$"];out tags center;`;
  return `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`;
}

// Größere Orte um den Standort: Städte vor Kleinstädten, dann nach Einwohnern; zu nahe Orte fallen weg.
function pickPlaces(json, home, max = 8, minKm = 4) {
  const els = (json && json.elements) || [];
  const list = els
    .map((e) => ({
      name: (e.tags && (e.tags['name:de'] || e.tags.name)) || '',
      lat: e.lat ?? (e.center && e.center.lat),
      lon: e.lon ?? (e.center && e.center.lon),
      city: e.tags && e.tags.place === 'city',
      pop: Number(String((e.tags && e.tags.population) || '0').replace(/\D/g, '')) || 0,
    }))
    .filter((p) => p.name && typeof p.lat === 'number' && typeof p.lon === 'number')
    .sort((a, b) => Number(b.city) - Number(a.city) || b.pop - a.pop);
  const out = [];
  for (const p of list) {
    if (distKm(home.lat, home.lon, p.lat, p.lon) < minKm) continue;
    if (out.some((q) => distKm(q.lat, q.lon, p.lat, p.lon) < 8)) continue; // keine Beschriftungen übereinander
    out.push({ name: p.name, lat: p.lat, lon: p.lon });
    if (out.length >= max) break;
  }
  return out;
}

// Absolute Luftfeuchte in g/m³
function absHumidity(t, rh) {
  const T = Number(t);
  const RH = Number(rh);
  if ([t, rh].some((v) => v === null || v === undefined) || Number.isNaN(T) || Number.isNaN(RH)) return null;
  return (6.112 * Math.exp((17.67 * T) / (T + 243.5)) * RH * 2.1674) / (273.15 + T);
}

// Hinweise für den Alltag. hourly: Vorhersage aus Home Assistant.
function hints({ now, hourly, outTemp, outHum, inTemp, inHum, rainingNow }) {
  const out = [];
  const t0 = now.getTime();
  const hrs = (hourly || [])
    .map((h) => ({ t: new Date(h.datetime).getTime(), temp: Number(h.temperature), mm: Number(h.precipitation) || 0, prob: Number(h.precipitation_probability) }))
    .filter((h) => !Number.isNaN(h.t) && h.t + 3600000 > t0)
    .sort((a, b) => a.t - b.t);
  const hour = now.getHours();

  // Glätte und Frost bis morgen früh
  if (hour >= 14 || hour < 8) {
    const end = new Date(now);
    if (hour >= 14) end.setDate(end.getDate() + 1);
    end.setHours(9, 0, 0, 0);
    const win = hrs.filter((h) => h.t <= end.getTime() && !Number.isNaN(h.temp));
    if (win.length) {
      const min = Math.min(...win.map((h) => h.temp));
      const wet = win.some((h) => h.mm >= 0.1) || (outHum !== null && outHum >= 90);
      if (min <= 1 && wet) out.push({ kind: 'ice', tone: 'warn', text: `Glättegefahr bis morgen früh (bis ${Math.round(min)}°)` });
      else if (min <= 0) out.push({ kind: 'frost', tone: 'warn', text: `Frost heute Nacht, ${Math.round(min)}° – Auto freikratzen` });
    }
  }

  // Wäsche draußen trocknen
  if (hour >= 8 && hour < 16 && !rainingNow) {
    const next = hrs.slice(0, 4);
    const dry = next.length >= 3 && next.every((h) => h.mm < 0.1 && (Number.isNaN(h.prob) || h.prob < 30));
    const warm = next.length && Math.min(...next.map((h) => h.temp)) >= 8;
    if (dry && warm && (outHum === null || outHum < 80)) out.push({ kind: 'laundry', tone: 'good', text: 'Wäsche trocknet draußen' });
  }

  // Lüften: draußen absolut trockener als drinnen
  const aIn = absHumidity(inTemp, inHum);
  const aOut = absHumidity(outTemp, outHum);
  if (aIn !== null && aOut !== null && !rainingNow) {
    if (aOut <= aIn - 1.5) out.push({ kind: 'air', tone: 'good', text: `Gutes Lüftungswetter (drinnen ${Math.round(inHum)} %)` });
    else if (aOut > aIn + 0.5 && Number(inHum) >= 55) out.push({ kind: 'air', tone: 'muted', text: 'Lieber nicht lüften, draußen feuchter' });
  }
  return out;
}

// Blitze aus der Integration „Blitzortung“ (geo_location-Entitäten mit Koordinaten).
function lightning(states, now, home, maxMin = 60) {
  if (!states || !home) return null;
  const t0 = now.getTime();
  const strikes = [];
  for (const [id, s] of Object.entries(states)) {
    if (!id.startsWith('geo_location.')) continue;
    const a = s.attributes || {};
    const src = String(a.source || '').toLowerCase();
    if (src && !src.includes('blitzortung') && !id.includes('lightning')) continue;
    if (!src && !id.includes('lightning')) continue;
    const lat = Number(a.latitude);
    const lon = Number(a.longitude);
    if (Number.isNaN(lat) || Number.isNaN(lon)) continue;
    const t = new Date(a.publication_date || s.last_changed || s.last_updated).getTime();
    const age = Number.isNaN(t) ? 0 : (t0 - t) / 60000;
    if (age > maxMin) continue;
    strikes.push({ lat, lon, age, dist: distKm(home.lat, home.lon, lat, lon) });
  }
  if (!strikes.length) return null;
  const nearest = Math.min(...strikes.map((s) => s.dist));
  const recent = strikes.filter((s) => s.age <= 10);
  const older = strikes.filter((s) => s.age > 10 && s.age <= 30);
  const mean = (l) => l.reduce((x, s) => x + s.dist, 0) / l.length;
  let trend = 0;
  if (recent.length >= 2 && older.length >= 2) {
    const d = mean(recent) - mean(older);
    trend = d <= -3 ? -1 : d >= 3 ? 1 : 0;
  }
  return { strikes, nearest, count: strikes.length, recent: recent.length, trend };
}

// Blitz-Kachel: Kennzahlen zu den Blitzen im Umkreis (radiusKm) der letzten maxAge Minuten.
// strikes kommen aus lightning(); zurück kommt null, wenn im Umkreis nichts blitzt.
const DIRS8 = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
function dir8(dx, dy) {
  const deg = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  return DIRS8[Math.round(deg / 45) % 8];
}

function stormInfo(strikes, home, radiusKm = 30, maxAge = 30) {
  if (!Array.isArray(strikes) || !home) return null;
  const list = strikes.filter((s) => s.dist <= radiusKm && s.age <= maxAge).map((s) => {
    const o = gridOffsetKm(home.lat, home.lon, s.lat, s.lon);
    return { ...s, x: o.dx, y: -o.dy }; // y nach Norden positiv
  });
  if (!list.length) return null;
  const newest = Math.min(...list.map((s) => s.age));
  const pool = list.filter((s) => s.age <= Math.max(5, newest + 0.01));
  const near = pool.reduce((a, s) => (s.dist < a.dist ? s : a), pool[0]);
  const bins = Array.from({ length: Math.max(1, Math.round(maxAge)) }, () => 0);
  for (const s of list) bins[bins.length - 1 - Math.min(bins.length - 1, Math.max(0, Math.floor(s.age)))] += 1;
  const cnt15 = list.filter((s) => s.age <= 15).length;
  const prev15 = list.filter((s) => s.age > 15 && s.age <= 30).length;
  // Zug: Schwerpunkt der jüngsten gegen den der älteren Blitze
  const centre = (l) => ({ x: l.reduce((a, s) => a + s.x, 0) / l.length, y: l.reduce((a, s) => a + s.y, 0) / l.length, age: l.reduce((a, s) => a + s.age, 0) / l.length });
  const young = list.filter((s) => s.age <= 10);
  const old = list.filter((s) => s.age > 10);
  let move = null;
  if (young.length >= 3 && old.length >= 3) {
    const a = centre(young);
    const b = centre(old);
    const dt = (b.age - a.age) / 60;
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const kmh = dt > 0 ? Math.hypot(dx, dy) / dt : 0;
    if (kmh >= 5 && kmh <= 150) move = { dir: dir8(dx, dy), kmh, dx, dy, from: { x: a.x, y: a.y } };
  }
  return {
    strikes: list, count: list.length, cnt15, prev15, bins, newest,
    nearest: { dist: near.dist, age: near.age, dir: dir8(near.x, near.y) },
    move,
  };
}


const VERSION = '0.5.4';
const ARROWS = { N: '↑', NO: '↗', O: '→', SO: '↘', S: '↓', SW: '↙', W: '←', NW: '↖' };
const OM_REFRESH_MS = 30 * 60000;
const LVL_COLORS = ['var(--line)', '#8CCB6A', '#F2B544', '#E5533D'];
const AQI_COLORS = ['#3FB27F', '#8CCB6A', '#F2C744', '#F08A3C', '#D64545', '#9B4DCA'];
const DESIGN_W = 1280;
const DESIGN_H = 1024;
const RADAR_REFRESH_MS = 5 * 60000;
const RADAR_STALE_MS = 20 * 60000;
const STATS_REFRESH_MS = 30 * 60000;

const CONDITIONS = {
  'clear-night': 'Klar', cloudy: 'Bewölkt', exceptional: 'Ungewöhnlich', fog: 'Nebel', hail: 'Hagel',
  lightning: 'Gewitter', 'lightning-rainy': 'Gewitter mit Regen', partlycloudy: 'Teils bewölkt',
  pouring: 'Starkregen', rainy: 'Regen', snowy: 'Schnee', 'snowy-rainy': 'Schneeregen', sunny: 'Sonnig',
  windy: 'Windig', 'windy-variant': 'Windig',
};
const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WARN_COLORS = ['var(--accent)', 'var(--accent)', '#F08A3C', 'var(--bad)', '#9B4DCA'];
const UV_COLORS = ['#3FB27F', '#F2C744', '#F08A3C', '#D64545', '#9B4DCA'];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || Number.isNaN(n) ? null : n;
};

// ---------- Wettersymbole als eigene Grafik, farbig und in jedem Thema gleich ----------

const CLOUD = 'M18 50h30a11 11 0 0 0 1-22 15 15 0 0 0-29-3 12.5 12.5 0 0 0-2 25z';
const sunG = (cx, cy, r) => {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const p = (k) => [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k].map((v) => v.toFixed(1)).join(' ');
    return `M${p(1.45)}L${p(1.95)}`;
  }).join('');
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--sun)"/><path d="${rays}" stroke="var(--sun)" stroke-width="${(r / 3.4).toFixed(1)}" stroke-linecap="round"/>`;
};
const moonG = (cx, cy, r) =>
  `<path d="M${cx + r * 0.35} ${cy - r}a${r} ${r} 0 1 0 ${r * 0.65} ${r * 1.55}A${r * 0.85} ${r * 0.85} 0 0 1 ${cx + r * 0.35} ${cy - r}z" fill="var(--moon)"/>`;
const moonPhaseG = (lit, waxing, c = 18, r = 13) => {
  const base = `<circle cx="${c}" cy="${c}" r="${r}" fill="var(--inner)" stroke="var(--border)" stroke-width="1"/>`;
  if (lit <= 0) return base;
  if (lit >= 1) return `<circle cx="${c}" cy="${c}" r="${r}" fill="var(--moon)"/>`;
  const rx = (r * Math.abs(1 - 2 * lit)).toFixed(2);
  return `${base}<path d="M${c} ${c - r}A${r} ${r} 0 0 ${waxing ? 1 : 0} ${c} ${c + r}A${rx} ${r} 0 0 ${(lit > 0.5) === waxing ? 1 : 0} ${c} ${c - r}z" fill="var(--moon)"/>`;
};
const cloudG = (dark, dy = 0) => `<path d="${CLOUD}" transform="translate(0 ${dy})" fill="var(${dark ? '--cloud-dark' : '--cloud'})"/>`;
const drops = (n) => {
  const xs = n === 3 ? [22, 33, 44] : [18, 26, 34, 42, 50];
  return xs.map((x) => `<path d="M${x} 48l-3 9" stroke="var(--rain)" stroke-width="3.2" stroke-linecap="round"/>`).join('');
};
const flakes = (xs) => xs.map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 57 : 52}" r="2.8" fill="var(--snow)" stroke="var(--cloud-dark)" stroke-width=".8"/>`).join('');
const bolt = '<path d="M34 40l-7 12h6l-3 10 10-14h-6l4-8z" fill="var(--sun)"/>';

function wxIcon(cond, size = 48) {
  let g;
  switch (cond) {
    case 'sunny': g = sunG(32, 32, 12); break;
    case 'clear-night': g = moonG(30, 32, 16); break;
    case 'partlycloudy': g = `${sunG(24, 24, 9)}${cloudG(false, 6)}`; break;
    case 'cloudy': g = `<path d="${CLOUD}" transform="translate(8 -8) scale(.8)" fill="var(--cloud-dark)"/>${cloudG(false, 4)}`; break;
    case 'rainy': g = `${cloudG(true, -6)}${drops(3)}`; break;
    case 'pouring': g = `${cloudG(true, -6)}${drops(5)}`; break;
    case 'snowy': g = `${cloudG(false, -6)}${flakes([22, 33, 44])}`; break;
    case 'snowy-rainy': g = `${cloudG(true, -6)}<path d="M24 48l-3 9M44 48l-3 9" stroke="var(--rain)" stroke-width="3.2" stroke-linecap="round"/>${flakes([33])}`; break;
    case 'hail': g = `${cloudG(true, -6)}${[22, 33, 44].map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 56 : 52}" r="3" fill="var(--snow)" stroke="var(--rain)" stroke-width="1.4"/>`).join('')}`; break;
    case 'lightning': g = `${cloudG(true, -6)}${bolt}`; break;
    case 'lightning-rainy': g = `${cloudG(true, -6)}${bolt}<path d="M20 48l-3 9M47 48l-3 9" stroke="var(--rain)" stroke-width="3.2" stroke-linecap="round"/>`; break;
    case 'fog': g = `${cloudG(false, -8)}<path d="M14 48h36M20 55h30" stroke="var(--cloud-dark)" stroke-width="3.4" stroke-linecap="round"/>`; break;
    case 'windy':
    case 'windy-variant': g = '<path d="M8 26h30a7 7 0 1 0-7-7M8 36h40a7 7 0 1 1-7 7M8 46h22" fill="none" stroke="var(--cloud-dark)" stroke-width="4" stroke-linecap="round"/>'; break;
    case 'exceptional': g = '<path d="M32 10l24 42H8z" fill="var(--accent)"/><path d="M32 26v12M32 44v1" stroke="#0F1418" stroke-width="4" stroke-linecap="round"/>'; break;
    default: g = cloudG(false, 0);
  }
  return `<svg class="wx" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">${g}</svg>`;
}

// ---------- Aussehen: dieselben Farben, Schrift und Abstände wie ha-start2-card ----------

const STYLE = `
:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;font-family:Inter,Roboto,system-ui,sans-serif;background:var(--bg);
  --bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;
  --accent:#F2B544;--accent-soft:#FFF4D6;--accent-text:#8A5800;--on-accent:#0F1418;--link:#0B63C5;--good:#1E9E7A;--warn:#C98A00;--bad:#D64545;
  --rain:#3D8FE6;--rain-soft:rgba(61,143,230,.16);--temp:#E07B39;--sun:#F2B544;--moon:#B9C3CD;--cloud:#CBD3DB;--cloud-dark:#97A4B1;--snow:#FFFFFF;--map:#E6EBEF}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;
  --accent-soft:#3A2F12;--accent-text:#F2B544;--link:#6CB6FF;--good:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B;
  --rain:#6CB6FF;--rain-soft:rgba(108,182,255,.16);--temp:#FF9F5A;--moon:#E8EEF2;--cloud:#8896A3;--cloud-dark:#5E6B77;--snow:#E8EEF2;--map:#141B21}
*{box-sizing:border-box}
.stage{position:absolute;left:0;top:0;width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;padding:16px;display:grid;gap:12px;
  grid-template-columns:600px minmax(0,1fr);grid-template-rows:auto 112px minmax(0,1fr) 116px;
  background:var(--bg);color:var(--text);font-size:13px;line-height:1.3}
.card{background:var(--card);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0;overflow:hidden}
h2{margin:0;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hd{display:flex;align-items:baseline;justify-content:space-between;gap:12px;min-width:0}
.hd{align-items:center;min-height:28px}
.hd .mu{font-size:12px;white-space:nowrap}
.tabs{display:flex;gap:6px;flex:none}
button.tab{height:28px;padding:0 12px;border-radius:999px;font-weight:600;font-size:12px}
button.tab.on{border-color:var(--text);background:var(--text);color:var(--card)}
.mu{color:var(--muted)}
.num{font-weight:700;font-variant-numeric:tabular-nums}
.full{grid-column:1 / -1}
#warn{grid-row:1}#now{grid-row:2}.col{grid-row:3}#sts{grid-row:4}
/* Ohne Warnung keine leere Zeile samt Abstand über dem Kopf */
.stage:not(.haswarn){grid-template-rows:112px minmax(0,1fr) 116px}
.stage:not(.haswarn) #now{grid-row:1}.stage:not(.haswarn) .col{grid-row:2}.stage:not(.haswarn) #sts{grid-row:3}
.msg{flex:1;display:flex;align-items:center;justify-content:center;color:var(--muted);text-align:center}
.warn{display:flex;align-items:center;gap:12px;padding:10px 16px;border-radius:12px;color:#0F1418;font-weight:700;font-size:15px}
.warn .mu{color:inherit;opacity:.8;font-weight:500}
.warn svg{flex:none}
.hero{flex-direction:row;align-items:center;gap:16px;padding:10px 16px}
.hero .wx{flex:none}
.temp{font-size:58px;font-weight:700;letter-spacing:-2px;line-height:.95;font-variant-numeric:tabular-nums;white-space:nowrap}
.temp small{font-size:28px;letter-spacing:0;vertical-align:top;margin-left:2px}
.feel{font-size:13px;margin-top:4px;white-space:nowrap}
.vr{align-self:stretch;width:1px;background:var(--line);flex:none}
.head{flex:1;min-width:0}
.hl{font-size:24px;font-weight:700;line-height:1.15;letter-spacing:-.5px}
.sub{font-size:13px;margin-top:2px}
.chips{display:flex;gap:6px;margin-top:6px;flex-wrap:nowrap;overflow:hidden}
.chip{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;background:var(--inner);color:var(--muted)}
.chip.warn{background:var(--accent-soft);color:var(--accent-text)}
.chip.bad{background:var(--bad);color:#fff}
.chip.good{background:rgba(30,158,122,.14);color:var(--good)}
.today{flex:none;width:260px;align-self:stretch;background:var(--inner);border-radius:10px;padding:6px 12px;display:flex;flex-direction:column;justify-content:space-between}
.today .r{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:13px}
.today .big{font-size:16px}
.col{display:flex;flex-direction:column;gap:12px;min-height:0;min-width:0}
.rain60{height:140px;flex:none}
.days{height:262px;flex:none}
.pol{height:160px;flex:none}
.rrow{flex-direction:row;gap:14px}
.rleft{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
.r7{flex:none;width:262px;border-left:1px solid var(--line);padding-left:14px;display:flex;flex-direction:column;gap:4px}
.r7 svg{flex:1;min-height:0;width:100%}
.r7 text{font-family:inherit;font-size:11px;fill:var(--muted)}
.r7 .t{fill:var(--text);font-weight:700}
.haswarn{grid-template-rows:auto 104px minmax(0,1fr) 116px}.haswarn .temp{font-size:54px}.haswarn .hero>.wx{width:76px;height:76px}.haswarn .hl{font-size:22px}.haswarn .pol{height:140px}.haswarn .days{height:248px}.haswarn .rain60{height:124px}
.grow{flex:1}
svg.ch{display:block;width:100%;flex:1;min-height:0;overflow:visible}
svg.ch text{font-family:inherit;font-size:11px;fill:var(--muted)}
svg.ch .t{fill:var(--text);font-weight:700;font-size:13px}
svg.ch .p{fill:var(--rain);font-weight:700}
svg.ch.big text{font-size:13px}
.dl{display:grid;grid-template-columns:48px 32px 118px 32px minmax(0,1fr) 32px;align-items:center;gap:10px;font-size:14px;flex:1}
.dl .r{text-align:right}
.dl .pr{font-size:12px;white-space:nowrap}
.trk{height:8px;border-radius:4px;background:var(--inner);position:relative}
.trk i{position:absolute;top:0;bottom:0;border-radius:4px;min-width:8px}
.radar{gap:10px}
.rbox{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
.rsq{position:relative;width:100%;height:100%;border-radius:10px;overflow:hidden;background:var(--map)}
.rsq canvas,.rsq svg{position:absolute;inset:0;width:100%;height:100%}
.rsq canvas{object-fit:cover}
.rsq iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.src{position:absolute;right:8px;bottom:8px;padding:2px 8px;border-radius:999px;background:var(--card);font-size:11px;color:var(--muted)}
.rsq text{font-family:inherit;font-size:1.9px;fill:var(--text)}
.rsq .ring{font-size:1.5px;fill:var(--muted)}
.lg{position:absolute;left:8px;bottom:8px;display:flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:var(--card);font-size:11px;color:var(--muted)}
.lg i{width:14px;height:10px;border-radius:2px;display:inline-block}
.ctl{display:flex;align-items:center;gap:12px;font-size:12px;color:var(--muted);flex:none}
.ctl[hidden]{display:none}
.ctl b{color:var(--text);min-width:46px;text-align:center;font-size:14px}
button{font:inherit;cursor:pointer;color:var(--text);background:transparent;border:1px solid var(--border);border-radius:10px}
button.sq{width:46px;height:44px;display:flex;align-items:center;justify-content:center;flex:none}
button:active{opacity:.7}
input[type=range]{flex:1;min-width:0;accent-color:var(--rain);height:28px}
.tiles{display:grid;gap:12px;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
.tile{flex-direction:row;align-items:center;gap:10px;padding:12px 14px}
.tile .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.tile .v{font-size:24px;font-weight:700;line-height:1.05;white-space:nowrap;font-variant-numeric:tabular-nums}
.tile .v small{font-size:13px;font-weight:500;color:var(--muted);margin-left:3px}
.tile .s{font-size:13px;color:var(--muted);line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tile .gfx{flex:none}
.meter{height:6px;border-radius:3px;background:var(--inner);position:relative;overflow:hidden;margin-top:2px}
.meter i{position:absolute;left:0;top:0;bottom:0;border-radius:3px}
.seg{display:flex;gap:3px;margin-top:2px}
.seg i{flex:1;height:6px;border-radius:3px;opacity:.25}
.seg i.on{opacity:1}
ha-icon{--mdc-icon-size:34px;color:var(--muted)}
.pg{flex:1;min-height:0;display:flex;gap:12px}
.aqi{flex:none;width:150px;background:var(--inner);border-radius:10px;padding:8px 12px;display:flex;flex-direction:column;justify-content:center;gap:3px}
.aqi .v{font-size:24px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.aqi .v small{font-size:13px;font-weight:600;margin-left:4px}
.aqi .s{font-size:11px;color:var(--muted)}
.pl{flex:1;min-width:0;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px}
.pi{background:var(--inner);border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;justify-content:center;gap:5px;min-width:0}
.pi b{font-size:13px}
.pi .seg i{height:7px}
.pi .s{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
button.tab.st{border-color:var(--bad);color:var(--bad)}
button.tab.st.on{background:var(--bad);color:#fff}
button.tab.st::before{content:"";display:inline-block;width:7px;height:7px;border-radius:50%;background:currentColor;margin-right:6px;vertical-align:1px;animation:blink 1.2s infinite}
@keyframes blink{50%{opacity:.25}}
.stm{align-self:stretch;width:100%;display:flex;flex-direction:column;gap:8px;min-height:0}
.stm .mapw{flex:1;min-height:0;position:relative;border-radius:10px;overflow:hidden;background:var(--map)}
.stm .mapw canvas{position:absolute;inset:0;width:100%;height:100%;opacity:.35}
.stm .mapw svg{position:absolute;inset:0;width:100%;height:100%}
.stm .mapw text{font-family:inherit}
.stm .lg i{width:9px;height:9px;border-radius:50%;background:var(--bad)}
.stm .sts{flex:none;display:flex;gap:6px}
.stm .sx{flex:1 1 0;min-width:0;background:var(--inner);border-radius:8px;padding:5px 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stm .sx .k{display:block;font-size:11px;color:var(--muted)}
.stm .sx b{font-size:17px;font-variant-numeric:tabular-nums}
.stm .sx small{font-size:12px;color:var(--muted);margin-left:4px}
.stm .sx:first-child{flex-grow:1.6}
.stm .sx.hot{background:rgba(214,69,69,.12)}
.stm .sx.hot b{color:var(--bad)}
.stm .hist{flex:none;display:flex;align-items:flex-end;gap:2px;height:30px;border-bottom:1px solid var(--line)}
.stm .hist i{flex:1;background:var(--bad);border-radius:2px 2px 0 0;min-height:2px}
.stm .ax{flex:none;display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:-5px}
`;

const PLAY = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
const PAUSE = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';
const WARN_ICON = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l10 18H2z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 10v5M12 18v.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

// Glatte Kurve durch Punkte (Catmull-Rom als Bézier).
function smooth(pts) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

class HaWeatherCard extends HTMLElement {
  setConfig(config) {
    if (!config || !config.entity || !String(config.entity).startsWith('weather.')) {
      throw new Error('ha-weather-card: "entity" muss eine weather-Entität sein, z. B. weather.forecast_home');
    }
    if (config.sensors !== undefined && !Array.isArray(config.sensors)) throw new Error('ha-weather-card: "sensors" muss eine Liste sein');
    this._config = {
      theme: 'light',
      auto_sensors: true,
      sensor_prefix: 'sensor.openweathermap_',
      radar: true,
      radar_source: 'wetteronline',
      open_meteo: true,
      pollen: true,
      moon: 'sensor.moon_phase',
      auto_places: true,
      hints: true,
      lightning: true,
      lightning_km: 30,
      lightning_max_age: 30,
      radar_km: 80,
      radar_url: 'https://api.brightsky.dev/radar',
      places: [],
      lines: [],
      sensors: [],
      days: 5,
      tiles: 6,
      ...config,
    };
    this._ids = null;
    this._teardown();
    if (this._hass && this.isConnected) this._start();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (this.isConnected && !this._started) this._start();
    this._queue();
  }

  getCardSize() {
    return 12;
  }

  connectedCallback() {
    if (this._hass && this._config && !this._started) this._start();
  }

  disconnectedCallback() {
    this._teardown();
  }

  _start() {
    this._started = true;
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.style.height = String(this._config.height || 'calc(100vh - var(--header-height, 56px))');
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="stage">
      <div class="warn full" id="warn" hidden></div>
      <div class="card hero full" id="now"></div>
      <div class="col"><div class="card radar grow"><div class="hd"><h2 id="rttl">Radar</h2><div class="tabs" id="rtabs"></div></div><div class="rbox" id="rbox"></div>
        <div class="ctl" id="ctl" hidden><button class="sq" id="play" aria-label="Radar abspielen">${PLAY}</button><span id="t0"></span><input id="sl" type="range" min="0" max="0" step="1" aria-label="Zeitpunkt des Radarbilds"><span id="t1"></span><b id="tc"></b></div></div>
        <div class="card pol" id="pol" hidden></div></div>
      <div class="col"><div class="card rain60 rrow"><div class="rleft" id="min"></div><div class="r7" id="r7" hidden></div></div><div class="card grow" id="hrs"></div><div class="card days" id="dys"></div></div>
      <div class="tiles full" id="sts"></div>
    </div>`;
    // Die Kachel ist jetzt leer: Merker vom letzten Aufbau verwerfen, sonst bleibt sie beim Wiederkommen leer
    this._woKey = null;
    this._cv = null;
    this._showStorm = false;
    this._stormOn = false;
    const $ = (id) => this.shadowRoot.getElementById(id);
    this._el = { stage: this.shadowRoot.querySelector('.stage'), warn: $('warn'), now: $('now'), min: $('min'), rttl: $('rttl'), rtabs: $('rtabs'), r7: $('r7'), pol: $('pol'), rbox: $('rbox'), ctl: $('ctl'), play: $('play'), sl: $('sl'), t0: $('t0'), t1: $('t1'), tc: $('tc'), hrs: $('hrs'), dys: $('dys'), sts: $('sts') };
    this._legend = `<span class="lg">${[[0.3, 'leicht'], [2, 'mäßig'], [6, 'stark'], [30, 'heftig']]
      .map(([v, n]) => `<i style="width:12px;height:8px;border-radius:2px;display:inline-block;background:rgba(${rainColor(v).slice(0, 3).join(',')},.9)"></i>${n}`).join(' ')}</span>`;
    try {
      this._rsrc = localStorage.getItem('ha-weather-card.radar') || this._config.radar_source;
    } catch (e) {
      this._rsrc = this._config.radar_source;
    }
    if (!['wetteronline', 'dwd'].includes(this._rsrc)) this._rsrc = 'wetteronline';
    this._hmode = 'temp';
    this.shadowRoot.addEventListener('click', (ev) => {
      const b = ev.target.closest && ev.target.closest('button[data-tab]');
      if (!b) return;
      const [kind, val] = b.dataset.tab.split(':');
      if (kind === 'radar' && val === 'storm') {
        this._showStorm = true;
        clearTimeout(this._stormT);
        // ohne Gewitter nach zwei Minuten zurück aufs Regenradar
        this._stormT = setTimeout(() => { if (!this._stormOn) { this._showStorm = false; this._queue(true); } }, 120000);
        this._cv = null;
        this._woKey = null;
      } else if (kind === 'radar') {
        this._showStorm = false;
        this._rsrc = val;
        try { localStorage.setItem('ha-weather-card.radar', val); } catch (e) { /* egal */ }
        this._cv = null;
        this._woKey = null;
      } else {
        this._hmode = val;
        clearTimeout(this._hmodeT);
        if (val !== 'temp') this._hmodeT = setTimeout(() => { this._hmode = 'temp'; this._queue(true); }, 120000);
      }
      this._queue(true);
    });
    this._el.sl.addEventListener('input', () => {
      this._stopPlay();
      this._frame = Number(this._el.sl.value);
      this._pinned = Date.now();
      this._drawRadar();
    });
    this._el.play.addEventListener('click', () => (this._playing ? this._stopPlay(true) : this._startPlay()));

    this._hourly = null;
    this._daily = null;
    this._unsubs = [];
    this._subscribe('hourly', (f) => (this._hourly = f));
    this._subscribe('daily', (f) => (this._daily = f));

    this._timers = [setInterval(() => this._queue(), 60000)];
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
    if (this._config.radar) {
      this._loadRadar();
      this._timers.push(setInterval(() => this._loadRadar(), RADAR_REFRESH_MS));
    }
    this._loadPlaces();
    this._loadStats();
    this._timers.push(setInterval(() => this._loadStats(), STATS_REFRESH_MS));
    if (this._config.open_meteo) {
      this._loadOpenMeteo();
      this._timers.push(setInterval(() => this._loadOpenMeteo(), OM_REFRESH_MS));
    }
    this._fit();
    this._queue();
  }

  /** Die Entwurfsfläche 1280 × 1024 als Ganzes auf die verfügbare Größe skalieren und mittig setzen. */
  _fit() {
    const stage = this._el && this._el.stage;
    if (!stage) return;
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h) return;
    const k = Math.min(w / DESIGN_W, h / DESIGN_H);
    stage.style.transform = `translate(${Math.max(0, (w - DESIGN_W * k) / 2)}px, ${Math.max(0, (h - DESIGN_H * k) / 2)}px) scale(${k})`;
  }

  _teardown() {
    this._stopPlay();
    clearTimeout(this._stormT);
    if (this._ro) this._ro.disconnect();
    this._ro = null;
    (this._timers || []).forEach(clearInterval);
    this._timers = [];
    (this._unsubs || []).forEach((p) => Promise.resolve(p).then((u) => typeof u === 'function' && u()).catch(() => {}));
    this._unsubs = [];
    this._started = false;
    this._sig = null;
  }

  _subscribe(type, set) {
    try {
      const p = this._hass.connection.subscribeMessage(
        (ev) => {
          set(Array.isArray(ev && ev.forecast) ? ev.forecast : []);
          this._queue(true);
        },
        { type: 'weather/subscribe_forecast', forecast_type: type, entity_id: this._config.entity },
      );
      Promise.resolve(p).catch(() => {
        set([]);
        this._queue(true);
      });
      this._unsubs.push(p);
    } catch (e) {
      set([]);
    }
  }

  // Welche Entität liefert welchen Wert: erst die Angabe im YAML, dann gefundene Sensoren.
  _resolve() {
    const states = this._hass.states;
    const n = Object.keys(states).length;
    if (this._ids && this._idsN === n) return this._ids;
    const c = this._config;
    const found = c.auto_sensors === false ? {} : discoverSensors(states, c.sensor_prefix);
    const ids = { ...found };
    for (const k of ['temperature', 'feels_like', 'dew_point', 'humidity', 'pressure', 'wind_speed', 'wind_gust', 'wind_bearing', 'uv_index', 'cloud_coverage', 'visibility', 'rain_sensor', 'warnings']) {
      if (c[k] === false) delete ids[k];
      else if (typeof c[k] === 'string') ids[k] = c[k];
    }
    this._ids = ids;
    this._idsN = n;
    return ids;
  }

  async _stats(id, hours, types = ['mean']) {
    const end = new Date();
    const res = await this._hass.callWS({
      type: 'recorder/statistics_during_period',
      start_time: new Date(end.getTime() - hours * 3600000).toISOString(),
      end_time: end.toISOString(),
      statistic_ids: [id],
      period: 'hour',
      types,
    });
    return res && res[id];
  }

  async _loadStats() {
    if (!this._hass || !this._hass.callWS) return;
    const ids = this._resolve();
    const now = new Date();
    if (ids.rain_sensor) {
      try {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        this._rainDays = dailyBuckets(await this._stats(ids.rain_sensor, (now - start) / 3600000), now, 7);
      } catch (e) {
        this._rainDays = null;
      }
    }
    if (ids.pressure) {
      try {
        this._pTrend = pressureTrend(await this._stats(ids.pressure, 4));
      } catch (e) {
        this._pTrend = null;
      }
    }
    this._queue(true);
  }

  async _getJson(url) {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally {
      clearTimeout(to);
    }
  }

  async _loadOpenMeteo() {
    const home = this._home();
    if (!home) return;
    const u = openMeteoUrls(home.lat, home.lon);
    try {
      this._om = parseOmHourly(await this._getJson(u.forecast));
    } catch (e) {
      /* altes Ergebnis behalten */
    }
    if (this._config.pollen) {
      try {
        this._air = parseAir(await this._getJson(u.air), new Date());
      } catch (e) {
        /* altes Ergebnis behalten */
      }
    }
    this._queue(true);
  }

  _places() {
    const c = this._config;
    if (Array.isArray(c.places) && c.places.length) return c.places;
    return c.auto_places ? this._autoPlaces || [] : [];
  }

  async _loadPlaces() {
    const c = this._config;
    const home = this._home();
    if (!home || !c.auto_places || (Array.isArray(c.places) && c.places.length)) return;
    const km = Math.min(200, Math.max(20, Number(c.radar_km) || 80)) * 0.72;
    const key = `ha-weather-card.places:${home.lat.toFixed(2)},${home.lon.toFixed(2)},${Math.round(km)}`;
    try {
      const hit = JSON.parse(localStorage.getItem(key) || 'null');
      if (hit && Date.now() - hit.t < 30 * 86400000 && Array.isArray(hit.p)) {
        this._autoPlaces = hit.p;
        this._queue(true);
        return;
      }
    } catch (e) { /* kein Zwischenspeicher */ }
    try {
      const p = pickPlaces(await this._getJson(overpassUrl(home.lat, home.lon, km)), home, 8);
      this._autoPlaces = p;
      try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), p })); } catch (e) { /* egal */ }
      this._queue(true);
    } catch (e) {
      /* ohne Ortsnamen weiter */
    }
  }

  _lightning() {
    if (!this._config.lightning) return null;
    return lightning(this._hass.states, new Date(), this._home(), Math.max(60, this._maxAge()));
  }

  // leere Blitzkarte, wenn die Ansicht ohne Gewitter von Hand gewählt ist
  _calmStorm() {
    const km = Math.min(100, Math.max(5, Number(this._config.lightning_km) || 30));
    return { strikes: [], count: 0, cnt15: 0, prev15: 0, bins: Array.from({ length: this._maxAge() }, () => 0), nearest: null, move: null, km, trend: 0, calm: true };
  }

  _maxAge() {
    return Math.min(120, Math.max(5, Number(this._config.lightning_max_age) || 30));
  }

  // Blitze im Umkreis lightning_km; null, wenn dort in den letzten lightning_max_age Minuten nichts war
  _storm() {
    const l = this._lightning();
    if (!l) return null;
    const km = Math.min(100, Math.max(5, Number(this._config.lightning_km) || 30));
    const s = stormInfo(l.strikes, this._home(), km, this._maxAge());
    return s ? { ...s, km, trend: l.trend } : null;
  }

  // Open-Meteo-Wert zur Stunde t
  _omAt(t) {
    if (!Array.isArray(this._om)) return null;
    return this._om.find((h) => Math.abs(h.t - t) < 1800000) || null;
  }

  _home() {
    const lat = num(this._config.latitude) ?? num(this._hass.config && this._hass.config.latitude);
    const lon = num(this._config.longitude) ?? num(this._hass.config && this._hass.config.longitude);
    return lat === null || lon === null ? null : { lat, lon };
  }

  async _loadRadar() {
    const home = this._home();
    if (!home) return;
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 20000);
    try {
      const start = new Date(Math.floor((Date.now() - 60 * 60000) / 300000) * 300000);
      const end = new Date(Date.now() + 125 * 60000);
      const dist = Math.round(Math.min(200, Math.max(20, Number(this._config.radar_km) || 80)) * 500);
      const url = `${this._config.radar_url}?lat=${home.lat}&lon=${home.lon}&distance=${dist}&format=plain&date=${encodeURIComponent(start.toISOString())}&last_date=${encodeURIComponent(end.toISOString())}`;
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const parsed = parseRadar(await resp.json());
      if (!parsed) throw new Error('leer');
      this._radar = { ...parsed, fetched: Date.now(), series: homeSeries(parsed.frames, parsed.pos) };
      this._radarErr = null;
      if (!this._playing && !(this._pinned && Date.now() - this._pinned < 60000)) this._frame = null;
    } catch (e) {
      this._radarErr = String((e && e.message) || e);
    } finally {
      clearTimeout(to);
    }
    this._queue(true);
  }

  _nowcast() {
    const r = this._radar;
    if (!r || Date.now() - r.fetched > RADAR_STALE_MS) return null;
    return r.series;
  }

  _queue(force) {
    if (!this._started) return;
    if (force) this._sig = null;
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      this._render();
    });
  }

  _st(id) {
    return (id && this._hass.states[id]) || null;
  }

  // Zahlenwert: Sensor, sonst Attribut der Wetter-Entität.
  _val(key, attr) {
    const s = this._st(this._resolve()[key]);
    const v = s ? num(s.state) : null;
    if (v !== null) return v;
    const w = this._st(this._config.entity);
    return attr && w ? num(w.attributes[attr]) : null;
  }

  _unit(key, attrUnit, dflt) {
    const s = this._st(this._resolve()[key]);
    if (s && num(s.state) !== null && s.attributes.unit_of_measurement) return s.attributes.unit_of_measurement;
    const w = this._st(this._config.entity);
    return (w && attrUnit && w.attributes[attrUnit]) || dflt;
  }

  _render() {
    const h = this._hass;
    const c = this._config;
    if (!h || !this._el) return;
    const dark = c.theme === 'dark' || (c.theme === 'auto' && h.themes && h.themes.darkMode);
    this.setAttribute('data-theme', dark ? 'dark' : 'light');
    const ids = this._resolve();
    const w = h.states[c.entity];
    const tracked = [c.entity, 'sun.sun', ...Object.values(ids), ...c.sensors.map((s) => s && s.entity)];
    const sig = JSON.stringify([
      tracked.map((id) => { const s = h.states[id]; return s ? s.last_updated : null; }),
      Math.floor(Date.now() / 60000), this._hourly && this._hourly.length, this._daily && this._daily.length,
      this._radar && this._radar.fetched, this._radarErr, this._rainDays, this._pTrend, dark,
      this._om && this._om.length && this._om[0].t, this._air, this._rsrc, this._hmode, this._autoPlaces && this._autoPlaces.length, (() => { const l = this._lightning(); return l ? [l.count, Math.round(l.nearest)] : null; })(), this._st(this._config.indoor_humidity) && this._st(this._config.indoor_humidity).state, this._config.moon && h.states[this._config.moon] && h.states[this._config.moon].state,
    ]);
    if (sig === this._sig) return;
    this._sig = sig;

    if (!w) {
      this._el.now.innerHTML = `<div class="msg">Entität ${esc(c.entity)} nicht gefunden.</div>`;
      return;
    }
    const now = new Date();
    const nowcast = this._nowcast();
    this._renderWarning();
    this._renderNow(now, w, nowcast);
    this._renderMinutes(now, nowcast);
    this._renderHours(now);
    this._renderDays();
    this._renderTiles(now, w);
    this._renderPollen();
    this._renderRain7(now);
    this._renderRadar();
    this._fit();
  }

  _renderWarning() {
    const el = this._el.warn;
    const info = warningInfo(this._st(this._resolve().warnings));
    if (!info) {
      el.hidden = true;
      el.style.display = 'none';
      this._el.stage.classList.remove('haswarn');
      return;
    }
    el.hidden = false;
    el.style.display = '';
    this._el.stage.classList.add('haswarn');
    el.style.background = WARN_COLORS[Math.max(0, Math.min(4, info.level))];
    if (info.level >= 3) el.style.color = '#fff';
    else el.style.color = '';
    const end = info.end ? new Date(info.end) : null;
    const until = end && !Number.isNaN(end.getTime()) ? ` · bis ${DAYS[end.getDay()]} ${hhmm(end)}` : '';
    el.innerHTML = `${WARN_ICON}<span>${esc(info.headline)}</span><span class="mu">${until}${info.more ? ` · ${info.more} weitere` : ''}</span>`;
  }

  _today() {
    const d = (this._daily || [])[0];
    if (!d) return null;
    return new Date(d.datetime).toDateString() === new Date().toDateString() ? d : null;
  }

  _renderNow(now, w, nowcast) {
    const temp = this._val('temperature', 'temperature');
    const feels = this._val('feels_like', 'apparent_temperature');
    const sum = summarize({ now, nowcast, hourly: this._hourly, conditionNow: w.state });
    const cond = w.state === 'sunny' && this._st('sun.sun') && this._st('sun.sun').state === 'below_horizon' ? 'clear-night' : w.state;
    const t = this._today();
    const hrs = next12Hours(this._hourly, now);
    const rows = [];
    if (t && (num(t.temperature) !== null || num(t.templow) !== null)) {
      // gemessener Wert zählt mit, sonst steht „↑ 8°“ neben 9,5° draußen
      const hi = [num(t.temperature), temp].filter((v) => v !== null);
      const lo = [num(t.templow), temp].filter((v) => v !== null);
      const tHi = hi.length ? Math.max(...hi) : null;
      const tLo = lo.length ? Math.min(...lo) : null;
      rows.push(`<div class="r"><span class="mu">Heute</span><span class="num big"><span style="color:${tempColor(tHi)}">↑ ${fmtNum(tHi)}°</span> &nbsp;<span style="color:${tempColor(tLo)}">↓ ${fmtNum(tLo)}°</span></span></div>`);
    }
    const prob = hrs.slice(0, 6).map((x) => num((this._hourly || []).find((f) => new Date(f.datetime).getTime() === x.t)?.precipitation_probability)).filter((v) => v !== null);
    const mm6 = hrs.slice(0, 6).reduce((s, x) => s + x.mm, 0);
    if (hrs.length) rows.push(`<div class="r"><span class="mu">Regen 6 Std.</span><span class="num" style="color:${mm6 >= 0.1 ? 'var(--rain)' : 'inherit'}">${mm6 >= 0.05 ? `${fmtNum(mm6, 1)} mm` : 'trocken'}${prob.length ? ` · ${fmtNum(Math.max(...prob))} %` : ''}</span></div>`);
    const gust = this._val('wind_gust', 'wind_gust_speed');
    const wind = this._val('wind_speed', 'wind_speed');
    if (gust !== null || wind !== null) {
      const u = this._unit('wind_speed', 'wind_speed_unit', 'km/h');
      rows.push(`<div class="r"><span class="mu">${gust !== null ? 'Böen' : 'Wind'}</span><span class="num">${fmtNum(gust ?? wind)} ${esc(u)}</span></div>`);
    }
    this._el.now.innerHTML = `
      ${wxIcon(cond, 84)}
      <div><div class="temp">${temp === null ? '–' : fmtNum(temp, 1)}<small>°</small></div>
      <div class="feel mu">${[feels === null ? '' : `gefühlt ${fmtNum(feels)}°`, esc(CONDITIONS[w.state] || '')].filter(Boolean).join(' · ')}</div></div>
      <div class="vr"></div>
      <div class="head"><div class="hl">${esc(sum.headline)}</div><div class="sub mu">${esc(sum.sub)}</div>${this._hintChips(now, w, nowcast)}</div>
      ${rows.length ? `<div class="today">${rows.join('')}</div>` : ''}`;
  }

  _hintChips(now, w, nowcast) {
    const c = this._config;
    const list = [];
    const l = this._lightning();
    if (l) {
      // mit Blitz-Kachel dieselbe Entfernung wie dort (jüngste Blitze), sonst der nächste der letzten Stunde
      const st = this._storm();
      const d = st ? st.nearest.dist : l.nearest;
      const where = d < 1.5 ? 'direkt hier' : `${fmtNum(d)} km entfernt`;
      list.push({ tone: d < 15 ? 'bad' : 'warn', text: `Gewitter ${where}${l.trend < 0 ? ', zieht heran' : l.trend > 0 ? ', zieht ab' : ''}` });
    }
    if (c.hints) {
      const inSt = (id) => { const s = this._st(id); return s ? num(s.state) : null; };
      const bars = nowcast ? bars60(nowcast, now) : [];
      list.push(...hints({
        now, hourly: this._hourly,
        outTemp: this._val('temperature', 'temperature'), outHum: this._val('humidity', 'humidity'),
        inTemp: inSt(c.indoor_temperature), inHum: inSt(c.indoor_humidity),
        rainingNow: (bars[0] && bars[0].mmh >= WET_MMH) || ['rainy', 'pouring', 'snowy', 'snowy-rainy', 'hail', 'lightning-rainy'].includes(w.state),
      }));
    }
    if (!list.length) return '';
    const ICONS = { bad: 'M13 2L4 14h6l-2 8 9-12h-6z', warn: 'M12 3l10 18H2z', good: 'M5 12l5 5 9-10', muted: 'M12 8v5M12 16v.5' };
    return `<div class="chips">${list.slice(0, 3).map((h) => `<span class="chip ${h.tone}"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[h.tone] || ICONS.muted}" fill="${h.tone === 'good' || h.tone === 'muted' ? 'none' : 'currentColor'}" stroke="currentColor" stroke-width="${h.tone === 'good' ? 3 : 2}" stroke-linecap="round" stroke-linejoin="round"/></svg>${esc(h.text)}</span>`).join('')}</div>`;
  }

  _renderMinutes(now, nowcast) {
    const el = this._el.min;
    const bars = nowcast ? bars60(nowcast, now) : [];
    const W = Math.max(240, Math.round(el.clientWidth || 608));
    const H = Math.max(64, Math.round((el.clientHeight || 120) - 36));
    const base = H - 18;
    const sc = (v) => Math.min(1, Math.sqrt(Math.max(0, v) / 10)); // Wurzelskala bis 10 mm/h
    if (bars.length >= 6) {
      const wet = bars.some((b) => b.mmh >= WET_MMH);
      const peak = Math.max(...bars.map((b) => b.mmh));
      const guides = (H < 110 ? [[0.5, 'leicht'], [10, 'stark']] : [[0.5, 'leicht'], [2.5, 'mäßig'], [10, 'stark']]).map(([v, n]) => {
        const y = base - sc(v) * (base - 4);
        return `<line x1="0" x2="${W - 46}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-dasharray="3 4"/><text x="${W}" y="${(y + 4).toFixed(1)}" text-anchor="end">${n}</text>`;
      }).join('');
      const bw = (W - 50) / 12;
      const rects = bars.map((b, i) => {
        const bh = b.mmh >= 0.1 ? Math.max(4, sc(b.mmh) * (base - 4)) : 2;
        const fill = b.mmh >= 0.1 ? `rgb(${rainColor(Math.max(0.3, b.mmh)).slice(0, 3).join(',')})` : 'var(--line)';
        return `<rect x="${(i * bw + 2).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${fill}"/>`;
      }).join('');
      const ticks = [0, 3, 6, 9, 12].map((i) => {
        const x = Math.min(W - 50, i * bw);
        const label = i === 0 ? 'jetzt' : hhmm(now.getTime() + i * 5 * 60000);
        return `<text x="${x.toFixed(1)}" y="${H - 2}" text-anchor="${i === 0 ? 'start' : i === 12 ? 'end' : 'middle'}">${label}</text>`;
      }).join('');
      el.innerHTML = `<div class="hd"><h2>Regen 60 Min.</h2><span class="mu">${wet ? `bis ${fmtNum(peak, 1)} mm/h` : 'kein Regen'} · DWD</span></div>
        <svg class="ch big" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${guides}${rects}${ticks}</svg>`;
      return;
    }
    const hrs = next12Hours(this._hourly, now).slice(0, 3);
    if (!hrs.length) {
      el.innerHTML = '<h2>Regen nächste Stunden</h2><div class="msg">Keine Vorhersage verfügbar</div>';
      return;
    }
    const max = Math.max(1, ...hrs.map((x) => x.mm));
    const bw = W / 3;
    const rects = hrs.map((x, i) => {
      const bh = x.mm >= 0.05 ? Math.max(4, (x.mm / max) * (base - 4)) : 2;
      return `<rect x="${(i * bw + 6).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${(bw - 12).toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${x.mm >= 0.05 ? 'var(--rain)' : 'var(--line)'}"/>
        <text x="${(i * bw + bw / 2).toFixed(1)}" y="${H - 2}" text-anchor="middle">${hhmm(x.t)} · ${fmtNum(x.mm, 1)} mm</text>`;
    }).join('');
    el.innerHTML = `<div class="hd"><h2>Regen 3 Std.</h2><span class="mu">ohne Radar</span></div>
      <svg class="ch big" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${rects}</svg>`;
  }

  _isDay(t) {
    const s = this._st('sun.sun');
    if (!s || !s.attributes.next_rising || !s.attributes.next_setting) return true;
    const r = new Date(s.attributes.next_rising);
    const e = new Date(s.attributes.next_setting);
    const d = new Date(t);
    const m = d.getHours() * 60 + d.getMinutes() + 30;
    return m >= r.getHours() * 60 + r.getMinutes() && m <= e.getHours() * 60 + e.getMinutes();
  }

  _renderHours(now) {
    const el = this._el.hrs;
    const list = next12Hours(this._hourly, now).slice(0, 12);
    const modes = [['temp', 'Temperatur'], ['rain', 'Niederschlag'], ['wind', 'Wind']];
    const tabs = `<div class="tabs">${modes.map(([k, n]) => `<button class="tab${this._hmode === k ? ' on' : ''}" data-tab="hours:${k}">${n}</button>`).join('')}</div>`;
    if (list.length < 2) {
      el.innerHTML = `<div class="hd"><h2>Nächste 12 Stunden</h2></div><div class="msg">${this._hourly === null ? 'Vorhersage wird geladen' : 'Keine Vorhersage verfügbar'}</div>`;
      return;
    }
    const raw = this._hourly || [];
    const rawAt = (t) => raw.find((f) => new Date(f.datetime).getTime() === t) || {};
    const rows = list.map((p) => {
      const f = rawAt(p.t);
      const om = this._omAt(p.t) || {};
      return {
        ...p,
        prob: num(f.precipitation_probability) ?? om.prob ?? null,
        wind: num(f.wind_speed) ?? om.wind ?? null,
        gust: num(f.wind_gust_speed) ?? om.gust ?? null,
        dir: num(f.wind_bearing) ?? om.dir ?? null,
      };
    });
    const W = 608;
    const H = Math.max(140, (el.clientHeight || 300) - 50);
    const n = rows.length;
    const step = W / n;
    const cx = (i) => step * (i + 0.5);
    const base = H - 22;
    const top = 74;

    // Gemeinsamer Kopf jeder Stunde: Uhrzeit, Symbol, Nachtschatten
    const heads = rows.map((p, i) => {
      const x = cx(i);
      const night = !this._isDay(p.t);
      const bg = i === 0 ? `<rect x="${(x - step / 2 + 1).toFixed(1)}" y="0" width="${(step - 2).toFixed(1)}" height="${H}" rx="8" fill="var(--inner)"/>`
        : night ? `<rect x="${(x - step / 2).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H}" fill="var(--inner)" opacity=".45"/>` : '';
      const cond = p.cond === 'sunny' && night ? 'clear-night' : p.cond;
      return `${bg}<text x="${x.toFixed(1)}" y="15" text-anchor="middle" style="${i === 0 ? 'fill:var(--text);font-weight:700' : ''}">${i === 0 ? 'Jetzt' : `${new Date(p.t).getHours()} Uhr`}</text>
        <g transform="translate(${(x - 16).toFixed(1)} 22)">${wxIcon(cond, 32).replace('<svg class="wx"', '<svg')}</g>`;
    }).join('');
    const baseLine = `<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--line)"/>`;
    const dots = (pts, stroke) => pts.map((q) => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="3.2" fill="var(--card)" stroke="${stroke}" stroke-width="2"/>`).join('');
    let body = '';
    let info = '';

    if (this._hmode === 'rain') {
      const pmax = Math.max(2, ...rows.map((p) => p.mm));
      const bars = rows.map((p, i) => {
        const x = cx(i);
        const bh = p.mm >= 0.05 ? Math.max(4, (p.mm / pmax) * (base - top - 18)) : 2;
        return `<rect x="${(x - step * 0.32).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${(step * 0.64).toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${p.mm >= 0.05 ? 'var(--rain)' : 'var(--line)'}"/>
          ${p.mm >= 0.05 ? `<text class="t" x="${x.toFixed(1)}" y="${(base - bh - 5).toFixed(1)}" text-anchor="middle">${fmtNum(p.mm, 1)}</text>` : ''}
          ${p.prob === null ? '' : `<text class="${p.prob >= 30 ? 'p' : ''}" x="${x.toFixed(1)}" y="${H - 4}" text-anchor="middle">${fmtNum(p.prob)} %</text>`}`;
      }).join('');
      const pp = rows.map((p, i) => (p.prob === null ? null : [cx(i), base - (p.prob / 100) * (base - top)])).filter(Boolean);
      const probLine = pp.length > 1 ? `<path d="${smooth(pp)}" fill="none" stroke="var(--rain)" stroke-width="2" stroke-dasharray="4 4" opacity=".7"/>` : '';
      const total = rows.reduce((s, p) => s + p.mm, 0);
      info = `${total >= 0.05 ? `${fmtNum(total, 1)} mm` : 'trocken'} · Linie: Wahrscheinlichkeit`;
      body = `${bars}${baseLine}${probLine}`;
    } else if (this._hmode === 'wind') {
      const vals = rows.flatMap((p) => [p.wind, p.gust]).filter((v) => v !== null);
      if (!vals.length) {
        body = `<text x="${W / 2}" y="${H / 2 + 30}" text-anchor="middle">Keine Windvorhersage verfügbar</text>`;
      } else {
        const vmax = Math.max(20, ...vals) * 1.1;
        const yv = (v) => base - (v / vmax) * (base - top - 34);
        const wp = rows.map((p, i) => (p.wind === null ? null : [cx(i), yv(p.wind)])).filter(Boolean);
        const gp = rows.map((p, i) => (p.gust === null ? null : [cx(i), yv(p.gust)])).filter(Boolean);
        const gustArea = gp.length > 1 && wp.length === gp.length
          ? `<path d="${smooth(gp)}L${[...wp].reverse().map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('L')}Z" fill="var(--cloud)" opacity=".35"/>` : '';
        const arrows = rows.map((p, i) => (p.dir === null ? '' : `<g transform="translate(${cx(i).toFixed(1)} ${top + 8}) rotate(${(p.dir + 180) % 360})"><path d="M0 -10l5 7h-3.2v9h-3.6v-9h-3.2z" fill="var(--muted)"/></g>`)).join('');
        const labels = rows.map((p, i) => (p.wind === null ? '' : `<text class="t" x="${cx(i).toFixed(1)}" y="${(yv(p.wind) - 9).toFixed(1)}" text-anchor="middle">${fmtNum(p.wind)}</text>`)).join('');
        const gl = rows.map((p, i) => (p.gust === null ? '' : `<text x="${cx(i).toFixed(1)}" y="${H - 4}" text-anchor="middle" class="${p.gust >= 50 ? 'p' : ''}">${fmtNum(p.gust)}</text>`)).join('');
        const peak = Math.max(...rows.map((p) => p.gust ?? p.wind ?? 0));
        info = `km/h · unten: Böen bis ${fmtNum(peak)}`;
        body = `${gustArea}${baseLine}${gp.length > 1 ? `<path d="${smooth(gp)}" fill="none" stroke="var(--cloud-dark)" stroke-width="1.5" stroke-dasharray="3 3"/>` : ''}
          <path d="${smooth(wp)}" fill="none" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/>${dots(wp, 'var(--text)')}${arrows}${labels}${gl}`;
      }
    } else {
      const temps = rows.map((p) => num(p.temp));
      const valid = temps.filter((v) => v !== null);
      const tmin = Math.min(...valid);
      const tmax = Math.max(...valid);
      const wetAny = rows.some((p) => p.mm >= 0.05);
      const probAny = rows.some((p) => p.prob !== null && p.prob > 0);
      const barMax = wetAny ? Math.min(48, (H - 96) * 0.35) : 0;
      const tTop = top + 22;
      const tBot = base - barMax - (wetAny ? 18 : probAny ? 8 : 14);
      const y = (v) => (tmax === tmin ? (tTop + tBot) / 2 : tTop + ((tmax - v) / (tmax - tmin)) * (tBot - tTop));
      const pts = temps.map((v, i) => (v === null ? null : [cx(i), y(v)])).filter(Boolean);
      const line = smooth(pts);
      const area = `${line}L${pts[pts.length - 1][0].toFixed(1)} ${base}L${pts[0][0].toFixed(1)} ${base}Z`;
      const pmax = Math.max(2, ...rows.map((p) => p.mm));
      const bars = rows.map((p, i) => {
        const x = cx(i);
        const bh = p.mm >= 0.05 ? Math.max(3, (p.mm / pmax) * barMax) : 0;
        return `${bh ? `<rect x="${(x - step * 0.3).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${(step * 0.6).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="var(--rain)"/>` : ''}
          ${p.prob === null || !probAny ? '' : `<text class="${p.prob >= 30 ? 'p' : ''}" x="${x.toFixed(1)}" y="${H - 4}" text-anchor="middle">${fmtNum(p.prob)} %</text>`}`;
      }).join('');
      info = `Höchst ${fmtNum(tmax)}° · Tiefst ${fmtNum(tmin)}°`;
      body = `<defs><linearGradient id="tg" gradientUnits="userSpaceOnUse" x1="0" y1="${tTop}" x2="0" y2="${tBot}"><stop offset="0" stop-color="${tempColor(tmax)}"/><stop offset="1" stop-color="${tempColor(tmin)}"/></linearGradient>
        <linearGradient id="ta" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--temp)" stop-opacity=".22"/><stop offset="1" stop-color="var(--temp)" stop-opacity="0"/></linearGradient></defs>
        <path d="${area}" fill="url(#ta)"/>${bars}${baseLine}
        <path d="${line}" fill="none" stroke="url(#tg)" stroke-width="3.5" stroke-linecap="round"/>${dots(pts, 'url(#tg)')}
        ${temps.map((v, i) => (v === null ? '' : `<text class="t" x="${cx(i).toFixed(1)}" y="${(y(v) - 10).toFixed(1)}" text-anchor="middle">${fmtNum(v)}°</text>`)).join('')}`;
    }
    el.innerHTML = `<div class="hd"><h2>12 Stunden <span style="font-weight:500;text-transform:none;letter-spacing:0">· ${esc(info)}</span></h2>${tabs}</div>
      <svg class="ch" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Vorhersage der nächsten 12 Stunden">${heads}${body}</svg>`;
  }

  _renderRain7(now) {
    const el = this._el.r7;
    const d = this._rainDays;
    if (!Array.isArray(d) || !d.length) {
      el.hidden = true;
      el.style.display = 'none';
      return;
    }
    el.hidden = false;
    el.style.display = '';
    const tot = d.reduce((s, x) => s + x.mm, 0);
    const W = 248;
    const H = 84;
    const base = H - 16;
    const mx = Math.max(1, ...d.map((x) => x.mm));
    const bw = W / d.length;
    const today = now.toDateString();
    const bars = d.map((x, i) => {
      const cx = bw * (i + 0.5);
      const bh = x.mm >= 0.1 ? Math.max(4, (x.mm / mx) * (base - 18)) : 2;
      const isToday = new Date(x.day).toDateString() === today;
      return `<rect x="${(cx - bw * 0.3).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${x.mm >= 0.1 ? 'var(--rain)' : 'var(--line)'}"/>
        <text class="${x.mm >= 0.1 ? 't' : ''}" x="${cx.toFixed(1)}" y="${(base - bh - 4).toFixed(1)}" text-anchor="middle">${x.mm >= 0.1 ? fmtNum(x.mm, x.mm < 10 ? 1 : 0) : '0'}</text>
        <text x="${cx.toFixed(1)}" y="${H - 2}" text-anchor="middle" style="${isToday ? 'fill:var(--text);font-weight:700' : ''}">${isToday ? 'Heute' : DAYS[new Date(x.day).getDay()]}</text>`;
    }).join('');
    el.innerHTML = `<div class="hd"><h2>Regen 7 Tage</h2><span class="mu"><b style="color:var(--text)">${fmtNum(tot, tot < 10 ? 1 : 0)} mm</b></span></div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Regen der letzten 7 Tage">${bars}<line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--line)"/></svg>`;
  }

  _renderPollen() {
    const el = this._el.pol;
    const c = this._config;
    let list = c.pollen ? dwdPollen(this._hass.states) : [];
    let src = 'DWD';
    if (!list.length && this._air) {
      list = this._air.pollen;
      src = 'Open-Meteo';
    }
    const aqi = this._air && this._air.aqi;
    if (!c.pollen || (!list.length && aqi === null && !this._air)) {
      el.hidden = true;
      el.style.display = 'none';
      return;
    }
    el.hidden = false;
    el.style.display = '';
    const lv = aqiLevel(aqi);
    const aqiBox = lv ? `<div class="aqi"><h2>Luftqualität</h2><div class="v" style="color:${AQI_COLORS[lv.step]}">${fmtNum(aqi)}<small>${lv.name}</small></div>
      <div class="s">EU-Index${this._air.pm25 !== null ? ` · Feinstaub ${fmtNum(this._air.pm25)} µg/m³` : ''}</div></div>` : '';
    const active = list.filter((p) => (p.now || 0) > 0 || (p.tomorrow || 0) > 0);
    const shown = (active.length ? active : []).sort((a, b) => Math.max(b.now || 0, b.tomorrow || 0) - Math.max(a.now || 0, a.tomorrow || 0)).slice(0, 4);
    const items = shown.length
      ? shown.map((p) => `<div class="pi"><b>${esc(p.name)}</b>
          <div class="seg">${[1, 2, 3].map((k) => `<i class="${(p.now || 0) >= k ? 'on' : ''}" style="background:${LVL_COLORS[k]}"></i>`).join('')}</div>
          <div class="s">jetzt ${LEVELS[p.now ?? 0]}${p.tomorrow !== null ? ` · morgen ${LEVELS[p.tomorrow]}` : ''}</div></div>`).join('')
      : `<div class="pi"><b>Kein Pollenflug</b><div class="s">${list.length ? 'heute und morgen keine Belastung' : 'außerhalb der Saison keine Daten'}</div></div>`;
    el.innerHTML = `<div class="hd"><h2>Pollen und Luft</h2><span class="mu">Quelle ${list.length ? src : 'Open-Meteo'}${src === 'Open-Meteo' || aqi !== null ? ' · CAMS' : ''}</span></div>
      <div class="pg">${aqiBox}<div class="pl">${items}</div></div>`;
  }

  _renderDays() {
    const el = this._el.dys;
    const days = (this._daily || []).slice(0, Math.max(1, Math.min(7, Number(this._config.days) || 5)));
    if (!days.length) {
      el.innerHTML = `<h2>Nächste Tage</h2><div class="msg">${this._daily === null ? 'Vorhersage wird geladen' : 'Keine Vorhersage verfügbar'}</div>`;
      return;
    }
    const his = days.map((d) => num(d.temperature));
    const los = days.map((d) => num(d.templow));
    const all = [...his, ...los].filter((v) => v !== null);
    const lo = Math.min(...all);
    const span = Math.max(1, Math.max(...all) - lo);
    const today = new Date().toDateString();
    el.innerHTML = `<div class="hd"><h2>Nächste Tage</h2><span class="mu">Tiefst- und Höchstwert</span></div><div class="dl">${days.map((d, i) => {
      const a = los[i] ?? his[i];
      const b = his[i] ?? los[i];
      const mm = num(d.precipitation);
      const pp = num(d.precipitation_probability);
      const wet = (mm !== null && mm >= 0.1) || (pp !== null && pp >= 30);
      const pr = wet ? `<span class="pr" style="color:var(--rain);font-weight:700">${mm !== null ? `${fmtNum(mm, mm < 10 ? 1 : 0)} mm` : ''}${pp !== null ? `${mm !== null ? ' · ' : ''}${fmtNum(pp)} %` : ''}</span>` : `<span class="pr mu">${esc(CONDITIONS[d.condition] || 'trocken')}</span>`;
      const name = new Date(d.datetime).toDateString() === today ? 'Heute' : DAYS[new Date(d.datetime).getDay()];
      return `<span class="num">${name}</span>${wxIcon(d.condition, 32)}${pr}
        <span class="mu r num">${los[i] === null ? '' : `${fmtNum(los[i])}°`}</span>
        <div class="trk"><i style="left:${(((a - lo) / span) * 100).toFixed(1)}%;right:${(100 - ((b - lo) / span) * 100).toFixed(1)}%;background:linear-gradient(90deg,${tempColor(a)},${tempColor(b)})"></i></div>
        <span class="r num">${his[i] === null ? '–' : `${fmtNum(his[i])}°`}</span>`;
    }).join('')}</div>`;
  }

  _tile(label, value, unit, sub, gfx = '') {
    return `<div class="card tile"><div class="tx"><h2>${esc(label)}</h2><div class="v">${value}${unit ? `<small>${esc(unit)}</small>` : ''}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>${gfx ? `<div class="gfx">${gfx}</div>` : ''}</div>`;
  }

  _renderTiles(now) {
    const c = this._config;
    const ids = this._resolve();
    const tiles = [];

    // Wind mit Kompass
    const wind = this._val('wind_speed', 'wind_speed');
    if (wind !== null) {
      const u = this._unit('wind_speed', 'wind_speed_unit', 'km/h');
      const bStateId = ids.wind_bearing;
      const bear = (bStateId && this._st(bStateId) ? num(this._st(bStateId).state) : null) ?? this._val(null, 'wind_bearing');
      const gust = this._val('wind_gust', 'wind_gust_speed');
      const from = compass(bear);
      const arrow = bear === null ? '' : `<g transform="rotate(${(bear + 180) % 360} 30 30)"><path d="M30 12l7 16h-14z" fill="var(--text)"/><path d="M30 26v22" stroke="var(--text)" stroke-width="3" stroke-linecap="round"/></g>`;
      const gfx = `<svg width="52" height="52" viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="27" fill="var(--inner)"/><text x="30" y="11" text-anchor="middle" style="font-size:9px;font-weight:700;fill:var(--muted)">N</text>${arrow}</svg>`;
      tiles.push(this._tile('Wind', fmtNum(wind), u, `${from ? `aus ${from} · ` : ''}${beaufort(toKmh(wind, u))}${gust !== null ? ` · Böen ${fmtNum(gust)}` : ''}`, gfx));
    }

    // Luftfeuchte mit Taupunkt
    const hum = this._val('humidity', 'humidity');
    if (hum !== null) {
      const dew = this._val('dew_point', 'dew_point');
      tiles.push(`<div class="card tile"><div class="tx"><h2>Luftfeuchte</h2><div class="v">${fmtNum(hum)}<small>%</small></div>
        <div class="meter"><i style="width:${Math.max(0, Math.min(100, hum))}%;background:var(--rain)"></i></div>
        <div class="s">${dew !== null ? `Taupunkt ${fmtNum(dew)}°` : hum >= 85 ? 'sehr feucht' : hum <= 35 ? 'trocken' : 'angenehm'}</div></div></div>`);
    }

    // Luftdruck mit Tendenz
    const pr = this._val('pressure', 'pressure');
    if (pr !== null) {
      const t = this._pTrend;
      const rot = t ? (t.dir > 0 ? -45 : t.dir < 0 ? 45 : 0) * (Math.abs(t.delta) >= 3 ? 1.6 : 1) : null;
      const gfx = t ? `<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20" fill="var(--inner)"/><g transform="rotate(${rot} 22 22)"><path d="M10 22h20M24 15l7 7-7 7" fill="none" stroke="${t.dir < 0 ? 'var(--rain)' : t.dir > 0 ? 'var(--accent)' : 'var(--muted)'}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g></svg>` : '';
      tiles.push(this._tile('Luftdruck', fmtNum(pr), this._unit('pressure', 'pressure_unit', 'hPa'), t ? `${t.word} (${t.delta > 0 ? '+' : ''}${fmtNum(t.delta, 1)} in 3 Std.)` : '', gfx));
    }

    // Sonne mit Tagbogen
    const sun = this._st('sun.sun');
    const sw = sun && sun.attributes ? sunWindow(now, sun.attributes.next_rising, sun.attributes.next_setting) : null;
    if (sw) {
      const len = Math.round(sw.length / 60000);
      const p = sw.progress;
            const arc = `<svg width="100%" height="26" viewBox="0 0 160 26" preserveAspectRatio="none" aria-hidden="true"><path d="M4 24Q80 -16 156 24" fill="none" stroke="var(--line)" stroke-width="3" stroke-dasharray="2 5" stroke-linecap="round"/>
        ${p !== null ? (() => { const q = (t) => [(1 - t) ** 2 * 4 + 2 * (1 - t) * t * 80 + t * t * 156, (1 - t) ** 2 * 24 + 2 * (1 - t) * t * -16 + t * t * 24]; const [qx, qy] = q(p); const c1 = [(4 + (80 - 4) * p), (24 + (-16 - 24) * p)]; return `<path d="M4 24Q${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${qx.toFixed(1)} ${qy.toFixed(1)}" fill="none" stroke="var(--sun)" stroke-width="3" stroke-linecap="round"/><circle cx="${qx.toFixed(1)}" cy="${qy.toFixed(1)}" r="5" fill="var(--sun)"/>`; })() : ''}</svg>`;
      const ms = this._st(c.moon);
      const shape = ms ? moonShape(ms.state) : null;
      const moon = shape ? `<div class="gfx" style="text-align:center"><svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">${moonPhaseG(shape.lit, shape.waxing)}</svg></div>` : '';
      tiles.push(`<div class="card tile"><div class="tx"><h2>${sw.tomorrow ? 'Sonne morgen' : 'Sonne'}</h2><div class="v">${hhmm(sw.rise)}<small>–</small>${hhmm(sw.set)}</div>${arc}<div class="s">${Math.floor(len / 60)}:${String(len % 60).padStart(2, '0')} Std. Tageslicht${shape ? ` · ${MOON[ms.state]}` : ''}</div></div>${moon}</div>`);
    }

    // UV-Index
    const omNow = this._omAt(Math.floor(Date.now() / 3600000) * 3600000);
    const uv = this._val('uv_index', 'uv_index') ?? (omNow ? omNow.uv : null);
    const lvl = uvLevel(uv);
    if (lvl) {
      tiles.push(`<div class="card tile"><div class="tx"><h2>UV-Index</h2><div class="v">${fmtNum(uv, uv < 10 ? 0 : 0)}<small>${lvl.name}</small></div>
        <div class="seg">${UV_COLORS.map((col, i) => `<i class="${i === lvl.step ? 'on' : ''}" style="background:${col}"></i>`).join('')}</div>
        <div class="s">${lvl.step === 0 ? 'kein Schutz nötig' : lvl.step === 1 ? 'Sonnenschutz empfohlen' : 'Schutz erforderlich'}</div></div></div>`);
    }

    // Eigene Sensoren aus dem YAML
    for (const s of c.sensors) {
      const st = s && this._st(s.entity);
      if (!st) continue;
      const v = num(st.state);
      const name = s.name || st.attributes.friendly_name || s.entity;
      const unit = s.unit ?? st.attributes.unit_of_measurement ?? '';
      const icon = s.icon || st.attributes.icon;
      tiles.push(this._tile(name, v === null ? esc(st.state) : fmtNum(v, s.digits ?? (Math.abs(v) < 10 && v % 1 ? 1 : 0)), unit, s.note ? esc(s.note) : '', icon ? `<ha-icon icon="${esc(icon)}"></ha-icon>` : ''));
    }

    // Wolken und Sicht, wenn noch Platz ist
    const cl = this._val('cloud_coverage', 'cloud_coverage');
    if (cl !== null) {
      tiles.push(`<div class="card tile"><div class="tx"><h2>Bewölkung</h2><div class="v">${fmtNum(cl)}<small>%</small></div>
        <div class="meter"><i style="width:${Math.max(0, Math.min(100, cl))}%;background:var(--cloud-dark)"></i></div>
        <div class="s">${cl < 20 ? 'kaum Wolken' : cl < 60 ? 'aufgelockert' : cl < 90 ? 'überwiegend bewölkt' : 'bedeckt'}</div></div></div>`);
    }
    const vis = this._val('visibility', 'visibility');
    if (vis !== null) {
      const vu = this._unit('visibility', 'visibility_unit', 'km');
      const km = vu === 'm' ? vis / 1000 : vis;
      tiles.push(this._tile('Sicht', fmtNum(km, km < 10 ? 1 : 0), 'km', km < 1 ? 'Nebel' : km < 4 ? 'dunstig' : 'gute Sicht'));
    }

    const max = Math.max(1, Math.min(8, Number(c.tiles) || 6));
    this._el.sts.innerHTML = tiles.slice(0, max).join('');
  }

  _renderRadar() {
    const el = this._el;
    const r = this._radar;
    const home = this._home();
    // Blitz-Kachel: schaltet sich bei Blitzen im Umkreis selbst ein und nach dem letzten wieder aus
    const st = this._storm();
    if (st && !this._stormOn) this._showStorm = true;
    if (!st && this._stormOn) this._showStorm = false; // Gewitter vorbei: zurück aufs Regenradar
    this._stormOn = !!st;
    const storm = this._config.lightning && this._showStorm;
    el.rtabs.innerHTML = (this._config.radar ? [['wetteronline', 'WetterOnline'], ['dwd', 'DWD']] : [])
      .map(([k, n]) => `<button class="tab${!storm && this._rsrc === k ? ' on' : ''}" data-tab="radar:${k}">${n}</button>`).join('')
      + (this._config.lightning ? `<button class="tab${st ? ' st' : ''}${storm ? ' on' : ''}" data-tab="radar:storm">Blitze</button>` : '');
    el.rttl.style.color = storm && st ? 'var(--bad)' : '';
    if (storm) {
      el.ctl.hidden = true;
      this._woKey = null;
      this._cv = null;
      this._renderStorm(st || this._calmStorm());
      return;
    }
    if (!this._config.radar) {
      el.rttl.textContent = 'Radar';
      el.rbox.innerHTML = '<div class="msg">Radar ist ausgeschaltet</div>';
      el.ctl.hidden = true;
      return;
    }
    if (this._rsrc === 'wetteronline' && home) {
      el.rttl.textContent = 'Radar · WetterOnline';
      el.ctl.hidden = true;
      const url = this._config.wetteronline_url || woRadarUrl(home.lat, home.lon);
      if (this._woKey !== url) {
        el.rbox.innerHTML = `<div class="rsq wo"><iframe src="${esc(url)}" title="Regenradar von WetterOnline" loading="lazy" referrerpolicy="no-referrer"></iframe><span class="src">wetteronline.de</span></div>`;
        this._woKey = url;
        this._cv = null;
      }
      return;
    }
    this._woKey = null;
    if (!r) {
      el.rttl.textContent = 'Radar';
      el.rbox.innerHTML = `<div class="msg">${!this._home() ? 'Kein Standort hinterlegt' : this._radarErr ? 'Radar derzeit nicht erreichbar' : 'Radar wird geladen'}</div>`;
      el.ctl.hidden = true;
      this._cv = null;
      return;
    }
    if (!this._cv || this._cvKey !== `${r.w}x${r.h}` || this._ovKey !== this._overlayKey()) {
      el.rbox.innerHTML = `<div class="rsq"><canvas width="${r.w * 6}" height="${r.h * 6}"></canvas>${this._overlay(r)}${this._legend}<span class="src">DWD</span></div>`;
      this._cv = el.rbox.querySelector('canvas');
      this._cvKey = `${r.w}x${r.h}`;
      this._ovKey = this._overlayKey();
      this._off = document.createElement('canvas');
      this._off.width = r.w;
      this._off.height = r.h;
    }
    el.ctl.hidden = false;
    el.sl.max = String(r.frames.length - 1);
    el.t0.textContent = hhmm(r.frames[0].t);
    el.t1.textContent = hhmm(r.frames[r.frames.length - 1].t);
    if (this._pinned && Date.now() - this._pinned > 60000 && !this._playing) {
      this._pinned = null;
      this._frame = null;
    }
    this._drawRadar();
  }

  _overlayKey() {
    const home = this._home();
    const l = this._lightning();
    return JSON.stringify([home, this._places(), this._config.lines, this._radar && this._radar.w, l && l.strikes.map((x) => [x.lat, x.lon, Math.round(x.age / 5)])]);
  }

  _overlay(r) {
    const home = this._home();
    const hx = r.pos.x + 0.5;
    const hy = r.pos.y + 0.5;
    const xy = (lat, lon) => {
      const o = gridOffsetKm(home.lat, home.lon, Number(lat), Number(lon));
      return [hx + o.dx, hy + o.dy];
    };
    const ok = (p) => p && num(p.lat ?? p[0]) !== null && num(p.lon ?? p[1]) !== null;
    const rings = [10, 25, 50].filter((k) => k < Math.min(r.w, r.h) / 2).map((k) =>
      `<circle cx="${hx}" cy="${hy}" r="${k}" fill="none" stroke="var(--border)" stroke-width=".25" stroke-dasharray="1 1.2"/><text class="ring" x="${(hx + k * 0.71 + 0.6).toFixed(1)}" y="${(hy - k * 0.71 - 0.4).toFixed(1)}">${k} km</text>`).join('');
    const lines = (Array.isArray(this._config.lines) ? this._config.lines : []).map((ln) => {
      const pts = (Array.isArray(ln && ln.points) ? ln.points : []).filter(ok).map((p) => xy(p.lat ?? p[0], p.lon ?? p[1]).map((v) => v.toFixed(1)).join(','));
      return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--rain)" stroke-opacity=".5" stroke-width="${num(ln.width) ?? 0.9}" stroke-linejoin="round" stroke-linecap="round"/>` : '';
    }).join('');
    const places = this._places().filter(ok).map((p) => {
      const [x, y] = xy(p.lat, p.lon);
      if (x < 1 || y < 1 || x > r.w - 1 || y > r.h - 1) return '';
      const dh = Math.hypot(x - hx, y - hy);
      if (dh < 1.2) return '';
      // Ort westlich nah am Standort: Name nach links, sonst liegt der Standortpunkt darauf
      const right = x > r.w * 0.75 || (dh < 8 && x < hx);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r=".7" fill="var(--text)"/><text x="${(x + (right ? -1.4 : 1.4)).toFixed(1)}" y="${(y + 0.7).toFixed(1)}" text-anchor="${right ? 'end' : 'start'}" paint-order="stroke" stroke="var(--map)" stroke-width=".5">${esc(p.name)}</text>`;
    }).join('');
    const lt = this._lightning();
    const bolts = lt ? lt.strikes.map((b) => {
      const [x, y] = xy(b.lat, b.lon);
      if (x < 0 || y < 0 || x > r.w || y > r.h) return '';
      const op = Math.max(0.35, 1 - b.age / 60).toFixed(2);
      return `<path d="M${(x + 0.3).toFixed(1)} ${(y - 1.6).toFixed(1)}l-1.2 1.8h1l-0.5 1.4 1.6-2h-1l0.6-1.2z" fill="var(--bad)" stroke="var(--card)" stroke-width=".15" opacity="${op}"/>`;
    }).join('') : '';
    return `<svg viewBox="0 0 ${r.w} ${r.h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${rings}${lines}${places}${bolts}
      <text x="2" y="4" style="font-size:2.2px;font-weight:700;fill:var(--muted)">N ↑</text>
      <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="1.5" fill="var(--temp)" stroke="var(--card)" stroke-width=".6"/>
      ${this._config.home_label ? `<text x="${(hx + 2.2).toFixed(1)}" y="${(hy - 1.6).toFixed(1)}" style="font-weight:700" paint-order="stroke" stroke="var(--map)" stroke-width=".5">${esc(this._config.home_label)}</text>` : ''}</svg>`;
  }

  _drawRadar() {
    const r = this._radar;
    if (!r || !this._cv) return;
    const nowIdx = nearestIndex(r.frames, Date.now());
    const idx = Math.max(0, Math.min(r.frames.length - 1, this._frame ?? nowIdx));
    const f = r.frames[idx];
    this._paint(this._off, r, f);
    const ctx = this._cv.getContext('2d');
    ctx.clearRect(0, 0, this._cv.width, this._cv.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this._off, 0, 0, this._cv.width, this._cv.height);
    this._el.sl.value = String(idx);
    this._el.tc.textContent = hhmm(f.t);
    const stale = Date.now() - r.fetched > RADAR_STALE_MS;
    const kind = idx === nowIdx ? 'jetzt' : f.t > Date.now() ? 'Vorhersage' : 'Rückblick';
    this._el.rttl.textContent = `Radar DWD · ${hhmm(f.t)} · ${kind}${stale ? ` · Stand ${hhmm(r.fetched)}` : ''}`;
  }

  // Radarbild f als Pixel in die Leinwand off (r.w × r.h)
  _paint(off, r, f) {
    const octx = off.getContext('2d');
    const img = octx.createImageData(r.w, r.h);
    for (let y = 0; y < r.h; y++) {
      const row = f.grid[y] || [];
      for (let x = 0; x < r.w; x++) {
        const col = rainColor((Number(row[x]) || 0) * 0.12);
        const o = (y * r.w + x) * 4;
        img.data[o] = col[0];
        img.data[o + 1] = col[1];
        img.data[o + 2] = col[2];
        img.data[o + 3] = col[3];
      }
    }
    octx.putImageData(img, 0, 0);
  }

  _renderStorm(s) {
    const el = this._el;
    const now = new Date();
    el.rttl.textContent = `${s.calm ? 'Blitze' : 'Gewitter-Radar'} · Blitzortung · ${hhmm(now)}`;
    const R = s.km;
    const A = this._maxAge();
    const n = s.nearest;
    const ago = n && (n.age < 1 ? 'gerade eben' : `vor ${fmtNum(Math.round(n.age))} Min.`);
    const more = s.prev15 > 0 ? (s.cnt15 > s.prev15 * 1.2 ? '↑ mehr' : s.cnt15 < s.prev15 * 0.8 ? '↓ weniger' : 'gleich') : '';
    const trend = s.calm ? 'ruhig' : s.trend < 0 ? 'kommt näher' : s.trend > 0 ? 'zieht ab' : 'bleibt etwa';
    const op = (a) => (a < 5 ? 1 : a < 10 ? 0.65 : a < 20 ? 0.4 : 0.2);
    const ages = [[5, '0–5'], [10, '5–10'], [20, '10–20'], [A, `20–${A} Min.`]].filter(([a], i) => i === 3 || a < A);
    const mx = Math.max(1, ...s.bins);
    el.rbox.innerHTML = `<div class="stm">
      <div class="mapw"><canvas></canvas><svg aria-hidden="true"></svg>
        <span class="lg">${ages.map(([a, t]) => `<i style="opacity:${op(a - 0.1)}"></i>${t}`).join(' ')}</span>
        <span class="src">${s.calm ? `keine Blitze bis ${R} km` : `Umkreis ${R} km`}</span></div>
      <div class="hist">${s.bins.map((b) => `<i style="height:${b ? Math.max(8, (b / mx) * 100) : 0}%${b ? '' : ';background:var(--line)'}"></i>`).join('')}</div>
      <div class="ax"><span>Blitze pro Minute · ${hhmm(new Date(now.getTime() - A * 60000))}</span><span>jetzt</span></div>
      <div class="sts">
        ${n ? `<div class="sx hot"><span class="k">Nächster Blitz</span><b>${n.dist < 1.5 ? 'direkt hier' : `${fmtNum(n.dist)} km`}</b><small>${n.dir} · ${ago}</small></div>`
    : '<div class="sx"><span class="k">Nächster Blitz</span><b>keiner</b></div>'}
        <div class="sx"><span class="k">In 15 Min.</span><b>${s.cnt15}</b><small>${more}</small></div>
        <div class="sx"><span class="k">Zug</span><b>${s.move ? `${ARROWS[s.move.dir]} ${s.move.dir}` : '–'}</b><small>${s.move ? `${fmtNum(Math.round(s.move.kmh / 5) * 5)} km/h` : ''}</small></div>
        <div class="sx${s.trend < 0 ? ' hot' : ''}"><span class="k">Trend</span><b>${trend}</b></div>
      </div></div>`;

    // Karte füllt die ganze Fläche: Maßstab so, dass der Umkreis in die kürzere Seite passt, Standort in der Mitte
    const box = el.rbox.querySelector('.mapw');
    const W = Math.max(100, box.clientWidth || 570);
    const H = Math.max(100, box.clientHeight || 330);
    const k = (R * 2.2) / Math.min(W, H); // km pro Pixel
    const vw = W * k;
    const vh = H * k;
    const px = (v) => (v * k).toFixed(2);
    const fs = 12 * k;
    const home = this._home();
    const ok = (p) => p && num(p.lat) !== null && num(p.lon) !== null;
    const xy = (lat, lon) => { const o = gridOffsetKm(home.lat, home.lon, Number(lat), Number(lon)); return [o.dx, o.dy]; };
    const inView = (x, y, m = 0) => Math.abs(x) < vw / 2 - m && Math.abs(y) < vh / 2 - m;
    const lab = (x, y, t, bold, end) => `<text x="${(x + fs * 0.55).toFixed(2)}" y="${(y + fs * 0.35).toFixed(2)}"${end ? ' text-anchor="end"' : ''} font-size="${fs.toFixed(2)}"${bold ? ' font-weight="700"' : ''} fill="var(--text)" paint-order="stroke" stroke="var(--map)" stroke-width="${px(3)}">${esc(t)}</text>`;
    let g = '';
    for (const r of [R / 3, (2 * R) / 3, R].map((v) => Math.round(v))) {
      g += `<circle cx="0" cy="0" r="${r}" fill="none" stroke="var(--muted)" stroke-opacity=".5" stroke-width="${px(1)}" stroke-dasharray="${px(4)} ${px(5)}"/>`;
      g += `<text x="${(r * 0.71 + fs * 0.2).toFixed(2)}" y="${(-r * 0.71 - fs * 0.3).toFixed(2)}" font-size="${(fs * 0.85).toFixed(2)}" fill="var(--muted)">${r} km</text>`;
    }
    for (const ln of Array.isArray(this._config.lines) ? this._config.lines : []) {
      const pts = (Array.isArray(ln && ln.points) ? ln.points : []).map((p) => ({ lat: p.lat ?? p[0], lon: p.lon ?? p[1] })).filter(ok).map((p) => xy(p.lat, p.lon).map((v) => v.toFixed(2)).join(','));
      if (pts.length > 1) g += `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--rain)" stroke-opacity=".5" stroke-width="${px(3)}" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    for (const p of this._places().filter(ok)) {
      const [x, y] = xy(p.lat, p.lon);
      const dh = Math.hypot(x, y);
      if (!inView(x, y, fs) || dh < fs * 0.8) continue;
      // Ort westlich nah am Standort: Name nach links, sonst liegt der Standortpunkt darauf
      const left = dh < fs * 6 && x < 0;
      g += `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${px(3)}" fill="var(--text)"/>${left ? lab(x - fs * 1.1, y, p.name, false, true) : lab(x, y, p.name)}`;
    }
    const sorted = [...s.strikes].sort((a, b) => b.age - a.age);
    for (const b of sorted) {
      const big = b.age < 5;
      g += `<circle cx="${b.x.toFixed(2)}" cy="${(-b.y).toFixed(2)}" r="${px(big ? 3.6 : 2.6)}" fill="var(--bad)" opacity="${op(b.age)}"${big ? ` stroke="var(--card)" stroke-width="${px(0.8)}"` : ''}/>`;
    }
    // Aufblitzen: frische Einschläge (unter 1 Min.) und der neueste bekommen einen pulsierenden Ring
    for (const b of sorted.filter((x, i) => x.age < 1 || i === sorted.length - 1)) {
      g += `<circle cx="${b.x.toFixed(2)}" cy="${(-b.y).toFixed(2)}" r="1" fill="none" stroke="var(--bad)" stroke-width="${px(2)}"><animate attributeName="r" values="${px(4)};${px(16)}" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur="1.6s" repeatCount="indefinite"/></circle>`;
    }
    if (s.move) {
      const len = 36 * k;
      const d = Math.hypot(s.move.dx, s.move.dy) || 1;
      const x1 = s.move.from.x;
      const y1 = -s.move.from.y;
      g += `<defs><marker id="sar" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L4,2 L0,4 z" fill="var(--text)"/></marker></defs>`;
      g += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${(x1 + (s.move.dx / d) * len).toFixed(2)}" y2="${(y1 - (s.move.dy / d) * len).toFixed(2)}" stroke="var(--text)" stroke-width="${px(2.5)}" marker-end="url(#sar)"/>`;
    }
    g += `<circle cx="0" cy="0" r="${px(7)}" fill="var(--temp)" stroke="var(--card)" stroke-width="${px(3)}"/>`;
    if (this._config.home_label) g += lab(px(6) * 1, -fs, this._config.home_label, true);
    g += `<text x="${(-vw / 2 + fs * 0.7).toFixed(2)}" y="${(-vh / 2 + fs * 1.5).toFixed(2)}" font-size="${fs.toFixed(2)}" font-weight="700" fill="var(--muted)">N ↑</text>`;
    const svg = box.querySelector('svg');
    svg.setAttribute('viewBox', `${(-vw / 2).toFixed(2)} ${(-vh / 2).toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
    svg.innerHTML = g;
    const cv = box.querySelector('canvas');
    cv.width = Math.round(W * 2);
    cv.height = Math.round(H * 2);
    this._drawStormRain(cv, vw, vh);
  }

  // Regen der aktuellen DWD-Minute blass unter die Blitze legen (1 Rasterzelle = 1 km)
  _drawStormRain(cv, vw, vh) {
    const r = this._radar;
    if (!r || Date.now() - r.fetched > RADAR_STALE_MS) return;
    const f = r.frames[nearestIndex(r.frames, Date.now())];
    const off = document.createElement('canvas');
    off.width = r.w;
    off.height = r.h;
    this._paint(off, r, f);
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    const sx = r.pos.x + 0.5 - vw / 2;
    const sy = r.pos.y + 0.5 - vh / 2;
    // Teil außerhalb des Radarbilds bleibt leer
    const cx0 = Math.max(0, sx);
    const cy0 = Math.max(0, sy);
    const cx1 = Math.min(r.w, sx + vw);
    const cy1 = Math.min(r.h, sy + vh);
    if (cx1 <= cx0 || cy1 <= cy0) return;
    const fx = cv.width / vw;
    const fy = cv.height / vh;
    ctx.drawImage(off, cx0, cy0, cx1 - cx0, cy1 - cy0, (cx0 - sx) * fx, (cy0 - sy) * fy, (cx1 - cx0) * fx, (cy1 - cy0) * fy);
  }

  _startPlay() {
    const r = this._radar;
    if (!r) return;
    this._playing = true;
    this._el.play.innerHTML = PAUSE;
    this._frame = 0;
    this._drawRadar();
    this._playT = setInterval(() => {
      if (!this._radar || this._frame >= this._radar.frames.length - 1) {
        this._stopPlay(true);
        return;
      }
      this._frame += 1;
      this._drawRadar();
    }, 300);
  }

  _stopPlay(reset) {
    if (this._playT) clearInterval(this._playT);
    this._playT = null;
    const was = this._playing;
    this._playing = false;
    if (this._el && this._el.play) this._el.play.innerHTML = PLAY;
    if (reset && was) {
      setTimeout(() => {
        if (this._playing) return;
        this._frame = null;
        this._pinned = null;
        this._drawRadar();
      }, 1500);
    }
  }

  static getConfigElement() {
    return document.createElement('ha-weather-card-editor');
  }

  static getStubConfig(hass) {
    const entity = Object.keys((hass && hass.states) || {}).find((e) => e.startsWith('weather.'));
    return { entity: entity || 'weather.home' };
  }
}

// ---------- Grafischer Editor ----------

const ENT = (domain, extra = {}) => ({ entity: { domain, ...extra } });
const EDITOR_SCHEMA = [
  { name: 'entity', required: true, selector: ENT('weather') },
  { type: 'grid', name: '', schema: [
    { name: 'theme', selector: { select: { mode: 'dropdown', options: [{ value: 'light', label: 'Hell' }, { value: 'dark', label: 'Dunkel' }, { value: 'auto', label: 'Wie Home Assistant' }] } } },
    { name: 'radar_source', selector: { select: { mode: 'dropdown', options: [{ value: 'wetteronline', label: 'WetterOnline' }, { value: 'dwd', label: 'DWD' }] } } },
    { name: 'radar_km', selector: { number: { min: 20, max: 200, step: 10, unit_of_measurement: 'km', mode: 'slider' } } },
    { name: 'home_label', selector: { text: {} } },
    { name: 'days', selector: { number: { min: 3, max: 7, mode: 'box' } } },
    { name: 'tiles', selector: { number: { min: 3, max: 8, mode: 'box' } } },
  ] },
  { type: 'expandable', name: 'sensoren', flatten: true, title: 'Sensoren (leer = automatisch)', schema: [
    { type: 'grid', name: '', schema: [
      { name: 'temperature', selector: ENT('sensor', { device_class: 'temperature' }) },
      { name: 'feels_like', selector: ENT('sensor', { device_class: 'temperature' }) },
      { name: 'humidity', selector: ENT('sensor', { device_class: 'humidity' }) },
      { name: 'pressure', selector: ENT('sensor') },
      { name: 'wind_speed', selector: ENT('sensor') },
      { name: 'wind_gust', selector: ENT('sensor') },
      { name: 'uv_index', selector: ENT('sensor') },
      { name: 'rain_sensor', selector: ENT('sensor') },
      { name: 'warnings', selector: ENT('sensor') },
      { name: 'moon', selector: ENT('sensor') },
      { name: 'indoor_temperature', selector: ENT('sensor', { device_class: 'temperature' }) },
      { name: 'indoor_humidity', selector: ENT('sensor', { device_class: 'humidity' }) },
    ] },
  ] },
  { type: 'expandable', name: 'dienste', flatten: true, title: 'Dienste und Hinweise', schema: [
    { type: 'grid', name: '', schema: [
      { name: 'radar', selector: { boolean: {} } },
      { name: 'open_meteo', selector: { boolean: {} } },
      { name: 'pollen', selector: { boolean: {} } },
      { name: 'auto_places', selector: { boolean: {} } },
      { name: 'hints', selector: { boolean: {} } },
      { name: 'lightning', selector: { boolean: {} } },
      { name: 'lightning_km', selector: { number: { min: 5, max: 100, step: 5, unit_of_measurement: 'km', mode: 'slider' } } },
      { name: 'lightning_max_age', selector: { number: { min: 5, max: 120, step: 5, unit_of_measurement: 'Min.', mode: 'slider' } } },
      { name: 'auto_sensors', selector: { boolean: {} } },
    ] },
  ] },
];
const EDITOR_LABELS = {
  entity: 'Wetter-Entität', theme: 'Farbschema', radar_source: 'Radar beim Start', radar_km: 'Radarausschnitt', home_label: 'Name des eigenen Standorts',
  days: 'Tage in der Vorschau', tiles: 'Kacheln unten', temperature: 'Temperatur', feels_like: 'Gefühlte Temperatur', humidity: 'Luftfeuchte',
  pressure: 'Luftdruck', wind_speed: 'Wind', wind_gust: 'Böen', uv_index: 'UV-Index', rain_sensor: 'Regen (mm/h, für 7 Tage)', warnings: 'DWD-Warnungen',
  moon: 'Mondphase', indoor_temperature: 'Temperatur drinnen (für Lüften)', indoor_humidity: 'Luftfeuchte drinnen (für Lüften)',
  radar: 'Radar und Minutenregen', open_meteo: 'Open-Meteo (Wind, UV, Pollen)', pollen: 'Pollen und Luft', auto_places: 'Orte im Radar automatisch',
  hints: 'Alltagshinweise (Glätte, Wäsche, Lüften)', lightning: 'Gewitter aus Blitzortung', lightning_km: 'Blitz-Radar ab Umkreis', lightning_max_age: 'Blitze zeigen bis Alter', auto_sensors: 'OpenWeatherMap-Sensoren automatisch finden',
};
const EDITOR_DEFAULTS = { theme: 'light', radar_source: 'wetteronline', radar_km: 80, days: 5, tiles: 6, radar: true, open_meteo: true, pollen: true, auto_places: true, hints: true, lightning: true, lightning_km: 30, lightning_max_age: 30, auto_sensors: true };

class HaWeatherCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  _render() {
    if (!this._form) {
      this._form = document.createElement('ha-form');
      this._form.computeLabel = (s) => EDITOR_LABELS[s.name] || s.name;
      this._form.addEventListener('value-changed', (ev) => {
        const v = { ...ev.detail.value };
        for (const k of Object.keys(v)) if (v[k] === '' || v[k] === undefined || v[k] === null) delete v[k];
        this._config = v;
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: v }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = EDITOR_SCHEMA;
    this._form.data = { ...EDITOR_DEFAULTS, ...this._config };
  }
}

if (!customElements.get('ha-weather-card-editor')) customElements.define('ha-weather-card-editor', HaWeatherCardEditor);

if (!customElements.get('ha-weather-card')) {
  customElements.define('ha-weather-card', HaWeatherCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'ha-weather-card',
    name: 'ha-weather-card',
    description: 'Aussagesatz, Regen der nächsten 60 Minuten, Radar, Stunden- und Tagesvorhersage auf einer Seite.',
  });
  console.info(`%c ha-weather-card ${VERSION} `, 'background:#F2B544;color:#0F1418;border-radius:3px');
}

})();
