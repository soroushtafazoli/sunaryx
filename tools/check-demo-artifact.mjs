import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.argv[2];
assert(root, 'Usage: node tools/check-demo-artifact.mjs <demo output directory>');

const html = await readFile(join(root, 'index.html'), 'utf8');
assert.match(html, /http-equiv="Content-Security-Policy"[^>]+connect-src (?:&#39;|')none(?:&#39;|')/);

const assets = await readdir(join(root, 'assets'));
const scripts = assets.filter((name) => name.endsWith('.js'));
assert(scripts.length > 0, 'No production scripts found');
const js = (await Promise.all(scripts.map((name) => readFile(join(root, 'assets', name), 'utf8')))).join(
  '\n',
);
assert(!/solarmanpv\.com|\/api\/v1|\/hubs\/live|HubConnectionBuilder|VITE_API_URL/i.test(js));
assert(!assets.some((name) => name.endsWith('.map')), 'Production assets must omit source maps');
assert.match(js, /Demo data logger/);
assert.match(js, /Demo hybrid inverter/);
assert.match(js, /demo-plant/);

const projectLicense = await readFile(join(root, 'LICENSE'), 'utf8');
assert.match(projectLicense, /^MIT License\r?\n\r?\nCopyright \(c\) /);
assert.match(projectLicense, /The above copyright notice and this permission notice/);

const notices = await readFile(join(root, 'THIRD-PARTY-NOTICES.txt'), 'utf8');
for (const name of ['inter', 'sora', 'vazirmatn']) {
  const start = notices.indexOf(`@fontsource-variable/${name}@`);
  assert(start >= 0, `Missing ${name} notice`);
  assert.match(notices.slice(start, start + 450), /Copyright[\s\S]+SIL Open Font License/);
  assert(assets.some((file) => file.startsWith(`${name}-`) && file.endsWith('.woff2')));
}
for (const name of ['react', 'react-dom', 'react-router', '@tanstack/react-query', 'i18next']) {
  const start = notices.indexOf(`\n${name}@`);
  assert(start >= 0, `Missing ${name} notice`);
  assert.match(notices.slice(start, start + 250), /Copyright/);
}
console.log(`Verified demo CSP, synthetic device identities and third-party notices in ${root}`);
