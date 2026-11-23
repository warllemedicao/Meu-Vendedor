# Histórico — Robô Google Flow de Histórias

## Objetivo e isolamento
Este arquivo registra as alterações feitas no navegador e robô **Flow de Histórias**, isolado do robô de Produtos. O repositório é `warllemedicao/Meu-Vendedor`, executor em `executors/robo_historia_flow/`, app Modal `meu-vendedor-historia-flow` (conta independente) e Edge Function `supabase/functions/hist-flow-browser`. **Não alterar o robô de Produtos nem seus arquivos IMAGEM1, IMAGEM2 e IMAGEM3.**

## Cronologia de alterações e verificações (novembro de 2026)

1. **Chrome próprio em Histórias** — alterado `browser.py` para iniciar `/usr/bin/google-chrome-stable` como processo independente e anexar Playwright por CDP na porta local 9222. Commit `4bd332ee`. O build inicial falhou por uma verificação antiga de `channel='chrome'`; corrigida em `modal_app.py` (`c6e40e7f`). Deploy aprovado na execução `45084191959`; usuário confirmou que o navegador abriu.
2. **Interação visual no Chrome** — alterado `view.html` para remover controles auxiliares e ajustar cliques, rolagem e coordenadas da captura. Commits `1e690d0d`, `ca35a460`. Usuário confirmou que o clique passou a funcionar.
3. **Botões básicos de teste** — alterados `src/components/auth/FlowBrowserAccounts.tsx` e `supabase/functions/hist-flow-browser/index.ts` para ações `health` e `verify` de Histórias. Commits `2ece66f532`, `a22bc91dd9`; Supabase Edge Function v11 publicada. Ações de diagnóstico não geram vídeo.
4. **Persistência de login — primeira tentativa** — Chrome passou de `/tmp/historias-chrome-profile` para `/persist/chrome-profile` em volume Modal por usuário, commits `9e632d9d`, `403f99de`. Deploy `45089991239` aprovado, mas **execução real regrediu**: navegador retornou HTTP 503 `browser_start_failed` e, depois de melhorar o diagnóstico, `browser_start_timeout`. O volume com perfil ativo foi a principal alteração suspeita; não foi comprovada a exceção interna do Chrome.
5. **Teste de robô com prompt/imagens** — adicionados campos de prompt, até três imagens, consentimento para geração e botão de iniciar teste à interface de Histórias (`d0ebccb60b`). Adicionada ação `run-test` no `browser.py`, `modal_app.py` e Edge Function; reaproveitadas rotinas de `flow_diagnostics.py` para referências e seta de geração. Commits `508c107114`, `881bf6e9a3`, `3dcf335e`, `b25b49b955`. Edge Function v12 publicada. **Não há validação de ponta a ponta da geração.**
6. **Falhas de sintaxe no navegador** — execuções Modal `45090719340`, `45090765675` falharam com `SyntaxError` em `browser.py`, causado por bloco de upload truncado/duplicado. Correções `ae723f071f`, `ce2089ca` removeram o trecho residual; execução `45090969720` passou.
7. **Diagnóstico da inicialização** — commit `493ea1ed` alterou tratamento de falhas para distinguir `sandbox_creation_failed`, `browser_process_stopped`, `browser_start_timeout` e `browser_restore_failed`. Usuário reportou `browser_start_timeout`, indicando ausência de resposta HTTP do processo durante o prazo.
8. **Correção de arquitetura do perfil — atual** — commit `bfd2b465`: Chrome voltou a usar perfil local `/tmp/historias-chrome-profile`, como na versão que abria; dados de autenticação do contexto Playwright passam a ser restaurados de `/persist/google-session.json` e gravados periodicamente no volume Modal isolado. Evita manter banco SQLite e arquivos de lock do Chrome diretamente no volume. **Pendente validar abertura real, restauração de login após encerramento e geração com prompt/imagens.** O estado persistido contém cookies/tokens de sessão; nunca registrar seu conteúdo em logs, GitHub ou respostas.

## Diagnóstico e validações necessárias
- Confirmar que o deploy de Histórias passou na GitHub Action e que o Chrome abre na interface.
- Fazer login uma vez, aguardar salvamento, encerrar e reabrir para verificar persistência. O Google pode exigir autenticação novamente por segurança ou expiração.
- Validar sequência do robô separadamente: prompt, 1 imagem, 2 imagens, 3 imagens, seleção de referências, configurações, clique em Gerar e eventual download. Não declarar etapas não testadas como aprovadas.
- Preservar totalmente o robô de Produtos; evitar alterações em `executors/google-flow/` e arquivos de upload de Produtos.
- Nunca registrar segredos, cookies, dados pessoais ou links de sessão no histórico.

## 22/11/2026 — timeout persiste após restauração do perfil local
- Usuário voltou a reportar HTTP 503 `browser_start_timeout` mesmo após o deploy bem-sucedido `45092447443`.
- Revisão: `browser.py` só libera a rota de saúde após Chrome, CDP, interceptação de rotas, restauração de cookies e página ativa. Um bloqueio nessas operações não era distinguido do timeout externo de 35 tentativas.
- Commit `91202729`: telemetria de inicialização sem dados sensíveis (`display_ready`, `chrome_launched`, `cdp_connected`, `route_ready`, `browser_ready`), timeout de 8s para operações Playwright críticas e restauração de cookies. O processo do Chrome continua em perfil local, com sessão salva em volume por usuário.
- Commit `5146706b`: janela de saúde ampliada para 65 tentativas e log fixo de timeout. **Não há confirmação de que a falha tenha sido resolvida**; é necessário observar a execução real e logs do Modal.
- Não alterar Produtos. Nunca registrar cookies ou tokens nos logs.

## 22/11/2026 — Reversão para a versão comprovadamente funcional
- Comparação direta no GitHub: commit `ca35a460` tinha `browser.py` com `--user-data-dir=/tmp/historias-chrome-profile` e `modal_app.py` **sem volume Modal**. A abertura do Chrome e cliques tinham sido confirmados pelo usuário nessa fase.
- Commit `403f99de` introduziu a montagem `volumes={'/persist': ...}` e mudou o perfil Chrome para `/persist/chrome-profile`. Após a alteração, o usuário começou a reportar `browser_start_failed` e `browser_start_timeout`; os builds verdes não comprovavam a inicialização real.
- **Correção de recuperação**: commit `1507e858` restaurou integralmente `executors/robo_historia_flow/browser.py` ao conteúdo da versão funcional `ca35a460`. Commit `05832a5a` removeu a montagem de Volume da criação de Sandbox no `modal_app.py`.
- **Impacto conhecido**: a restauração de `browser.py` remove temporariamente a ação de teste `run-test` que havia sido acrescentada depois; a interface ainda contém o botão, mas esse fluxo não deve ser considerado funcional até nova integração validada. O login Google também não fica garantidamente persistido entre Sandboxes nesta reversão; a recuperação da abertura vem primeiro.
- Não foi realizada exclusão de volumes nem de dados anteriores. Não alterar arquivos do robô de Produtos.
- **Validação pendente**: GitHub Action de deploy e, principalmente, abertura real do Chrome pelo usuário. Se ainda houver timeout, coletar logs do Sandbox para identificar a etapa de boot.

## 22/11/2026 — Zoom do navegador em 90%
- Solicitação: reduzir zoom do Chrome de Histórias para 90%.
- Commit `f07a2fb5`: adicionada uma única tecla `Control+-` após a criação da página no `browser.py` (Chrome 100% → 90%). Sem mudanças no tamanho do Xvfb, captura remota, volume ou robô de Produtos.
- Pendente confirmar visualmente após deploy; atalho depende de o Chrome iniciar no zoom padrão.

## 22/11/2026 — Zoom ajustado para 80%
- Commit `9e455bbd`: no `executors/robo_historia_flow/browser.py`, adicionado segundo atalho `Control+-` para reduzir o zoom do Chrome de 90% para 80% após iniciar a página.
- Não alterado o fluxo de autenticação, o armazenamento de sessão ou o robô de Produtos. Aguardando validação visual após deploy.

## 22/11/2026 — Correção de persistência Google no navegador de Histórias
- Auditoria de rotas: frontend `FlowBrowserAccounts.tsx` (aba Histórias) → Supabase `hist-flow-browser` → Modal `meu-vendedor-historia-flow` → Sandbox `executors/robo_historia_flow/browser.py`. Produtos usa componente independente.
- Causa confirmada: ação `save` existia no navegador e executor, mas não era exposta pela função Supabase nem acionada pelo frontend; inicialização Modal usava apenas cookies enviados na requisição, que nunca eram fornecidos.
- Implementado: `modal.Dict` exclusivo de Histórias, criptografia AES-256-GCM com chave derivada do segredo do executor e identificador do usuário, salvamento explícito e no encerramento, restauração na inicialização, botão `Salvar login Google` e cópia automática a cada 45 segundos enquanto aba Histórias estiver aberta.
- Edge Function `hist-flow-browser` publicada diretamente no Supabase como versão 13; Modal e Cloudflare dependem da conclusão dos workflows.
- Limitação: cookies não garantem persistência de toda a sessão Google, que pode depender de outros dados do navegador e de validação pelo Google. Confirmar com teste de reabertura real, não apenas build verde. Nenhuma alteração no robô de Produtos.

## 22/11/2026 — Página modal.host sem resposta
- Usuário reportou `Nenhum dado foi enviado` ao abrir URL de túnel `*.modal.host` após alterações de persistência de login.
- Diagnóstico estático: o Sandbox de Histórias estava configurado com `timeout=600`, `idle_timeout=120` e a referência da sessão expira após 600 segundos. Isso pode invalidar links de visualização; não foi comprovado que é a única causa do erro relatado.
- Commit `764c3f34`: alterados apenas os limites do Sandbox de Histórias para `timeout=3600`, `idle_timeout=900`, e expiração de referência para 3600 segundos. Nenhum código do robô de Produtos modificado.
- A URL anterior não deve ser reutilizada: abrir nova sessão pelo Meu Vendedor após deploy. Ainda falta validação da tela remota e do login restaurado.

## 23/11/2026 — Zoom fixo 80% e diagnóstico de sessão Google
- Inspeção do Chrome de Histórias confirmou `--user-data-dir=/tmp/historias-chrome-profile`: diretório temporário, não há limpador de cache explícito no código, mas o perfil desaparece quando o Sandbox é destruído. O salvamento anterior persistia apenas cookies; isso não equivale ao perfil autenticado completo.
- A abordagem anterior de zoom com dois atalhos `Control+-` não garantia execução sem foco no Chrome. Substituída por zoom CSS explícito de 80%, aplicado no documento atual, em novas abas e a cada carregamento de documento via script de inicialização. Isso é zoom da página do Flow, não zoom da barra do Chrome; precisa confirmação visual no ambiente.
- Proteção para não sobrescrever o cofre de cookies Google quando o navegador não contém cookies elegíveis.
- Não alterar arquivos do robô de Produtos. Persistência plena do login ainda requer validação e possivelmente perfil Chrome persistente sem regressão na inicialização.

## 23/11/2026 — Auditoria profunda: perfil Chrome e enquadramento da tela
- Confirmado no `browser.py`: `--user-data-dir=/tmp/historias-chrome-profile` é o argumento responsável pelo perfil temporário; não há rotina explícita de limpeza de cache.
- Implementada cópia criptografada AES-GCM do perfil Chrome para `/persist/chrome-profile.enc`, em volume Modal por usuário. Chrome continua usando `/tmp` durante a execução para evitar o bloqueio anterior de iniciar diretamente sobre volume. Na inicialização o perfil é restaurado; no encerramento pelo botão Encerrar, o Chrome é fechado e seu perfil é salvo. Cookies antigos não sobrescrevem um perfil restaurado.
- A persistência depende de confirmação real de commit do volume Modal e de teste de reabertura; não foi validada em sessão autenticada. Encerramento abrupto ou expiração sem Encerrar podem não salvar alterações recentes.
- `view.html`: imagem remota ajustada para caber em 100dvh, evitando barra de rolagem externa para visualizar o botão Novo projeto. Mapeamento de cliques mantém coordenadas calculadas a partir da imagem real; robô de Produtos intocado.
- É necessário validar deploy Modal e teste real de login/reabertura e botão Novo projeto antes de considerar concluído.

## 23/11/2026 — Zoom Histórias ajustado para 90%
- A pedido do usuário, alterado somente o zoom do conteúdo do Flow de Histórias de 80% para 90% (`browser.py`).
- Mantido o enquadramento automático da tela remota (`view.html`), sem alterar coordenadas de cliques, perfil Google ou robô de Produtos.
- Commit: `81251edc`. Validar publicação Modal e visualização antes de considerar concluído.

## 23/11/2026 — Integração do teste do robô de Histórias ao Chrome próprio
- Diagnóstico confirmado: botão frontend enviava `run-test` para Supabase/Modal, mas o `/rpc` do Chrome de Histórias não implementava a ação; o executor retornava falha.
- Adicionada ação `run-test` no Chrome isolado de Histórias, com validação de prompt, até três imagens e consentimento explícito. Integração com os auxiliares clonados `flow_diagnostics.py`: criar projeto, localizar campo, upload, direitos de imagem, aguardar, incluir referências, verificar 9:16 e saída única, acionar gerar uma vez e observar confirmação.
- Corrigido limite de payload do `/rpc` para imagens codificadas; corrigidos erros de sintaxe identificados nos workflows anteriores. Não foram alterados arquivos do robô de Produtos.
- Status: aguardando validação do workflow e teste real do Flow; não considerar funcionamento comprovado apenas pelo commit.

## 23/11/2026 — Auditoria de clonagem, zoom 100% e erros do teste
- Comparados diretamente `executors/google-flow/flow_diagnostics.py` e `executors/robo_historia_flow/flow_diagnostics.py`: arquivos idênticos, 43.493 caracteres, mesmo blob SHA GitHub. Isso comprova a cópia da biblioteca de diagnóstico, não a integração integral do robô.
- Os `modal_app.py` diferem (Produtos 38.836 caracteres, Histórias 44.451); Histórias conserva parte do executor legado e possui novo Chrome próprio. A nova implementação de `run-test` não replica todos os caminhos de recuperação do treinamento original. Download MP4 não foi comprovado integrado.
- Zoom do conteúdo Flow atualizado de 90% para 100%, preservado ajuste de enquadramento de `view.html`.
- Falhas HTTP 400/409 do Chrome durante `run-test` antes eram transformadas em `browser_inspection_failed` e então `hist_flow_executor_unavailable` na Edge Function. Agora o gateway retorna código de etapa seguro, distinguindo falha do robô de indisponibilidade de executor.
- Status: alterações enviadas, requerem deploy e validação real no Flow. Produtos intocado.

## 23/11/2026 — Robô de Histórias parava após Novo projeto
- Usuário observou clique em Novo projeto seguido de mensagem enganosa `Teste executado até a etapa: browser`.
- Causa identificada no código: após clicar Novo projeto, executor aguardava 2,2s e inspecionava o campo de prompt apenas uma vez; carregamento assíncrono do editor podia resultar em `prompt_field_not_unique`.
- Correção: aguardar URL do projeto por até 15s, fazer leituras repetidas do campo durante até 10s, incluir `data-testid` na identificação, preservar o código original do robô de Produtos.
- Tratamento de erros de Histórias e interface atualizado para exibir etapa e motivo real (`Teste interrompido`) em vez de anunciar teste executado.
- Estado: commits publicados no repositório, implantação e teste real pendentes de validação. A cópia integral do treinamento não significa que todas as etapas já estejam reproduzidas no novo Chrome.

## 23/11/2026 — Continuação do espelhamento do robô de Produtos
- Modal e produção do commit `fc38fcc3` confirmados com Actions verdes 45132226256 e 45132226181.
- Ajustada no Chrome isolado de Histórias a confirmação de direitos de uso por imagem para corresponder ao fluxo treinado: botão Concordo com nome exato, até 12 verificações por imagem com intervalos de 350 ms, pausa entre confirmações e erro específico quando o diálogo não puder ser resolvido.
- Corrigido gateway para devolver `image_rights_dialog_unresolved` em vez de mascarar a falha.
- A biblioteca `flow_diagnostics.py` continua idêntica à de Produtos; ainda não foi feita validação real ponta a ponta, nem espelhamento integral de todo o controlador original. Produtos permanece intocado.

## 23/11/2026 — Continuação após deploy aprovado c8d2fc82
- Confirmado deploy Modal de Histórias com sucesso no run 45134683913.
- Detectado defeito adicional no clone: expressões regulares de `Fazer upload`, `Upload` e `Concordo` tinham barras invertidas duplicadas em raw strings, impedindo a correspondência com os controles reais. Corrigidos os seletores no executor isolado.
- Removida a espera fixa de 2,2s após Novo projeto; agora a navegação para `/project/` é aguardada explicitamente antes de procurar o editor.
- O teste real de 1, 2 e 3 imagens e geração ainda depende de execução autenticada no Chrome; nenhuma mudança no robô de Produtos.

## 23/11/2026 — Auditoria consolidada do executor isolado de Histórias
- Comparados `browser.py`, `modal_app.py` e `flow_diagnostics.py` com a arquitetura do executor treinado de Produtos; sem editar `executors/google-flow/`.
- Confirmada barreira antes de gerar: referências devem ter `verified=True` quando imagens forem enviadas.
- Corrigido retorno falso de sucesso: clicar na seta do Flow não comprova vídeo MP4. A resposta agora distingue erro visível, aprovação de créditos pendente e envio sem confirmação de geração; `generated` permanece falso nesses estados.
- Expostos somente códigos de erro seguros de projeto e consentimento de imagens no controlador Modal.
- Acrescentado teste de regressão para não reportar vídeo gerado antes da confirmação.
- PENDENTE: aprovação real de créditos, detecção de vídeo pronto, download 720p, retorno MP4 por cena e validação no Chrome autenticado; não declarar automação ponta a ponta concluída.

## 23/11/2026 — Retorno de MP4 na interface Histórias
- Reutilizada a estrutura existente `mv_story_clips` e bucket privado `mv-story-clips` com identificação por projeto e cena.
- `StoriesStudio.tsx` consulta clipes do projeto ao abrir e permite atualizar, reproduzir e baixar o MP4 da cena correspondente (commits `3da92144`, `e622f7f2`).
- Esta entrega é a camada de exibição e recuperação do vídeo já armazenado; não equivale à captura automática no Flow nem ao upload pelo executor. Integração Modal → Storage e confirmação real do MP4 ainda pendentes.
- Não houve alteração no robô de Produtos.
