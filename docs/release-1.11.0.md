## IMPA Meet 1.11.0 — Estúdio completo, tradução ao vivo e mobile

Imagens: `impa365/impameet-{platform,agent,screen}` nas tags `1.11.0` e `latest`.

Esta versão junta a linha 1.10 (API pública, MCP e docs Developers) com a linha 1.11: o Estúdio
com mesa de áudio, intercom, mídia e playlist, a saída 9:16, a tradução ao vivo e o layout
mobile/PWA.

### Estúdio

- **Mesa de áudio** com medidores em dBFS, faders, mute de programa, retorno de convidados e
  ganho real do microfone local.
- **Intercom** em uma sala LiveKit separada, com token curto só de microfone: não entra no
  programa nem na gravação.
- **Tally, guias de área segura e PIP**, com posição e tamanho do quadro de pessoas.
- **Saída 9:16** em 720×1280 para Reels, TikTok e Shorts, além do 16:9.
- **Biblioteca de mídia**: upload de MP4/WebM até 200 MB, playout com áudio, fila arrastável,
  avanço automático no navegador e fallback no servidor mesmo com a aba do produtor fechada.
  Arquivos sem uso em nenhuma cena expiram em 30 dias.
- **Cenas e direção**: Programa/Montagem, transições, banners, GC de jornal, modo mesa e Auto,
  view dedicada do convidado e sala de pré-entrada com prévia.

### Tradução e acessibilidade

- **Legendas traduzidas e dublagem por idioma** com Fish Audio, Google Cloud ou Azure.
- Catálogo de vozes, uma voz por idioma e teste do provedor cobrindo tradução e síntese.
- **Transcrição automática** da reunião sem precisar de um agente na sala.
- Histórico de reuniões com sessões, chat salvo e ata.

### Reuniões e plataforma

- **Níveis de participação**: plateia, membro, apresentador e produção, com perguntas da plateia.
- Imagens no chat, mensagens privadas, exclusão de mensagens, bloqueio de microfone e trava da
  sala para novas entradas.
- **Mobile/PWA** com layout próprio, câmera frontal/traseira, seleção de dispositivos e
  instalação com a marca da organização.
- **API pública** `/api/v1`, **MCP** em `/api/mcp`, chaves pessoais `impa_…` e docs em
  `/developers` com OpenAPI 3.1, `llms.txt` e playground Scalar (linha 1.10).

### Migrations

A 1.11.0 aplica as migrations `0035` a `0049` na subida do container. Antes de atualizar uma
instalação que ainda está na 1.9.3, faça backup do Postgres e do volume de segredos do Swarm
(`/var/lib/docker/swarm`).

### Limite conhecido

Gravar/transmitir 16:9 e 9:16 **ao mesmo tempo** ainda não está disponível: o Egress do ambiente
de teste não comporta dois jobs. Escolha o formato antes de iniciar a gravação ou a transmissão.

### Imagens e upgrade

Em produção, fixe `IMPAMEET_VERSION=1.11.0` e atualize a stack de propósito. A 1.11.0 inclui
tudo o que entrou desde a 1.9.3, inclusive a linha 1.10.

---

## English

### IMPA Meet 1.11.0 — Complete studio, live translation and mobile

Images: `impa365/impameet-{platform,agent,screen}` under `1.11.0` and `latest`.

This release combines the 1.10 line (public API, MCP and developer docs) with the 1.11 line:
the studio with an audio desk, intercom, media and playlist, 9:16 output, live translation and
the mobile/PWA layout.

#### Studio

- **Audio desk** with dBFS meters, faders, program mute, guest return and real local microphone
  gain.
- **Intercom** in a separate LiveKit room with a short-lived microphone-only token: it never
  reaches the program or the recording.
- **Tally, safe-area guides and PIP**, with people-box position and size.
- **9:16 output** at 720×1280 for Reels, TikTok and Shorts, alongside 16:9.
- **Media library**: MP4/WebM uploads up to 200 MB, playout with audio, a drag-to-order queue,
  browser auto-advance and a server fallback even when the producer tab is closed. Files not
  used by any scene expire after 30 days.
- **Scenes and directing**: Program/Preview, transitions, banners, news lower thirds, desk mode
  and Auto, a dedicated guest view and a prejoin lobby with preview.

#### Translation and accessibility

- **Translated captions and per-language dubbing** with Fish Audio, Google Cloud or Azure.
- Voice catalogue, one voice per language and a provider test covering translation and speech.
- **Automatic transcription** without an agent in the room.
- Meeting history with sessions, saved chat and minutes.

#### Meetings and platform

- **Participation tiers**: audience, member, speaker and production, with audience questions.
- Chat images, private messages, message deletion, microphone blocks and a room lock for new
  joins.
- **Mobile/PWA** with its own layout, front/rear camera, device selection and branded install.
- **Public API** `/api/v1`, **MCP** at `/api/mcp`, personal `impa_…` keys and `/developers` docs
  with OpenAPI 3.1, `llms.txt` and a Scalar playground (1.10 line).

#### Migrations

1.11.0 applies migrations `0035` to `0049` when the container starts. Before upgrading an
installation still on 1.9.3, back up Postgres and the Swarm secrets volume
(`/var/lib/docker/swarm`).

#### Known limitation

Recording/streaming 16:9 and 9:16 **at the same time** is not available yet: the test Egress
cannot run two jobs. Pick the format before starting the recording or the stream.

#### Images and upgrade

In production, pin `IMPAMEET_VERSION=1.11.0` and update the stack on purpose. 1.11.0 includes
everything added since 1.9.3, including the 1.10 line.

---

## Español

### IMPA Meet 1.11.0 — Estudio completo, traducción en vivo y móvil

Imágenes: `impa365/impameet-{platform,agent,screen}` en las etiquetas `1.11.0` y `latest`.

Esta versión combina la línea 1.10 (API pública, MCP y docs para desarrolladores) con la línea
1.11: el Estudio con mesa de audio, intercom, medios y lista de reproducción, la salida 9:16, la
traducción en vivo y el layout móvil/PWA.

#### Estudio

- **Mesa de audio** con medidores en dBFS, faders, mute de programa, retorno de invitados y
  ganancia real del micrófono local.
- **Intercom** en una sala LiveKit separada con un token corto solo de micrófono: nunca llega
  al programa ni a la grabación.
- **Tally, guías de área segura y PIP**, con posición y tamaño del cuadro de personas.
- **Salida 9:16** en 720×1280 para Reels, TikTok y Shorts, además del 16:9.
- **Biblioteca de medios**: subida de MP4/WebM hasta 200 MB, playout con audio, cola
  arrastrable, avance automático en el navegador y respaldo en el servidor incluso con la
  pestaña del productor cerrada. Los archivos sin uso en ninguna escena vencen a los 30 días.
- **Escenas y dirección**: Programa/Montaje, transiciones, banners, GC de periódico, modo mesa y
  Auto, vista dedicada del invitado y lobby de preentrada con vista previa.

#### Traducción y accesibilidad

- **Subtítulos traducidos y doblaje por idioma** con Fish Audio, Google Cloud o Azure.
- Catálogo de voces, una voz por idioma y prueba del proveedor que cubre traducción y síntesis.
- **Transcripción automática** sin un agente en la sala.
- Historial de reuniones con sesiones, chat guardado y acta.

#### Reuniones y plataforma

- **Niveles de participación**: audiencia, miembro, presentador y producción, con preguntas de
  la audiencia.
- Imágenes en el chat, mensajes privados, eliminación de mensajes, bloqueo de micrófono y
  bloqueo de la sala para nuevas entradas.
- **Móvil/PWA** con layout propio, cámara frontal/trasera, selección de dispositivos e
  instalación con la marca de la organización.
- **API pública** `/api/v1`, **MCP** en `/api/mcp`, claves personales `impa_…` y docs en
  `/developers` con OpenAPI 3.1, `llms.txt` y playground Scalar (línea 1.10).

#### Migraciones

La 1.11.0 aplica las migraciones `0035` a `0049` al arrancar el contenedor. Antes de actualizar
una instalación que sigue en la 1.9.3, haz copia de seguridad de Postgres y del volumen de
secretos del Swarm (`/var/lib/docker/swarm`).

#### Límite conocido

Grabar/transmitir 16:9 y 9:16 **al mismo tiempo** todavía no está disponible: el Egress del
ambiente de prueba no soporta dos trabajos. Elige el formato antes de iniciar la grabación o la
transmisión.

#### Imágenes y actualización

En producción, fija `IMPAMEET_VERSION=1.11.0` y actualiza la stack a propósito. La 1.11.0 incluye
todo lo que entró desde la 1.9.3, incluida la línea 1.10.
