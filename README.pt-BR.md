<div align="center">

# IMPA Meet

**Videoconferência white-label com assistentes de IA que falam, ouvem e apresentam.**
Open source, auto-hospedada e pronta para Docker Swarm e Portainer.

[![Licença Apache 2.0](https://img.shields.io/badge/licen%C3%A7a-Apache%202.0-1a73e8)](LICENSE)
[![Docker Hub](https://img.shields.io/docker/v/impa365/impameet-platform?sort=semver&label=Docker%20Hub&logo=docker&logoColor=white)](https://hub.docker.com/r/impa365/impameet-platform)
[![Pulls](https://img.shields.io/docker/pulls/impa365/impameet-platform?logo=docker&logoColor=white)](https://hub.docker.com/r/impa365/impameet-platform)
![LiveKit](https://img.shields.io/badge/WebRTC-LiveKit-ff6352)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs)
![Python](https://img.shields.io/badge/Python-3.12-3776ab?logo=python&logoColor=white)
![Idiomas](https://img.shields.io/badge/idiomas-PT%20%7C%20EN%20%7C%20ES-34a853)

🌐 [English](README.md) · **Português (Brasil)** · [Español](README.es.md)

[Recursos](#recursos) ·
[Instalação](#instalação-em-10-minutos) ·
[Arquitetura](#arquitetura) ·
[Desenvolvimento](#desenvolvimento) ·
[Comunidade](#comunidade) ·
[Apoie o projeto](#apoie-o-projeto)

<img src="docs/assets/room.png" alt="Sala de reunião do IMPA Meet no estilo Google Meet" width="900">

</div>

---

O **IMPA Meet** é uma plataforma completa de reuniões por vídeo que você instala no seu
próprio servidor e entrega com a sua marca. A diferença está nos **assistentes de IA de voz**:
eles entram na reunião como participantes, respondem pelo nome, falam no idioma de quem
perguntou, passam a vez uns para os outros e até compartilham a tela para apresentar páginas.

Criado e mantido pela **[Impa 365](https://impa365.com)**: automação inteligente com IA para
empresas.

## Recursos

### Reuniões
- Interface no estilo **Google Meet**: grade e destaque, quem está falando, barra de controles
  e painéis laterais.
- Tela de entrada com teste de câmera e microfone, **desfoque e fundos virtuais** e
  compartilhamento de tela.
- **Filtro de ruído avançado no microfone** (opcional, no menu do microfone): tira tosse,
  teclado e trânsito no navegador de quem fala, com um modelo servido pela própria plataforma.
- Chat, reações, levantar a mão, **legendas ao vivo** e **transcrição automática da reunião**
  (ligada na config da sala; o botão na call só mostra ou oculta as legendas).
- **Gravação** em MP4 (LiveKit Egress), **quadro branco** colaborativo (Excalidraw),
  **enquetes** e **salas paralelas** (breakout rooms).
- **Moderação**: o organizador promove moderadores durante a reunião (silenciar, remover,
  controles da reunião).
- Agendamento com convite por e-mail, arquivo de calendário (`.ics`) e **Google Agenda**: cada
  pessoa conecta a própria agenda, a reunião entra lá com o link e o Google convida os
  convidados.
- **Celular e PWA**: layout próprio para telefone, câmera frontal/traseira, seleção de
  microfone/alto-falante e instalação com a marca da organização (veja
  [`docs/mobile.md`](docs/mobile.md)).

### Estúdio e transmissões ao vivo
- **Estúdio no estilo StreamYard**: palco e bastidores, levar e tirar pessoas do palco, layouts
  (uma pessoa, grade, destaque, tela + pessoas, tela cheia), tela compartilhada no palco, nomes,
  **banners** (faixa ou letreiro) e a sua marca (cores e logo).
- **Mesa de áudio e intercom**: faders, medidores em dBFS, mute de programa, retorno de
  convidados e um canal de intercom separado que não entra no ar.
- **Mídia e playlist**: envie vídeos MP4/WebM (até 200 MB), toque com áudio, arraste para montar
  a fila e deixe o próximo entrar sozinho — inclusive com a aba do produtor fechada.
- **Tally, guias e 9:16**: indicadores de no ar, áreas seguras e saída vertical 720×1280 para
  Reels, TikTok e Shorts.
- **Transmissão ao vivo** para o **YouTube** (conectando a conta: a live é criada sozinha, sem
  copiar chave) e para **qualquer servidor RTMP** (Facebook, Instagram, Twitch, LinkedIn...),
  com **até 5 destinos ao mesmo tempo**.
- A gravação e a live de um estúdio saem exatamente como o palco aparece.

### Gravações na nuvem
- As gravações vão sozinhas para um **S3 ou compatível** (Amazon S3, Cloudflare R2, Wasabi,
  Backblaze B2, MinIO) ou para uma pasta do **Google Drive**, com ou sem cópia no servidor.

### Assistentes de IA
- Até **4 assistentes por sala**, cada um com a sua persona, base de conhecimento e voz.
  Com mais de um na sala, cada assistente responde quando chamam o nome dele e passa a vez
  para o próximo.
- **Qualquer LLM compatível com a API da OpenAI** (OpenAI, DeepSeek, OpenRouter, Groq,
  modelos locais...) e, para ouvir e falar, **Fish Audio**, **Deepgram** ou **ElevenLabs**, todos em tempo
  real por WebSocket. Voz e transcrição são escolhidas separadamente: dá para combinar, por
  exemplo Deepgram ouvindo e ElevenLabs falando.
- **Uma voz por idioma**: o assistente responde em português, inglês ou espanhol, conforme quem
  falou.
- Ouve todos ou só quem o chamar, fica em silêncio quando pedem e **compartilha a tela** com
  um navegador próprio, com cursor animado.
- **Trabalha na reunião**: responde também no chat, monta um **quadro de trabalho ao vivo**
  (plano, decisões, tarefas e notas) que todos veem, e no fim entrega **ata** com resumo,
  próximos passos e a opção de **perguntar sobre a reunião** no painel.
- Sem provedor, modelo ou voz padrão no servidor: tudo é escolhido no painel, e as chaves
  ficam criptografadas.

### Controle de acesso
- Sala **aberta**, **confiável** ou **restrita**, com lista de convidados.
- **Sala de espera**: o moderador aprova quem pede para entrar.
- Senha opcional, convidados sem conta e permissões por sala (quem desenha no quadro e quem
  cria enquetes).
- **Níveis de participação**: a plateia assiste, lê e envia perguntas; membros conversam no chat;
  apresentadores abrem microfone e câmera; a produção modera, promove e responde. Há um preset de
  **aula pública**.

### Plataforma SaaS white-label
- **Várias organizações** na mesma instalação, cada uma com marca, cores, logo e idioma padrão.
- **Domínio próprio por organização**, com certificado HTTPS automático (Traefik + Let's
  Encrypt).
- Painel de **administração** (usuários, agentes, integrações, salas ao vivo, armazenamento,
  transmissões, segurança, auditoria) e área da **plataforma** para o super admin (visão geral,
  organizações com plano e limites, e-mail e Google).
- Assistente guiado para criar salas (reunião ou estúdio).
- Interface em **português, inglês e espanhol**, com tema claro e escuro.

### API e integrações
- **API REST pública** em `/api/v1` para salas, reuniões, agentes e bases de conhecimento.
- **MCP** em `/api/mcp` (Streamable HTTP), com as mesmas chaves e permissões da API.
- **Chaves pessoais** `impa_…`: a chave segue a pessoa e funciona em todas as organizações
  dela, com `X-Impa-Org` e escopos que só restringem o papel.
- **OpenAPI 3.1**, playground Scalar e documentação em `/developers`; `llms.txt` e
  `llms-full.txt` para agentes de IA.

### Acessibilidade
- Leitores de tela (NVDA, JAWS, VoiceOver, TalkBack), atalhos de teclado e avisos sonoros.
- **Entrada assistida por voz**: a plataforma pergunta o nome, confirma com sim ou não, informa
  o microfone e a câmera e só entra depois de uma confirmação final.
- **Assistente de voz local** ("Star", com nome configurável): liga e desliga microfone e câmera
  por comandos simples, com regras fixas e sem IA, e nunca grava o áudio.

### Segurança
- Segredos como **Docker Swarm secrets**: nunca em arquivo, variável de ambiente ou log.
- Chaves dos provedores, de armazenamento e de transmissão, e acessos ao Google, salvos no banco
  com **AES-256-GCM**; nunca voltam para a tela.
- Integrações com o Google por OAuth com PKCE, pedindo só a permissão necessária para cada uso.
- Verificação em duas etapas (aplicativo autenticador, e-mail e passkeys).
- Redes overlay criptografadas e isoladas por função.
- Containers somente leitura e sem capabilities.
- Imagens testadas e varridas (Trivy) a cada versão.

## Telas

<table>
  <tr>
    <td><img src="docs/assets/rooms.png" alt="Lista de salas"></td>
    <td><img src="docs/assets/wizard.png" alt="Assistente guiado de criação de sala"></td>
  </tr>
  <tr>
    <td align="center">Salas da organização</td>
    <td align="center">Criação de sala guiada</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/assets/agents.png" alt="Configuração de um agente de IA"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">Agente de IA: LLM, transcrição e uma voz por idioma (tema escuro)</td>
  </tr>
</table>

## Instalação em 10 minutos

### Requisitos
- Servidor Linux com **Docker Swarm** (4 vCPU e 8 GB de RAM para começar; gravação, lives e
  compartilhamento de tela pela IA pedem mais).
- **Traefik** com Let's Encrypt numa rede overlay externa, como na maioria das instalações
  com Portainer.
- Dois registros DNS apontando para o servidor, por exemplo `meet.seudominio.com` e
  `livekit.seudominio.com`.
- Portas liberadas no firewall: `80` e `443` (Traefik), `7881/tcp` e `7882/udp` (áudio e
  vídeo).

### 1. Crie os segredos

No nó manager do Swarm:

```bash
git clone https://github.com/impa365/impameet.git && cd impameet
bash deploy/scripts/prepare.sh
```

O script gera as chaves do LiveKit, a senha do banco, a chave de criptografia e os tokens
internos direto no Swarm. Nenhum valor aparece na tela. Ele pode ser rodado de novo sem
risco.

### 2. Suba a stack

**Pelo Portainer:** *Stacks → Add stack → Repository*

| Campo | Valor |
|---|---|
| Repository URL | `https://github.com/impa365/impameet` |
| Compose path | `deploy/stack.yml` |
| Environment variables | `PLATFORM_HOST`, `LIVEKIT_HOST` e `SERVER_PUBLIC_IP` (veja [`deploy/.env.example`](deploy/.env.example)) |

Dê à stack o nome **`impameet`**.

**Pela linha de comando:**

```bash
cp deploy/.env.example deploy/.env   # preencha os três campos obrigatórios
bash deploy/scripts/deploy.sh
```

### 3. Comece a usar

1. Abra `https://PLATFORM_HOST` e **crie a sua conta**: ela cria a organização e o primeiro
   administrador.
2. Em **Admin → Integrações**, cadastre o seu LLM (URL e chave compatíveis com OpenAI) e a sua
   chave do **Fish Audio**, do **Deepgram** ou do **ElevenLabs** (pode cadastrar mais de um).
3. Em **Admin → Agentes de IA**, escolha o modelo, a transcrição e pelo menos uma voz.
4. Clique em **Nova sala** e marque os assistentes que vão participar.

O guia completo cobre domínios próprios, e-mail, Google (Drive, YouTube e Agenda), atualização,
backup e solução de problemas:
**[docs/deploy.md](docs/deploy.md)**.

## Arquitetura

```mermaid
flowchart LR
    browser([Navegador]) -- HTTPS --> traefik[Traefik]
    browser -- "WebRTC 7881/tcp 7882/udp" --> livekit
    traefik --> platform["platform<br/>Next.js: salas, admin, API"]
    traefik -- WSS --> livekit["livekit<br/>servidor de mídia"]
    platform --> postgres[(PostgreSQL)]
    platform -- RAG --> qdrant[(Qdrant)]
    platform -- API --> livekit
    agent["agent<br/>assistentes de IA (Python)"] -- WebRTC --> livekit
    agent -- perfis --> platform
    agent -. "STT e TTS" .-> speech([Fish Audio / Deepgram / ElevenLabs])
    agent -. chat .-> llm([LLM compatível com OpenAI])
    agent --> screen["screen<br/>navegador da IA"]
    screen -- compartilhamento de tela --> livekit
    livekit --- redis[(Redis)] --- egress["egress<br/>gravação MP4 e lives RTMP"]
    platform -. "Drive, YouTube, Agenda" .-> google([Google])
    platform -. gravações .-> s3([S3 compatível])
```

| Serviço | Pasta | Tecnologia |
|---|---|---|
| `platform` | [`apps/platform`](apps/platform) | Next.js 15, React 18, LiveKit Components, PostgreSQL |
| `agent` | [`apps/agent`](apps/agent) | Python 3.12, LiveKit Agents, Fish Audio / Deepgram / ElevenLabs, LLM compatível com OpenAI |
| `screen` | [`apps/screen`](apps/screen) | Python 3.12, Playwright (Chromium headless), LiveKit RTC |
| `qdrant` | [`deploy/stack.yml`](deploy/stack.yml) | Qdrant, vetores das bases de conhecimento (RAG) |
| `livekit`, `egress`, `redis`, `postgres` | [`deploy/stack.yml`](deploy/stack.yml) | Imagens oficiais, versões fixadas |

As imagens prontas ficam no **Docker Hub**:
[`impa365/impameet-platform`](https://hub.docker.com/r/impa365/impameet-platform),
[`impa365/impameet-agent`](https://hub.docker.com/r/impa365/impameet-agent) e
[`impa365/impameet-screen`](https://hub.docker.com/r/impa365/impameet-screen). Cada versão é publicada com o
número dela (por exemplo `1.0.0`) e como `latest`.

## Desenvolvimento

```bash
# Plataforma (Node 22)
cd apps/platform
npm ci
npm run dev                 # http://localhost:3000
npm run lint && npm run typecheck && npm test
npm run test:integration    # precisa de TEST_DATABASE_URL (PostgreSQL)

# Agente e serviço de tela (Python 3.12 + uv)
cd apps/agent               # ou apps/screen
uv sync
uv run pytest               # cobertura mínima de 90%
uv run ruff check src tests && uv run mypy && uv run bandit -q -r src
```

Cada `Dockerfile` tem um estágio `test` que roda a bateria completa dentro da imagem:
`docker build --target test apps/<app>`.

A API pública e o MCP estão documentados em [docs/api-v1.md](docs/api-v1.md). Com a stack no
ar, a referência viva fica em `/developers` e a especificação em `/openapi.json`.

Para publicar uma versão no Docker Hub (com o Docker Desktop logado na conta), rode
`bash deploy/scripts/release.sh 1.2.0`. O script testa, varre e só publica se tudo passar.

Para contribuir, veja o [CONTRIBUTING.md](CONTRIBUTING.md). Para relatar uma falha de
segurança, siga o [SECURITY.md](SECURITY.md); nunca use uma issue pública.

## Licença e créditos

Distribuído sob a **[Licença Apache 2.0](LICENSE)**. Você pode usar, modificar, distribuir e
até vender, **desde que mantenha os créditos**: toda cópia ou versão modificada precisa
incluir o arquivo [`NOTICE`](NOTICE), que credita a **Impa 365** como criadora do projeto,
além dos avisos de copyright do código.

Os nomes "Impa 365", "IMPA365" e "IMPA Meet" e os seus logos não fazem parte da licença: um
produto derivado precisa ter outro nome.

## Comunidade

Tire dúvidas, acompanhe novidades e troque ideia com outras pessoas que usam o IMPA Meet no
**[grupo do WhatsApp](https://chat.whatsapp.com/JflFODljPTN8FQYfknnEgM)**.

## Idiomas

Este README está disponível em **português**, [inglês](README.md) e [espanhol](README.es.md).
A interface do produto fala PT, EN e ES; a documentação técnica em [`docs/`](docs/) está em
português. Contribuições de tradução são bem-vindas.

## Apoie o projeto

O IMPA Meet é gratuito e aberto. Se ele foi útil para você ou para a sua empresa, considere
apoiar o desenvolvimento com um Pix de qualquer valor. 💙

<table>
  <tr>
    <td align="center" width="240">
      <img src="docs/assets/pix-qrcode-09824496580.png" alt="QR code Pix para doação" width="200"><br>
      <sub>Aponte a câmera do app do seu banco</sub>
    </td>
    <td>
      <strong>Chave Pix:</strong> <code>09824496580</code><br><br>
      <strong>Pix copia e cola:</strong>
      <pre>00020126330014br.gov.bcb.pix0111098244965805204000053039865802BR5909IMPA MEET6006BRASIL62070503***63042C2B</pre>
      Em seguida, é só digitar o valor no app do banco.
    </td>
  </tr>
</table>

<details>
<summary>Outra opção: Pix por e-mail (<code>pix1@impa365.com</code>)</summary>

<table>
  <tr>
    <td align="center" width="240">
      <img src="docs/assets/pix-qrcode.png" alt="QR code Pix da chave de e-mail" width="160"><br>
      <sub>Chave antiga, mantida como alternativa</sub>
    </td>
    <td>
      <strong>Chave Pix (e-mail):</strong> <code>pix1@impa365.com</code><br><br>
      <strong>Pix copia e cola:</strong>
      <pre>00020126380014br.gov.bcb.pix0116pix1@impa365.com5204000053039865802BR5908IMPA 3656006BRASIL62120508IMPAMEET63043764</pre>
    </td>
  </tr>
</table>

</details>

Também ajuda muito dar uma ⭐ no repositório e compartilhar com quem precisa.

---

<div align="center">

Feito com dedicação pela **[Impa 365](https://impa365.com)**
Automação inteligente com IA para empresas · [contato@impa365.com](mailto:contato@impa365.com)

</div>
