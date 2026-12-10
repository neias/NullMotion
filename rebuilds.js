// MotionClone rebuilds: an optional second draft layer for a reference. `npm run rebuild`
// (scripts/import-rebuild.mjs) places `<id>.rebuild.mp4` in the ignored .local-media/ folder
// and records it in .local-media/rebuilds.json. Nothing here is committed or published.
import { readFile, stat } from 'node:fs/promises';

export const rebuildFile = id => `${id}.rebuild.mp4`;
export const rebuildSrc = id => `/media/references/${rebuildFile(id)}`;

// Reads the manifest; a missing or broken file simply means "no rebuilds".
export async function readRebuilds(manifestUrl) {
  try {
    const value = JSON.parse(await readFile(manifestUrl, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

// Adds `rebuild` to every reference whose rebuild video is present. `exists(id)` is passed in
// so the rule can be tested without touching the real library.
export async function attachRebuilds(references, manifest, exists) {
  return Promise.all(references.map(async reference => {
    const entry = Object.hasOwn(manifest, reference.id) ? manifest[reference.id] : null;
    if (!entry || !(await exists(reference.id))) return reference;
    const ssim = Number(entry.ssim);
    return { ...reference, rebuild: {
      src: rebuildSrc(reference.id),
      source: 'MotionClone',
      ...(Number.isFinite(ssim) ? { ssim: Math.round(ssim * 1000) / 1000 } : {})
    } };
  }));
}

export const fileExists = async url => { try { return (await stat(url)).isFile(); } catch { return false; } };
