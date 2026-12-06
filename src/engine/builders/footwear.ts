import { getStyleRules } from '../../core/styleRules';
import { ModuleBuildContext } from './context';
import { createShoeSilhouette } from '../geometryHelpers';
export function buildFootwear(ctx: ModuleBuildContext): void {
  const { config, wireframe } = ctx;
    ctx.clear('footwear');
    const m = ctx.metrics;
    const style = config.artStyle;
    const fw = config.footwear;
    if (!getStyleRules(style).blocky && fw.style === 'barefoot') return;

    const skinMat = ctx.makeMat(
      {
        color: config.body.skinColor,
        roughness: config.materials.skinRoughness,
        isSkin: true,
      },
      config,
      wireframe
    );

    const primaryMat = ctx.makeMat(
      { color: fw.primaryColor, roughness: 0.62, metalness: 0.05 },
      config,
      wireframe
    );
    const secMat = ctx.makeMat(
      { color: fw.secondaryColor, roughness: 0.56, metalness: 0.08 },
      config,
      wireframe
    );
    const soleMat = ctx.makeMat(
      { color: fw.soleColor, roughness: 0.82, metalness: 0.02 },
      config,
      wireframe
    );

    for (const side of [-1, 1] as const) {
      const footBone = side > 0 ? ctx.rig.footL : ctx.rig.footR;
      const { group } = createShoeSilhouette({
        style,
        shoeType: fw.style,
        footSize: m.footSize,
        soleHeight: fw.soleHeight,
        ankleRadius: m.legRadius * 0.62,
        laces: fw.laces,
        primaryMat,
        secondaryMat: secMat,
        soleMat,
        skinMat,
      });
      ctx.addOutline(group, config);
      ctx.register('footwear', footBone, group);
    }
}
