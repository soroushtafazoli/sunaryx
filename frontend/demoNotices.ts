import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const localPackage = (name: string) => fileURLToPath(new URL(`./node_modules/${name}`, import.meta.url));

function packageRoot(id: string): string | undefined {
  const path = id.replaceAll('\\', '/');
  const match = [...path.matchAll(/\/node_modules\/(?:@[^/]+\/)?[^/?]+/g)].at(-1);
  return match && path.slice(0, match.index + match[0].length);
}

function notice(root: string) {
  const pkg: { name: string; version: string } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const files = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(licen[cs]e|notice|copying|copyright)([._-]|$)/i.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  if (!files.length) throw new Error(`Missing distribution license for ${pkg.name}@${pkg.version}`);
  const title = `${pkg.name}@${pkg.version}`;
  const contents = files.map((name) => `${name}\n\n${readFileSync(join(root, name), 'utf8').trimEnd()}`);
  return { title, contents: contents.join('\n\n') };
}

/** Record packages with code or font files in the browser distribution. */
export const demoNotices: Plugin = {
  name: 'demo-third-party-notices',
  apply: (_config, { command, mode }) => command === 'build' && mode === 'demo',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      const packages = new Set<string>();
      for (const asset of Object.values(bundle)) {
        if (asset.type === 'chunk') {
          for (const [id, module] of Object.entries(asset.modules)) {
            if (module.renderedLength === 0) continue;
            const root = packageRoot(id);
            if (root) packages.add(root);
            else if (id.startsWith('\0vite/')) packages.add(localPackage('vite'));
          }
        } else if (asset.fileName.endsWith('.woff2')) {
          for (const original of asset.originalFileNames) {
            const root = packageRoot(`/${original}`)?.replace(/^\//, '');
            if (root?.startsWith('node_modules/'))
              packages.add(localPackage(root.slice('node_modules/'.length)));
            else if (root) packages.add(root);
          }
          // Check the emitted font assets even when the CSS pipeline omits their source path.
          const family = /(?:^|\/)(inter|sora|vazirmatn)-/.exec(asset.fileName)?.[1];
          if (family) packages.add(localPackage(`@fontsource-variable/${family}`));
        }
      }
      const uniqueNotices = new Map([...packages].map(notice).map((entry) => [entry.title, entry.contents]));
      const sections = [...uniqueNotices].sort(([a], [b]) => a.localeCompare(b));
      this.emitFile({
        type: 'asset',
        fileName: 'LICENSE',
        source: readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'),
      });
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD-PARTY-NOTICES.txt',
        source:
          [
            'Sunaryx demo third-party notices',
            ...sections.map(([title, contents]) => `${title}\n${'='.repeat(title.length)}\n\n${contents}`),
          ].join('\n\n') + '\n',
      });
    },
  },
};
