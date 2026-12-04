// Builds static/smui.css and static/smui-dark.css from the theme files in
// src/theme and src/theme/dark.
//
// This does exactly what `smui-theme compile` did, but calls Sass directly,
// so the old yargs command-line package (which breaks on Node 26) is never
// loaded. Same input file, same include paths, same compressed output.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as sass from 'sass';

const require = createRequire(import.meta.url);

// node_modules/smui-theme (the folder holding _index.scss and fallback/)
const smuiThemeDir = path.dirname(require.resolve('smui-theme/package.json'));
// node_modules itself, so Sass can find the @material and @smui styles
const nodeModulesDir = path.resolve(
  path.dirname(require.resolve('@material/dom/package.json')),
  '..',
  '..',
);

const builds = [
  { output: 'static/smui.css', theme: 'src/theme' },
  { output: 'static/smui-dark.css', theme: 'src/theme/dark' },
];

for (const { output, theme } of builds) {
  console.log(`Compiling SMUI styles from ${theme}...`);
  const includePaths = [theme, nodeModulesDir, path.join(smuiThemeDir, 'fallback')];
  const file = path.join(smuiThemeDir, '_index.scss');

  // Use the same Sass call smui-theme used; fall back to the newer one if a
  // future Sass version drops it.
  const css =
    typeof sass.renderSync === 'function'
      ? sass.renderSync({ file, includePaths, outputStyle: 'compressed' }).css
      : sass.compile(file, { loadPaths: includePaths, style: 'compressed' }).css;

  fs.writeFileSync(output, css);
  console.log(`Wrote ${output}`);
}
