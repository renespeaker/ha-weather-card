import test from 'node:test';
import assert from 'node:assert/strict';
import {
  summarize,
  gridOffsetKm,
  compass,
  homeSeries,
  parseRadar,
  bars60,
  sumStatsMeans,
  fmtNum,
  next12Hours,
} from '../src/logic.js';

const now = new Date('2026-12-10T21:24:00+01:00');
const at = (min) => now.getTime() + min * 60000;
const cast = (vals) => vals.map((mmh, i) => ({ t: at(i * 5), mmh }));
const hours = (start, mms, temps = [], cond = 'rainy') =>
  mms.map((mm, i) => ({
    datetime: new Date(new Date(start).getTime() + i * 3600000).toISOString(),
    precipitation: mm,
    temperature: temps[i] ?? 5,
    condition: mm > 0 ? cond : 'cloudy',
  }));

test('Regen endet innerhalb der Radarvorhersage', () => {
  const r = summarize({
    now,
    nowcast: cast([2, 2, 1, 0.5, 0.3, 0, 0, 0, 0, 0]),
    hourly: hours('2026-12-10T21:00:00+01:00', [0.6, 0, 0]),
    conditionNow: 'rainy',
  });
  assert.equal(r.headline, 'Regen noch ca. 25 Minuten');
});

test('Regen bis in die Nacht, Ende aus der Stundenvorhersage', () => {
  const r = summarize({
    now,
    nowcast: cast(Array(25).fill(1.5)),
    hourly: hours('2026-12-10T21:00:00+01:00', [0.6, 0.9, 0.1, 0.5, 0.7, 0.4, 0, 0, 0], [7.8, 7.7, 6.9, 6.3, 5.8, 5, 4.4, 3.9, 2.9]),
    conditionNow: 'rainy',
  });
  assert.equal(r.headline, 'Regen bis ca. 03:00, danach trocken');
  assert.equal(r.sub, 'Tiefstwert heute Nacht 3°');
});

test('Trocken, Regen kommt gleich laut Radar', () => {
  const r = summarize({
    now,
    nowcast: cast([0, 0, 0, 0, 0, 0, 0, 0, 0.6, 1]),
    hourly: hours('2026-12-10T21:00:00+01:00', [0, 0.5]),
    conditionNow: 'cloudy',
  });
  assert.equal(r.headline, 'Regen in ca. 40 Minuten');
});

test('Trocken, Regen erst in Stunden', () => {
  const r = summarize({
    now: new Date('2026-12-10T10:10:00+01:00'),
    nowcast: null,
    hourly: hours('2026-12-10T10:00:00+01:00', [0, 0, 0, 0, 0, 0, 0, 1.2], [3, 4, 5, 6, 7, 7, 6, 5]),
    conditionNow: 'cloudy',
  });
  assert.equal(r.headline, 'Trocken bis ca. 17:00');
  assert.equal(r.sub, 'Höchstwert heute 7°');
});

test('Ganz trocken', () => {
  const dry = hours('2026-12-10T10:00:00+01:00', Array(30).fill(0));
  assert.equal(summarize({ now: new Date('2026-12-10T10:10:00+01:00'), nowcast: null, hourly: dry, conditionNow: 'sunny' }).headline, 'Heute trocken');
  assert.equal(summarize({ now: new Date('2026-12-10T16:10:00+01:00'), nowcast: null, hourly: dry, conditionNow: 'sunny' }).headline, 'Trocken bis morgen');
});

test('Schnee wird als Schnee benannt', () => {
  const r = summarize({
    now,
    nowcast: cast(Array(25).fill(1)),
    hourly: hours('2026-12-10T21:00:00+01:00', [1, 1, 1], [], 'snowy'),
    conditionNow: 'snowy',
  });
  assert.equal(r.headline, 'Schnee hält an');
});

test('Ohne jede Daten kein Absturz', () => {
  const r = summarize({ now, nowcast: null, hourly: [], conditionNow: undefined });
  assert.equal(r.headline, 'Trocken bis morgen');
  assert.equal(r.sub, '');
  assert.equal(summarize({ now, nowcast: [], hourly: null, conditionNow: 'rainy' }).headline, 'Regen hält an');
});

test('Rasterversatz: Köln liegt nordwestlich von Bonn', () => {
  const o = gridOffsetKm(50.7374, 7.0982, 50.9375, 6.9603);
  assert.ok(o.dy < -20 && o.dy > -24, `dy ${o.dy}`);
  assert.ok(o.dx < -7 && o.dx > -12, `dx ${o.dx}`);
  const same = gridOffsetKm(50.7, 7.1, 50.7, 7.1);
  assert.equal(Math.abs(same.dx), 0);
  assert.equal(Math.abs(same.dy), 0);
});

test('Himmelsrichtung', () => {
  assert.equal(compass(0), 'N');
  assert.equal(compass(270), 'W');
  assert.equal(compass(225), 'SW');
  assert.equal(compass(359), 'N');
  assert.equal(compass('NNW'), 'NNW');
  assert.equal(compass(undefined), '');
});

test('Radarantwort lesen und Zeitreihe am Standort bilden', () => {
  const grid = (v) => Array.from({ length: 5 }, () => Array(5).fill(v));
  const json = {
    radar: [
      { timestamp: new Date(at(5)).toISOString(), precipitation_5: grid(10) },
      { timestamp: new Date(at(0)).toISOString(), precipitation_5: grid(0) },
    ],
    latlon_position: { x: 2.3, y: 1.8 },
  };
  const r = parseRadar(json);
  assert.equal(r.w, 5);
  assert.equal(r.frames[0].t, at(0));
  const s = homeSeries(r.frames, r.pos);
  assert.equal(s[0].mmh, 0);
  assert.ok(Math.abs(s[1].mmh - 1.2) < 1e-9);
  assert.equal(bars60(s, now).length, 2);
  assert.equal(parseRadar({ radar: [] }), null);
  assert.equal(parseRadar(null), null);
});

test('Zahlen und Summen', () => {
  assert.equal(fmtNum(5.64, 1), '5,6');
  assert.equal(fmtNum(null), '–');
  assert.equal(sumStatsMeans([{ mean: 1.5 }, { mean: 0.5 }, { mean: null }]), 2);
  assert.equal(sumStatsMeans([]), null);
  assert.equal(next12Hours(hours('2026-12-10T19:00:00+01:00', Array(20).fill(0)), now).length, 13);
});

import { discoverSensors, warningInfo, beaufort, toKmh, uvLevel, sunWindow, dailyBuckets, pressureTrend, tempColor } from '../src/logic.js';

test('Sensoren der OpenWeatherMap-Integration werden gefunden', () => {
  const s = discoverSensors({
    'sensor.openweathermap_humidity': { state: '80', attributes: {} },
    'sensor.openweathermap_uv_index': { state: '1', attributes: {} },
    'sensor.bonn_current_warning_level': { state: '2', attributes: { warning_count: 1 } },
    'sensor.bonn_advance_warning_level': { state: '0', attributes: { warning_count: 0 } },
  });
  assert.equal(s.humidity, 'sensor.openweathermap_humidity');
  assert.equal(s.uv_index, 'sensor.openweathermap_uv_index');
  assert.equal(s.pressure, undefined);
  assert.equal(s.warnings, 'sensor.bonn_current_warning_level');
});

test('Warnung mit höchster Stufe zuerst', () => {
  const w = warningInfo({ state: '3', attributes: { warning_count: 2, warning_1_headline: 'Amtliche WARNUNG vor GLÄTTE', warning_1_level: 1, warning_2_headline: 'Amtliche UNWETTERWARNUNG vor ORKANBÖEN', warning_2_level: 3 } });
  assert.equal(w.level, 3);
  assert.match(w.headline, /ORKAN/);
  assert.equal(w.more, 1);
  assert.equal(warningInfo({ state: '0', attributes: { warning_count: 0 } }), null);
});

test('Wind in Beaufort-Worten', () => {
  assert.equal(beaufort(0), 'Windstill');
  assert.equal(beaufort(26), 'Mäßige Brise');
  assert.equal(beaufort(toKmh(20, 'm/s')), 'Stürmisch');
});

test('UV-Stufen', () => {
  assert.equal(uvLevel(1).name, 'niedrig');
  assert.equal(uvLevel(6.5).name, 'hoch');
  assert.equal(uvLevel(null), null);
});

test('Sonnenstand am Tag und in der Nacht', () => {
  const day = sunWindow(new Date('2026-12-10T12:00:00+01:00'), '2026-12-11T08:22:00+01:00', '2026-12-10T16:28:00+01:00');
  assert.ok(day.progress > 0.4 && day.progress < 0.6);
  assert.equal(new Date(day.rise).getHours(), 8);
  const night = sunWindow(new Date('2026-12-10T21:00:00+01:00'), '2026-12-11T08:22:00+01:00', '2026-12-11T16:28:00+01:00');
  assert.equal(night.progress, null);
  assert.equal(night.tomorrow, true);
});

test('Regen je Tag aus Stundenmitteln', () => {
  const rows = [
    { start: new Date('2026-12-10T03:00:00+01:00').getTime(), mean: 1.5 },
    { start: new Date('2026-12-10T04:00:00+01:00').getTime(), mean: 0.5 },
    { start: '2026-12-08T10:00:00+01:00', mean: 3 },
  ];
  const d = dailyBuckets(rows, now, 7);
  assert.equal(d.length, 7);
  assert.equal(d[6].mm, 2);
  assert.equal(d[4].mm, 3);
});

test('Luftdrucktendenz über 3 Stunden', () => {
  const h = (i, v) => ({ start: now.getTime() - (4 - i) * 3600000, mean: v });
  assert.equal(pressureTrend([h(0, 1010), h(1, 1009), h(2, 1008), h(3, 1007), h(4, 1006)]).word, 'stark fallend');
  assert.equal(pressureTrend([h(3, 1007), h(4, 1007.4)]).dir, 0);
});

test('Temperaturfarben', () => {
  assert.equal(tempColor(0), 'rgb(108,182,255)');
  assert.notEqual(tempColor(20), tempColor(0));
});

import { woRadarUrl, parseOmHourly, parseAir, pollenLevel, aqiLevel, dwdPollen, moonShape } from '../src/logic.js';

test('WetterOnline-Radar auf den Standort', () => {
  assert.equal(woRadarUrl(51.0004, 10.0012), 'https://radar.wo-cloud.com/mobile/wr/compact?wrx=51.000,10.001&wrm=');
});

test('Open-Meteo-Stundenwerte', () => {
  const h = parseOmHourly({ hourly: { time: [1765400400], temperature_2m: [5.2], wind_speed_10m: [18], wind_gusts_10m: [40], precipitation_probability: [70] } });
  assert.equal(h[0].t, 1765400400000);
  assert.equal(h[0].gust, 40);
  assert.equal(h[0].uv, null);
});

test('Pollen jetzt und morgen, Luftqualität', () => {
  const day = (h) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h).getTime() / 1000;
  const a = parseAir({
    current: { european_aqi: 27, birch_pollen: 40, grass_pollen: 0, alder_pollen: null },
    hourly: { time: [day(10), day(14)], birch_pollen: [10, 120], grass_pollen: [0, 3] },
  }, now);
  const birch = a.pollen.find((p) => p.name === 'Birke');
  assert.equal(birch.now, 2);
  assert.equal(birch.tomorrow, 3);
  assert.equal(a.pollen.find((p) => p.name === 'Gräser').tomorrow, 1);
  assert.equal(a.pollen.some((p) => p.name === 'Erle'), false);
  assert.equal(aqiLevel(27).name, 'ordentlich');
  assert.equal(pollenLevel(0, [1, 10, 50]), 0);
});

test('DWD-Pollenflug-Sensoren', () => {
  const p = dwdPollen({ 'sensor.pollenflug_birke_41': { state: '1.5', attributes: { state_tomorrow: 2.5 } }, 'sensor.pollenflug_foo_41': { state: '1', attributes: {} } });
  assert.deepEqual(p, [{ name: 'Birke', now: 2, tomorrow: 3 }]);
});

test('Mondphase', () => {
  assert.deepEqual(moonShape('first_quarter'), { lit: 0.5, waxing: true });
  assert.equal(moonShape('x'), null);
});

import { pickPlaces, absHumidity, hints, lightning, distKm } from '../src/logic.js';

test('Orte aus OpenStreetMap auswählen', () => {
  const home = { lat: 50.7374, lon: 7.0982 };
  const p = pickPlaces({ elements: [
    { lat: 50.7374, lon: 7.0982, tags: { name: 'Bonn', place: 'city', population: '330000' } },
    { lat: 50.9375, lon: 6.9603, tags: { name: 'Köln', place: 'city', population: '1080000' } },
    { lat: 50.7998, lon: 7.2075, tags: { name: 'Siegburg', place: 'town', population: '41000' } },
    { lat: 50.75, lon: 7.12, tags: { name: 'Vorort', place: 'town' } },
    { lat: 50.94, lon: 6.965, tags: { name: 'Köln-Mitte', place: 'town' } },
  ] }, home);
  assert.deepEqual(p.map((x) => x.name), ['Köln', 'Siegburg']);
  assert.ok(Math.abs(distKm(50.7374, 7.0982, 50.9375, 6.9603) - 24.4) < 1);
});

test('Absolute Feuchte', () => {
  assert.ok(Math.abs(absHumidity(20, 50) - 8.6) < 0.2);
  assert.equal(absHumidity(null, 50), null);
});

const hh = (start, temps, mm = []) => temps.map((t, i) => ({ datetime: new Date(new Date(start).getTime() + i * 3600000).toISOString(), temperature: t, precipitation: mm[i] ?? 0, precipitation_probability: mm[i] ? 80 : 5 }));

test('Hinweis Glätte und Frost', () => {
  const eve = new Date('2026-12-15T20:10:00+01:00');
  const h1 = hints({ now: eve, hourly: hh('2026-12-15T20:00:00+01:00', [3, 2, 1, 0, -1, -1, -1, -1, -1, 0, 1, 1, 2], [0, 0.3]), outHum: 85 });
  assert.equal(h1[0].kind, 'ice');
  const h2 = hints({ now: eve, hourly: hh('2026-12-15T20:00:00+01:00', [3, 2, 1, 0, -2, -2, -2, -2, -2, -1, 0, 1, 2]), outHum: 70 });
  assert.equal(h2[0].kind, 'frost');
});

test('Hinweis Wäsche und Lüften', () => {
  const noon = new Date('2026-06-15T11:10:00+02:00');
  const h = hints({ now: noon, hourly: hh('2026-06-15T11:00:00+02:00', [20, 21, 22, 22, 21]), outTemp: 21, outHum: 50, inTemp: 22, inHum: 65 });
  assert.deepEqual(h.map((x) => x.kind), ['laundry', 'air']);
  const wet = hints({ now: noon, hourly: hh('2026-06-15T11:00:00+02:00', [20, 21, 22, 22], [0, 0.5]), outTemp: 21, outHum: 50 });
  assert.equal(wet.length, 0);
});

test('Gewitter aus Blitzortung', () => {
  const home = { lat: 51.0, lon: 10.0 };
  const t = (min) => new Date(now.getTime() - min * 60000).toISOString();
  const g = (id, lat, min) => [`geo_location.lightning_strike_${id}`, { state: '0', attributes: { source: 'blitzortung', latitude: lat, longitude: 10.0, publication_date: t(min) } }];
  const states = Object.fromEntries([g(1, 51.25, 25), g(2, 51.24, 20), g(3, 51.1, 5), g(4, 51.09, 2), g(5, 52.25, 90), ['sensor.x', { state: '1', attributes: {} }]]);
  const l = lightning(states, now, home);
  assert.equal(l.count, 4);
  assert.equal(l.trend, -1);
  assert.ok(l.nearest > 9 && l.nearest < 11);
  assert.equal(lightning({}, now, home), null);
});

import { stormInfo, dir8 } from '../src/logic.js';

test('Blitz-Kachel: nur im Umkreis, Richtung, Zug und Verlauf', () => {
  const now = new Date('2026-07-10T16:40:00+02:00');
  const home = { lat: 51.0, lon: 10.0 };
  const t = (min) => new Date(now.getTime() - min * 60000).toISOString();
  // Zelle zieht nach Osten: alte Blitze westlich, junge östlich
  const g = (id, lon, min) => [`geo_location.lightning_strike_${id}`, { state: '0', attributes: { source: 'blitzortung', latitude: 51.0, longitude: lon, publication_date: t(min) } }];
  const states = Object.fromEntries([g(1, 10.06, 25), g(2, 10.07, 24), g(3, 10.06, 22), g(4, 10.16, 4), g(5, 10.17, 3), g(6, 10.16, 2), g(7, 11.06, 1)]);
  const l = lightning(states, now, home);
  const s = stormInfo(l.strikes, home, 30, 30);
  assert.equal(s.count, 6); // der Blitz 75 km weg zählt nicht
  assert.equal(s.nearest.dir, 'O');
  assert.ok(s.nearest.dist > 10 && s.nearest.dist < 12);
  assert.equal(s.move.dir, 'O');
  assert.ok(s.move.kmh > 15 && s.move.kmh < 40);
  assert.equal(s.bins.length, 30);
  assert.equal(s.bins.reduce((a, b) => a + b, 0), 6);
  assert.equal(s.cnt15, 3);
  assert.equal(stormInfo(l.strikes, home, 3, 30), null);
  assert.equal(stormInfo(l.strikes, home, 30, 1), null);
  assert.equal(dir8(0, 1), 'N');
  assert.equal(dir8(-1, -1), 'SW');
});

test('Blitz-Kachel: Himmelsrichtung nach Norden', () => {
  const home = { lat: 51.0, lon: 10.0 };
  const s = stormInfo([{ lat: 51.19, lon: 9.82, age: 2, dist: 24 }], home, 30, 30);
  assert.equal(s.nearest.dir, 'NW');
  assert.ok(s.strikes[0].y > 0);
});
