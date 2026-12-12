#!/usr/bin/env python3
"""Validação do site IMPA Meet (ferramenta de desenvolvimento, não vai para produção).

Requer: pip install playwright pillow  &&  python -m playwright install chromium
Uso:    python site/tools/validate.py [pasta_de_saida]

Verifica: viewports (desktop, tablet, mobile), console, overflow horizontal, fontes e imagens,
âncoras internas, links externos, contato (com e sem WhatsApp configurado), foco por teclado,
movimento reduzido, demonstração interativa, menu móvel, acessibilidade (axe-core) e desempenho.
"""
from __future__ import annotations

import http.server
import json
import re
import socketserver
import sys
import threading
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else SITE / "tools" / "out"
OUT.mkdir(parents=True, exist_ok=True)
PORT = 4210
BASE = f"http://127.0.0.1:{PORT}/"
AXE_URL = "https://cdn.jsdelivr.net/npm/axe-core@4.10.2/axe.min.js"
VIEWPORTS = [("desktop", 1440, 900), ("tablet", 834, 1112), ("mobile", 390, 844)]
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"

problemas: list[str] = []
relatorio: dict = {}


def falha(msg: str) -> None:
    problemas.append(msg)
    print("  FALHA:", msg)


class Quieto(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(SITE), **k)

    def log_message(self, *a):  # noqa: D401
        pass


def servir() -> http.server.ThreadingHTTPServer:
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    http.server.ThreadingHTTPServer.request_queue_size = 64
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Quieto)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def axe_source() -> str:
    cache = OUT / "axe.min.js"
    if not cache.exists():
        with urllib.request.urlopen(AXE_URL, timeout=30) as r:  # noqa: S310 (versão fixada, só em teste)
            cache.write_bytes(r.read())
    return cache.read_text(encoding="utf-8")


def checar_links_externos(urls: list[str]) -> dict:
    resultado = {}
    for u in sorted(set(urls)):
        if u.startswith("mailto:"):
            continue
        for tentativa in range(4):
            try:
                req = urllib.request.Request(u, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=20) as r:  # noqa: S310
                    resultado[u] = r.status
                break
            except Exception as e:  # noqa: BLE001
                codigo = getattr(e, "code", None)
                resultado[u] = codigo if codigo else f"erro: {type(e).__name__}"
                if codigo == 429 and tentativa < 3:  # limite de taxa do GitHub: espera e repete
                    time.sleep(6 * (tentativa + 1))
                    continue
                break
    return resultado


def main() -> int:
    httpd = servir()
    axe = axe_source()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()

        # ---------- 1. Viewports ----------
        for nome, w, h in VIEWPORTS:
            print(f"[{nome}] {w}x{h}")
            ctx = browser.new_context(viewport={"width": w, "height": h}, user_agent=UA)
            page = ctx.new_page()
            erros: list[str] = []
            # "GL Driver Message" é aviso de desempenho do driver gráfico do Chromium sem GPU (captura de tela), não da página
            page.on("console", lambda m, e=erros: e.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") and "GL Driver Message" not in m.text else None)
            page.on("pageerror", lambda e_, e=erros: e.append(f"pageerror: {e_}"))
            page.on("requestfailed", lambda r, e=erros: e.append(f"requestfailed: {r.url}"))
            page.goto(BASE, wait_until="networkidle")
            page.wait_for_timeout(1800)
            page.screenshot(path=str(OUT / f"{nome}-hero.png"))
            # rola a página inteira para disparar as imagens com loading="lazy" antes da captura completa
            altura = page.evaluate("document.documentElement.scrollHeight")
            for y in range(0, altura, 600):
                page.evaluate(f"window.scrollTo(0, {y})")
                page.wait_for_timeout(90)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(400)
            page.screenshot(path=str(OUT / f"{nome}-pagina.png"), full_page=True)
            if erros:
                falha(f"{nome}: console/rede: {erros}")
            if not page.evaluate("document.documentElement.classList.contains('com-webgl')"):
                falha(f"{nome}: cena 3D não iniciou")
            sw = page.evaluate("document.documentElement.scrollWidth")
            if sw > w:
                falha(f"{nome}: overflow horizontal ({sw}px > {w}px)")
            relatorio[f"{nome}_altura_pagina"] = page.evaluate("document.documentElement.scrollHeight")
            ctx.close()

        # ---------- 2. Conteúdo, fontes, imagens, âncoras (desktop) ----------
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, user_agent=UA)
        page = ctx.new_page()
        respostas: list[tuple[str, int, str]] = []
        page.on("response", lambda r: respostas.append((r.url, int(r.headers.get("content-length", 0)) if r.ok else 0, r.headers.get("content-type", ""))))
        page.goto(BASE, wait_until="networkidle")
        page.wait_for_timeout(1500)

        fontes = page.evaluate("""async () => { await document.fonts.ready; return [...document.fonts].map(f => f.family + ' ' + f.weight + ' ' + f.status); }""")
        carregadas = [f for f in fontes if f.endswith("loaded")]
        relatorio["fontes_carregadas"] = carregadas
        for esperado in ("Space Grotesk 700", "Space Grotesk 400", "Orbitron 700", "Orbitron 900"):
            if not any(esperado in f for f in carregadas):
                falha(f"fonte não carregou: {esperado}")

        imgs = page.evaluate("""[...document.images].map(i => ({src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0}))""")
        quebradas = [i["src"] for i in imgs if not i["ok"]]
        # imagens lazy fora da tela: rola até o fim e reconfere
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        page.wait_for_timeout(1200)
        imgs = page.evaluate("""[...document.images].map(i => ({src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0}))""")
        quebradas = [i["src"] for i in imgs if not i["ok"]]
        if quebradas:
            falha(f"imagens quebradas: {quebradas}")
        relatorio["imagens"] = len(imgs)

        ancoras = page.evaluate("""[...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => h.length > 1)""")
        faltando = [a for a in set(ancoras) if not page.evaluate("id => !!document.getElementById(id)", a[1:])]
        if faltando:
            falha(f"âncoras sem destino: {faltando}")
        relatorio["ancoras_internas"] = len(set(ancoras))

        h1 = page.evaluate("document.querySelectorAll('h1').length")
        if h1 != 1:
            falha(f"esperado 1 <h1>, achei {h1}")
        niveis = page.evaluate("""[...document.querySelectorAll('h1,h2,h3,h4')].map(h => +h.tagName[1])""")
        pulos = [(a, b) for a, b in zip(niveis, niveis[1:]) if b - a > 1]
        if pulos:
            falha(f"hierarquia de títulos com salto: {pulos}")

        externos = page.evaluate("""[...document.querySelectorAll('a[href^="http"]')].map(a => ({h: a.href, rel: a.rel, t: a.target}))""")
        sem_rel = [e["h"] for e in externos if e["t"] == "_blank" and "noopener" not in e["rel"]]
        if sem_rel:
            falha(f"target=_blank sem noopener: {sem_rel}")
        relatorio["links_externos"] = checar_links_externos([e["h"] for e in externos])
        ruins = {u: c for u, c in relatorio["links_externos"].items() if not (isinstance(c, int) and c < 400)}
        if ruins:
            falha(f"links externos com problema: {ruins}")

        # ---------- 3. Contato sem WhatsApp configurado ----------
        hrefs = page.evaluate("""[...document.querySelectorAll('[data-contato]')].map(a => a.getAttribute('href'))""")
        mail_ok = page.evaluate("""[...document.querySelectorAll('[data-contato]')].every(a => {
          const vis = s => [...a.querySelectorAll('[data-icone=' + s + ']')].some(i => getComputedStyle(i).display !== 'none');
          return a.id === 'flutuante' || (vis('mail') && !vis('whats')); })""")
        if not mail_ok:
            falha("sem número configurado, todo botão comercial deveria mostrar o ícone de e-mail")
        if not all(h.startswith("mailto:contato@impa365.com") for h in hrefs):
            falha(f"sem número configurado, todo contato deveria ser mailto: {hrefs}")
        if page.evaluate("!document.getElementById('flutuante').hidden"):
            falha("botão flutuante visível sem número configurado")
        if "chat.whatsapp.com" in " ".join(hrefs):
            falha("contato comercial apontando para o grupo da comunidade")
        relatorio["contatos_comerciais"] = len(hrefs)

        # ---------- 4. Demonstração interativa ----------
        page.locator("#demo").scroll_into_view_if_needed()
        page.click("#aba-moderar")
        for _ in range(6):
            page.click("[data-proximo]")
        itens = page.locator("#demo .linha-fala").count()
        auditoria = page.locator("[data-audit]").inner_text()
        if itens != 6 or "via:" not in auditoria:
            falha(f"demo moderação: {itens} linhas, auditoria={auditoria!r}")
        page.screenshot(path=str(OUT / "desktop-demo.png"))
        page.click("[data-reiniciar]")
        page.click("#aba-ferramenta")
        page.click("[data-tudo]")
        page.wait_for_timeout(9500)
        if page.locator("#demo .linha-fala").count() != 7:
            falha("demo ferramenta não terminou em 7 linhas")
        page.keyboard.press("Tab")
        # setas na lista de abas
        page.focus("#aba-vez")
        page.keyboard.press("ArrowRight")
        sel = page.evaluate("document.activeElement.id")
        if sel != "aba-moderar":
            falha(f"setas não navegam entre abas (foco em {sel})")

        # abas de API
        page.locator("#comunicacao").scroll_into_view_if_needed()
        page.click("#t-mcp")
        if page.evaluate("document.getElementById('p-mcp').hidden"):
            falha("aba MCP não abriu")
        page.screenshot(path=str(OUT / "desktop-api.png"))

        # ---------- 5. Foco por teclado ----------
        page.goto(BASE, wait_until="networkidle")
        sem_foco = []
        for _ in range(40):
            page.keyboard.press("Tab")
            info = page.evaluate("""() => { const e = document.activeElement; if (!e || e === document.body) return null;
              const s = getComputedStyle(e); return {tag: e.tagName, txt: (e.innerText||e.getAttribute('aria-label')||e.id||'').slice(0,30),
              visivel: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0}; }""")
            if info and not info["visivel"]:
                sem_foco.append(info)
        if sem_foco:
            falha(f"elementos focáveis sem indicador de foco: {sem_foco[:5]}")
        page.goto(BASE, wait_until="networkidle")
        page.keyboard.press("Tab")  # ativa a modalidade de teclado para o :focus-visible
        page.locator(".heroi .heroi__acoes .btn--principal").focus()
        page.wait_for_timeout(1500)
        page.screenshot(path=str(OUT / "desktop-foco.png"), clip={"x": 150, "y": 620, "width": 640, "height": 120})

        # ---------- 6. Acessibilidade (axe-core) ----------
        page.goto(BASE, wait_until="networkidle")
        page.wait_for_timeout(800)
        page.evaluate(axe)
        res = page.evaluate("""async () => { const r = await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}});
          return {violations: r.violations.map(v => ({id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes.slice(0,3).map(n => n.target.join(' '))})), passes: r.passes.length, incomplete: r.incomplete.map(i => ({id: i.id, n: i.nodes.length}))}; }""")
        relatorio["axe"] = res
        for v in res["violations"]:
            falha(f"axe [{v['impact']}] {v['id']} ({v['n']}): {v['ex']}")

        # ---------- 7. Desempenho (página nova, uma única carga) ----------
        ctx.close()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, user_agent=UA)
        page = ctx.new_page()
        respostas = []
        page.on("response", lambda r: respostas.append((r.url, int(r.headers.get("content-length", 0)) if r.ok else 0, r.url)))
        page.goto(BASE, wait_until="networkidle")
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        page.wait_for_timeout(1200)
        page.evaluate("window.scrollTo(0, 0)")
        metricas = page.evaluate("""() => new Promise(res => {
          let lcp = 0, cls = 0;
          new PerformanceObserver(l => { for (const e of l.getEntries()) lcp = e.startTime; }).observe({type: 'largest-contentful-paint', buffered: true});
          new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) cls += e.value; }).observe({type: 'layout-shift', buffered: true});
          setTimeout(() => res({lcp: Math.round(lcp), cls: +cls.toFixed(4), nos: document.getElementsByTagName('*').length}), 1500); })""")
        por_tipo: dict[str, int] = {}
        for url, tam, tipo in respostas:
            if not url.startswith(BASE):
                continue
            k = ("js" if url.endswith(".js") else "css" if url.endswith(".css") else "fonte" if url.endswith(".woff2")
                 else "imagem" if url.endswith((".webp", ".png", ".svg", ".jpg")) else "html")
            por_tipo[k] = por_tipo.get(k, 0) + tam
        metricas["transferencia_kb"] = {k: round(v / 1024, 1) for k, v in por_tipo.items()}
        metricas["total_kb"] = round(sum(por_tipo.values()) / 1024, 1)
        relatorio["desempenho"] = metricas
        if metricas["cls"] > 0.1:
            falha(f"CLS alto: {metricas['cls']}")
        if metricas["lcp"] > 2500:
            falha(f"LCP alto (local): {metricas['lcp']} ms")
        ctx.close()

        # ---------- 8. Contato COM WhatsApp configurado (número de teste, só aqui) ----------
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, user_agent=UA)
        page = ctx.new_page()
        corpo = (SITE / "assets/js/config.js").read_text(encoding="utf-8")
        corpo = re.sub(r'whatsappComercial: ""', 'whatsappComercial: "5500000000000"', corpo)
        page.route("**/assets/js/config.js", lambda r: r.fulfill(body=corpo, content_type="application/javascript"))
        page.goto(BASE, wait_until="networkidle")
        hrefs = page.evaluate("""[...document.querySelectorAll('[data-contato]')].map(a => a.getAttribute('href'))""")
        if not all(h.startswith("https://wa.me/5500000000000?text=") for h in hrefs):
            falha(f"com número configurado, contato deveria ser wa.me: {hrefs[:3]}")
        if page.evaluate("document.getElementById('flutuante').hidden"):
            falha("botão flutuante deveria aparecer com número configurado")
        if "chat.whatsapp.com" in " ".join(hrefs):
            falha("contato comercial apontando para o grupo da comunidade")
        # o ícone visível de cada botão comercial precisa ser o de WhatsApp, nunca o de e-mail
        icones_errados = page.evaluate("""[...document.querySelectorAll('[data-contato]')].filter(a => {
          const vis = s => [...a.querySelectorAll('[data-icone=' + s + ']')].some(i => getComputedStyle(i).display !== 'none');
          return vis('mail') || !vis('whats'); }).length""")
        if icones_errados:
            falha(f"{icones_errados} botão(ões) com ícone errado com WhatsApp configurado")
        page.wait_for_timeout(1800)
        page.screenshot(path=str(OUT / "desktop-whatsapp-configurado.png"))
        ctx.close()

        # ---------- 9. Movimento reduzido ----------
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce", user_agent=UA)
        page = ctx.new_page()
        page.goto(BASE, wait_until="networkidle")
        page.wait_for_timeout(800)
        animando = page.evaluate("document.getAnimations().filter(a => a.playState === 'running').length")
        if animando:
            falha(f"movimento reduzido: {animando} animações ainda rodando")
        page.screenshot(path=str(OUT / "desktop-movimento-reduzido.png"))
        ctx.close()

        # ---------- 10. Menu móvel ----------
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, user_agent=UA)
        page = ctx.new_page()
        page.goto(BASE, wait_until="networkidle")
        page.click("#menuBtn")
        if page.get_attribute("#menuBtn", "aria-expanded") != "true" or not page.is_visible("#nav"):
            falha("menu móvel não abriu")
        page.screenshot(path=str(OUT / "mobile-menu.png"))
        page.click("#nav a[href='#comunicacao']")
        if page.is_visible("#nav"):
            falha("menu móvel não fechou ao navegar")
        ctx.close()
        browser.close()

    httpd.shutdown()
    (OUT / "relatorio.json").write_text(json.dumps(relatorio, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n=== RELATÓRIO ===")
    print(json.dumps({k: v for k, v in relatorio.items() if k not in ("links_externos", "fontes_carregadas")}, ensure_ascii=False, indent=2))
    print("links externos:", relatorio.get("links_externos"))
    print(f"\n{len(problemas)} problema(s).")
    for p in problemas:
        print(" -", p)
    return 1 if problemas else 0


if __name__ == "__main__":
    sys.exit(main())
