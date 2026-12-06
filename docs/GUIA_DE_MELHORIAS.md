# Guia de melhorias técnicas e artísticas

**Projeto:** PolyForge Studio / charscraft  
**Revisão:** 27/11/2026  
**Estado:** diagnóstico estático e plano de implementação, não alterações já realizadas.

[Voltar ao README](../README.md)

## 0. Status de implementação (28/11/2026)

Esta seção registra o que já está no código e o que permanece no roadmap. A refatoração estrutural da mesma data preservou `CharacterConfig`, presets, locks, histórico, persistência e os pontos de entrada públicos.

| Fase | Status | Evidência principal |
| --- | --- | --- |
| 0 — Baseline | Concluída | Métricas em `docs/baseline/`; harness determinístico em `src/dev/studioTestHarness.ts`; 103 testes |
| 1 — Renderização limpa | Concluída | Ruído contínuo filtrado em `engine/shaders/glsl.ts`; trama automática removida em `engine/textures/fabric.ts`; efeitos PS1 isolados em `styledMaterial.ts`/`uniformSync.ts`; testes de `shaderSystem` |
| 2 — Anatomia e skinning | Concluída | Lofts com `smoothProfile`/`hardRingIndices`; braços, pernas, torso, pélvis, mangas e saias compartilham o esqueleto; testes de flexão, espaço de repouso e exportação |
| 3 — Rosto e landmarks | Concluída | `anatomy/faceSurface.ts` + `anatomy/landmarks.ts`; olhos, sobrancelhas, boca, óculos e máscaras ancorados na superfície |
| 4 — Cabelo e acessórios | Concluída | `hair/scalp.ts`, `hair/styles/*`, `hair/hairCardGeometry.ts` e `textures/hairCards.ts`; cards alpha com camadas de profundidade, franjas e clumps curvos; chapéus ocultam só a região coberta |
| 5 — Vestuário e cobertura | Concluída (v1) | `garments/coverage.ts` + `fitting.ts`: pernas/mãos/torso/mangas filtrados por cobertura, perfis de torso por peça, abertura frontal real em jaqueta/casaco/colete, calça com cós/carcela/passantes. A topologia ainda compartilha o loft base |
| 6 — Character DNA | Concluída (v1) | Streams independentes, arquétipos de silhueta, temas de cor, DNA visível na seed (`GENERATOR_VERSION = 4`); testes de lote, compatibilidade exaustiva de tops/bottoms e médias de silhueta |
| 7 — Desempenho e exportação | Pendente | Exportação atual validada por testes; falta simplificação real de malha, LOD medido e round-trip GLB/glTF em ferramenta externa |

A baseline das Fases 5/6 está em `docs/baseline/phase6-after.json`, com capturas em `docs/baseline/phase6/`. A rodada de movimento, acessórios, rosto e cabelo está em `docs/baseline/motion-after.json`, com capturas em `docs/baseline/motion/` e 103 testes de unidade. Ela corrige o torso/peito no espaço global, o skinning de torso/pélvis/mangas/saias, a colisão de saia/capa com as pernas, a cobertura de pernas sob calças/shorts, o movimento secundário de cabelo/capa, o piscar universal e os cards alpha de cabelo com oclusão parcial sob chapéus. Cada correção também passa por lotes visuais aleatórios registrados em `docs/baseline/random-qc/`.

Os links de linha das seções seguintes apontam para a revisão original do diagnóstico. Após a refatoração e a geração v4, os módulos foram divididos: `geometryHelpers` → `engine/geometry/*`; `characterBuilder` → `engine/builders/*`; `hairstyles` → `engine/hair/styles/*`; `textureGenerator` → `engine/textures/*`; `shaderSystem` → `engine/shaders/*`. Os barrels mantêm os caminhos antigos.

**Regra de avanço:** cada fase deve ser validada visualmente antes da próxima. As Fases 5 e 6 estão concluídas em primeira versão; a rodada de movimento também foi validada. A próxima etapa é a Fase 7 (desempenho/exportação) e o refinamento visual dos geradores de vestuário. A física de cabelo/capa é secundária e procedural; não é simulação completa nem curvas gravadas no GLB.

## 1. Objetivo e estratégia

Elevar o modo High Quality Low Poly a um padrão de personagens estilizados de jogos indie, mantendo a geração procedural em Three.js, a personalização modular e a exportação. A opção de permanecer 100% procedural, sem assets externos ou Blender no pipeline, é a estratégia proposta para esta etapa; não é uma limitação intrínseca do projeto.

O código já possui lofts anatômicos, perfis musculares, cabeça paramétrica, mechas por curvas, texturas procedurais, PRNG, regras de compatibilidade, esqueleto, poses e shaders. Não reescrever o aplicativo inteiro. Melhorar primeiro um personagem de referência e então generalizar cada solução.

Referências de direção artística: anatomia estilizada e roupas orgânicas de Palia, modularidade de Animal Crossing e silhuetas expressivas de jogos cartoon contemporâneos. Usar referências de forma, proporção e acabamento, sem copiar personagens específicos.

### Restrições

- Preservar a interface, CharacterConfig, presets, histórico, locks e persistência.
- Preservar os modos High Quality Low Poly e Voxel / Blocky; manter shaders retrô como estilos separados.
- Conservar a reprodução da randomização por seed dentro da mesma versão; salvar também configurações JSON completas e registrar mudanças visuais intencionais entre versões.
- Manter rigging, animações e exportação; validar formatos após mudanças.
- Trabalhar em branches pequenas, com um objetivo visual e testes por PR. Não misturar refatoração cosmética com mudanças de comportamento.
- Não aumentar indiscriminadamente a densidade de polígonos.

## 2. Diagnóstico do código existente

| Prioridade | Evidência na implementação | Consequência provável | Solução |
| --- | --- | --- | --- |
| P0 | [shaderSystem.ts, Hand Painted](../src/engine/shaderSystem.ts#L278-L299): ruído em células UV discretas | Listras, banding e textura repetitiva | Isolar e filtrar o ruído |
| P0 | [textureGenerator.ts](../src/engine/textureGenerator.ts#L772-L783): trama regular aplicada a tecidos não voxel | Estrias horizontais e verticais | Tornar trama opcional, filtrada e dependente do material |
| P0 | [shaderSystem.ts](../src/engine/shaderSystem.ts#L441-L443) e [atualização dos uniforms](../src/engine/shaderSystem.ts#L489-L494): vertex snapping pode permanecer fora do PS1 | Geometria HQ quantizada na tela se o valor for positivo | Isolar efeitos retrô |
| P1 | [geometryHelpers.ts](../src/engine/geometryHelpers.ts#L76-L183): anéis conectados diretamente, UV seam duplicada | Transições angulosas e costuras de normais | Interpolar perfis e tratar normais |
| P1 | [characterBuilder.ts](../src/engine/characterBuilder.ts#L281-L430): membros são meshes rígidas ligadas a ossos | Aparência de boneco articulado | Superfícies contínuas com skinning |
| P1 | [buildHead](../src/engine/characterBuilder.ts#L431-L558): elementos faciais posicionados por raio e constantes | Olhos, sobrancelhas e acessórios podem não acompanhar o rosto deformado | Landmarks compartilhados |
| P1 | [buildHair](../src/engine/characterBuilder.ts#L866-L886): afro formado por volumes icosaédricos independentes | Cabelo com aspecto de bolinhas | Massa capilar coesa e mechas |
| P2 | [buildTop](../src/engine/characterBuilder.ts#L1140-L1167): roupa baseada em torso ampliado | Peças com silhuetas parecidas e aparência rígida | Geradores específicos de vestuário |
| P2 | Corpo e roupas gerados em módulos distintos, sem mecanismo geral de ocultação localizado | Possíveis interseções e geometria oculta | Máscaras anatômicas e ajuste |
| P2 | [createStyledMaterial](../src/engine/shaderSystem.ts#L394-L459): bumpMap disponível no Standard, não consumido pelo shader customizado | Detalhes de tecido ausentes no Hand Painted | Integrar detalhe de superfície compatível |
| P3 | Muitos meshes e materiais; exportação converte shaders customizados | Custo de renderização e divergência viewport/GLB | Consolidar quando seguro e validar round-trip |

Os efeitos visuais são hipóteses fundamentadas em inspeção estática e nas capturas compartilhadas. O aplicativo não foi executado nesta revisão; não declarar uma causa confirmada sem experimento controlado. Os links apontam para a estrutura da revisão analisada; números de linha podem mudar.

### Baseline visual

As cinco capturas analisadas apresentaram aproximadamente 21.890–29.943 triângulos, 68–105 meshes e 68–105 chamadas reportadas pelo aplicativo. São observações de personagens individuais, não medições de desempenho do GPU.

Seeds de referência:

| Seed | Região a observar |
| --- | --- |
| PF-YNTR-2AAM | Moicano, ombros, cintura, pernas |
| PF-7NF3-TPYH | Boné, cabelo, camiseta, calçado |
| PF-NMGB-WJ3E | Cabelo volumétrico, saia, óculos |
| PF-274H-U3BE | Barba, gorro, cachecol, cintura |
| PF-FUE6-5JYZ | Cabelo volumétrico, paleta, roupas e acessórios |

Guardar JSON de cada caso, versão do código, configuração do shader, câmera, pose, resolução, DPR e condições de iluminação. Seeds isoladas podem depender da configuração inicial e dos locks. As capturas verify-r1 existentes no repositório são referências adicionais, não necessariamente os mesmos casos.

## 3. Roadmap e ordem de execução

| Fase | Entrega | Dependência | Gate de aprovação |
| --- | --- | --- | --- |
| 0 | Baseline e harness visual | Nenhuma | Capturas reproduzíveis e métricas registradas |
| 1 | Renderização limpa | 0 | Sem estrias indesejadas e efeitos retrô isolados |
| 2 | Anatomia, lofts e skinning | 1 | Silhueta natural em repouso e movimento |
| 3 | Rosto e landmarks | 2 (contrato de superfícies) | Feições coerentes em diferentes vistas |
| 4 | Cabelos e encaixes | 3 | Penteados coesos, sem elementos flutuantes |
| 5 | Vestuário e cobertura | 2–4 | Roupas distintas, sem clipping relevante |
| 6 | Randomização e direção artística | 3–5 | Variações coerentes e determinísticas |
| 7 | Otimização, exportação e regressão | Todas | Assets validados e métricas aceitáveis |

Cada fase deve resultar em uma melhoria verificável e permitir rollback. A fase 1 pode ser realizada sem migrar o rig.

## 4. Fase 0 — Baseline e testes visuais

**Arquivos:** `src/App.tsx`, `src/engine/viewportEngine.ts`, `src/core/prng.test.ts`, `src/core/history.test.ts`.

1. Criar uma branch, por exemplo `feat/hq-rendering-cleanup`.
2. Registrar o estado atual com os cinco JSONs e seeds, mais os presets Explorador, Alquimista, Estilista, Guardião e Voxel disponíveis.
3. Capturar frente, lateral, costas, três quartos e close facial com câmera, tamanho, pose e luz fixos. Usar Standard, Hand Painted e Clay para separar forma e material.
4. Adicionar um harness de teste browser com Playwright (dependência proposta, ainda não instalada). Preferir um modo de teste que aceite config JSON e aguarde a renderização estável antes da captura.
5. Registrar contagem de triângulos, meshes, materiais, draw calls e tempo de geração/render com condições iguais. Comparar GPU real separadamente de software WebGL.
6. Criar uma matriz de referência para poses neutra, caminhada e corrida, além de flexão de cotovelos e joelhos.

Comandos já previstos no projeto:

```bash
bun install
bun run lint
bun run build
bunx tsx --test src/core/prng.test.ts src/core/history.test.ts
```

Adicionar testes geométricos em arquivos novos (por exemplo `geometryHelpers.test.ts`), e depois um script de teste visual explícito no package.json. Não declarar que esses novos testes já existem.

**Aceitação:** baseline versionado; mesmas condições produzem resultados consistentes; capturas e medidas disponíveis para comparar cada alteração. Diferenças de GPU podem exigir tolerância visual, não apenas igualdade pixel a pixel.

## 5. Fase 1 — Renderização e artefatos (primeira implementação)

### 5.1 Isolar a origem das estrias

Em [shaderSystem.ts](../src/engine/shaderSystem.ts#L278-L299), o Hand Painted usa:

```glsl
float stroke = (hash12(floor(vec2(vUv.x * 64.0, vUv.y * 160.0))) - 0.5) * 0.045;
float t = clamp(smoothDiff + stroke, 0.0, 1.0);
```

Experimento A: substituir temporariamente por:

```glsl
float t = smoothDiff;
```

Experimento B: em [textureGenerator.ts](../src/engine/textureGenerator.ts#L772-L783), desabilitar somente a trama automática de algodão. Experimento C: desligar temporariamente grain, posterização e dithering. Experimento D: comparar material Standard com e sem mapa de tecido, desligar sombras e inspecionar normais e wireframe. Usar a mesma configuração e modificar apenas uma variável por vez; verificar também sobreposição de pele/roupa.

Se confirmada a contribuição do ruído UV, substituir hash de células por ruído contínuo interpolado, filtrado conforme a pegada do pixel (derivadas/fwidth quando aplicável). Intensidade menor na pele e dependente do material no tecido. Preferir grandes variações pictóricas de cor e evitar faixas repetidas. A trama deve ser opcional e coerente com a escala do tecido, com mipmaps e filtros adequados.

### 5.2 Isolar shaders retrô

Corrigir inicialização **e** atualização de uniforms em `createStyledMaterial()` e `updateShaderUniformsOnTree()`:

```ts
uVertexSnap: {
  value: active === 'retro_ps1'
    ? Math.max(0.25, shader.ps1VertexSnap)
    : 0,
}
```

Na atualização, usar `shader.activeShader` como fonte do modo ativo. Preservar as escolhas do usuário ao alternar estilos, mas não aplicar parâmetros exclusivos do PS1 em HQ. Verificar affine warp e jitter também.

### 5.3 Materiais, normais e iluminação

- Usar Standard como baseline de diagnóstico, não substituir todos os shaders definitivamente.
- Testar `roughness` por categoria (pele e algodão mais foscos; metal e olhos controlados) e reduzir specular/rim excessivos. Não usar um único material genérico em tudo.
- O Hand Painted atual é ShaderMaterial com iluminação própria e não consome o bumpMap recebido no MaterialSpec. Considerar MeshStandardMaterial com customização localizada via onBeforeCompile, ou implementar uma perturbação de normais correta no shader customizado. Validar espaço de cor, tone mapping, sombras e normal matrix; não assumir paridade automática.
- Manter os presets retrô intactos. Confirmar que materiais e texturas exportáveis continuam disponíveis.
- Em lofts indexados, UVs podem duplicar vértices na costura. Reconciliar normais coincidentes apenas onde a superfície deve ser suave; não fundir bordas intencionalmente duras.

**Aceitação:** comparar A/B com cinco seeds em Standard e Hand Painted. Superfícies limpas, sem listras não intencionais, sem perda da identidade artística e sem regressões voxel/PS1. Registrar quais causas foram realmente confirmadas.

## 6. Fase 2 — Anatomia, topologia e rigging

**Arquivos:** [geometryHelpers.ts](../src/engine/geometryHelpers.ts), [characterBuilder.ts](../src/engine/characterBuilder.ts), [rigSystem.ts](../src/engine/rigSystem.ts).

### 6.1 Evoluir createLoftGeometry

A função atual conecta anéis LoftRing diretamente. Aproveitar seus perfis e interpolar campos como rx, rz, xOffset, zOffset e squareness ao longo do eixo. Adotar interpolação monotônica ou Hermite com tangentes limitadas para evitar overshoot, raios negativos e auto-interseções. Manter densidade axial independente da radial. Não interpolar através de quebras de perfil explicitamente rígidas.

Contrato proposto, compatível por padrão com chamadas antigas:

```ts
interface LoftOptions {
  axialSubdivisions?: number;
  smoothProfile?: boolean;
  hardRingIndices?: number[];
  smoothUvSeam?: boolean;
}
```

Implementação sugerida: gerar anéis intermediários, criar índices com winding consistente, UVs coerentes com o comprimento, calcular normais e combinar normais dos pares de vértices da costura suave. Duplicar os vértices das tampas quando precisar manter a separação de normais. Validar valores finitos, índices, triângulos degenerados e continuidade.

Manter o caminho voxel com quinas e low poly intencionalmente facetado quando desejado.

### 6.2 Substituir juntas rígidas gradualmente

O rig já fornece ossos Hips, Spine, Chest, Neck, Head, membros e extremidades. Atualmente os segmentos corporais são meshes separadas, vinculadas aos ossos. Isso não é o mesmo que deformar uma malha por pesos.

Começar por um braço completo, usando os perfis upperArm e forearm. Construir uma única superfície com loops no cotovelo, em vez de sobrepor tampas. Atribuir pesos de transição aos ossos UpperArm e Forearm e usar o esqueleto existente. Repetir para a perna somente após o teste.

```ts
// Esboço conceitual: índices correspondem à ordem do Skeleton.
// Calcular os pesos em coordenadas de repouso.
const t = THREE.MathUtils.smoothstep(yLocal, blendStart, blendEnd);
skinIndices.push(boneAIndex, boneBIndex, 0, 0);
skinWeights.push(1 - t, t, 0, 0);

// Após preencher os atributos para todos os vértices:
geometry.setAttribute('skinIndex',
  new THREE.Uint16BufferAttribute(skinIndices, 4));
geometry.setAttribute('skinWeight',
  new THREE.Float32BufferAttribute(skinWeights, 4));
```

Criar THREE.SkinnedMesh, vincular THREE.Skeleton com bind matrices corretas na pose de repouso. O esboço não é um patch pronto: selecionar a orientação e os intervalos de pesos para cada membro, assegurar pesos normalizados, alinhar o espaço local e evitar aplicar transformações dos ossos duas vezes. Testar reconstrução de proporções e rebind. Materiais customizados também precisarão suportar skinning no vertex shader; começar com Standard.

A longo prazo, considerar uma superfície corporal conectada na cintura, ombros e quadris. Para simplificar, manter cabeça, mãos, pés e acessórios rígidos quando isso não causar defeitos. Preservar rig rígido no voxel.

### 6.3 Proporções e silhueta

Centralizar métricas anatômicas e landmarks corporais. O perfil deve variar por biotipo: ombros, quadril, cintura, tórax, musculatura, comprimento dos membros e idade. Evitar combinar parâmetros independentes em extremos incompatíveis.

**Aceitação:** membros sem degraus visíveis em repouso e sem grandes interseções ou colapsos na flexão; pesos válidos; testes em corpos pequenos, altos, largos e esguios; animações e exportação verificadas. Se deformação linear não bastar, investigar corretivos paramétricos antes de ampliar o escopo.

## 7. Fase 3 — Rosto e landmarks compartilhados

**Arquivos:** [createSculptedHeadGeometry](../src/engine/geometryHelpers.ts#L551-L667), [buildHead](../src/engine/characterBuilder.ts#L431-L558), [createFaceTexture](../src/engine/textureGenerator.ts#L464-L680), buildAccessories.

Hoje a malha da cabeça é deformada, mas olhos e outros componentes usam profundidades fixas relativas ao raio. Derivar pontos da própria superfície de cabeça.

```ts
interface SurfaceAnchor {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
  uv?: THREE.Vector2;
}
interface FaceLandmarks {
  leftEye: SurfaceAnchor;
  rightEye: SurfaceAnchor;
  noseBridge: SurfaceAnchor;
  noseTip: SurfaceAnchor;
  mouthCenter: SurfaceAnchor;
  leftMouthCorner: SurfaceAnchor;
  rightMouthCorner: SurfaceAnchor;
  leftEar: SurfaceAnchor;
  rightEar: SurfaceAnchor;
}
```

1. Extrair a função paramétrica de deformação da cabeça para que seja reutilizável.
2. Amostrar a superfície e sua normal, ou usar raycast frontal/lateral sobre a malha. Definir fallback determinístico para interseções inválidas. Aplicar offsets específicos por peça.
3. Usar os mesmos landmarks para atlas facial, feições 3D, óculos e máscaras. Verificar a costura UV e o alinhamento das feições nos limites da textura.
4. Criar uma depressão orbital suave, olhos estilizados encaixados e pálpebras curvas. Separar íris e pupila quando necessário, com reflexos discretos. Evitar feições duplicadas na textura e na geometria.
5. Integrar melhor nariz e boca à superfície. Usar deformação paramétrica ou detalhes de baixo relevo; não depender de uma esfera solta para o nariz.
6. Aplicar expressão a sobrancelhas, boca e pálpebras de forma coordenada. Rotacionar componentes em torno do pivô local, não da origem global da cabeça.

**Aceitação:** testar cinco formatos de cabeça e extremos razoáveis de parâmetros. Sem olhos flutuantes/enterrados, sem feições duplicadas; acessórios seguem a anatomia. Validar close frontal, lateral e três quartos, expressões e modo voxel.

## 8. Fase 4 — Cabelos e acessórios

**Arquivos:** [geometryHelpers.ts](../src/engine/geometryHelpers.ts#L490-L550), [createHairLockGeometry](../src/engine/geometryHelpers.ts#L876-L984), [buildHair](../src/engine/characterBuilder.ts#L626-L1082).

Integrar createSculptedHairCapGeometry, adaptando-a à superfície real do crânio. O código atual usa esferas parciais no scalp principal. Definir uma linha capilar com âncoras para testa, têmporas, nuca e orelhas. Construir uma massa principal, volumes secundários e mechas de acabamento.

Para mechas, reutilizar CatmullRomCurve3 e seção elíptica/almendrada de largura e espessura variáveis. Orientar seção com frames estáveis (parallel transport, quando necessário), raiz embutida e ponta afilada, evitando torções e degeneraçōes. Começar por três estilos: curto penteado, moicano e curly_afro.

No afro atual, 26 volumes (antes dos filtros de posicionamento) usam IcosahedronGeometry; trocar a coleção de bolinhas por uma superfície coesa. Alternativas: scalp deformado com campo de relevos determinístico e mechas curtas; ou volumes sobrepostos unidos por uma superfície implícita e remalhada fora da interação imediata. Priorizar a primeira opção pela simplicidade. Evitar CSG caro a cada frame.

Distribuir raízes e padrões a partir de sub-seeds estáveis. Usar a cor secundária em mechas coerentes ou gradientes por vértice, não alternância arbitrária de cores fortes. Implementar encaixes para gorros, bonés, capacetes e brincos com ajustes de volume/cobertura.

**Aceitação:** cabelo mantém silhueta reconhecível em todas as vistas; sem volumes soltos ou invasão de olhos; chapéus não atravessam cabelo de forma relevante; resultados determinísticos e modo voxel preservado.

## 9. Fase 5 — Vestuário e cobertura corporal

**Arquivos:** buildTop, buildBottom, buildFootwear e buildAccessories em [characterBuilder.ts](../src/engine/characterBuilder.ts).

O torso ampliado serve como referência inicial de ajuste, não como geometria final universal. Implementar geradores por categoria:

| Peça | Geometria e acabamento |
| --- | --- |
| Camiseta | Gola aberta, cava, mangas, folga e barra; pequenas dobras nas axilas |
| Moletom | Ombros mais relaxados, capuz, punhos, bolso e tecido volumoso |
| Jaqueta | Abertura real, lapelas, espessura e painéis; camada interna |
| Calça | Cós, gancho, pernas contínuas, joelhos, bolsos e costuras |
| Saia/vestido | Caimento, pregas com amplitude controlada e espessura de barra |
| Calçados | Solado, biqueira, calcanhar e encaixe ajustado ao pé |

Começar por camiseta e calça; validar junto ao protótipo de skinning. Criar superfícies próprias a partir de perfis corporais, folga por região e campos de dobras suaves localizados. Usar detalhe geométrico nas silhuetas e texturas/normais para costuras pequenas. Roupas abertas não devem ser apenas um loft fechado com uma lapela sobreposta. Evitar simulação de tecido em tempo real nesta fase.

### Cobertura da pele

```ts
type BodyRegion = 'torso' | 'pelvis' | 'upperArm'
  | 'forearm' | 'thigh' | 'shin' | 'foot';
interface GarmentCoverage {
  region: BodyRegion;
  side?: 'left' | 'right' | 'both';
  start: number; // coordenada longitudinal normalizada
  end: number;
}
```

Definir cobertura por peça com margem conservadora. Em segmentos rígidos, ocultar meshes totalmente cobertas; em corpo contínuo, manter topologia de referência e usar grupos/índices de regiões para omitir triângulos cobertos, sem apagar pele visível em golas, punhos ou barras. Combinar máscaras das camadas de roupa e atualizar quando o usuário altera uma peça. Evitar apenas esconder clipping: a roupa deve ter folga suficiente.

Para detectar interseções, amostrar vértices ou seções relevantes da roupa em relação ao corpo, com teste de distância/volume assinado quando confiável. Uma AABB pode servir como broad phase, não como teste conclusivo. Calcular folga em repouso e em poses extremas; preferir correções localizadas. Roupas deformáveis compartilham o esqueleto e pesos coerentes com o corpo.

**Aceitação:** camiseta, moletom e jaqueta têm silhuetas distinguíveis; calças não parecem cilindros separados; pele não aparece indevidamente em poses de teste; roupas abertas e acessórios permanecem funcionais. Testar extremos de tamanho, poses e exportações.

## 10. Fase 6 — Character DNA e direção artística

O projeto já tem CharacterConfig, catálogo, SeededRandom, randomizeCharacter e enforceCompatibility em [core/prng.ts](../src/core/prng.ts). Não criar um segundo estado concorrente.

Usar CharacterConfig como fonte de verdade. Derivar um contexto de geração (métricas, landmarks, âncoras, superfícies e sub-seeds por módulo) em tempo de execução. Introduzir versionamento/migração de config apenas quando necessário.

- Criar arquétipos de silhueta e temas de figurino coerentes.
- Aplicar distribuição de valores por arquétipo, com limites anatômicos correlacionados.
- Respeitar locks e preferências do usuário; não impor alterações silenciosas.
- Coordenar cor dominante, secundária e acento com contraste adequado, pele e cabelo.
- Definir regras de compatibilidade por cobertura e encaixe (chapéu/cabelo, calça/bota, gola/cachecol etc.).
- Separar streams de aleatoriedade por módulo com uma chave estável derivada da seed, para mudanças de cabelo não alterarem o resto do personagem. Se alterar o algoritmo, versionar para preservar reprodução quando exigida.

**Aceitação:** mesma configuração inicial, seed, locks e versão geram resultado reproduzível; randomização em lote sem combinações inválidas conhecidas; variações distinguíveis por silhueta, e não apenas por cor.

## 11. Fase 7 — Desempenho e exportação

**Arquivos:** [viewportEngine.ts](../src/engine/viewportEngine.ts), [exporters.ts](../src/engine/exporters.ts), characterBuilder, shaderSystem.

- Consolidar materiais realmente equivalentes, usar atlas ou vertex colors quando apropriado, sem perder personalização.
- Agrupar geometrias estáticas ou ligadas ao mesmo osso/material; não mesclar indiscriminadamente peças animadas. Um único mesh com múltiplos grupos de material ainda pode exigir múltiplas draw calls.
- Para peças repetidas, considerar InstancedMesh apenas quando as transformações, material e exportação forem compatíveis.
- Validar cache e descarte de geometrias, materiais e texturas compartilhadas. Não liberar recursos ainda referenciados por outros módulos.
- Medir antes de otimizar, incluindo tempo de regeneração por seção e memória.
- A função de exportação converte ShaderMaterial para MeshStandardMaterial; preservar albedo, UVs, normal/bump quando suportados e documentar diferenças visuais. Bump não é um canal padrão glTF equivalente a normal map; gerar mapa de normais quando necessário.
- A opção atual de LOD usa mergeVertices com tolerância. Isso é soldagem/quantização, não um simplificador de malha completo. Avaliar simplificação real preservando silhueta, UVs e pesos; usar LOD somente quando medido.
- Ao migrar para SkinnedMesh, revisar clonagem (SkeletonUtils.clone quando apropriado), bind matrices, skinIndex/skinWeight, animações e tratamento de materiais. Não exportar uma malha deformável como estática por acidente.
- Validar GLB/glTF reimportando com GLTFLoader e verificando também em uma ferramenta de destino, como Blender ou Godot. Isso não torna a geração dependente dessas ferramentas. Comparar escala, poses, materiais, geometria e animações.
- Testar JSON export/import e OBJ estático; revisar exportação de atlas facial.

### Metas iniciais (propostas, não garantidas)

| Métrica | Capturas iniciais | Alvo experimental HQ |
| --- | --- | --- |
| Triângulos | ~22–30 mil | 15–30 mil, conforme detalhes |
| Meshes | 68–105 | 15–30 |
| Draw calls | 68–105 | 10–25 em condições comparáveis |
| Articulações | Segmentos rígidos | Superfícies deformáveis onde necessário |
| Rosto | Textura e geometrias posicionadas | Landmarks e feições integradas |
| Cabelos | Primitivas e mechas | Massas coesas |
| Roupas | Loft adaptado e adornos | Geradores específicos e cobertura |

Metas não são gates absolutos: preservar qualidade, animação e exportação. Comparar métricas da mesma cena e hardware, distinguir chamadas de renderização de contagem de objetos.

## 12. Arquitetura de destino (incremental)

```text
src/engine/
├── anatomy/
│   ├── bodyMetrics.ts
│   ├── bodySurface.ts
│   ├── faceSurface.ts
│   ├── landmarks.ts
│   └── skinWeights.ts
├── hair/
│   ├── scalp.ts
│   ├── hairLocks.ts
│   └── hairstyles.ts
├── garments/
│   ├── garmentFitting.ts
│   ├── bodyCoverage.ts
│   ├── shirts.ts
│   ├── jackets.ts
│   └── trousers.ts
├── geometry/
│   ├── loft.ts
│   ├── surfaceNormals.ts
│   └── surfaceSampling.ts
├── validation/
│   ├── intersections.ts
│   └── meshQuality.ts
├── characterBuilder.ts
├── rigSystem.ts
├── shaderSystem.ts
├── textureGenerator.ts
├── viewportEngine.ts
└── exporters.ts
```

Preservar os pontos de entrada e extrair módulos quando a funcionalidade correspondente for refatorada. Não mover todos os arquivos antecipadamente. Criar testes junto de cada módulo e manter o fluxo unidirecional: config → métricas/superfícies → módulos → montagem → render/export.

## 13. Checklist de conclusão de cada PR

- [ ] Escopo restrito a uma fase ou hipótese; nenhuma alteração funcional fora do escopo sem justificativa.
- [ ] TypeScript, build e testes existentes executados.
- [ ] Novos testes de geometria: posições finitas, índices válidos, pesos normalizados, UVs e normais consistentes conforme o tipo de malha.
- [ ] Antes/depois das seeds relevantes nas mesmas condições.
- [ ] Verificação em HQ e voxel; shaders retrô preservados.
- [ ] Poses/animacões, presets, locks, undo/redo e exportação relevantes verificados.
- [ ] Métricas registradas com hardware e condições; regressões justificadas.
- [ ] Causas confirmadas, hipóteses pendentes e limitações documentadas.
- [ ] Revisão humana do resultado visual; compilação não equivale a qualidade artística.

## 14. Prompt operacional para Gemini Neon / Antigravity

Copie o bloco abaixo no agente de desenvolvimento. Use uma fase por vez.

> Atue como Senior Technical Artist e engenheiro de computação gráfica especializado em Three.js, geometria procedural, anatomia estilizada e assets para jogos.
>
> Trabalhe no projeto PolyForge Studio / charscraft. Leia README.md e docs/GUIA_DE_MELHORIAS.md. Preserve CharacterConfig, interface, presets, seeds, locks, histórico, modo voxel, animações e exportação. Mantenha a geração procedural em Three.js sem depender de modelos externos nesta etapa. Não reescreva toda a aplicação.
>
> Comece exclusivamente pela fase 0 e pela fase 1, em uma branch experimental. Antes de alterar arquivos, leia shaderSystem.ts, textureGenerator.ts, geometryHelpers.ts, characterBuilder.ts e viewportEngine.ts. Capture a baseline das seeds PF-YNTR-2AAM, PF-7NF3-TPYH, PF-NMGB-WJ3E, PF-274H-U3BE e PF-FUE6-5JYZ, conservando o JSON e as configurações da cena.
>
> Isole o stroke discreto do Hand Painted, a trama automática de tecido, posterização, dithering, grain, sombras e sobreposições, uma variável por vez. Compare Standard, Hand Painted e Clay. Corrija o vertex snapping fora do PS1 na inicialização e atualização dos uniforms. Não aplique correções especulativas sem registrar a evidência.
>
> Execute o app e verifique capturas reais da frente, lateral, costas, três quartos e close facial. Execute lint, build e testes. Mostre antes/depois, arquivos alterados, resultados, métricas e limitações. Se não conseguir executar o navegador, declare o bloqueio e não afirme que a melhoria visual foi comprovada.
>
> Não avance para a próxima fase até que o resultado da fase atual seja revisado. Priorize silhueta, proporções, topologia, continuidade de superfícies, expressividade e consistência artística. Não aumente indiscriminadamente o número de polígonos.

Depois da fase 1, repetir o processo para as fases 2 a 7, conforme os respectivos critérios de aceitação.

### Divisão sugerida entre modelos

Usar Neon para implementação geométrica e análise visual, Argon como revisor independente de algoritmos e Hydrogen para tarefas menores, testes e documentação, caso sejam os modelos disponíveis no ambiente. Essa divisão é uma preferência operacional a experimentar, não uma conclusão de benchmark específico do charscraft.

## 15. Limites da revisão

Este documento consolidou originalmente a análise estática dos arquivos do repositório e as observações das cinco capturas fornecidas. Na revisão de 28/11/2026, build, testes de unidade e um smoke test no navegador foram executados; os resultados estão registrados em `docs/baseline/` e no README. Ainda não há benchmark de GPU controlado nem round-trip GLB/glTF em Blender/Godot nesta máquina.

Os trechos de código das seções 5–11 são orientações e protótipos, não patches prontos. As fases devem ser implementadas e verificadas incrementalmente, com capturas antes/depois nas mesmas condições.

**Primeira ação recomendada a partir daqui:** revisar visualmente as capturas das Fases 5 e 6 em `docs/baseline/phase6/`. Com a aprovação, iniciar a Fase 7 (consolidação de meshes, LOD real e round-trip GLB/glTF) e refinar a topologia dedicada de camiseta/moletom/jaqueta.
