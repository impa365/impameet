# 02. Direção artística: IMPA 365 Orbital Systems (v0.2)

> A v0.1 ("instrumentação de bordo", contida, com seções claras em "Planta") foi **reprovada pelo dono**:
> não parecia IMPA. A v0.2 parte dos sites que a própria IMPA 365 já publica e leva essa linguagem ao limite.

## A ideia em uma frase

**Embarque numa estação orbital.** O visitante decola em warp, chega à órbita de um planeta e encontra a
"sala" do IMPA Meet: pessoas e agentes de IA girando em anéis e passando a vez. O resto do site é a
estação: painéis de vidro flutuando sobre o espaço, com o vocabulário de bordo da IMPA.

## De onde vem (estilo real da IMPA 365, observado em 2026-12)

| Site | O que tomamos |
| --- | --- |
| impa365.com | Orbitron nos títulos, gradiente **ciano → violeta** em palavra-chave e botão, fundo quase preto com estrelas e brilhos borrados, selos em fonte mono |
| impa365.com/nave | Portal orbital brilhante, título em gradiente, barra de status mono ("Núcleo online") |
| AutomaTeens v1 e v2 | Cockpit, planeta com atmosfera, rótulos de HUD ("01 · MISSÃO"), "Data estelar", "Computador de bordo" |

Não copiamos layout nem imagem de nenhum deles: a cena 3D, o roteiro e os componentes são próprios do IMPA Meet.

## Pilares

1. **Espaço vivo, não papel de parede.** Cena WebGL (Three.js) fixa atrás da página: decolagem em warp,
   estrelas que cintilam, nebulosas, planeta com cidades no lado noturno e atmosfera ciano/violeta.
   A câmera reage à rolagem e ao mouse.
2. **A sala é o produto.** Os anéis orbitais mostram o comportamento real documentado em `docs/agents.md`:
   quem fala, para quem passa a vez e a regra do produto por trás. O "Diário de bordo" ao lado narra a mesma
   cena em texto (acessível a leitor de tela) e leva a etiqueta **Ilustração**.
3. **Pessoas × agentes, em forma e cor.** Pessoa = esfera/círculo cheio, azul `#4DA3FF`.
   Agente de IA = anel cortado pela diagonal do **≠**, turquesa `#2DD4BF` (segundo agente: violeta `#A78BFA`).
4. **Assinatura IMPA:** Orbitron 900 no título, gradiente ciano → violeta em uma palavra por título,
   botão principal em gradiente, rótulos de HUD em JetBrains Mono com colchete de canto e numeração (`01 · TRIPULAÇÃO DE IA`).
5. **Vocabulário de bordo** vira a navegação: Tripulação, Computador de bordo, Estúdio, Frota, Escudos,
   Canal de comunicação, Sequência de decolagem, Missões (serviços).
6. **Honestidade continua sendo estética:** etiquetas "Captura real", "Simulação", "Ilustração", "Exemplo"
   e o painel de "Limites conhecidos". Nenhum número, cliente ou selo inventado.

## Limites que mantêm o exagero legível

| Risco | Regra |
| --- | --- |
| Texto sobre o planeta brilhante | Conteúdo denso só em painéis de vidro (72% de opacidade + desfoque); texto solto tem sombra escura; a atmosfera e a sala recolhem depois do herói |
| Gradiente em tudo | Uma palavra por título e o botão principal. O resto é ciano **ou** violeta chapado |
| Peso da cena 3D | Three.js servido localmente (sem CDN), pausa quando a aba some, menos estrelas no celular, `pixelRatio` limitado |
| Enjoo/acessibilidade | `prefers-reduced-motion`: sem decolagem, sem órbita, um quadro estático; sem WebGL: fundo em gradiente |
| Contraste | Todos os pares medidos em `brand/contraste.py` contra a superfície mais clara (pior caso) |

## Paleta (papéis)

| Token | Valor | Papel |
| --- | --- | --- |
| `cor.espaco.990` | `#02030A` | Vácuo: fundo e cena 3D |
| `cor.luz.50 / 300 / 500` | `#EEF4FF` / `#AAB8D8` / `#8A9AC0` | Texto principal, secundário, HUD |
| `cor.marca.ciano-claro` | `#22D3EE` | Brilho, links, HUD, início do gradiente |
| `cor.marca.violeta` | `#8B5CF6` | Fim do gradiente IMPA |
| `cor.marca.azul` | `#4DA3FF` | Pessoas |
| `cor.marca.turquesa` | `#2DD4BF` | Agentes de IA |
| `cor.estado.aviso` | `#FBBF24` | Etiquetas de simulação/ilustração |
| `gradiente.impa` | `#22D3EE → #8B5CF6` | Assinatura |

## Tipografia

- **Orbitron** 500/700/900: logotipo, títulos, números de contagem.
- **Space Grotesk** 400/500/700: texto corrido e botões.
- **JetBrains Mono** 400/500: HUD, navegação, código, telemetria.
Todas com licença SIL OFL, servidas pelo próprio site.

## Movimento

Decolagem de 2,8 s na carga (warp + aproximação da câmera) e entrada escalonada do herói depois dela.
Passagem de vez a cada 4,8 s. Seções revelam uma vez ao entrar na tela. Nada de rolagem sequestrada.

## Nome de produto no Universo IMPA

Logotipo `≠ IMPA365 | ● MEET`: o glifo ≠ em caixa de vidro, "IMPA" em Orbitron com "365" em ciano, e o
produto após um divisor com o ponto turquesa (agente presente). Outros produtos do universo seguem o mesmo padrão.
