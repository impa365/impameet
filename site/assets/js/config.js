/*
 * IMPA Meet | configuração do site.
 *
 * ⚠️  PENDENTE: número comercial de WhatsApp da IMPA 365.
 *
 * Enquanto `whatsappComercial` estiver vazio, TODOS os botões de contato comercial
 * usam e-mail (mailto:) com a mensagem já preenchida. Nada é inventado.
 *
 * Para ativar o WhatsApp comercial:
 *   1. Preencha `whatsappComercial` só com dígitos: DDI + DDD + número, sem espaços,
 *      sinais ou parênteses. Formato: 55 + DDD (2 dígitos) + número (8 ou 9 dígitos).
 *   2. Publique o site de novo. Os botões passam a abrir wa.me com a mensagem
 *      pré-preenchida de cada serviço, e o botão flutuante aparece.
 *
 * O grupo da comunidade é OUTRO canal (aberto, de dúvidas entre usuários) e nunca
 * é usado como atendimento comercial.
 */
window.IMPA_CONFIG = {
  whatsappComercial: "",
  email: "contato@impa365.com",
  grupoComunidade: "https://chat.whatsapp.com/JflFODljPTN8FQYfknnEgM",
  github: "https://github.com/impa365/impameet",
  dockerHub: "https://hub.docker.com/r/impa365/impameet-platform"
};
