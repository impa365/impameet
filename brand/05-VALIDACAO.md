# 05. Validação visual e técnica

Data: 2026-12-11. Executado com `python site/tools/validate.py` (Playwright + Chromium) e `python brand/contraste.py`.
Três execuções consecutivas terminaram com **0 problemas**. Capturas em [`validacao/`](validacao/).

## Resultado

| Verificação | Resultado |
| --- | --- |
| Viewports | Desktop 1440×900, tablet 834×1112, mobile 390×844: sem overflow horizontal |
| Console e rede | Nenhum erro, aviso ou requisição falha nos 3 viewports |
| Fontes | Space Grotesk 400 e 700 e Orbitron 700 carregadas (`document.fonts`) |
| Imagens | 3 capturas reais com `loading="lazy"`: todas com `naturalWidth > 0` depois de rolar |
| Âncoras internas | 9 únicas, todas com destino |
| Títulos | 1 `<h1>`, sem saltos de nível |
| Links externos | 9 de 9 respondem HTTP 200 (GitHub, Docker Hub, grupo da comunidade, impa365.com). `target="_blank"` sempre com `noopener` |
| Contato sem número | 12 botões comerciais usam `mailto:contato@impa365.com`, ícone de e-mail, botão flutuante oculto |
| Contato com número de teste | Os mesmos 12 viram `wa.me/…?text=…`, ícone de WhatsApp, botão flutuante visível. **Nenhum** aponta para o grupo da comunidade |
| Demonstração | 3 cenários, avanço manual e automático, auditoria gerada, setas navegam entre abas |
| Abas da API | REST e MCP alternam; setas funcionam |
| Menu móvel | Abre, `aria-expanded` correto, fecha ao navegar |
| Teclado | 40 tabulações: todo elemento focável tem contorno visível (computado) |
| Movimento reduzido | 0 animações em execução; instrumento renderiza estático |
| axe-core 4.10.2 | **0 violações** (WCAG 2.0, 2.1, 2.2 AA e boas práticas); 53 regras aprovadas |
| Contraste (cálculo próprio) | **21 de 21 pares** AA, lidos dos tokens |

## Desempenho (medido localmente, sem limitação de rede)

| Métrica | Valor |
| --- | --- |
| Transferência total | **295 KB** (HTML 55, CSS 36, JS 19, fontes 87, imagens 98) |
| LCP | 188 ms |
| CLS | 0,0004 |
| Nós de DOM | 946 |
| Bibliotecas JS de terceiros | 0 |

## Problemas encontrados e corrigidos durante a validação

| # | Problema | Como apareceu | Correção |
| --- | --- | --- | --- |
| 1 | Overflow horizontal no celular (413 px) | Validador | Itens de grade com `min-width: 0`; URL longa em tabela agora quebra |
| 2 | Botão "Copiar" ilegível sobre o bloco de código | axe (`color-contrast`) | Variante do botão dentro de `.codigo` |
| 3 | Lista com `role="tabpanel"` e landmark `aside` aninhado | axe | Painel em `div`, `aside` virou `role="group"` |
| 4 | Texto pequeno com `ceu-500` abaixo de AA | Cálculo de contraste (o axe não resolveu fundos com grade) | Token elevado de `#6F86AA` para `#8FA3C4` |
| 5 | Botão primário de contato aparecia vazado | Revisão visual | Removido estilo que sobrescrevia o primário |
| 6 | Texto "não entra no ar" invadia a caixa de Transmissão | Revisão visual | Quebra em duas linhas |
| 7 | Título do herói em 5 linhas e legenda do instrumento consumindo altura | Revisão visual | Escala 4xl reduzida; legenda sobreposta ao instrumento |
| 8 | Estado vazio da demonstração era um bloco morto | Revisão visual | Cada cenário mostra o seu resumo |
| 9 | Tabela de criptografia quebrava palavras no meio no celular | Revisão visual | Vira linhas empilhadas com rótulos |
| 10 | Diagramas cortavam sem aviso no celular | Revisão visual | Dica de rolagem e região focável por teclado |
| 11 | **Ícone de e-mail permanecia com WhatsApp configurado** (`.hidden` não existe em SVG) | Captura de tela do estado configurado | `setAttribute("hidden")`; o validador passou a checar o ícone |
| 12 | Capturas reais ausentes nos prints de página inteira | Revisão visual | Validador rola a página antes de capturar |

## O que **não** foi testado (limites)

- **Só Chromium.** Firefox e Safari não foram executados. O indicador de leitura usa `animation-timeline` com `@supports`; sem suporte, ele simplesmente não aparece (comportamento previsto, não testado).
- **Sem leitor de tela real** (NVDA, VoiceOver, TalkBack). Há semântica e `aria-live`, e o axe passa, mas isso não substitui o teste manual.
- **Sem dispositivos físicos** e sem limitação de rede ou CPU. O LCP de 188 ms é local.
- **Lighthouse não foi executado** (não há Node nesta máquina). Medi LCP, CLS e peso com Playwright.
- **O número de WhatsApp comercial real não existe ainda.** O caminho `wa.me` foi testado com um número fictício **apenas dentro do validador**, que não é publicado.
- Os 159 itens de contraste que o axe marca como "incompletos" ocorrem sobre fundos com quadriculado; foram cobertos pelo cálculo próprio (`brand/contraste.py`), não por ferramenta de terceiros.
- Textos e fatos foram conferidos contra o repositório em 2026-12-11. Se o produto mudar, a tabela em `01-PESQUISA.md` precisa ser revisada.
