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
