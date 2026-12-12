#!/usr/bin/env python3
"""Fixa o domínio público do site. Uso: python site/tools/set_domain.py https://meet.exemplo.com

Faz, de forma idempotente:
  - <link rel="canonical"> e og:url
  - og:image e twitter:image absolutos
  - sitemap.xml e a linha Sitemap do robots.txt
Rode de novo para trocar o domínio. O endereço ainda não foi definido: enquanto isso, o site funciona sem canonical.
"""
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent

if len(sys.argv) != 2 or not re.fullmatch(r"https://[a-z0-9.-]+(:\d+)?", sys.argv[1]):
    sys.exit("Uso: python site/tools/set_domain.py https://dominio.exemplo")
base = sys.argv[1].rstrip("/")

html_path = SITE / "index.html"
html = html_path.read_text(encoding="utf-8")
html = re.sub(r'\s*<link rel="canonical"[^>]*>\n?', "\n", html)
html = re.sub(r'\s*<meta property="og:url"[^>]*>\n?', "\n", html)
html = re.sub(r'\s*<meta name="twitter:image"[^>]*>\n?', "\n", html)
html = re.sub(r'(<meta property="og:image" content=")[^"]*(")', rf"\g<1>{base}/assets/img/og.png\g<2>", html)
html = html.replace(
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:card" content="summary_large_image">\n'
    f'  <meta name="twitter:image" content="{base}/assets/img/og.png">\n'
    f'  <meta property="og:url" content="{base}/">\n'
    f'  <link rel="canonical" href="{base}/">',
    1,
)
html_path.write_text(html, encoding="utf-8", newline="\n")

(SITE / "sitemap.xml").write_text(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    f"  <url><loc>{base}/</loc></url>\n</urlset>\n",
    encoding="utf-8", newline="\n",
)
(SITE / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {base}/sitemap.xml\n", encoding="utf-8", newline="\n")
print("domínio fixado em", base)
