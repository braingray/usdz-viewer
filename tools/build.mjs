import { build } from 'esbuild';

await build({
  entryPoints: ['viewer/main.js'],
  outfile: 'src/obj/bundle.js',
  bundle: true,
  minify: true,
  target: 'chrome120',
  legalComments: 'inline'
});
