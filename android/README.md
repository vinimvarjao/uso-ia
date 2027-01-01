# uso-ia para Android

Um app para acompanhar **o seu** painel uso-ia no celular. Não há servidor do projeto, conta nem endereço embutido: na primeira vez você digita o endereço do painel que você mesmo hospeda e entra com a sua senha.

A entrada e a tela **Agora** (limites e gráfico de ritmo) são nativas. **Gastos**, **Chats** e os detalhes e alertas do Agora ainda são as páginas do painel, abertas dentro do app.

<p align="center">
  <img src="../docs/img/app-now.png" alt="Tela Agora: limites de cada plano (dados inventados)" width="260">
  <img src="../docs/img/app-chart.png" alt="Tela Agora: gráfico de ritmo (dados inventados)" width="260">
  <img src="../docs/img/app-widget.png" alt="Widget na tela inicial (dados inventados)" width="260">
</p>

*Dados inventados.*

## O que precisa existir antes

- Um painel uso-ia instalado e no ar (veja o README na raiz). O app sozinho não coleta nem guarda dados de uso. A pasta `local/` (só limites, no computador) não tem painel.
- O painel na **raiz** do endereço (`https://uso.exemplo.com/`, não `.../uso-ia/`).
- Certificado de uma autoridade pública (Let's Encrypt, Tailscale). Uma autoridade própria instalada no celular não é aceita.
- Endereço **https** com certificado válido. O app recusa `http` e certificado inválido, porque a senha passa por ali e o painel só mantém o login em https.
- O computador ou servidor do painel ligado e acessível pelo celular.

## Antes de expor o painel

O painel mostra nomes de pastas, de agentes e títulos de conversas. Mantenha a senha (o painel não abre sem ela) e não abra porta no roteador. Para alcançar um painel de casa, uma rede privada com https, como o `tailscale serve`, evita publicá-lo na internet (ainda não testado com este app).

## Instalar

Baixe o APK na [última release](https://github.com/vinimvarjao/uso-ia/releases/latest) e abra no celular; o Android pede para permitir a instalação de fora da loja.

## Widget

Na tela inicial, segure num espaço vazio, escolha **Widgets** e adicione **uso-ia > Limites**. Mostra quanto está livre nas 5 horas e na semana de cada plano. A hora da renovação aparece quando já se usou metade ou o limite preocupa.

- Usa o login feito no app. O login dura 30 dias; depois disso o widget pede para entrar de novo.
- O Android atualiza a cada 30 minutos; abrir o app ou tocar em ⟳ atualiza na hora.
- O painel precisa ser de uma versão que responda `/data/limites.json` (widget) e `/data/app.json` (app).

## Compilar

`./build.sh` roda os testes e gera `build/uso-ia.apk` (Gradle do projeto; SDK com `build-tools/36.1.0` e `platforms/android-35`). A chave fica em `~/.usoia-keys/` (ou em `USOIA_KEYDIR`): `usoia-release.keystore`, apelido `usoia`, e `senha.txt`. Atualizações só instalam por cima se forem assinadas com a mesma chave.

Android 7 ou mais novo. Para as telas que vêm do painel, o **Android System WebView** (ou Chrome) precisa ser 92 ou mais novo.
