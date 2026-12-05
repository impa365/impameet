# Tradução ao vivo: legendas e dublagem por idioma

A sala pode traduzir a fala de todo mundo em tempo real. Cada pessoa escolhe **só o idioma** em
que quer ler e ouvir; a voz usada na dublagem continua sendo uma decisão do falante (quando há
catálogo) e da organização.

## O que liga o quê

Em **Configurações da sala → Tradução ao vivo**:

| Ajuste | O que faz |
| --- | --- |
| **Modo** | Desligado, só legendas traduzidas, ou legendas + dublagem. |
| **Motor** | Um por sala. Hoje: **Fish Audio** (vozes e dublagem). |
| **Idiomas** | Quais idiomas os participantes podem escolher (português, inglês e espanhol). |

A tradução vale para a **sala principal e as salas paralelas**. O organizador pode mudar o modo
durante a reunião; os participantes não precisam sair.

## Como o participante usa

Na barra da chamada, o seletor de legendas mostra **Original** e os idiomas liberados pela sala.
Ao escolher um idioma:

- as legendas passam a aparecer traduzidas;
- se a sala estiver com dublagem, a faixa de áudio traduzida daquele idioma toca no lugar do
  áudio original;
- o áudio original só é silenciado quando existe uma faixa traduzida para o idioma escolhido.

**Quem pode falar** vê também o seletor **Minha voz na tradução**, com a opção **Automática**.
Quem só assiste não vê esse seletor, e a API também recusa a escolha: a voz é do falante, não de
quem escuta.

## Catálogo de vozes (opcional)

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

- **Google e Azure** aparecem como “em breve”; precisam das credenciais e da integração de cada
  provedor.
- O modo **só dublagem** (sem legendas) ainda não está liberado na interface.
- O catálogo de vozes é exclusivo do motor Fish Audio; Google e Azure não usarão esse catálogo.

## Para quem administra o servidor

- A tradução de texto usa o modelo do agente; `TRANSLATION_MODEL` pode fixar um modelo dedicado.
- A dublagem publica uma faixa `impa.dub.<idioma>` por idioma configurado.
- O worker lê `impa.captionLang`, `impa.dubLang` e, opcionalmente, `impa.voice` (escritos pelo
  servidor, nunca pelo navegador).
