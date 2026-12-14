/**
 * Base URL of the heavy runtime assets (MPFB2, mhpacks, LowPolyRes, animations).
 *
 * The assets are not on the code branch: they live on the repository's `assets`
 * branch (see docs/OVERVIEW.md). `vite.config.ts` decides at build/dev time:
 * - `public/assets/` exists locally (after `npm run assets:fetch`, in CI and in the
 *   Pages deploy) → served from this app, under `BASE_URL + 'assets/'`;
 * - otherwise (e.g. a Google AI Studio import, which only takes the first
 *   1000 files of the repository) → `__POLYFORGE_ASSET_BASE__` points at the
 *   published copy on GitHub Pages, which serves with CORS.
 * `VITE_ASSET_BASE_URL` overrides both.
 */
declare const __POLYFORGE_ASSET_BASE__: string | undefined;

function withTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

/** Absolute or root-relative URL ending in `/`, e.g. `/assets/` or `https://…/assets/`. */
export function resolveAssetBaseUrl(): string {
  const override = typeof __POLYFORGE_ASSET_BASE__ === 'string' ? __POLYFORGE_ASSET_BASE__ : '';
  if (override) {
    return withTrailingSlash(override);
  }
  const viteBase = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${withTrailingSlash(viteBase)}assets/`;
}
