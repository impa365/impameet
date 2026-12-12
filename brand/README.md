# Identidade IMPA 365 (Orbital Systems)

Esta pasta é a **fonte da identidade visual** do IMPA Meet e a base para os demais produtos do Universo IMPA.

| Documento | Para quê |
| --- | --- |
| [01-PESQUISA.md](01-PESQUISA.md) | Estudo do produto, afirmações verificadas, referências e lições |
| [02-DIRECAO-ARTISTICA.md](02-DIRECAO-ARTISTICA.md) | Conceito "estação orbital" (v0.2), origem no estilo dos sites IMPA, paleta, tipografia, limites |
| [03-DESIGN-SYSTEM.md](03-DESIGN-SYSTEM.md) | Tokens, superfícies, componentes, cena 3D, movimento, acessibilidade |
| [04-FERRAMENTAS.md](04-FERRAMENTAS.md) | Skills e ferramentas escolhidas, com origem, licença e verificação |
| [05-VALIDACAO.md](05-VALIDACAO.md) | Testes executados e resultados |
| [tokens/impa.tokens.json](tokens/impa.tokens.json) | Tokens (W3C DTCG). **Edite só aqui** |
| [tokens/impa-tokens.css](tokens/impa-tokens.css) | CSS gerado, pronto para copiar |

Atenção: os nomes e logos "IMPA 365", "IMPA365" e "IMPA Meet" **não** são licenciados pela Apache 2.0 (ver `NOTICE`).
Esta pasta documenta a identidade da própria IMPA 365 e serve de referência interna para os produtos dela.

## Reutilizar em outro produto da IMPA 365

1. **Copie** `tokens/impa-tokens.css` e carregue-o antes dos seus estilos.
2. **Fundo espacial:** reutilize `site/assets/js/scene.js` (troque o roteiro da sala pelo do seu produto) ou, sem 3D, o fundo de gradiente de `html:not(.com-webgl) #cosmos`.
3. **Use os papéis** de `site.css` (`--fundo`, `--texto`, `--suave`, `--hud`, `--ciano`, `--violeta`, `--grad`) em vez de cores cruas.
4. **Carregue as fontes** (Orbitron para títulos e logotipo, Space Grotesk para texto, JetBrains Mono para HUD e código). Os woff2 estão em `site/assets/fonts/`.
5. **Marca do produto:** use o ≠ (`site/assets/brand/impa-mark.svg`) + o logotipo + o **ponto do produto** de cor própria.
   Sugestão de cores, todas com contraste AA sobre `espaco-800`:

   | Produto | Satélite |
   | --- | --- |
   | IMPA Meet | turquesa `#2DD4BF` (já definido) |
   | Próximos produtos | `#4DA3FF` (azul), `#06B6D4` (ciano), `#1F6BFF` (elétrico) ou um novo tom aprovado e adicionado ao JSON |

6. **Pessoas e agentes:** onde o produto mostrar gente e IA juntas, mantenha a convenção (círculo cheio azul e anel com diagonal turquesa).
7. **Componentes:** copie `site/assets/css/site.css`. As classes são genéricas (`.vidro`, `.cantos`, `.rotulo`, `.btn--principal`, `.chip`, `.aba`, `.codigo`, `.missao`).
8. **Valide:** `python brand/contraste.py` e `python site/tools/validate.py` (adapte a URL e as verificações específicas do seu site).

## Comandos

```bash
python brand/build_tokens.py     # JSON de tokens para CSS (gera brand/tokens/impa-tokens.css e site/assets/css/tokens.css)
python brand/contraste.py        # contraste WCAG dos pares de cor do sistema
```

## Estado e pendências

- Versão do sistema: **0.2, estação orbital** (um produto consumidor: IMPA Meet). A v0.1 "instrumentação de bordo" foi substituída.
- **Pendente:** número de WhatsApp comercial da IMPA 365 e domínio do site (ver `site/README.md`).
- Futuro: versão EN/ES do site, biblioteca de ícones ampliada, paleta de satélites aprovada por produto.
