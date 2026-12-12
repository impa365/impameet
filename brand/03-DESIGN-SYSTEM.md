# 03. Design System IMPA 365 (Orbital Systems), versão 0.1

Fonte única: [`tokens/impa.tokens.json`](tokens/impa.tokens.json) (W3C DTCG 2025.10). O CSS é **gerado**:
`python brand/build_tokens.py`. Implementação de referência: [`site/`](../site). Direção por trás
das escolhas: [02-DIRECAO-ARTISTICA.md](02-DIRECAO-ARTISTICA.md).

## 1. Princípios

1. **Instrumento, não cenário.** Cada elemento informa algo (estado, hierarquia, origem). Sem decoração.
2. **Forma e cor, nunca só cor.** Pessoa = círculo cheio. Agente de IA = anel com a diagonal ≠.
3. **Dois ambientes.** *Espaço* (escuro) para demonstrar. *Planta* (claro, quadriculado) para especificar e provar.
4. **Uma luz por tela.** Um único elemento pode "brilhar" (o nó ativo do instrumento). Nada de neon difuso.
5. **Honestidade visível.** Tudo que não é produto real recebe etiqueta: `Captura real`, `Simulação`, `Ilustração`.

## 2. Marca

| Elemento | Regra |
| --- | --- |
| **Símbolo ≠** | Três traços de 2,5 px em grade de 32: horizontais `(7,12)-(25,12)` e `(7,20)-(25,20)`, diagonal `(8,24)-(24,8)`. Pontas arredondadas. Arquivo: `site/assets/brand/impa-mark.svg` (usa `currentColor`) |
| **Logotipo** | `IMPA` em Orbitron 700 na cor do texto + `365` em ciano (`cor.marca.ciano`; `cor.marca.profundo` no tema Planta). Orbitron **só aqui** |
| **Lockup de produto** | `≠  IMPA365 │ ● Meet`. O ponto é o **satélite** do produto |
| **Satélite** | Cada produto tem a sua cor e posição. IMPA Meet: turquesa (`cor.marca.turquesa`). Produtos futuros escolhem outra cor da paleta, nunca alteram o ≠ |
| **Área livre** | Metade da altura do ≠ em volta |
| **Tamanho mínimo** | Símbolo 16 px; lockup 120 px de largura |
| **Favicon** | `site/assets/brand/favicon.svg`: ≠ ciano em quadrado `abismo-900` com satélite turquesa |
| **Não fazer** | Rotacionar, preencher o ≠ com gradiente, trocar Orbitron, aplicar sombra no símbolo |

## 3. Cor

Os valores completos e as descrições estão no JSON. Papéis:

| Grupo | Tokens | Uso |
| --- | --- | --- |
| Abismo | `cor.abismo.950 … 600` | Fundos e superfícies do tema Espaço |
| Céu | `cor.ceu.50 / 300 / 500` | Texto sobre escuro (principal, suave, terciário) |
| Planta e Tinta | `cor.planta.*`, `cor.tinta.*` | Fundo e texto do tema Planta |
| Marca | `cor.marca.ciano` `#06B6D4`, `azul` `#4DA3FF`, `eletrico` `#1F6BFF`, `profundo` `#1450C8`, `turquesa` `#2DD4BF` | Ação, pessoa, agente, links |
| Estado | `cor.estado.aviso`, `risco`, `canal-whatsapp` | Etiquetas de simulação, erros e o botão de WhatsApp |

**Semânticos por tema** (use estes nos componentes, não as cores cruas): `--t-fundo`, `--t-fundo-fundo`,
`--t-superficie`, `--t-elevada`, `--t-linha`, `--t-texto`, `--t-texto-suave`, `--t-texto-tenue`, `--t-acao`,
`--t-acao-texto`, `--t-link`, `--t-pessoa`, `--t-agente`, `--t-foco`. Troque de tema com
`data-tema="espaco"` ou `data-tema="planta"` em qualquer contêiner.

**Contraste:** `python brand/contraste.py` lê os tokens e valida 21 pares (WCAG AA). Resultado atual: 21 de 21.
Restrição conhecida: `--t-agente` no tema Planta (`#0B7F72`) só serve para texto sobre `planta-50` ou branco, não sobre `planta-100`.

## 4. Tipografia

| Papel | Token | Observação |
| --- | --- | --- |
| Logotipo | `tipografia.familia.marca` (Orbitron 700) | Só "IMPA365" |
| Títulos e texto | `tipografia.familia.texto` (Space Grotesk 400/500/700) | Títulos em 700 com tracking de −0,03 a −0,035 em |
| Código | `tipografia.familia.codigo` (JetBrains Mono 400/500) | Somente código, rotas, comandos e valores técnicos reais |

Escala: `xs 13 · sm 15 · md 17 · lg 20 · xl 26 · 2xl fluida 30 a 44 · 3xl fluida 37 a 62 · 4xl fluida 40 a 64` (px).
Altura de linha: títulos 1,02; texto 1,6. Medida de leitura: `grade.leitura` = 66 ch.
Regras: sentence case; sem caixa alta em rótulos; sem palavra destacada em cor dentro do título; fontes locais em woff2 com `font-display: swap`.

## 5. Grade e espaçamento

- **Contentor:** `grade.contentor` 1200 px + **trilho** `grade.trilho` 56 px (coluna da esquerda que carrega o ≠ e o nome da seção) + calha de 32 px.
- **Espaçamento** (base 4): `espaco.1..10` = 4, 8, 12, 16, 24, 32, 48, 64, 96, 144 px. Entre seções: `espaco.9` (96 px).
- **Alinhamento:** à esquerda. Centralizar só um CTA final isolado.
- **Breakpoints** (CSS não aceita variável em media query): `1100` (colunas viram uma), `860` (menu móvel, grades de 2 e 3 viram 1), `760` (trilho vira faixa superior).

## 6. Bordas, superfícies e luz

| Token | Valor | Uso |
| --- | --- | --- |
| `borda.raio.0` | 0 | Instrumentos, diagramas, molduras técnicas |
| `borda.raio.1` | 4 px | Botões, campos, etiquetas |
| `borda.raio.2` | 10 px | Painéis e janelas |
| `borda.linha` | 1 px | Toda divisão. **Elevação é dada por linha e tom, não por sombra** |

Tema Planta: quadriculado de 56 px com linhas a 5% da cor do texto (`color-mix`). Luz: no máximo **um** elemento com halo por tela.

## 7. Ícones

SVG próprio em sprite inline, traço de 1,8 a 2,5 px, pontas arredondadas, `currentColor`. Sem emoji como ícone.
Glifos de identidade: `#i-pessoa` (círculo cheio) e `#i-agente` (anel + diagonal). Conjunto atual: marca, pessoa, agente, e-mail, WhatsApp, GitHub.

## 8. Componentes (classes em `site/assets/css/components.css`)

| Componente | Classe | Variações e regra |
| --- | --- | --- |
| Marca | `.marca` | `.marca__glifo`, `.marca__nome`, `.marca__produto`, `.marca__satelite` |
| Botão | `.btn` | `--primario` (ação, 1 por contexto), `--contorno`, `--whats` (só canal WhatsApp), `--pequeno`, `--lg`; `:disabled` a 40% |
| Etiqueta | `.etiqueta` | `--real` (captura de produto), `--sim` (simulação). **Estado, nunca enfeite** |
| Régua ≠ | `.regua` | Duas linhas cruzadas por uma diagonal. Abre toda seção |
| Lista | `.lista` | Marcador é uma diagonal curta (o ≠ reduzido) |
| Painel / Janela | `.painel`, `.janela` | `.janela` emoldura capturas reais com barra e legenda |
| Especificação | `.spec` | Tabela para informação tabular; `.spec--3` para três colunas |
| Código | `.codigo` | Sempre escuro; botão de copiar embutido |
| Nota | `.nota` | Borda lateral na cor de ação. Usar para limites e avisos |
| Abas | `.abas`, `.aba` | Padrão WAI-ARIA tabs, navegação por setas |
| Diagrama | `.diagrama` + `.dg-*` | SVG com `<title>` e `<desc>`; rola na horizontal em telas estreitas |
| Instrumento orbital | `.instrumento` + `orbit.js` | Hero de dados: anéis, escala de 5°, nós de pessoa e agente, arco de passagem de vez |
| Demonstração | `.demo` + `demo.js` | Player de cenários por passos; sempre com `.etiqueta--sim` |

## 9. Navegação

Cabeçalho fixo com marca, links e dois CTAs (GitHub e contato). Indicador de leitura de 2 px em CSS puro
(`animation-timeline: scroll()` dentro de `@supports`). **Trilho** lateral com o nome da seção. Menu móvel
com `aria-expanded`, fecha com Esc e ao navegar. Link "Pular para o conteúdo" é o primeiro foco.

## 10. Movimento

| Token | Valor |
| --- | --- |
| `movimento.duracao.rapida / base / lenta` | 120 / 220 / 520 ms |
| `movimento.curva.padrao` | `cubic-bezier(0.2, 0.7, 0.2, 1)` |
| `movimento.curva.enfase` | `cubic-bezier(0.16, 1, 0.3, 1)` |

Regras: (1) **um** momento orquestrado: abertura do instrumento (anéis desenhando, depois nós); (2) resposta a ação
do usuário, 120 a 220 ms; (3) scroll só com o indicador de leitura; (4) animar apenas `transform` e `opacity`;
(5) `prefers-reduced-motion`: nenhuma animação, instrumento estático.

## 11. Estados interativos

| Estado | Tratamento |
| --- | --- |
| Hover | Botão sobe 1 px e muda tom; link engrossa o sublinhado; nav ganha linha ciano |
| Foco (`:focus-visible`) | Contorno de 2 px em `--t-foco` com 3 px de afastamento. **Nunca removido** |
| Ativo | Volta à posição, sem sombra |
| Selecionado | `aria-selected="true"` (aba) com preenchimento de ação |
| Desabilitado | 40% de opacidade, cursor `not-allowed` |
| Carregando fonte | `font-display: swap` com pilha de fallback |

## 12. Responsividade

Mobile-first onde possível; a grade usa `minmax(0, 1fr)` para que blocos de código e tabelas nunca imponham largura.
Tabelas quebram palavras longas (`overflow-wrap: anywhere`). Diagramas rolam na horizontal em vez de encolher a ilegível.
O trilho vira uma faixa superior abaixo de 760 px.

## 13. Acessibilidade (mínimos do sistema)

Contraste AA em todos os pares; foco visível; navegação por teclado completa; um `<h1>` e hierarquia sem saltos;
SVGs com `title`/`desc` ou `aria-hidden`; `aria-live` na demonstração; alvos de toque ≥ 44 px nos botões padrão;
`lang="pt-BR"`; nenhuma informação transmitida só por cor.

## 14. Como evoluir

- Mudou um valor? Edite o JSON, rode `build_tokens.py` e `contraste.py`.
- Novo produto? Veja [README.md](README.md): ≠ + satélite próprio, mesmos tokens, mesmos temas.
- Versionamento: este documento e o JSON seguem versão semântica do sistema (`0.x` enquanto só o IMPA Meet o usa).
- Quando houver app móvel ou documentação em outra stack, trocar o gerador por Style Dictionary ou Terrazzo (o formato já é o padrão).
