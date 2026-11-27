# Integração isolada Android Create no Meu Vendedor — 27/11/2026

## Entrega realizada

Este repositório já dispunha de `supabase/functions/youtube-create-remote/index.ts` e dos botões de YouTube Create em Histórias. A antiga Edge Function apontava para um pré-teste do repositório `warllemedicao/Android-Create-Lab`, que não servia para gerar vídeos. Foi atualizada para a nova conta privada `warllemleitorvoz/Android-Create-Lab`, workflow `android-interactive-playstore.yml`, que possui painel privado de emulador.

Pelo Meu Vendedor, na cena do estúdio de **Histórias → YouTube Create**, o usuário autenticado pode:
- Clicar **Iniciar interface** e, havendo autorização GitHub configurada no Supabase, disparar **no máximo uma sessão Android**, duração solicitada de 30 minutos.
- Clicar **Consultar sessão** para consultar execuções sem iniciar outra.
- Abrir o link da execução GitHub e recuperar manualmente o endereço privado e token do painel Android no log da execução. Esses valores não aparecem na interface nem são enviados pelo backend ao navegador.
- Executar manualmente o YouTube Create dentro da sessão; o workflow não recebe nem gera automaticamente prompt, imagens ou MP4. O botão **Gerar vídeo** continua indisponível até existir serviço real de geração/importação e checagens de prontidão.

## Segredo obrigatório no Supabase

`YT_CREATE_GITHUB_DISPATCH_TOKEN` — token de autorização **restrito ao repositório novo**, com permissão mínima para Actions (leitura e escrita, conforme tipo de credencial), criado e inserido **diretamente** em Supabase → Edge Function Secrets; nunca incluir valor em Git, logs, screenshots ou chat. Sem isso, o serviço retorna `github_dispatch_not_configured` e oferece link do workflow no GitHub para execução manual.

**Não** inserir senha Google ou sessão de AVD em Secrets, caches, logs ou Git. A restauração de AVD autenticado ainda **não foi validada**, o teste de persistência anterior encontrou `adb: device unauthorized` e foi cancelado. O R2 não está ativo e não faz parte desta integração.

## Segurança/custo

- O backend consulta até 12 execuções recentes antes do dispatch e deixa de enviar outro pedido se detectar sessão `queued`, `in_progress`, `waiting` ou `pending`; essa barreira não fornece idempotência transacional entre vários cliques concorrentes.
- Uma resposta `ready: false` **nunca** autoriza geração automática. O status GitHub, a instalação Google Play e o login no YouTube Create são verificações diferentes.
- O JWT do Supabase é verificado e o projeto/cena são consultados com filtro `user_id`.
- `30` minutos é limite selecionado no workflow, **não** garantia de consumo exato. Imagens, prompts e senhas não são enviados nos inputs do GitHub Actions.
- Não foram modificados `hist-flow-browser`, `story-flow-scene`, `product-flow`, robôs de Google Flow nem secrets existentes.

## Teste real pendente

Com o secret configurado, em Histórias → YouTube Create, usar **Iniciar interface** uma vez. Confirmar que a nova conta recebe uma execução `android-interactive-playstore.yml`, em seguida **Consultar sessão** não cria uma segunda. O processo ainda requer login/interação manual no Android. Não iniciar workflow em validações automatizadas nem usar credenciais pessoais em testes de CI.

## Próxima fase não entregue

Para gerar MP4 automaticamente do Meu Vendedor é necessário completar (1) executor ADB/automação para prompt e referências, (2) entrada e saída privadas com validação de arquivo MP4 e (3) retorno autenticado ao Supabase Storage, (4) persistência segura da sessão Google fora de cache compartilhado. Não declarar geração automática pronta antes de testar ponta a ponta.
