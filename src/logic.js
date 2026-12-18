// Reine Rechenlogik der Wetterkarte, ohne Zugriff auf Browser oder Home Assistant.

export const WET_MMH = 0.2; // ab dieser Intensität gilt ein 5-Minuten-Schritt als nass
export const WET_HOURLY_MM = 0.1; // ab dieser Menge gilt eine Stunde als nass

const WET_CONDITIONS = ['rainy', 'pouring', 'snowy', 'snowy-rainy', 'hail', 'lightning-rainy'];

const pad = (n) => String(n).padStart(2, '0');
export const hhmm = (d) => {
  const x = new Date(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
};

export function fmtNum(v, digits = 0) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '–';
  return Number(v).toLocaleString('de-DE', {
    useGrouping: false,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function precipWord(condition) {
  if (condition === 'snowy') return 'Schnee';
  if (condition === 'snowy-rainy') return 'Schneeregen';
  return 'Regen';
}

export function compass(bearing) {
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
export function summarize({ now, nowcast, hourly, conditionNow }) {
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
export function gridOffsetKm(homeLat, homeLon, lat, lon) {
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
export function homeSeries(frames, pos) {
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

export function parseRadar(json) {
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
export function bars60(series, now) {
  const t0 = now.getTime();
  return (series || []).filter((p) => p.t > t0 - 5 * 60000).slice(0, 12);
}

export function nearestIndex(frames, t) {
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
export function rainColor(mmh) {
  if (mmh < 0.1) return [0, 0, 0, 0];
  if (mmh < 0.5) return [133, 183, 235, 110];
  if (mmh < 1.5) return [85, 150, 225, 150];
  if (mmh < 4) return [40, 110, 205, 185];
  if (mmh < 10) return [20, 70, 165, 215];
  if (mmh < 25) return [110, 60, 180, 230];
  return [200, 50, 140, 240];
}

export function sumStatsMeans(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  return rows.reduce((s, r) => s + (Number(r.mean) || 0), 0);
}

export function next12Hours(hourly, now) {
  const t0 = now.getTime();
  return normHourly(hourly)
    .filter((h) => h.t + 3600000 > t0)
    .slice(0, 13);
}

// ---------- Zusätzliche Sensoren ----------

// Schlüssel der Karte → Endung der Sensoren, die die OpenWeatherMap-Integration anlegt.
export const OWM_KEYS = {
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
export function discoverSensors(states, prefix = 'sensor.openweathermap_') {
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
export function warningInfo(state) {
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
export function toKmh(v, unit) {
  const n = Number(v);
  if (v === null || v === undefined || Number.isNaN(n)) return null;
  if (unit === 'm/s') return n * 3.6;
  if (unit === 'mph') return n * 1.609;
  if (unit === 'kn') return n * 1.852;
  return n;
}
export function beaufort(kmh) {
  if (kmh === null || kmh === undefined || Number.isNaN(Number(kmh))) return '';
  return BFT.find((b) => Number(kmh) < b[0])[1];
}

export function uvLevel(uv) {
  const n = Number(uv);
  if (uv === null || uv === undefined || Number.isNaN(n)) return null;
  if (n < 3) return { name: 'niedrig', step: 0 };
  if (n < 6) return { name: 'mäßig', step: 1 };
  if (n < 8) return { name: 'hoch', step: 2 };
  if (n < 11) return { name: 'sehr hoch', step: 3 };
  return { name: 'extrem', step: 4 };
}

// Sonnenstand des heutigen (bzw. nach Sonnenuntergang des morgigen) Tages.
export function sunWindow(now, nextRising, nextSetting) {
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
export function dailyBuckets(rows, now, n = 7) {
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
export function pressureTrend(rows) {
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
export function tempColor(t) {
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
export function woRadarUrl(lat, lon) {
  return `https://radar.wo-cloud.com/mobile/wr/compact?wrx=${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}&wrm=`;
}

export function openMeteoUrls(lat, lon) {
  const ll = `latitude=${Number(lat).toFixed(3)}&longitude=${Number(lon).toFixed(3)}`;
  return {
    forecast: `https://api.open-meteo.com/v1/forecast?${ll}&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index&forecast_hours=26&past_hours=1&timeformat=unixtime&wind_speed_unit=kmh`,
    air: `https://air-quality-api.open-meteo.com/v1/air-quality?${ll}&current=european_aqi,pm2_5,pm10,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen&hourly=alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen&forecast_days=3&timeformat=unixtime`,
  };
}

// Open-Meteo-Stundenwerte in Liste umbauen: [{t, temp, mm, prob, wind, gust, dir, uv}]
export function parseOmHourly(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time)) return null;
  const v = (k, i) => (Array.isArray(h[k]) && typeof h[k][i] === 'number' ? h[k][i] : null);
  return h.time.map((s, i) => ({
    t: s * 1000, temp: v('temperature_2m', i), mm: v('precipitation', i), prob: v('precipitation_probability', i),
    wind: v('wind_speed_10m', i), gust: v('wind_gusts_10m', i), dir: v('wind_direction_10m', i), uv: v('uv_index', i),
  }));
}

export const POLLEN = [
  { key: 'alder', name: 'Erle', limits: [1, 15, 90] },
  { key: 'birch', name: 'Birke', limits: [1, 15, 90] },
  { key: 'grass', name: 'Gräser', limits: [1, 20, 50] },
  { key: 'mugwort', name: 'Beifuß', limits: [1, 10, 50] },
  { key: 'ragweed', name: 'Ambrosia', limits: [1, 10, 50] },
];
export const LEVELS = ['keine', 'gering', 'mittel', 'hoch'];

export function pollenLevel(grains, limits) {
  const g = Number(grains);
  if (grains === null || grains === undefined || Number.isNaN(g)) return null;
  if (g < limits[0]) return 0;
  if (g < limits[1]) return 1;
  if (g < limits[2]) return 2;
  return 3;
}

// Pollen und Luftqualität aus Open-Meteo: je Art Stufe jetzt und Höchststufe morgen.
export function parseAir(json, now) {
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

export function aqiLevel(aqi) {
  if (aqi === null || aqi === undefined) return null;
  const bands = [[20, 'gut'], [40, 'ordentlich'], [60, 'mäßig'], [80, 'schlecht'], [100, 'sehr schlecht'], [Infinity, 'extrem schlecht']];
  const i = bands.findIndex((b) => aqi < b[0]);
  return { step: i, name: bands[i][1] };
}

// Sensoren der Integration „DWD Pollenflug“ (Werte 0 bis 3 in halben Schritten).
const DWD_POLLEN = { erle: 'Erle', hasel: 'Hasel', esche: 'Esche', birke: 'Birke', graeser: 'Gräser', roggen: 'Roggen', beifuss: 'Beifuß', ambrosia: 'Ambrosia' };
export function dwdPollen(states, prefix = 'sensor.pollenflug_') {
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

export const MOON = {
  new_moon: 'Neumond', waxing_crescent: 'zunehmende Sichel', first_quarter: 'erstes Viertel', waxing_gibbous: 'zunehmender Mond',
  full_moon: 'Vollmond', waning_gibbous: 'abnehmender Mond', last_quarter: 'letztes Viertel', waning_crescent: 'abnehmende Sichel',
};
// Beleuchteter Anteil 0..1 und zu-/abnehmend, für das Mondsymbol.
export function moonShape(phase) {
  const order = Object.keys(MOON);
  const i = order.indexOf(phase);
  if (i < 0) return null;
  return { lit: [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25][i], waxing: i > 0 && i < 4 };
}

// ---------- Orte, Alltagshinweise, Gewitter ----------

export function distKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export function overpassUrl(lat, lon, km) {
  const q = `[out:json][timeout:20];node(around:${Math.round(km * 1000)},${Number(lat).toFixed(4)},${Number(lon).toFixed(4)})[place~"^(city|town)$"];out tags center;`;
  return `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`;
}

// Größere Orte um den Standort: Städte vor Kleinstädten, dann nach Einwohnern; zu nahe Orte fallen weg.
export function pickPlaces(json, home, max = 8, minKm = 4) {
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
export function absHumidity(t, rh) {
  const T = Number(t);
  const RH = Number(rh);
  if ([t, rh].some((v) => v === null || v === undefined) || Number.isNaN(T) || Number.isNaN(RH)) return null;
  return (6.112 * Math.exp((17.67 * T) / (T + 243.5)) * RH * 2.1674) / (273.15 + T);
}

// Hinweise für den Alltag. hourly: Vorhersage aus Home Assistant.
export function hints({ now, hourly, outTemp, outHum, inTemp, inHum, rainingNow }) {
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
export function lightning(states, now, home, maxMin = 60) {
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
export function dir8(dx, dy) {
  const deg = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  return DIRS8[Math.round(deg / 45) % 8];
}

export function stormInfo(strikes, home, radiusKm = 30, maxAge = 30) {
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
