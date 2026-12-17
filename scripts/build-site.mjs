import { build } from 'esbuild';
import { cp, mkdir, readdir, readFile, writeFile, access, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, '.output/site');
// Only this exact generated directory may be cleared, never the extension builds.
if (path.resolve(output) !== path.resolve(root, '.output', 'site')) throw new Error('Unexpected output directory');
await rm(output, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
await mkdir(output, { recursive: true });
for (const name of await readdir(path.join(root, 'site'))) {
  if (/\.(html|css|js)$/.test(name)) await cp(path.join(root, 'site', name), path.join(output, name));
}
await build({
  entryPoints: [path.join(root,'site/demo.ts')], outfile:path.join(output,'demo.js'),
  bundle:true, minify:true, platform:'browser', target:'es2022',
  // This playground always checks UK English. Keep the other three
  // dictionaries out of the initial browser download.
  plugins: [{
    name: 'demo-dictionary',
    setup(builder) {
      builder.onResolve({filter:/\/dictionary-en(?:-au|-ca)?\/index\.(aff|dic)\?raw$/}, args => ({
        path: path.resolve(args.resolveDir, args.path.replace(/dictionary-en(?:-au|-ca)?\//, 'dictionary-en-gb/').split('?')[0]),
        suffix: '?raw',
      }));
    },
  }],
  loader:{'.dic':'text','.aff':'text'},
});
await mkdir(path.join(output, 'assets'), { recursive: true });
await cp(path.join(root, 'public/brand-mark.svg'), path.join(output, 'assets/brand-mark.svg'));
await cp(path.join(root, 'public/fonts'), path.join(output, 'assets/fonts'), { recursive: true });
await cp(path.join(root, 'public/font-licenses'), path.join(output, 'assets/font-licenses'), { recursive: true });
await cp(path.join(root, 'public/THIRD_PARTY_NOTICES.txt'), path.join(output, 'assets/THIRD_PARTY_NOTICES.txt'));
for (const name of await readdir(path.join(root, 'docs/store-assets'))) {
  if (name.endsWith('.png')) await cp(path.join(root, 'docs/store-assets', name), path.join(output, 'assets', name));
}
await writeFile(path.join(output, '.nojekyll'), '', 'utf8');

// Every relative HTML/CSS reference must resolve within the published directory.
let references = 0;
for (const name of await readdir(output)) {
  if (!/\.(html|css)$/.test(name)) continue;
  const source = await readFile(path.join(output, name), 'utf8');
  for (const match of source.matchAll(/(?:href|src)="([^"]+)"|url\(['"]?([^)'"\s]+)['"]?\)/g)) {
    const ref = match[1] ?? match[2];
    if (/^(?:https?:|mailto:|data:)/.test(ref)) continue;
    const target = path.resolve(output, ref.split(/[?#]/)[0] || name);
    if (!target.startsWith(output + path.sep)) throw new Error(`Reference outside site: ${ref}`);
    await access(target);
    const fragment = ref.split('#')[1];
    if (fragment && target.endsWith('.html')) {
      const html = await readFile(target, 'utf8');
      if (!html.includes(`id="${decodeURIComponent(fragment)}"`)) throw new Error(`Missing anchor: ${ref}`);
    }
    references++;
  }
}
console.log(`Built .output/site; verified ${references} internal file references.`);
