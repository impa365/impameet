# Níveis de participação (plateia, membros, apresentadores e produção)

A sala pode separar **quem assiste**, **quem conversa no chat** e **quem fala no microfone**.
Isso é o que chamamos de níveis de participação.

## Os quatro níveis

| Nível | Quem é | Pode |
|---|---|---|
| **Plateia** | Visitante sem login | Assistir e **ler** o chat. Não escreve, não reage, não abre mic/câmera. |
| **Membro** | Usuário logado na organização | Assistir, escrever no chat, reagir. Mic/câmera só depois de promovido. |
| **Apresentador** | Membro (ou convidado) promovido pela produção | Falar, abrir câmera, compartilhar tela e escrever no chat. |
| **Produção** | Dono da sala, admin, manager ou moderador | Tudo, inclusive promover, rebaixar, silenciar e ver os bastidores. |

O nível é decidido no servidor e vai assinado no token do LiveKit. O navegador não consegue
aumentar as próprias permissões.

## As duas políticas da sala

Em **Configurações da sala → Chat e microfone** (ou no preset **Aula pública** do assistente de
criação). Moderadores promovidos também encontram os mesmos ajustes em **Controles do
organizador**, dentro da chamada:

- **Quem pode escrever no chat**: todos, membros, apresentadores, só produção ou desativado.
- **Quem pode abrir microfone e câmera**: todos, apresentadores, só produção ou desativado.

O preset **Aula pública** configura:

- acesso aberto para convidados (a plateia entra pelo link);
- chat só para membros;
- mic/câmera só para apresentadores e produção;
- quadro branco e criação de enquetes só para moderadores (votar continua aberto);
- legenda/transcrição conforme a configuração da sala.

## Como usar na prática

1. Crie a sala e marque **Modo aula pública**.
2. Compartilhe o link com a plateia.
3. Os membros entram com a própria conta; a plateia entra como visitante.
4. A produção abre **Pessoas**, escolhe um membro e usa **Promover a apresentador**.
5. Para voltar ao modo reunião, mude as políticas em **Configurações da sala**.

## Limitações desta primeira versão

- Mudanças de chat/mic feitas **durante** a chamada valem para quem entrar a partir de agora.
  Quem já está na sala mantém o token com que entrou; para aplicar na hora, será preciso atualizar
  as permissões de todos os participantes (próxima etapa).
- **Perguntas da plateia (Q&A)** ainda não estão nesta etapa; é o próximo slice.
- Reações seguem a permissão do chat: a plateia ainda não reage.
- A identificação de membro é pelo **login na organização**. Listas de membros por sala, códigos
  de convite e links de membro ficam para depois.
- O nível é preservado ao trocar de sala paralela; a promoção vale para a sala principal.

## Testes

- Matriz de permissões em `apps/platform/tests/unit/audience.test.ts`.
- Token do LiveKit (plateia sem publicar e sem dados) em
  `apps/platform/tests/unit/livekit-http-config.test.ts`.
- Testes de integração existentes continuam cobrindo entrada, senha, sala de espera e
  breakouts; o build do Docker roda a bateria completa.
