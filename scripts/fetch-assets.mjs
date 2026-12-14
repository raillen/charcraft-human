#!/usr/bin/env node
/**
 * Downloads the heavy runtime assets into public/assets/.
 *
 * They live on this repository's `assets` branch, not on the code branch, so the
 * code branch stays under the 1000-file import limit of Google AI Studio.
 * public/assets/ becomes a shallow clone of that branch: run this again to
 * update it, and commit/push from inside public/assets/ to publish asset changes.
 *
 * Without public/assets/ the app still runs: it loads the published copy from
 * GitHub Pages (see vite.config.ts).
 *
 * Usage: npm run assets:fetch
 * Env:   ASSETS_REPO   git URL of the repository (default: this checkout's origin)
 *        ASSETS_BRANCH branch holding the assets (default: assets)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'public', 'assets');
const branch = process.env.ASSETS_BRANCH || 'assets';
const DEFAULT_REPO = 'https://github.com/raillen/charcraft-human.git';

function git(args) {
  try {
    execFileSync('git', args, { stdio: 'inherit' });
  } catch {
    console.error(`\nFalhou: git ${args.join(' ')}\nConfira a conexão e se o branch "${branch}" existe em ${repo}.`);
    process.exit(1);
  }
}

function originUrl() {
  try {
    return execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

const repo = process.env.ASSETS_REPO || originUrl() || DEFAULT_REPO;

if (fs.existsSync(path.join(target, '.git'))) {
  console.log(`Atualizando public/assets (branch ${branch})...`);
  git(['-C', target, 'pull', '--ff-only', '--depth', '1', 'origin', branch]);
} else if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
  console.error(
    'public/assets/ já existe e não é um clone do branch de assets.\n' +
      'Renomeie ou apague a pasta e rode `npm run assets:fetch` de novo.',
  );
  process.exit(1);
} else {
  console.log(`Baixando os assets (branch ${branch}) para public/assets...`);
  fs.rmSync(target, { recursive: true, force: true });
  git(['clone', '--depth', '1', '--single-branch', '--branch', branch, repo, target]);
}
console.log('Assets prontos em public/assets/.');
