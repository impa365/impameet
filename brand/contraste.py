#!/usr/bin/env python3
"""Calcula as razões de contraste (WCAG 2.x) dos pares de cor do sistema IMPA 365,
lendo os valores direto de brand/tokens/impa.tokens.json (nunca diverge do sistema).

Uso: python brand/contraste.py   (sai com código 1 se algum par ficar abaixo do mínimo)
"""
import json
import sys
from pathlib import Path

TOKENS = json.loads((Path(__file__).parent / "tokens" / "impa.tokens.json").read_text(encoding="utf-8"))


def tok(caminho: str) -> str:
    no = TOKENS
    for parte in caminho.split("."):
        no = no[parte]
    return no["$value"]


def lum(h: str) -> float:
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def razao(a: str, b: str) -> float:
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


A9, A8, A5 = tok("cor.abismo.900"), tok("cor.abismo.800"), tok("cor.abismo.950")
P50, P100 = tok("cor.planta.50"), tok("cor.planta.100")
# (rótulo, texto, fundo, mínimo). 4.5 = texto normal (AA); 3.0 = texto grande, ícones e bordas de componentes.
PARES = [
    ("Espaço: texto principal", tok("cor.ceu.50"), A9, 4.5),
    ("Espaço: texto suave", tok("cor.ceu.300"), A9, 4.5),
    ("Espaço: texto suave sobre superfície", tok("cor.ceu.300"), A8, 4.5),
    ("Espaço: texto terciário (rótulos pequenos)", tok("cor.ceu.500"), A9, 4.5),
    ("Espaço: texto terciário sobre painel", tok("cor.ceu.500"), A5, 4.5),
    ("Espaço: link azul IMPA", tok("cor.marca.azul"), A9, 4.5),
    ("Espaço: ação (texto escuro sobre ciano)", A9, tok("cor.marca.ciano"), 4.5),
    ("Espaço: pessoa (azul) sobre painel", tok("cor.marca.azul"), A5, 4.5),
    ("Espaço: agente (turquesa) sobre painel", tok("cor.marca.turquesa"), A5, 4.5),
    ("Planta: texto principal", tok("cor.tinta.900"), P50, 4.5),
    ("Planta: texto suave", tok("cor.tinta.700"), P50, 4.5),
    ("Planta: texto auxiliar sobre planta-50", tok("cor.tinta.500"), P50, 4.5),
    ("Planta: texto auxiliar sobre planta-100", tok("cor.tinta.500"), P100, 4.5),
    ("Planta: link azul profundo", tok("cor.marca.profundo"), P50, 4.5),
    ("Planta: agente (verde-azulado)", tok("tema.planta.agente"), "#ffffff", 4.5),
    ("Planta: agente (verde-azulado) sobre planta-50", tok("tema.planta.agente"), P50, 4.5),
    ("Planta: ação (claro sobre escuro)", P50, tok("cor.abismo.900"), 4.5),
    ("WhatsApp: texto escuro sobre verde", "#04230f", tok("cor.estado.canal-whatsapp"), 4.5),
    ("Aviso (etiqueta Simulação) sobre espaço", tok("cor.estado.aviso"), A9, 4.5),
    ("Aviso (etiqueta Simulação) sobre planta", "#8a5a00", P50, 4.5),
    ("Risco (marca X do diagrama) sobre branco", "#b3261e", "#ffffff", 4.5),
]

ruins = 0
linhas = []
for rotulo, t, f, minimo in PARES:
    r = razao(t, f)
    ok = r >= minimo
    ruins += not ok
    linhas.append(f"{'OK   ' if ok else 'FALHA'} {r:5.2f}:1  (mín. {minimo})  {rotulo}  [{t} sobre {f}]")
print("\n".join(linhas))
print(f"\n{len(PARES) - ruins}/{len(PARES)} pares dentro do mínimo.")
sys.exit(1 if ruins else 0)
