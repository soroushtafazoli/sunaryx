import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';

const [url, tooling, output, ...options] = process.argv.slice(2);
assert(
  url && tooling && output,
  'Usage: node tools/check-demo.mjs <preview-url> <Playwright install directory> <image directory> [--history-only] [--history-video]',
);
const origin = new URL(url).origin;
assert(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Use a local static preview');
const { chromium } = createRequire(resolve(tooling, 'package.json'))('playwright-core');
await mkdir(output, { recursive: true });

const scenarios = {
  sunny: '12:15',
  cloudy: '12:15',
  'grid-outage': '17:30',
  night: '21:00',
};
const routes = {
  '/': '.hero .hero-now .v',
  '/history': '.kpi-grid .v',
  '/battery': '.runtime-status',
  '/devices': '.events-card .event-group',
  '/settings': '#plant h2',
};
const scenarioTrigger = (page) => page.locator('.demo-controls .scenario-trigger');
async function selectScenario(page, scenario) {
  await scenarioTrigger(page).click();
  await page.locator(`[role="option"][data-scenario="${scenario}"]`).click();
}
const desktop = { width: 1600, height: 1000 };
const mobile = { width: 390, height: 844 };
const browser = await chromium.launch({ channel: 'chrome' });
const contexts = [];
const problems = [];
const requests = new Set();
let checks = 0;

async function newContext(viewport, reducedMotion = 'reduce', options = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    reducedMotion,
    colorScheme: 'light',
    ...options,
  });
  contexts.push(context);
  context.on('request', (request) => {
    const target = new URL(request.url());
    if (['data:', 'blob:'].includes(target.protocol)) return;
    requests.add(target.pathname);
    const staticPath =
      Object.hasOwn(routes, target.pathname) ||
      target.pathname === '/settings' ||
      target.pathname === '/favicon.svg' ||
      target.pathname.startsWith('/assets/');
    if (target.origin !== origin || !staticPath || request.method() !== 'GET')
      problems.push('Unexpected request ' + request.method() + ' ' + request.url());
  });
  context.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText;
    // Chrome can cancel a redundant favicon load during fast, repeated route changes.
    if (failure === 'net::ERR_ABORTED' && new URL(request.url()).pathname === '/favicon.svg') return;
    problems.push(`Failed request ${request.url()} (${failure})`);
  });
  return context;
}

async function newPage(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('websocket', (socket) => problems.push('Unexpected WebSocket ' + socket.url()));
  return page;
}

async function ready(page, path) {
  await page.locator(routes[path]).first().waitFor({ state: 'visible' });
  await page.locator('main .state').first().waitFor({ state: 'hidden' });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const notices = await page.locator('main .state, main .data-notice[role="status"]').allTextContents();
  assert.deepEqual(notices, [], 'No loading, error or stale notices');
}

async function visit(page, path, scenario, lang = 'en', params = {}) {
  const query = new URLSearchParams({ site: 'isfahan', scenario, lang, ...params });
  const response = await page.goto(origin + path + '?' + query, {
    waitUntil: 'load',
  });
  assert.equal(response.status(), 200);
  await ready(page, path);
  assert.equal(await scenarioTrigger(page).getAttribute('data-scenario'), scenario);
  assert.equal(
    await page.locator('.demo-controls time').getAttribute('datetime'),
    '2026-11-18T' + scenarios[scenario] + ':00+03:30',
  );
  assert.equal(await page.locator('html').getAttribute('dir'), lang === 'fa' ? 'rtl' : 'ltr');
  assert.match(
    await page.locator('.demo-controls [data-state="demo"]').innerText(),
    lang === 'fa' ? /دادهٔ شبیه‌سازی‌شده/ : /synthetic data/,
  );
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'No horizontal page overflow',
  );
  checks++;
}

const screenshots = new Set();
async function capture(page, name, fullPage = false, focusOn = null) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    if (
      !document.querySelector('.scenario-trigger[aria-expanded="true"]') &&
      document.activeElement instanceof HTMLElement
    )
      document.activeElement.blur();
    window.scrollTo(0, 0);
  });
  if (focusOn)
    await page.locator(focusOn).evaluate((element) => {
      window.scrollBy(0, element.getBoundingClientRect().top - 100);
    });
  screenshots.add(name);
  return page.screenshot({
    path: join(output, name + '.png'),
    fullPage,
    animations: 'disabled',
    caret: 'hide',
  });
}

const historicalDate = '2026-10-01';
const plot = (page) => page.locator('.history-day-detail .dayc');
async function moveToHour(page, hour, click = false) {
  await plot(page).scrollIntoViewIfNeeded();
  const { x, y, width, height } = await plot(page).boundingBox();
  await page.mouse.move(x + (hour / 24) * width, y + height * 0.65);
  if (click) {
    await page.mouse.down();
    await page.mouse.up();
  }
}
async function fitsViewport(page, element) {
  const { x, y, width, height } = await element.boundingBox();
  const viewport = page.viewportSize();
  assert(x >= 0 && y >= 0 && x + width <= viewport.width && y + height <= viewport.height);
}
async function interactionImage(page, name, animations = 'disabled') {
  screenshots.add(name);
  return page.screenshot({
    path: join(output, name + '.png'),
    animations,
    caret: 'hide',
  });
}
async function tooltipAppearance(tooltip) {
  await tooltip.waitFor();
  return tooltip.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      color: style.color,
      border: style.borderColor,
      shadow: style.boxShadow,
      radius: style.borderRadius,
      font: style.fontSize,
      padding: style.padding,
      motion: style.transitionDuration,
    };
  });
}

async function sharedTooltipChecks() {
  const page = await newPage(await newContext(desktop));
  const tip = page.getByRole('tooltip');
  for (const [theme, scenario, sky, background] of [
    ['Light', 'night', 'day', 'rgb(255, 255, 255)'],
    ['Dark', 'sunny', 'night', 'rgb(17, 26, 44)'],
    ['Follow the sky', 'night', 'night', 'rgb(17, 26, 44)'],
  ]) {
    await visit(page, '/settings', scenario);
    await page.getByRole('button', { name: theme, exact: true }).click();
    await visit(page, '/', scenario);
    assert.equal(await page.locator('#zen').getAttribute('data-sky'), sky);
    await page.locator('.sky-inspect').focus();
    const reference = await tooltipAppearance(tip);
    assert.equal(reference.background, background);
    assert.equal(reference.motion, '0s');
    assert.equal((await tip.locator('.chart-tooltip-row[data-tone]').count()) > 0, true);
    await fitsViewport(page, tip);
    if (theme !== 'Follow the sky') await interactionImage(page, 'live-tooltip-' + sky);

    await visit(page, '/history', scenario, 'en', { period: 'day', date: historicalDate });
    await moveToHour(page, 8.5);
    assert.deepEqual(await tooltipAppearance(tip), reference);
    await fitsViewport(page, tip);
    if (theme !== 'Follow the sky') await interactionImage(page, 'history-tooltip-' + sky);

    for (const period of ['week', 'month', 'year']) {
      await visit(page, '/history', scenario, 'en', { period, date: historicalDate });
      await page.locator('.history-metric-card button.col').first().hover();
      assert.deepEqual(await tooltipAppearance(tip), reference);
      if (period === 'month') {
        await page.locator('.heat-g [data-date="2026-10-01"]').hover();
        assert.deepEqual(await tooltipAppearance(tip), reference);
      }
    }

    if (theme !== 'Follow the sky') {
      await visit(page, '/devices', 'sunny');
      const bar = page.locator('.spark7 [role="img"]').first();
      await bar.focus();
      assert.deepEqual(await tooltipAppearance(tip), reference);
      assert.equal(await tip.innerText(), await bar.getAttribute('aria-label'));
      await bar.press('Escape');
      await tip.waitFor({ state: 'hidden' });
    }
    checks++;
  }
  await page.close();
}

async function freezeTransition(page, name) {
  await page
    .locator('.history-metric-card > .history-chart-enter:not(.history-day-detail)')
    .evaluate((element) => {
      const main = element.closest('main');
      const chart = element.getAnimations()[0];
      if (!chart || chart.effect.getTiming().duration !== 310)
        throw Error('Expected History chart transition');
      for (const animation of main.getAnimations({ subtree: true })) {
        if (animation.playState !== 'running') continue;
        animation.pause();
        animation.currentTime = Math.min(115, animation.effect.getComputedTiming().endTime);
      }
    });
  await interactionImage(page, name, 'allow');
  await page.evaluate(() => {
    for (const animation of document.getAnimations())
      if (animation.playState === 'paused') animation.finish();
  });
}

async function historyChecks(page, animated) {
  await visit(page, '/history', 'sunny', 'en', {
    period: 'day',
    date: historicalDate,
  });
  await plot(page).waitFor();
  await page.locator('.history-day-detail').evaluate((element) => {
    window.scrollBy(0, element.getBoundingClientRect().top - 180);
  });
  const chartTip = page.getByRole('tooltip');
  const kpis = page.locator('.kpi-grid');
  const totals = await kpis.innerText();
  await moveToHour(page, 8.5, true);
  await chartTip.getByText('Synthetic data', { exact: true }).waitFor();
  assert.match(await chartTip.innerText(), /08:30[\s\S]+Clear sky \(estimate\)[\s\S]+Grid export/);
  assert.equal(await plot(page).getAttribute('aria-pressed'), 'true');
  assert((await plot(page).locator('.history-point').count()) >= 2);
  assert((await chartTip.boundingBox()).x > (await plot(page).locator('.history-crosshair').boundingBox()).x);
  await page.mouse.move(0, 0);
  await fitsViewport(page, chartTip);
  await interactionImage(page, '18-history-day-crosshair');
  await plot(page).press('ArrowRight');
  assert.match(await chartTip.innerText(), /08:35/);
  await plot(page).press('Escape');
  await chartTip.waitFor({ state: 'hidden' });
  assert.equal(await plot(page).getAttribute('aria-pressed'), 'false');
  assert.equal(await plot(page).locator('.history-crosshair').count(), 0);
  assert.equal(await page.getByRole('slider').count(), 0);
  assert.equal(
    await page.locator('.history-day-detail').evaluate((detail) => detail.lastElementChild.className),
    'cap',
  );
  const peak = (await page.locator('.history-day-detail .cap').innerText()).match(
    /Peak [\d.]+ kW at (\d\d):(\d\d)/,
  );
  await moveToHour(page, Number(peak[1]) + Number(peak[2]) / 60);
  await interactionImage(page, '20-history-peak-tooltip');
  await moveToHour(page, 15, true);
  assert.match(await chartTip.innerText(), /Backup load[\s\S]+Grid status\s+Outage/);
  assert.equal(await kpis.innerText(), totals);
  await interactionImage(page, '21-history-outage-tooltip');
  await page.getByRole('button', { name: 'Next day' }).click();
  await page.waitForURL(/date=2026-10-02/);
  await chartTip.waitFor({ state: 'hidden' });
  await plot(page).waitFor();
  await moveToHour(page, 8.5, true);
  await selectScenario(page, 'cloudy');
  await page.waitForURL(/scenario=cloudy/);
  await chartTip.waitFor({ state: 'hidden' });
  assert.equal(new URL(page.url()).searchParams.get('date'), '2026-10-02');
  checks++;

  await visit(page, '/history', 'sunny', 'en', { period: 'day' });
  await plot(page).waitFor();
  await moveToHour(page, 9.5);
  assert.match(await chartTip.innerText(), /No telemetry in this interval/);
  assert.equal(await plot(page).locator('.history-point').count(), 0);
  await moveToHour(page, 18);
  assert.match(await chartTip.innerText(), /Outside the observation window/);
  await plot(page).press('End');
  assert.match(await chartTip.innerText(), /12:15/);
  await visit(page, '/history', 'sunny', 'en', {
    period: 'day',
    date: '2026-10-09',
  });
  await page.locator('.history-day-detail .nodata').waitFor();
  assert.equal(await plot(page).count(), 0);
  assert.equal(await page.getByRole('slider').count(), 0);
  checks++;

  await visit(page, '/history', 'sunny', 'en', {
    period: 'month',
    date: historicalDate,
  });
  const dayCell = page.locator('.heat-g [data-date="2026-10-01"]');
  await dayCell.hover();
  assert.match(
    await chartTip.innerText(),
    /Thursday,? 1 October 2026[\s\S]+Specific yield[\s\S]+Synthetic data/,
  );
  await fitsViewport(page, chartTip);
  await interactionImage(page, '25-history-calendar-tooltip');
  for (const [date, text] of [
    ['2026-10-09', 'Daily production unavailable'],
    ['2026-11-18', 'Partial day'],
    ['2026-04-04', 'Before monitoring began'],
    ['2026-12-01', 'Future date'],
  ]) {
    await page.locator('.heat-g [data-date="' + date + '"]').focus();
    assert.match(await chartTip.innerText(), new RegExp(text));
  }
  await dayCell.focus();
  await dayCell.press('ArrowRight');
  assert.match(await chartTip.innerText(), /Friday,? 2 October/);
  await page.keyboard.press('Escape');
  await chartTip.waitFor({ state: 'hidden' });
  assert.equal(
    await page
      .locator('.history-chart-enter')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    'none',
  );
  assert.equal(
    await page
      .locator('.history-period')
      .evaluate((el) => getComputedStyle(el, '::before').transitionDuration),
    '0s',
  );
  checks++;

  await visit(animated, '/history', 'sunny', 'en', {
    period: 'day',
    date: historicalDate,
  });
  const nav = animated.locator('.history-header .ph-r');
  const baseline = (await nav.boundingBox()).y;
  const choosePeriod = async (period) => {
    const button = nav.getByRole('button', { name: period, exact: true });
    await button.click();
    await nav.getByRole('button', { name: period, exact: true, pressed: true }).waitFor();
  };
  await choosePeriod('Week');
  await freezeTransition(animated, '22-history-day-to-week');
  assert.equal((await nav.boundingBox()).y, baseline);
  for (const period of ['Week', 'Month', 'Year']) {
    await choosePeriod(period);
    if (period === 'Year') await freezeTransition(animated, '23-history-month-to-year');
    const bar = animated.locator('.history-metric-card button.col').first();
    await bar.focus();
    await animated.getByRole('tooltip').getByText('Synthetic data').waitFor();
    await fitsViewport(animated, animated.getByRole('tooltip'));
    await bar.press('Escape');
    await animated.getByRole('tooltip').waitFor({ state: 'hidden' });
  }
  await animated.getByLabel('Chart metric').selectOption('income');
  await animated.locator('.history-metric-head').getByRole('heading', { name: 'Estimated income' }).waitFor();
  assert.equal(await animated.locator('.history-metric-head h2').innerText(), 'Estimated income');
  assert.equal(await animated.locator('.history-metric-card .chart .gl.base > span').innerText(), 'toman');
  await freezeTransition(animated, '24-history-production-to-income');
  const calendarCell = animated.locator('.heat-g [data-date="2026-10-01"]');
  await animated.getByLabel('Chart metric').selectOption('production');
  await calendarCell.click();
  await animated.waitForURL(/period=day/);
  await animated.waitForFunction(() => window.scrollY < 2);
  assert.equal(await calendarCell.getAttribute('aria-current'), 'date');
  await interactionImage(animated, '26-history-calendar-to-day');
  checks++;

  const touch = await newPage(await newContext(mobile, 'reduce', { hasTouch: true, isMobile: true }));
  await visit(touch, '/history', 'night', 'fa', {
    period: 'month',
    date: historicalDate,
  });
  const rtlCell = touch.locator('.heat-g [data-date="2026-10-01"]');
  await rtlCell.tap();
  const rtlTip = touch.getByRole('tooltip');
  assert.equal(await rtlTip.getAttribute('dir'), 'rtl');
  assert.match(await rtlTip.innerText(), /دادهٔ ساختگی/);
  assert.equal(await touch.locator('#zen').getAttribute('data-sky'), 'night');
  await fitsViewport(touch, rtlTip);
  await interactionImage(touch, '27-history-calendar-fa-touch');
  assert.equal(new URL(touch.url()).searchParams.get('period'), 'month');
  await rtlCell.tap();
  await touch.waitForURL(/period=day/);
  await plot(touch).tap({ position: { x: 120, y: 170 } });
  assert.equal(await plot(touch).getAttribute('aria-pressed'), 'true');
  await fitsViewport(touch, rtlTip);
  await interactionImage(touch, '28-history-day-fa-touch');
  await plot(touch).tap({ position: { x: 120, y: 170 } });
  await rtlTip.waitFor({ state: 'hidden' });
  await touch.close();
  checks++;
}

async function recordHistory(page) {
  await visit(page, '/history', 'sunny', 'en', {
    period: 'day',
    date: historicalDate,
  });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ data, at: metadata.timestamp });
    void cdp.send('Page.screencastFrameAck', { sessionId });
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 78,
    maxWidth: 1280,
    maxHeight: 800,
  });
  try {
    await page.waitForTimeout(380);
    for (const period of ['Week', 'Month', 'Year']) {
      await page.getByRole('button', { name: period, exact: true }).click();
      await page.waitForTimeout(480);
    }
    await page.getByLabel('Chart metric').selectOption('income');
    await page.waitForTimeout(600);
    await page.getByLabel('Chart metric').selectOption('production');
    await page.locator('.heat-g [data-date="2026-10-01"]').click();
    await page.waitForFunction(() => window.scrollY < 2);
    await plot(page).scrollIntoViewIfNeeded();
    await moveToHour(page, 8.5, true);
    await page.waitForTimeout(500);
    await plot(page).press('Escape');
    await moveToHour(page, 15, true);
    await page.waitForTimeout(700);
    await page.waitForTimeout(180);
  } finally {
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
  }
  assert(frames.length > 10, 'Expected motion frames from Chrome');
  // Encode the actual screencast frames locally using Chrome's built-in WebM encoder.
  const encoder = await browser.newPage();
  try {
    const data = await encoder.evaluate(async (frames) => {
      const images = await Promise.all(
        frames.map(async ({ data }) => {
          const img = new Image();
          img.src = 'data:image/jpeg;base64,' + data;
          await img.decode();
          return img;
        }),
      );
      const canvas = document.createElement('canvas');
      canvas.width = images[0].width;
      canvas.height = images[0].height;
      const drawing = canvas.getContext('2d');
      const stream = canvas.captureStream(0);
      const track = stream.getVideoTracks()[0];
      const recorder = new MediaRecorder(stream, {
        mimeType: 'video/webm;codecs=vp8',
        videoBitsPerSecond: 4_000_000,
      });
      const chunks = [];
      recorder.ondataavailable = (event) => chunks.push(event.data);
      const finished = new Promise((resolve) => {
        recorder.onstop = resolve;
      });
      recorder.start();
      for (let i = 0; i < frames.length; i++) {
        drawing.drawImage(images[i], 0, 0);
        track.requestFrame();
        const next = frames[i + 1];
        const delay = next ? Math.min(650, Math.max(12, (next.at - frames[i].at) * 1000)) : 450;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      recorder.stop();
      await finished;
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(new Blob(chunks, { type: 'video/webm' }));
      });
    }, frames);
    const clip = Buffer.from(data, 'base64');
    assert.equal(clip.subarray(0, 4).toString('hex'), '1a45dfa3');
    await writeFile(join(output, 'history-motion.webm'), clip);
    console.log('Recorded History motion from ' + frames.length + ' Chrome frames.');
  } finally {
    await encoder.close();
  }
}

async function fullDemoChecks() {
  const context = await newContext(desktop);
  const page = await newPage(context);
  await page.goto(origin);
  await ready(page, '/');
  assert.equal(await scenarioTrigger(page).getAttribute('data-scenario'), 'sunny');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.match(
    await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),
    /connect-src 'none'/,
  );
  checks++;

  const trigger = scenarioTrigger(page);
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  const listbox = page.getByRole('listbox', { name: 'Demo scenario' });
  assert(await listbox.evaluate((element) => element === document.activeElement));
  assert.equal(
    await listbox.getByRole('option', { selected: true }).innerText(),
    'Sunny day\nHigh solar production',
  );
  assert.equal(await listbox.evaluate((element) => getComputedStyle(element).transitionDuration), '0s');
  await page.keyboard.press('Escape');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert(await trigger.evaluate((element) => element === document.activeElement));
  await trigger.click();
  await page.locator('.demo-controls time').click();
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await listbox.waitFor();
  await listbox.press('End');
  await listbox.press('ArrowUp');
  await listbox.press('Enter');
  await page.waitForURL(/scenario=grid-outage/);
  await ready(page, '/');
  await page.locator('.hero .gchip[data-s="outage"]').waitFor();
  await page.locator('header nav a[href="/battery"]').click();
  await ready(page, '/battery');
  await page.reload();
  await ready(page, '/battery');
  assert.equal(await trigger.getAttribute('data-scenario'), 'grid-outage');
  assert.equal(await page.getByLabel('Plant location').inputValue(), 'phoenix');
  assert.match(await page.locator('main').innerText(), /49 min/);
  await visit(page, '/battery', 'grid-outage');
  assert.equal(await page.getByLabel('Plant location').inputValue(), 'isfahan');
  assert.match(await page.locator('main').innerText(), /54 min/);
  const estimator = page.getByRole('region', {
    name: 'Backup runtime estimator',
  });
  const baseline = await estimator.getByLabel('Simulated charge (%)').inputValue();
  await estimator.getByRole('radio', { name: /Typical/ }).focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await estimator.locator('.runtime-status').innerText(), 'Limited');
  assert.equal(
    await estimator.locator('dt', { hasText: 'Estimated runtime' }).locator('+ dd').innerText(),
    '—',
  );
  await estimator.getByLabel('Simulated charge (%)').fill('25');
  await estimator.getByRole('button', { name: 'Reset simulation' }).click();
  assert.equal(await estimator.getByLabel('Simulated charge (%)').inputValue(), baseline);
  checks++;

  await visit(page, '/', 'sunny');
  await page.locator('header nav a[href="/history"]').click();
  await ready(page, '/history');
  await selectScenario(page, 'night');
  await page.goBack();
  await ready(page, '/');
  assert.equal(new URL(page.url()).searchParams.get('scenario'), 'sunny');
  assert.equal(await trigger.getAttribute('data-scenario'), 'sunny');
  assert.equal(await page.locator('.hero .gchip').getAttribute('data-s'), 'sell');
  await page.goForward();
  await ready(page, '/history');
  assert.equal(new URL(page.url()).searchParams.get('scenario'), 'night');
  assert.equal(await trigger.getAttribute('data-scenario'), 'night');
  await page.reload();
  await ready(page, '/history');
  assert.equal(await trigger.getAttribute('data-scenario'), 'night');
  await page.locator('header nav a[href="/"]').click();
  await ready(page, '/');
  assert.equal(await page.locator('.hero .gchip').getAttribute('data-s'), 'buy');
  checks++;

  // Changing the plan in Settings keeps the scenario's physical telemetry fixed.
  const schedulePage = await newPage(await newContext(desktop));
  await schedulePage.goto(origin + '/settings?scenario=sunny&lang=en');
  const settingsSchedule = schedulePage.locator('#outage');
  await settingsSchedule.getByLabel('Start hour (24-hour clock)').selectOption('22');
  await settingsSchedule.getByLabel('Start minute').selectOption('30');
  await settingsSchedule.getByLabel('Duration', { exact: true }).selectOption('3');
  const nextDay = /22:30–01:30 next day/;
  await settingsSchedule.getByText(nextDay).waitFor();
  assert.match(await settingsSchedule.innerText(), /Estimated energy required\s+5\.3 kWh/);
  await schedulePage.locator('header nav a[href="/battery"]').click();
  await ready(schedulePage, '/battery');
  assert.match(await schedulePage.locator('main .next').innerText(), nextDay);
  assert.equal(await schedulePage.locator('.runtime-status').innerText(), 'Insufficient');
  assert.match(await schedulePage.locator('.runtime-schedule').innerText(), /scheduled outage of 3 h/);
  await schedulePage.locator('header nav a[href="/"]').click();
  await ready(schedulePage, '/');
  assert.match(await schedulePage.locator('main .next').innerText(), nextDay);
  await schedulePage.getByRole('button', { name: 'فا', exact: true }).click();
  await schedulePage
    .locator('main .next')
    .getByText(/۰۱:۳۰ روز بعد/)
    .waitFor();
  checks++;

  const settingsPage = await newPage(context);
  await visit(settingsPage, '/settings', 'cloudy');
  const tariff = settingsPage.locator('#tariffV');
  const preview = settingsPage.locator('.sales-preview dd');
  const initialIncome = await preview.allTextContents();
  assert(initialIncome.every((number) => /toman/.test(number)));
  assert.match(
    await settingsPage.locator('#source').innerText(),
    /no connection to a real solar installation, backend or database/,
  );
  assert(
    !/Telegram|API credentials|bot token|published load-shedding/i.test(
      await settingsPage.locator('main').innerText(),
    ),
  );
  await tariff.fill('0');
  await tariff.press('Enter');
  assert.equal(await tariff.getAttribute('aria-invalid'), 'true');
  assert.deepEqual(await preview.allTextContents(), initialIncome);
  await tariff.fill('11000');
  await tariff.press('Enter');
  await settingsPage.getByRole('checkbox', { name: /This is my contract rate/ }).check();
  await settingsPage.getByText('Confirmed for these estimates.').waitFor();
  const updatedIncome = await preview.allTextContents();
  for (let i = 0; i < 2; i++) {
    const digits = (value) => Number(value.replace(/[^0-9]/g, ''));
    assert(Math.abs(digits(updatedIncome[i]) - 2 * digits(initialIncome[i])) <= 1);
  }
  const reserve = settingsPage.getByLabel('Battery reserve');
  await reserve.fill('40');
  await reserve.press('Enter');
  await settingsPage.getByRole('button', { name: 'Manual', exact: true }).click();
  const load = settingsPage.getByRole('spinbutton', {
    name: 'Typical house load in an outage',
  });
  await load.fill('2.5');
  await load.press('Enter');
  await settingsPage.getByRole('checkbox', { name: /I have a daily outage/ }).uncheck();
  const independentTab = await newPage(context);
  await visit(independentTab, '/settings', 'cloudy');
  assert.equal(await independentTab.getByLabel('Feed-in tariff').inputValue(), '5500');
  assert.equal(await independentTab.getByLabel('Battery reserve').inputValue(), '20');
  await independentTab.close();
  await settingsPage.getByRole('button', { name: 'Dark', exact: true }).click();
  assert.equal(await settingsPage.locator('#zen').getAttribute('data-sky'), 'night');
  await settingsPage.getByRole('button', { name: 'Light', exact: true }).click();
  assert.equal(await settingsPage.locator('#zen').getAttribute('data-sky'), 'day');
  await settingsPage.getByRole('button', { name: 'Dark', exact: true }).click();
  await settingsPage.getByRole('button', { name: 'فا', exact: true }).click();
  await settingsPage.getByRole('button', { name: 'بازنشانی تنظیمات دمو' }).click();
  await settingsPage.getByText('تنظیمات محاسبهٔ دمو بازنشانی شد.').waitFor();
  assert.equal(await tariff.inputValue(), '5500');
  assert.deepEqual(
    await settingsPage
      .locator('#outage select')
      .evaluateAll((fields) => fields.map((field) => [field.value, field.disabled])),
    [
      ['16', false],
      ['30', false],
      ['2', false],
    ],
  );
  assert.equal(await settingsPage.locator('#reserve').inputValue(), '20');
  assert.equal(await settingsPage.locator('#manual-load').count(), 0);
  assert.equal(await settingsPage.locator('#tariff input[type=checkbox]').isChecked(), false);
  assert.equal(await scenarioTrigger(settingsPage).getAttribute('data-scenario'), 'cloudy');
  assert.equal(await settingsPage.locator('html').getAttribute('dir'), 'rtl');
  assert.equal(await settingsPage.locator('#zen').getAttribute('data-sky'), 'night');
  await settingsPage.locator('#reserve').fill('40');
  await settingsPage.locator('#reserve').press('Enter');
  await settingsPage.getByRole('status').filter({ hasText: /ذخیره/ }).waitFor();
  await settingsPage.reload();
  await ready(settingsPage, '/settings');
  assert.equal(await settingsPage.locator('#reserve').inputValue(), '20');
  assert.equal(await settingsPage.locator('#zen').getAttribute('data-sky'), 'night');
  await settingsPage.getByRole('button', { name: 'EN', exact: true }).click();
  await settingsPage.getByRole('button', { name: 'Follow the sky', exact: true }).click();
  assert.equal(await settingsPage.locator('#zen').getAttribute('data-sky'), 'day');
  checks++;

  // Probe CSP in a separate context because a deliberate violation logs a console error.
  const securityContext = await browser.newContext();
  try {
    const securityPage = await securityContext.newPage();
    await securityPage.goto(origin);
    const enforcement = await securityPage.evaluate(async () => {
      const violation = new Promise((resolve) => {
        document.addEventListener(
          'securitypolicyviolation',
          (event) => {
            resolve([event.effectiveDirective, event.disposition]);
          },
          { once: true },
        );
        setTimeout(() => resolve(null), 2_000);
      });
      const allowed = await fetch('/favicon.svg?csp-test').then(
        () => true,
        () => false,
      );
      return { allowed, violation: await violation };
    });
    assert.deepEqual(enforcement, {
      allowed: false,
      violation: ['connect-src', 'enforce'],
    });
    assert.equal((await securityContext.request.get(origin + '/favicon.svg')).status(), 200);
    const notice = await securityContext.request.get(origin + '/THIRD-PARTY-NOTICES.txt');
    assert.equal(notice.status(), 200);
    assert.match(await notice.text(), /@fontsource-variable\/vazirmatn@/);
  } finally {
    await securityContext.close();
  }
  checks++;

  await visit(page, '/history', 'grid-outage', 'en', {
    period: 'day',
    metric: 'outage',
  });
  assert.match(await page.locator('.metric-day strong').innerText(), /^1\.00 h$/);
  await visit(page, '/history', 'sunny', 'en', {
    period: 'day',
    metric: 'outage',
  });
  assert.match(await page.locator('.metric-day strong').innerText(), /^0\.00 h$/);
  await visit(page, '/history', 'sunny', 'en', {
    period: 'day',
    date: '2026-10-09',
    metric: 'export',
  });
  assert.equal(await page.locator('.metric-day strong').innerText(), 'No data');
  await page.getByLabel('Chart metric').selectOption('income');
  await page.reload();
  await ready(page, '/history');
  assert.equal(await page.getByLabel('Chart metric').inputValue(), 'income');
  assert.equal(await page.locator('.history-metric-card .lg .ln').count(), 0);
  checks++;

  await visit(page, '/history', 'sunny', 'en', { metric: 'export' });
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  assert.equal(csv.suggestedFilename(), 'sunaryx-synthetic-sunny-month-2026-11-01.csv');
  const [csvHeader, ...csvRows] = (await readFile(await csv.path(), 'utf8')).trimEnd().split('\n');
  assert.match(csvHeader, /,data_source,demo_scenario$/);
  assert(csvRows.length > 0);
  assert(csvRows.every((row) => row.endsWith(',synthetic,sunny')));
  const calendar = page.getByRole('group', {
    name: 'Heat map of daily production for the year',
  });
  await calendar.getByRole('button', { name: /^Tuesday,? 17 November/ }).focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(/period=day/);
  await page.getByRole('heading', { name: 'Tue, 17 Nov 2026' }).waitFor();
  assert.equal(await page.getByLabel('Chart metric').inputValue(), 'export');
  await page.getByLabel('Chart metric').selectOption('production');
  await page.waitForURL(
    (next) => next.searchParams.get('period') === 'day' && !next.searchParams.has('metric'),
  );
  await page.locator('.history-day-detail svg .d-area').waitFor({ state: 'attached' });
  checks++;

  await visit(page, '/devices', 'grid-outage');
  assert.match(
    await page.getByRole('region', { name: 'Active issues' }).innerText(),
    /Grid outage in progress/,
  );
  const history = page.getByRole('region', { name: 'Event history' });
  const first = await history.locator('.ev').first().innerText();
  await history.getByRole('button', { name: 'Next', exact: true }).click();
  assert.notEqual(await history.locator('.ev').first().innerText(), first);
  await page.getByLabel('Category').selectOption('vendor');
  await page.getByLabel('Severity').selectOption('info');
  const unknown = page.getByRole('region', { name: 'Current status unknown' });
  const alarm = unknown.locator('.ev', { hasText: '045 CT Error' });
  await alarm.getByRole('button', { name: 'Acknowledge' }).click();
  await alarm.getByText('Acknowledged', { exact: true }).waitFor();
  const isolated = await newPage(await newContext(desktop));
  await visit(isolated, '/devices', 'grid-outage');
  await isolated
    .locator('.ev', { hasText: '045 CT Error' })
    .getByRole('button', { name: 'Acknowledge' })
    .waitFor();
  await page.reload();
  await page
    .locator('.ev', { hasText: '045 CT Error' })
    .getByRole('button', { name: 'Acknowledge' })
    .waitFor();
  checks++;

  await visit(page, '/', 'sunny');
  const slider = page.locator('.scrub input[type="range"]');
  await page.getByRole('button', { name: 'Replay day' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  assert.notEqual(await slider.getAttribute('aria-valuetext'), '12:15');
  await slider.focus();
  await page.keyboard.press('End');
  assert.equal(await slider.getAttribute('aria-valuetext'), '12:15');
  await page.locator('.scrub .live-btn').click();
  assert.match(await page.locator('.scrub .live-btn').getAttribute('class'), /\bon\b/);
  checks++;

  const series = page.getByRole('group', { name: 'Power chart series' });
  const line = (key) => page.locator(`svg [data-series="${key}"]`);
  const toggle = async (label, key) => {
    const control = series.getByRole('button', { name: label, exact: true });
    const pressed = (await control.getAttribute('aria-pressed')) === 'true';
    await control.click();
    assert.equal(await control.getAttribute('aria-pressed'), String(!pressed));
    assert.equal(await line(key).count(), pressed ? 0 : 1);
  };
  await toggle('Production', 'production');
  await toggle('Production', 'production');
  await toggle('Clear-sky model', 'clear');
  await toggle('Clear-sky model', 'clear');
  await toggle('Simulated continuation', 'continuation');
  await toggle('Simulated continuation', 'continuation');
  await toggle('Grid export', 'export');
  const inspect = page.getByRole('slider', {
    name: 'Inspect the power chart by time',
  });
  const tooltip = page.locator('.sky-reading');
  const chartBounds = await inspect.boundingBox();
  const inspectTime = async (hour) => {
    await page.mouse.move(chartBounds.x + (chartBounds.width * hour) / 24, chartBounds.y + 24);
  };
  assert.equal((await line('export').getAttribute('d')).match(/M /g).length, 2);
  await inspectTime(9.5);
  assert.match(await tooltip.innerText(), /09:30[\s\S]+Grid export\s+—[\s\S]+No data/);
  await inspectTime(12);
  assert.equal(await tooltip.locator('time').getAttribute('datetime'), '2026-11-18T12:00:00+03:30');
  assert.match(await tooltip.innerText(), /Grid export\s+\d+\.\d+ kW/);
  assert.equal(await page.locator('.today-backup .stack').count(), 0);
  assert.match(await page.locator('.today-backup').innerText(), /No outage yet today/);
  assert.equal(await page.locator('.today-counters').first().locator('dt').count(), 3);
  await slider.focus();
  await slider.press('Home');
  await inspectTime(12);
  assert.match(
    await tooltip.innerText(),
    /Production\s+—[\s\S]+Simulated continuation\s+[\d.]+ kW[\s\S]+Grid export\s+—/,
  );
  assert.equal(await page.locator('.p-area').count(), 0);
  assert.equal(await line('export').getAttribute('d'), 'M 0.0 230.0 L 0.0 230.0');
  await visit(page, '/', 'grid-outage');
  await toggle('Backup load', 'backup');
  await toggle('Backup load', 'backup');
  await toggle('Battery power', 'battery');
  await inspect.focus();
  await inspect.press('ArrowLeft');
  assert.match(await tooltip.innerText(), /Battery power\s+[-−]\d+\.\d+ kW[\s\S]+Backup load\s+\d+\.\d+ kW/);
  assert.match(await page.locator('.today-backup').innerText(), /kWh supplied · estimated attribution/);
  assert.equal(await page.locator('.today-backup .stack span').count(), 2);
  checks++;

  for (const lang of ['en', 'fa']) {
    for (const viewport of [desktop, mobile, { width: 320, height: 720 }]) {
      await page.setViewportSize(viewport);
      await visit(page, '/history', 'sunny', lang, {
        period: 'day',
        date: '2026-10-01',
      });
      const periodControls = page.locator('.history-header .ph-r');
      const positions = async (index) => {
        const sampled = await page.waitForFunction((active) => {
          const toolbar = document.querySelector('.history-header .ph-r');
          const kpis = document.querySelector('.kpi-grid');
          if (
            !kpis ||
            !toolbar ||
            toolbar.querySelectorAll('.seg button')[active]?.getAttribute('aria-pressed') !== 'true'
          )
            return null;
          return [toolbar.getBoundingClientRect().y, kpis.getBoundingClientRect().y];
        }, index);
        const result = await sampled.jsonValue();
        await sampled.dispose();
        return result;
      };
      const baseline = await positions(0);
      for (const period of ['week', 'month', 'year', 'day']) {
        const index = ['day', 'week', 'month', 'year'].indexOf(period);
        const periodButton = periodControls.getByRole('button').nth(index);
        await periodButton.click();
        await page.waitForURL((next) => next.searchParams.get('period') === period);
        await ready(page, '/history');
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (viewport === desktop) {
          assert.deepEqual(await positions(index), baseline);
          assert(
            await periodControls.evaluate((element) => {
              const [periods, csv] = [...element.children].map((child) => child.getBoundingClientRect());
              return Math.abs((periods.top + periods.bottom) / 2 - (csv.top + csv.bottom) / 2) <= 1;
            }),
          );
        }
      }
      checks++;
    }
  }
  await page.setViewportSize(desktop);
  await visit(page, '/history', 'sunny', 'en', {
    period: 'week',
    date: '2025-12-31',
  });
  assert.equal(await page.locator('.history-header h2').innerText(), '29 Dec 2025 – 4 Jan 2026');
  await visit(page, '/history', 'sunny', 'fa', {
    period: 'week',
    date: '2025-03-20',
  });
  assert.match(await page.locator('.history-header h2').innerText(), /۱۴۰۳ تا .*۱۴۰۴/);
  checks++;

  // Compare ordinary-motion geometry after the longest chart transition has elapsed.
  const animated = await newPage(await newContext(desktop, 'no-preference'));
  await visit(animated, '/', 'sunny');
  await selectScenario(animated, 'night');
  await ready(animated, '/');
  await animated.locator('.hero .reveal[width="1200"]').waitFor({ state: 'attached' });
  await animated.locator('svg.power-map').waitFor();
  await animated.getByRole('button', { name: 'Show breakdown' }).click();
  await animated.locator('svg.sankey').waitFor();
  await animated.locator('.sankey path[d]').first().waitFor({ state: 'attached' });
  const geometry = () =>
    animated
      .locator('.hero .sky svg, svg.sankey')
      .evaluateAll((nodes) =>
        nodes.map((node) =>
          [...node.querySelectorAll('path[d], .reveal')].map((path) => [
            path.getAttribute('d'),
            path.getAttribute('width'),
          ]),
        ),
      );
  const firstFrame = await geometry();
  assert(firstFrame[0]?.length >= 5 && firstFrame[1]?.length > 0);
  await animated.waitForTimeout(350);
  assert.deepEqual(await geometry(), firstFrame);
  checks++;
  await historyChecks(page, animated);
  await sharedTooltipChecks();
  if (options.includes('--history-video')) await recordHistory(animated);

  const captures = [
    ['01-live-sunny', '/', 'sunny'],
    ['02-live-cloudy', '/', 'cloudy'],
    ['03-live-grid-outage', '/', 'grid-outage'],
    ['04-live-night', '/', 'night'],
    ['05-history-production', '/history', 'sunny', { period: 'month', metric: 'production' }],
    ['06-history-estimated-income', '/history', 'sunny', { period: 'month', metric: 'income' }],
    ['07-battery-runtime-estimator', '/battery', 'sunny', {}, true],
    ['08-devices-events', '/devices', 'grid-outage', {}, true],
  ];
  for (const [name, path, scenario, params, fullPage] of captures) {
    await visit(page, path, scenario, 'en', params);
    if (name === '03-live-grid-outage') await toggle('Battery power', 'battery');
    const image = await capture(page, name, fullPage);
    if (name === '01-live-sunny') {
      await page.reload();
      await ready(page, path);
      assert.deepEqual(await capture(page, name), image, 'Reload reproduces the Sunny image pixel-for-pixel');
      checks++;
    }
  }
  await visit(page, '/', 'sunny');
  await scenarioTrigger(page).click();
  await page.getByRole('listbox', { name: 'Demo scenario' }).waitFor();
  await capture(page, '11-live-scenario-selector');
  await visit(page, '/', 'sunny');
  await capture(page, '12-today-no-outage', false, '.today-card');
  assert.equal(Math.round((await page.locator('.demo-controls').boundingBox()).y), 0);
  await visit(page, '/', 'grid-outage');
  await capture(page, '13-today-grid-outage', false, '.today-card');
  for (const period of ['day', 'week']) {
    await visit(page, '/history', 'sunny', 'en', {
      period,
      date: '2026-10-01',
    });
    await capture(page, `14-history-${period}`);
  }
  await visit(page, '/settings', 'sunny');
  await capture(page, '15-settings', true);
  await visit(page, '/', 'cloudy', 'fa');
  await scenarioTrigger(page).click();
  await capture(page, '16-desktop-fa-scenario-selector');

  const phone = await newPage(await newContext(mobile));
  await visit(phone, '/battery', 'sunny', 'fa');
  await capture(phone, '09-mobile-fa-battery', true);
  await visit(phone, '/', 'grid-outage', 'en');
  await capture(phone, '10-mobile-en-live');
  await phone.getByRole('button', { name: 'فا', exact: true }).click();
  await phone.reload();
  await ready(phone, '/');
  assert.equal(await phone.locator('html').getAttribute('dir'), 'rtl');
  assert.equal(await scenarioTrigger(phone).getAttribute('data-scenario'), 'grid-outage');
  await visit(phone, '/settings', 'sunny', 'fa');
  await capture(phone, '17-mobile-fa-settings', true);
  checks++;
  for (const viewport of [desktop, mobile]) {
    for (const lang of ['en', 'fa']) {
      const matrixContext = await newContext(viewport);
      const matrixPage = await newPage(matrixContext);
      for (const scenario of Object.keys(scenarios)) {
        for (const path of Object.keys(routes)) await visit(matrixPage, path, scenario, lang);
      }
      await matrixContext.close();
    }
  }
}

try {
  if (options.includes('--history-only')) {
    const page = await newPage(await newContext(desktop));
    const animated = await newPage(await newContext(desktop, 'no-preference'));
    await historyChecks(page, animated);
    await sharedTooltipChecks();
    if (options.includes('--history-video')) await recordHistory(animated);
  } else {
    await fullDemoChecks();
  }
  assert.deepEqual(problems, []);
  const result = JSON.stringify(
    {
      chrome: browser.version(),
      checks,
      screenshots: screenshots.size,
      uniqueRequestPaths: [...requests].sort(),
      problems,
    },
    null,
    2,
  );
  await writeFile(join(output, 'browser-results.json'), result + '\n');
  console.log(result);
} finally {
  await Promise.all(contexts.map((context) => context.close()));
  await browser.close();
}
