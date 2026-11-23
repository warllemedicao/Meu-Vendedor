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
