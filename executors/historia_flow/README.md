# Robô História Flow — reconstrução por cópia fiel

**Origem:** `browser-service/` da branch `feat/navegador-proprio-chromium`, commit `8e661568685358f4ec25d91eaa645119407076e2`.

**Objetivo:** transportar o robô de Produtos já treinado para uma pasta e uma aplicação Modal independentes. Os arquivos centrais foram copiados usando os SHA de blobs do Git; seu conteúdo não foi reinterpretado nem reescrito. `PARIDADE.json` registra os hashes esperados e os testes os conferem. Arquivos Python preservam o nome interno, pois o isolamento é pelo diretório, serviço Modal e volume; renomeá-los quebraria imports relativos e impediria uma cópia byte a byte.

## Estrutura
- `app.py`: controlador original treinado, **idêntico** à origem.
- `flow_references/single_image.py`, `two_images.py`, `three_images.py`: seleções treinadas, **idênticas**.
- `flow_video_download.py`: rotina original de download, **idêntica**.
- `modal_app.py`: único arquivo funcional com alterações necessárias nos nomes de aplicação/Secret/Volume.
- `AGENTS.md`: regras obrigatórias para impedir novo treinamento do zero.
- `PARIDADE.json` e `tests/test_parity.py`: prova automatizada de cópia. O teste herdado `tests/test_api.py` teve apenas a expectativa obsoleta de `chromium` corrigida para `chrome`, sem alteração do executor.

## Identificadores de Histórias preservados
Aplicação Modal: `meu-vendedor-historia-flow`. Secret Modal: `mv-historia-flow-control`. Credenciais nomeadas: `HIST_MODAL_TOKEN_ID`, `HIST_MODAL_TOKEN_SECRET`, `HIST_FLOW_EXECUTOR_SECRET`, `HIST_FLOW_EXECUTOR_URL`. A base treinada usa `MV_BROWSER_CONTROL_SECRET` e `MV_BROWSER_PUBLIC_ORIGIN`; a implantação precisa injetar esses nomes **apenas no serviço isolado**. Novo volume independente: `mv-historia-flow-profile`. Secret e Dict antigos são apenas nomes históricos e não são excluídos automaticamente no Modal.

## Estado / limitações
**Cópia do código não significa serviço pronto para uso no site.** A interface `hist-flow-browser` atual espera `/control`; o original treinado usa `/session/start`, `/session/stage`, `/session/view-ticket` etc. A ponte separada `compat_control.py` adapta o contrato, mas é necessária validação end-to-end com o endpoint real antes de desligar o executor anterior. A implantação deve permanecer manual até o adaptador estar concluído. Sessões antigas não são importadas entre volumes; novo login autorizado pode ser necessário. Nenhum vídeo gerado nem download MP4 foi confirmado neste processo.

## Testar
```bash
python -m unittest discover -s executors/historia_flow/tests -v
python -m compileall -q executors/historia_flow
```

**Não usar a implementação anterior `executors/robo_historia_flow/` como fonte.** Nunca inserir secrets, tokens, cookies ou dados de sessão nos arquivos do Git.

## Ponte de compatibilidade (somente interface)
`compat_control.py` expõe a API antiga `POST /control` e a entrada `/view`, mapeando-as para o serviço original, sem modificar `app.py`. A ponte fixa o primeiro `userKey` autorizado em arquivo privado do volume, bloqueando outros usuários. O comando Salvar encerra o Chrome e confirma persistência pelo Volume; não existe mais autosave em 45 segundos. A geração é reportada apenas como submetida, nunca como MP4 concluído. Testar em Modal antes de ativar a publicação manual.

## Publicação da reconstrução (2026-11-23)

A função Modal será denominada `gateway` para preservar o endereço de Histórias previamente confirmado pelo usuário: `https://proelite-gil4--meu-vendedor-historia-flow-gateway.us-east.modal.run`. Não adicionar Secret de origem no GitHub; a origem é pública e consta somente no workflow de Histórias. Reaproveitar exclusivamente os três Secrets existentes `HIST_MODAL_TOKEN_ID`, `HIST_MODAL_TOKEN_SECRET` e `HIST_FLOW_EXECUTOR_SECRET`. O deploy executa testes de fidelidade e verifica que `/control` responde HTTP 401 sem autorização. Validação pública 401 não substitui teste com login e vídeo.

## Evidência de implantação remota

Em 23/11/2026, GitHub Actions `45274711108` concluiu o deploy da função `gateway` no Modal, com saída `App deployed` e teste público `POST /control` HTTP 401 sem Authorization. A origem exata foi mantida; a Edge Function `hist-flow-browser` estava ativa no Supabase. O smoke autenticado `GET /health` roda na validação da branch. **Não testados:** login Google, vídeo real, geração e download MP4 em Histórias. A implantação do Modal não publica o frontend Cloudflare; isso exige merge/testes e workflow de produção.

## Publicação confirmada em produção — 23/11/2026

- Código integrado em `main` pelo [PR #24](https://github.com/warllemedicao/Meu-Vendedor/pull/24), commit `344283df7f7f1f55a61117bb045e1aff7e282976`.
- Modal Histórias `meu-vendedor-historia-flow` implantado por [Actions #45274711108](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45274711108), endereço `https://proelite-gil4--meu-vendedor-historia-flow-gateway.us-east.modal.run`; endpoint `/control` sem bearer responde HTTP 401; health autenticado aprovado em [#45275486426](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45275486426).
- Frontend `meu-vendedor` publicado no Worker Cloudflare com validação completa e teste HTTP por [Actions #45275875652](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45275875652).
- Não foi criado Secret adicional no GitHub; reutilizados `HIST_MODAL_TOKEN_ID`, `HIST_MODAL_TOKEN_SECRET`, `HIST_FLOW_EXECUTOR_SECRET`. Mantida a URL existente para não exigir atualização da variável `HIST_FLOW_EXECUTOR_URL` no Supabase, cujo valor não foi diretamente inspecionado.
- A função Supabase `hist-flow-browser` estava `ACTIVE` v13, porém o fluxo autenticado da Edge até o Modal **não foi testado com JWT do usuário**. O navegador do novo volume ainda exige validação de persistência real do login, 1/2/3 referências, geração e download MP4. Nenhum vídeo foi gerado nesta entrega. Respeitar a elegibilidade e os limites de idade exigidos pelo Google Flow.

## 23/11/2026 — Correção de visualização e diagnóstico do robô de Histórias

- Evidência concreta: a tela integrada do Chrome tinha iframe fixo `h-[480px]`, comprimindo o desktop interno de 1280×800. Criado botão **Ampliar navegador / Voltar à página** que expande o **mesmo iframe** sem alterar viewport, zoom, coordenadas, módulos de seleção de 1/2/3 imagens ou robô de Produtos.
- Em `23/11/2026 19:21 BRT`, consulta a `function_edge_logs` no Supabase mostrou `hist-flow-browser` HTTP 502 ao enviar 3 imagens, seguida de POST HTTP 200. Isso não identifica o seletor culpado; pode ser falha interna do estágio do Flow. O serviço antigo mascarava erro do controlador como `hist_flow_native_operation_failed`; a Edge Function também descartava o detalhe.
- Adicionados códigos diagnósticos estritamente permitidos por regex e persistência apenas de códigos, sem conteúdo de página ou credenciais. O relatório do frontend passa a exibir `Modal HTTP` e `executorDetail` quando retornados, para permitir nova análise sem reescrever seletores treinados.
- Branch `fix/historias-viewer-diagnostics-20261123`. Validar CI e deploys Modal, Edge Function e Cloudflare separadamente. **Nenhuma geração MP4 foi realizada na investigação.**

## 23/11/2026 — Rastreio de cliques do robô Histórias: 409 com código da etapa

- A falha relatada `hist_flow_native_operation_failed (Modal HTTP 409)` ocorre depois que a Edge Function recebe um 409 do Modal. O controlador treinado em `executors/historia_flow/app.py` retorna códigos específicos (`new_project_button_not_found`, `flow_project_not_active`, `prompt_field_not_unique`, `flow_interaction_failed` etc.) e mantém últimos eventos `stage_started`, `click_new_project`, `stage_failed`. A ponte anterior descartava os códigos sem prefixo `flow_` e interrompia a leitura do histórico quando a etapa falhava.
- Mudança SOMENTE na ponte `compat_control.py`, Edge Function `hist-flow-browser` e painel `FlowBrowserAccounts.tsx`: allowlist explícita dos códigos do treinamento; em erro consulta `/session/status`, entrega eventos sanitizados, `lastAction`, `stage`, `failed`, `detail` com resposta estruturada (sem HTTP 502 genérico para falhas controladas). Relatório legível em português, preservando código, horário e a distinção entre tentativa de clique e clique efetivamente confirmado.
- `click_new_project` é emitido ANTES de `candidate.click()`, logo não significa que o clique ocorreu com sucesso. `flow_project_not_active` significa que o editor não foi confirmado após tentativa; pode decorrer de carregamento, mudança de interface, seleção, nova aba ou timeout. O iframe do Meu Vendedor **não** determina o viewport CDP da sessão.
- Testes simulam falha antes de localizar o botão, erro de navegação depois de marcar clique, e sanitização de mensagens potencialmente sensíveis. Código treinado, módulos `single_image.py`, `two_images.py`, `three_images.py`, perfis Google e Produto mantidos.
- Evidência externa: Supabase `hist-flow-browser` retornou HTTP 502 em 23/11/2026 22:48:33Z, após resposta 200 às 22:47:35Z. Os logs do Supabase não identificam qual seletor falhou; a instrumentação detalhada ainda depende de novo teste controlado na conta autorizada.
- Estado de entrega: código em branch `fix/hist-flow-409-click-trace-20261123`; não considerar implementado/publicado antes dos workflows de CI, deploy do Modal isolado, função Supabase e frontend Cloudflare. Nenhuma geração foi iniciada nesta correção.

## 23/11/2026 — Ajuste isolado do submenu Padrões de vídeo (novo layout Flow)

- Evidência enviada pelo usuário: nas capturas, `Configurações do agente` mostra `Nunca` e o cartão `Padrões de vídeo`; esse cartão abre uma subpágina com proporção 16:9 selecionada, 9:16 disponível e uma seta de retorno. A sequência pedida é abrir `Padrões de vídeo`, selecionar e verificar `9:16`, voltar à página de configurações e voltar ao compositor. **Não** modificar modelo `Veo 3.1 - Lite`, `x1`, configurações de imagem nem outras etapas.
- A função original `configure_flow_agent` de `app.py` era específica da interface antiga: procurava imagem e vídeo na mesma página e exigia `Salvar`. Para preservar **exatamente** o robô treinado, não foi alterado `app.py`, `flow_references/` ou `flow_video_download.py`.
- Adicionado adaptador **somente de Histórias** `executors/historia_flow/story_video_settings.py`, carregado em `modal_app.py` por substituição da função `browser_service.configure_flow_agent` no módulo carregado. Mantém `Nunca`, navega a `Padrões de vídeo`, clica e verifica 9:16 por estado acessível/contraste dos controles e retorna duas vezes, conferindo as páginas. Eventos fixos para rastreio. Não seleciona modelo/quantidade, não altera zoom, perfil, cache, login ou Produtos.
- A interface Google Flow pode mudar sem aviso. A verificação automatizada de dom/seletores precisa ser confrontada com execução no navegador autenticado; builds verdes não certificam clique real, configuração ou vídeo gerado. Fail-closed com códigos `flow_settings_...` já reconhecidos pelo diagnóstico.
- Tests: verificar paridade do clone, compilação Python, frontend e CI da branch. Fluxo de release isolado mantém o nome de Modal e secrets existentes.
- Estado: branch `fix/historias-video-settings-submenu-20261123` preparada; validar CI e publicar separadamente antes de declarar conclusão, sem consumir créditos em testes automatizados.

