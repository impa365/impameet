# Tradução ao vivo: legendas e dublagem por idioma

A sala pode traduzir a fala de todo mundo em tempo real. Cada pessoa escolhe **só o idioma** em
que quer ler e ouvir. No motor **Fish Audio**, a voz da dublagem é uma decisão do falante (quando
há catálogo); nos motores **Google** e **Azure**, a organização define uma voz por idioma.

## O que liga o quê

Em **Configurações da sala → Tradução ao vivo**:

| Ajuste | O que faz |
| --- | --- |
| **Modo** | Desligado, só legendas traduzidas, ou legendas + dublagem. |
| **Motor** | Um por sala: **Fish Audio**, **Google Cloud** ou **Azure**. |
| **Idiomas** | Quais idiomas os participantes podem escolher (português, inglês e espanhol). |

Google e Azure só aparecem habilitados depois que um **super admin** salva as credenciais da
plataforma em **Plataforma → Tradutores (Google e Azure)**. Sem credenciais, a opção fica como
“configurar na plataforma”.

A tradução vale para a **sala principal e as salas paralelas**. O organizador pode mudar o modo
durante a reunião; os participantes não precisam sair.

## Como o participante usa

Na barra da chamada, o seletor de legendas mostra **Original** e os idiomas liberados pela sala.
Ao escolher um idioma:

- as legendas passam a aparecer traduzidas;
- se a sala estiver com dublagem, a faixa de áudio traduzida daquele idioma toca no lugar do
  áudio original;
- o áudio original só é silenciado quando existe uma faixa traduzida para o idioma escolhido.

**Quem pode falar** vê também o seletor **Minha voz na tradução**, com a opção **Automática** —
mas só no motor **Fish Audio**. Quem só assiste não vê esse seletor, e a API também recusa a
escolha: a voz é do falante, não de quem escuta. Google e Azure usam a voz definida pela
organização para cada idioma.

## Google Cloud e Azure

O super admin configura uma vez, em **Plataforma → Tradutores (Google e Azure)**:

- **Google:** o JSON de uma **service account** com **Cloud Translation** e **Cloud
  Text-to-Speech** habilitados no projeto, com billing ativo. A service account fica criptografada
  na plataforma; o worker recebe apenas um token de curta duração.
- **Azure:** a **chave** e a **região** do recurso de Translator/Speech. A mesma chave cobre a
  tradução de texto e as vozes.

Em cada motor, o painel mostra uma **voz por idioma**. Os campos já vêm com uma sugestão
(`pt-BR-Wavenet-A`, `en-US-AriaNeural`, etc.) e podem ser trocados por qualquer voz do provedor.
O botão **Testar conexão** faz uma tradução curta **e sintetiza uma amostra de voz**, confirmando
as duas permissões do provedor.

O catálogo de vozes descrito abaixo é **exclusivo do Fish Audio**.

## Catálogo de vozes Fish (opcional)

Em **Administração → Tradução ao vivo**, o administrador monta um catálogo de vozes Fish Audio.
O catálogo é **opcional**:

- **vazio** — a dublagem usa as vozes que o agente já tem configuradas por idioma;
- **uma voz** — todo mundo é dublado com ela (salvo escolha individual do falante);
- **várias vozes** — cada falante recebe uma voz estável, evitando repetir enquanto houver
  opções; o falante pode escolher a própria voz quando ela fala o idioma de destino.

Para buscar e ouvir amostras, salve uma integração **Fish Audio** em **Administração →
Integrações**. O catálogo usa essa chave para pesquisar a biblioteca e tocar as prévias; a
dublagem usa a chave Fish Audio configurada no agente da sala. Se as duas forem diferentes, uma
voz privada pode aparecer na busca e não tocar na sala — prefira a mesma conta.

O limite técnico é de **50 vozes por organização**; a recomendação de 10 a 15 é só para dar
variedade.

## O que fica gravado

- A transcrição original é salva **sem alterações**; a tradução é só uma camada ao vivo.
- A plataforma não guarda o áudio da dublagem.
- As escolhas de idioma e de voz ficam no participante daquela reunião e não mudam as regras da
  organização.

## Limitações desta versão

- Google e Azure só funcionam depois que o super admin salva credenciais válidas; sem isso, a
  sala não consegue selecionar o motor.
- O modo **só dublagem** (sem legendas) ainda não está liberado na interface.
- O catálogo de vozes e a escolha de voz pelo falante são exclusivos do motor Fish Audio.
- Mudar o motor com a tradução já ligada exige desligar e ligar as legendas de novo; a troca
  não reconstrói os clientes do worker em tempo real.

## Para quem administra o servidor

- No Fish, a tradução de texto usa o modelo do agente; `TRANSLATION_MODEL` pode fixar um modelo
  dedicado. Google e Azure usam a tradução do próprio provedor.
- A dublagem publica uma faixa `impa.dub.<idioma>` por idioma configurado.
- O worker lê `impa.captionLang`, `impa.dubLang` e, opcionalmente, `impa.voice` (escritos pelo
  servidor, nunca pelo navegador).
- A service account do Google fica criptografada na plataforma; o worker pede um token de curta
  duração pela API interna. A chave do Azure chega ao worker pela mesma API interna.
