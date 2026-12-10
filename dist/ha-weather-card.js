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


const VERSION = '0.1.0';
const RADAR_REFRESH_MS = 5 * 60000;
const RADAR_STALE_MS = 20 * 60000;
const STATS_REFRESH_MS = 30 * 60000;

const CONDITIONS = {
  'clear-night': ['mdi:weather-night', 'Klar'],
  cloudy: ['mdi:weather-cloudy', 'Bewölkt'],
  exceptional: ['mdi:alert-circle-outline', 'Ungewöhnlich'],
  fog: ['mdi:weather-fog', 'Nebel'],
  hail: ['mdi:weather-hail', 'Hagel'],
  lightning: ['mdi:weather-lightning', 'Gewitter'],
  'lightning-rainy': ['mdi:weather-lightning-rainy', 'Gewitter mit Regen'],
  partlycloudy: ['mdi:weather-partly-cloudy', 'Teils bewölkt'],
  pouring: ['mdi:weather-pouring', 'Starkregen'],
  rainy: ['mdi:weather-rainy', 'Regen'],
  snowy: ['mdi:weather-snowy', 'Schnee'],
  'snowy-rainy': ['mdi:weather-snowy-rainy', 'Schneeregen'],
  sunny: ['mdi:weather-sunny', 'Sonnig'],
  windy: ['mdi:weather-windy', 'Windig'],
  'windy-variant': ['mdi:weather-windy-variant', 'Windig'],
};
const WET = ['hail', 'lightning-rainy', 'pouring', 'rainy', 'snowy', 'snowy-rainy'];
const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || Number.isNaN(n) ? null : n;
};
const condIcon = (c) => (CONDITIONS[c] || ['mdi:weather-cloudy', ''])[0];
const condColor = (c) => (WET.includes(c) ? 'var(--hwc-rain)' : 'var(--secondary-text-color)');

const STYLE = `
:host{display:block;height:var(--hwc-height,calc(100vh - var(--header-height,56px) - 16px));--hwc-rain:#378ADD;--hwc-temp:#D85A30}
.wrap{height:100%;container-type:size}
.g{height:100%;box-sizing:border-box;padding:1.2cqh;display:grid;gap:1.2cqh;grid-template-columns:minmax(0,1.08fr) minmax(0,1fr);grid-template-rows:auto minmax(0,1.3fr) minmax(0,1fr) auto;font-size:2.1cqh;line-height:1.3;color:var(--primary-text-color);font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,sans-serif))}
.c{background:var(--ha-card-background,var(--card-background-color,#fff));border:1px solid var(--divider-color,rgba(0,0,0,.12));border-radius:var(--ha-card-border-radius,12px);padding:1.5cqh 1.8cqh;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column;box-sizing:border-box}
.l{font-size:1.7cqh;color:var(--secondary-text-color);margin:0 0 .8cqh;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.s{color:var(--secondary-text-color)}
.nw{white-space:nowrap}
.now{flex-direction:row;align-items:center;gap:2cqh}
.now ha-icon{--mdc-icon-size:8cqh}
.now .t{font-size:7cqh;font-weight:500;line-height:1}
.now .h{border-left:1px solid var(--divider-color,rgba(0,0,0,.12));padding-left:2cqh;min-width:0}
.now .hl{font-size:3.3cqh;font-weight:500;line-height:1.2}
.bars{flex:1;min-height:5cqh;display:flex;align-items:flex-end;gap:.5cqh;border-bottom:1px solid var(--divider-color,rgba(0,0,0,.12))}
.bars div{flex:1;background:var(--hwc-rain);border-radius:.4cqh .4cqh 0 0;min-height:0}
.bars div.dry{background:var(--divider-color,rgba(0,0,0,.12));height:2px}
.ax{display:flex;justify-content:space-between;font-size:1.7cqh;color:var(--secondary-text-color);margin-top:.4cqh}
.radar{grid-row:2 / span 2}
.rbox{flex:1;min-height:0;container-type:size;display:flex;align-items:center;justify-content:center}
.rsq{position:relative;width:min(100cqw,100cqh);height:min(100cqw,100cqh);border-radius:1cqh;overflow:hidden;background:var(--secondary-background-color,#eee)}
.rsq canvas,.rsq svg{position:absolute;inset:0;width:100%;height:100%}
.rsq text{font-size:2.7px;fill:var(--secondary-text-color);font-family:inherit}
.rsq .home{fill:var(--primary-text-color);font-weight:500}
.rmsg{color:var(--secondary-text-color);text-align:center;padding:2cqh}
.ctl{display:flex;align-items:center;gap:1.2cqh;margin-top:1cqh;font-size:1.7cqh;color:var(--secondary-text-color)}
.ctl[hidden]{display:none}
.ctl button{all:unset;cursor:pointer;display:flex;color:var(--primary-text-color);--mdc-icon-size:4cqh;padding:.4cqh}
.ctl input{flex:1;min-width:0;accent-color:var(--hwc-rain);height:3cqh}
.ctl b{font-weight:500;color:var(--primary-text-color);min-width:5ch;text-align:center}
.hsvg{flex:1;min-height:0;width:100%}
.hsvg text{font-size:9px;fill:var(--secondary-text-color);font-family:inherit}
.hsvg .p{fill:var(--primary-text-color)}
.days{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:space-around}
.d{display:grid;grid-template-columns:4ch 3.4cqh 4ch minmax(0,1fr) 4ch;gap:1.2cqh;align-items:center}
.d ha-icon{--mdc-icon-size:3.2cqh}
.d .r{text-align:right}
.trk{height:.8cqh;border-radius:.4cqh;background:var(--secondary-background-color,#eee);position:relative}
.trk span{position:absolute;top:0;bottom:0;border-radius:.4cqh;background:var(--secondary-text-color)}
.stats{grid-column:1 / -1;display:flex;gap:1.2cqh}
.k{flex:1;min-width:0;background:var(--ha-card-background,var(--card-background-color,#fff));border:1px solid var(--divider-color,rgba(0,0,0,.12));border-radius:1.2cqh;padding:1cqh 1.4cqh;display:flex;gap:1.2cqh;align-items:center}
.k ha-icon{--mdc-icon-size:3.4cqh;color:var(--secondary-text-color)}
.k .l{margin:0}
.k b{font-weight:500;font-size:2.3cqh;display:block;line-height:1.2;white-space:nowrap}
`;

class HaWeatherCard extends HTMLElement {
  setConfig(config) {
    if (!config || !config.entity || !String(config.entity).startsWith('weather.')) {
      throw new Error('ha-weather-card: "entity" muss eine weather-Entität sein, z. B. weather.forecast_home');
    }
    this._config = {
      radar: true,
      radar_km: 80,
      radar_url: 'https://api.brightsky.dev/radar',
      places: [],
      lines: [],
      days: 5,
      ...config,
    };
    this._teardown();
    if (this._hass && this.isConnected) this._start();
  }

  set hass(hass) {
    this._hass = hass;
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
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="wrap"><div class="g">
      <div class="c now" id="now"></div>
      <div class="c" id="min"></div>
      <div class="c radar"><p class="l" id="rttl">Radar</p><div class="rbox" id="rbox"></div>
        <div class="ctl" id="ctl" hidden><button id="play" aria-label="Radar abspielen"><ha-icon icon="mdi:play"></ha-icon></button><span id="t0"></span><input id="sl" type="range" min="0" max="0" step="1" aria-label="Zeitpunkt des Radarbilds"><span id="t1"></span><b id="tc"></b></div></div>
      <div class="c" id="hrs"></div>
      <div class="c" id="dys"></div>
      <div class="stats" id="sts"></div>
    </div></div>`;
    if (this._config.height) this.style.setProperty('--hwc-height', String(this._config.height));
    const $ = (id) => this.shadowRoot.getElementById(id);
    this._el = { now: $('now'), min: $('min'), rttl: $('rttl'), rbox: $('rbox'), ctl: $('ctl'), play: $('play'), sl: $('sl'), t0: $('t0'), t1: $('t1'), tc: $('tc'), hrs: $('hrs'), dys: $('dys'), sts: $('sts') };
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
      this._ro = new ResizeObserver(() => this._queue(true));
      this._ro.observe(this);
    }
    if (this._config.radar) {
      this._loadRadar();
      this._timers.push(setInterval(() => this._loadRadar(), RADAR_REFRESH_MS));
    }
    if (this._config.rain_sensor) {
      this._loadStats();
      this._timers.push(setInterval(() => this._loadStats(), STATS_REFRESH_MS));
    }
    this._queue();
  }

  _teardown() {
    this._stopPlay();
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

  async _loadStats() {
    try {
      const id = this._config.rain_sensor;
      const end = new Date();
      const res = await this._hass.callWS({
        type: 'recorder/statistics_during_period',
        start_time: new Date(end.getTime() - 7 * 86400000).toISOString(),
        end_time: end.toISOString(),
        statistic_ids: [id],
        period: 'hour',
        types: ['mean'],
      });
      this._rain7 = sumStatsMeans(res && res[id]);
    } catch (e) {
      this._rain7 = null;
    }
    this._queue(true);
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

  _state(id) {
    const s = id && this._hass.states[id];
    return s ? s.state : null;
  }

  _render() {
    const h = this._hass;
    const c = this._config;
    if (!h || !this._el) return;
    const w = h.states[c.entity];
    const sun = h.states['sun.sun'];
    const sig = JSON.stringify([
      w && w.state, w && w.last_updated, this._state(c.temperature), this._state(c.feels_like), this._state(c.dew_point),
      sun && sun.last_updated, Math.floor(Date.now() / 60000),
      this._hourly && this._hourly.length, this._daily && this._daily.length,
      this._radar && this._radar.fetched, this._radarErr, this._rain7,
      h.themes && h.themes.darkMode,
    ]);
    if (sig === this._sig) return;
    this._sig = sig;

    const now = new Date();
    if (!w) {
      this._el.now.innerHTML = `<div class="s">Entität ${esc(c.entity)} nicht gefunden.</div>`;
      return;
    }
    const a = w.attributes || {};
    const nowcast = this._nowcast();

    // Jetzt
    const temp = num(this._state(c.temperature)) ?? num(a.temperature);
    const feels = num(this._state(c.feels_like)) ?? num(a.apparent_temperature);
    const sum = summarize({ now, nowcast, hourly: this._hourly, conditionNow: w.state });
    const condText = (CONDITIONS[w.state] || [null, ''])[1];
    this._el.now.innerHTML = `
      <ha-icon icon="${condIcon(w.state)}" style="color:${condColor(w.state)}"></ha-icon>
      <div><div class="t">${temp === null ? '–' : fmtNum(temp, 1)}°</div>
      <div class="s nw">${[feels === null ? '' : `gefühlt ${fmtNum(feels)}°`, esc(condText)].filter(Boolean).join(' · ')}</div></div>
      <div class="h"><div class="hl">${esc(sum.headline)}</div><div class="s">${esc(sum.sub)}</div></div>`;

    this._renderMinutes(now, nowcast);
    this._renderHours(now);
    this._renderDays();
    this._renderStats(a, sun);
    this._renderRadar();
  }

  _renderMinutes(now, nowcast) {
    const el = this._el.min;
    const bars = nowcast ? bars60(nowcast, now) : [];
    if (bars.length >= 6) {
      const wet = bars.some((b) => b.mmh >= WET_MMH);
      const peak = Math.max(...bars.map((b) => b.mmh));
      const hgt = (v) => Math.max(6, Math.min(100, Math.sqrt(v / 10) * 100));
      el.innerHTML = `<p class="l">Regen in den nächsten 60 Minuten${wet ? ` · bis ${fmtNum(peak, 1)} mm/h` : ''}</p>
        <div class="bars">${bars.map((b) => (b.mmh >= 0.1 ? `<div style="height:${hgt(b.mmh).toFixed(0)}%"></div>` : '<div class="dry"></div>')).join('')}</div>
        <div class="ax"><span>jetzt</span><span>${wet ? hhmm(now.getTime() + 30 * 60000) : 'kein Regen erwartet'}</span><span>${hhmm(now.getTime() + 60 * 60000)}</span></div>`;
      return;
    }
    const hrs = next12Hours(this._hourly, now).slice(0, 3);
    if (!hrs.length) {
      el.innerHTML = '<p class="l">Regen in den nächsten Stunden</p><div class="rmsg">Keine Vorhersage verfügbar</div>';
      return;
    }
    const max = Math.max(1, ...hrs.map((x) => x.mm));
    el.innerHTML = `<p class="l">Regen in den nächsten 3 Stunden</p>
      <div class="bars">${hrs.map((x) => (x.mm >= 0.05 ? `<div style="height:${Math.max(8, (x.mm / max) * 100).toFixed(0)}%"></div>` : '<div class="dry"></div>')).join('')}</div>
      <div class="ax">${hrs.map((x) => `<span>${hhmm(x.t)} · ${fmtNum(x.mm, 1)} mm</span>`).join('')}</div>`;
  }

  _renderHours(now) {
    const el = this._el.hrs;
    const hrs = next12Hours(this._hourly, now);
    if (hrs.length < 2) {
      el.innerHTML = `<p class="l">Nächste 12 Stunden</p><div class="rmsg">${this._hourly === null ? 'Vorhersage wird geladen' : 'Keine Vorhersage verfügbar'}</div>`;
      return;
    }
    const W = 312;
    const boxW = Math.max(1, el.clientWidth);
    const boxH = Math.max(1, el.clientHeight * 0.74);
    const H = Math.round(Math.max(96, Math.min(240, (W * boxH) / boxW)));
    const base = H - 18;
    const n = hrs.length;
    const step = W / n;
    const x = (i) => step * (i + 0.5);
    const temps = hrs.map((p) => num(p.temp));
    const valid = temps.filter((v) => v !== null);
    const tmin = Math.min(...valid);
    const tmax = Math.max(...valid);
    const top = 12;
    const bot = H * 0.5;
    const y = (v) => (tmax === tmin ? (top + bot) / 2 : top + ((tmax - v) / (tmax - tmin)) * (bot - top));
    const pmax = Math.max(2, ...hrs.map((p) => p.mm));
    const bars = hrs.map((p, i) => {
      if (p.mm < 0.05) return '';
      const bh = Math.max(2, (p.mm / pmax) * H * 0.26);
      return `<rect x="${(x(i) - step * 0.36).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${(step * 0.72).toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="var(--hwc-rain)" opacity=".55"/>`;
    }).join('');
    const pts = temps.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
    const labels = hrs.map((p, i) => {
      if (i % 3 !== 0) return '';
      const t = temps[i] === null ? '' : `<text class="p" x="${x(i).toFixed(1)}" y="${(y(temps[i]) + 13).toFixed(1)}" text-anchor="middle">${fmtNum(temps[i])}°</text>`;
      return `${t}<text x="${x(i).toFixed(1)}" y="${H - 5}" text-anchor="middle">${new Date(p.t).getHours()}</text>`;
    }).join('');
    const total = hrs.slice(0, 12).reduce((s, p) => s + p.mm, 0);
    el.innerHTML = `<p class="l">Nächste 12 Stunden · Temperatur und Niederschlag</p>
      <svg class="hsvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Temperatur und Niederschlag der nächsten 12 Stunden">
      ${bars}<line x1="0" y1="${base}" x2="${W}" y2="${base}" stroke="var(--divider-color,rgba(0,0,0,.2))" stroke-width=".6"/>
      <polyline points="${pts}" fill="none" stroke="var(--hwc-temp)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${labels}</svg>
      <div class="s" style="font-size:1.7cqh">${total >= 0.05 ? `${fmtNum(total, 1)} mm in 12 Stunden` : 'Kein Niederschlag in 12 Stunden'}</div>`;
  }

  _renderDays() {
    const el = this._el.dys;
    const days = (this._daily || []).slice(0, Math.max(1, Math.min(7, Number(this._config.days) || 5)));
    if (!days.length) {
      el.innerHTML = `<p class="l">Nächste Tage</p><div class="rmsg">${this._daily === null ? 'Vorhersage wird geladen' : 'Keine Vorhersage verfügbar'}</div>`;
      return;
    }
    const his = days.map((d) => num(d.temperature));
    const los = days.map((d) => num(d.templow));
    const all = [...his, ...los].filter((v) => v !== null);
    const lo = Math.min(...all);
    const span = Math.max(1, Math.max(...all) - lo);
    el.innerHTML = `<p class="l">Nächste Tage</p><div class="days">${days.map((d, i) => {
      const a = los[i] ?? his[i];
      const b = his[i] ?? los[i];
      const left = (((a - lo) / span) * 100).toFixed(0);
      const right = (100 - ((b - lo) / span) * 100).toFixed(0);
      return `<div class="d"><span>${i === 0 ? 'Heute' : DAYS[new Date(d.datetime).getDay()]}</span>
        <ha-icon icon="${condIcon(d.condition)}" style="color:${condColor(d.condition)}"></ha-icon>
        <span class="s r">${los[i] === null ? '' : `${fmtNum(los[i])}°`}</span>
        <div class="trk"><span style="left:${left}%;right:${right}%;min-width:.8cqh"></span></div>
        <span class="r">${his[i] === null ? '–' : `${fmtNum(his[i])}°`}</span></div>`;
    }).join('')}</div>`;
  }

  _renderStats(a, sun) {
    const c = this._config;
    const tiles = [];
    const wind = num(a.wind_speed);
    if (wind !== null) tiles.push(['mdi:weather-windy', 'Wind', `${fmtNum(wind)} ${esc(a.wind_speed_unit || 'km/h')} ${esc(compass(a.wind_bearing))}`]);
    if (sun && sun.attributes && sun.attributes.next_rising && sun.attributes.next_setting) {
      tiles.push(['mdi:weather-sunset', 'Sonne', `${hhmm(sun.attributes.next_rising)}–${hhmm(sun.attributes.next_setting)}`]);
    }
    if (typeof this._rain7 === 'number') tiles.push(['mdi:water', 'Regen 7 Tage', `${fmtNum(this._rain7, this._rain7 < 10 ? 1 : 0)} mm`]);
    const pr = num(a.pressure);
    if (pr !== null) tiles.push(['mdi:gauge', 'Luftdruck', `${fmtNum(pr)} ${esc(a.pressure_unit || 'hPa')}`]);
    const dew = num(this._state(c.dew_point)) ?? num(a.dew_point);
    if (dew !== null) tiles.push(['mdi:thermometer-water', 'Taupunkt', `${fmtNum(dew)}°`]);
    const hum = num(a.humidity);
    if (tiles.length < 5 && hum !== null) tiles.push(['mdi:water-percent', 'Luftfeuchte', `${fmtNum(hum)} %`]);
    this._el.sts.innerHTML = tiles
      .map((t) => `<div class="k"><ha-icon icon="${t[0]}"></ha-icon><div><span class="l">${t[1]}</span><b>${t[2]}</b></div></div>`)
      .join('');
  }

  _renderRadar() {
    const el = this._el;
    const r = this._radar;
    if (!this._config.radar) {
      el.rttl.textContent = 'Radar';
      el.rbox.innerHTML = '<div class="rmsg">Radar ist ausgeschaltet</div>';
      el.ctl.hidden = true;
      return;
    }
    if (!r) {
      el.rttl.textContent = 'Radar';
      el.rbox.innerHTML = `<div class="rmsg">${!this._home() ? 'Kein Standort hinterlegt' : this._radarErr ? 'Radar derzeit nicht erreichbar' : 'Radar wird geladen'}</div>`;
      el.ctl.hidden = true;
      this._cv = null;
      return;
    }
    if (!this._cv || this._cv.width !== r.w || this._cv.height !== r.h || this._ovKey !== this._overlayKey()) {
      el.rbox.innerHTML = `<div class="rsq"><canvas width="${r.w}" height="${r.h}"></canvas>${this._overlay(r)}</div>`;
      this._cv = el.rbox.querySelector('canvas');
      this._ovKey = this._overlayKey();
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
    return JSON.stringify([home, this._config.places, this._config.lines, this._radar && this._radar.w]);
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
    const lines = (Array.isArray(this._config.lines) ? this._config.lines : []).map((ln) => {
      const pts = (Array.isArray(ln && ln.points) ? ln.points : []).filter(ok).map((p) => xy(p.lat ?? p[0], p.lon ?? p[1]).map((v) => v.toFixed(1)).join(','));
      return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--hwc-rain)" stroke-opacity=".55" stroke-width="${num(ln.width) ?? 0.9}" stroke-linejoin="round"/>` : '';
    }).join('');
    const places = (Array.isArray(this._config.places) ? this._config.places : []).filter(ok).map((p) => {
      const [x, y] = xy(p.lat, p.lon);
      if (x < 1 || y < 1 || x > r.w - 1 || y > r.h - 1) return '';
      const right = x > r.w * 0.75;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r=".8" fill="var(--secondary-text-color)"/><text x="${(x + (right ? -1.6 : 1.6)).toFixed(1)}" y="${(y + 1.1).toFixed(1)}" text-anchor="${right ? 'end' : 'start'}">${esc(p.name)}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${r.w} ${r.h}" aria-hidden="true">${lines}${places}
      <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="1.6" fill="var(--hwc-temp)" stroke="var(--card-background-color,#fff)" stroke-width=".6"/>
      <text class="home" x="${(hx + 2.4).toFixed(1)}" y="${(hy - 2).toFixed(1)}">${esc(this._config.home_label ?? '')}</text></svg>`;
  }

  _drawRadar() {
    const r = this._radar;
    if (!r || !this._cv) return;
    const nowIdx = nearestIndex(r.frames, Date.now());
    const idx = Math.max(0, Math.min(r.frames.length - 1, this._frame ?? nowIdx));
    const f = r.frames[idx];
    const ctx = this._cv.getContext('2d');
    const img = ctx.createImageData(r.w, r.h);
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
    ctx.putImageData(img, 0, 0);
    this._el.sl.value = String(idx);
    this._el.tc.textContent = hhmm(f.t);
    const stale = Date.now() - r.fetched > RADAR_STALE_MS;
    const kind = idx === nowIdx ? 'jetzt' : f.t > Date.now() ? 'Vorhersage' : 'Rückblick';
    this._el.rttl.textContent = `Radar · ${hhmm(f.t)} · ${kind}${stale ? ` · Stand ${hhmm(r.fetched)}` : ''} · Quelle DWD`;
  }

  _startPlay() {
    const r = this._radar;
    if (!r) return;
    this._playing = true;
    this._el.play.innerHTML = '<ha-icon icon="mdi:pause"></ha-icon>';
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
    if (this._el && this._el.play) this._el.play.innerHTML = '<ha-icon icon="mdi:play"></ha-icon>';
    if (reset && was) {
      setTimeout(() => {
        if (this._playing) return;
        this._frame = null;
        this._pinned = null;
        this._drawRadar();
      }, 1500);
    }
  }

  static getStubConfig(hass) {
    const entity = Object.keys((hass && hass.states) || {}).find((e) => e.startsWith('weather.'));
    return { entity: entity || 'weather.home' };
  }
}

if (!customElements.get('ha-weather-card')) {
  customElements.define('ha-weather-card', HaWeatherCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'ha-weather-card',
    name: 'Wetterkarte fürs Wall Panel',
    description: 'Aussagesatz, Regen der nächsten 60 Minuten, Radar, Stunden- und Tagesvorhersage auf einer Seite.',
  });
  console.info(`%c ha-weather-card ${VERSION} `, 'background:#378ADD;color:#fff;border-radius:3px');
}

})();
