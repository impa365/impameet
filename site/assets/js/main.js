/* IMPA Meet | comportamento geral: menu, contato comercial, cópia de comandos, abas. */
(function () {
  "use strict";
  var cfg = window.IMPA_CONFIG || {};
  var numero = String(cfg.whatsappComercial || "").replace(/\D/g, "");
  var temWhats = /^\d{10,15}$/.test(numero);

  /* Contato comercial: WhatsApp quando configurado; senão e-mail (já está no href do HTML). */
  document.querySelectorAll("[data-contato]").forEach(function (el) {
    var msg = el.getAttribute("data-contato") || "";
    if (temWhats) {
      el.href = "https://wa.me/" + numero + "?text=" + encodeURIComponent(msg);
      el.target = "_blank";
      el.rel = "noopener noreferrer";
      el.classList.remove("btn--email");
      el.classList.add("btn--whats");
      // SVG não tem a propriedade .hidden (só HTMLElement): usar o atributo.
      el.querySelectorAll("[data-icone=mail]").forEach(function (i) { i.setAttribute("hidden", ""); });
      el.querySelectorAll("[data-icone=whats]").forEach(function (i) { i.removeAttribute("hidden"); });
    }
  });
  document.querySelectorAll("[data-so-whats]").forEach(function (el) { el.hidden = !temWhats; });
  document.querySelectorAll("[data-so-email]").forEach(function (el) { el.hidden = temWhats; });
  var flut = document.getElementById("flutuante");
  if (flut) flut.hidden = !temWhats;

  /* Menu móvel */
  var btn = document.getElementById("menuBtn");
  var nav = document.getElementById("nav");
  if (btn && nav) {
    btn.addEventListener("click", function () {
      var aberto = nav.classList.toggle("aberto");
      btn.setAttribute("aria-expanded", String(aberto));
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) { nav.classList.remove("aberto"); btn.setAttribute("aria-expanded", "false"); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("aberto")) { nav.classList.remove("aberto"); btn.setAttribute("aria-expanded", "false"); btn.focus(); }
    });
  }

  /* Copiar comandos */
  document.querySelectorAll("[data-copiar]").forEach(function (b) {
    b.addEventListener("click", function () {
      var alvo = document.querySelector(b.getAttribute("data-copiar"));
      if (!alvo) return;
      var texto = alvo.innerText;
      var fim = function (ok) {
        var antigo = b.textContent;
        b.textContent = ok ? "Copiado" : "Selecione e copie";
        setTimeout(function () { b.textContent = antigo; }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto).then(function () { fim(true); }, function () { fim(false); });
      } else { fim(false); }
    });
  });

  /* Data estelar: ano + dia do ano (como nos sites da IMPA) */
  var de = document.getElementById("dataEstelar");
  if (de) {
    var hoje = new Date(), ini = new Date(hoje.getFullYear(), 0, 0);
    de.textContent = hoje.getFullYear() + "." + String(Math.floor((hoje - ini) / 864e5)).padStart(3, "0");
  }

  /* Cabeçalho ganha vidro ao rolar */
  var topo = document.getElementById("topo");
  function marcarTopo() { if (topo) topo.classList.toggle("rolou", window.scrollY > 40); }
  window.addEventListener("scroll", marcarTopo, { passive: true });
  marcarTopo();

  /* Revelação das seções */
  var revelar = document.querySelectorAll(".revelar");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("visivel"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    revelar.forEach(function (el) { io.observe(el); });
  } else {
    revelar.forEach(function (el) { el.classList.add("visivel"); });
  }

  /* Diário de bordo do herói: acompanha a passagem de vez da cena 3D */
  var SVG = { pessoa: '<svg class="glifo glifo--pessoa" aria-hidden="true"><use href="#i-pessoa"/></svg>', agente: '<svg class="glifo glifo--agente" aria-hidden="true"><use href="#i-agente"/></svg>' };
  var tDe = document.getElementById("turnoDe"), tPara = document.getElementById("turnoPara");
  var tFala = document.getElementById("turnoFala"), tRegra = document.getElementById("turnoRegra");
  window.addEventListener("impa:turno", function (e) {
    var d = e.detail; if (!d || !tDe) return;
    tDe.innerHTML = SVG[d.tipoDe] + d.falando;
    tPara.innerHTML = SVG[d.tipoAlvo] + d.alvo;
    tFala.textContent = "“" + d.fala + "”";
    tRegra.textContent = d.regra;
  });

  /* Abas dos exemplos de código (padrão WAI-ARIA tabs, com setas) */
  document.querySelectorAll("[data-abas]").forEach(function (grupo) {
    var abas = Array.prototype.slice.call(grupo.querySelectorAll("[role=tab]"));
    function ativar(aba, foco) {
      abas.forEach(function (a) {
        var sel = a === aba;
        a.setAttribute("aria-selected", String(sel));
        a.tabIndex = sel ? 0 : -1;
        var p = document.getElementById(a.getAttribute("aria-controls"));
        if (p) p.hidden = !sel;
      });
      if (foco) aba.focus();
    }
    abas.forEach(function (a, i) {
      a.addEventListener("click", function () { ativar(a, false); });
      a.addEventListener("keydown", function (e) {
        var n = null;
        if (e.key === "ArrowRight") n = abas[(i + 1) % abas.length];
        if (e.key === "ArrowLeft") n = abas[(i - 1 + abas.length) % abas.length];
        if (e.key === "Home") n = abas[0];
        if (e.key === "End") n = abas[abas.length - 1];
        if (n) { e.preventDefault(); ativar(n, true); }
      });
    });
  });
})();
