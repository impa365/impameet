# Segurança e criptografia

Este documento descreve o que o IMPA Meet criptografa hoje, o que é pós-quântico de
verdade e o que ainda depende do ecossistema. Ele é operacional: serve para conferir uma
instalação e para planejar a rotação de chaves.

## Resumo

| Camada | Hoje | Pós-quântico? |
| --- | --- | --- |
| HTTPS público | TLS 1.3 com **X25519MLKEM768** (Traefik v3.6.1) | **Híbrido PQ** na troca de chaves |
| Mídia WebRTC (navegador ↔ LiveKit) | DTLS 1.3 e SRTP AES-256-GCM (LiveKit v1.14 ou mais novo) | **Híbrido PQ** (X25519MLKEM768) se o navegador oferecer; verificado no Chromium |
| Assinatura do certificado | RSA/ECDSA da CA pública | Ainda clássica (ML-DSA não é suportado pelos navegadores/CAs) |
| Rede interna do Swarm | Overlay com `encrypted=true` (IPsec/AES-GCM) | AES-256 é simétrico e resistente; o acordo de chaves do IPsec é clássico |
| Segredos no banco | AES-256-GCM (envelope) | Simétrico resistente |
| Backups | GPG AES-256, chave privada offline | Simétrico resistente |
| 2FA | TOTP, passkey e código por e-mail | Independente de PQ |
| Disco do servidor | Depende do host; LUKS não é automático | Projeto de infraestrutura |

> **Importante:** “PQC em tudo” não é um interruptor. O híbrido X25519MLKEM768 protege a
> troca de chaves do TLS contra “harvest now, decrypt later”. Ele não transforma o
> certificado, o IPsec do overlay ou as APIs de terceiros em PQ.

## Edge (HTTPS)

O Traefik precisa ser **v3.6.1 ou mais novo**, compilado com Go 1.24+, e usar o provider
`swarm`:

```text
--providers.swarm=true
--providers.swarm.endpoint=unix:///var/run/docker.sock
--providers.swarm.exposedbydefault=false
--providers.swarm.network=<rede-do-traefik>
--entrypoints.websecure.address=:443
```

A v3.6.1 já negocia `X25519MLKEM768` por padrão quando o cliente oferece o grupo. Para
conferir:

```bash
docker run --rm --network host alpine:3.22 sh -c '
  apk add -q openssl >/dev/null
  echo | openssl s_client -connect 127.0.0.1:443 \
    -servername meet.example.com -tls1_3 -groups X25519MLKEM768 -brief
'
```

A saída precisa conter `Negotiated TLS1.3 group: X25519MLKEM768`. Se contiver apenas
`X25519`, o Traefik ainda é v2 ou o binário não tem ML-KEM.

## Rede interna

As redes do stack já declaram `driver_opts: {encrypted: "true"}`. Confira:

```bash
docker network inspect meet_meet --format '{{index .Options "encrypted"}}'
```

O overlay usa IPsec/AES-GCM. Ele protege o tráfego entre containers, mas o acordo de
chaves do IPsec é clássico. mTLS com key exchange híbrido entre `platform`, `agent`,
`livekit`, `qdrant` e `postgres` é o próximo passo (rota).

## Repouso

- Chaves de provedores, SMTP, integrações e service accounts são seladas com
  **AES-256-GCM** e só abrem no processo que precisa delas.
- O Postgres e os volumes de gravação **não** são cifrados pelo Docker. Para cifrar o
  disco inteiro, use LUKS no host (janela e backup) ou volumes cifrados dedicados.
- Backups usam GPG com AES-256. A chave **privada** fica fora do servidor.

### Chave de backup

1. Gere o par em uma máquina confiável ou no servidor, com o cuidado de levar a privada
   para um cofre offline.
2. Importe **só a pública** no keyring do root do servidor:
   `gpg --import backup-public.asc`.
3. Configure o script:
   `BACKUP_RECIPIENT=backup@example.com sh deploy/scripts/backup.sh`.
4. Guarde a privada em gerenciador de senhas/cofre e teste uma restauração:
   `gpg --decrypt backup.tar.gz.gpg | tar xz`.

Nunca coloque a chave privada no repositório, no servidor de produção ou em uma issue.

O script `deploy/scripts/backup.sh` faz dump do Postgres, salva os specs dos serviços, as
migrations e os segredos do Swarm, cifra tudo em um `.tar.gz.gpg` e apaga o texto puro. A
retenção padrão é de 14 dias.

Os segredos são lidos dos containers em execução e só saem do servidor dentro do arquivo
cifrado; o backup falha se faltar algum. Sem a chave que criptografa as chaves dos provedores,
um banco restaurado em outro servidor não abre esses dados. Quem tiver a chave privada do
backup lê tudo: guarde-a em um cofre. `BACKUP_SECRETS=0` deixa os segredos de fora.

## Identidade

- **TOTP**, **passkey** e **código por e-mail** já estão implementados.
- A organização pode exigir 2FA em **Administração → Segurança**. O próprio sistema exige
  que o admin tenha um fator antes de ligar a exigência para todos.
- Sessões usam cookie `Secure`, `HttpOnly` e `SameSite`; a revogação é por sessão.
- Para convidados sem conta, o token de entrada é assinado e de curta duração.

## O que ainda é clássico

- Assinatura dos certificados TLS (RSA/ECDSA).
- Mídia de navegadores que não oferecem X25519MLKEM768 no DTLS (Safari e Firefox não foram
  testados), do agente e do Egress (não verificados) e a assinatura do certificado DTLS.
- Acordo de chaves do IPsec do overlay.
- APIs externas (Google, Azure, provedores de IA, SMTP).
- Disco do host sem LUKS.

## Checklist de uma instalação

```bash
# 1. Edge PQ
echo | openssl s_client -connect meet.example.com:443 -servername meet.example.com \
  -tls1_3 -groups X25519MLKEM768 -brief

# 2. Overlay cifrado
for n in meet_meet meet_meet_redis meet_meet_screen meet_meet_qdrant; do
  docker network inspect "$n" --format "$n encrypted={{index .Options \"encrypted\"}}"
done

# 3. Backups cifrados
ls -lh /root/backups/*.tar.gz.gpg
gpg --list-secret-keys   # precisa estar vazio no servidor

# 4. 2FA
# Administração → Segurança → exigir verificação em duas etapas
```
