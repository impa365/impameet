# Identidade IMPA 365 (Orbital Systems)

Esta pasta é a **fonte da identidade visual** do IMPA Meet e a base para os demais produtos do Universo IMPA.

| Documento | Para quê |
| --- | --- |
| [01-PESQUISA.md](01-PESQUISA.md) | Estudo do produto, afirmações verificadas, referências e lições |
| [02-DIRECAO-ARTISTICA.md](02-DIRECAO-ARTISTICA.md) | Conceito "instrumentação de bordo", paleta, tipografia, o que evitar |
| [03-DESIGN-SYSTEM.md](03-DESIGN-SYSTEM.md) | Tokens, componentes, estados, movimento, acessibilidade |
| [04-FERRAMENTAS.md](04-FERRAMENTAS.md) | Skills e ferramentas escolhidas, com origem, licença e verificação |
| [05-VALIDACAO.md](05-VALIDACAO.md) | Testes executados e resultados |
| [tokens/impa.tokens.json](tokens/impa.tokens.json) | Tokens (W3C DTCG). **Edite só aqui** |
| [tokens/impa-tokens.css](tokens/impa-tokens.css) | CSS gerado, pronto para copiar |

Atenção: os nomes e logos "IMPA 365", "IMPA365" e "IMPA Meet" **não** são licenciados pela Apache 2.0 (ver `NOTICE`).
Esta pasta documenta a identidade da própria IMPA 365 e serve de referência interna para os produtos dela.

## Reutilizar em outro produto da IMPA 365

1. **Copie** `tokens/impa-tokens.css` e carregue-o antes dos seus estilos.
2. **Escolha o ambiente** em cada contêiner: `data-tema="espaco"` (escuro) ou `data-tema="planta"` (claro).
3. **Use os semânticos** (`var(--t-fundo)`, `var(--t-texto)`, `var(--t-acao)`…) e não as cores cruas.
4. **Carregue as fontes** (Space Grotesk, Orbitron só no logotipo, JetBrains Mono só para código). Os arquivos woff2 estão em `site/assets/fonts/`.
5. **Marca do produto:** use o ≠ (`site/assets/brand/impa-mark.svg`) + o logotipo + um **satélite** de cor própria.
   Sugestão de cores de satélite, todas com contraste AA sobre `abismo-900`:

   | Produto | Satélite |
   | --- | --- |
   | IMPA Meet | turquesa `#2DD4BF` (já definido) |
   | Próximos produtos | `#4DA3FF` (azul), `#06B6D4` (ciano), `#1F6BFF` (elétrico) ou um novo tom aprovado e adicionado ao JSON |

6. **Pessoas e agentes:** onde o produto mostrar gente e IA juntas, mantenha a convenção (círculo cheio azul e anel com diagonal turquesa).
7. **Componentes:** copie `site/assets/css/base.css` e `components.css`. As classes são genéricas (`.btn`, `.etiqueta`, `.spec`, `.codigo`, `.nota`, `.aba`, `.regua`).
8. **Valide:** `python brand/contraste.py` e `python site/tools/validate.py` (adapte a URL e as verificações específicas do seu site).

## Comandos

```bash
python brand/build_tokens.py     # JSON de tokens para CSS (gera brand/tokens/impa-tokens.css e site/assets/css/tokens.css)
python brand/contraste.py        # contraste WCAG dos pares de cor do sistema
```

## Estado e pendências

- Versão do sistema: **0.1** (um produto consumidor: IMPA Meet).
- **Pendente:** número de WhatsApp comercial da IMPA 365 e domínio do site (ver `site/README.md`).
- Futuro: versão EN/ES do site, biblioteca de ícones ampliada, paleta de satélites aprovada por produto.
