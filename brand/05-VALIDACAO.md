# 05. Validação visual e técnica (v0.2, estação orbital)

Data: 2026-12-12. Executado com `python site/tools/validate.py` (Playwright + Chromium com WebGL por SwiftShader)
e `python brand/contraste.py`. Resultado final: **0 problemas**. Capturas em [`validacao/`](validacao/).

## Resultado

| Verificação | Resultado |
| --- | --- |
| Viewports | Desktop 1440×900, tablet 834×1112, mobile 390×844: sem overflow horizontal |
| Cena 3D | Inicia nos 3 viewports (`html.com-webgl`) |
| Console e rede | Nenhum erro, aviso da página ou requisição falha. Avisos "GL Driver Message" do Chromium sem GPU são ignorados pelo validador (vêm do driver ao capturar a tela, não do site) |
| Fontes | Space Grotesk 400/700, Orbitron 700/900 carregadas |
| Imagens | 3 capturas reais, todas carregam depois de rolar |
| Âncoras internas | 9, todas com destino |
| Títulos | 1 `<h1>`, sem saltos |
| Links externos | 9 de 9 com HTTP 200; `target="_blank"` sempre com `noopener` |
| Contato sem número | 12 botões comerciais em `mailto:contato@impa365.com`, ícone de e-mail, flutuante oculto |
| Contato com número de teste | Os 12 viram `wa.me`, ícone de WhatsApp, flutuante visível; **nenhum** aponta para o grupo da comunidade |
| Demonstração e abas da API | Cenários, auditoria, setas do teclado: ok |
| Menu móvel | Abre, `aria-expanded` correto, fecha ao navegar |
| Teclado | 40 tabulações, todo foco visível |
| Movimento reduzido | 0 animações rodando; cena desenha um quadro estático |
| axe-core 4.10.2 | **0 violações**; 52 regras aprovadas |
| Contraste (cálculo próprio) | **16 de 16 pares** dentro do mínimo, medidos contra a superfície mais clara |

## Desempenho (local, sem limitação de rede)

| Métrica | Valor |
| --- | --- |
| Transferência (sem compressão) | **985 KB**: JS 708 (Three.js 676), fontes 100, imagens 98, HTML 42, CSS 39 |
| Three.js com gzip | ~166 KB (o servidor de produção precisa comprimir `.js`) |
| LCP | 268–304 ms |
| CLS | 0,0002 |
| Nós de DOM | 736 |

A v0.1 pesava 295 KB. O aumento é a cena 3D pedida pelo dono; o texto e o LCP não dependem dela
(o canvas é decorativo e o módulo carrega em paralelo).

## Problemas encontrados e corrigidos nesta versão

| # | Problema | Como apareceu | Correção |
| --- | --- | --- | --- |
| 1 | Sala orbital invadia a seção 02 | Revisão visual | Sala recolhe e some ao sair do herói |
| 2 | Borda brilhante do planeta atrás de textos soltos | Revisão visual | Atmosfera reduz após o herói; sombra escura em títulos e introduções |
| 3 | Sombra apagava o texto em gradiente | Revisão visual | `.grad` usa `drop-shadow` em vez de `text-shadow` |
| 4 | Selo de status quebrava em 3 linhas no celular | Revisão visual | Fonte menor sem quebra |
| 5 | `aside` do Diário de bordo dentro de `main` | axe | Virou `div role="group"` |
| 6 | Validador com IDs da v0.1 | Execução | Atualizado e passou a exigir a cena 3D e Orbitron 900 |

## O que **não** foi testado

- **Só Chromium**, e com WebGL em software. Firefox, Safari e GPUs reais não foram executados.
- **Sem dispositivo físico nem limitação de CPU/rede**: o custo da cena 3D em celular fraco não foi medido.
- **Sem leitor de tela real** (NVDA, VoiceOver, TalkBack).
- **Lighthouse não executado** (sem Node na máquina).
- **Sem número de WhatsApp comercial real**: o caminho `wa.me` foi testado com número fictício só dentro do validador.
- 12 itens de contraste que o axe deixa "incompletos" (texto sobre vidro translúcido) foram cobertos pelo cálculo próprio.
