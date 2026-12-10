// Attach a finished MotionClone rebuild to a reference as its second draft layer.
//
//   npm run rebuild -- --reference <id> --job <MotionClone>/data/<job id>
//
// The rebuild's output.mp4 is hard-linked (copied across drives) to
// .local-media/<id>.rebuild.mp4 and recorded in .local-media/rebuilds.json. Both stay out of
// Git. The MotionClone job is only read. The rebuild must be as long as the reference, because
// the preview plays it in step with the film.
import { copyFile, link, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const TOLERANCE = .1; // seconds: MotionClone renders the source's own frame count

export async function importRebuild({ reference, job, target = fileURLToPath(new URL('..', import.meta.url)) }) {
  if (!/^[a-z0-9-]+$/.test(reference || '')) throw new Error('--reference must be a reference id such as 5db95a3a7c73.');
  if (!job) throw new Error('--job must point at a MotionClone job folder (MotionClone/data/<job id>).');
  const read = async file => JSON.parse(await readFile(file, 'utf8'));
  const exists = async file => { try { return (await stat(file)).isFile(); } catch { return false; } };

  const policy = await read(path.join(target, 'data', 'reference-policy.json'));
  if (Object.hasOwn(policy.excluded, reference)) throw new Error(`${reference} is excluded by the reference policy.`);
  // The same catalog the server serves: the local library first, then the showcase.
  let catalog = null;
  for (const file of [path.join(target, 'public', 'references', 'catalog.json'), path.join(target, 'showcase', 'references', 'catalog.json')]) {
    if (await exists(file)) { catalog = await read(file); break; }
  }
  const entry = catalog?.references?.find(item => item.id === reference);
  if (!entry) throw new Error(`No reference ${reference} in the library. Pick one listed by /api/references.`);

  const output = path.join(job, 'output.mp4'), verificationFile = path.join(job, 'verification.json');
  if (!(await exists(output)) || !(await exists(verificationFile))) throw new Error(`${job} has no finished rebuild (output.mp4 and verification.json).`);
  const verification = await read(verificationFile);
  if (Math.abs(Number(verification.duration) - entry.duration) > TOLERANCE) {
    throw new Error(`The rebuild lasts ${verification.duration}s but ${reference} lasts ${entry.duration}s; it would drift out of sync. Was it rebuilt from this reference?`);
  }

  const media = path.join(target, '.local-media');
  await mkdir(media, { recursive: true });
  const destination = path.join(media, `${reference}.rebuild.mp4`), partial = destination + '.part';
  await rm(partial, { force: true });
  let method = 'linked';
  try { await link(output, partial); }
  catch { await copyFile(output, partial); method = 'copied'; }
  await rename(partial, destination); // replaces an earlier rebuild of the same reference

  const manifestFile = path.join(media, 'rebuilds.json');
  const manifest = (await exists(manifestFile)) ? await read(manifestFile) : {};
  manifest[reference] = {
    source: 'MotionClone', job: path.basename(path.resolve(job)),
    ssim: Number(verification.ssim_mean), frames: Number(verification.compared_frames), duration: Number(verification.duration),
    imported: new Date().toISOString()
  };
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return { reference, name: entry.name, method, ssim: manifest[reference].ssim };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { values } = parseArgs({ options: { reference: { type: 'string' }, job: { type: 'string' } } });
    const result = await importRebuild(values);
    console.log(`Attached the MotionClone rebuild to ${result.name} (${result.reference}): ${result.method}, SSIM ${result.ssim.toFixed(3)}.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
