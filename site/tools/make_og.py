#!/usr/bin/env python3
"""Gera site/assets/img/og.png (1200x630) a partir de site/tools/og.html. Uso: python site/tools/make_og.py"""
from pathlib import Path

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parent.parent
destino = SITE / "assets" / "img" / "og.png"

with sync_playwright() as pw:
    browser = pw.chromium.launch(args=["--allow-file-access-from-files"])
    page = browser.new_page(viewport={"width": 1200, "height": 630})
    page.goto((SITE / "tools" / "og.html").as_uri(), wait_until="networkidle")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(500)
    page.screenshot(path=str(destino))
    browser.close()
print("escrito", destino, destino.stat().st_size // 1024, "KB")
