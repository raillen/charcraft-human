import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Mpfb2RigPreset } from '../../../types/character';
import { setMpfb2Provider } from './data';

let installed = false;

/** Registers the local MPFB2 CC0 asset files from `public/assets/mpfb2` for Node.js tests. */
export function ensureMpfb2TestProvider(): void {
  if (installed) return;
  installed = true;
  const root = join(process.cwd(), 'public/assets/mpfb2');

  setMpfb2Provider({
    base: () => readFileSync(join(root, '3dobjs/base.obj'), 'utf8'),
    vertexGroups: () => readFileSync(join(root, 'mesh_metadata/basemesh_vertex_groups.json'), 'utf8'),
    macroConfig: () => readFileSync(join(root, 'targets/macrodetails/macro.json'), 'utf8'),
    rig: (preset: Mpfb2RigPreset) =>
      readFileSync(join(root, `rigs/standard/rig.${preset}.json`), 'utf8'),
    weights: (preset: Mpfb2RigPreset) =>
      readFileSync(join(root, `rigs/standard/weights.${preset}.json`), 'utf8'),
    target: (relativePath: string) => {
      try {
        const raw = readFileSync(join(root, 'targets', relativePath));
        const isGzip = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
        return isGzip ? gunzipSync(raw).toString('utf8') : raw.toString('utf8');
      } catch {
        return null;
      }
    },
  });
}
