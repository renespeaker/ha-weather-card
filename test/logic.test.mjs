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
