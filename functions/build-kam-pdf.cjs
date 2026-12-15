const { copyFileSync } = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
buildSync({
  entryPoints: [path.join(__dirname, 'render-kam-pdf.ts')],
  outfile: path.join(__dirname, 'lib/kam/render.cjs'),
  bundle: true,
  target: 'node22',
  platform: 'node',
  packages: 'external',
  alias: { '@': path.join(root, 'src') },
});
copyFileSync(
  path.join(root, 'public/report-assets/instore-media-color.png'),
  path.join(__dirname, 'lib/kam/instore-media-color.png'),
);
