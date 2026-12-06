# Celular e aplicativo instalável (PWA)

O IMPA Meet funciona no navegador do celular e pode ser instalado como aplicativo, sem loja e
sem perder a marca da organização.

## Instalar

- **Android/Chrome:** abra o site, toque em **Instalar** (ou no menu do navegador →
  **Instalar aplicativo**).
- **iPhone/iPad/Safari:** toque em **Compartilhar** → **Adicionar à Tela de Início**.
- O nome, a cor e o ícone vêm do branding da organização em **Administração → Marca**. O
  manifest e os ícones são gerados por domínio, então cada instância white-label instala com a
  própria identidade.

O aplicativo abre em tela cheia, tem uma página de “sem conexão” e mantém o shell em cache. A
reunião em si continua precisando de internet (WebRTC/LiveKit).

## Microfone e câmera

- Na sala de espera, o navegador pede permissão de microfone e câmera ao mostrar a prévia.
- Se a permissão for negada, use **Tentar novamente** ou toque no cadeado do endereço e permita
  o acesso.
- Se o microfone não entrar na sala, aparece um aviso **Ativar microfone** acima da barra; ele
  pede a permissão de novo e publica a faixa.
- A câmera frontal/traseira aparece no menu da câmera e no botão **Virar câmera** no topo.
- Microfones, câmeras e alto-falantes são listados no menu de cada controle. Em navegadores que
  não expõem saída de áudio, o próprio sistema escolhe alto-falante, telefone ou Bluetooth; use
  os controles de volume/saída do celular.

## Navegador dentro de outro aplicativo

Links abertos pelo Instagram, WhatsApp, Facebook, LinkedIn e semelhantes usam um navegador
embutido que costuma bloquear microfone/câmera. A sala de espera avisa e oferece **Copiar link**;
abra o link no Safari ou no Chrome (ou instale o PWA) para liberar os dispositivos.

## Layout

No celular, a chamada usa uma barra superior com o nome da sala, pessoas, chat e atividades, e
uma barra inferior compacta com microfone, câmera, legendas, reações, mais opções e sair. Os
painéis abrem em tela cheia e os menus de dispositivo viram folhas inferiores, com respeito à
área segura do aparelho (notch e barra de gestos).
