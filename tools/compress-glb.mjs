import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, meshopt, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildingsDir = path.join(rootDir, 'public', 'assets', 'buildings');
const noCompress = process.argv.includes('--no-compress');
const pilotOnly = process.argv.includes('--pilot');
const onlyArgIdx = process.argv.indexOf('--only');
const onlyPrefixes = onlyArgIdx >= 0 && process.argv[onlyArgIdx + 1]
  ? process.argv[onlyArgIdx + 1].split(',').map((s) => s.trim()).filter(Boolean)
  : null;

async function main() {
  if (!fs.existsSync(buildingsDir)) {
    console.log('No buildings directory found at', buildingsDir);
    return;
  }

  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
    });

  const manifestPath = path.join(buildingsDir, 'manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : null;

  let files = fs.readdirSync(buildingsDir)
    .filter((f) => f.endsWith('.glb'))
    .sort();

  if (pilotOnly) {
    files = files.filter((f) => f.startsWith('yijiao.') || f.startsWith('archive.'));
  } else if (onlyPrefixes && onlyPrefixes.length > 0) {
    files = files.filter((f) => onlyPrefixes.some((p) => f.startsWith(p + '.')));
  }

  if (noCompress) {
    console.log('--no-compress specified; skipping gltf-transform pass.');
    return;
  }

  for (const file of files) {
    const filePath = path.join(buildingsDir, file);
    const beforeBytes = fs.statSync(filePath).size;
    const doc = await io.read(filePath);
    await doc.transform(
      dedup(),
      prune(),
      weld({ tolerance: 1e-4 }),
      quantize(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' })
    );
    await io.write(filePath, doc);
    const afterBytes = fs.statSync(filePath).size;
    const ratio = ((afterBytes / Math.max(1, beforeBytes)) * 100).toFixed(1);
    console.log(`Compressed ${file}: ${(beforeBytes / 1024).toFixed(1)} KB -> ${(afterBytes / 1024).toFixed(1)} KB (${ratio}%)`);
  }

  if (manifest && Array.isArray(manifest.buildings)) {
    for (const entry of manifest.buildings) {
      if (entry.lodUrls) {
        entry.bytes = {};
        for (const [lodKey, relUrl] of Object.entries(entry.lodUrls)) {
          const abs = path.join(rootDir, 'public', relUrl.replace(/^\.\//, ''));
          if (fs.existsSync(abs)) {
            entry.bytes[lodKey] = fs.statSync(abs).size;
          }
        }
      }
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    console.log('Updated manifest.json byte sizes.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
