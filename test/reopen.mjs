// Prüft im Browser: Radar-Kachel ist nach Verlassen und erneutem Öffnen der Ansicht noch gefüllt.
// Home Assistant hängt dieselbe Karte dabei aus und wieder ein. Aufruf: node test/reopen.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const card = readFileSync('dist/ha-weather-card.js', 'utf8');
const browser = await chromium.launch();
let failed = false;
for (const src of ['wetteronline', 'dwd', 'blitze']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1024 } });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.includes('brightsky')) {
      const grid = Array.from({ length: 80 }, () => Array(80).fill(0));
      const now = Date.now();
      return route.fulfill({ json: { radar: [-5, 0, 5].map((m) => ({ timestamp: new Date(now + m * 60000).toISOString(), precipitation_5: grid })), latlon_position: { x: 39.5, y: 39.5 } } });
    }
    if (url.includes('wo-cloud')) return route.fulfill({ contentType: 'text/html', body: 'Radar' });
    if (url === 'http://preview.local/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="w"></div>' });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://preview.local/');
  await page.addScriptTag({ content: card });
  const filled = () => page.evaluate(() => {
    const box = window.el.shadowRoot.getElementById('rbox');
    return !!box.querySelector('iframe, canvas, svg');
  });
  await page.evaluate((s) => {
    const el = (window.el = document.createElement('ha-weather-card'));
    el.setConfig({ entity: 'weather.x', height: '1024px', auto_places: false, open_meteo: false, radar_source: s === 'blitze' ? 'dwd' : s });
    document.getElementById('w').appendChild(el);
    el.hass = { states: { 'weather.x': { state: 'cloudy', attributes: { temperature: 5 } } }, entities: {}, config: { latitude: 51, longitude: 10, unit_system: {} }, themes: {}, language: 'de', callWS: async () => null, connection: { subscribeMessage: async () => () => {} } };
  }, src);
  await page.waitForTimeout(800);
  if (src === 'blitze') {
    await page.locator('ha-weather-card').getByRole('button', { name: 'Blitze', exact: true }).click();
    await page.waitForTimeout(300);
  }
  const first = await filled();
  await page.evaluate(() => { const w = document.getElementById('w'); window.el.remove(); w.appendChild(window.el); });
  await page.waitForTimeout(800);
  const again = await filled();
  if (!first || !again) failed = true;
  console.log(`${src}: beim Öffnen ${first ? 'gefüllt' : 'LEER'}, beim Wiederkommen ${again ? 'gefüllt' : 'LEER'}`);
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
