# Documentação de Implementação — Motor Procedural de Animação (IK + Bendy Bones / Ribbon Rigs)

Documento técnico de arquitetura e implementação do novo sistema de animação procedural do **PolyForge Studio**, projetado para substituir a dependência operacional de bibliotecas externas de mocap (Cinevva, Mixamo, CMU, Bandai) mantendo-as apenas como **referência de estudo** opcional.

---

## 1. Motivação e Objetivos

Bibliotecas externas de captura de movimento operam sobre proporções fixas e convenções divergentes de *rest pose* (T-pose vs. A-pose vs. braços abaixados). Quando retargetadas sobre personagens paramétricos (MPFB2 com morphs de idade, peso, musculatura e altura, além do LowPolyRes), geram artefatos recorrentes:

- **Foot sliding e flutuação**: pés afundando abaixo de `y = 0` ou flutuando durante a fase de apoio.
- **Colapso de ombros e atravessamento**: mãos invadindo quadril, busto ou roupas `mhclo` em corpos largos ou musculosos.
- **Quebra de continuidade**: diferenças de hierarquia de coluna/pescoço (ex.: CMU `Neck`/`Neck1`) distorcendo postura.

### Objetivos do novo sistema

1. **Adaptação automática a qualquer corpo**: todas as trajetórias de pés, mãos e quadril são expressas em função das métricas reais do esqueleto (`BodyMetrics` e `rig.restPositions`).
2. **Contato real com o chão (Foot Locking)**: pés plantados na altura exata do tornozelo em repouso (`ankleRestY`) com compensação de inclinação do pé (*heel-strike*, apoio plano, *toe-off*).
3. **Curvatura orgânica (Bendy Spine & Ribbon Rigs)**: distribuição contínua de curvatura e torção na coluna e nos membros via interpolação Hermite/Bézier, evoluindo os ossos de roll já presentes em `rigTwist.ts`.
4. **Compatibilidade total com exportação 3D**: o solver roda em tempo real no viewport e, na exportação GLB/glTF, faz *bake* das rotações finais em keyframes FK padrão (`THREE.AnimationClip`), garantindo funcionamento imediato em Blender, Unity, Unreal e Godot sem exigir plugins de IK/Bendy no motor de destino.
5. **Performance e determinismo**: matemática analítica fechada, zero alocações pesadas por frame e avaliação pura em função do tempo `t`.

---

## 2. Arquitetura de Módulos

```text
src/engine/
├── rigSystem.ts                         # HumanoidRig canônico, avaliação unificada e bake de exportação
├── rigTwist.ts                          # Ossos de roll/ribbon (UpperArmRoll, ElbowRoll, WristRoll, KneeRoll)
└── animation/
    ├── procedural/
    │   ├── index.ts                     # Barrel público do motor procedural
    │   ├── types.ts                     # Contratos (ProceduralIkConfig, ProceduralClipMeta, LimbIkTarget...)
    │   ├── ikSolver.ts                  # 2-Bone IK analítico, soft-stretch, pole vectors, Foot Lock, Look-At
    │   ├── bendyRibbon.ts               # Bendy Spine (spline Hermite C1) + Ribbon arc/twist modulation
    │   ├── catalog.ts                   # Catálogo declarativo das 15 animações procedurais IK (categorias + duração)
    │   ├── evaluator.ts                 # Avaliador completo: pelve → Bendy Spine → IK pernas/braços → Look-At → dedos
    │   └── procedural.test.ts           # Suíte unitária (node:test): alcance IK, contato no chão, continuidade, NaN
    └── cinevva/                         # Mantido como referência de estudo (recolhido na UI)
```

---

## 3. Especificação Matemática

### 3.1 Convenção de Coordenadas do `HumanoidRig`

- `+Y`: vertical para cima; chão em `y = 0`.
- `+Z`: frente do personagem.
- `+X`: lado esquerdo do personagem (`thighL`, `upperArmL` com `x > 0`); `-X`: lado direito.
- Em repouso (`restPose`), todos os ossos canônicos possuem rotação local identidade `(0, 0, 0, 1)` e os segmentos de membros apontam ao longo de `-Y`.

### 3.2 Solver Analítico de 2-Bone IK (`ikSolver.ts`)

Dado um membro de 2 segmentos (`rootBone -> midBone -> endBone`) com comprimentos `L1 = |mid.position|` e `L2 = |end.position|`, posição mundial da raiz `A`, alvo mundial `T` e vetor de polo `P` (direção para onde joelho ou cotovelo aponta):

1. **Soft-Stretch (anti-estalo / anti-pop)**:
   Para evitar que joelhos e cotovelos estalem ao cruzar a extensão máxima `Lmax = L1 + L2`, aplica-se compressão suave C¹ quando `dRaw > softRatio * Lmax` (`softRatio = 0.94`), mantendo o joelho/cotovelo com flexão fluida próximo do limite e clamp inferior em `|L1 - L2| + 1e-4`.
2. **Plano de flexão via Pole Vector**:
   Projeta-se `(P - A)` perpendicularmente à direção `dir = normalize(T - A)` para obter `bendAxis`.
3. **Lei dos Cossenos**:
   Calcula-se `cosAlpha = clamp((L1² + d² - L2²) / (2 * L1 * d), -1, 1)` e `sinAlpha = sqrt(max(0, 1 - cosAlpha²))`, determinando a posição mundial exata da articulação intermediária `B`.
4. **Bases ortonormais sem torção espúria**:
   - Segmento superior: `y1 = -u1`, `x1 = normalize(cross(y1, zSign * bendAxis))` (`zSign = +1` joelho para frente; `zSign = -1` cotovelo para trás), `z1 = cross(x1, y1)`.
   - Segmento inferior: reutiliza o **mesmo eixo de dobradiça** `x2 = x1`, garantindo 0° de torção indesejada no joelho/cotovelo em qualquer ângulo (`0°` a `175°`).
   - Conversão hierárquica para espaço local via `Q_parent^-1 * Q_world`.
5. **Foot Locking e Compensação de Tornozelo**:
   A altura de apoio é extraída diretamente da soma vertical dos offsets de repouso (`ankleRestY`). Na fase de apoio, o alvo trava em `y = ankleRestY` e o pé compensa a orientação mundial (`footPitch = 0`), transicionando suavemente para *heel-strike* e *toe-off* na fase de balanço.
6. **Clavícula Automática e Head/Neck Look-At**:
   Clavículas elevam/protraem proporcionalmente ao alvo IK das mãos, e o Look-At distribui 35% no pescoço e 65% na cabeça para estabilizar o olhar.

### 3.3 Bendy Bones / Ribbon Rigs (`bendyRibbon.ts` + `rigTwist.ts`)

1. **Bendy Spine (Curva Spline Hermite C¹)**:
   A cadeia `hips -> spine -> chest -> neck` é avaliada como uma curva contínua parametrizada por `u ∈ [0, 1]` com tangentes de entrada/saída, torção axial e onda viajante de fase, controlada por `bendyStrength ∈ [0, 1]`.
2. **Ribbon Limb Roll & Arc (`rigTwist.ts`)**:
   Os 8 ossos de ribbon (`UpperArmRoll`, `ElbowRoll`, `WristRoll`, `KneeRoll` L/R) combinam distribuição suave de torção (*twist ribbon*) com curvatura proporcional à flexão articular (*arc ribbon*), mantendo o limite de 4 influências por vértice (`topFourInfluences`) e exportação GLB limpa.

---

## 4. Biblioteca de Animações Procedurais (15 Ciclos)

| ID | Nome | Categoria | Ciclo (s) | Técnicas Principais |
| --- | --- | --- | --- | --- |
| `idle` | Idle (Respiração) | Base | 3.20 | Transferência de peso (Foot Lock), respiração Bendy Spine, Look-At suave |
| `walk` | Caminhada | Locomoção | 1.12 | Passada IK (heel-strike → flat stance → toe-off), contra-rotação pelve/tórax |
| `jog` | Corrida Leve | Locomoção | 0.80 | Fase aérea curta, amortecimento de joelho via IK, tronco inclinado |
| `run` | Corrida | Locomoção | 0.66 | Passada ampla com voo, Bendy Spine em S-curve, braços em 90° com clavícula |
| `sneak` | Furtivo | Locomoção | 1.45 | Centro de gravidade rebaixado, apoio silencioso longo, equilíbrio de braços IK |
| `crouch_idle` | Agachado | Base | 2.60 | Joelhos flexionados em Foot Lock, vigilância Look-At |
| `jump` | Salto | Travessia | 1.35 | Antecipação → impulsão → voo recolhido → aterrissagem amortecida |
| `combat_idle` | Guarda de Combate | Combate | 1.80 | Base assimétrica, punhos em guarda via IK, quique de boxe |
| `punch_combo` | Combo de Socos | Combate | 1.50 | Jab + direto com rotação de quadril/Bendy Spine e soft-IK |
| `kick` | Chute Frontal | Combate | 1.40 | Pé de apoio travado em `y = 0`, elevação + extensão IK da perna direita |
| `wave` | Saudação | Ações | 2.20 | Mão direita em arco IK elevado, aceno rítmico e inclinação na coluna |
| `celebrate` | Comemoração | Ações | 1.60 | Saltos curtos com braços em V elevado via IK e onda Bendy Spine |
| `dance_groove` | Dança Groove | Ações | 1.60 | Bounce de joelhos em Foot Lock, onda lateral na Bendy Spine, braços rítmicos |
| `stretch` | Alongamento | Ações | 3.40 | Arco em C na Bendy Spine, braços estendidos acima da cabeça |
| `look_around` | Observar | Ações | 3.60 | Base estável em Foot Lock, varredura coordenada de Look-At |

---

## 5. Contrato de Configuração e Exportação

Extensões retrocompatíveis em `RigParams`:
- `ikEnabled: boolean` (padrão `true`)
- `footLocking: boolean` (padrão `true`)
- `bendyStrength: number` (`0..1`, padrão `0.65`)
- `lookAtStrength: number` (`0..1`, padrão `0.6`)

Na exportação (`buildExportAnimationClips`), todos os quadros IK + Bendy + Twist são convertidos em keyframes FK (`VectorKeyframeTrack` para `Hips.position` e `QuaternionKeyframeTrack` para cada osso), garantindo compatibilidade imediata com Blender, Unity, Unreal e Godot.
