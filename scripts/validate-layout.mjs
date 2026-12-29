// 布局校验入口：用 esbuild 把 scripts/validate-layout.ts 连同纯数据模块打包后执行。
// 用法：npm run validate
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const {outputFiles} = await build({
  entryPoints: [path.join(here, 'validate-layout.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'error',
});

await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
