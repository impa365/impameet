#!/usr/bin/env python3
"""Gera o CSS dos tokens IMPA 365 a partir de brand/tokens/impa.tokens.json.

Sem dependências. Uso:  python brand/build_tokens.py

Saídas:
  brand/tokens/impa-tokens.css      (para outros produtos copiarem)
  site/assets/css/tokens.css        (usado pelo site do IMPA Meet)
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "brand" / "tokens" / "impa.tokens.json"
OUT = [ROOT / "brand" / "tokens" / "impa-tokens.css", ROOT / "site" / "assets" / "css" / "tokens.css"]

REF = re.compile(r"\{([^}]+)\}")


def walk(node: dict, path: list[str], inherited_type: str | None, out: list[tuple[list[str], str, object]]):
    node_type = node.get("$type", inherited_type)
    if "$value" in node:
        out.append((path, node_type or "", node["$value"]))
        return
    for key, child in node.items():
        if key.startswith("$") or not isinstance(child, dict):
            continue
        walk(child, path + [key], node_type, out)


def css_name(path: list[str]) -> str:
    return "--" + "-".join(path)


def to_css(kind: str, value: object) -> str:
    if isinstance(value, str):
        return REF.sub(lambda m: f"var({css_name(m.group(1).split('.'))})", value)
    if kind == "fontFamily":
        parts = [f'"{p}"' if " " in p else p for p in value]  # type: ignore[union-attr]
        return ", ".join(parts)
    if kind == "gradient":
        paradas = ", ".join(f"{p['color']} {round(p['position'] * 100)}%" for p in value)  # type: ignore[union-attr]
        return f"linear-gradient(100deg, {paradas})"
    if kind == "cubicBezier":
        return "cubic-bezier(" + ", ".join(str(x) for x in value) + ")"  # type: ignore[union-attr]
    return str(value)


def main() -> int:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    temas = data.pop("tema", {})
    data.pop("$description", None)

    flat: list[tuple[list[str], str, object]] = []
    walk(data, [], None, flat)

    lines = [
        "/* GERADO por brand/build_tokens.py a partir de brand/tokens/impa.tokens.json. NÃO edite à mão. */",
        ":root {",
    ]
    for path, kind, value in flat:
        lines.append(f"  {css_name(path)}: {to_css(kind, value)};")
    lines.append("}")
    lines.append("")

    for nome, grupo in temas.items():
        itens: list[tuple[list[str], str, object]] = []
        walk(grupo, [], None, itens)
        seletor = ':root, [data-tema="espaco"]' if nome == "espaco" else f'[data-tema="{nome}"]'
        lines.append(f"{seletor} {{")
        lines.append(f"  color-scheme: {'dark' if nome == 'espaco' else 'light'};")
        for path, kind, value in itens:
            lines.append(f"  --t-{'-'.join(path)}: {to_css(kind, value)};")
        lines.append("}")
        lines.append("")

    css = "\n".join(lines)
    for destino in OUT:
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(css, encoding="utf-8", newline="\n")
        print("escrito", destino.relative_to(ROOT), f"({len(css)} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
