# PolyForge Studio — Overview do projeto

Panorama técnico do estado atual: o que existe, como as peças se encaixam, onde estão os gargalos e o que falta. Para o histórico de pendências use `docs/BACKLOG.md`; para decisões de arquitetura, `docs/adr/`.

---

## 1. O que é

Gerador de personagens 3D no navegador (React 19 + Three.js 0.187 + Vite 8 + Tailwind 4, TypeScript estrito). O usuário parte de uma seed ou de um preset, ajusta corpo, rosto, cabelo, roupas, material e shader, aplica poses e animações e exporta GLB/GLTF/OBJ/STL.

| Métrica | Valor |
| --- | --- |
| Código TS/TSX em `src/` | ~48 mil linhas |
| Testes (`npm test`, `node:test` via `tsx`) | 31 arquivos, ~150 casos (~10 min completos) |
| Assets em `public/assets/` (branch `assets`) | ~385 MB (mhpacks 294 MB, mpfb2 56 MB, animações 26 MB, lowpolyres 7 MB) |
| Estilos de geometria | `mpfb2` (padrão) e `lowpolyres` |
| Pacotes MakeHuman (`mhpacks`) | 65 packs, 590 malhas, 79 skins, 1025 texturas |
| Clipes Cinevva CC0 | 359 (99 poses estáticas e 260 animações) |

---

## 2. Mapa do código

```
src/
├── App.tsx                  Estado da aplicação (config, viewport, histórico), atalhos, modais
├── main.tsx
├── types/character.ts       CharacterConfig: o contrato central de tudo
├── core/                    Lógica pura, sem Three.js
│   ├── prng.ts              Seed → DNA → randomizeCharacter / enforceCompatibility
│   ├── schema.ts            Validação/migração de config
│   ├── styleRules.ts        Pools de sorteio e capacidades por estilo
│   ├── configUpdate.ts      Patches por seção, paletas, seleção de shader
│   ├── history.ts           Undo/redo
│   ├── storage.ts           Persistência em localStorage (schema v2)
│   └── archetypes.ts, faceExpression.ts, exportDefaults.ts, catalog.ts …
├── engine/
│   ├── viewportEngine.ts    Cena, câmera, luzes, loop de render, coalescência de rebuilds
│   ├── characterBuilder.ts  ModularCharacterAssembly: reconstrói só os módulos cuja assinatura mudou
│   ├── rigSystem.ts         HumanoidRig canônico (+ ossos de twist em rigTwist.ts)
│   ├── styles/
│   │   ├── registry.ts      StyleModule (rig, métricas, landmarks, builders)
│   │   ├── mpfb2/           hm08 + Catmull-Clark L1, ~1200 targets, máscaras de pele, 4 rigs
│   │   └── lowpolyres/      hm08 13k vértices + escultura procedural (estilo clássico)
│   ├── mhpacks/             Roupas/cabelos/skins MakeHuman: loader, fitter .mhclo, oclusão e clearance
│   ├── garments/            Fitting procedural, bodyFit (shrinkwrap), cobertura e colisão
│   ├── hair/                Cabelo procedural por cards e shells (para estilos sem pack)
│   ├── animation/
│   │   ├── cinevva/         Parser GLB/BVH, retarget (direção de osso + delta de repouso), catálogo, miniaturas
│   │   └── faceAnimation.ts Piscar, expressões
│   ├── shaders/             Material estilizado (toon, cel, painterly, PS1…) e PBR
│   ├── textures/            Cache de texturas por chave (evicção com aposentadoria)
│   ├── accessories/, anatomy/, geometry/ …
│   └── exporters.ts         Cena de export, blendshapes, LOD
├── components/              UI (TopToolbar, ViewportOverlay, Inspector com abas e seções)
│   └── inspector/ClipCard.tsx  Card de miniatura (stick figure SVG animado)
├── hooks/                   Catálogos assíncronos, persistência, foco, atalhos, test harness
└── dev/studioTestHarness.ts window.__POLYFORGE_TEST__ para Playwright
tools/                       Scripts de ingestão (Python) e bake de miniaturas (tsx)
```

### Fluxo de dados

1. **Config.** Toda mudança da UI vira um `CharacterConfig` novo via `patchCharacterSection`. O `App` empilha no histórico e persiste.
2. **Viewport.** `StudioViewportEngine.updateConfig` agrupa mudanças rápidas num único rebuild e espera os assets assíncronos (MPFB2, mhpacks, animação) antes de reconstruir.
3. **Assembly.** `ModularCharacterAssembly.rebuildAll` compara assinaturas por módulo (`body`, `head`, `hair`, `top`, …) e reconstrói só o que mudou. Os builders do estilo ativo produzem `SkinnedMesh` ligados ao mesmo `HumanoidRig`.
4. **Roupas mhpacks.** Fit `.mhclo` sobre o corpo morfado, depois clearance contra o corpo (consulta BVH de ponto mais próximo) e por fim oclusão: vértices do corpo cobertos são removidos com erosão no pescoço e nas bordas.
5. **Animação.** O clipe procedural ou Cinevva é amostrado em espaço de mundo e retargetado para o rig canônico (membros por direção de osso; tronco, clavículas e pés por delta em relação ao repouso). Poses estáticas são apoiadas no chão pelo ponto de contato mais baixo.
6. **Render.** O shader ativo define se o material é PBR (`MeshStandard`/`Physical`) ou o `ShaderMaterial` estilizado.

---

## 3. Subsistemas e estado

### 3.1 MPFB2 (corpo padrão)
- Malha hm08 com subdivisão Catmull-Clark nível 1 (~53k vértices, ~107k triângulos).
- `macroStack.ts` resolve gênero, idade, peso, músculo, altura, proporções e ancestralidade a partir do `macro.json` oficial. `targetMapping.ts` mapeia ~200 sliders para targets.
- Pele procedural (`skinTexture.ts`):
  - LUT UV→corpo 3D de 256² com amostragem bilinear protegida contra costuras.
  - Mottling coerente em espaço 3D e tile de poros.
  - Rubor nas articulações (joelhos, cotovelos, nós dos dedos, tornozelos, dedos dos pés), com centroides dos vertex groups `joint-*`.
  - Máscaras oficiais de SSS, lábios, unhas, pálpebras e orelhas.
  - Roupa-base com bordas anti-aliased.
  - Normal map de poros tileável (256², repeat 14) quando não há skin de pack.
- **Pendências conhecidas.** Costas tortas e proporções estranhas em algumas seeds: a causa ainda não foi isolada. Os suspeitos são combinações extremas de macros vindas do randomizador e os pesos da coluna no preset de rig. Ver §6.

### 3.2 Rig e skinning
- `HumanoidRig` canônico compartilhado pelos estilos.
- Ossos de roll/twist (antebraço, braço, coxa e canela) distribuem a torção e evitam o efeito "embrulho de bala".
- Máximo de 4 influências por vértice (`topFourInfluences`).

### 3.3 Roupas (mhpacks + garments)
- `mhcloFitter.ts`: fit por referência triangular do MakeHuman.
- `garmentClearance.ts`: consultas BVH com refit por pose, o que trocou a busca O(n·m) e removeu o travamento ao gerar aleatório.
- Oclusão do corpo sob a roupa com erosão no colarinho, para que a pele não apareça entre gola e pescoço.
- Materiais:
  - Anisotropia 8 nas texturas dos packs.
  - `polygonOffset` por camada (`GARMENT_LAYER_RANK`: roupa íntima < calça/calçado/luva < top/vestido/macacão), para eliminar z-fighting e o "pisca-pisca" de textura durante a animação.
- **Pendências conhecidas.**
  - Algumas peças continuam mal encaixadas em corpos extremos: os `.mhclo` são feitos para o corpo base.
  - Não há simulação de tecido; vestidos e saias seguem os ossos da coxa.

### 3.4 Cabelo
- Packs MakeHuman com material de fibra:
  - Sheen, especular baixo e alpha-to-coverage.
  - Tinta preservando o detalhe dos fios (`hairTint.ts`).
  - Env map reduzido.
- Procedural (`engine/hair/`): cards com textura alpha, shells e física simples (gravidade e brisa).
- **Limitação.** Os cards dos packs são de baixa densidade. Cabelo realmente natural exige mais camadas de cards por estilo ou um shading com sombreamento interno (dual-lobe Marschner simplificado).

### 3.5 Animação
- O parser GLB próprio:
  - Suporta tempos por canal.
  - Suporta CUBICSPLINE: pega o valor do meio de cada tripla de keyframe e trata a interpolação como linear.
- O retarget usa a direção de cada osso nos braços, pernas e dedos, o que preserva as proporções do personagem em vez de copiar rotações locais e absorve a diferença T-pose × braços abaixados.
- Quadril, coluna, pescoço, cabeça, clavículas e pés usam **delta em relação ao repouso**: com a fonte em repouso, esses ossos ficam no repouso do personagem. Os "vetores de osso" dessas regiões (pelve→spine_01, clavícula→braço, tornozelo→dedos) não significam a mesma coisa em cada rig; copiar a direção deles inclinava a pelve 25–45°, arqueava as costas, levantava os ombros e torcia os pés.
- Por isso o repouso de cada fonte precisa ser uma postura neutra em pé. O Bandai usa uma tabela fixa (`BANDAI_NEUTRAL_REST`, tirada do quadro 0 de `byebye_normal`), já que os arquivos de caminhada começam no meio do passo.
- Rigs de origem aceitos, detectados pelos nomes dos ossos:
  - Unreal/UAL (`pelvis`, `thigh_l`...): Cinevva e poses MakeHuman.
  - Mixamo (`mixamorig:Hips`, `LeftUpLeg`...), inclusive armatures em centímetros com escala 0.01.
  - Uma correção de yaw vira a origem para +Z com o lado esquerdo em +X (o Soldier do three.js vem virado 180°).
- Clipes Mixamo de teste (grupo **Mixamo (teste)**):
  - 9 clipes dos personagens Xbot, Soldier e Michelle dos exemplos do three.js (tag r170), listados em `mixamoSamples.ts`.
  - Os termos da Mixamo não permitem redistribuir os arquivos, então eles **não** ficam no repositório. O navegador baixa do GitHub do three.js quando o clipe é escolhido.
  - Os testes leem um cache local opcional, preenchido por `npx tsx tools/fetch_mixamo_samples.ts` em `.cache/mixamo-samples/` (ignorado pelo git). Sem o cache, o teste Mixamo é pulado.
- Bibliotecas de mocap em BVH (`bvh.ts` + `mocapLibraries.ts`):
  - O parser BVH lê a hierarquia, canais e ordem de Euler, escolhe um frame de repouso e gera um pack igual aos da Cinevva. `findBvhLoop` acha um ciclo cujas pontas combinam.
  - Perfis de rig: CMU (`LHipJoint`, `Spine1`, `Neck1`...) e Bandai (`UpperLeg_L`...).
  - Quando o frame de repouso está no meio de um passo, `straightLegRaise` estima a altura da perna esticada pela altura das coxas, para os pés não flutuarem.
  - **CMU (mocap)**: 15 clipes (idle, andar, correr, sentar, acenar, salsa...) recortados em loops e versionados em `public/assets/animations/cmu/`. A licença da CMU permite redistribuir. Para regerar a partir do repositório cgspeed: `npx tsx tools/build_cmu_clips.ts <cmu-mocap/data> [clip-id...]`.
  - **Bandai Namco (teste)**: 9 clipes CC BY-NC 4.0, **não** versionados. O navegador baixa do GitHub da Bandai Namco (commit fixo). Os testes usam o cache opcional de `npx tsx tools/fetch_bandai_samples.ts` em `.cache/bandai-motion/`.
  - Limitação: a CMU tem um osso de pescoço a mais (`Neck` → `Neck1`); o peito e a cabeça ficam exatos, mas o segmento peito→pescoço só fica aproximado.
- Poses estáticas:
  - Apoiadas no chão por `poseFloorShift`, sobre pés, joelhos, quadril, mãos ou cabeça, conforme a pose.
  - Ficam na aba **Poses**, separadas das **Animações**.
- Miniaturas:
  - `tools/build_anim_thumbnails.ts` gera `public/assets/animations/thumbnails.json` (~90 KB gzip).
  - `ClipCard` desenha um stick figure com profundidade e anima ao passar o mouse.
  - Regerar sempre que o manifesto mudar: `npx tsx tools/build_anim_thumbnails.ts`.

### 3.6 Shaders e texturas
- O modo PBR usa os materiais do Three.js. Os modos estilizados (toon, cel, painterly, retro PS1 etc.) compartilham `glsl.ts`.
- `textures/textureCache.ts` faz cache por chave, com até 72 texturas vivas, e aposenta as removidas em vez de chamar `dispose` imediatamente.
- **Sobre gerar texturas com IA (Google Flow e similares):** é viável para roupas e skins, mas tem três requisitos:
  1. Texturas no **layout UV exato** do hm08 e de cada `.mhclo`. Geradores de imagem não respeitam UV, então o caminho prático é gerar *materiais tileáveis* (tecidos, couro, malha) e aplicá-los por máscara de UV.
  2. Licença compatível: os assets atuais são CC0 ou AGPL-compatíveis.
  3. Normal e roughness coerentes com o albedo.

  A recomendação é começar por uma biblioteca de ~20 tecidos tileáveis com variação procedural de cor.

---

## 4. Performance

| Ponto | Estado |
| --- | --- |
| Abertura | O chunk principal ficou mais leve com o lazy-load do `lowpolyres`. Assets MPFB2 e mhpacks chegam de forma assíncrona. |
| Gerar aleatório | Antes levava vários segundos por causa da busca de ponto mais próximo O(n·m). Agora usa BVH com refit e faz um único rebuild por randomização. |
| Pele procedural | Laço por pixel no main thread (padrão 1024², até 2048²). Fica em cache por chave de config, então só é refeita quando cor, maquiagem etc. mudam. |
| Rebuild por slider | Coalescido. Só os módulos com assinatura alterada são reconstruídos. |

**Próximos ganhos de performance:**
- Mover a geração da pele (`createMpfb2SkinTexture`) e o fitting de roupas para um Web Worker com `OffscreenCanvas`.
- Na primeira carga, gerar a pele a 512² e refinar para a resolução final quando a thread ficar ociosa.
- O deploy do Pages ainda sobe os ~385 MB de assets a cada publicação. Um CDN dedicado evitaria isso.

---

## 5. Testes e ferramentas

```bash
npm run assets:fetch   # cópia local dos assets (branch `assets`) em public/assets/
npm run dev            # http://localhost:3000
npx tsc --noEmit -p .  # typecheck
npm test               # suíte completa (~10 min)
npx tsx --test src/engine/animation/cinevva/cinevva.test.ts   # um arquivo
```

- **Harness de browser:** `window.__POLYFORGE_TEST__` (`loadSeed`, `loadConfig`, `setView`, `focus`, `setPoseCase`, `randomBatch`…). É usado por scripts Playwright de verificação visual.
- **CI:** `.github/workflows/ci.yml` roda typecheck e a suíte. `deploy-pages.yml` publica o build no Pages. Os dois fazem checkout do branch `assets` em `public/assets/` antes. Depois de mudar só os assets, rode o deploy manualmente (workflow_dispatch), porque push no branch `assets` não dispara o deploy.
- **Assets fora do branch de código:** `public/assets/` está no `.gitignore` e vem do branch `assets`. Motivo: o Google AI Studio importa só os primeiros 1.000 arquivos do repositório, em ordem alfabética, e os ~4.600 arquivos de assets cortavam `src/`. Sem a pasta local, `vite.config.ts` aponta o app para a cópia publicada no Pages (`src/engine/assetBase.ts`). Com ela (`npm run assets:fetch`, CI, deploy), o app serve os arquivos locais. Os testes precisam da cópia local.

---

## 6. Prioridades recomendadas

1. **Costas tortas e proporções (MPFB2).** Montar um lote de seeds com screenshots de costas e perfil, e medir a curvatura da coluna no rest pose em cada combinação de macros. Depois limitar os extremos no randomizador (`prng.ts`/`styleRules.ts`) e revisar os pesos de `spine_*` no preset `game_engine`.
2. **Encaixe de roupas em corpos extremos.** Aplicar ao `.mhclo` os mesmos targets macro do corpo (o MakeHuman faz isso via proxy), em vez de depender só do clearance.
3. **Cabelo natural.**
   - Shading de fibra com dois lobos especulares deslocados ao longo da tangente.
   - Sombreamento interno por profundidade do card.
   - Mais densidade nos estilos mais usados.
4. **Texturas de tecido.** Biblioteca tileável (procedural ou gerada por IA) com normal e roughness, aplicada por máscara aos packs sem textura boa.
5. **Worker para pele e fitting.** Elimina os travamentos que restam ao trocar seeds.
6. **Assets fora do git** (LFS ou CDN).

---

## 7. Convenções

- Commits no formato `tipo(escopo): resumo` (`feat`, `fix`, `perf`, `ci`, `docs`).
- Todo comportamento novo de engine ganha um teste em `node:test`. Para visual, usar os scripts de screenshot com o harness.
- Assets de terceiros mantêm a licença original (ver `public/assets/*/LICENSE*`). Créditos aparecem no `CreditsModal`.
