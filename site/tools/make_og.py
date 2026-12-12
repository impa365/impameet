#!/usr/bin/env python3
"""Gera site/assets/img/og.png (1200x630) a partir de site/tools/og.html, com a cena 3D real por trás.
Uso: python site/tools/make_og.py"""
import functools
import http.server
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parent.parent
destino = SITE / "assets" / "img" / "og.png"

# módulos ES exigem HTTP: servidor local temporário na raiz do site
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(SITE))
httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{httpd.server_address[1]}/tools/og.html"

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    page = browser.new_page(viewport={"width": 1200, "height": 630})
    page.goto(url, wait_until="networkidle")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(4500)  # espera a decolagem terminar
    page.screenshot(path=str(destino))
    browser.close()
httpd.shutdown()
print("escrito", destino, destino.stat().st_size // 1024, "KB")
