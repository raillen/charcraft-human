# Backlog de melhorias

Lista viva de pendências. Itens marcados como **PENDENTE** não são o foco atual; o foco atual está em "Em andamento".

## Em andamento — Style packs (ADR-001)

- [x] F1: contrato de estilo — `core/styleRules.ts` (pools de sorteio, identidade, capabilities) + `engine/styles/` (`StyleModule`: rig/metrics/landmarks); `prng`, `configUpdate` e `characterBuilder` consomem o contrato; highpoly/voxel como módulos exaustivos sobre `ArtStyleId`.
- [x] F2: capability routing — todos os decisões de geometria blocky (39 arquivos: hair, builders, accessories, textures, geometry, garments) consultam `StyleRules.blocky` em vez de `artStyle === 'voxel'`.
- [x] F3 (protótipo): módulo `makehuman` — base hm08 + 24 targets macro CC0 (assets/makehuman), bake CPU por gênero/idade/músculo/gordura, correção de A-pose→rest, rig canônico posicionado na malha, auto-skinning por proximidade, olhos/blink compartilhados, roupa/cabelo via contrato. Preset `preset_makehuman`.
- [ ] F3.1: **artefatos de skinning** (leque/pernas abertas no corpo makehuman) — trocar auto-skinning por proximidade pelos pesos reais do rig MakeHuman (MHX2/MPFB ou dados de rig); hoje vértices recebem ossos errados.
- [ ] F3.2: métricas de largura/radio ainda procedurais no makehuman (roupa flutua um pouco); derivar colisores da malha morphada.
- [ ] F4: perfis de aleatoriedade por estilo + parâmetros extras namespaced no inspetor; export validado com SkinnedMesh + morphs.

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
