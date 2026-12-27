import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));

// Git can check these files out as CRLF on Windows. Keep the notices portable.
async function licenceText(file) {
  return (await readFile(path.join(root, file), 'utf8')).replaceAll('\r\n', '\n').trim();
}

const sections = [
  `INKWELL LICENCE\n\n${await licenceText('LICENSE')}`,
  'INKWELL THIRD-PARTY NOTICES',
  'Generated from the locked, installed production dependency tree, bundled WXT runtime helpers and font licences.\nIncludes transitive package notices conservatively, even when a browser build tree-shakes their code.\nOptional native canvas packages are excluded: PDF.js disables canvas in its browser export.\nDevelopment-only tools are not included. Regenerate after changing dependencies.\nOriginal licence wording is reproduced below, including its original spelling and punctuation.',
];

async function notices(directory, relative = '') {
  const found = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name.startsWith('.')) continue;
    const name = path.join(relative, item.name);
    if (item.isDirectory()) found.push(...await notices(path.join(directory, item.name), name));
    else if (/^(?:licen[cs]e|notice|copying)(?:[._-]|$)/i.test(item.name)) found.push(name);
  }
  return found.map(name => name.replaceAll('\\', '/')).sort();
}

// PDF.js embeds core-js directly, so it has no separate lockfile entry. Preserve
// the Mozilla header even when the extension minifier removes it from pdf.mjs.
async function pdfRuntimeNotices(directory) {
  const version = '3.51.0';
  const source = `https://github.com/zloirock/core-js/blob/v${version}/LICENSE`;
  const headers = new Set();
  for (const file of ['pdf.mjs', 'pdf.worker.min.mjs']) {
    const code = await readFile(path.join(directory, 'legacy/build', file), 'utf8');
    const header = code.match(/^\/\*\*\s*\* @licstart[\s\S]*?@licend[\s\S]*?\*\//)?.[0];
    if (!header || !code.includes(source)) {
      throw new Error(`Review PDF.js and the bundled core-js licence in ${file} before distribution.`);
    }
    headers.add(header.replaceAll('\r\n', '\n'));
  }
  sections.push(`PDF.js legacy browser build and worker\n\n${[...headers].join('\n\n')}`);
  const licence = await licenceText(`public/core-js-${version}-LICENSE.txt`);
  sections.push(`core-js ${version} (bundled with PDF.js)\nSource: ${source}\n\n${licence}`);
}

let count = 0;
// WXT is declared as a build dependency but injects runtime context/browser helpers.
const runtimeHelpers = new Set(['node_modules/wxt', 'node_modules/@wxt-dev/browser']);
for (const [location, entry] of Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b, 'en'))) {
  if (!location || (entry.dev && !runtimeHelpers.has(location)) || /node_modules\/@napi-rs\/canvas(?:-|$)/.test(location)) continue;
  const directory = path.join(root, location);
  const manifest = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
  const files = await notices(directory);
  // These published packages omit the root monorepo licence from their tarballs.
  // Retrieved from official wxt-v0.21.2 commit 1e841ebad74e5fd888f76c679aa61941c1ec982f.
  const upstreamWxtLicence = files.length === 0 && runtimeHelpers.has(location);
  if (files.length === 0 && !upstreamWxtLicence) throw new Error(`Missing licence text for ${manifest.name}; investigate before distribution.`);
  sections.push(`${manifest.name} ${manifest.version}\nDeclared licence: ${manifest.license ?? 'See licence text'}\nSource: ${typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url ?? manifest.homepage ?? location}`);
  for (const file of files) sections.push(`${manifest.name}/${file}\n\n${(await readFile(path.join(directory, file), 'utf8')).trim()}`);
  if (manifest.name === 'pdfjs-dist') await pdfRuntimeNotices(directory);
  if (upstreamWxtLicence) sections.push(`Source: https://github.com/wxt-dev/wxt/blob/1e841ebad74e5fd888f76c679aa61941c1ec982f/LICENSE\n\n${(await readFile(path.join(root, 'public/WXT-LICENSE.txt'), 'utf8')).trim()}`);
  count++;
}
sections.push('BUNDLED FONTS\nNunito: public/fonts/nunito-var.ttf\nNunito source: https://github.com/googlefonts/nunito/tree/8c6a9bb9732545b9ed53f29ec5e1ab0ff53c4e6f\nFraunces: public/fonts/fraunces-var.woff2\nAtkinson Hyperlegible: public/fonts/atkinson-400.woff2 and atkinson-700.woff2\nIBM Plex Mono: public/fonts/plexmono-400.woff2\nSpace Grotesk: public/fonts/space-grotesk-var.woff2\nSpace Grotesk source: https://github.com/floriankarsten/space-grotesk/tree/03507d024a01282884232081fc6011c09ff4e849\nSIL Open Font License 1.1 texts from the corresponding upstream repositories.\nSource: https://github.com/google/fonts/tree/main/ofl\nLicence files retrieved 7 September 2026. Fonts are served locally; this generator makes no network requests.');
for (const name of (await readdir(path.join(root, 'public/font-licenses'))).sort()) {
  if (!name.endsWith('.txt')) continue;
  sections.push(`${name}\n\n${(await readFile(path.join(root, 'public/font-licenses', name), 'utf8')).trim()}`);
}
await writeFile(path.join(root, 'public/THIRD_PARTY_NOTICES.txt'), sections.join('\n\n' + '='.repeat(72) + '\n\n') + '\n', 'utf8');
console.log(`Generated public/THIRD_PARTY_NOTICES.txt for ${count} production/runtime packages and five font families.`);
