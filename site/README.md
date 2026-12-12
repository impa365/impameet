# Site institucional do IMPA Meet

Site estático (HTML, CSS e JavaScript puros). **Sem build, sem framework, sem biblioteca JS, sem CDN, sem rastreadores.**
Peso total medido: cerca de **294 KB** na primeira carga (fontes 87, imagens 98, HTML 54, CSS 36, JS 19).

Identidade e decisões: [`../brand/`](../brand/README.md).

## Ver localmente

```bash
python -m http.server 4173 --directory site
# abra http://127.0.0.1:4173/   (também funciona abrindo site/index.html direto)
```

## Estrutura

```text
site/
  index.html                  página única, 11 seções
  robots.txt
  assets/
    css/   tokens.css (gerado) · base.css · components.css · sections.css
    js/    config.js (contato) · main.js · orbit.js (instrumento do herói) · demo.js (simulação)
    img/   capturas reais em WebP + og.png
    fonts/ Space Grotesk, Orbitron, JetBrains Mono (woff2 locais, licença OFL)
    brand/ impa-mark.svg · favicon.svg
  tools/
    validate.py     validação completa (viewports, console, links, axe, foco, desempenho)
    make_og.py      gera assets/img/og.png a partir de tools/og.html
    set_domain.py   fixa canonical, og:url, og:image absoluto e sitemap
```

## ⚠️ Configuração pendente: contato comercial

Duas informações **ainda não foram definidas** e **nada foi inventado**:

### 1. WhatsApp comercial da IMPA 365

Arquivo: [`assets/js/config.js`](assets/js/config.js), campo `whatsappComercial`.

- **Vazio (estado atual):** todos os botões de contato comercial (12) abrem **e-mail** (`contato@impa365.com`) com a mensagem já preenchida, e o botão flutuante fica oculto.
- **Preenchido** (só dígitos: DDI + DDD + número): os mesmos botões viram `wa.me` com a mensagem pré-preenchida de cada serviço, o ícone muda para WhatsApp e o botão flutuante aparece.

O **grupo da comunidade** (`grupoComunidade`) é outro canal e **nunca** é usado como atendimento comercial. O teste automático falha se isso acontecer.

### 2. Domínio público

Enquanto não houver domínio, o site não tem `canonical`, `og:url` nem sitemap, e a imagem de compartilhamento usa caminho relativo
(algumas redes exigem URL absoluta). Para fixar:

```bash
python site/tools/set_domain.py https://meet.exemplo.com
```

O script é idempotente: rode de novo para trocar o domínio.

## Publicar

Qualquer servidor de arquivos estáticos serve (Nginx, Caddy, Traefik com Nginx, Cloudflare Pages, GitHub Pages).
Recomendado: cache longo para `assets/` e curto para `index.html`. O site **não** faz parte da stack do produto (`deploy/stack.yml`).

## Validar

```bash
pip install playwright pillow && python -m playwright install chromium
python site/tools/validate.py          # relatório em site/tools/out/ (ignorado pelo Git)
python brand/contraste.py              # contraste dos pares de cor
```

## Manter

- **Fatos técnicos** devem continuar rastreáveis ao código ou à documentação. A tabela de verificação está em
  [`../brand/01-PESQUISA.md`](../brand/01-PESQUISA.md). Mudou uma funcionalidade? Atualize o site e a tabela.
- **Simulações** (demo e instrumento do herói) são rotuladas e seguem `docs/agents.md`. Se o comportamento documentado mudar, mude a simulação.
- **Capturas reais** vêm de `docs/assets/`. Para novas capturas, confira que não há segredos nem IDs de voz.
