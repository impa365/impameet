## IMPA Meet 1.12.1 — Filtro de ruído avançado e React 19

Imagens: `impa365/impameet-{platform,agent,screen}` nas tags `1.12.1` e `latest` (a tela é a mesma imagem da 1.12.0).

### Reuniões

- **Filtro de ruído avançado**, opcional e desligado por padrão, no menu do microfone. O
  DeepFilterNet 3 roda no navegador de quem fala e remove tosse, teclado e trânsito antes do som
  chegar à sala, preservando as vozes de quem está perto. São cerca de 12 MB na primeira vez,
  servidos pela própria plataforma; não há serviço de terceiros. Se o aparelho não acompanhar ou o
  filtro falhar, o microfone original continua e um aviso explica. No estúdio o filtro não aparece,
  porque a mesa de áudio já processa o microfone.
- React 19.3.1 (e react-dom) na interface.

### Assistente de voz

- O agente passa a usar o LiveKit Agents 1.9.7 direto do PyPI; as wheels próprias que ficavam na
  pasta `vendor/` do repositório foram removidas (cerca de 7 MB).

### Limites conhecidos

- O filtro de ruído foi testado no Chromium (desktop). Não foi testado em Safari, Firefox nem
  celular; por isso sai desligado por padrão.
- Chamadas reais com Deepgram e ElevenLabs não foram testadas nesta versão; no ambiente de teste
  a conta Fish Audio está sem crédito para transcrição (STT), então a conversa completa do agente
  não pôde ser exercitada (a saudação, sim).

### Atualização e rollback

- Da 1.12.0: só `platform` e `agent` precisam de imagem nova; a tela não mudou (a imagem 1.12.1 é
  a 1.12.0). LiveKit v1.14.1, Egress v1.16.0 e o banco não mudam; não há migrations.
- Para voltar: `docker service update --image impa365/impameet-platform:1.12.0 meet_platform` e
  `docker service update --image impa365/impameet-agent:1.12.0 meet_agent` (as imagens 1.12.0
  continuam publicadas). Não há banco a reverter.
- Vindo da 1.11.0 (ou anterior), a 1.12.1 inclui a 1.12.0: LiveKit v1.14.1, Egress v1.16.0 com
  4 CPUs e o backup com os segredos do Swarm; siga o `deploy/stack.yml` e as notas da 1.12.0.

---

## English

### IMPA Meet 1.12.1 — Advanced noise filter and React 19

Images: `impa365/impameet-{platform,agent,screen}` under `1.12.1` and `latest` (the screen is the
same image as 1.12.0).

#### Meetings

- **Advanced noise filter**, optional and off by default, in the microphone menu. DeepFilterNet 3
  runs in the speaker's browser and removes coughs, typing and traffic before the sound reaches
  the room, while keeping the voices of people nearby. It downloads about 12 MB the first time,
  served by the platform itself; there is no third-party service. If the device cannot keep up or
  the filter fails, the original microphone keeps going and a notice explains. In a studio the
  filter is not offered, because the audio desk already processes the microphone.
- React 19.3.1 (and react-dom) in the interface.

#### Voice assistant

- The agent now uses LiveKit Agents 1.9.7 straight from PyPI; the custom wheels that lived in the
  repository's `vendor/` folder were removed (about 7 MB).

#### Known limits

- The noise filter was tested on desktop Chromium. It was not tested on Safari, Firefox or
  phones; that is why it ships off by default.
- Real calls with Deepgram and ElevenLabs were not tested in this version; in the test
  environment the Fish Audio account has no credit for transcription (STT), so a full agent
  conversation could not be exercised (the greeting was).

#### Upgrade and rollback

- From 1.12.0: only `platform` and `agent` need a new image; the screen is unchanged (the 1.12.1
  image is the 1.12.0 one). LiveKit v1.14.1, Egress v1.16.0 and the database do not change; there
  are no new migrations.
- To roll back: `docker service update --image impa365/impameet-platform:1.12.0 meet_platform` and
  `docker service update --image impa365/impameet-agent:1.12.0 meet_agent` (the 1.12.0 images stay
  published). Nothing in the database to revert.
- Coming from 1.11.0 (or earlier), 1.12.1 includes 1.12.0: LiveKit v1.14.1, Egress v1.16.0 with
  4 CPUs and the backup with the Swarm secrets; follow `deploy/stack.yml` and the 1.12.0 notes.

---

## Español

### IMPA Meet 1.12.1 — Filtro de ruido avanzado y React 19

Imágenes: `impa365/impameet-{platform,agent,screen}` en las etiquetas `1.12.1` y `latest` (la
pantalla es la misma imagen que la 1.12.0).

#### Reuniones

- **Filtro de ruido avanzado**, opcional y desactivado por defecto, en el menú del micrófono.
  DeepFilterNet 3 se ejecuta en el navegador de quien habla y quita tos, teclado y tráfico antes de
  que el sonido llegue a la sala, manteniendo las voces de quienes están cerca. Descarga unos
  12 MB la primera vez, servidos por la propia plataforma; no hay servicios de terceros. Si el
  dispositivo no da abasto o el filtro falla, el micrófono original sigue funcionando y un aviso lo
  explica. En el estudio no se ofrece, porque la mesa de audio ya procesa el micrófono.
- React 19.3.1 (y react-dom) en la interfaz.

#### Asistente de voz

- El agente usa ahora LiveKit Agents 1.9.7 directamente de PyPI; se quitaron las ruedas propias
  que estaban en la carpeta `vendor/` del repositorio (unos 7 MB).

#### Límites conocidos

- El filtro de ruido se probó en Chromium de escritorio. No se probó en Safari, Firefox ni
  móviles; por eso sale desactivado por defecto.
- Las llamadas reales con Deepgram y ElevenLabs no se probaron en esta versión; en el entorno de
  prueba la cuenta de Fish Audio no tiene crédito para transcripción (STT), así que no se pudo
  probar una conversación completa del agente (el saludo sí).

#### Actualización y reversión

- Desde la 1.12.0: solo `platform` y `agent` necesitan imagen nueva; la pantalla no cambia (la
  imagen 1.12.1 es la 1.12.0). LiveKit v1.14.1, Egress v1.16.0 y la base de datos no cambian; no
  hay migraciones nuevas.
- Para volver: `docker service update --image impa365/impameet-platform:1.12.0 meet_platform` y
  `docker service update --image impa365/impameet-agent:1.12.0 meet_agent` (las imágenes 1.12.0
  siguen publicadas). No hay nada que revertir en la base de datos.
- Si vienes de la 1.11.0 (o anterior), la 1.12.1 incluye la 1.12.0: LiveKit v1.14.1, Egress
  v1.16.0 con 4 CPU y la copia de seguridad con los secretos de Swarm; sigue el `deploy/stack.yml`
  y las notas de la 1.12.0.
