# PONTO DE RESTAURAÇÃO — produtos_video_fow

**Data:** 2026-11-25 (Brasil)  
**Projeto:** Meu Vendedor — Google Flow de Produtos  
**Backup imutável de referência:** `backup/produtos_video_fow-20261125` (não usar para desenvolvimento cotidiano)  
**Commit exato do código preservado:** `9c4597fd2fef579af1b17b26fbe1e48eef77aa9b`  
**Origem:** `feat/navegador-proprio-chromium`  
**Escopo:** exclusivamente **Produtos**; não modificar `executors/historia_flow/` ou serviços, sessões e perfis de Histórias.

> **Precisão obrigatória:** esta ramificação guarda um retrato completo dos **arquivos Git versionados** no commit acima. Não é uma comprovação de que *todo* o treinamento está funcional. Ao criar este backup, a interface de visualização do Chrome de Produtos ainda apresentava desconexões. O último código de visualização inclui uma alteração experimental em `viewer_socket` que precisa de validação real. Este marco é um ponto de restauração de **código e histórico técnico**, com checkpoints anteriores documentados — não um backup do perfil Google nem um selo de estabilidade integral.

## 1. Como recuperar este ponto

- Referência de código **antes da documentação do backup:** `9c4597fd2fef579af1b17b26fbe1e48eef77aa9b`.
- Se for preciso recuperar arquivos, **comparar primeiro** com o commit de destino e restaurar **apenas** os arquivos necessários. Não fazer merge/revert amplo desta ramificação sobre `main`, pois também contém o restante do repositório no momento da captura.
- Recuperação seletiva via Git, após criar uma ramificação de manutenção e preservar mudanças locais:

```bash
git fetch origin
git diff origin/feat/navegador-proprio-chromium 9c4597fd2fef579af1b17b26fbe1e48eef77aa9b -- prod_flow/
git restore --source=9c4597fd2fef579af1b17b26fbe1e48eef77aa9b -- prod_flow/app.py
# Usar git restore apenas sobre o arquivo ou trecho autorizado.
# NÃO executar um deploy automaticamente ao apenas inspecionar/restaurar.
```

- Para comparar a versão com **visualizador anterior à última alteração**, consultar `68bc6a60e5b0f89ceae42bb0c584055b74ac6c33`. O diff `68bc6a60...9c4597fd` alterou **somente** `prod_flow/app.py` (rota `/viewer/ws`) e adicionou `prod_flow/tests/test_viewer_recovery_contract.py`.
- Para conferir o **marco de geração observada** antes das alterações posteriores: `33bf0eba48fa2c264f8306b03a996659f38ea11e`. A execução real com **uma imagem** em 25/11 às 02:35 registrou prompt preenchido, referência incluída, configurações confirmadas, clique Gerar e vídeo novo detectado. **O download falhou**, portanto esse marco tampouco comprova ponta a ponta.
- Outro marco: `625ad1f1f1e91a25c0242ff70c936750818a6079`: a biblioteca de imagens abriu após o clique no botão `+`, segundo o print do responsável. É a referência a preservar para o seletor `Add ingredients`.
- Backups antigos independentes permanecem: `backup/robo-google-flow-treinado-20261118`, `backup/flow-salvar-gerar-aprovado-2026-11-18`, `backup/pre-download-chrome-2026-11-18` e `backup/marco-tudo-funcionando-2026-11-18`. Não substituem este snapshot; seus estados e capacidades são de fases anteriores.

## 2. Arquitetura e isolamento

- **Código do executor:** `prod_flow/` (antes `browser-service/`), Python 3.12, FastAPI, Playwright/CDP, Chrome oficial, noVNC + Xvfb + x11vnc + websockify.
- **Arquivo do servidor:** `prod_flow/app.py`.
- **Infraestrutura Modal:** `prod_flow/modal_app.py`; app `meu-vendedor-private-browser`; endpoint de produção configurado no workflow `https://warllemedicao--meu-vendedor-private-browser-browser-gateway.us-east.modal.run`.
- **Perfil persistente de Produtos no Modal:** volume `mv-private-browser-profile`, montado em `/data/browser`. **Dados deste volume não estão neste backup Git.**
- **Ponte Supabase de Produtos:** `supabase/functions/private-browser/index.ts`; exige autenticação do usuário proprietário e encaminha chamadas privadas ao serviço Modal.
- **Interface do Meu Vendedor:** `src/components/auth/PrivateBrowserConnection.tsx` (na ramificação de produção `main`). Controles Iniciar, Abrir tela, Encerrar, teste com 1–3 imagens, autorização explícita de geração, monitor de vídeo, download.
- **Deploy automático de alterações no executor de Produtos:** `.github/workflows/deploy-private-browser-modal.yml` apenas em push na ramificação `feat/navegador-proprio-chromium` ou disparo manual. Criar este backup em `backup/` **não executa deploy de Produtos**.
- **Validação:** `prod_flow/tests/`, `prod_flow/requirements.txt`, `prod_flow/Dockerfile`; workflow de validação do navegador de Produtos. Testes automatizados e smoke de segurança não substituem teste visual do Flow.
- **Isolamento absoluto:** `executors/historia_flow/`, as Edge Functions de Histórias e seus perfis/volumes/segredos não são parte do robô de Produtos e não podem ser alterados para restaurar Produtos.

## 3. Mapa dos arquivos relevantes para restauração

| Arquivo | Função |
| --- | --- |
| `prod_flow/app.py` | Inicialização/encerramento do Chrome, VNC/WebSocket, aprendizado, upload, configurações, clique Gerar, estado de geração e APIs |
| `prod_flow/visual_plus.py` | Detecção visual auxiliar do `+` |
| `prod_flow/flow_references/single_image.py` | Estratégia de uma imagem |
| `prod_flow/flow_references/two_images.py` | Estratégia de duas imagens |
| `prod_flow/flow_references/three_images.py` | Estratégia de três imagens |
| `prod_flow/flow_video_download.py` | Seleção do vídeo concluído, localização de download e resolução 720p |
| `prod_flow/modal_app.py` | App Modal, dependências, volume e ciclo de vida |
| `prod_flow/requirements.txt`, `prod_flow/Dockerfile`, `prod_flow/supervisord.conf` | Dependências e imagem/processos locais |
| `prod_flow/tests/` | Contratos e testes automatizados |
| `supabase/functions/private-browser/index.ts` | Ponte privada da API de Produtos |
| `src/components/auth/PrivateBrowserConnection.tsx` | UI de Produtos; recuperar da revisão adequada da `main` se necessário |
| `.github/workflows/deploy-private-browser-modal.yml` | Validação e publicação automatizada de Produtos |

**Atenção:** o snapshot é do commit da ramificação de Produtos. Como a interface foi publicada em `main` separadamente, a UI de produção deve ser restaurada pelo commit de `main` pertinente, após comparação. Não supor que arquivos em ramificações diferentes estejam sincronizados.

## 4. Sequência de treinamento acordada (não modificar sem autorização)

1. Iniciar o Chrome **Produtos** e abrir sua tela; usuário controla login e mantém a própria sessão.
2. Receber prompt + 1, 2 ou 3 imagens; suportar português/inglês nos nomes atuais do Google Flow.
3. Clicar no `+` do compositor (tooltip `Add ingredients`; compatibilidade `Add elements` / `Adicionar elementos`), abrir biblioteca e selecionar `Carregar mídia` / `Fazer upload` / `Upload`.
4. Inserir todas as referências; confirmar direitos de uso quando exigido; selecionar exatamente as imagens enviadas e `Incluir no comando` / `Add to prompt`.
5. Acessar **Agent settings**, selecionar **Never / Nunca**, abrir **Video defaults / Padrões de vídeo**, selecionar **Aspect ratio 9:16**, usar **Voltar** uma vez para Agent settings e outra vez para retornar ao compositor.
6. Após retornar ao compositor, localizar a **seta branca/círculo branco Gerar**, à direita no rodapé da caixa do prompt, inclusive com texto longo (sem coordenadas absolutas). Antes de clicar, confirmar candidato único, visível e habilitado; usar clique de verificação.
7. Gerar **somente** quando o usuário autorizar explicitamente; o robô não deve autorizar créditos em diálogos automaticamente.
8. Monitorar conclusão do vídeo sem encerrar o Chrome; detectar novo vídeo, abrir editor do vídeo e fazer download **720p**; confirmar MP4 baixado e disponibilizar ao Meu Vendedor. Em caso de erro, **não apagar vídeo existente, perfil Google nem cookies**. Um novo teste autorizado deve retornar do `/edit/` à tela de criação do mesmo projeto.
9. Gravação/treinamento de 1 → 2 → 3 imagens; preservar módulos e marcos funcionais. Não refazer etapas já aprovadas ao corrigir falha isolada.

**Observação:** a lista documenta o fluxo desejado e partes implementadas; não declara que cada etapa foi executada com êxito na versão capturada.

## 5. Resultados reais e pendências conhecidas (25/11/2026)

- **Confirmado em teste real:** com uma imagem, prompt e referências foram preparados; configurações confirmadas; clique **Gerar** confirmado; vídeo novo detectado após aproximadamente 90 s (relatório do usuário de 02:34–02:36).
- **Falha real após geração:** `flow_video_download_control_not_unique`; download 720p ainda não comprovado ponta a ponta no marco acima.
- **Falhas observadas em testes subsequentes:** `flow_interaction_failed`, `flow_generate_button_unverified`, `flow_add_elements_not_found`. Podem variar conforme estado da aba/editor, comprimento do prompt e variações de UI.
- **Correção publicada posteriormente:** retorno da aba `/edit/` ao compositor em novo teste, reconhecimento adicional de 720p por diferentes roles, e localizador de seta Gerar por rodapé do compositor, commits `c7a57d9d`, `c6592041`, `68bc6a60`; sem confirmação de ponta a ponta posterior.
- **Problema atualmente aberto:** o comando **Abrir tela** mostra a tela como conectada no frontend, mas o noVNC informa **“Não foi possível conectar à tela”**. A auditoria identificou como principal mudança suspeita o WebSocket `viewer_socket` alterado no commit `9c4597fd`, que tenta abrir upstream VNC antes de `socket.accept`. Não foi comprovado em logs internos Modal que essa seja a causa definitiva. **Não tratar este snapshot como ponto sem falhas**.
- **Segurança:** o código rejeita visualizador sem ticket/origem correta, restringe acesso simultâneo, e encerra Chrome em stop explícito ou no encerramento do contêiner Modal; falha em localizar botão não chama `stop_browser()`. Uma desconexão da tela não é, por si, prova de Chrome encerrado.
- **Testes GitHub:** validação e deploy foram aprovados para `9c4597fd` (runs `45570268068`, `45570268093`). Isso significa testes/serviço publicados, **não** sucesso da conexão visual de usuário.

## 6. Diagnóstico e recuperação segura — somente Produtos

1. Comparar o erro e URL atual (tela `/project/` vs `/edit/`) com o marco; capturar apenas **códigos de erro** e logs sanitizados, nunca conteúdo de prompt, credenciais, cookies ou segredos.
2. Se **Abrir tela** falhar, revisar `viewer_socket`, `active_viewers`, ticket de uso único, `MV_BROWSER_PUBLIC_ORIGIN`, readiness do VNC em loopback e ciclo de vida Modal. Comparar especificamente `68bc6a60` ↔ `9c4597fd`. **Não alterar clique Gerar por causa da tela privada.**
3. Se um botão não for encontrado, corrigir **apenas seu localizador**; não modificar conexão VNC, configurações, upload ou outro módulo. Preservar métodos com evidência real de êxito.
4. Validar `python -m compileall -q prod_flow`, `python -m unittest discover -s prod_flow/tests -v`, `docker build -t mv-prod-flow:ci prod_flow`, depois testar em sessão real. Não prometer estabilidade só com teste estático.
5. Se recuperação exigir publicação, preparar diff mínimo e executar deploy do **Modal de Produtos** apenas com autorização. Não fazer deploy de Histórias e não apagar o volume persistente.
6. Confirmar o que voltou a funcionar: Chrome abre, tela permanece conectada, uma imagem, duas imagens, três imagens, configurações, Gerar com prompt curto/longo, monitor, download 720p e MP4 no Meu Vendedor. Registrar resultados por etapa.

## 7. O que este backup **não** salva

- Cookies, sessão/logins Google, perfis Chrome, volume Modal `mv-private-browser-profile`, histórico remoto do Google Flow, MP4s existentes fora do Git, secrets do Modal/Supabase/GitHub, banco do Supabase e dados de usuários.
- Estado **implantado** de Edge Functions, Worker, credenciais ou configurações da plataforma; os respectivos arquivos Git não garantem o estado operacional remoto.
- A interface de produção `main` em um SHA específico distinto do source commit; deve-se inspecionar `main` ao restaurar frontend.
- Nenhuma chave/token/senha é registrada neste documento.

## 8. Regras permanentes deste ponto de restauração

- Nunca alterar Histórias ao trabalhar em `prod_flow`.
- Nunca alterar o que está aprovado sem solicitação específica do responsável.
- Fazer backup e comparação antes de cada correção com risco de regressão.
- Não restaurar arquivos completos indiscriminadamente nem promover o backup diretamente a produção.
- Separar **código versionado**, **deploy aprovado**, **teste real comprovado** e **pendência ainda aberta**.
- Conservar a ramificação `backup/produtos_video_fow-20261125` como marco histórico; para mudanças futuras criar outra ramificação/commit, sem sobrescrever este ponto.
