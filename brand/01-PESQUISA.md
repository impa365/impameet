# 01. Relatório de pesquisa e referências

Data: 2026-12-11. Escopo: IMPA Meet (site Enterprise) e a base de identidade do Universo IMPA.

## 1. O produto (estudo do repositório)

Fontes lidas: `README.pt-BR.md`, `docs/agents.md`, `docs/security.md`, `docs/live-translation.md`,
`docs/audience.md`, `docs/api-v1.md`, `docs/release-1.11.0.md`, `deploy/stack.yml`,
`deploy/scripts/release.sh`, `NOTICE`, `LICENSE`, `.github/workflows/ci.yml`, as capturas em
`docs/assets/` e os pontos do código citados abaixo.

**O que o IMPA Meet é:** videoconferência self-hosted e white-label (Next.js + LiveKit + agentes
Python), com assistentes de IA de voz que participam da reunião, estúdio de transmissão estilo
StreamYard, gravação em nuvem, multi-organização e API/MCP.

### Afirmações do site e onde cada uma foi verificada

| Afirmação publicada | Verificação |
| --- | --- |
| Até 4 assistentes de IA por sala | `apps/platform/src/server/validation.ts:182` (`.max(4, 'Até 4 assistentes de IA por sala')`) |
| Agente passa a vez e responde pelo nome | `README.pt-BR.md` (Assistentes de IA) e `admin.ts:416` |
| Moderação pela IA exige confirmação por voz do mesmo moderador em até 90 s | `docs/agents.md` (Moderação) |
| Limite de 10 ações a cada 10 min por agente e sala; tudo vai para a auditoria com `via: ai` | `docs/agents.md` |
| Ferramentas externas HTTP e MCP remoto, com proteção SSRF e confirmação por voz em escrita | `docs/agents.md` (Ferramentas externas) |
| Tradução ao vivo: legendas e dublagem (Fish Audio, Google Cloud, Azure) | `docs/live-translation.md`, `release-1.11.0.md` |
| Níveis de participação: plateia, membro, apresentador, produção; Q&A | `docs/audience.md` |
| Estúdio: mesa de áudio, intercom, playlist, 9:16 (720×1280), até 5 destinos | `release-1.11.0.md`, `README.pt-BR.md` |
| Gravação 16:9 e 9:16 ao mesmo tempo **não** está disponível | `release-1.11.0.md` (Limite conhecido) |
| Gravação em S3/R2/Wasabi/B2/MinIO ou Google Drive | `README.pt-BR.md` (Gravações na nuvem) |
| White-label, multi-organização, domínio próprio com HTTPS automático | `README.pt-BR.md`; labels Traefik em `deploy/stack.yml:78-80` |
| API REST `/api/v1`, MCP em `POST /api/mcp`, OpenAPI 3.1, `llms.txt` | `docs/api-v1.md`; rotas em `apps/platform/src/app/` |
| Ferramentas MCP: `list_orgs`, `list_rooms`, `create_room`, `list_meetings`, `schedule_meeting`, `list_agents`, `create_agent`, `list_knowledge_bases`, `create_knowledge_base` | `docs/api-v1.md` |
| Docker Swarm + Portainer | `deploy/stack.yml:1`, `README` (Instalação) |
| Segredos como Docker Swarm secrets | `deploy/stack.yml` (`secrets:`) |
| Containers somente leitura e sem capabilities | `deploy/stack.yml` (`read_only: true`, `cap_drop: [ALL]`) |
| Redes overlay criptografadas | `deploy/stack.yml:330-340` (`encrypted: "true"`) |
| Chaves de provedores com AES-256-GCM | `docs/security.md`, `docs/agents.md` |
| TLS 1.3 híbrido pós-quântico no edge (X25519MLKEM768) com Traefik ≥ 3.6.1 | `docs/security.md` (Edge) |
| Backups cifrados com GPG AES-256, retenção padrão de 14 dias | `docs/security.md` |
| 2FA com TOTP, passkey e código por e-mail | `docs/security.md`, `apps/platform/src/server/auth/mfa.ts` |
| Varredura Trivy a cada release | `deploy/scripts/release.sh:15,70-71` |
| Licença Apache 2.0, com NOTICE de atribuição obrigatória | `LICENSE`, `NOTICE` |
| Interface em PT, EN e ES | `apps/platform/src/i18n/config.ts` |

### O que **não** existe e portanto o site não promete

- **SSO corporativo (SAML/OIDC/LDAP):** nenhuma ocorrência em `apps/platform`. O login é e-mail e senha com 2FA.
- **Certificações** (SOC 2, ISO 27001, LGPD certificada): nenhuma evidência no repositório.
- **Clientes, depoimentos, avaliações e estatísticas de uso:** não há dados no repositório.
- **Pós-quântico "em tudo":** só a troca de chaves do TLS no edge. O próprio `security.md` lista o que ainda é clássico.
- **SLA, preços e planos de serviço:** não definidos.

Esses limites aparecem **no próprio site** (seção "Limites conhecidos"). Para compradores
enterprise, a honestidade documentada é um argumento de venda.

## 2. As quatro referências do briefing

| Referência | O que estudar | O que não copiar |
| --- | --- | --- |
| **MausBot** (mausbot.com) | Hero que mostra o produto como conversa; "como funciona" em 4 passos curtos; separação nítida entre app gratuito e plano Cloud; rodapé com comunidade e contagem real de membros; blocos de segurança local-first ("nada sai a menos que você envie") | Excesso de blocos ilustrativos com dados fictícios; paleta de mascote |
| **OpenCode** (opencode.ai) | Autoridade pelo número real (estrelas, contribuidores); instalação em uma linha na dobra; lista de "produtos" por superfície (desktop, terminal, mobile, SDK) | Minimalismo extremo que dilui identidade |
| **Hermes Agent** (hermesagent.com) | Seleção de superfície ("Web, Desktop, CLI") com comando real; tabela de planos limpa; FAQ objetivo | Dependência de imagens de marketing |
| **Evolution Foundation** (evolutionfoundation.com.br) | Estrutura de dor, solução e como funciona; comunidade como ativo; planos com "o que está incluído" explícito | Métricas e comparativos de custo sem fonte; tom de promessa |

## 3. Sites da própria IMPA 365

| Site | Identidade observada | Decisão |
| --- | --- | --- |
| impa365.com | **Símbolo ≠ (três traços: uma diagonal cruzando duas horizontais)**, ciano `#06B6D4`, azul `#4DA3FF`, fundo `#0A0F1A`, Orbitron (títulos) + Space Grotesk (texto), grade técnica ciano sutil, cartões com fundo translúcido | Herdar símbolo, ciano, azul e as duas famílias. Abandonar o gradiente ciano-roxo, os blocos de métrica e os cartões translúcidos idênticos |
| chatflow.impa365.com | Plus Jakarta Sans, tema claro, emojis como ícones, planos em 4 colunas | Não usar emoji como ícone; manter a clareza dos planos |
| Sites temáticos da IMPA 365 (programas e iniciativas) | Linguagem de "nave": data estelar, diário de bordo, missões, tripulação. Narrativa espacial **integrada ao conteúdo**, não decorativa | Confirma que "espacial" funciona como **vocabulário e estrutura**, não como estrelas |

Nenhum número, depoimento ou métrica de outros sites foi reaproveitado: o IMPA Meet só publica o que consegue
rastrear até o próprio código ou documentação.

## 4. Referências externas de produto Enterprise e open source

Pesquisa em análises de 2026 (Linear, Vercel, Supabase, Resend, Stripe, ElevenLabs, PostHog, Raycast).
Lições aplicadas:

1. **Produto como herói** (Linear): a melhor ilustração é a interface real. Por isso o site usa capturas reais e
   um instrumento interativo próprio, e **rotula** tudo que é simulação.
2. **Código real na dobra para público técnico** (Stripe, Resend): o bloco de instalação e as rotas da API são reais.
3. **Open source como prova** (Supabase): a licença, o GitHub e o Docker Hub ocupam o lugar do "mural de logos".
4. **Duas portas, duas jornadas** (Vercel): quem instala sozinho e quem contrata têm CTAs separados desde o hero.
5. **Bento sem excesso:** grades assimétricas só onde a informação tem tamanhos diferentes.
6. **Deeptech vence mostrando a máquina** (Awwwards 2026, categoria deeptech): "mostre o hardware em vez de descrevê-lo".
   Daí o instrumento orbital e o diagrama de arquitetura.

## 5. Design systems públicos consultados

| Sistema | Licença | Aprendizado |
| --- | --- | --- |
| IBM Carbon | Apache-2.0 | Arquitetura de tokens por camadas, WCAG AA documentado por cor, IBM Plex aberto |
| GitHub Primer | MIT | Tokens como JSON + CSS variables; guia de tokens escrito para agentes de IA |
| Google Material 3 | Apache-2.0 | Papéis semânticos de cor |
| AWS Cloudscape / Adobe Spectrum | Apache-2.0 | Densidade para produtos enterprise |
| **W3C Design Tokens (DTCG 2025.10)** | CG Report estável | Formato de arquivo adotado em `brand/tokens/impa.tokens.json` |

Decisão: tokens em DTCG, gerados para CSS por script próprio de ~80 linhas (sem Style Dictionary), porque o
conjunto é pequeno e o objetivo é zero dependência. Se o sistema crescer para iOS/Android, migrar para
Style Dictionary ou Terrazzo é direto, porque o formato é o mesmo.

## 6. Movimento e criação visual

| Opção | Custo | Decisão |
| --- | --- | --- |
| CSS scroll-driven animations (`animation-timeline`) | 0 kB | **Usado**, com `@supports` e fallback estático (Chrome/Edge 115+, Safari 26+) |
| CSS transitions/keyframes + SVG + `requestAnimationFrame` | 0 kB | **Usado** no instrumento orbital |
| GSAP (gratuito desde 2025) + ScrollTrigger | ~39 kB | **Não usado**: nada no site exige timeline com pin/scrub complexo |
| Lenis (scroll suave) | ~3 kB | **Não usado**: scroll sequestrado piora acessibilidade |
| Three.js / WebGL | >150 kB | **Não usado**: o conceito é instrumento técnico, não cena 3D |

## 7. Vídeos e demonstrações

Pesquisa por conteúdo recente de web design e creative development (casos Awwwards 2026, análises de
estudos deeptech). Conclusão prática, sem depender de transcrições de terceiros: os critérios de avaliação
são **conteúdo, usabilidade, criatividade e design**, e os casos premiados recentes de infraestrutura/IA
vencem por **clareza do conceito e desempenho**, não por efeitos. Nenhum trecho de código ou vídeo de terceiros
foi copiado.

## 8. Limites desta pesquisa

- Não foi possível assistir a vídeos do YouTube nesta sessão; usei descrições e transcrições indexadas.
- Não executei Lighthouse (não há Node nesta máquina). O desempenho foi medido com Playwright (ver `05-VALIDACAO.md`).
- Não consegui testar os links de WhatsApp com número real: **o número comercial ainda não foi definido**.
