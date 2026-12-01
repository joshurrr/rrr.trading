'use strict';
const { test, expect } = require('@playwright/test');

const stationUrl = 'https://stream.radiorrr.com/radio.mp3';
const sampleRate = 8000;
const pcm = Buffer.alloc(44 + sampleRate * 2 * 10);
pcm.write('RIFF');
pcm.writeUInt32LE(pcm.length - 8, 4);
pcm.write('WAVEfmt ', 8);
pcm.writeUInt32LE(16, 16);
pcm.writeUInt16LE(1, 20);
pcm.writeUInt16LE(1, 22);
pcm.writeUInt32LE(sampleRate, 24);
pcm.writeUInt32LE(sampleRate * 2, 28);
pcm.writeUInt16LE(2, 32);
pcm.writeUInt16LE(16, 34);
pcm.write('data', 36);
pcm.writeUInt32LE(pcm.length - 44, 40);

test.use({ viewport: { width: 1023, height: 982 } });

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, route => route.fulfill({ status: 503, json: {} }));
});

for (const failFirstRequest of [false, true]) {
  test(failFirstRequest ? 'one click retries a failed radio startup' : 'first click plays the direct station URL', async ({ page }) => {
    const requests = [];
    await page.route(`${stationUrl}**`, route => {
      requests.push(route.request().url());
      if (failFirstRequest && requests.length === 1) return route.abort();
      return route.fulfill({ contentType: 'audio/wav', body: pcm });
    });

    await page.goto('/');
    const audio = page.locator('#radio-audio');
    const status = page.locator('#radio-status');
    const toggle = page.locator('#radio-toggle');
    await expect(status).toHaveText('Live trading music');
    expect(await audio.evaluate(element => element.paused)).toBe(true);
    expect(requests).toEqual([]);

    await toggle.click();
    await expect.poll(() => audio.evaluate(element => element.currentTime)).toBeGreaterThan(0);
    await expect(status).toHaveText('Live audio playing');
    expect(requests[0]).toBe(stationUrl);
    expect(requests).toHaveLength(failFirstRequest ? 2 : 1);
    if (failFirstRequest) expect(new URL(requests[1]).searchParams.has('reconnect')).toBe(true);

    await toggle.click();
    await expect(status).toHaveText('Paused · Press play');
    await toggle.click();
    await expect(status).toHaveText('Live audio playing');
    expect(requests).toHaveLength(failFirstRequest ? 2 : 1);
  });
}

test('shows a visible retry prompt when both connection attempts fail', async ({ page }) => {
  let connections = 0;
  await page.route(`${stationUrl}**`, route => {
    connections++;
    return connections <= 2 ? route.abort() : route.fulfill({ contentType: 'audio/wav', body: pcm });
  });
  await page.goto('/');
  const status = page.locator('#radio-status');
  const toggle = page.locator('#radio-toggle');
  await toggle.click();
  await expect(status).toHaveText('Stream unavailable · Retry');
  await expect(status).toBeVisible();
  await expect(toggle).toHaveAccessibleName('Play Radio RRR');
  expect(connections).toBe(2);
  await toggle.click();
  await expect(status).toHaveText('Live audio playing');
  expect(connections).toBe(3);
});
