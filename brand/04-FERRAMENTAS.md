# 04. Ferramentas e skills: seleção justificada

Regra aplicada: só fabricantes oficiais ou projetos open source com licença identificável e histórico
de manutenção. Antes de instalar, o conteúdo foi **lido** e, quando havia arquivo fixado, o **SHA-256 foi conferido**.

## Instaladas no OpenCode (`~/.config/opencode/skills/`)

| Skill | Origem | Licença | Verificação | Para que serve aqui |
| --- | --- | --- | --- | --- |
| `frontend-design` | `anthropics/skills` (Anthropic) | Apache-2.0 (`LICENSE.txt` incluído) | Arquivo é só Markdown de instruções, sem scripts. Lido por inteiro | Processo "plano, revisão contra o briefing, construção, crítica" e a lista de padrões genéricos a evitar |
| `web-design-guidelines` | `vercel-labs/agent-skills` (Vercel) | Repositório da Vercel | `references/command.md` fixado no commit `434b7f9…`; **SHA-256 conferido**: `d246b026…0234` | Auditoria de acessibilidade, foco, formulários e animação |

Nenhuma das duas executa código nem pede permissões; são instruções que o agente lê.

## Usadas no processo (não entram no site)

| Ferramenta | Origem / licença | Uso |
| --- | --- | --- |
| Playwright (Python) | Microsoft, Apache-2.0 | Capturas, testes de viewport, console, overflow, links, foco e medição de desempenho |
| axe-core | Deque Systems, MPL-2.0 | Auditoria automática de acessibilidade, injetado só nos testes |
| Pillow | HPND | Conversão para WebP e recortes das capturas reais |
| `brand/build_tokens.py` | Própria (Apache-2.0, deste repositório) | Gera CSS a partir dos tokens DTCG |

## Dependências do site em produção

**Nenhuma biblioteca JavaScript. Nenhum framework. Nenhum CDN.**

| Item | Justificativa |
| --- | --- |
| HTML + CSS + JS nativos (módulos ES) | Site de ~10 seções; um framework adicionaria build e peso sem ganho |
| Fontes Space Grotesk, Orbitron, JetBrains Mono (woff2 locais) | Open Font License, via Fontsource. Hospedadas no próprio site: sem requisição a terceiros, sem vazamento de IP |
| SVG autoral | Marca, instrumento orbital e diagrama de arquitetura |

## Considerados e não adotados

| Ferramenta | Motivo |
| --- | --- |
| GSAP + ScrollTrigger | Gratuito desde 2025, mas ~39 kB sem necessidade: CSS e rAF cobrem o que o site faz |
| Lenis / scroll suave | Prejudica acessibilidade e leitura em tabelas |
| Three.js / WebGL | Conceito é instrumento técnico em 2D; custo de carga e bateria injustificado |
| Tailwind / Next.js para o site | Cria uma segunda base de build no repositório; o produto já usa Next, o site institucional não precisa |
| Style Dictionary | Útil quando houver iOS/Android; hoje um script de 80 linhas basta (formato DTCG facilita a migração) |
| Skills e extensões de origem desconhecida, builds modificadas, "Cursor pirata" | **Descartadas por política.** Não são necessárias |

## Alternativas gratuitas e oficiais ao Cursor (para a equipe)

Levantamento de 2026. Todas rodam com sua própria chave de modelo (o custo é do provedor) ou com modelos locais.

| Ferramenta | Tipo | Licença | Observação |
| --- | --- | --- | --- |
| **OpenCode** (já em uso) | Agente em terminal, desktop e mobile | MIT | Skills, MCP e agentes personalizados; 200+ provedores |
| Zed | Editor nativo | GPL-3.0-or-later | Rápido; plano pessoal gratuito |
| Cline | Extensão VS Code/JetBrains | Apache-2.0 | Modos Plan e Act |
| Continue | Extensão VS Code/JetBrains | Apache-2.0 | Código aberto; confira o estado do projeto antes de adotar |
| Kilo Code | Extensão e CLI | MIT | Sem margem sobre o provedor |
| Aider / Codex CLI / Gemini CLI | Agentes de terminal | Apache-2.0 | Oficiais ou de comunidade grande |
| VS Code (código aberto) | Editor | MIT | Base para as extensões acima |

Recomendação: **continuar com OpenCode**, que já está instalado, com as duas skills acima. Se a equipe
quiser um editor com IA embutida, **Zed** ou **VS Code + Cline** são as opções gratuitas e legítimas.

## Skills que valem acompanhar

- `anthropics/skills`: `webapp-testing` (Playwright) e `canvas-design`, oficiais e do mesmo repositório da skill já instalada.
- `vercel-labs/agent-skills`: `react-best-practices` e `composition-patterns`, úteis quando o painel do produto (Next.js) receber o novo design.

Instalar só depois de ler o conteúdo, como nas duas primeiras.
