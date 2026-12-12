# 03. Design System IMPA 365 (Orbital Systems), versão 0.2

Fonte única: [`tokens/impa.tokens.json`](tokens/impa.tokens.json) (W3C DTCG 2025.10). O CSS é **gerado**:
`python brand/build_tokens.py` (escreve `site/assets/css/tokens.css`). Implementação de referência:
[`site/`](../site) (`assets/css/site.css` + `assets/js/scene.js`). Direção: [02-DIRECAO-ARTISTICA.md](02-DIRECAO-ARTISTICA.md).

## 1. Princípios

1. **Estação orbital.** Fundo é espaço vivo (cena 3D); conteúdo flutua em painéis de vidro.
2. **Assinatura IMPA:** Orbitron, gradiente ciano → violeta, HUD em mono.
3. **Forma e cor, nunca só cor.** Pessoa = círculo cheio azul. Agente de IA = anel com a diagonal ≠, turquesa.
4. **Exagero com leitura garantida.** Texto denso só sobre vidro; contraste AA medido no pior caso.
5. **Honestidade visível.** `Captura real`, `Simulação`, `Ilustração`, `Exemplo`.

## 2. Marca

| Elemento | Regra |
| --- | --- |
| **Símbolo ≠** | Três traços de 2,6 px em grade de 32: `(7,12)-(25,12)`, `(7,20)-(25,20)`, diagonal `(8,24)-(24,8)`, pontas arredondadas, `currentColor`. Arquivo `site/assets/brand/impa-mark.svg` |
| **Glifo de cabeçalho** | ≠ ciano dentro de caixa de vidro 34 px, raio 9 px, brilho ciano suave |
| **Logotipo** | `IMPA` Orbitron 700 + `365` em `cor.marca.ciano-claro` |
| **Lockup de produto** | `≠ IMPA365 │ ● MEET`: divisor fino, ponto do produto com brilho, nome em Orbitron 500 caixa alta |
| **Cor do produto** | IMPA Meet = turquesa. Outros produtos do universo escolhem outra cor da paleta; o ≠ nunca muda |
| **Não fazer** | Rotacionar o ≠, trocar Orbitron, pôr gradiente dentro do símbolo |

## 3. Cor

Ver tabela de papéis em 02. Regras:
- Gradiente `gradiente.impa` **só** em: uma palavra-chave por título (`.grad`), botão principal, aba ativa, bordas de destaque (nó do fluxo, T-01).
- Ciano e violeta se alternam em listas (itens pares em violeta) para dar ritmo.
- Amarelo `cor.estado.aviso` exclusivo de etiquetas de simulação e do painel de limites.
- Verde WhatsApp exclusivo do botão de WhatsApp comercial.

## 4. Tipografia

| Uso | Família | Tamanho |
| --- | --- | --- |
| Título do herói e chamada final | Orbitron 900 | `tipografia.tamanho.3xl` (clamp 2,4–4,6 rem) |
| Título de seção | Orbitron 700 | `2xl` (clamp 1,9–3 rem), máx. 20ch |
| Título de cartão | Orbitron 700 | 0,98–1,2 rem; caixa alta com espaçamento em diretivas e controles |
| Texto | Space Grotesk 400 | `md` 1,0625 rem / 1,65 |
| HUD, navegação, etiquetas | JetBrains Mono 500 | `hud` 0,75 rem, caixa alta, espaçamento 0,12–0,22 em |

## 5. Grade e espaçamento

Contentor `grade.contentor` 1240 px; leitura `62ch`. Escala `espaco.1…9` (0,25 → 7 rem). Seções com `espaco.9` vertical
(`espaco.8` no celular). Grades de 2, 3 e 4 colunas que caem para 2 e 1.

## 6. Superfícies

| Superfície | Classe | Receita |
| --- | --- | --- |
| Vidro | `.vidro` | `vidro.fundo` + desfoque 16 px + borda fina + contorno em gradiente nos cantos opostos |
| Cantos de HUD | `.cantos` | Colchetes de 14 px: ciano no alto à esquerda, violeta embaixo à direita |
| Cartão | `.modulo`, `.missao`, `.escudo`, `.protocolo` | `rgb(6 10 28 / .6)`, borda `--linha`, raio 14–18 px |
| Tela de produto | `.tela` | Barra de janela com luzes, etiqueta "Real", sombra profunda + brilho ciano |
| Código | `.codigo` | Quase opaco, cabeçalho com linguagem e botão Copiar |

## 7. Componentes

| Componente | Classe | Notas |
| --- | --- | --- |
| Rótulo de seção | `.rotulo` | `01 <span>· Nome</span>`: colchete de canto + linha que se apaga |
| Botões | `.btn--principal`, `.btn--vidro`, `.btn--whats`; `--lg`, `--sm` | Pílula; sobe 2 px no hover |
| Etiquetas | `.chip`, `--aviso`, `--real` | Mono caixa alta |
| Status | `.heroi__status` + `.ponto-online` | Pílula de vidro com ponto pulsante |
| Diário de bordo | `.diario` | Painel ligado ao evento `impa:turno` da cena |
| Diretivas | `.diretivas` | `DIR. 01` em pílula + título + texto |
| Abas | `.aba` (`role="tab"`) | Ativa em gradiente; setas do teclado |
| Contagem | `.contagem` | `T-menos 03…01`; o último em borda de gradiente |
| Missões | `.missao` | Serviços pagos; cada um com botão de contato próprio |

## 8. Cena 3D (`assets/js/scene.js`)

- Three.js r170 (MIT) em `assets/vendor/`, carregado como módulo, sem CDN.
- Camadas: estrelas (shader com cintilação), warp de decolagem, nebulosas (sprites aditivos), planeta (ruído simplex, cidades, nuvens, borda), atmosfera, sala orbital (3 anéis, graduação, núcleo, 3 pessoas, 2 agentes, feixe da passagem de vez).
- Rolagem move a câmera; após o herói a sala recolhe e a atmosfera reduz.
- Emite `impa:turno` com `{falando, alvo, fala, regra}`; a interface só escuta.
- Pausa com a aba oculta; menos partículas e `pixelRatio` ≤ 1,5 no celular; movimento reduzido = um quadro.

## 9. Movimento

Durações `movimento.duracao.*` (160, 320, 900, 2800 ms); curvas `padrao` e `propulsao`. Entrada do herói depois
da decolagem (1,6 s + 120 ms por item). `prefers-reduced-motion` desliga animações, transições e órbita.

## 10. Acessibilidade (mínimos)

AA medido (`brand/contraste.py`), foco visível ciano 2 px, 1 `<h1>` sem saltos, canvas `aria-hidden`, conteúdo da cena
repetido em texto, abas com setas, menu com `aria-expanded`, axe sem violações (`site/tools/validate.py`).

## 11. Como evoluir

Edite o JSON, rode `build_tokens.py`, `contraste.py` e `site/tools/validate.py`. Componente novo entra aqui antes
de ser copiado para outro site do universo.
