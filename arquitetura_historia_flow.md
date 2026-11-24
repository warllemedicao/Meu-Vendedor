# arquitetura_historia_flow

**Projeto:** Meu Vendedor — Histórias, integração com HIST_FLOW.

**Decisão aprovada em 24/11/2026:** integrar o robô isolado e validado A+B ao estúdio Histórias, preservando o backup final e o robô de Produtos. Este documento é a especificação de implementação e de validação; distinguir código implementado, CI, publicação e teste real.

## Navegação e operação por cena
1. Na etapa **Personagens e imagens**, mostrar botão com ícone do Google Flow **Iniciar navegador do Flow**. O clique abre o **mesmo Chrome privado do HIST_FLOW** da seção Rede, via Modal isolado, mas **sem abrir visualização** ou página adicional no computador. Browser fica pronto enquanto a pessoa segue revisando roteiro, imagens e prompts.
2. O botão preexistente **Continuar: preparar prompt** permanece independente. A pessoa pode usar YouTube Create, Dreamina ou copiar prompt manualmente sem iniciar o Flow.
3. Na etapa **Preparar prompt**, ao escolher Google Flow e gerar ou editar o prompt, mostrar as referências reais na ordem definida **Imagem 1, Imagem 2, Imagem 3**, e somente um botão principal **GERAR**. O clique autoriza uma geração pelo Flow, possivelmente com consumo de créditos; não copiar/baixar imagens manualmente.
4. No **GERAR**, importar prompt e até três imagens na ordem da cena para o Treinamento A. Compactar imagens temporárias para respeitar limite do executor sem alterar as imagens originais privadas. Validar referências no Flow e aguardar **4 segundos depois da preparação** e antes do clique de geração, sem outro clique de usuário.
5. Após clicar **GERAR**, mostrar **apenas miniatura pequena vertical 9:16** com animação suave e porcentagem no centro, sem descrição, slider, painel de acompanhamento ou texto longo. Enquanto não existir telemetria percentual real do Google Flow, tratar como **estimativa de andamento**, nunca progresso garantido. A miniatura mantém contexto da cena.
6. Manter monitor A+B com verificações após clicar Gerar aos **90s**, **120s**, depois **130/140/150/160/170/180/190/200/210/220s** (12 no total). Interromper ao encontrar o vídeo NOVO da geração atual; não reutilizar vídeo antigo, não gerar novamente após erro, não consumir créditos extras.
7. Treinamento B preservado: selecionar vídeo pronto, baixar em **720p**, aguardar **6 segundos** após 720p, verificar MP4, clicar **Concluir** no topo direito e confirmar. Transferir MP4 pelo endpoint autenticado e **persistir de forma permanente** no bucket privado `mv-story-clips`, com registro `mv_story_clips` vinculado por `user_id`, `project_id`, `scene_number` e identificador único de job. Não sobrescrever vídeos existentes sem decisão explícita.
8. Após salvar e confirmar o MP4, miniatura 9:16 abre o player ao clicar. Incluir **Visualizar, Baixar e Excluir**. Exclusão requer confirmação e remove arquivo/registro da cena.
9. **Encerrar o Chrome de Histórias após a importação e persistência verificadas**. Limpar somente arquivos temporários/cache seguro, sem apagar tokens, cookies, preferências, login Google nem dados persistidos necessários. Na próxima abertura, Chrome inicia em `https://flow.google.com/` para novo projeto. Não tocar no Chrome de Produtos.
10. Durante geração de uma cena, continuar permitindo preparação/edição de roteiros, personagens e prompts das outras. Contudo **bloquear GERAR de todas as outras cenas**, com trava real no servidor, até a conclusão e encerramento da tarefa atual, incluindo acesso em outra aba. Não criar fila que dispare geração por conta própria.
11. Erros devem exibir motivo conhecido: Chrome não abriu, login necessário, Flow tentou novamente, créditos insuficientes, imagens não reconhecidas, geração não concluída no limite ou falha de transferência. Para motivos não reconhecidos, orientar a testar **Rede → Flow Histórias**. Em **falha terminal**, parar tarefa, encerrar Chrome imediatamente (preservando sessão de login), liberar trava apenas depois de encerrado, pedir retorno a Personagens e imagens → **Iniciar navegador do Flow** → **GERAR**. Nunca repetir geração automaticamente.
12. Uma tarefa pertence unicamente ao usuário e à cena: `user_id, project_id, scene_number, job_id, run_id`. Validar autenticação JWT e RLS, posse do projeto, imagens e alvo, impedir acesso cruzado e duplicação. Persistência do MP4 é definitiva; progresso visual não é arquivo temporário. Evitar guardar prompt/imagens, URLs de acesso ou tokens em logs.

## Componentes e limites
- **Frontend:** `src/components/stories/StoriesStudio.tsx` e utilitário de preparo das referências: dois botões, envio ordenado, miniatura 9:16, monitor não intrusivo, player e ações.
- **Supabase:** Edge Function `hist-flow-browser` já autenticada e bucket privado `mv-story-clips`; validar pertencimento ao projeto/cena e isolamento. Se necessário criar tabela de jobs e RLS para trava de sessão entre abas.
- **Modal:** `executors/historia_flow/compat_control.py` (camada de integração) e `story_auto_chain.py` (agenda A+B), sem alterar `app.py`, `flow_references/`, `flow_video_download.py` nem seletor B já validado. A mesma sessão privada é usada, mas a interface não recebe ticket de visualização durante uso oculto.
- **Falhas/recuperação:** estados tipados, diagnóstico seguro, reconciliação de tarefa ativa após atualização da página, recuperação de MP4 sem gerar novamente quando o Flow já concluiu, encerrar Chrome em falha terminal.
- **Backup:** imutável em `backup/historia-flow-geracao-confirmada-20261124` commit `891b1f476e6e70600b7cc53591a849b5a1f0298f`; novas alterações fora dele. Robô de Produtos estritamente isolado.
- **Duração:** manter configuração já treinada do Flow, sem presumir vídeo de 10s apenas porque o roteiro tem 12 cenas de 10s.

## Critérios de aceite
- Navegador inicia oculto com o login existente, não abre janela; continuar sem Flow segue manual.
- Cena 1 envia prompt e imagens 1→2→3, aguarda 4s antes de Gerar; outras cenas podem ser editadas, mas GERAR fica bloqueado.
- Miniatura 9:16 animada apresenta porcentagem discreta, sem texto adicional; conclusão só após MP4 privado permanente.
- Cada cena recebe apenas seu MP4; usuário pode visualizar, baixar e excluir.
- Chrome é encerrado em sucesso e erro; próxima abertura na página inicial do Flow, sem apagar login; erro pede reinicialização do Flow.
- Testes, lint, typecheck, build, deploy Modal/Supabase/Cloudflare concluídos; validação real requer observar uma geração autorizada.

## Recuperação manual após erro (24/11/2026)

- Na etapa Google Flow de Preparar prompt, mostrar **ENCERRAR** somente quando a tarefa mais recente estiver em `failed` ou `closing_failed` e houver um erro visível. Não encerrar automaticamente uma tarefa ativa nem disparar geração de vídeo.
- O botão envia `close-after-error` autenticado com `jobId` ao `story-flow-scene`. O backend valida proprietário e última tarefa, adquire estado `closing_failed` para impedir corrida com outra aba, chama `disconnect` no MESMO Modal HIST_FLOW e confere `status.active === false` antes de voltar o job a `failed` e liberar a trava. Se não confirmar fechamento ou gravação no banco, manter travado para recuperação posterior.
- Preservar o `error_code` original para investigação; esconder no frontend apenas o aviso do job encerrado manualmente, associando o reconhecimento ao usuário e ID do job. Após sucesso, retornar a Personagens e imagens para usar **Iniciar navegador do Flow** novamente, sem alterar prompts, imagens, MP4, cookies ou os treinamentos A/B.
- Implementação em branch `fix/historias-encerrar-erro-flow-20261124`. CI, merge, deploys e teste real precisam de confirmação independente.

## 24/11/2026 — Investigação da segunda falha e diagnóstico temporário na própria aba Histórias

- **Evidência remota:** nova tarefa da Cena 1 `6114d60a-0199-441c-bb48-2cbea56903b6` registrada `2026-11-24T15:32:32Z`, falha `15:33:08Z`, status `failed`, `error_code=unknown`. O job anterior estava em `failed/unknown` e foi reconhecido pela ação ENCERRAR; a alteração anterior não impedia que o polling reapresentasse erro antigo em nova visita.
- **Frontend:** o polling da aba Histórias ignora tarefas `failed` históricas quando o usuário abre ou retorna à página; erros de uma geração feita nesta visita continuam visíveis e permitem clicar ENCERRAR. O Chrome anterior não é iniciado automaticamente durante uma consulta de tela.
- **Visor temporário:** em Personagens e imagens e em Preparar prompt (Google Flow), painel recolhível **Mostrar navegador e logs (temporário)** com `iframe` da mesma sessão Chrome do Modal de Histórias usada pela aba Redes. Só obtém ticket temporário após clique explícito, conferindo `hist-flow-browser status.active=true`; a chamada `start` gera apenas o ticket para a sessão já ativa. Nenhuma cópia de navegador, login ou treinamento.
- **Logs:** registro local com hora dos eventos de preparo das imagens (cópias JPEG), envio ao Supabase/Modal, resposta do Treinamento A, estados monitorados, download B, salvamento privado e encerramento. O executor Modal não fornece nesta API os eventos internos de cada clique; a interface **não afirma** mostrá-los. Nenhum prompt, conteúdo de imagem ou segredo registrado. Permite copiar relatório.
- **Progresso:** a miniatura anterior poderia atingir 94% por cálculo temporal sem evidência de treinamento B. Agora cada faixa depende de estado: `starting` (3–22%, preparo local), `running` (40–82%, geração A confirmada/monitor), `downloading` (86–94%, B), `saving` (97%, persistência), `completed` (100%). A interpolação dentro de `running` continua explicitamente estimada; nenhuma fonte do Google Flow disponibiliza porcentagem numérica real. Falha interrompe exibição da miniatura.
- **Erros:** lista segura inclui `flow_generate_button_unverified`, `flow_upload_incomplete`, `flow_reference_include_unavailable`; UI lê código da resposta 409/502 sanitizada quando disponível. Causa exata da segunda falha continua a exigir logs Modal da janela 15:32–15:34 UTC.
- **Isolamento:** nenhuma alteração em `executors/historia_flow/`, `executors/google-flow/`, Treinamentos A+B, perfis, Produtos, migrações ou dados. Trabalho em `fix/historias-flow-visor-progresso-20261124`. Não houve nova geração real neste desenvolvimento. Validar CI, deploy Supabase `story-flow-scene`, frontend Cloudflare e teste visual autorizado; manter painel temporário até diagnóstico concluído.

