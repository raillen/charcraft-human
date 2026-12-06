# ADR-001 — Style packs: estilos como módulos autocontidos

- **Status:** aceito (2026-11-29)
- **Branch:** `feat/style-packs`

## Contexto

`artStyle` era um switch global (`'highpoly' | 'voxel'`) com remendos `style === 'voxel'`
espalhados por `core/prng.ts`, `core/configUpdate.ts`, `engine/characterBuilder.ts`,
`engine/hair/*` e `engine/textures/*`. A aleatoriedade era compartilhada entre estilos,
e qualquer estilo novo (ex.: corpo + rig MakeHuman, assets core CC0) exigiria religar
o projeto inteiro.

O usuário propôs: cada estilo funciona como indivíduo, com regras e componentes
próprios; cabelo/roupa/acessório compartilhados apenas onde o contrato permitir.

## Decisão

1. **`StyleRules` (core, `src/core/styleRules.ts`)** — pools de sorteio (cabeça/olhos/
   sobrancelha), defaults de identidade ao trocar de estilo e capabilities
   (`baseMeshPreview`, `restoreHiResOnLeaveRetro`). Vive em core para que randomizador
   e config updates não dependam do engine.
2. **`StyleModule` (engine, `src/engine/styles/`)** — contrato de backend:
   `createRig()` (nomes de ossos canônicos), `computeMetrics()`, `computeFaceLandmarks()`.
   Registry exaustivo sobre `ArtStyleId` (novo id = erro de compilação até existir módulo).
   highpoly e voxel usam o `proceduralBackend` compartilhado (100% código).
3. **Núcleo semântico comum** — `gender/age/height/weight/musculature/bodyFat` continuam
   compartilhados para presets, locks, histórico e inspetor coerentes entre estilos.
   Regras e componentes por estilo; parâmetros exclusivos futuros em bloco namespaced.
4. **Compartilhamento por contrato** — builders de cabelo/roupa/acessório consomem
   `rig + metrics + landmarks` (o `ModuleBuildContext` atual), nunca `config.artStyle`.
   Onde o contrato não fecha, o módulo declara capability e usa variante própria.
5. **MakeHuman como terceiro módulo (F3)** — base hm08 + targets CC0 com bake na CPU em
   tempo de edição; rig mapeado aos nomes canônicos via joint cubes/pesos; helpers
   morphados derivados em metrics/landmarks/colliders para bodyFit/clearance.

## Fases

- **F1 (feito):** contrato + registry; prng/configUpdate/characterBuilder roteados;
  testes de paridade de pools/identidade/capabilities. Sem mudança visual.
- **F2:** mover os `style === 'voxel'` internos de `hair/*`/textures para variantes
  dentro dos módulos (capability routing de cabelo/roupa/acessório).
- **F3:** módulo `makehuman` (assets CC0, morphs, rig adapter, helpers→colisores).
- **F4:** perfis de aleatoriedade por estilo + parâmetros extras no inspetor;
  export validado com SkinnedMesh + morphs.

## Consequências

- O contrato "100% procedural" passa a ser **por estilo**: highpoly/voxel seguem 100%
  gerados em código; makehuman será paramétrico sobre dado CC0 (documentado aqui).
- Troca de rig por estilo (hoje o rig é único na assembly) chega na F3, junto com o
  módulo que precisa de rig próprio; a assembly manterá snapshot/rest_pose ao trocar.
- Assets CC0 entram no repo quando a F3 começar (alguns MB); licença verificada no FAQ
  oficial MakeHuman/MPFB ("build a character generator of your own, no restriction").
- Voxel permanece preservado e desligado na UI/random (requisito existente).
