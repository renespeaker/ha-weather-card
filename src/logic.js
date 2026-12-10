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
