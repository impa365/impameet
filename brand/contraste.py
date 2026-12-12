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


VACUO, PAINEL = tok("cor.espaco.990"), tok("cor.espaco.950")
# Superfície elevada (espaco-800) = pior caso, mais clara que o vidro real sobre a cena 3D.
SUP = tok("cor.espaco.800")
L50, L300, L500 = tok("cor.luz.50"), tok("cor.luz.300"), tok("cor.luz.500")
ESCURO_BTN = "#04101c"  # texto do botão principal (gradiente)
# (rótulo, texto, fundo, mínimo). 4.5 = texto normal (AA); 3.0 = texto grande, ícones e bordas de componentes.
PARES = [
    ("Texto principal sobre vácuo", L50, VACUO, 4.5),
    ("Texto principal sobre superfície elevada", L50, SUP, 4.5),
    ("Texto suave sobre vácuo", L300, VACUO, 4.5),
    ("Texto suave sobre superfície elevada", L300, SUP, 4.5),
    ("Rótulo HUD sobre vácuo", L500, VACUO, 4.5),
    ("Rótulo HUD sobre superfície elevada", L500, SUP, 4.5),
    ("Ciano claro (links, HUD) sobre superfície", tok("cor.marca.ciano-claro"), SUP, 4.5),
    ("Violeta claro (texto) sobre superfície", tok("cor.marca.violeta-claro"), SUP, 4.5),
    ("Pessoa (azul) sobre superfície", tok("cor.marca.azul"), SUP, 4.5),
    ("Agente (turquesa) sobre superfície", tok("cor.marca.turquesa"), SUP, 4.5),
    ("Botão principal: texto sobre início do gradiente (ciano)", ESCURO_BTN, tok("cor.marca.ciano-claro"), 4.5),
    ("Botão principal: texto sobre fim do gradiente (violeta)", ESCURO_BTN, tok("cor.marca.violeta"), 4.5),
    ("Gradiente do título: ponta violeta sobre vácuo (texto grande)", tok("cor.marca.violeta"), VACUO, 3.0),
    ("WhatsApp: texto escuro sobre verde", "#04230f", tok("cor.estado.canal-whatsapp"), 4.5),
    ("Aviso (Simulação/Ilustração) sobre superfície", tok("cor.estado.aviso"), SUP, 4.5),
    ("Texto suave sobre painel do rodapé", L300, PAINEL, 4.5),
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
