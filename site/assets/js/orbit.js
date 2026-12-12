/* IMPA Meet | instrumento orbital do herói.
 * Diagrama técnico de uma sala de exemplo: pessoas (círculo cheio, azul) e agentes de IA
 * (anel com diagonal ≠, turquesa) em órbita, com a passagem de vez desenhada como um arco.
 * Dados do roteiro vêm do comportamento documentado (README e docs/agents.md). É ilustrativo. */
(function () {
  "use strict";
  var svg = document.getElementById("orbita");
  if (!svg) return;
  var NS = "http://www.w3.org/2000/svg";
  var reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var AZUL = "#4da3ff", TURQ = "#2dd4bf", ABISMO = "#030a16";

  function el(nome, attrs, pai) {
    var n = document.createElementNS(NS, nome);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (pai) pai.appendChild(n);
    return n;
  }

  /* ---- Escala externa: ticks de 5° e rótulos a cada 45° ---- */
  var escala = el("g", {}, svg);
  for (var g = 0; g < 360; g += 5) {
    var a = (g - 90) * Math.PI / 180, forte = g % 15 === 0;
    var r1 = forte ? 222 : 227, r2 = 233;
    el("line", { x1: Math.cos(a) * r1, y1: Math.sin(a) * r1, x2: Math.cos(a) * r2, y2: Math.sin(a) * r2, "class": "tick" + (g % 45 === 0 ? " tick--forte" : "") }, escala);
    if (g % 45 === 0) {
      var t = el("text", { x: Math.cos(a) * 211, y: Math.sin(a) * 211 + 3, "text-anchor": "middle", "class": "inst-texto" }, escala);
      t.textContent = String(g).padStart(3, "0");
    }
  }

  /* ---- Anéis (pathLength=1 para animar o traçado) ---- */
  var RAIOS = [70, 120, 170];
  RAIOS.forEach(function (r, i) {
    el("circle", { cx: 0, cy: 0, r: r, pathLength: 1, "class": "anel" + (i === 1 ? " anel--ativo" : "") }, svg);
  });
  el("circle", { cx: 0, cy: 0, r: 205, pathLength: 1, "class": "anel" }, svg);

  /* ---- Centro: a sala ---- */
  var centro = el("g", { "class": "no", style: "--i:0" }, svg);
  el("line", { x1: -9, y1: 0, x2: 9, y2: 0, "class": "tick tick--forte" }, centro);
  el("line", { x1: 0, y1: -9, x2: 0, y2: 9, "class": "tick tick--forte" }, centro);
  el("circle", { cx: 0, cy: 0, r: 2.5, fill: "#eaf2ff" }, centro);
  var rot = el("text", { x: 0, y: 24, "text-anchor": "middle", "class": "inst-texto" }, centro);
  rot.textContent = "SALA";

  /* ---- Arco da passagem de vez (atrás dos nós) ---- */
  var arco = el("path", { d: "M0 0", fill: "none", "stroke-width": 2.2, "stroke-linecap": "round", pathLength: 1, "stroke-dasharray": "1 1", "stroke-dashoffset": 1 }, svg);
  var pulso = el("circle", { r: 3.2, cx: 0, cy: 0, opacity: 0 }, svg);

  /* ---- Corpos ---- */
  var corpos = [
    { id: "kaiser", nome: "Kaiser", tipo: "agente", raio: 70,  ang: 200, vel: 13 },
    { id: "ana",    nome: "Ana",    tipo: "pessoa", raio: 120, ang: 40,  vel: -8 },
    { id: "lia",    nome: "Lia",    tipo: "agente", raio: 120, ang: 235, vel: -8 },
    { id: "bruno",  nome: "Bruno",  tipo: "pessoa", raio: 170, ang: 110, vel: 5 },
    { id: "carla",  nome: "Carla",  tipo: "pessoa", raio: 170, ang: 300, vel: 5 }
  ];
  var porId = {};
  corpos.forEach(function (c, i) {
    porId[c.id] = c;
    var cor = c.tipo === "agente" ? TURQ : AZUL;
    c.g = el("g", { "class": "no", style: "--i:" + (i + 1) }, svg);
    c.halo = el("circle", { r: 18, fill: cor, opacity: 0 }, c.g);
    if (c.tipo === "agente") {
      el("circle", { r: 9, fill: ABISMO, stroke: cor, "stroke-width": 2.5 }, c.g);
      el("line", { x1: -4, y1: 4, x2: 4, y2: -4, stroke: cor, "stroke-width": 2.2, "stroke-linecap": "round" }, c.g);
    } else {
      el("circle", { r: 7, fill: cor }, c.g);
    }
    c.txt = el("text", { x: 15, y: 4, "class": "no-nome" }, c.g);
    c.txt.textContent = c.nome;
  });

  function pos(c) {
    var a = (c.ang - 90) * Math.PI / 180;
    return { x: Math.cos(a) * c.raio, y: Math.sin(a) * c.raio };
  }

  /* ---- Roteiro (comportamento documentado) ---- */
  var roteiro = [
    { de: "ana",    para: "kaiser", falando: "Ana (pessoa)",     alvo: "Kaiser (agente)", regra: "O agente responde quando chamam o nome dele.", fala: "Kaiser, pode resumir os números da semana?" },
    { de: "kaiser", para: "lia",    falando: "Kaiser (agente)",  alvo: "Lia (agente)",    regra: "Com mais de um agente na sala, um passa a vez para o outro.", fala: "Resumo feito. Lia, você mostra o painel?" },
    { de: "lia",    para: "ana",    falando: "Lia (agente)",     alvo: "Ana (pessoa)",    regra: "O agente compartilha a tela, e a pessoa vê o indicador de compartilhamento.", fala: "Mostro sim. Compartilhando a tela agora." },
    { de: "ana",    para: "bruno",  falando: "Ana (pessoa)",     alvo: "Bruno (pessoa)",  regra: "Plano, decisões e tarefas ficam no quadro de trabalho ao vivo.", fala: "Perfeito. Bruno, registra essa decisão no quadro." }
  ];
  var DUR = 4600;

  var iFalando = document.getElementById("telFalando");
  var iAlvo = document.getElementById("telAlvo");
  var iRegra = document.getElementById("telRegra");
  var iFala = document.getElementById("telFala");
  function aplicarTexto(p) {
    if (iFalando) iFalando.textContent = p.falando;
    if (iAlvo) iAlvo.textContent = p.alvo;
    if (iRegra) iRegra.textContent = p.regra;
    if (iFala) iFala.textContent = "“" + p.fala + "”";
  }

  var passo = 0, inicioPasso = 0, ultimo = 0;

  function desenhar(agora) {
    var p = roteiro[passo];
    var prog = Math.min((agora - inicioPasso) / DUR, 1);
    corpos.forEach(function (c) {
      var q = pos(c);
      c.g.setAttribute("transform", "translate(" + q.x.toFixed(2) + " " + q.y.toFixed(2) + ")");
      var ativo = c.id === p.de || (c.id === p.para && prog > 0.72);
      c.halo.setAttribute("opacity", ativo ? (0.16 + 0.1 * Math.sin(agora / 180)).toFixed(3) : 0);
      c.txt.setAttribute("class", "no-nome" + (ativo ? " no-nome--ativo" : ""));
    });
    var a = pos(porId[p.de]), b = pos(porId[p.para]);
    var cx = (a.x + b.x) * 0.5 * 0.35, cy = (a.y + b.y) * 0.5 * 0.35;
    arco.setAttribute("d", "M" + a.x.toFixed(1) + " " + a.y.toFixed(1) + " Q" + cx.toFixed(1) + " " + cy.toFixed(1) + " " + b.x.toFixed(1) + " " + b.y.toFixed(1));
    var cor = porId[p.de].tipo === "agente" ? TURQ : AZUL;
    arco.setAttribute("stroke", cor);
    var vis = Math.max(0, Math.min(1, (prog - 0.28) / 0.44));
    arco.setAttribute("stroke-dashoffset", (1 - vis).toFixed(3));
    if (vis > 0 && vis < 1) {
      var L = arco.getTotalLength(), pt = arco.getPointAtLength(L * vis);
      pulso.setAttribute("cx", pt.x); pulso.setAttribute("cy", pt.y); pulso.setAttribute("fill", cor); pulso.setAttribute("opacity", 1);
    } else { pulso.setAttribute("opacity", 0); }
  }

  function quadro(agora) {
    var dt = Math.min((agora - ultimo) / 1000, 0.1);
    ultimo = agora;
    corpos.forEach(function (c) { c.ang += c.vel * dt; });
    if (agora - inicioPasso > DUR) { passo = (passo + 1) % roteiro.length; inicioPasso = agora; aplicarTexto(roteiro[passo]); }
    desenhar(agora);
    if (visivel && !document.hidden) raf = requestAnimationFrame(quadro); else raf = 0;
  }

  var raf = 0, visivel = true;
  function iniciar() { if (!raf && !reduzir) { ultimo = performance.now(); raf = requestAnimationFrame(quadro); } }

  aplicarTexto(roteiro[0]);
  inicioPasso = performance.now();
  if (reduzir) {
    inicioPasso = performance.now() - DUR * 0.85;
    desenhar(performance.now());
  } else {
    new IntersectionObserver(function (e) { visivel = e[0].isIntersecting; if (visivel) iniciar(); }).observe(svg);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) iniciar(); });
    iniciar();
  }
})();
