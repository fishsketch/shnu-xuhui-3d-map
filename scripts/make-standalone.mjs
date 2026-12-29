import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(projectRoot, 'dist');
// 从明确的 TS 入口生成单一经典脚本，双击打开时无需加载外部模块。
const { build } = await import('esbuild');
const { outputFiles } = await build({
  entryPoints: [path.join(projectRoot,'src/main.ts')], bundle:true, format:'iife',
  outdir:distDir, target:'es2020', minify:true, write:false,
});
const asset = ext => outputFiles.find(file => file.path.endsWith(ext)).text;
const js = asset('.js').replace(/<\/script/gi, '<\\/script');
const css = asset('.css').replace(/<\/style/gi, '<\\/style');
const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>上海师范大学徐汇校区 · 3D 实景校园地图</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23a83c30'/%3E%3Ctext x='32' y='42' text-anchor='middle' font-size='28' fill='white'%3E师大%3C/text%3E%3C/svg%3E" />
  <style>${css}</style>
</head>
<body>
  <div id="app"></div>
  <script>${js}</script>
</body>
</html>
`;

const targets=[path.join(projectRoot,'徐汇3D地图-单文件.html')];
if(!process.argv.includes('--single')) {
  fs.mkdirSync(distDir,{recursive:true});
  targets.push(path.join(distDir,'徐汇3D地图-单文件.html'),path.join(distDir,'index.html'));
}
for (const output of targets) {
  fs.writeFileSync(output, html, 'utf8');
  console.log(`已生成 ${output}`);
}
