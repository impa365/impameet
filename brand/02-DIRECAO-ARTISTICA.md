# 02. Direção artística: IMPA Orbital Systems

## A ideia em uma frase

**Instrumentação de bordo.** O site se comporta como o painel de uma nave bem projetada: precisão,
legibilidade e dados reais. O espaço é a **linguagem de engenharia** (órbitas, telemetria, coordenadas,
canais, tripulação), não cenário.

## Por que isto é da IMPA 365 e não de qualquer SaaS

1. **O símbolo ≠ é a gramática do layout.** Três traços: duas horizontais e uma diagonal que as cruza. Eles
   viram trilho lateral, régua de seção, marcador de lista e animação de entrada. O olho reconhece a marca
   antes de ler o logotipo.
2. **Pessoas e agentes têm identidade visual própria em todo o Universo IMPA.**
   Pessoa = círculo cheio, azul `#4DA3FF`. Agente de IA = anel com a diagonal ≠, turquesa `#2DD4BF`.
   Forma **e** cor, nunca só cor.
3. **Dois ambientes, como um centro de controle:** *Espaço* (escuro, onde o produto acontece) e *Planta*
   (claro, folha técnica quadriculada, onde se lê e se verifica). A alternância organiza o conteúdo: tudo o
   que é demonstração fica em Espaço; tudo o que é especificação e prova fica em Planta.
4. **Vocabulário de bordo, já presente nos sites temáticos da IMPA**: "trilho", "instrumento", "telemetria",
   "bordo", "tripulação". Vira a micro-copy de interface.
5. **Honestidade como estética.** Cada diagrama diz o que é: "simulação" ou "captura real". Um painel de
   "Limites conhecidos" fica no corpo da página.

## O que NÃO fazemos (e por quê)

| Tentação genérica | Decisão |
| --- | --- |
| Campo de estrelas, planetas, nebulosas | Nenhum. Só **órbitas desenhadas como diagrama técnico** (linhas de 1 px, ticks de 15°, rótulos) |
| Gradiente azul-roxo e brilho neon | Cores chapadas; **uma** luz por tela (o nó ativo do instrumento) |
| Cartões idênticos arredondados com sombra cinza | Painéis com raios hierárquicos (0, 4, 10 px), bordas finas e **tabelas** quando a informação é tabular |
| Eyebrow em caixa alta sobre todo título | Nenhum. Contexto vem do trilho lateral |
| Palavra de destaque colorida no título | Títulos monocromáticos; o destaque vem de peso e posição |
| Números de métrica gigantes | Nenhum número sem fonte. Fatos aparecem em linhas de especificação |
| Mural de logos de clientes | Substituído por **prova técnica**: licença, repositório, imagens no Docker Hub, regras verificáveis |
| Scroll suave sequestrado, parallax, reveal em todo bloco | **Um** momento orquestrado (carga do hero) + indicador de leitura via CSS |

## Revisão do plano contra os padrões genéricos

Primeira versão do conceito (rascunho): fundo escuro, estrelas, acento ciano, cartões. **Reprovada**:
era exatamente o "SaaS escuro com gradiente azul". Revisões feitas:

- Tema **claro** técnico (Planta) como metade do site, para não ser "mais um dark mode".
- Tipografia da marca preservada (Orbitron **só** no logotipo; Space Grotesk em tudo), mono apenas para
  código real, rotas e comandos, nunca como etiqueta decorativa.
- Herói é um **instrumento interativo** com dado verdadeiro, não uma ilustração.
- Layout assimétrico com **trilho lateral de 56 px** que carrega o ≠ em toda a página.

## Paleta (4 a 6 valores com papel)

| Nome | Hex | Papel |
| --- | --- | --- |
| Abismo | `#061021` | Fundo do tema Espaço |
| Azul IMPA | `#4DA3FF` | **Pessoas**, links no escuro |
| Ciano IMPA | `#06B6D4` | **Ação** (botão primário), foco |
| Turquesa | `#2DD4BF` | **Agentes de IA** |
| Planta | `#F3F7FC` | Fundo do tema claro |
| Tinta | `#0A1A33` | Texto no tema claro |

Azul elétrico `#1F6BFF` e azul profundo `#1450C8` são auxiliares (estados e texto sobre claro, com
contraste AA).

## Tipografia

| Papel | Família | Observação |
| --- | --- | --- |
| Logotipo | Orbitron 700 | Só "IMPA365", mantendo o traço da marca |
| Títulos e texto | Space Grotesk 400/500/700 | Já usada no site institucional; peso 700 com tracking negativo nos títulos |
| Código | JetBrains Mono 400/500 | Somente conteúdo técnico real |

Escala: 13 / 15 / 17 / 20 / 26 / fluida 2xl / 3xl / 4xl. Linhas de texto até 66 caracteres.

## Composição

- **Trilho** (56 px, esquerda): carrega o ≠ e a identificação da seção. Em mobile vira uma faixa superior.
- **Contentor** de 1200 px, grade de 12 colunas, calha de 24 px.
- Alinhamento à **esquerda**. Centralizar só em CTA final isolado.
- Densidade: respiros largos entre seções (96 px), tabelas e especificações densas dentro delas.

## Movimento (princípios)

1. Movimento prova ou orienta; não decora.
2. **Um** momento orquestrado: a abertura do instrumento no hero (anéis desenhando, nós entrando).
3. Resposta a ação do usuário (hover, abrir, confirmar) é sempre bem-vinda e curta (120 a 220 ms).
4. Scroll: apenas o indicador de leitura no cabeçalho, em CSS puro com `@supports`.
5. `prefers-reduced-motion`: instrumento estático, sem animação alguma.

## Nome de produto no Universo IMPA

`≠` + satélite colorido + nome. O IMPA Meet usa um **satélite turquesa** no extremo da diagonal. Cada
produto futuro ganha seu satélite (cor e posição próprias) sem alterar o ≠. Ver `brand/README.md`.
