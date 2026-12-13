import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setRawProvider } from './data';

let installed = false;

/** Registers the local LowPolyRes MakeHuman CC0 asset files for Node.js test runs. */
export function ensureLowPolyResTestProvider(): void {
  if (installed) return;
  installed = true;
  setRawProvider({
    base: () => readFileSync(join(process.cwd(), 'assets/makehuman/base.obj'), 'utf8'),
    target: (suffix) => {
      try {
        return readFileSync(join(process.cwd(), 'assets/makehuman/targets', suffix), 'utf8');
      } catch {
        return null;
      }
    },
    weights: () => readFileSync(join(process.cwd(), 'assets/makehuman/default_weights.mhw'), 'utf8'),
    skel: () => readFileSync(join(process.cwd(), 'assets/makehuman/default.mhskel'), 'utf8'),
  });
}

/** @deprecated Alias kept for existing lowpolyres test call sites. */
export const ensureMakeHumanTestProvider = ensureLowPolyResTestProvider;
