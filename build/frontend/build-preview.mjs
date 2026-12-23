#!/usr/bin/env node
/** 打包预览页：design/previews/<名>/main.tsx → preview.js（单文件，可直接用浏览器打开 index.html） */
import { prepareBuiltin } from './builtin-manifest.mjs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { withRadixPatches } from './radix-patches.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const previewManifest = {
  name: 'preview-skin-manifest',
  setup(build) {
    build.onLoad({ filter: /[\\/]skins-next[\\/][^\\/]+[\\/]skin\.json$/ }, ({ path: file }) => {
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      prepareBuiltin(manifest);
      return { contents: JSON.stringify(manifest), loader: 'json' };
    });
  }
};
for (const name of ['suiguang', 'preset-panel', 'message', 'display-panel', 'toolbox', 'guide', 'worlds', 'clock']) {
  const dir = path.join(ROOT, 'design/previews', name);
  const r = await esbuild.build(withRadixPatches({
    plugins: [previewManifest], entryPoints: [path.join(dir, 'main.tsx')], outfile: path.join(dir, 'preview.js'), bundle: true, format: 'iife', minify: true,
    // 模板字面量中的换行和尾部空格一同转义，生成文件不依赖编辑器保留行尾空格。
    supported: { 'template-literal': false },
    target: ['es2019', 'chrome108', 'safari16'], jsx: 'automatic', legalComments: 'none', metafile: true,
    loader: { '.css': 'text', '.png': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning'
  }));
  console.log('[预览] design/previews/' + name + '/preview.js  ' + Math.round(Object.values(r.metafile.outputs)[0].bytes / 1024) + 'KB');
}
