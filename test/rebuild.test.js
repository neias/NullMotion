import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { rebuildAction, stillTime, SEEK_LEAD, MAX_STEER } from '../public/rebuild.mjs';
import { attachRebuilds, readRebuilds, rebuildSrc } from '../rebuilds.js';
import { importRebuild } from '../scripts/import-rebuild.mjs';
import { createApp } from '../server.js';

test('the card on screen follows the film; the others hold their still', () => {
  const section = { start: 2, length: 4 };
  assert.equal(stillTime(section), 4.2);
  const act = (state) => rebuildAction({ seeking: false, still: 4.2, ...state });
  // Paused film: the active card seeks to the exact frame, and stays paused.
  assert.deepEqual(act({ active: true, playing: false, filmTime: 3, playerTime: 2.9 }), { play: false, seekTo: 3, rate: 1 });
  // Playing film, far off (a new section): one seek, a little ahead to cover the seek.
  assert.deepEqual(act({ active: true, playing: true, filmTime: 3, playerTime: 4.2 }), { play: true, seekTo: 3 + SEEK_LEAD, rate: 1 });
  // Playing film, close: no seek; behind speeds up, ahead slows down, in sync plays at 1.
  const behind = act({ active: true, playing: true, filmTime: 3, playerTime: 2.8 });
  assert.equal(behind.seekTo, null); assert.ok(behind.rate > 1);
  const ahead = act({ active: true, playing: true, filmTime: 3, playerTime: 3.2 });
  assert.equal(ahead.seekTo, null); assert.ok(ahead.rate < 1);
  assert.equal(act({ active: true, playing: true, filmTime: 3, playerTime: 3.01 }).rate, 1);
  assert.ok(act({ active: true, playing: true, filmTime: 3, playerTime: 2.55 }).rate <= 1 + MAX_STEER);
  // Inactive: paused on its still, never playing, even while the film plays.
  assert.deepEqual(act({ active: false, playing: true, filmTime: 3, playerTime: 0 }), { play: false, seekTo: 4.2, rate: 1 });
  assert.deepEqual(act({ active: false, playing: true, filmTime: 3, playerTime: 4.2 }), { play: false, seekTo: null, rate: 1 });
  // A seek in flight is never stacked with another.
  assert.equal(rebuildAction({ active: true, playing: false, filmTime: 3, playerTime: 0, seeking: true, still: 4.2 }).seekTo, null);
});

test('only references with a manifest entry and a file get a rebuild', async () => {
  const references = [{ id: 'aaa' }, { id: 'bbb' }, { id: 'ccc' }];
  const manifest = { aaa: { ssim: .86074 }, bbb: { ssim: .9 }, toString: { ssim: 1 } };
  const result = await attachRebuilds(references, manifest, async id => id === 'aaa');
  assert.deepEqual(result[0].rebuild, { src: rebuildSrc('aaa'), source: 'MotionClone', ssim: .861 });
  assert.equal(result[1].rebuild, undefined, 'manifest entry without a file');
  assert.equal(result[2].rebuild, undefined, 'file without a manifest entry');
  assert.deepEqual(await readRebuilds(new URL('file:///definitely/missing/rebuilds.json')), {});
});

test('import-rebuild links a finished MotionClone job and refuses one that would drift', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'null-rebuild-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const target = path.join(root, 'null'), job = path.join(root, 'MotionClone', 'data', '0cc724d8188e');
  await mkdir(path.join(target, 'data'), { recursive: true });
  await mkdir(path.join(target, 'showcase', 'references'), { recursive: true });
  await mkdir(job, { recursive: true });
  await writeFile(path.join(target, 'data', 'reference-policy.json'), JSON.stringify({ excluded: { gone: 'x' } }));
  await writeFile(path.join(target, 'showcase', 'references', 'catalog.json'), JSON.stringify({ references: [{ id: 'ref1', name: 'Motion study', duration: 2.837 }] }));
  await writeFile(path.join(job, 'output.mp4'), 'rebuilt-video-bytes');
  await writeFile(path.join(job, 'verification.json'), JSON.stringify({ duration: 2.783, ssim_mean: .8607, compared_frames: 167 }));

  const result = await importRebuild({ reference: 'ref1', job, target });
  assert.equal(result.reference, 'ref1');
  assert.equal(await readFile(path.join(target, '.local-media', 'ref1.rebuild.mp4'), 'utf8'), 'rebuilt-video-bytes');
  const manifest = JSON.parse(await readFile(path.join(target, '.local-media', 'rebuilds.json'), 'utf8'));
  assert.equal(manifest.ref1.job, '0cc724d8188e');
  assert.equal(manifest.ref1.frames, 167);
  assert.ok(!JSON.stringify(manifest).includes(root), 'the manifest records no local paths');
  await assert.rejects(stat(path.join(target, '.local-media', 'ref1.rebuild.mp4.part')), 'no partial file is left');

  await assert.rejects(importRebuild({ reference: 'missing', job, target }), /No reference missing/);
  await assert.rejects(importRebuild({ reference: 'gone', job, target }), /excluded/);
  await assert.rejects(importRebuild({ reference: '../x', job, target }), /reference id/);
  await writeFile(path.join(job, 'verification.json'), JSON.stringify({ duration: 9, ssim_mean: .8 }));
  await assert.rejects(importRebuild({ reference: 'ref1', job, target }), /drift out of sync/);
});

test('the server answers 404 for a rebuild that was never imported', async t => {
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${base}/media/references/never-imported-0000.rebuild.mp4`)).status, 404);
  assert.equal((await fetch(`${base}/media/references/nexa-references-2095595661559574528.rebuild.mp4`)).status, 404);
  assert.equal((await fetch(`${base}/media/references/..%2fserver.rebuild.mp4`)).status, 403);
});
