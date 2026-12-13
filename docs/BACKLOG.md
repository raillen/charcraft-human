# Backlog de melhorias

Lista viva de pendências. Itens marcados como **PENDENTE** não são o foco atual; o foco atual está em "Em andamento".

## Deploy e CI

- [x] GitHub Pages via Actions (`.github/workflows/deploy-pages.yml`): build com `--base=/charcraft-human/`, artefato `dist` via `upload-pages-artifact`. Entra em vigor quando o PR da branch `feat/mpfb2-mhpacks-clipping-perf` for mergeado na `main` (workflow dispara em push na `main` ou manual via `workflow_dispatch`).
- [x] CI de testes em PRs/push na `main` (`.github/workflows/ci.yml`): typecheck + suíte completa em job separado do deploy (timeout 40 min; suíte local ~10 min).
- [ ] Assets de ~375 MB em `public/` no histórico git: avaliar Git LFS ou CDN para uploads de Pages mais rápidos (artefato atual sobe tudo a cada deploy).

## Em andamento — Style packs (ADR-001 / ADR-002)

- [x] F1: contrato de estilo — `core/styleRules.ts` (pools de sorteio, identidade, capabilities) + `engine/styles/` (`StyleModule`: rig/metrics/landmarks); `prng`, `configUpdate` e `characterBuilder` consomem o contrato sobre `ArtStyleId`.
- [x] F2: capability routing — decisões de geometria blocky consultam `StyleRules.blocky`.
- [x] F3 (MakeHuman clássico preservado como `lowpolyres`): base hm08 de 13,3k vértices + 24 targets macro CC0 (`assets/makehuman`) + escultura procedural mantidos em `engine/styles/lowpolyres/` com preset `preset_lowpolyres` e migração de `artStyle: 'makehuman'` → `'lowpolyres'`.
- [x] F4 (migração `mpfb2`): novo estilo padrão em `engine/styles/mpfb2/` usando dados CC0 de `public/assets/mpfb2/` — loader assíncrono com cache e descompressão `.target.gz`, subdivisão Catmull-Clark nível 1 opcional (53.514 vértices soldados / 107.024 triângulos), `macroStack.ts` (`macro.json` + ancestria africana/asiática/caucasiana, proporções, copa/firmeza mamária e faixa `'baby'`), `targetMapping.ts` (~200 alvos anatômicos, cabeças, expressões e assimetria), texturas até 2048 px com máscaras anatômicas (`sss.png`, `mpfb_*.jpg`), 4 presets de rig (`default`, `game_engine`, `game_engine_with_breast`, `mixamo`) com pesos interpolados na subdivisão e controles namespaced em `config.mpfb2`.
- [x] F4.1: blendshapes opcionais no GLB (deltas dos morphs ativos: parâmetros MPFB2 + targets mhpacks, com influences) e code-split do `lowpolyres` — assets movidos para `public/assets/lowpolyres/` com fetch sob demanda (chunk principal 8,8 MB → 1,7 MB). Conversão bump→normal map na exportação incluída.

## Fase 7 — Performance e exportação

- [x] LOD real de exportação: decimação por clustering (médio 8 mm / baixo 16 mm) com médias de skin weights e deltas de morph por cluster; malhas skinned inclusas.
- [x] Bump→normal map na exportação glTF (gradiente Sobel da altura, cacheado).
- [ ] Atlas de materiais por UV-remap (consolidação por material idêntico já existe; atlas de verdade exigiria remapeamento por malha).
- [x] Round-trip Godot 4.8 headless: GLB exportado (skinned + 8 blend shapes) importa com 23 malhas, 1 esqueleto e blend shapes resolvidos por nome.
- [ ] Validação manual em Blender (binário ausente nesta máquina; mesmo GLB abre por ser glTF padrão).

## Pendente — Corpo (rosto, pescoço, braços, mãos, tronco/torso)

Analisar, corrigir e implementar melhorias de qualidade/anatomia/acabamento em:

- [ ] Rosto (proporções, olhos, nariz, boca, orelhas, mandíbula, acabamento da malha)
- [x] Pescoço — blend raiz→tronco e topo→mandíbula sem degrau (parcial; colarinho ainda marca)
- [ ] Braços (ombro↔cotovelo↔punho, continuidade, proporção, deltóide sem vinco)
- [x] Mãos — dedos/polegar sem outline por segmento (mão lendo como peça única); palma+4 dedos+polegar esculpidos
- [ ] Tronco/torso (peito/cintura/quadril, continuidade com pescoço e braços)
- [x] **Pele vazando pela roupa** — `garments/bodyFit.ts` (shrinkwrap+offset em rest-space) projeta todo vértice de roupa/acessório para fora dos colisores do corpo (torso, deltóide, quadril, pernas), adaptando a QUALQUER tipo de corpo. Aplicado a tops e bottoms; validado em balanced/broad/pear.
- [x] **Novo parâmetro `bodyFat` (0–1)** + slider "Gordura corporal"; métricas aumentam cintura/quadril/profundidade e espessura de braços/pernas.
- [x] **Morphs de torso**: barriga volumosa (plus-size) projetada para frente, parede abdominal e latíssimos (musculoso), cintura em V quando seco+musculoso.
- [x] **Presets `preset_muscular` e `preset_plus`** + randomizador gera builds claramente gordos/musculosos.
- [x] Morphs de braços/pernas — deltóide/bíceps/tríceps e quadríceps/panturrilha crescem com musculatura; gordura amacia o taper (sem tubo). `bodyFat`/`musculature` ligados a braços, pernas e mangas/calças.
- [ ] Continuidade ombro↔torso (deltóide↔trapézio) e colarinho/decote sem degrau.
- [ ] **Bordas de roupa serrilhadas**: cava do tank "rasgada" contra o deltóide e gola da camiseta em "dentes" — suavizar decote/cava (efeito colateral do bodyFit em sleeveless).
- [ ] Acabamento do rosto (boca/nariz decalque duro, vinco mandíbula↔pescoço).

## Pendente — Cabelo

- [ ] **Coque duplo (twin_buns / space_buns):** os dois coques ainda parecem "ninhos" bagunçados com leque liso entre eles no topo. Refazer como coques limpos, volumosos e bem assentados.
- [ ] **Diferenciação de cortes:** muitos cortes parecem o mesmo corte base. Dar silhuetas/estruturas realmente distintas por estilo (curto, médio, longo, cacheado, preso, etc.).
- [ ] **Franja do afro** pode descer sobre a sobrancelha em alguns ângulos; ajustar clearance frontal.
- [ ] Acabamento fino dos clumps (densidade na franja, menos "leque" nas pontas).

## Concluído (referência)

- Cabelo por clumps sólidos esculpidos com degradê (match das referências), sem careca.
- Clearance de chapéu/boné (cabelo dentro do acessório) e de mochila/capa.
- Parâmetros: volume, densidade, cores, degradê raiz→ponta, cor/quantidade de reflexo (mechas).
- Física secundária (gravidade, brisa, ondulação) com raiz fixa.
