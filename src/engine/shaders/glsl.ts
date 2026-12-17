export const CUSTOM_VERTEX_SHADER = /* glsl */ `
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform float uVertexSnap;
  uniform float uAffineWarp;
  uniform float uJitter;
  uniform float uTime;
  uniform vec3 uLightDir;
  uniform vec3 uKeyColor;
  uniform vec3 uFillSkyColor;
  uniform vec3 uFillGroundColor;
  uniform float uLightIntensity;

  varying vec3 vNormalView;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying vec2 vUv;
  varying vec2 vAffineUv;
  varying float vClipW;
  varying vec3 vWorldPos;
  varying vec3 vVertexLight;
  varying vec3 vVertColor;

  void main() {
    #ifdef USE_COLOR
      vVertColor = color;
    #else
      vVertColor = vec3(1.0);
    #endif
    vec3 objectNormal = vec3(normal);
    vec3 transformed = vec3(position);
    #include <morphtarget_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>

    vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvPos = viewMatrix * worldPos;
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * objectNormal);
    vNormalWorld = normalize(mat3(modelMatrix) * objectNormal);

    // Authentic per-vertex Gouraud illumination (used by Retro PS1 & Retro N64)
    vec3 L = normalize(uLightDir);
    float ndl = max(dot(vNormalWorld, L), 0.0);
    float hemi = vNormalWorld.y * 0.5 + 0.5;
    vec3 amb = mix(uFillGroundColor, uFillSkyColor, hemi) * 0.55;
    vVertexLight = (uKeyColor * (ndl * 0.92 + 0.14) + amb) * uLightIntensity;

    vec4 clipPos = projectionMatrix * mvPos;

    // Authentic Retro PS1 clip-space vertex snapping + optional geometric jitter
    if (uVertexSnap > 0.001) {
      float grid = mix(240.0, 52.0, clamp(uVertexSnap, 0.0, 1.0));
      vec2 ndc = clipPos.xy / max(0.0001, clipPos.w);
      vec2 snapped = floor(ndc * grid + 0.5) / grid;
      if (uJitter > 0.001) {
        float j = sin(uTime * 15.0 + worldPos.x * 29.0 + worldPos.y * 23.0) * (uJitter * 0.0045);
        snapped += vec2(j, -j * 0.7);
      }
      clipPos.xy = snapped * clipPos.w;
    }

    vUv = uv;
    vClipW = max(0.001, clipPos.w);
    // Perspective-uncorrected UV simulation for PS1 affine texture warping
    vAffineUv = uv * mix(1.0, vClipW, clamp(uAffineWarp, 0.0, 1.0));

    gl_Position = clipPos;
  }
`;

export const CUSTOM_FRAGMENT_SHADER = /* glsl */ `
  uniform int uMode; // 1=toon, 2=cel, 3=unlit, 4=pixelart, 5=ps1, 6=n64, 7=handpainted, 8=clay, 9=matcap, 10=outline
  uniform vec3 uColor;
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform sampler2D uBumpMap;
  uniform float uHasBump;
  uniform float uBumpScale;
  uniform sampler2D uMatCap;
  uniform vec3 uLightDir;
  uniform vec3 uKeyColor;
  uniform vec3 uFillSkyColor;
  uniform vec3 uFillGroundColor;
  uniform vec3 uRimColor;
  uniform float uLightIntensity;
  uniform float uShadowSteps;
  uniform float uSaturation;
  uniform float uContrast;
  uniform float uDithering;
  uniform float uGrain;
  uniform float uPosterize;
  uniform float uSpecular;
  uniform float uRoughness;
  uniform float uMetalness;
  uniform float uIsSkin;
  uniform float uIsHair;
  uniform float uVirtualRes;
  uniform float uAoStrength;
  uniform float uAffineWarp;
  uniform float uOpacity;
  uniform float uAlphaTest;

  varying vec3 vNormalView;
  varying vec3 vNormalWorld;
  varying vec3 vViewPos;
  varying vec2 vUv;
  varying vec2 vAffineUv;
  varying float vClipW;
  varying vec3 vWorldPos;
  varying vec3 vVertexLight;
  varying vec3 vVertColor;

  float bayer4(vec2 pos) {
    vec2 p = mod(floor(pos), 4.0);
    int idx = int(p.y) * 4 + int(p.x);
    if (idx == 0) return 0.0 / 16.0;
    if (idx == 1) return 8.0 / 16.0;
    if (idx == 2) return 2.0 / 16.0;
    if (idx == 3) return 10.0 / 16.0;
    if (idx == 4) return 12.0 / 16.0;
    if (idx == 5) return 4.0 / 16.0;
    if (idx == 6) return 14.0 / 16.0;
    if (idx == 7) return 6.0 / 16.0;
    if (idx == 8) return 3.0 / 16.0;
    if (idx == 9) return 11.0 / 16.0;
    if (idx == 10) return 1.0 / 16.0;
    if (idx == 11) return 9.0 / 16.0;
    if (idx == 12) return 15.0 / 16.0;
    if (idx == 13) return 7.0 / 16.0;
    if (idx == 14) return 13.0 / 16.0;
    return 5.0 / 16.0;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  // Smooth bilinear 2D value noise (continuous across UV space, zero rectangular cell steps)
  float valueNoise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  vec3 acesToneMap(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  vec3 linearToSrgb(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3(0.0031308), c));
  }

  vec3 adjustSrgbColor(vec3 col) {
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(luma), col, uSaturation);
    col = (col - 0.5) * uContrast + 0.5;
    return clamp(col, 0.0, 1.0);
  }

  void main() {
    vec2 sampleUv = vUv;
    if (uMode == 5 && uAffineWarp > 0.001) {
      sampleUv = mix(vUv, vAffineUv / vClipW, clamp(uAffineWarp, 0.0, 1.0));
    }
    if (uMode == 4) {
      float vr = max(32.0, uVirtualRes);
      sampleUv = floor(sampleUv * vr) / vr;
    }

    vec4 tex = texture2D(uMap, sampleUv);
    if (uAlphaTest > 0.001 && tex.a < uAlphaTest) discard;
    // In WebGL2 with SRGBColorSpace, both uColor and tex.rgb are linear RGB!
    vec3 albedo = mix(uColor, uColor * tex.rgb, uHasMap) * vVertColor;

    float faceSign = gl_FrontFacing ? 1.0 : -1.0;
    vec3 N = normalize(vNormalWorld) * faceSign;
    vec3 Nv = normalize(vNormalView) * faceSign;

    // Subtle procedural bump relief for non-skin cloth/leather in custom shaders
    // Uses UV-offset bilinear sampling instead of dFdx(hCenter) to avoid 2x2 pixel quad stepping
    if (uHasBump > 0.5 && uIsSkin < 0.5 && uMode != 3 && uMode != 4 && uMode != 5) {
      const float eps = 1.0 / 256.0;
      float hCenter = texture2D(uBumpMap, sampleUv).r;
      float dHdU = texture2D(uBumpMap, sampleUv + vec2(eps, 0.0)).r - hCenter;
      float dHdV = texture2D(uBumpMap, sampleUv + vec2(0.0, eps)).r - hCenter;
      vec3 tangentU = normalize(cross(vec3(0.0, 1.0, 0.0), N) + vec3(1e-4, 0.0, 0.0));
      vec3 tangentV = normalize(cross(N, tangentU));
      N = normalize(N - (tangentU * dHdU + tangentV * dHdV) * (uBumpScale * 18.0));
    }

    vec3 L = normalize(uLightDir);
    vec3 V = normalize(vViewPos);
    vec3 Vw = normalize(cameraPosition - vWorldPos);
    vec3 H = normalize(L + Vw);

    float ndlRaw = dot(N, L);
    float halfLambert = ndlRaw * 0.5 + 0.5;
    float hemiT = N.y * 0.5 + 0.5;
    vec3 hemiEnv = mix(uFillGroundColor, uFillSkyColor, hemiT);

    // Sculpted hemisphere + height ambient occlusion (keeps lower creases grounded)
    float heightAO = smoothstep(-0.15, 0.85, vWorldPos.y) * 0.18 + 0.82;
    float normAO = clamp(N.y * 0.28 + 0.78, 0.42, 1.0);
    float ao = mix(1.0, normAO * heightAO, uAoStrength);

    float fresnel = pow(1.0 - max(dot(Nv, V), 0.0), 3.0);
    float specExp = mix(48.0, 10.0, clamp(uRoughness, 0.0, 1.0));
    float specRaw = pow(max(dot(N, H), 0.0), specExp);
    float metalBoost = 1.0 + uMetalness * 1.4;

    vec3 linearCol = albedo;

    if (uMode == 3) {
      // Unlit (clean color + subtle studio light multiplier)
      linearCol = albedo * mix(0.85, 1.15, clamp(uLightIntensity * 0.5, 0.0, 1.0));
    } else if (uMode == 1 || uMode == 2 || uMode == 10) {
      // Toon (mode 1) / Cel Shading (mode 2) / Outline Ink (mode 10)
      float steps = max(2.0, floor(uShadowSteps + 0.5));
      float scaled = clamp(halfLambert * steps, 0.0, steps - 0.001);
      float bandIdx = floor(scaled);
      float bandFrac = fract(scaled);
      float edgeW = uMode == 1 ? 0.24 : 0.095;
      float band = (bandIdx + smoothstep(1.0 - edgeW, 1.0, bandFrac)) / (steps - 1.0);

      // Rich chroma-shifted shadow (warm skin shadows, cool blue-violet cloth shadows)
      vec3 shadowShift = mix(vec3(0.46, 0.48, 0.64), vec3(0.66, 0.45, 0.42), uIsSkin);
      vec3 shadowCol = albedo * shadowShift * (0.65 + hemiEnv * 0.55);
      vec3 litCol = albedo * (uKeyColor * (0.88 + 0.28 * uLightIntensity) + hemiEnv * 0.18);

      // Crisp graphic specular highlight (soft, texture-modulated sheen on hair; no flat polygon blotches)
      float specThresh = uIsHair > 0.5 ? 0.68 : 0.62;
      float specSoft = uIsHair > 0.5 ? 0.24 : (uMode == 1 ? 0.12 : 0.04);
      float specAtten = uIsSkin > 0.5 ? 0.45 : (uIsHair > 0.5 ? 0.28 : 1.0);
      float roughAtten = clamp((0.9 - uRoughness) * 5.0, 0.0, 1.0);
      float specMask = smoothstep(specThresh - specSoft, specThresh + specSoft, specRaw) * uSpecular * metalBoost * (1.0 - uRoughness * 0.55) * specAtten * roughAtten;
      vec3 specCol = mix(uKeyColor, albedo * 1.4 + vec3(0.35), uMetalness) * specMask * (uIsHair > 0.5 ? 0.32 : 0.65);

      // Clean key-gated rim light
      float rimGate = smoothstep(-0.2, 0.6, ndlRaw + 0.35);
      vec3 rimCol = uRimColor * smoothstep(0.42, 0.72, fresnel) * rimGate * (uIsSkin > 0.5 ? 0.16 : 0.22);

      linearCol = mix(shadowCol, litCol, clamp(band, 0.0, 1.0)) * ao + specCol + rimCol;
    } else if (uMode == 4) {
      // Pixel Art Shader (halftone Bayer stepped lighting + rich palette)
      float steps = max(2.0, floor(uShadowSteps + 0.5));
      float d = bayer4(gl_FragCoord.xy * 0.5) - 0.5;
      float q = floor(clamp(halfLambert + d * max(0.2, uDithering) * 0.34, 0.0, 0.999) * steps) / (steps - 1.0);
      vec3 shadowTint = albedo * mix(vec3(0.38, 0.42, 0.56), vec3(0.58, 0.38, 0.36), uIsSkin);
      vec3 litCol = albedo * uKeyColor * (0.95 + 0.24 * uLightIntensity);
      linearCol = mix(shadowTint, litCol, q) * ao;
    } else if (uMode == 5) {
      // Authentic Retro PS1 Shader (faceted/Gouraud hybrid + punchy shadow contrast)
      vec3 faceN = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
      float faceNdl = max(dot(faceN, L), 0.0);
      vec3 facetLight = (uKeyColor * (faceNdl * 0.96 + 0.12) + hemiEnv * 0.36) * uLightIntensity;
      vec3 retroLight = mix(vVertexLight, facetLight, 0.58);
      linearCol = albedo * retroLight * ao;
    } else if (uMode == 6) {
      // Authentic Retro N64 Shader (soft Gouraud vertex lighting + warm tri-color fill)
      vec3 gouraud = albedo * mix(vVertexLight, vec3(0.95) * uLightIntensity, 0.14) * ao;
      linearCol = gouraud * vec3(1.03, 1.01, 0.98);
    } else if (uMode == 7) {
      // Hand Painted Indie Shader (wrapped diffuse + warm SSS terminator + continuous filtered brushstroke + rim)
      float wrapDiff = clamp((ndlRaw + 0.38) / 1.38, 0.0, 1.0);
      float smoothDiff = smoothstep(0.06, 0.94, wrapDiff);

      // Continuous bilinear painterly brush variation, filtered by screen-space UV derivatives (zero blocky cells!)
      vec2 brushCoord = vec2(vUv.x * 22.0, vUv.y * 34.0);
      float fw = max(fwidth(brushCoord.x), fwidth(brushCoord.y));
      float filterFade = 1.0 - smoothstep(0.25, 1.1, fw);
      float n1 = valueNoise2D(brushCoord);
      float n2 = valueNoise2D(brushCoord * 2.1 + vec2(5.7, 3.1));
      float brushVal = ((n1 * 0.68 + n2 * 0.32) - 0.5) * filterFade;
      float strokeAmp = uIsSkin > 0.5 ? 0.008 : (uIsHair > 0.5 ? 0.024 : 0.018 * clamp(uRoughness, 0.25, 1.0));
      float t = clamp(smoothDiff + brushVal * strokeAmp, 0.0, 1.0);

      // Warm subsurface glow along shadow terminator (brings skin and cloth alive!)
      float sssBand = exp(-pow((ndlRaw - 0.08) * 3.8, 2.0));
      vec3 sssTint = mix(vec3(0.18, 0.08, 0.05), vec3(0.38, 0.12, 0.08), uIsSkin);
      vec3 sssCol = albedo * sssTint * sssBand * 0.72;

      vec3 coolShadow = albedo * mix(vec3(0.42, 0.46, 0.62), vec3(0.62, 0.42, 0.40), uIsSkin) * (0.7 + hemiEnv * 0.5);
      vec3 warmLight = albedo * uKeyColor * (0.92 + 0.26 * uLightIntensity);

      // Category-tuned painterly specular & rim (soft matte skin/cotton, richer sheen on hair & metals)
      float catSpecScale = uIsSkin > 0.5 ? 0.28 : (uIsHair > 0.5 ? 0.72 : mix(0.42, 0.85, uMetalness));
      float softSpec = pow(max(dot(N, H), 0.0), mix(36.0, 10.0, uRoughness)) * uSpecular * metalBoost * (1.0 - uRoughness * 0.65) * catSpecScale;
      float catRimScale = uIsSkin > 0.5 ? 0.68 : 1.0;
      vec3 rimCol = uRimColor * fresnel * (0.12 + 0.11 * clamp(ndlRaw * 0.5 + 0.5, 0.0, 1.0)) * catRimScale;

      linearCol = mix(coolShadow, warmLight, t) * ao + sssCol + uKeyColor * softSpec + rimCol;
    } else if (uMode == 8) {
      // Clay Render (studio sculptor matte clay with cavity depth and soft sheen)
      vec3 clayBase = vec3(0.56, 0.49, 0.44);
      float wrap = clamp((ndlRaw + 0.3) / 1.3, 0.0, 1.0);
      vec3 lit = clayBase * (uKeyColor * wrap * 0.95 * uLightIntensity + hemiEnv * 0.42);
      float sheen = pow(max(dot(N, H), 0.0), 18.0) * 0.12;
      float rim = fresnel * 0.16;
      linearCol = lit * mix(1.0, ao, 0.75) + vec3(sheen + rim);
    } else if (uMode == 9) {
      // MatCap (view-space normal lookup blended cleanly with albedo)
      vec2 mUv = Nv.xy * 0.48 + 0.5;
      vec3 mc = texture2D(uMatCap, mUv).rgb;
      linearCol = mix(mc * 0.85, mc * (albedo * 1.45 + vec3(0.06)), 0.68) * uLightIntensity * ao;
    }

    // Tone map linear -> sRGB BEFORE artistic sRGB grading, dithering & posterization
    vec3 srgbCol = linearToSrgb(acesToneMap(linearCol));
    srgbCol = adjustSrgbColor(srgbCol);

    // Authentic Bayer dithering & color quantization (PS1 / Pixel Art / custom)
    if (uMode == 5) {
      float ditherAmt = max(0.45, uDithering);
      float d = (bayer4(gl_FragCoord.xy * 0.5) - 0.5) * (0.16 * ditherAmt);
      float levels = max(5.0, uPosterize > 1.0 ? min(uPosterize, 10.0) : 9.0);
      srgbCol = floor(clamp(srgbCol + d, 0.0, 1.0) * levels + 0.5) / levels;
    } else if (uPosterize >= 2.0) {
      float d = (bayer4(gl_FragCoord.xy) - 0.5) * uDithering * 0.1;
      srgbCol = floor(clamp(srgbCol + d, 0.0, 1.0) * uPosterize + 0.5) / uPosterize;
    } else if (uDithering > 0.01 && uMode != 4) {
      float d = (bayer4(gl_FragCoord.xy) - 0.5) * uDithering * 0.08;
      srgbCol = clamp(srgbCol + d, 0.0, 1.0);
    }

    if (uGrain > 0.005) {
      float g = (hash12(gl_FragCoord.xy) - 0.5) * uGrain * 0.09;
      srgbCol = clamp(srgbCol + g, 0.0, 1.0);
    }

    gl_FragColor = vec4(srgbCol, uOpacity * tex.a);
  }
`;
