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

## Treinamento B independente (24/11/2026, implementação em branch)

O robô de Histórias já possui a cópia imutável do treinamento original em `flow_video_download.py`. Para recuperar o teste com vídeo pronto sem depender de `generation_watch`, foi criado o adaptador **independente** `story_download_training_b.py` e a ação protegida `train-download` na ponte `compat_control.py`.

A nova opção da interface chama `hist-flow-browser` com `downloadConfirmed: true` somente após confirmação explícita. Ela não envia prompt, referências, imagens nem solicita geração. Exige navegador de Histórias ativo, conta proprietária válida, exatamente uma aba de projeto Google Flow e vídeo existente; o treinamento original abre o primeiro vídeo visível, procura o download no editor, seleciona 720p e verifica que um MP4 novo apareceu em Downloads.

**Importante:** o teste de download não guarda automaticamente o MP4 na biblioteca do Meu Vendedor, apenas confirma sua chegada ao Chrome. Para transferência e associação ao roteiro será necessário trabalho posterior, separado e autorizado. O treino de geração, o perfil Google, o Secret, `app.py`, `flow_references/` e o `flow_video_download.py` original não foram alterados.

Origem histórica: `browser-service/app.py` no commit `fe614cf41ede9bc4875216ffd16381864ffce873`, rota `/session/video/train-download`, e `flow_video_download.py` no commit `8e661568685358f4ec25d91eaa645119407076e2`. A versão atual havia bloqueado treino independente exigindo `generation_watch.active/ready`; a nova ação bypassa **somente essa dependência da geração**, sem contornar login nem autorização de usuário.

A execução end-to-end do download ainda **não foi comprovada**; verificar testes, publicação Supabase, Modal e frontend, e depois realizar teste supervisionado com MP4 previamente concluído. Nenhuma geração de vídeo foi feita por esta mudança.

## Atualização 24/11/2026 — sincronização com executor de Histórias publicado

A última integração A+B implantada em Modal foi recuperada do commit `4f8d4c15727b908908324adb70de7b7110c5c43b` porque o arquivo `compat_control.py` da main estava em versão anterior e a main não tinha `story_auto_chain.py` e o seletor B adicional. A integração `run-test` e `scene-generate` chama o mesmo `/session/stage` treinado; somente `scene-generate` aguarda quatro segundos extras antes do clique Gerar, por exigência de produto, além de incluir controle de tarefa e desligamento automático.

No reparo, o navegador é considerado encerrado apenas após confirmação explícita `/session/status running=false`. Ambas as chamadas registram métricas seguras de viewport, zoom e quantidade de abas antes da busca do controle Gerar, sem registrar prompts ou dados de conta. `app.py`, `flow_references` e `flow_video_download.py` continuam sem alteração.

Validações: [CI #45449668886](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45449668886) e [deploy Modal #45450170810](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45450170810) concluídos com sucesso, sem consumir créditos de vídeo. A falha `flow_generate_button_unverified` ainda exige diagnóstico visual/telemetria em uma execução real; deploy não é prova de geração bem-sucedida.
