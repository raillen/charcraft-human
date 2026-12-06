import { getStyleRules } from '../../core/styleRules';
import * as THREE from 'three';
import { ModuleBuildContext } from './context';
import { buildModularHairGroup } from '../hair/hairstyles';
import { captureSecondaryMotion } from '../secondaryMotion';
import { applyHairClearance } from '../hair/clearance';
import { HeadSurfaceParams } from '../anatomy/faceSurface';
import { getBakedBody } from '../styles/makehuman/morph';
export function buildHair(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
    ctx.clear('hair');
    if (config.hair.style === 'bald') return;

    const baked = config.artStyle === 'makehuman'
      ? getBakedBody(config, ctx.metrics.totalHeight)
      : null;
    const cran = baked?.cranium;
    const cranRadius = cran
      ? (cran.radii[0] + cran.radii[1] + cran.radii[2]) / 3
      : ctx.metrics.headRadius;

    const surfaceParams: HeadSurfaceParams = {
      style: config.artStyle,
      radius: cranRadius,
      head: config.head,
      gender: config.body.gender,
      eyes: config.eyes,
      craniumFit: cran,
    };

    const hairGroup = buildModularHairGroup({
      config,
      surfaceParams,
      landmarks: ctx.landmarks,
      makeMat: (spec) => ctx.makeMat(spec, config, wireframe),
    });

    if (!hairGroup) return;
    ctx.addOutline(hairGroup, config, 0.78);
    if (!getStyleRules(config.artStyle).blocky) {
      applyHairClearance(hairGroup, {
        metrics: ctx.metrics,
        landmarks: ctx.landmarks,
        surfaceParams,
        topFit: config.top.fit,
        back: config.accessories.back,
        headwear: config.accessories.headwear,
      });
    }
    const dynamicMeshes: THREE.Mesh[] = [];
    hairGroup.traverse((object) => {
      if (object instanceof THREE.Mesh && object.userData.secondaryFlex) dynamicMeshes.push(object);
    });
    for (const mesh of dynamicMeshes) captureSecondaryMotion(mesh);
    ctx.register('hair', ctx.rig.head, hairGroup);
}
