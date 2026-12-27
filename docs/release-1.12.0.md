## IMPA Meet 1.12.0 — Assistente presente, áudio e gravação mais confiáveis

Imagens: `impa365/impameet-{platform,agent,screen}` nas tags `1.12.0` e `latest`.

### Assistente de voz

- **Entra nas salas com histórico, transcrição, tradução ou estúdio.** Nessas salas ele ficava
  de fora da reunião.
- Continua falando quando alguém só murmura junto e ignora o eco da própria voz.
- A interrupção também para uma resposta que ele ainda está preparando.

### Reuniões

- O áudio dos outros participantes continua audível em todas as telas da chamada.
- Reconexão sem perder o áudio.
- No fundo virtual, a pessoa fica sólida sobre o fundo.
- O medidor do microfone não faz mais o leitor de tela apitar.
- A limpeza de salas confere os participantes de novo antes de fechar uma sala.

### Gravação

- Egress 1.16.0 com **4 CPUs e 4 GB**, o que o gravador pede para uma sala. Com menos, a
  gravação podia travar ou perder áudio.

### Segurança

- Com o LiveKit 1.14, a mídia WebRTC usa troca de chaves **híbrida pós-quântica**
  (X25519MLKEM768) quando o navegador oferece (verificado no Chromium). O que ainda é
  criptografia clássica está em [security.md](security.md).
- O `deploy/scripts/backup.sh` passa a guardar os segredos do Swarm **dentro do arquivo
  cifrado** e falha se faltar algum. Quem tiver a chave privada do backup lê tudo.
  `BACKUP_SECRETS=0` deixa os segredos de fora.
- Dependências atualizadas; `npm audit` sem vulnerabilidades conhecidas.

### Atualização

Use o `deploy/stack.yml` desta versão: LiveKit **v1.14.1**, Egress **v1.16.0** e o novo limite
do gravador. O LiveKit reinicia e quem estiver em reunião cai por alguns segundos: atualize
fora do horário de uso. Não há migrations novas; para voltar, use as imagens `1.11.0` com o
LiveKit v1.13.11.

### Limite conhecido

Gravar/transmitir 16:9 e 9:16 **ao mesmo tempo** continua indisponível.

---

## English

### IMPA Meet 1.12.0 — The assistant shows up, more reliable audio and recording

Images: `impa365/impameet-{platform,agent,screen}` under `1.12.0` and `latest`.

#### Voice assistant

- **It now joins rooms that keep history, transcribe, translate or are studios.** It used to
  stay out of those meetings.
- It keeps talking when someone only murmurs along and ignores the echo of its own voice.
- Interrupting it also stops a reply it is still preparing.

#### Meetings

- Other people's audio stays audible on every call screen.
- Reconnecting no longer loses audio.
- With a virtual background, the person stays solid over it.
- The microphone meter no longer makes screen readers beep.
- Room cleanup checks the participants again right before closing a room.

#### Recording

- Egress 1.16.0 with **4 CPUs and 4 GB**, what the recorder asks for one room. With less, a
  recording could stall or lose audio.

#### Security

- With LiveKit 1.14, WebRTC media uses a **hybrid post-quantum** key exchange (X25519MLKEM768)
  when the browser offers it (verified on Chromium). What is still classical cryptography is
  listed in [security.md](security.md).
- `deploy/scripts/backup.sh` now keeps the Swarm secrets **inside the encrypted archive** and
  fails if one is missing. Whoever holds the backup private key can read everything.
  `BACKUP_SECRETS=0` leaves the secrets out.
- Updated dependencies; `npm audit` reports no known vulnerabilities.

#### Upgrade

Use this version's `deploy/stack.yml`: LiveKit **v1.14.1**, Egress **v1.16.0** and the new
recorder limit. LiveKit restarts and anyone in a meeting drops for a few seconds: upgrade
outside working hours. There are no new migrations; to roll back, use the `1.11.0` images with
LiveKit v1.13.11.

#### Known limitation

Recording/streaming 16:9 and 9:16 **at the same time** is still not available.

---

## Español

### IMPA Meet 1.12.0 — El asistente entra, audio y grabación más fiables

Imágenes: `impa365/impameet-{platform,agent,screen}` en las etiquetas `1.12.0` y `latest`.

#### Asistente de voz

- **Ahora entra en las salas con historial, transcripción, traducción o estudio.** Antes se
  quedaba fuera de esas reuniones.
- Sigue hablando cuando alguien solo murmura y ignora el eco de su propia voz.
- La interrupción también detiene una respuesta que aún está preparando.

#### Reuniones

- El audio de los demás sigue oyéndose en todas las pantallas de la llamada.
- Al reconectar ya no se pierde el audio.
- Con fondo virtual, la persona se ve sólida sobre el fondo.
- El medidor del micrófono ya no hace pitar al lector de pantalla.
- La limpieza de salas vuelve a comprobar los participantes antes de cerrar una sala.

#### Grabación

- Egress 1.16.0 con **4 CPU y 4 GB**, lo que el grabador pide para una sala. Con menos, la
  grabación podía trabarse o perder audio.

#### Seguridad

- Con LiveKit 1.14, los medios WebRTC usan un intercambio de claves **híbrido poscuántico**
  (X25519MLKEM768) cuando el navegador lo ofrece (verificado en Chromium). Lo que sigue siendo
  criptografía clásica está en [security.md](security.md).
- `deploy/scripts/backup.sh` ahora guarda los secretos de Swarm **dentro del archivo cifrado**
  y falla si falta alguno. Quien tenga la clave privada del backup puede leerlo todo.
  `BACKUP_SECRETS=0` deja los secretos fuera.
- Dependencias actualizadas; `npm audit` sin vulnerabilidades conocidas.

#### Actualización

Usa el `deploy/stack.yml` de esta versión: LiveKit **v1.14.1**, Egress **v1.16.0** y el nuevo
límite del grabador. LiveKit se reinicia y quien esté en una reunión se cae unos segundos:
actualiza fuera del horario de uso. No hay migraciones nuevas; para volver atrás, usa las
imágenes `1.11.0` con LiveKit v1.13.11.

#### Límite conocido

Grabar/transmitir 16:9 y 9:16 **al mismo tiempo** sigue sin estar disponible.
