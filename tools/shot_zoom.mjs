#!/usr/bin/env node
/**
 * Capture zoom_ before/after shots for ctrl+wheel pinch and two-finger touch pinch.
 * Usage: node tools/shot_zoom.mjs --url http://127.0.0.1:4173/?autotest=1&paused=1
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const url =
  arg('--url', 'http://127.0.0.1:4173/?autotest=1&scenario=1936&country=GER&paused=1');
const outDir = arg('--dir', 'shots');
const w = Number(arg('--w', '1440'));
const h = Number(arg('--h', '900'));
const START = { x: 1880, y: 1580, zoom: 0.72 };

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    `--window-size=${w},${h}`,
  ],
});

const errors = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, hasTouch: true });
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(url, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => window.__MERIDIAN_READY__ === true, { timeout: 60000 });
  await sleep(400);

  // Dismiss any telegraph / dispatch modal so it does not cover the map.
  await page.evaluate(() => {
    for (const btn of document.querySelectorAll('button, [role="button"]')) {
      const t = (btn.textContent || '').trim();
      if (t === '关闭' || t === '忽略' || t === '稍后' || t === '×' || t === '✕') {
        btn.click();
      }
    }
  });

  async function resetCam() {
    await page.evaluate((c) => {
      window.__MERIDIAN_DEBUG__?.setCamera(c.x, c.y, c.zoom);
    }, START);
    await sleep(250);
  }

  async function zoomNow() {
    return page.evaluate(() => window.__MERIDIAN_DEBUG__?.getCamera()?.zoom ?? 0);
  }

  async function shot(name) {
    const dest = path.join(outDir, name);
    fs.mkdirSync(path.dirname(path.resolve(dest)), { recursive: true });
    await sleep(200);
    await page.screenshot({ path: dest, type: 'png' });
    console.log(`[shot] ${dest} zoom=${(await zoomNow()).toFixed(3)}`);
  }

  await resetCam();
  const z0 = await zoomNow();
  await shot('zoom_ctrl_wheel_before.png');

  await page.evaluate(() => {
    const canvas = document.querySelector('#map-root canvas');
    if (!canvas) throw new Error('map canvas missing');
    const r = canvas.getBoundingClientRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    for (let i = 0; i < 6; i++) {
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          deltaX: 0,
          deltaY: -16,
          deltaMode: 0,
          clientX: cx,
          clientY: cy,
        }),
      );
    }
  });
  await sleep(300);
  const z1 = await zoomNow();
  if (Math.abs(z1 - z0) < 0.05) {
    throw new Error(`ctrl+wheel did not change zoom (was ${z0}, now ${z1})`);
  }
  await shot('zoom_ctrl_wheel_after.png');
  console.log(`[shot] ctrl+wheel zoom ${z0.toFixed(3)} → ${z1.toFixed(3)}`);

  await resetCam();
  const z2 = await zoomNow();
  await shot('zoom_pinch_before.png');

  // Dispatch two touch-pointer events on the canvas (CDP touch events can hang
  // in this headless/SwiftShader setup). This exercises the same MapStage path
  // as a real two-finger pinch.
  await page.evaluate(() => {
      const canvas = document.querySelector('#map-root canvas');
      if (!canvas) throw new Error('map canvas missing');
      const r = canvas.getBoundingClientRect();
      const midX = r.left + r.width * 0.5;
      const midY = r.top + r.height * 0.5;
      const fire = (type, id, x, y, extra = {}) => {
        canvas.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: id,
            pointerType: 'touch',
            isPrimary: id === 1,
            clientX: x,
            clientY: y,
            button: 0,
            buttons: 1,
            ...extra,
          }),
        );
      };
      const startSpan = 120;
      const endSpan = 260;
      fire('pointerdown', 1, midX - startSpan, midY);
      fire('pointerdown', 2, midX + startSpan, midY);
      for (let i = 1; i <= 8; i++) {
        const span = startSpan + ((endSpan - startSpan) * i) / 8;
        fire('pointermove', 1, midX - span, midY);
        fire('pointermove', 2, midX + span, midY);
      }
      fire('pointerup', 1, midX - endSpan, midY, { buttons: 0 });
      fire('pointerup', 2, midX + endSpan, midY, { buttons: 0 });
    });
  await sleep(300);
  const z3 = await zoomNow();
  if (Math.abs(z3 - z2) < 0.05) {
    throw new Error(`touch pinch did not change zoom (was ${z2}, now ${z3})`);
  }
  await shot('zoom_pinch_after.png');
  console.log(`[shot] touch pinch zoom ${z2.toFixed(3)} → ${z3.toFixed(3)}`);

  if (errors.length) {
    console.error('[shot] console/page errors:');
    for (const e of errors) console.error('  -', e);
    process.exitCode = 1;
  } else {
    console.log('[shot] 0 console/page errors');
  }
} finally {
  await browser.close();
}
