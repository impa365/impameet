/* IMPA Meet | demonstração interativa (SIMULAÇÃO).
 * Reproduz, passo a passo, comportamentos documentados em docs/agents.md.
 * Não chama IA, não chama servidor. Os diálogos e os valores de exemplo são fictícios. */
(function () {
  "use strict";
  var raiz = document.getElementById("demo");
  if (!raiz) return;

  var log = raiz.querySelector("[data-log]");
  var audit = raiz.querySelector("[data-audit]");
  var contador = raiz.querySelector("[data-passo]");
  var btnProx = raiz.querySelector("[data-proximo]");
  var btnTudo = raiz.querySelector("[data-tudo]");
  var btnReiniciar = raiz.querySelector("[data-reiniciar]");
  var abas = Array.prototype.slice.call(raiz.querySelectorAll("[role=tab]"));
  var titulo = raiz.querySelector("[data-titulo]");
  var reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* tipo: p = pessoa, a = agente, s = sistema. audit = linha de auditoria gerada neste passo. */
  var cenarios = {
    vez: {
      titulo: "Passar a vez entre agentes",
      resumo: "Ana chama um agente pelo nome. Ele responde e passa a vez para o outro agente da sala, que compartilha a tela.",
      passos: [
        { t: "p", q: "Ana", x: "Kaiser, pode resumir os números da semana?" },
        { t: "a", q: "Kaiser", x: "Resumo feito. Lia, você mostra o painel?" },
        { t: "a", q: "Lia", x: "Mostro sim. Compartilhando a tela agora." },
        { t: "s", q: "Sala", x: "A tela de Lia aparece com o indicador normal de compartilhamento." }
      ]
    },
    moderar: {
      titulo: "Moderação por voz, com confirmação",
      resumo: "Uma moderadora pede que a IA remova alguém. A IA só age depois do “sim” da mesma moderadora, e tudo vai para a auditoria.",
      passos: [
        { t: "p", q: "Ana (moderadora)", x: "Kaiser, remove o Bruno da sala." },
        { t: "a", q: "Kaiser", x: "Vou remover o Bruno. Ana, você confirma? Diga sim." },
        { t: "p", q: "Carla", x: "Sim." },
        { t: "s", q: "Regra", x: "O “sim” de outra pessoa não vale. Só o mesmo moderador que pediu pode confirmar, em até 90 segundos." },
        { t: "p", q: "Ana (moderadora)", x: "Sim." },
        { t: "a", q: "Kaiser", x: "Bruno removido.", audit: { acao: "remover participante", via: "ai", agente: "Kaiser", pediu: "Ana", regra: "moderador confirmou por voz" } }
      ]
    },
    ferramenta: {
      titulo: "Ferramenta externa (HTTP ou MCP)",
      resumo: "A IA usa uma ferramenta externa. Convidados são recusados e, para quem pode pedir, uma ação de escrita sempre pede confirmação.",
      passos: [
        { t: "p", q: "Visitante (convidado)", x: "Kaiser, cria um orçamento no CRM para a Acme." },
        { t: "a", q: "Kaiser", x: "Convidados não podem pedir esta ação.", audit: { evento: "agent.tool.denied", ferramenta: "crm_criar_orcamento", pediu: "convidado", motivo: "convidado nunca pode", risco: "escrita" } },
        { t: "p", q: "Ana (membro)", x: "Kaiser, cria um orçamento no CRM para a Acme." },
        { t: "a", q: "Kaiser", x: "Vou criar um orçamento para a Acme. Você confirma?" },
        { t: "p", q: "Ana (membro)", x: "Confirmo." },
        { t: "a", q: "Kaiser", x: "Orçamento criado.", audit: { evento: "agent.tool", ferramenta: "crm_criar_orcamento", pediu: "Ana", ok: true, http: 201, ms: 182 } },
        { t: "s", q: "Privacidade", x: "A auditoria registra a ferramenta, quem pediu, o resultado e o tempo. Argumentos e retorno não são gravados." }
      ]
    }
  };

  var atual = "vez", indice = 0, timer = null;

  var ICONE = {
    p: '<svg class="glifo-pessoa" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="currentColor"/></svg>',
    a: '<svg class="glifo-agente" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.8"/><line x1="5.4" y1="10.6" x2="10.6" y2="5.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    s: ""
  };
  var CLASSE = { p: "pessoa", a: "agente", s: "sistema" };

  function mm(n) { var s = n * 4 + 2; return "00:" + String(s).padStart(2, "0"); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function renderAudit(a) {
    return "{\n" + Object.keys(a).map(function (k) {
      var v = a[k];
      return "  " + k + ": " + (typeof v === "string" ? '"' + v + '"' : v);
    }).join(",\n") + "\n}";
  }

  function limpar() {
    log.innerHTML = '<li class="demo__vazio"><strong>' + esc(cenarios[atual].titulo) + "</strong>" + esc(cenarios[atual].resumo) + "</li>";
    audit.textContent = "// sem eventos ainda";
    indice = 0; atualizarEstado();
  }

  function atualizarEstado() {
    var total = cenarios[atual].passos.length;
    contador.textContent = "Passo " + indice + " de " + total;
    var fim = indice >= total;
    btnProx.disabled = fim; btnTudo.disabled = fim;
    btnProx.textContent = indice === 0 ? "Começar" : "Próximo passo";
  }

  function mostrar() {
    var c = cenarios[atual];
    if (indice >= c.passos.length) return false;
    var p = c.passos[indice];
    if (indice === 0) log.innerHTML = "";
    var li = document.createElement("li");
    li.className = "linha-fala linha-fala--" + CLASSE[p.t];
    li.innerHTML = "<time>" + mm(indice) + "</time><div><div class=\"linha-fala__quem\">" + ICONE[p.t] + esc(p.q) + "</div><p>" + esc(p.x) + "</p></div>";
    log.appendChild(li);
    li.scrollIntoView({ block: "nearest", behavior: reduzir ? "auto" : "smooth" });
    if (p.audit) {
      var antes = audit.textContent.indexOf("sem eventos") === 0 ? "" : audit.textContent + "\n";
      audit.textContent = antes + renderAudit(p.audit);
    }
    indice++;
    atualizarEstado();
    return true;
  }

  function parar() { if (timer) { clearTimeout(timer); timer = null; } }
  function tocar() {
    parar();
    (function passo() {
      if (!mostrar()) return;
      timer = setTimeout(passo, reduzir ? 400 : 1300);
    })();
  }

  function escolher(id, foco) {
    parar(); atual = id;
    abas.forEach(function (a) {
      var sel = a.getAttribute("data-cenario") === id;
      a.setAttribute("aria-selected", String(sel)); a.tabIndex = sel ? 0 : -1;
      if (sel && foco) a.focus();
    });
    titulo.textContent = cenarios[id].titulo;
    limpar();
  }

  abas.forEach(function (a, i) {
    a.addEventListener("click", function () { escolher(a.getAttribute("data-cenario"), false); });
    a.addEventListener("keydown", function (e) {
      var n = null;
      if (e.key === "ArrowRight") n = abas[(i + 1) % abas.length];
      if (e.key === "ArrowLeft") n = abas[(i - 1 + abas.length) % abas.length];
      if (n) { e.preventDefault(); escolher(n.getAttribute("data-cenario"), true); }
    });
  });
  btnProx.addEventListener("click", function () { parar(); mostrar(); });
  btnTudo.addEventListener("click", function () { if (indice >= cenarios[atual].passos.length) limpar(); tocar(); });
  btnReiniciar.addEventListener("click", function () { parar(); limpar(); });

  escolher("vez", false);
})();
