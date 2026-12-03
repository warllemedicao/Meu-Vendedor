## 03/12/2026 — Validação da Edge v14 e anúncios com URL de produto de usuário

- Edge `vitrine-private-catalog` v14 publicada seletivamente. Link salvo tem prioridade sobre recibo ausente. Recibo ausente responde 404 e endereço incompleto responde 422 com mensagem específica.
- O Chrome confirmou 18 imagens do CDN nos primeiros 24 cards. No Supabase, 18 dos 235 anúncios ativos tinham imagem e nenhum dos 217 restantes tinha foto confirmada em snapshot histórico. A função de gravação já preservava as fotos.
- O link salvo do ventilador Britânia reapareceu. A lavadora Soarfly devolveu a mensagem de endereço incompleto em cerca de 2,2 segundos, sem gerar link. A lavadora e o copo térmico têm URL oficial `/up/MLBU…` e não têm ID de catálogo nos recibos. O card passa a oferecer a página oficial para esse formato quando não há link salvo. A geração direta no site depende da confirmação do anúncio e da elegibilidade.

## 03/12/2026 — Mercado Livre: reserva do catálogo salvo e preservação de fotos

- No Chrome autenticado, o site publicado mostrou 21 fotos indisponíveis nos primeiros 24 cards. A rolagem avançou para 48 cards, com 45 fotos indisponíveis, e o app exibiu aviso de que a Central não retornou atualização. A Central exibiu fotos do CDN e links com ID de catálogo no caminho e ID de anúncio em `wid`.
- O pré-carregamento de 48 resultados agora usa somente os recibos privados já armazenados e independe da extensão PC. O sentinela revela os resultados em lotes de 24 mesmo durante a atualização da Central. Falhas na leitura salva admitem duas novas tentativas automáticas e depois uma tentativa manual. O caminho existente para solicitar outra página da Central fica explícito ao final da reserva.
- Os resultados da pesquisa da Central ficam na busca. A busca geral abre o Mercado Livre em outra aba, onde se aplica o fluxo oficial de compartilhamento para anúncios elegíveis. Integração nativa de busca geral depende de fonte autorizada.
- Em validação local, 469 testes passaram, lint retornou zero erros, tipos da Edge passaram e a exportação estática terminou com credenciais fictícias. As mudanças aguardam a validação da nova extensão no Chrome real antes da publicação.

## 03/12/2026 — Mercado Livre: coleta PC, paginação e seletor

- O Supabase registrou 253 IDs distintos, 252 produtos sem imagem e quatro com marcadores de comissão. Última coleta observada às 14:32:28 de Salvador. A consulta foi somente leitura.
- Produtos preserva a ordem do catálogo, retoma o pré-carregamento ao voltar à aba e preserva o cursor em falha transitória. Redes oferece Automático, PC e Modal, com preferência por usuário neste navegador.
- A validação local de compilação encontrou JSX incompleto no seletor. A correção está incluída no PR #46. O teste autenticado com DevTools fechado, a recuperação das imagens e comissões históricas e a coleta real do Modal ainda precisam de comprovação. A rotina de seis horas depende da validação do Modal e da autorização aplicável do Mercado Livre.

## 03/12/2026 — Histórias: revisão editorial automática e provedores alternativos

- Implementação isolada na branch `feat/historias-qualidade-multiprovedor`, código validado até `5efa3d4`; CI [47064072022](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/47064072022) concluído com sucesso.
- Diretor recebe fichas visuais; fichas genéricas são reavaliadas; roteirista não repete fichas na saída; auditor retorna apenas correções. Fiscal devolve motivo de reprovação ao auditor, limitado a duas rodadas (6500+650 tokens de saída na primeira, 3000+650 adicionais na segunda). Sem aprovação automática de conteúdo não verificado. Cenas já salvas são preservadas em falha.
- Provedores textuais alternativos: Groq GPT-OSS 120B, OpenRouter com preço máximo zero e Gemini; alternância limitada a rejeições explícitas. Análise de imagem permanece Gemini. Limites anteriores por etapa preservados; segunda correção editorial tem teto adicional explícito. Nenhum valor de credencial registrado. Custo real do Groq depende da conta.
- Prompts de Flow recebem continuidade e referências textuais; verificação local de falas; recuperação automática de prompt reprovado e geração apenas de prompts faltantes ainda pendentes. Fallback multimodal, orçamento persistente e verificação semântica de vídeo também pendentes. Teste real de geração ainda não realizado.
- Publicação autorizada pelo responsável; confirmar efetivamente versão da Edge Function e execução do Cloudflare. Nenhuma alteração de banco, executor Modal/Flow, treinamentos ou outros módulos.

## 02/12/2026 — Histórias: confirmação direta ao excluir roteiros (continuação)

- Relato persistente de botão **Excluir selecionados** sem ação perceptível. O código anterior preparava confirmação inline dentro do painel, exigindo segundo clique.
- Verificação somente leitura no Supabase: política `ALL` para `mv_story_projects` e FKs de prompts, clips e jobs com `ON DELETE CASCADE`. Nenhum registro foi removido durante a investigação.
- Código: `StoriesStudio.tsx` commit `a43bb236` apresenta agora confirmação nativa no primeiro clique; se confirmada, repassa os IDs selecionados diretamente à função de exclusão, sem depender da atualização assíncrona de estado `pendingProjectDeletion`. Mantidos filtro por usuário, verificações de seleção, retorno do Supabase e mensagens locais. Fluxos de Flow/Automate e geração de roteiros não foram alterados.
- Teste contratual ajustado em `tests/story-editorial.test.mjs` commit `5f618aaa` para nova confirmação. **Ainda não comprovado por teste real no navegador, nem por pipeline de publicação.**

## 02/12/2026 — Histórias: correção da exclusão de roteiros salvos sem resposta visível

- Relato: usuário marcou roteiro(s), clicou em **Excluir selecionados**, sem confirmação visível nem resultado.
- Inspeção de `src/components/stories/StoriesStudio.tsx`: botão de exclusão estava silenciosamente desativado durante `busy`; `deleteSelectedProjects` dependia de `window.confirm`; os erros/status eram mostrados em banners genéricos longe da lista. Esses fatores explicam uma interação aparentemente sem resposta, mas não comprovam a causa exata no navegador do usuário.
- Banco confirmado por SQL de leitura: `mv_story_projects` possui política RLS privada por usuário autenticado com operação `ALL`; concessões de DELETE/SELECT estão presentes; referências das tabelas `mv_story_prompts`, `mv_story_clips`, `mv_story_automate_jobs` e `mv_story_flow_jobs` têm `ON DELETE CASCADE`. Nenhuma linha de dados foi excluída nesta correção.
- Correção limitada a `StoriesStudio.tsx` no commit `1e8731b6`: botão principal sempre responde ao clique enquanto não há exclusão corrente; valida seleção/login/ocupação com aviso local; exibe confirmação inline de duas etapas, botões **Confirmar exclusão** e **Cancelar**; erros e sucessos aparecem ao lado da lista; seleção alterada invalida confirmação antiga; exclusão passa por Supabase com `user_id`, verifica IDs retornados, atualiza lista/seleção e trata falhas. Roteiros com vídeos usados continuam elegíveis. Não toca em Storage nem altera MP4s já exportados, porém registros associados a roteiros são removidos pelo cascade de banco.
- Teste de regressão em `tests/story-editorial.test.mjs`, commit `bf6f6bfe`, verifica confirmação inline e feedback local. CI https://github.com/warllemedicao/Meu-Vendedor/actions/runs/46924338932 ; somente afirmar publicado após sucesso da pipeline e deploy Cloudflare. Não houve mudanças em Diretor de Roteiro, Flow, Automate, gerador de vídeos, bancos/secrets.
- Ainda depende de teste no navegador autenticado com a seleção real para identificar eventual erro retornado pelo Supabase; esse erro agora deverá aparecer no mesmo painel.

## 02/12/2026 — Mercado Livre: login exclusivo Redes e concessão remota

- Titular recebeu 'Acesso remoto expirado ou indisponível' em Redes após deploy Modal confirmado (46915011073). Erro corresponde à validação local do grant; hipótese diferença relógio, não comprovada.
- Edge vitrine-connections v13 publicada no projeto existente, inclui grant_server_now (commit backend 3c890db). Frontend calcula validade com horário servidor e performance.now, desconta latência total; mantém host, token, TTL e validação servidor. Não registra concessão em logs. Corrige dependência do relógio civil do aparelho.
- Redes passa a permitir reabrir/fechar mesmo após login confirmado ou falha de acesso, e concluir login novamente. Produtos não monta navegador nem login; mantém catálogo e compartilhamento privado. Nenhuma mudança fora dos componentes Mercado Livre.
- Perfil não resetado pelo assistente. Coleta automatizada externa desativada. CI e publicação Cloudflare deste commit e teste visual pelo titular pendentes; não considerar sessão persistente validada.

## 02/12/2026 — Histórias: avanço automático após MP4 + montagem das cenas no navegador

- **Pedido:** quando a geração de vídeo da cena terminar, avançar automaticamente para a cena seguinte e oferecer editor para unir todos os clipes de 6/8 cenas num vídeo final.
- **Implementado no frontend (branch main):** `src/components/stories/StoriesStudio.tsx` integra `clipSavedRef` chamado após `mv_story_clips` registrar MP4 via YouTube Create/Automate ou Google Flow. `refreshStoryClips` busca os arquivos realmente associados; somente se projeto e cena ainda forem os visíveis avança para `sceneNumber+1`. Última cena abre o editor. Navegação manual "Próxima cena" também fica liberada quando um MP4 já está salvo, mesmo se o prompt não tiver sido copiado. Reabrir projeto com vídeos antigos não dispara avanço sozinho.
- **Novo editor isolado:** `src/components/stories/StoryVideoEditor.tsx` e `src/lib/stories/video-editor.ts`. Lista visual das cenas com miniaturas, prévia sequencial, reordenação esquerda/direita, abertura de cena, estado faltante e exportação **um MP4 de 720×1280 com trilha de áudio** usando Canvas/AudioContext/MediaRecorder do próprio navegador. Apenas quando todas as cenas do projeto tiverem MP4. Baixa os vídeos privados do Supabase sob sessão do titular, sem expor tokens nem compartilhar com terceiros; limite combinado 240 MB, 100 MB por clipe; renderização em tempo real, usuário deve manter aba ativa. Preserva originais e não apaga nem sobrescreve Storage, não altera dados de produção.
- **Limitação crítica:** saída MP4 depende do navegador disponibilizar `MediaRecorder` com container MP4 e codecs compatíveis. Chrome desktop atualizado tem esse recurso, mas não é garantido em todos os sistemas. Este primeiro editor NÃO tem transições, cortes individuais, trilhas separadas, persistência do vídeo final no Supabase nem exportação em segundo plano. Requer que a montagem final seja testada com 6/8 MP4 reais para validar audio sincronizado e compatibilidade com player Windows. **Não afirmar resultado real ou funcionamento completo só por testes estáticos.**
- **Escopo/segurança:** não alterados os robôs Automate, YouTube Create ou Flow, integração backend de geração/normalização, tabelas RLS, secrets nem upload de MP4. Somente frontend e testes. Commits-base `c0aec14` (helpers), `a15ac3d` (editor), `8d2435d` (ligação e avanço), `2306182` (derivar ordem), `1ae374a` (áudio permitido por gesto), `e3e94c4` (teste).
- **Validação:** testes específicos `tests/story-video-editor.test.mjs` adicionados; primeira execução encontrou erro de lint (setState dentro de effect), corrigido; segunda encontrou expectativa de teste obsoleta, corrigida; última execução CI para conferir: https://github.com/warllemedicao/Meu-Vendedor/actions/runs/46915287105 . Checar conclusão de testes, lint, typecheck, build e Cloudflare; não dizer publicado antes do job de deploy.
  
## 02/12/2026 — Histórias: remover bloqueio de exclusão e diagnosticar Gerar temas

- Pedido: permitir excluir roteiros que já tiveram vídeos gerados/usados; botão `Gerar temas` parou de responder. Usuário anexou captura do Windows `Codec ausente (0xc00d5212)`, problema de reprodução independente do gerador de temas.
- Diagnóstico no código: `deleteSelectedProjects` impedia eliminar qualquer projeto com `mv_story_clips` ou trabalhos do Automate/Flow. O banco tem FKs ON DELETE CASCADE para os registros `mv_story_prompts`, `mv_story_clips`, `mv_story_automate_jobs`, `mv_story_flow_jobs`. Não há triggers de remoção de objetos Storage nessas tabelas. É importante não confundir exclusão de registros de vínculos no app com exclusão de arquivos MP4 do Storage.
- Implementação `src/components/stories/StoriesStudio.tsx` commit `4658cd6`: removidas consultas bloqueadoras; confirmação explícita informa que apagar roteiros remove prompts, registros de vídeos e tarefas vinculadas do Meu Vendedor. Não chama Storage.remove nem altera MP4s já baixados/publicados; exige confirmação do usuário. Nenhum registro foi excluído pelo assistente.
- `Gerar temas`: checagem de Supabase function logs confirmou chamada Gemini `purpose:topics`, modelo `gemini-3.5-flash-lite`, resposta HTTP 200 em 02/12 14:43 UTC, logo o servidor não estava globalmente parado. UI anteriormente desabilitava botão de maneira silenciosa enquanto faltavam tema de dois caracteres, tipo de personagem ou login. Botão agora fica clicável quando não está ocupado e retorna erro específico para cada requisito. Não foi consumida nova geração de tema para teste nesta sessão. Commit `4658cd6`.
- Testes de regressão `tests/story-editorial.test.mjs` atualizados, commit `0c831d5`: confirmam exclusão permitida e mensagens explícitas na UI. CI a validar.
- A política temporária `Story Automate jobs owner lookup`, criada somente para o bloqueio antigo, já não é necessária. Removida política e concessão limitada SELECT por migração remota `20261202150228_stories_revoke_unneeded_automate_job_lookup`, arquivo GitHub correspondente commit `355edcc5`. Os robôs, as tarefas, a Edge Function story-studio e os vídeos não foram modificados.
- Captura de Codec ausente corresponde a arquivo HEVC antigo, e não demonstra que a função H.264 atual voltou a falhar; cópia local `historia-cena-1-compativel.mp4` foi inspecionada com ffprobe, H.264+AAC. Não modificar automação de vídeo nesta correção.
- Para concluir: confirmar CI e publicação do frontend no Cloudflare; verificar visibilidade do botão Gerar temas e a confirmação de exclusão na interface real. Não alegar fluxo autenticado testado sem evidência.

## 02/12/2026 — Retorno dos controles em Histórias: acesso seguro aos vínculos Automate

- Após implementar os checkboxes e o botão Gerar roteiro, a inspeção de permissões revelou que `mv_story_automate_jobs` tinha RLS ativa, mas sem concessão `SELECT` ao papel `authenticated`. Dessa forma a validação antes de excluir roteiro falharia, ou não conseguiria identificar tarefas vinculadas.
- Migration **aplicada ao Supabase** com versão exata `20261202144702_stories_owner_automate_job_safe_delete_lookup` e versionada em `supabase/migrations/20261202144702_stories_owner_automate_job_safe_delete_lookup.sql`: permite a usuários autenticados consultar **somente** `user_id` e `project_id` de suas próprias tarefas Automate, com política RLS `user_id = auth.uid()`. Sem acesso a tokens, payloads ou controles da tarefa.
- UI continua bloqueando exclusão se houver vídeos ou trabalhos vinculados, preservando referências MP4 e jobs. Sem apagar projetos nem mídia nesta implementação.
- CI a acompanhar: https://github.com/warllemedicao/Meu-Vendedor/actions/runs/46906673987 ; status de publicação deve ser verificado antes de declarar concluído.

## 02/12/2026 — Histórias: restaurar Gerar roteiro e exclusão de roteiros salvos

- Usuário relatou desaparecimento do botão para gerar roteiro e das caixas de seleção de roteiros salvos após integrar Diretor de Roteiro.
- Diagnóstico no componente `src/components/stories/StoriesStudio.tsx`: o botão `Roteiro` existia somente dentro de `<details>` recolhido de temas; a seção `Roteiros salvos` não tinha checkboxes nem ação de exclusão.
- Correção limitada a Histórias: seletor visível `Tema do roteiro` e botão `Gerar roteiro` logo abaixo de `Cenas por novo roteiro`, mantendo filtros e biblioteca de temas recolhidos; `Roteiros salvos` volta a permitir marcar individualmente, selecionar todos e excluir selecionados com confirmação.
- Proteção: antes da exclusão verifica `mv_story_clips`, `mv_story_automate_jobs` e `mv_story_flow_jobs`. Se o roteiro selecionado possui vídeos ou tarefas vinculadas, bloqueia toda a exclusão para preservar referências/MP4s. Para roteiros seguros, exclusão autenticada por `user_id` verifica registros devolvidos pelo Supabase; limpa seleção e projeto ativo se excluído. Exclusão de roteiro inclui seus prompts por FK CASCADE; personagens, temas e demais projetos são preservados.
- Testes de regressão adicionados em `tests/story-editorial.test.mjs`; CI deve validar antes de declarar frontend publicado. Não foram alterados Diretor/roteirista Supabase, robôs, backend Automate/Flow, tabelas ou vídeos.
- Commits iniciais: `dda9970` (interface e exclusão), `7b4fc52` (testes). Link da execução: https://github.com/warllemedicao/Meu-Vendedor/actions/runs/46906262423 . Conferir resultado e deployment Cloudflare antes de anunciar pronto.

## 02/12/2026 — Diretor de Roteiro: planejamento global e auditoria causal (implantação)

- Problema relatado: cena da cozinha falava que o forno desligou enquanto o ambiente continuava esquentando, sem explicar o calor residual ou outra fonte; roteiro de 6/8 cenas ainda sem controle suficiente de causa, ambiente e fala.
- Implementados em `story-studio`: `director_plan` cria mapa de conflito, causa, objetivo, cenário, desfecho, beats de todas as cenas e regras de continuidade. O frontend salva o mapa no projeto antes de gerar o primeiro bloco e o envia em cada bloco seguinte. A geração mantém o elenco/imagens fixos.
- `director_review`: após os blocos, a IA audita a história inteira e devolve cenas corrigidas e problemas detectados. Uma segunda chamada de verificação independente exige coerência de ação, diálogo, objetos, temperatura e continuidade, duração de 10s e desfecho. Falha mantém rascunho e não autoriza aprovação. Máximo de 22 palavras faladas por cena, sem mínimo obrigatório. Sem repetição automática de modelo; consumo de créditos adicional por plano + duas avaliações.
- Persistência privada com RLS existente: colunas opcionais `narrative_plan` e `director_verified_snapshot` em `mv_story_projects`. Migração remota `20261202135040_stories_director_plan_and_verified_snapshot_20261202` aplicada e arquivo exato versionado em `supabase/migrations/20261202135040_stories_director_plan_and_verified_snapshot_20261202.sql`. Roteiros antigos preservados.
- Frontend: ao concluir a geração de 6 ou 8 cenas, executa auditoria e salva as correções; se houver alterações, solicita revisão humana antes de aprovação. Na ação Aprovar, se o elenco ou cenas divergirem do snapshot verificado, exige auditoria nova. Compara assinatura canônica para ignorar apenas reordenação de campos JSONB. Escritas de mapa e auditoria verificam retorno real da linha no Supabase.
- Escopo: somente Histórias (frontend, função `story-studio`, migração aditiva e testes); não alterados Automate, Google Flow, upload MP4, Produtos ou outros módulos.
- **Progresso da publicação:** migração remota aplicada; backend novo depende de deploy de `story-studio` após aprovação CI; frontend em CI GitHub Actions. Não afirmar testes reais de Gemini, deploy do backend ou funcionamento ponta-a-ponta até verificar separadamente. Testes e revisão de integração ainda em execução.
- Commits incluem `92caa7c` (endpoints Diretor), `7a21c8f` (frontend), `2155713` (regex), `945c486` (snapshots/concorrência), migração `dc4e676` e testes `2ed7466`.

## 02/12/2026 — Histórias 6/8 cenas: publicação confirmada

- GitHub Actions [CI #1271](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/46884966851) terminou `success` nos jobs `Test, lint, typecheck, and build` e `Publish frontend to existing Cloudflare Worker`. O job `Deploy Supabase and Cloudflare` ficou `skipped` porque o fluxo de push publica o frontend, não é um erro.
- Cloudflare Worker `meu-vendedor` implantou em `2026-12-02T12:51:51.952577Z`, versão `d6f752a5-00b7-4a03-b9fd-5f698814c9e1` com 100% de tráfego.
- Supabase `story-studio` v61 ACTIVE já atualizado para 6/8 cenas (legado 12 permanece).
- Novos roteiros: seletor visível 6 ou 8 cenas, padrão 8, cada cena permanece 10s. 6 = 4+2 via Gemini, 8 = 4+4. Roteiros antigos de 12 permanecem acessíveis.
- CI e deploy comprovados; ainda não foi executada inferência real com Gemini para roteiro de 6 e roteiro de 8 cenas dentro do app.

## 02/12/2026 — Histórias 6/8 cenas: backend implantado e regressões corrigidas

- Supabase Edge Function `story-studio` **v61 ACTIVE**, `verify_jwt=true`, com suporte a blocos de 4+2 (6 cenas), 4+4 (8 cenas) e legado de 4+4+4 (12 cenas). Publicação remota confirmada.
- GitHub Actions CI #1268 no commit `d22ee2f7` teve 440 testes aprovados e **2 falhas antigas de contrato** em `tests/story-editorial.test.mjs`: verificavam texto fixo `const castUnchanged = previousCast...` e indicador `Cena {expandedScene}/12`. As duas expectativas foram ajustadas para respeitar o tamanho da história no commit `bfe8376feb4ef89d8e51dbaa0add30e8054ccd61`.
- Nova execução CI #1271 (`46884966851`) iniciada para confirmar testes, lint, typecheck, build e publicação automática Cloudflare. Só considerar frontend publicado se workflow de validação e deploy concluírem com sucesso; não confundir `story-studio` v61 com frontend ativo.
- Sem mudança na persistência de roteiros existentes de 12 cenas, Automate, vídeos MP4 ou robôs Google Flow.

## 02/12/2026 — Histórias: 6 ou 8 cenas por novo roteiro, sem fragmentação em 12 partes

- Solicitação: reduzir novos roteiros de 12 cenas para **6 ou 8 cenas no máximo**, pois a fragmentação torna a narrativa pouco coerente. Interpretação: quantidade de cenas, e não redução da duração individual; cada cena continua 10s. Padrão na UI: 8 cenas (80s); opção: 6 cenas (60s).
- `src/components/stories/StoriesStudio.tsx`: controle visível `Cenas por novo roteiro` antes da lista de temas; criação de roteiros Gemini/manuais de 6 ou 8 cenas; blocos Gemini de até 4 cenas (6=4+2, 8=4+4); progresso, navegação entre cenas, aprovação, prompts e roteiros salvos usam `project.scenes.length`. Para abrir roteiros antigos, mantém suporte a 12 cenas (12=4+4+4). Reaproveitamento de roteiro antigo só ocorre quando elenco e quantidade de cenas são compatíveis.
- `src/lib/stories/workflow.ts`: fábrica aceita 6/8/12 explicitamente; default legado 12 para preservar chamadas antigas; UI sempre passa 6/8 ao iniciar projetos novos.
- `supabase/functions/story-studio/index.ts`: blocos aceitam `totalScenes` 6/8/12, cena final com 2 itens em roteiros de 6, prompt editorial focaliza causa, consequência e conclusão; geração de prompts de lote também respeita tamanho do roteiro. O endpoint antigo `prompt_scene` continua aceitando cenas de projetos antigos.
- Testes de contrato atualizados em `tests/story-studio.test.mjs`, `tests/story-wizard.test.mjs`, `tests/story-editorial.test.mjs`; testes do mecanismo de troca global de personagens preservam fábrica default de 12.
- Commits principais: `06813440`, `8111e3b8`, `7bff107e`, `8910fc75`, `d5c7c5bc`, `88b8205d`, `da3cb261`, `eb675865`, `b49960bf`, `d22ee2f7`.
- **Validação/publicação**: commits no GitHub não comprovam aprovação do workflow ou publicação. Confirmar CI antes de considerar frontend publicado; Supabase `story-studio` deve ser implantado em versão compatível com 6/8. Nenhum roteiro existente, robô Android, Google Flow ou vídeo foi alterado nesta tarefa.

## 02/12/2026 — Correção do erro real FFmpeg no GitHub Actions

- A execução do workflow `deploy-ytc-transcoder.yml` falhou no grupo `Prepare HEVC test video` com `Missing media test dependency: ffmpeg` e código 1.
- Causa confirmada: runner Ubuntu não possuía o executável `ffmpeg` no PATH; a rotina de validação tentava executá-lo antes de instalá-lo.
- Commit `82396b9b611f9338861ba21b0ba10c9319ccc82d`: adicionada etapa anterior ao smoke test para instalar pacote Ubuntu `ffmpeg` (`ffmpeg` e `ffprobe`) por `apt-get`, imprimir versões e exigir codificador `libx265` usado na amostra HEVC.
- Escopo restrito ao workflow. Não foram alterados Automate, robôs Google Flow, dados de vídeo nem a Edge Function em produção.
- O arquivo versionado aciona um novo workflow por push à `main`. Teste remoto e implantação Supabase só podem ser considerados concluídos após verificar os jobs aprovados e nova versão da Edge Function. Se falhar, consultar a mensagem específica do próximo erro.

## 02/12/2026 — Diagnóstico do smoke test HEVC/H.264 no GitHub Actions

- Relato do responsável: etapa `Run set -euo pipefail` terminou com `Process completed with exit code 1`, sem a linha real do comando que falhou. Assim, não há prova suficiente para atribuir a causa ao FFmpeg, à autenticação ou ao Modal.
- Reproduzida localmente a geração do arquivo HEVC sintético com FFmpeg e `libx265` (arquivo produzido, processo retornou 0), mas isso não equivale ao teste do runner remoto ou do gateway.
- Atualizado somente `.github/workflows/deploy-ytc-transcoder.yml`, commit `7980822d592104ce37dc8dd1accb0054536d1a0a`: mensagens de erro específicas, confirmação de dependências, relatórios de HTTP nas chamadas anônima/autenticada, retentativas limitadas apenas para indisponibilidade temporária e relatório dos codecs finais. Não alterar conversor, Edge Function em produção ou robô.
- A ativação de Supabase permanece condicionada a autenticação 401 e arquivo H.264/AAC confirmado. Se ocorrer novo erro, consultar a linha `::error::` na execução deste workflow; não inferir causa apenas de exit code 1.

## 02/12/2026 — Tentativa de ativação normalizador YouTube Create

- Solicitada implantação efetiva do normalizador Modal/FFmpeg + atualização Supabase para H.264/AAC, mantendo a operação de produção até confirmação do teste.
- Detectado bloqueador no workflow: `npm install --global supabase@3.1.0` não é suportado pelo CLI Supabase. Corrigido em `.github/workflows/deploy-ytc-transcoder.yml` para instalação npm **local** dentro de `$RUNNER_TEMP/ytc-cli`, exportando o executável por `$GITHUB_PATH`. Commit `fc7fa0a4babe583cda3eb7d0c7fdd87ffbaf3ae5`, no caminho que aciona o workflow via `push` da `main`.
- Verificação remota: `ytc-automate-pair` Supabase continua `ACTIVE`, versão 20, **sem** `MV_YTC_TRANSCODE_URL` no código implantado. Portanto a conversão automática **ainda não foi demonstrada ativa**. O conector GitHub consultado não devolveu runs de workflows disparados por push nem statuses para esse commit; o acompanhamento do job e das credenciais deve ser feito no GitHub Actions.
- Não fazer deploy da versão nova de `ytc-automate-pair` manualmente antes de confirmar o Modal publicado, segredo comum e teste HEVC→H.264/AAC, porque sem configuração a nova função recusaria uploads com HTTP 503. Nenhum dado, MP4 ou robô treinado modificado nesta etapa.
- Acompanhar: https://github.com/warllemedicao/Meu-Vendedor/actions/workflows/deploy-ytc-transcoder.yml . Se o job falhar, analisar a etapa específica e corrigir antes de publicação do endpoint. A execução real do vídeo gerado no Android continua pendente.

## 02/12/2026 — YouTube Create: publicação automática protegida do normalizador

- Workflow `.github/workflows/deploy-ytc-transcoder.yml` ajustado em `e7e6fc2`: dispara em push apenas de seus próprios arquivos ou manualmente; exige Secrets já existentes Modal e Supabase; gera segredo novo mascarado, configura serviço Modal isolado, obtém URL real, realiza smoke HEVC→H.264/AAC e teste de acesso 401, e **somente então** configura Secrets Supabase e publica `ytc-automate-pair`.
- A documentação foi sincronizada em `a865c38`. Fonte Modal em `6c2123e`, backend em `2d8faf6`, testes em `93f49b4`. Os comandos de conversão foram reproduzidos com o arquivo HEVC enviado, produzindo H.264/AAC 720×1280. Não houve alterações no Flow nem no robô treinado Android.
- **Validação ainda necessária:** confirmar status do workflow automático; em caso de ausência de `MODAL_TOKEN_ID`, `MODAL_TOKEN_SECRET` ou `SUPABASE_ACCESS_TOKEN`, o pipeline para sem substituir a Edge Function. Não afirmar implantação nem funcionamento ponta-a-ponta até checagem do Supabase e teste real do Android.
- O objetivo é converter **antes** de marcar `mv_ytc_imports.completed`, entregar MP4 H.264/AAC compatível para editar/postar, sem alterar arquivos antigos.

## 02/12/2026 — YouTube Create: normalização H.264/AAC antes do Supabase

- Diagnóstico do MP4 real anexado pelo titular: áudio AAC, vídeo HEVC/H.265, 720×1280, 30 fps, ~10s; imagem e áudio existem, mas Windows Media Player acusa codec 0xc00d5212. Teste local de FFmpeg produziu H.264/AAC em MP4 vertical com imagem preservada.
- Implementado **em código, ainda não ativado em produção**: serviço Modal isolado `executors/ytc_transcode/modal_app.py` (validação ffprobe, conversão FFmpeg `libx264`/`aac`, autenticação com segredo independente), atualização da Edge `supabase/functions/ytc-automate-pair/index.ts` para só salvar MP4 normalizado, testes de contrato, workflow manual de publicação e documentação `docs/YOUTUBE_CREATE_H264_NORMALIZATION.md`.
- Os commits iniciais são `6c2123e`, `2d8faf6`, `f4cd26c`, `93f49b4`, `c01607d`.
- Pendente para conclusão: registrar `MV_YTC_TRANSCODE_SECRET` em GitHub/Modal/Supabase, publicar serviço isolado via workflow, preencher `MV_YTC_TRANSCODE_URL` no Supabase, validar endpoint autenticado e publicar a nova `ytc-automate-pair`. **Não implantar Edge Function sem secrets:** erro 503 bloquearia novos vídeos. Não prometer vídeo novo compatível antes do teste real ponta-a-ponta.
- Nenhum MP4 antigo, cena, tabela, perfil ou robô Android/Flow alterado. Serviço de transcodificação pode consumir créditos Modal.

## 02/12/2026 — Histórias: contraste dos botões de prompt e geração

- Escopo visual restrito à etapa de prompts em `src/components/stories/StoriesStudio.tsx` e ao botão GERAR em `src/components/stories/YouTubeCreateScenePanel.tsx`.
- Botão de prompt sem IA: fundo azul-claro, texto escuro, contraste para light/dark. Botão Gemini: gradiente índigo-violeta-fúcsia com texto branco. GERAR de Google Flow e YouTube Create: gradiente correspondente, ícone de reprodução, foco por teclado, hover e aparência desabilitada.
- Mantidos eventos, parâmetros, guardas de bloqueio, conexões Supabase e lógica de MP4. Sem mudanças em robôs Automate/Google Flow, banco ou outros módulos.
- Commits visuais: `0afaefc`, `8cafc1e`, `e133e16`. Verificação estática dos trechos concluída. CI, build e publicação Cloudflare ainda exigem confirmação independente.

## 02/12/2026 — YouTube Create / Automate: entrega do MP4 à Cena 1

- Diagnóstico real no Supabase `meu-vendedor`: tarefas de Cena 1 tinham prompt e 2 imagens e permaneciam em falha/processamento, enquanto uploads MP4 completos eram criados em jobs diferentes sem prompt e imagens. Nenhuma cena nova registrada em `mv_story_clips` desde 27/11.
- Correção mínima em `supabase/functions/ytc-automate-pair/index.ts`: quando o Android não fornece `x-ytc-job-id`, buscar exatamente **um** job `processing` do dispositivo pareado com prompt e sem MP4. Se nenhum ou múltiplos, responder HTTP 409 `missing_or_ambiguous_job_id`. Não criar importação vazia. O melhor caminho ainda é Automate repassar explicitamente o `job_id` recebido no GET.
- `src/components/stories/YouTubeCreateScenePanel.tsx`: quando um job antigo não existe mais, limpar só sua referência local e liberar GERAR; preservar a checagem de vídeo e associação exata com cena.
- Higienização solicitada do Supabase: excluídas 22 linhas `failed` e 16 `processing`, sem arquivo, criadas antes de 02/12/2026 11:00 UTC; preservados 11 registros `completed` com MP4 e 3 clips de cenas. Arquivos de MP4 e seus registros foram mantidos para evitar perda acidental.
- Commits: `5013e9c` (Edge Function), `64878c7` (Cena 1), `7be0ffa` (regressão de código).
- Supabase: `ytc-automate-pair` versão 20 publicada (verify_jwt=false preservado, pois o endpoint valida JWT ou chave do dispositivo internamente).
- Pendente: validar CI do GitHub / publicação Cloudflare do frontend e executar teste real ponta-a-ponta com Automate e MP4 da nova Cena 1. Não declarar sucesso do vídeo sem teste real. Nenhuma alteração feita no fluxo Android treinado nem nos robôs Google Flow.

## 01/12/2026 — CP-69: decisão permanente de login e navegação

Referência: [ADR de modos Mercado Livre](https://github.com/warllemgil/Pagina-de-produtos/blob/ae46daa71f2946a339337d451a9715fa0a48d6b0/docs/DECISAO-MODOS-NAVEGADOR-MERCADO-LIVRE.md).
Legado: app vitrine-mercadolivre-sync, volume vitrine-ml-browser-profile, token administrativo e noVNC. Meu Vendedor: vitrine-ml-private-browser, volume vitrine-ml-user-{UUID hex}, Supabase Auth e grant privado. Não são a mesma sessão. CP-64 removeu Central de Produtos; CP-65 passou a iniciar no login explícito; CP-68 registrou HTTP 403 em diagnóstico automatizado, não prova de falha de login manual.
Regra permanente: Redes abre mode login; Produtos abre mode central, ambos no mesmo vínculo e perfil privado. O modo altera apenas destino inicial do sandbox novo; janela ativa é reutilizada. Não apagar/migrar perfil legado, compartilhar cookies, retirar Central sem autorização ou confundir catálogo com navegação. Fechar preserva perfil. Login confirmado manualmente não comprova persistência. CP-33 permanece vigente. Preservar Histórias, Shopee, Flow, autenticação e dados.
Implementação na branch de recuperação: API envia mode somente em open; confirmação explícita; estado sem promessa de sessão válida. Backend CP-69 registrado na Página de Produtos. Deploy obrigatório na ordem Modal, Edge Function, frontend; testes e aceite real pendentes. Nenhum perfil alterado.

## 01/12/2026 — Recuperação da Central interativa (CP-62)

- Titular autorizou restaurar a Central em Produtos > Mercado Livre. Recuperado acesso interativo via backend privado existente; mantidos catálogo e links privados atuais, autorização individual, grant curto e isolamento. Controles de login em Conta e conexões preservados. Sem alteração de Modal, Supabase, perfis, coleta automática ou demais módulos. CP-33 permanece vigente.
- Validação: revisão de código realizada; CI, build, publicação e teste autenticado ainda pendentes. O perfil legado da Página de Produtos não foi migrado para o vínculo privado.

## 26/11/2026 — Produtos: filtros de exploração recolhidos

- Pedido: a caixa de exploração/filtros de Produtos permanecia fixa durante a rolagem e atrapalhava a navegação. Alteração limitada a `src/components/marketplace/PublicProductCatalog.tsx`: substituído o contêiner `sticky top-0 z-20` por `<details>` recolhido por padrão, com resumo **Filtros de produtos**. Filtros de loja, pesquisa, ordenação e desconto preservados; a tela de resultados não fica coberta pelo painel.
- Contrato revisado em `tests/products-explore-sticky-contract.test.mjs` para exigir estado inicial recolhido, ausência de `sticky` e preservação da estrutura de filtros.
- Commits em `main`: implementação `d45a701042a38d8de8c07d34555c92c6a36dca73`, teste `427f3a8e58647cc344551e9e3a31783bc668c636`. Inspeção de código confirmou os requisitos; CI, build e publicação Cloudflare devem ser verificados separadamente antes de declarar produção atualizada.
- Nenhum executor Modal, treinamento Flow, módulo Histórias, Supabase, backup ou dados de usuário foi modificado. A leitura documental integral prescrita por AGENTS.md ainda não foi concluída nesta tarefa.

## 25/11/2026 — Liberação autorizada para validação e publicação do seletor de perfis

- O responsável autorizou expressamente validar e publicar a alteração de frontend `eaee6ecb6a7cf28647a4f24c18a182c90a7beac4`.
- Contratos inspecionados: botão **Trocar perfil**, lista de contas, `accounts_select`, confirmação de persistência no retorno e bloqueio de seleção com Chrome aberto. Função Supabase `private-browser` v49 ACTIVE já expõe `accounts_select`; não precisa de novo deploy Supabase.
- Publicação deve ser feita exclusivamente pelo pipeline `.github/workflows/ci-cd.yml` disparado por push em `main`, que exige testes, lint, typechecks e build antes do deploy Cloudflare. Este commit é documental para acionar o pipeline; não altera aplicação, configuração, executor, secrets, Chrome de Produtos ou Histórias.
- Até confirmação independente do resultado do workflow e da versão Cloudflare, **não considerar a publicação concluída**. Teste real de seleção/reabertura autenticada permanece necessário.

## 25/11/2026 — Botão Trocar perfil explícito em Redes / Flow Produtos

- Relato real: a interface anterior mostrava apenas Consulta de perfis, não uma ação de troca claramente visível.
- Corrigido em `src/components/auth/PrivateBrowserConnection.tsx`, commit `eaee6ecb6a7cf28647a4f24c18a182c90a7beac4`: botão **Trocar perfil** sempre visível ao lado de **Consultar perfis**, abre seletor de contas e botão **Confirmar troca de perfil**; quando ainda não há lista, solicita consulta. Exibe o perfil atual e explica que é necessário **Encerrar** o Chrome antes de confirmar a seleção.
- A confirmação envia `accounts_select` ao serviço existente e exige que ele retorne o perfil selecionado. A preferência deve ser usada automaticamente na próxima inicialização pela rotina existente do navegador. Não há tentativa de trocar com Chrome aberto nem fechamento automático de uma geração ativa.
- Mudança somente na interface de Produtos: sem alteração do executor, da autenticação, do treinamento, dos perfis físicos, ou do módulo Histórias. Nenhuma geração real foi disparada.
- **Pendente**: execução CI, deploy Cloudflare e teste autenticado de troca/reabertura. Leitura de todos os Markdown do projeto não concluída nesta sessão.

## 25/11/2026 — Seleção de perfil persistente do Chrome em Redes/Flow Produtos

- Pedido: escolher um dos perfis já existentes de Produtos na seção **Perfis do Chrome** e abrir automaticamente o perfil selecionado, sem passar pelo seletor de perfis do Chrome.
- Commit de frontend `75a04e15c6eea848616cf53ed20361056fee7c61`: `PrivateBrowserConnection.tsx` agora permite **Usar este perfil** ao lado de perfis não selecionados. A chamada autenticada `private-browser` usa a ação já definida `accounts_select` e envia somente o ID da conta listado pelo serviço. A UI exige confirmação do backend antes de marcar o perfil selecionado e recupera o estado com `accounts_list` em caso de erro.
- Troca bloqueada enquanto Chrome de Produtos estiver aberto, ocupado ou durante outra consulta/seleção, obedecendo ao contrato do backend `browser_must_be_stopped`. O perfil selecionado fica persistido no controlador do navegador; uma nova abertura deve usar diretamente o perfil isolado configurado pelo serviço.
- **Não houve alteração** de robô, seletores de treinamento, Google Flow, cookies, segredo, perfil armazenado, Modal, Edge Function, produto em geração ou qualquer arquivo de História Flow. Não houve criação/exclusão de perfis nem geração de vídeo.
- **Validação pendente:** confirmar CI, publicação Cloudflare e teste real autenticado de seleção + fechamento + reabertura; a leitura integral de todos os documentos `.md` exigida por `AGENTS.md` ainda não está completa nesta sessão. Não anunciar funcionamento em produção sem teste real.


## 25/11/2026 — Redes/Flow Produtos: consulta read-only de perfis do Chrome

- Pedido: mostrar perfis do navegador de Produtos diretamente na aba Redes, sem abrir Chrome, mudar perfil, efetuar login nem gerar vídeo.
- Implementação proposta somente em `src/components/auth/PrivateBrowserConnection.tsx`: botão **Consultar perfis** / **Atualizar perfis**, consulta autenticada preexistente `private-browser` ação `accounts_list`, exibição da lista, perfil selecionado e estado aberto/fechado. Nenhum endpoint, robô, treinamento, executor ou perfil é alterado.
- Sem modificação do História Flow ou do backup `produto_flow`. `forbidden` mantém bloqueio do Supabase e é explicado na interface; nunca ignorar autorização.
- Validação automatizada e deploy devem ser conferidos no GitHub Actions. Não há inspeção da lista privada real nem teste autenticado do usuário neste momento.
- Leitura documental integral exigida por `AGENTS.md`: **não concluída** nesta tarefa; foram conferidos `AGENTS.md`, código relacionado e trechos de arquitetura/estado. A implementação precisa de revisão documental complementar antes de ser tratada como conformidade integral.


## 25/11/2026 — Produtos Flow: visualização opcional do Chrome na etapa Acompanhar vídeo

- Pedido: botão **Exibir navegador/Ocultar navegador** para acompanhar o robô de Produtos e observar possíveis falhas. Implementação limitada a `src/components/videos/ProductFlowProduction.tsx`, reutilizando o ticket autenticado do viewer já utilizado em Redes/Produtos (`private-browser` ação `view`). Chrome permanece oculto até o clique explícito, e ocultar não para a geração. Erros do viewer aparecem separadamente, inclusive durante falha da geração.
- Ao receber MP4 ou encerrar o Chrome, o viewer é recolhido. Nenhum recurso de Histórias foi modificado. Não afirmar teste real autenticado do viewer sem comprovação; verificar o status final do GitHub Actions do commit de implementação.
## 24/11/2026 — Backup final consolidado do HIST_FLOW (A+B concluídos)

- O responsável confirmou em teste real: **"Chat tudo perfeito, Finalizamos o treinamento hist_flow"**. Estado final válido: geração autorizada pelo A, monitor 90s/120s + dez tentativas a cada 10s, download B em 720p, clique em Concluir, transferência privada do MP4 e visualização no Meu Vendedor.
- Criado snapshot Git autossuficiente para código: **aplicação e Edge Function da produção `main@6a36a550e8e27b741a7926b0b9df274f530c8de6` + árvore completa do executor Modal isolado `executors/historia_flow@22f6fdbbd8dc08ff3fcde12bd1193b88d18301b7` da branch `feat/historias-treino-b-download-existente-20261124@52edd10821198c5369627dad92af83bb705a9f52`**.
- Manifesto detalhado em `BACKUP_HIST_FLOW_FINAL_2026-11-24.md`. A referência antiga `backup/historia-flow-geracao-confirmada-20261124` foi **substituída por esse snapshot final por atualização controlada da referência Git**, sem manter a versão incompleta sob o mesmo nome. O SHA histórico antigo `18bb8edb0146dabea94c78ca11ca60a8ec676b26` está documentado apenas para rastreabilidade.
- Conferido via GitHub: árvore exata de Histórias preservada, arquivos do monitor A→B, seletor B, frontend e Edge presentes, árvore Git não truncada. Publicações anteriores: Modal Action `45394955433` e Cloudflare Action `45395037502`, ambas aprovadas; Edge `hist-flow-browser` v21.
- **Não foram copiados tokens, segredos, sessão Google, perfil Chrome nem MP4s do Volume remoto.** O snapshot protege os arquivos-fonte, testes, configurações versionadas e o contrato de integração, não os dados privados externos. Não foi realizado um novo consumo de créditos, deploy ou geração de vídeo durante o backup. O robô de Produtos e o backup geral de Histórias de 22/11 permaneceram inalterados.
- Estado: **backup final criado e verificado**. Não efetuar mudanças posteriores no snapshot; novas evoluções devem ocorrer em branches de trabalho.

## 24/11/2026 — União dos Treinamentos A → B em Histórias (verificação temporizada)

- **Base comprovada pelo responsável:** Treinamento B baixou MP4 do Flow, clicou em Concluir e enviou vídeo à interface Meu Vendedor, confirmado pelo usuário em teste real. Preservar esse comportamento e o treinamento B independente.
- Pedido de integração: depois do clique **Gerar** do Treinamento A, iniciar monitor de disponibilidade do novo vídeo, com verificações **90s**, **120s**, depois **130, 140, 150, 160, 170, 180, 190, 200, 210 e 220s** em relação ao clique. Total máximo **12 verificações**, sendo 10 repetidas a cada 10s após os dois testes iniciais. Se o vídeo ficar pronto, interromper verificações e executar o B apenas uma vez (720p → confirmar MP4 → Concluir → prévia no Meu Vendedor). Se não ficar pronto em 12 testes, encerrar sem novo comando Gerar.
- Implementação isolada: `executors/historia_flow/story_auto_chain.py` contém o agendador com tempos fixos, cancelamento e critérios seguros. `compat_control.py` somente inicia a tarefa quando `/session/stage` registra `generationStarted=true`, há `click_generate` nos eventos e o observador treinado `app.generation_watch` está ativo para o projeto. A verificação usa `GET /session/video/generated-ready`, que compara mídia nova ao baseline da geração e abre o editor apenas depois de detectar um cartão novo, sem selecionar mídia antiga voluntariamente. B executa por `/session/video/train-existing`, sem gerar novamente. Novo `auto-status` exige a autenticação e o vínculo exclusivo de dono da sessão.
- Interface: `FlowBrowserAccounts.tsx` monitora `auto-status`, mostra tentativa/intervalo e, ao completar B, invoca a transferência já validada `video-file` para apresentar MP4 no player. Função Edge `hist-flow-browser` adiciona `auto-status`, `autoStarted` e `autoRunId` com sanitização de valores. Botão de Treinamento B manual mantido.
- Testes de lógica em `test_story_auto_chain.py`: verificam os 12 instantes, parada após encontrar aos 130s, bloqueio de download sem disponibilidade, falha no gerador e cancelamento da tarefa antiga. Testes da ponte em `test_compat_control.py` verificam autorização de geração e consulta/cancelamento; foram isolados de loops curtos do TestClient.
- Não alterados `app.py` ou os módulos copiados bit a bit, robô de Produtos, secret, perfil Chrome ou a lógica do download 720p. **Status:** código enviado ao GitHub; CI, deploy Modal/Edge/Cloudflare e resultado integrado real são etapas independentes, não declarar vídeo novo produzido/teste concluído. A tarefa em memória do Modal pode ser interrompida se o container cair; a interface mantém consultas periódicas enquanto aberta. Leitura integral da documentação geral do projeto ainda não concluída nesta sessão.

## 24/11/2026 — Marco validado: Treinamento B entrega MP4 na interface do Meu Vendedor

- **Confirmação do responsável em teste real:** "Perfeito chat, funcionou." O Treinamento B reconheceu `Concluir`, baixou o MP4 do Flow e conseguiu trazer o vídeo para a interface do Meu Vendedor. Este resultado real substitui o status anterior de "transferência pendente de confirmação"; a gravação manual em uma cena específica é outra funcionalidade e não foi atestada por essa confirmação.
- Componentes envolvidos: robô isolado `executors/historia_flow/story_download_training_b_selector.py`, `story_download_training_b.py`, ponte autenticada `compat_control.py`, `hist-flow-browser` no Supabase e player em `FlowBrowserAccounts.tsx`.
- **Próxima fase solicitada:** unir Treinamento A (clicar Gerar) e B (verificar novo vídeo, download 720p, Concluir, transferência). Cadência a partir do clique em Gerar: primeira verificação aos 90 segundos; segunda aos 120 segundos; mais dez tentativas de 10 em 10 segundos (130 a 220 segundos). Encerrar assim que o vídeo novo esteja comprovadamente pronto, sem selecionar mídia antiga, sem refazer geração e sem alterar o robô de Produtos.
- **Status desta seção:** marco real do B confirmado pelo responsável; união A→B ainda é uma solicitação em implementação, não validar como concluída antes de testes CI, deploy e teste real. Não incluir credenciais, cookies nem nome/URL de arquivo pessoal.

## 24/11/2026 — MP4 do Flow recebido e opção de salvar na cena

- Além da prévia automática do MP4 baixado pelo Treinamento B em `Conta e conexões > Histórias`, a interface possui uma opção **recolhida** `Vincular este MP4 a uma cena de Histórias`: consultar projetos do usuário, escolher explicitamente projeto + cena de 1 a 12 e gravar no bucket privado `mv-story-clips`, com prefixo `<auth.uid()>/<project>/scene-<number>/<uuid>.mp4`.
- Antes do upload, valida sessão, projeto pertencente ao usuário e ausência de clipe naquela cena. Upload exige MIME `video/mp4` e a política de Storage já existente. Registro em `mv_story_clips` só é inserido após upload; caso o insert falhe, tenta remover o objeto recém-enviado. Nunca sobrescreve clipes existentes e nunca escolhe cena sozinho.
- A tela `StoriesStudio.tsx` já possui `refreshStoryClips` e player por cena quando a ferramenta da cena é Google Flow; após salvar, abrir/atualizar o projeto permite assistir ao MP4 privado. Isso não monta vídeo nem publica em plataformas.
- Consultado remotamente o Supabase: tabela `mv_story_clips`, bucket privado `mv-story-clips` e duas políticas de read/upload por titular existem. `hist-flow-browser` ativo na versão 20, JWT obrigatório. Modal de Histórias passou validação unitária e smoke test. Teste real de transferência, reprodução e upload autenticado depende de execução do responsável.
- Código isolado no Modal permanece separado do robô de Produtos. Cloudflare da `main` publica após testes em Actions; verificar resultado da action mais recente antes de liberar o teste. A prévia no navegador permanece temporária até o usuário salvar na cena ou no computador.
- A leitura integral dos 62 arquivos Markdown do repositório não foi concluída nesta sessão; não declarar conformidade documental integral.

## 24/11/2026 — Transferência privada do MP4 do Treinamento B para o Meu Vendedor

- Responsável confirmou que o treinamento encontra `Concluir` e pediu que o MP4 já baixado apareça na interface Meu Vendedor sem gerar outro vídeo.
- No serviço Modal **isolado** de Histórias: `story_download_training_b.py` grava apenas a identidade HMAC do último MP4 concluído em arquivo privado do volume `/data/browser`, com validade de até 24h; `compat_control.py` expõe a ação autenticada `video-file` restrita ao proprietário pinado, que compara identidade, validade e arquivo regular e devolve somente os bytes MP4 via `FileResponse`. Nunca fornece path de Chrome, nome pessoal, cookies, prompt, segredo ou URL pública. Foram acrescentados testes de pinning de proprietário, ausência do arquivo e transmissão fiel dos bytes em `test_compat_control.py`.
- Em `supabase/functions/hist-flow-browser/index.ts` no branch `main`: `video-file` reutiliza Auth JWT e a chave de proprietário derivada, repassa o stream do Modal sem expor segredo; limita Content-Length a 100 MB e entrega `application/octet-stream` ao SDK Supabase para ser interpretado como Blob, mantendo o MP4 de origem validado como `video/mp4`. Função `hist-flow-browser` publicada na versão **19**, JWT obrigatório.
- Em `src/components/auth/FlowBrowserAccounts.tsx` no `main`: após Treinamento B bem-sucedido, solicita os bytes, cria Blob `video/mp4`, mostra player e botão `Salvar MP4` em Conta e conexões / Histórias; botão `Receber último MP4 sem baixar novamente` permite retry. Player é prévia temporária **na sessão do navegador** e ainda não associa automaticamente MP4 ao projeto/cena nem salva no bucket `mv-story-clips`. Não afirmar persistência por cena.
- Transferência, seleção, download 720p e clique Concluir independentes: se transferência falhar, manter no relatório que download foi confirmado e transferência pendente.
- Modal de Histórias passou deploy e smoke test `45390534759` e validação de paridade `45390534974`. Frontend em publicação automática CI/CD na main; confirmar deploy Cloudflare e teste real autenticado separadamente.
- Robô de Produtos, módulos 1/2/3 imagens, `app.py` imutável, perfil Chrome, geração e credenciais não foram alterados. Não foi gerado vídeo adicional nesta mudança.
- Inventário anterior de 62 documentos Markdown permanece com leitura integral não concluída; não declarar auditoria documental completa.

## 24/11/2026 — Relatório detalhado do Treinamento B (clique Concluir)

- Problema reportado: tela mostrava apenas “Treinamento B iniciado / Procurando vídeo concluído / Download não confirmado: hist_flow_native_operation_failed (Modal HTTP 409)” sem coordenadas nem etapa; confirmar download ou clique pela mensagem genérica era impossível.
- Causa identificada: `story_download_training_b.py` lançava HTTP 409 e registrava somente `stage`/contagens em logs Modal; `compat_control.py` convertia alguns códigos desconhecidos em erro genérico; Supabase Edge e frontend não tinham contrato de diagnóstico do Treinamento B.
- Implementado: na **cópia isolada** `story_download_training_b_selector.py`, capturar `clickTrialPassed`, `clickDispatched` e `targetVerified` sem mudar coordenadas nem sequência de 720p; no `story_download_training_b.py`, retornar resposta controlada com `failed`, código permitido, etapa, motivo, coordenadas inteiras e flags, inclusive em falhas, evitando perder tudo no HTTP 409. A função `hist-flow-browser` sanitiza e repassa esses campos; `FlowBrowserAccounts.tsx` exibe etapa, motivo, quantidade de botões, X/Y, 720p, verificação de alvo, tentativa de clique, envio do clique e fechamento do editor.
- Resposta de erro não contém prompt, cookies, tokens, URL de sessão ou conteúdo da página. O download só é marcado concluído quando a rotina informa sucesso; a mudança **não** envia MP4 ao Storage Meu Vendedor nem gera vídeo novo.
- Alterações do Modal permaneceram no branch `feat/historias-treino-b-download-existente-20261124`, enquanto Edge e frontend foram gravados na `main` para o deploy de produção. Supabase Edge `hist-flow-browser` foi publicado na versão 17. Modal publicado por Actions `45385580388`. A publicação do frontend depende da conclusão do workflow `45385672201`; validar antes de orientar novo teste.
- Inventário de 62 documentos Markdown foi identificado anteriormente, mas leitura integral não concluída nesta sessão. Não declarar revisão documental completa.

## 24/11/2026 — Treinamento B isolado para baixar vídeo da biblioteca (sem gerar outro)

- Resultado informado pelo responsável: o robô Histórias já gera vídeo, mas o download automático ainda falha. Objetivo atual é recuperar exatamente o treino separado de download de vídeo **já existente**, como no robô de Produtos, sem consumir créditos de geração.
- Encontrado treinamento original em `browser-service/app.py` commit `fe614cf4` (ação `/session/video/train-download`) e rotina `flow_video_download.py` no commit `8e661568`. O controlador de Histórias preservou a função original, mas a ação antiga exigia `generation_watch.active/ready`, impedindo testes com vídeo da biblioteca anterior.
- Branch de teste `feat/historias-treino-b-download-existente-20261124`: criado apenas `story_download_training_b.py`, nova rota privada e ação `train-download` em `compat_control.py`, passagem JWT Supabase na Edge `hist-flow-browser` e botão separado na interface Histórias. Confirmar explicitamente antes de baixar. O teste não envia prompts, imagens, nem clica em Gerar; reutiliza a seleção de vídeo/editor/download/720p original e exige um MP4 novo concluído no Chrome.
- Nunca alterar `app.py`, `flow_references/single_image.py`, `two_images.py`, `three_images.py`, `flow_video_download.py`, robô de Produtos, cookies, login, Secrets, usuário dono ou volume. Backup principal permanece na branch `backup/historia-flow-geracao-confirmada-20261124` commit `18bb8edb0146dabea94c78ca11ca60a8ec676b26`.
- Estado **não concluído** até testes/CI, deploy isolado Modal, deploy Edge Supabase e Cloudflare, e teste de download autenticado. Não afirmar que vídeo baixou nem que foi entregue à biblioteca Meu Vendedor. O arquivo `historico.md` existente possuía versões históricas; esta entrada prevalece só como descrição do teste atual, não substitui logs.
- Regra AGENTS: 62 documentos Markdown identificados; leitura integral geral não concluída, incluindo `historico.md` extenso. Antes de outras mudanças amplas, completar leitura dos documentos pendentes.

## 23/11/2026 — Correção estritamente sequencial das configurações do Google Flow de Histórias

- Usuário identificou falha real `flow_settings_panel_not_found` às 21h38 após upload/inclusão de três imagens e clique no ícone de configurações; a interface nova divide o menu em `Configurações do agente` e `Padrões de vídeo` e não apresenta mais o painel único com botão `Salvar`. O código treinado original procurava precisamente o painel antigo e falhava antes de chegar à proporção.
- Sequência solicitada e implementada no adaptador isolado: **abrir Configurações do agente → clicar explicitamente em Nunca e verificar → entrar em Padrões de vídeo → selecionar/verificar 9:16 → Voltar → Voltar**. Nenhuma escolha de modelo, x1, áudio ou configuração de imagem é alterada.
- O adaptador `executors/historia_flow/story_video_settings.py` é instalado **somente durante a chamada autenticada `/session/stage`** pela ponte `compat_control.py`; o método treinado é restaurado no `finally`. A inicialização do Modal `modal_app.py`, o controlador imutável `app.py`, os três módulos de imagens e o robô de Produtos permanecem intactos. Eventos fixos permitem determinar qual etapa foi confirmada.
- Para evitar repetir o problema de vinculação de perfil ocorrido após um deploy anterior, o script de publicação reutiliza o Secret `mv-historia-flow-control` já existente, sem recriá-lo ou atualizá-lo. Não altera segredo do Supabase, login Google, cookies, volume, arquivo do proprietário ou senha.
- Testes de sequência com mocks sem Google Flow, paridade Python, compilação e testes CI exigidos; validação no navegador autenticado ainda deve ser verificada separadamente. **Nenhum crédito de vídeo foi usado por este ajuste**.
- Leitura documental inicial: identificados os 62 arquivos Markdown do Git; `AGENTS.md`, `.github/copilot-instructions.md`, `README.md`, `HISTORICO.md`, `executors/historia_flow/AGENTS.md`, `executors/historia_flow/README.md`, `AJUSTES_ESTUDIO.md`, `ASSISTENTE_DE_DIVULGACAO.md` e `ATUALIZACOES.md` integralmente; `historico.md` parcialmente (linhas 1–780); outros arquivos ainda não lidos integralmente nesta sessão. Não considerar a exigência integral do `AGENTS.md` concluída.

## 23/11/2026 — Reversão controlada do ajuste de Padrões de vídeo após HTTP 403

- Relato: após PR #28 (ajuste solicitado apenas do painel de vídeo), `hist-flow-browser` começou a retornar `hist_flow_executor_unavailable` e `Modal HTTP 403` já no comando de iniciar o navegador, antes de qualquer clique do robô.
- Inspeção do diff real de PR #28: além do adaptador `story_video_settings.py`, modificou o carregamento de `modal_app.py`, dois workflows, testes e documentação. O workflow de publicação atualiza `mv-historia-flow-control` usando `HIST_FLOW_EXECUTOR_SECRET` do GitHub. Essas alterações de inicialização e publicação extrapolaram o ajuste visual pedido. 
- O HTTP 403 específico continua previsto **exclusivamente** na verificação `hist_flow_owner_mismatch` do `compat_control.py`; a Edge Function mascara a resposta e apresenta somente HTTP 403. Seu vínculo é `SHA256(SHA256(historias:user.id:secret))` armazenado em `historia-owner.sha256` no volume Modal. Se o Secret do servidor mudou, o hash muda sem trocar o usuário; isso é hipótese e não prova de que a chave foi alterada.
- Rollback **exato da árvore do PR #28**: a branch `fix/historias-restore-before-settings-403` restaurou a árvore do commit `4d8444c7224e2cbaaed522effd42eb0b711f4d9e` com commit de reversão, removendo o hook da nova configuração e seu arquivo, sem modificar o perfil persistente, o código treinado, o robô de Produtos nem os segredos diretamente.
- Reativação do workflow isolado apenas para testar e reimplantar o código anterior do Modal. Esta execução ainda precisa ser verificada. Reverter o código **não garante** corrigir um possível hash de proprietário divergente; nunca apagar/reatribuir o proprietário para contornar isolamento sem verificar a conta titular.
- Não iniciar geração de vídeo, não limpar cookies, não deletar `historia-owner.sha256` e não modificar autenticação do Google para diagnosticar. 
- Registro documental: a leitura integral dos 62 arquivos Markdown não foi concluída nesta sessão; este rollback emergencial foi restrito à árvore anteriormente aprovada e ao gatilho de CI. Antes de qualquer desenvolvimento de novas funcionalidades, completar a revisão documental.


## 23/11/2026 — Rastreio de cliques do robô Histórias: 409 com código da etapa

- A falha relatada `hist_flow_native_operation_failed (Modal HTTP 409)` ocorre depois que a Edge Function recebe um 409 do Modal. O controlador treinado em `executors/historia_flow/app.py` retorna códigos específicos (`new_project_button_not_found`, `flow_project_not_active`, `prompt_field_not_unique`, `flow_interaction_failed` etc.) e mantém últimos eventos `stage_started`, `click_new_project`, `stage_failed`. A ponte anterior descartava os códigos sem prefixo `flow_` e interrompia a leitura do histórico quando a etapa falhava.
- Mudança SOMENTE na ponte `compat_control.py`, Edge Function `hist-flow-browser` e painel `FlowBrowserAccounts.tsx`: allowlist explícita dos códigos do treinamento; em erro consulta `/session/status`, entrega eventos sanitizados, `lastAction`, `stage`, `failed`, `detail` com resposta estruturada (sem HTTP 502 genérico para falhas controladas). Relatório legível em português, preservando código, horário e a distinção entre tentativa de clique e clique efetivamente confirmado.
- `click_new_project` é emitido ANTES de `candidate.click()`, logo não significa que o clique ocorreu com sucesso. `flow_project_not_active` significa que o editor não foi confirmado após tentativa; pode decorrer de carregamento, mudança de interface, seleção, nova aba ou timeout. O iframe do Meu Vendedor **não** determina o viewport CDP da sessão.
- Testes simulam falha antes de localizar o botão, erro de navegação depois de marcar clique, e sanitização de mensagens potencialmente sensíveis. Código treinado, módulos `single_image.py`, `two_images.py`, `three_images.py`, perfis Google e Produto mantidos.
- Evidência externa: Supabase `hist-flow-browser` retornou HTTP 502 em 23/11/2026 22:48:33Z, após resposta 200 às 22:47:35Z. Os logs do Supabase não identificam qual seletor falhou; a instrumentação detalhada ainda depende de novo teste controlado na conta autorizada.
- Estado de entrega: código em branch `fix/hist-flow-409-click-trace-20261123`; não considerar implementado/publicado antes dos workflows de CI, deploy do Modal isolado, função Supabase e frontend Cloudflare. Nenhuma geração foi iniciada nesta correção.
## 23/11/2026 — Corrigir encaixe do navegador e restaurar Google Flow no Início

- Pedido: remover o botão de ampliação introduzido por engano e enquadrar a tela do navegador no retângulo original; restabelecer Google Flow na página Início; não encerrar sessão sem ação explícita e nunca apagar login Google por limpeza de cache.
- Alteração estritamente no frontend Histórias: iframe único, `w-full`, `aspect-[8/5]` (corresponde à resolução interna 1280×800), sem altura fixa de 480/800px, controles de ampliação ou reconfiguração de tela. Não altera viewport interno, Playwright, seletores ou robô de Produtos.
- Card Google Flow recolocado na página Início, levando à área existente `/entrar#google`; nenhum login ou sessão compartilhado.
- Não foi adicionada limpeza de cache: apagar dados do perfil poderia invalidar a sessão Google; o navegador só recebe comando de encerramento pelos controles explícitos existentes. A infraestrutura Modal pode encerrar contêiner ocioso e reabrir com perfil persistente; não prometer processo permanentemente ativo sem custo.
- Regressão frontend e testagem CI/deploy pendentes antes de declarar publicação. 


## 23/11/2026 — Correção de visualização e diagnóstico do robô de Histórias

- Evidência concreta: a tela integrada do Chrome tinha iframe fixo `h-[480px]`, comprimindo o desktop interno de 1280×800. Criado botão **Ampliar navegador / Voltar à página** que expande o **mesmo iframe** sem alterar viewport, zoom, coordenadas, módulos de seleção de 1/2/3 imagens ou robô de Produtos.
- Em `23/11/2026 19:21 BRT`, consulta a `function_edge_logs` no Supabase mostrou `hist-flow-browser` HTTP 502 ao enviar 3 imagens, seguida de POST HTTP 200. Isso não identifica o seletor culpado; pode ser falha interna do estágio do Flow. O serviço antigo mascarava erro do controlador como `hist_flow_native_operation_failed`; a Edge Function também descartava o detalhe.
- Adicionados códigos diagnósticos estritamente permitidos por regex e persistência apenas de códigos, sem conteúdo de página ou credenciais. O relatório do frontend passa a exibir `Modal HTTP` e `executorDetail` quando retornados, para permitir nova análise sem reescrever seletores treinados.
- Branch `fix/historias-viewer-diagnostics-20261123`. Validar CI e deploys Modal, Edge Function e Cloudflare separadamente. **Nenhuma geração MP4 foi realizada na investigação.**

## 23/11/2026 — Estado atual: executor e frontend publicados, testes reais pendentes

- Código integrado em `main` pelo [PR #24](https://github.com/warllemedicao/Meu-Vendedor/pull/24), commit `344283df7f7f1f55a61117bb045e1aff7e282976`.
- Modal Histórias `meu-vendedor-historia-flow` implantado por [Actions #45274711108](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45274711108), endereço `https://proelite-gil4--meu-vendedor-historia-flow-gateway.us-east.modal.run`; endpoint `/control` sem bearer responde HTTP 401; health autenticado aprovado em [#45275486426](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45275486426).
- Frontend `meu-vendedor` publicado no Worker Cloudflare com validação completa e teste HTTP por [Actions #45275875652](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45275875652).
- Não foi criado Secret adicional no GitHub; reutilizados `HIST_MODAL_TOKEN_ID`, `HIST_MODAL_TOKEN_SECRET`, `HIST_FLOW_EXECUTOR_SECRET`. Mantida a URL existente para não exigir atualização da variável `HIST_FLOW_EXECUTOR_URL` no Supabase, cujo valor não foi diretamente inspecionado.
- A função Supabase `hist-flow-browser` estava `ACTIVE` v13, porém o fluxo autenticado da Edge até o Modal **não foi testado com JWT do usuário**. O navegador do novo volume ainda exige validação de persistência real do login, 1/2/3 referências, geração e download MP4. Nenhum vídeo foi gerado nesta entrega. Respeitar a elegibilidade e os limites de idade exigidos pelo Google Flow.
## 23/11/2026 — Modal Histórias publicado: testar a integração

- Deploy validado no GitHub Actions `45274711108`. Endereço preservado `https://proelite-gil4--meu-vendedor-historia-flow-gateway.us-east.modal.run`, proteção de acesso sem token HTTP 401. Volume isolado e seleção de imagens originais preservados.
- Próximo: validar `GET /health` autenticado em CI, publicar frontend modificado na Cloudflare, testar o usuário no navegador e salvar nova sessão Google. Sem login/MP4 real confirmado.

## 23/11/2026 — Histórias Flow: cópia e adaptador criados, publicação bloqueada

- Branch `feat/historias-flow-copia-fiel-20261123`; diretório `executors/historia_flow/` preserva os módulos treinados originais e hashes `PARIDADE.json`. Pasta antiga removida **só nessa branch**, não na produção.
- Compatibilidade `compat_control.py` adicionada como ponte para `hist-flow-browser`. Nunca modificar `app.py` ou `flow_references/` para ajustar API. Login salva ao encerrar o Chrome; autosave da interface Histórias foi retirado.
- CI Python paridade/ponte e Node isolamento aprovado em `45234329130`. Confirmar CI com TypeScript/lint na execução subsequente.
- **Bloqueios restantes:** não foi realizado deploy do Modal novo; cadastrar origem `HIST_FLOW_BROWSER_PUBLIC_ORIGIN` em GitHub e conferir `HIST_FLOW_EXECUTOR_URL` do Supabase. Não liberar `HIST_FLOW_MIGRATION_APPROVED` antes de validar a URL final, acesso, autenticação, perfil persistente e 1/2/3 imagens no Flow. Nenhum MP4 real confirmado.

## 23/11/2026 — Continuação: migração segura do robô treinado para Histórias

- Nova branch isolada: `feat/historias-flow-copia-fiel-20261123`. Código treinado foi copiado de `feat/navegador-proprio-chromium:browser-service/` (commit `8e661568685358f4ec25d91eaa645119407076e2`) para `executors/historia_flow/`; comparar hashes em `PARIDADE.json` e testes. A antiga pasta `executors/robo_historia_flow/` foi removida apenas nesta branch.
- Leia o `AGENTS.md` e `README.md` da nova pasta antes de qualquer modificação. **Proibido treinar novamente** a seleção de imagens no lugar de copiar os módulos certificados. Não modificar o robô de Produtos.
- Modal exclusivo `meu-vendedor-historia-flow`, Secret `mv-historia-flow-control`, volume `mv-historia-flow-profile`. Não tocar Secret ou volume de Produtos. Os valores dos tokens permanecem fora do Git.
- **Pendente bloqueante:** adaptar com segurança `hist-flow-browser` ao contrato nativo `/session/*` e `/viewer` (o contrato antigo é `/control` e `/view#`); validar autenticação e isolamento por usuário e migração de sessão. A publicação está deliberadamente bloqueada, não configurar `HIST_FLOW_MIGRATION_APPROVED=true` até testes aprovados.
- Antes de publicar: validar CI, login no Modal novo, direitos de imagens, 1/2/3 referências, geração com confirmação e MP4. Não foram realizados testes com conta real nem consumidos créditos nesta reconstrução.

## 22/11/2026 — Revisão das 12 cenas sem troca acidental de projeto nem nova geração

- Na etapa **Roteiro**, removido o painel **Projetos salvos (N)** que permitia reabrir outro roteiro quando o usuário já havia selecionado o tema/projeto. A seleção original permanece no fluxo Temas.
- Caixa **Alterar personagem** movida para imediatamente antes do cartão da cena aberta, visível no passo de revisar roteiro. O botão **Aplicar troca nas 12 cenas** atualiza globalmente as identidades. Edição normal de cena continua local (índice de `scene.number - 1`).
- Na etapa de prompt, após **Copiar prompt**, mostrar **Cena N+1**. O avanço apenas salva o texto e revisão da cena, verifica erros de persistência e abre a próxima cena já gerada. Nenhum `generateOneBlock` ou chamada Gemini acontece durante a navegação.
- Testes `story-editorial.test.mjs` atualizados. Confirmar CI e deploy. Preservar o gerador de prompt que mantém todas as falas juntas numa cena, e não alterar robô, imagens ou outros fluxos.

## 22/11/2026 — Histórias simplificada para roteiro e prompts

- Código da `main` concentra o fluxo em **Temas → Roteiro → Ferramenta → Prompts**. Biblioteca de clipes, montagem, publicação e entradas de upload MP4 não são mais exibidas; métodos de upload/visualização/aprovação de vídeos foram retirados da interface de Histórias.
- NÃO excluir MP4s históricos do Storage `mv-story-clips` ou do banco `mv_story_clips` automaticamente. Estes dados podem permanecer armazenados e serão tratados em trabalho posterior específico. O envio de imagens dos personagens, pelo bucket `mv-story-images`, permanece funcional.
- Troca do personagem na caixa **Alterar personagem** atualiza as 12 cenas, as falas, a ficha visual e referências de nomes em textos; prompts antigos são invalidados. O bloqueio por MP4 legado foi retirado porque estes vídeos não participam mais do fluxo atual.
- Corrigida limpeza de `sceneCharacterDrafts` ao abrir/criar roteiro. A interface de preparação do prompt preserva todas as falas de cada cena em um único comando e recolhe instruções secundárias.
- Testes de contrato revisados. Pendência: confirmar **CI completo (testes, lint, typecheck, build)** e publicação Cloudflare. Evitar mexer no robô Flow, arquivos IMAGEM1/2/3 ou serviços fora da aba Histórias.

## 19/11/2026 — Verificação Gemini de Histórias sem geração

- O AI Studio mostrou uma resposta rápida para "OK", mas a captura exibiu no seletor `Gemini 4 Hydrogen` mesmo com `model=gemini-3.8-flash` no endereço. Portanto o teste isolado não prova que o modelo configurado no Meu Vendedor respondeu.
- Acrescentada ação autenticada `diagnose_topics` em `story-studio` que faz apenas GET de metadados do modelo usando a chave `HIST_TEMA_GEMINI_API_KEY` em header `x-goog-api-key`, com timeout de 8 segundos, sem `generateContent` nem consumo de tokens de inferência. Exibe sucesso, latência e suporte declarado ao método; erros HTTP e transporte mantêm categorias seguras sem chaves ou mensagens brutas.
- Adicionado botão `Verificar Gemini sem gerar temas` ao formulário, sem alterar quotas, OAuth, Modal, Google Flow, IMAGEM1/2/3 ou demais APIs. Os limites 5/10/15/20 temas permanecem intactos.
- A verificação metadata-only não prova que a geração funcionará; continuar investigação só após observar resposta, sem novas chamadas de geração automáticas.

## 19/11/2026 — Histórias: diferenciar timeout da Gemini de falhas de autenticação

- Usuário informou `generation_failed` após espera longa ao gerar 5 temas. Logs mostram POST da função `story-studio` concluído como HTTP 502 aproximadamente 60 segundos após o preflight, sem erro HTTP do Google registrado na tentativa. Isso é compatível com o abort de 60 segundos, mas não prova timeout sem o novo diagnóstico.
- Em `story-studio`, o abort explícito agora resulta em `gemini_timeout`; falha de transporte `TypeError` vira `gemini_network_error`. Os logs registram apenas motivo permitido, finalidade e modelo, sem chaves, payload, mensagem original nem prompts. Nenhum retry automático.
- Frontend apresenta texto específico orientando não repetir geração ao receber essas categorias. A autenticação de usuário ocorre antes da chamada Gemini e recusas retornam `unauthorized` HTTP 401, não `generation_failed`.
- Não alterados OAuth, segredos, Cloudflare, Modal, robô Flow nem arquivos IMAGEM1/IMAGEM2/IMAGEM3. Nenhuma chamada Gemini de geração executada por esta correção.

## 19/11/2026 — Gerador de temas limitado a 5–20 e reparo de publicação

- Formulário Histórias agora oferece exclusivamente 5, 10, 15 ou 20 temas; padrão 5. O lote de geração foi limitado a 20 no frontend e o backend rejeita contagens acima de 20.
- Corrigida a falta de uma chave `}` na mensagem de status do JSX (linha ~431), causa do erro de lint que impediu a publicação anterior do frontend no Cloudflare; a alteração no GitHub anterior não chegou ao site.
- Testes estáticos de contagem e validação de erros atualizados, sem chamadas de geração Gemini. Histórias usa suas chaves dedicadas, e Flow, IMAGEM1/IMAGEM2/IMAGEM3, Modal e OAuth permanecem intocados.

## 19/11/2026 — Geração de temas: erro visível e testes com baixo consumo

- Logs Supabase confirmaram respostas Google HTTP 503 `UNAVAILABLE` para `gemini-3.8-flash` na operação `topics`; nenhum tema foi entregue nessas tentativas. Não há evidência nesses registros de 429/cota esgotada.
- O componente `StoriesStudio` exibia erros apenas no final da página longa, longe do botão. Agora mostra mensagem de erro/sucesso junto ao gerador de temas.
- Quantidade padrão reduzida de 50 para 1 tema, com opção explícita de 5 temas; opções maiores permanecem disponíveis para uso deliberado. Testes não devem exceder 5 roteiros; nenhuma geração via Gemini foi executada por este ajuste.
- Google Flow, Modal, OAuth, arquivo IMAGEM1/2/3 e chaves permanecem intocados.

## 19/11/2026 — Diagnóstico restrito dos erros Gemini em Histórias

- `story-studio`: o erro HTTP Gemini agora registra status HTTP, finalidade (tema ou roteiro), modelo, status e código numérico do provedor, além de categoria técnica inferida por palavras-chave permitidas.
- As mensagens brutas do Google e os dados da requisição não vão para logs; nunca registrar chave, prompt, resposta bruta nem dados do usuário.
- Nenhuma chamada de geração Gemini foi usada para o diagnóstico, para preservar o limite combinado de até cinco roteiros (preferência por uma solicitação apenas).
- Não alterar OAuth, Cloudflare, Modal, Google Flow ou arquivos IMAGEM1/IMAGEM2/IMAGEM3. Permanecem as chaves `HIST_TEMA_GEMINI_API_KEY` e `HIST_ROTEIRO_GEMINI_API_KEY`.

## 19/11/2026 — API Gemini exclusiva de Campanhas de Produtos

- Credencial `PROD_CAMPANHA_GEMINI_API_KEY` destinada exclusivamente à análise visual e preparação de conteúdo promocional em `campaign-content`; leitura de `GEMINI_API_KEY`/`GOOGLE_API_KEY` removida somente dessa função.
- `GEMINI_API_KEY` permanece cadastrada para outros serviços legados que eventualmente dependam dela; não excluir nem redefinir até auditoria completa das funções, incluindo utilitários e implantações antigas.
- Separação vigente: `HIST_TEMA_GEMINI_API_KEY` (temas), `HIST_ROTEIRO_GEMINI_API_KEY` (roteiros/prompts Histórias), `PROD_ROTEIRO_GEMINI_API_KEY` (roteiros de produtos), `PROD_CAMPANHA_GEMINI_API_KEY` (campanhas). OAuth/login/YouTube/Flow são configurações independentes.
- O responsável declarou que cadastrou o Secret de Campanhas no Supabase; ferramenta integrada não permite enumerar os nomes/valores dos Secrets, portanto presença e validade da chave não foram verificados diretamente.
- Mudança restrita ao módulo Campanhas, teste e documentação; Google Flow, IMAGEM1/2/3, Produtos e Histórias preservados. Validação em ambiente real deve ser distinguida de configuração de código.

## 19/11/2026 — Isolamento da chave Gemini de roteiros de produtos

- A função `video-generation` usa exclusivamente `PROD_ROTEIRO_GEMINI_API_KEY` para geração direta de roteiros com Gemini e na rota de roteiros com alternativas Groq/OpenRouter. Não há uso de `GEMINI_API_KEY` nem `GOOGLE_API_KEY` neste módulo para roteiros.
- Os prompts automáticos locais para produtos permanecem calculados no aplicativo; não foi criado novo consumo da API Gemini para prompts locais. A geração de vídeo, o executor Flow, IMAGEM1/2/3, Histórias e Campanhas não foram alterados.
- Secret `PROD_ROTEIRO_GEMINI_API_KEY` deverá ser criado pelo responsável no Supabase. O código é versionado sem qualquer valor de chave. Sem Secret, a rota preserva alternativas previamente existentes; isso não comprova sucesso Gemini.
- Criado teste de contrato em `tests/video-script-router.test.mjs` para garantir a leitura do novo Secret nas duas vias. Publicação e teste autenticado devem ser confirmados separadamente.

## 19/11/2026 — Chave exclusiva para roteiros e prompts de Histórias

- `story-studio` passa a consultar `HIST_ROTEIRO_GEMINI_API_KEY` exclusivamente nas ações `script` e `prompts`. A ação `topics` continua com `HIST_TEMA_GEMINI_API_KEY`. Não há fallback entre essas chaves ou para `GEMINI_API_KEY`/`GOOGLE_API_KEY` no módulo Histórias.
- A chave Gemini para Produtos e Campanhas não foi alterada; cada função externa ao Histórias mantém configuração anterior.
- O responsável precisa cadastrar o Secret `HIST_ROTEIRO_GEMINI_API_KEY` manualmente no Supabase, sem expor o valor. Antes do Secret e da publicação da nova Edge Function, roteiros e prompts podem retornar `gemini_not_configured`.
- Sem modificação do Google Flow, IMAGEM1, IMAGEM2, IMAGEM3, autenticação Google ou automação de vídeo. Testes de contrato adicionados; geração Gemini real autenticada ainda depende de validação.

## 19/11/2026 — Histórias: Secret exclusivo para geração de temas

- A função `story-studio` passa a obter a credencial de `action: "topics"` exclusivamente de `HIST_TEMA_GEMINI_API_KEY`. Não há fallback para `GEMINI_API_KEY` nem `GOOGLE_API_KEY` nessa ação.
- Geração de roteiro (`script`) e prompts (`prompts`) permanecem com as credenciais legadas por enquanto; a chave dedicada futura para roteiro/prompts depende de outra etapa autorizada.
- O responsável cadastrará o novo Secret diretamente no Supabase, sem enviar nem versionar o valor da chave. O código isoladamente não ativa a nova configuração até que a Edge Function seja publicada e o Secret esteja disponível.
- Alterações restritas ao módulo Histórias, ao teste e à documentação. Robô Google Flow, IMAGEM1, IMAGEM2, IMAGEM3, demais provedores, login Google e Produto preservados.
- Validação de integração autenticada e teste real do Google dependem do novo Secret. Não houve execução de geração real neste commit.

## 2026-11-19 — Histórias: interface completa por etapas, sem depender da correção Gemini

- Pedido: terminar primeiro a interface, sem tentar solucionar agora os erros de comunicação e sem gerar vídeos. Branch independente `feat/historias-wizard-interface`, preservando Flow, IMAGEM1/2/3, Modal e serviços de Produto.
- Nova navegação assistida com **sete etapas**: Temas → Roteiro → Ferramenta → Prompts → Cenas → Montagem → Publicação, com estágio ativo, resumo do projeto e navegação anterior/próxima.
- Criada alternativa **Roteiro manual**, permitindo salvar projeto real com doze cenas editáveis no Supabase quando a API Gemini está indisponível; os campos não são apresentados como conteúdo da IA.
- Seleção visual de agentes YouTube Create, Google Flow e Dreamina, com texto de exigências e limites internos explicitados. Os agentes desta fase organizam prompts, sem controlar sites ou renderizar vídeo.
- Introduzida **Montagem visual** com 12 espaços, cronologia 0–120 segundos, progresso de clipes aprovados e download do plano de produção JSON sem caminhos privados. Montagem/renderização MP4 e publicação automática **não** foram implementadas e aparecem como pendentes.
- Novos arquivos apenas do módulo: `src/lib/stories/workflow.ts`, alterações em `src/components/stories/StoriesStudio.tsx`, testes em `tests/story-wizard.test.mjs`, workflow de CI restrito à branch. Nenhum login, configuração de vídeo real ou gasto de créditos foi iniciado.
- A investigação de `gemini_unavailable` permanece separada. Este trabalho não altera a função `story-studio`; o backend Gemini continua exigindo posterior diagnóstico.
- Registro documental de leitura nesta sessão: `AGENTS.md`, `.github/copilot-instructions.md`, `HISTORIAS.md`, `README.md`, `HISTORICO.md`, `AJUSTES_ESTUDIO.md`, `ARQUITETURA_VIDEO_SINCRONIZADO.md`, `ASSISTENTE_DE_DIVULGACAO.md` integralmente; `ARQUITETURA.md`, `CONTINUAR_AMANHA.md` e `historico.md` parcialmente. Outros arquivos continuam não lidos integralmente nesta sessão; não declarar a leitura documental exigida em AGENTS como completa. Conferir os documentos restantes antes de outras mudanças.
- Pendente confirmar CI, revisão e deploy. Não confundir commit com publicação.

## 2026-11-19 — Gemini Text: classificar falha de provedor no Histórias

- Usuário relatou `Serviço de Histórias: gemini_unavailable` ao gerar temas. Logs Supabase confirmaram `OPTIONS | 204` (preflight CORS corrigido) e `POST | 502` para `story-studio`; a função mascarava qualquer HTTP não-2xx do Google como `gemini_unavailable`.
- Documentação oficial do Google confirmou que `gemini-3.8-flash` existe; **não alterar modelo nem credenciais por suposição**. Status upstream exato da tentativa anterior não foi registrado, então causa específica (cota, permissão, modelo, pedido ou indisponibilidade) permanece desconhecida.
- Alterado exclusivamente `supabase/functions/story-studio/index.ts` para distinguir, sem vazar conteúdo: 429=`gemini_quota_exceeded`, 401=`gemini_invalid_key`, 403=`gemini_permission_denied`, 404=`gemini_model_unavailable`, 400=`gemini_request_rejected`, 5xx=`gemini_service_unavailable`. Log registra apenas HTTP status e categoria, sem prompt, chave ou resposta do provedor.
- Commit `63297337` enviado à `main`; função Supabase `story-studio` **ACTIVE v3** publicada com JWT obrigatório. Teste de regressão inserido em `tests/story-studio.test.mjs` no commit `845fac14`. GitHub CI da versão mais recente ainda não confirmado no instante desta nota.
- **Pendente:** um novo teste autenticado no navegador para obter código real devolvido pelo Google e determinar remediação específica. Não iniciar chamadas de geração automáticas para consumir cotas sem necessidade. Nenhum arquivo do robô Flow, IMAGEM1/2/3, Modal ou geradores de vídeo foi modificado.

## 2026-11-19 — Correção de “Failed to fetch” ao gerar temas

- Consulta aos logs do projeto Supabase `jzchlrvxdaffnrgbvabv` confirmou `OPTIONS | 500` para `/functions/v1/story-studio` após implantação da v1; pedidos anteriores à implantação retornavam 404. A mensagem vista no navegador era compatível com preflight CORS rejeitado.
- Causa no código: `json({}, 204, origin)` criava uma resposta 204 com corpo JSON, proibida pelo runtime Web Response.
- Corrigido somente `supabase/functions/story-studio/index.ts` para responder `OPTIONS` com `new Response(null, { status: 204, headers: ... })` e cabeçalhos CORS, sem alterar Flow, Modal ou os arquivos IMAGEM1/2/3. Commit `d3e3e116` enviado à `main`.
- Edge Function `story-studio` **ACTIVE v2**, JWT obrigatório, publicada e confirmada por leitura do próprio código implantado. Teste estático de regressão incluído em `tests/story-studio.test.mjs` no commit `9ddbadcf`.
- Teste real de preflight via HTTP externo não foi executado neste ambiente (sem resolução DNS); a existência da versão ativa não comprova que a geração com Gemini já funcionou. Solicitar repetição do teste pelo navegador; se aparecer novo erro legível, verificar modelo/chave/cota Gemini em logs, sem expor credenciais.

## 2026-11-19 — Histórias editorial ampliado e Supabase ativado

- PR #12 mesclada à main em `7acd730234dcd478be13ade1cb63bbf320fec8fd`: caixa de revisão dos temas, filtros, editor de personagens/cenas, linha do tempo de 12 cenas, prompts editáveis, revisão/aprovação de clipes e preparação de publicações YouTube/TikTok/Kwai. CI isolado `44470454563` aprovado (testes, tipos, lint e build). Fluxos de postagem são apenas assistidos; geradores Flow, YouTube Create e Dreamina não foram automatizados.
- Migrado o módulo independente no Supabase projeto `jzchlrvxdaffnrgbvabv` com versão real `20261119061633_stories_studio` e nome do arquivo versionado no Git alinhado no commit `e238f760`.
- Edge Function `story-studio` ACTIVE v1, `verify_jwt=true`, serviço Gemini Text do novo módulo; não altera o robô Google Flow. Não houve teste real autenticado de geração Gemini. Existe dependência de chave/modelo e cotas disponíveis no backend.
- SQL de verificação confirmou `mv_story_topics`, `mv_story_projects`, `mv_story_prompts`, `mv_story_clips` com RLS habilitado e políticas por conta. Buckets `mv-story-clips` (100 MB) e `mv-story-images` (10 MB) privados.
- **Não concluído:** montagem real de um único MP4 de 120s, postagem direta às redes, integração de robôs geradores e teste autenticado de uso do Gemini. Não acionar inferência de vídeo/GPU nem redes automaticamente.

## 2026-11-19 — Complemento editorial do Histórias (em validação, sem publicação)

- Implementado na branch `feat/historias-editorial-completo`: revisão separada dos temas antes de salvar, salvar individual/em lote, descarte e filtros por assunto/gênero/texto/favorito; o backend anterior já limitava cada lote Gemini a 25.
- Editor ampliado com Bíblia de Personagens editável (nome, função, aparência e voz), propagação de renomeações para cenas, edição de títulos/personagens/transições/falas e linha do tempo com 12 cenas. Aprovação verifica referências aos personagens e limite aproximado de 26 palavras por cena.
- Prompts por plataforma podem ser recuperados, editados, salvos individualmente e copiados; limite de 900 caracteres informado para YouTube Create permanece validado no frontend e no backend.
- Biblioteca de clipes agora mostra estados, visualização por URL temporária e aprovação/revogação. Painel de preparação permite selecionar YouTube/TikTok/Kwai, título e descrição, sem postar.
- Criados testes de regressão e atualizado workflow isolado de CI. Nenhum arquivo do executor Modal/Flow, IMAGEM1, IMAGEM2, IMAGEM3, Produto ou outro projeto foi alterado.
- **Estado real:** frontend Histórias básico já publicado em Cloudflare na main do commit 5ee21836, após restauração da versão do Worker; esta ampliação está SOMENTE na branch até passar CI e ser publicada. Migração e função `story-studio` **ainda não estão implantadas no Supabase**, por isso a geração Gemini não está operacional na página de produção. Montagem final de 2 minutos e publicação automática continuam pendentes de implementação/autorização.

## 2026-11-19 — Histórias: CI completo aprovado na branch isolada

- Código da nova rota e dos serviços de Histórias validado no GitHub Actions run [44465702220](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/44465702220), commit `732806ab39fae61962b3a19303163ed4d814baa1`.
- O workflow executou `npm test`, `npm run typecheck`, `npm run typecheck:edge`, `npm run lint` e `npm run build:pages` com conclusão **success**.
- A PR #11 continua como rascunho; **sem deploy**, sem migração remota, sem execução real Gemini e sem geração ou postagem de vídeos.
- As últimas alterações abaixo são somente documentais, não alteram os arquivos de código aprovados pelo CI.

### Complemento da implementação Histórias — limpeza e validação ainda pendente

- O componente exclusivo `src/components/videos/VideoWorkspace.tsx` foi removido da branch após busca de referências; os componentes de produto usados em outras partes permanecem intactos.
- A documentação `VIDEOS_IA.md` foi reduzida de aproximadamente 31,6 KB para um aviso com link a `HISTORIAS.md`, preservando links históricos e reduzindo conteúdo obsoleto.
- Workflow de validação isolada `.github/workflows/stories-validation.yml` criado na branch, mas **nenhum resultado de execução de CI foi confirmado** nesta atualização. A PR #11 segue em modo rascunho, sem merge nem deploy.

## 2026-11-19 — Início do novo Histórias (branch de desenvolvimento, não publicado)

- Responsável autorizou substituir a interface antiga Vídeos IA por Histórias, com **arquivos novos e independentes**, preservando integralmente o robô Google Flow e arquivos IMAGEM1/2/3. Documentação antiga de Vídeos IA pode ser limpa após auditoria de dependências.
- Criada branch `feat/historias-gemini-studio`; a rota `/videos` utiliza agora novo componente `StoriesStudio`, sem importar `VideoWorkspace`.
- Criados serviço Supabase `story-studio` para Gemini Text (temas em lotes de 25, roteiros de 12 cenas de 10s e prompts) e agentes independentes YouTube Create/Flow/Dreamina. Teto de 900 caracteres do YouTube Create é validado no backend, conforme limite informado pelo responsável; demais tetos são internos.
- Criada migração para quatro tabelas com RLS de usuário e buckets privados de imagens/clipes; interface oferece temas, favoritos, roteiros editáveis, retomada, aprovação, prompts e upload de MP4.
- **Não concluído:** montagem FFmpeg de 120s, publicação em redes, testes reais Gemini, testes de build, migração remota, deploy Supabase e Cloudflare, limpeza de arquivos históricos comprovadamente sem dependentes. Nenhuma geração ou publicação real realizada.
- A branch ainda precisa de validação de CI e revisão das pendências de banco anteriores. Não modificar o executor Flow nem inferir que commit = deploy.

## 2026-11-16 — Comparação de 1, 2 e 3 imagens; seleção e timeout

Relatórios do executor antigo `66d3f43a9f87`: com 1 imagem, primeira detecção +14,099s, espera estável +17,288s, Incluir acionado; com 2 imagens, primeira detecção +14,035s, espera estável +17,120s, seleção da primeira falhou; com 3 imagens, primeira detecção +10,422s com indicador de processamento presente, indicador ausente +12,443s, espera estável +14,377s, três seleções e Incluir acionado. Nenhum relatório comprovou anexos no editor. Os três registraram bloqueio de Gerar porque o executor antigo ainda estava publicado; a branch main já havia removido a trava por referências no commit `9b8f1536`.

Implementado agora: commit `19a3e567` melhora escolha de opções com nome exato/completo e registra quantidade de indicadores visíveis de progresso no diagnóstico. A seleção por prefixo permanece como fallback; não foi possível testar o DOM real do Flow. A trava por referências **não** foi reintroduzida. Não confundir encerramento normal do RPC (24–33s nos relatórios) com timeout de Modal: limites conhecidos incluem função 120s, sandbox 600s, idle 120s. Ainda faltam acompanhamento da geração, MP4, testes e publicação do executor atualizado pelo workflow manual `deploy-hyperbrowser-modal.yml`.

## 2026-11-16 — Estratégia aprovada: reconhecimento de imagens, geração monitorada e entrega do MP4

**Objetivo:** automatizar Google Flow com duas referências reais, sem clique prematuro em Gerar e sem encerrar o acompanhamento após o envio.

**Fase A — Reconhecer e selecionar:**
1. Após upload, aguardar o fim do processamento e três leituras estáveis.
2. Ler a biblioteca sem cliques exploratórios: mapear nome/miniatura, opções selecionáveis, posição relativa e estado da seleção; guardar identificadores temporários, revalidando-os após mudanças no DOM.
3. Identificar inequivocamente os dois arquivos; somente então testar clique prolongado na primeira imagem (proposta inicial 1,5s), confirmar modo multisseleção e selecionar a segunda conforme o gesto realmente suportado pelo Flow. Não assumir que Ctrl+clique funciona.
4. Confirmar duas seleções, acionar uma vez “Incluir no comando” e verificar **duas referências efetivas no editor**, não apenas nomes presentes na biblioteca.
5. Se não houver confirmação, interromper com erro diagnosticável, sem gerar nem consumir créditos.

**Fase B — Geração assíncrona:**
1. Validar prompt, referências, 9:16 e x1; registrar job idempotente e clicar Gerar uma única vez.
2. Persistir identificadores seguros de job/projeto/sessão e acompanhar estados `preparando`, `selecionando_imagens`, `gerando`, `concluido`, `erro`, `tempo_excedido`; não bloquear uma requisição HTTP durante a renderização.
3. Monitorar progresso/erros a cada ~5s, com espera inicial proposta de até 10min e sessão de até 15min, sujeitos aos limites reais de Modal/Hyperbrowser/Flow. Renovar sessão somente se suportado e seguro. Nunca repetir clique em estado incerto.
4. Ao concluir, obter MP4 pela opção disponibilizada pelo Flow, validar tipo/tamanho, armazenar em bucket privado Supabase e vincular ao produto, job e histórico; disponibilizar visualização e download ao usuário.
5. Se falhar ou expirar, preservar estado, motivo e possibilidade de retomada sem gerar duplicatas.

**Estado da implementação nesta conversa:** commit `b2f9af279315e25c53e2488b793a08ce01fdc852` adicionou **somente a trava de segurança**: para pedidos com imagens, `prepare-draft` exige `reference_result.verified` antes de Gerar. **Não implementados ainda:** reconhecimento visual completo, gesto adaptativo, comprovação robusta de dois anexos, fila assíncrona, acompanhamento até fim, download e armazenamento MP4. Nenhum teste end-to-end ou deploy Modal confirmado. A trava pode impedir a geração até que a verificação de referências seja corrigida.

**Execução/implantação:** o workflow `.github/workflows/deploy-hyperbrowser-modal.yml` é manual (`workflow_dispatch`); para executar, selecionar `main`, manter `rotate_cloudflare_secret=false` e confirmar logs/health check. Não interpretar commit como deploy.

**Próxima prioridade:** implementar e testar fase A antes de permitir novo clique Gerar; depois projetar e implementar fase B, incluindo persistência de jobs, limites, recuperação e MP4. Revisar documentação e testes em cada entrega.

## 2026-11-16 — PRIORIDADE: concluir Google Flow (duas imagens + vídeo real)

**Último commit de código:** `4a963db0` na `main`. O teste real `08af265b-64e2-4b26-a945-12f9d35ac2f4` comprovou clique único na seta Gerar, com 9:16 e x1 configurados, mas falha de seleção das imagens e mensagem do Flow solicitando nova tentativa. **Não existe prova de geração aceita, MP4 criado, baixado ou importado.** O relatório anterior ainda confundia “clique” com “geração iniciada”; o código recente ajustou parcialmente a telemetria.

**Próximas ações em ordem:**
1. Confirmar publicação no Modal do commit `4a963db0` (workflow `.github/workflows/deploy-hyperbrowser-modal.yml`, branch `main`, `rotate_cloudflare_secret=false`); consultar execução e logs, não presumir deploy por commit. Para estas correções do executor não é necessário novo deploy Cloudflare/Supabase.
2. Validar em sessão real se `d24202ca` resolve a identificação dos controles da primeira e segunda imagens. Conferir se **ambas** aparecem no comando, não apenas na biblioteca. Se persistir, capturar diagnóstico seguro de controles/seleção (sem credenciais, cookies ou prompt privado), inspecionar gesto de pressão prolongada e seleção subsequente; corrigir com teste.
3. Corrigir verificação de anexos: o método atual procura miniaturas removíveis perto do textbox e pode retornar zero mesmo após “Incluir no comando”. Comprovar quantidade de referências efetivamente anexadas antes de afirmar sucesso.
4. Investigar erro “tentar novamente” após clicar Gerar. O commit `4a963db0` só detecta alertas imediatos; ampliar acompanhamento de estado de fila/geração, falhas, conclusão e URL/MP4, sem repetir cliques em estado incerto e sem desperdiçar créditos.
5. Validar fluxo completo autorizado: 2 imagens no comando, 9:16, x1, clique único, aceitação do Flow, geração concluída, obtenção segura do MP4, histórico/importação no Supabase e visualização no Meu Vendedor. Documentar ID de tentativa, revisão do executor, evidências e custo/créditos.
6. Executar verificações pertinentes, registrar resultados e publicar mudanças necessárias. Não declarar “resolvido” antes de teste end-to-end.

**Referências:** tentativas `80c3f6b5-543c-4dd5-8ddd-684831bbcac2`, `e478aab4-3452-4e11-b245-550b5a4317eb`, `08af265b-64e2-4b26-a945-12f9d35ac2f4`; commits `00166890`, `1392a44a`, `1e783fbd`, `d24202ca`, `4a963db0`. Ver detalhes em `historico.md`.

## 2026-11-15 — Gravador de cliques manuais no Google Flow

Implementado no código da branch main um gravador opt-in para ensinar ao robô a posição da seta Gerar. Ações autenticadas `start-click-recording`, `read-click-recording` e `stop-click-recording` chamam o executor Modal na sessão Hyperbrowser existente. O listener roda dentro de cada frame do navegador, captura até cinco cliques em botões a até 300px horizontalmente/100px verticalmente de Configurações, com atributos técnicos restritos a uma lista segura e deslocamento relativo, sem capturar prompt, cookies, senha, URLs ou coordenadas globais. O painel apresenta Iniciar gravação / Ler cliques registrados / Parar gravação e permite copiar o relatório. Gravação em memória da página: recarregar ou navegar para outra página pode apagar os eventos. O clique manual em Gerar pode consumir créditos. **Não publicado nem validado end-to-end nesta sessão**: necessário deploy Modal, Edge Function `hyperbrowser-profile` e frontend Cloudflare. Depois de preparar o projeto: iniciar gravação, clicar Gerar manualmente na janela remota, ler cliques e copiar relatório. Se nenhum clique for capturado, investigar frame ou rótulo Configurações; não presumir sucesso.

## 2026-11-15 — Nova ação explícita: clicar uma vez na seta Gerar

Implementada na branch main a ação `click-flow-generate` no painel de acesso remoto do Meu Vendedor. Ela chama `click-generate` no executor Modal por meio da Edge Function `hyperbrowser-profile`, reutilizando o projeto aberto sem recriar o projeto nem reenviar imagens. O robô procura o botão de envio/geração próximo ao botão Configurações do editor, exige exatamente um candidato habilitado, faz `trial` e **um único clique real**, sem repetir caso haja incerteza. A ação **não confirma automaticamente o aviso de créditos**, para permitir capturar a interface e o próximo log. Os eventos `generation`, `arrowCandidates`, `submitClicked` e os motivos `flow_generate_button_unavailable`, `flow_generation_click_uncertain`, `flow_generate_clicked` foram adicionados ao diagnóstico. Não foi realizado teste integrado no navegador real nem deploy de Modal, Supabase ou Cloudflare nesta sessão. Antes de usar, publicar os três componentes (executor Modal, Edge Function Supabase e frontend Cloudflare); usar o botão **Clicar em Gerar (uma vez)** apenas no projeto já preparado. O clique pode iniciar geração/consumir créditos mesmo sem confirmação adicional, dependendo da interface. **Não clicar novamente se houver resultado incerto.** Enviar relatório e captura do próximo aviso para implementar a etapa seguinte.

## 2026-11-15 — Inspeção da seta Gerar (sem consumir créditos)

Solicitação: preparar o robô para encontrar o botão de geração e coletar um log da próxima tentativa antes de programar o clique. A inspeção `editor_state` do executor Modal foi ampliada para contar botões próximos ao campo “O que você quer criar?”, botões habilitados, botões com ícone sem texto e candidatos a seta de envio. Não clica nem gera. Os indicadores `nearbyButtons`, `nearbyEnabled`, `iconOnlyButtons`, `arrowCandidates` e `arrowEnabled` foram adicionados à lista permitida e aos rótulos do relatório em `flow-diagnostics.ts`. Próximo teste: publicar o executor Modal e a Edge Function Supabase `hyperbrowser-profile` (esta usa o módulo compartilhado), abrir o projeto já preparado no Flow e acionar **Mapear interface do Google Flow (sem gerar)**. Enviar o relatório para identificar o botão exato. **Não executar geração nem confirmação de créditos nesta etapa.** A seleção das três imagens e a confirmação 9:16/x1 foram registradas no teste anterior, mas a verificação automática dos anexos continua pendente.

## 2026-11-15 — Solicitação de geração de vídeo após marco de preparo

O usuário autorizou explicitamente iniciar a geração no Google Flow, incluindo clicar na seta e confirmar o consumo de créditos, para futuramente recuperar o MP4 no Meu Vendedor. A tentativa de implementar a nova ação nesta sessão revelou uma integração incompleta e não validada. **As alterações experimentais foram revertidas** para o código estável de preparação de rascunho nos arquivos do executor Modal, componente React e funções Supabase. **Não há botão de geração publicado nem geração iniciada pelo robô nesta alteração.** Não executar deploy esperando geração. A implementação futura exige uma ação separada `generate-video` com autorização explícita, detecção segura do botão de seta, confirmação de créditos, proteção contra duplicidade, observação de progresso e download do arquivo MP4; testes unitários e deploy coordenado (Modal + Supabase + frontend Cloudflare). O marco anterior (3 imagens selecionadas e botão de inclusão acionado, prompt preenchido, 9:16/x1 confirmados, mas verificação automática de anexos pendente) permanece válido.

## 2026-11-15 — MARCO VALIDADO: três imagens, prompt e configurações no Google Flow

**Tentativa:** `a26d9f84-6152-4ed3-8270-54dd194af367`; **executor:** `23b491aef3ec`; início UTC 2026-11-15 22:23:10.022; duração 83.894 ms; ação `prepare-draft`.

**Conquistas verificadas pelo relatório:** navegador conectado e projeto criado; texto do prompt preenchido; três imagens enviadas pelo seletor nativo; três imagens identificadas e estáveis por três leituras consecutivas sem indicador de processamento; seleção em lote de três imagens; botão de inclusão habilitado e acionado uma única vez (`referencesIncluded=true`, `selectedExpected=3`); painel de configurações aberto; formato 9:16 e quantidade x1 confirmados. Usuário também observou o envio das três imagens ao comando. **Importante:** o verificador automático ainda retornou `flow_references_unverified`, pois não reconheceu as miniaturas no editor (`attachmentMatches=0` em oito leituras); isso não deve ser registrado como comprovação automática de três anexos. Geração não iniciada, nenhum crédito consumido pelo executor.

**Próxima etapa solicitada:** permitir uma ação de geração explicitamente autorizada, clicar na seta do editor e confirmar o aviso de gasto de créditos, registrando resultado e prevenindo cliques duplicados. Antes disso, corrigir ou complementar a verificação das miniaturas do compositor; não transformar `prepare-draft` em geração automática indiscriminada. **Estado técnico atual:** `modal_app.py` só reconhece modos de preparação/inspeção e `FlowDiagnostics.report()` fixa `generationStarted=False`; não há geração implementada nem workflow pronto para essa etapa. Preservar o fluxo de seleção múltipla e as configurações que funcionaram.

## 2026-11-15 — Recuperar seleção múltipla com rótulos truncados

Tentativa 38272164-2032-4a12-ae4c-39f8dbb8097f: 3 imagens carregadas, falha `flow_reference_selection_unavailable` já na primeira imagem, enquanto configuração do agente 9:16/x1 foi confirmada. A lógica de long-press + Ctrl+clique permaneceu intacta; falha decorre do localizador de imagens que exigia nome integral exato em folha DOM. Atualizado `flow_diagnostics.py` para procurar os itens da listbox por nome completo ou prefixo único do arquivo, inclusive textos e atributos de descendentes, sem clicar em itens ambíguos; registra opções disponíveis e quantidade de correspondências. Teste estático ampliado. Commits 5d570915 e 6a6fe373. Ainda sem teste real desta alteração; não alterar configuração do agente nem iniciar geração. Workflow Modal main, rotate_cloudflare_secret desmarcada.

## 2026-11-15 — Causa raiz do botão Adicionar 3 itens não encontrado

Relatório e6bbea8c-ceb0-4051-8bb8-971de62058e6: 3 imagens enviadas, selecionadas, mas `includeEnabled=0` apesar do botão visível no navegador. Causa no código: regex Python raw string em `find_include()` estava escrita com barras duplicadas (`\\\\b`, `\\\\d`, `\\\\s` no texto fonte), procurando barras literais e não o padrão numérico do botão `Adicionar 3 itens ao comando`. Corrigida a regex para `\\b(\\d+)\\s+` no texto fonte, preservando seleção múltipla, validação de quantidade exata e clique único. Adicionado teste de regressão para detectar barra dupla. Commits d0018e00 e 9435d803. Ainda não há validação em execução Modal; configurações e confirmação das três miniaturas continuam pendentes. Executar workflow deploy-hyperbrowser-modal.yml na main, rotate_cloudflare_secret desmarcado.

## 2026-11-15 — Botão dinâmico Adicionar N itens ao comando

Tentativa e8c5ef77-cb57-413c-8ff2-837075c7d667: três imagens carregadas e seleção múltipla visualmente confirmada (3 itens selecionados); Flow exibiu `Adicionar 3 itens ao comando`. O robô não clicou porque `find_include()` procurava apenas `Incluir no comando`. Atualizado `executors/google-flow/flow_diagnostics.py` para detectar botões de inclusão com rótulo dinâmico, exigir quantidade explícita exatamente igual a `len(image_files)` em lotes múltiplos, registrar os rótulos observados e clicar uma única vez somente quando o botão correto estiver habilitado. Teste estático acrescentado a `tests/test_flow_diagnostics.py`. Commits 226b227c e 45e9e254. A inclusão e a verificação das miniaturas continuam aguardando execução real; não declarar geração concluída. Configurações do agente também permanecem pendentes. Publicar com workflow deploy-hyperbrowser-modal.yml na main, rotate_cloudflare_secret desmarcado.

## 2026-11-15 — Ajuste de seleção múltipla após tentativa 2039f11c

Relatório confirmou 3 uploads estáveis e cliques nas três imagens, mas `flow_reference_selection_unconfirmed`; o código só segurava a primeira e clicava normalmente nas outras, potencialmente substituindo seleção. Alterado `flow_diagnostics.py`: primeira imagem usa clique prolongado 950 ms, demais usam Ctrl+clique; não bloqueia inclusão só por ausência de `aria-selected`/`data-state` (Flow pode ter seleção visual), tenta um único clique Incluir e exige comprovação de quantidade de miniaturas anexadas ao editor antes de declarar verificação. Se houver menos anexos, retorna `flow_references_unverified`; não gera vídeo. Atualizado teste estático. Commits 2f97b8b e 81e4159. Ainda sem validação real do gesto Ctrl+clique no Flow; pode exigir ajuste. A configuração do agente continua pendente de confirmação no navegador. Executar `.github/workflows/deploy-hyperbrowser-modal.yml` branch main, rotate_cloudflare_secret desmarcado, aguardar syntax preflight e gateway health. Não executar workflow Cloudflare.

## 2026-11-15 — Seleção múltipla por clique prolongado no Google Flow

Usuário confirmou manualmente que o Flow permite clicar e segurar para ativar seleção múltipla. Relatório 466bbb7c-45f7-4dbd-b4f9-372228961006: três imagens enviadas e estáveis, mas a seleção individual não concluiu a inclusão em lote. Atualizado `executors/google-flow/flow_diagnostics.py`: selecionar imagens do lote na listbox, pressionar a primeira por 950 ms (Playwright click delay), clicar as seguintes, verificar estados semânticos de seleção e acionar Incluir no comando uma única vez; verificar miniaturas no editor, sem clicar em Gerar. O executor interrompe com `flow_reference_selection_unconfirmed` se a interface não expuser seleção confirmada; é possível que o Flow use estado visual sem aria/data-state, exigindo novo mapeamento. Teste de regressão estático atualizado em `tests/test_flow_diagnostics.py`. Commits ad0cb7b8, cc9deab8, 3690c345. Workflow Modal na main com rotate_cloudflare_secret desmarcada. Ainda sem teste real desta revisão; não afirmar que três anexos ou configurações foram confirmados.

## 2026-11-15 — Configurações do agente Flow após upload

Capturas do navegador mostram duas imagens na biblioteca, uma referência visível no editor e o painel Configurações do agente com opções: confirmar antes de gerar Sempre; padrão de imagem 9:16, x1, Nano Banana 2.1; padrão de vídeo 9:16. O relatório a96402bf-09b4-421b-bdf1-63a72701276e ainda registra flow_reference_selection_unavailable e não confirma duas referências. Alterada `inspect_settings` para tentar abrir painel, configurar Sempre, imagem 9:16 e x1, vídeo 9:16 e clicar Salvar sem acionar Gerar; preserva modelo selecionado. `modal_app.py` agora chama configuração mesmo se seleção de referências não for verificada, mas mantém falha de referência como motivo principal e não gera vídeo. Commits e32f8300 e 6877d4d0. A interface pode exigir seletores adicionais, e a confirmação de salvamento ainda depende de teste real. Workflow Modal deve executar preflight Python antes de publicar; `rotate_cloudflare_secret` desmarcada. Não há deploy/teste real confirmado nesta revisão.

## 2026-11-15 — Modal timeout causado por regressão de sintaxe no executor

Após alteração da inclusão sequencial de imagens, workflow Modal voltou a falhar no health check com 4 TimeoutError. Inspeção de `executors/google-flow/flow_diagnostics.py` na main revelou regex `Incluir no comando` sem fechamento e bloco duplicado após `return result`, que impediam importação do módulo Python. Corrigido o arquivo e conferido que o blob final é 86203b47c6a4da09556769b8af82daa54aad65bc, sem duplicação e com regex completa; commit 9bfa0c0e. Adicionado passo obrigatório `Validate Python syntax before deploying Modal` no workflow `.github/workflows/deploy-hyperbrowser-modal.yml`, executando `python -m py_compile` nos três arquivos relevantes ANTES da publicação; commit 972f8f43. Ainda não executado workflow real ou teste navegador desta revisão. Reexecutar novo workflow na main com rotate_cloudflare_secret desmarcada. Se health check responder 200, retomar validação de inclusão de imagens; não presumir sucesso do Flow sem novo relatório.

## 2026-11-15 — Inclusão sequencial das imagens no comando do Google Flow

Após o relatório ce0e3c71-2678-48e8-bcee-26d545b35fed (executor 68e1711db4d2), upload de duas imagens, processamento e três leituras estáveis confirmados; a seleção falhava por exigir opção/checkbox com nome acessível. O print mostra uma prévia ativa e o botão 'Incluir no comando' habilitado. Implementada em `executors/google-flow/flow_diagnostics.py` inclusão sequencial por nome exato de arquivo na listbox, usando ancestral option/button da imagem, botão Incluir único habilitado e verificação de cada referência no contêiner do editor (sem exigir form). Se a biblioteca fechar, tenta reabri-la pelo controle de anexo. Em caso de confirmação insuficiente, interrompe sem acionar Gerar, evitando alegar sucesso. Revisão da regex de Incluir e testes estáticos em `tests/test_flow_diagnostics.py`. Ainda não executados testes Python ou navegador reais nesta revisão; validar no Modal antes de considerar resolvido. Para publicar: workflow `.github/workflows/deploy-hyperbrowser-modal.yml` na main com `rotate_cloudflare_secret` desmarcado. Não executar workflow de frontend. Commits de implementação 0bd6bade, ajustes 02ee1c2c e 7bd07aee, testes d914c735.

## 2026-11-15 — Modal gateway: corrigida verificação de inicialização no workflow

O run de deploy Modal falhou no passo de reachability: GET sem autenticação em /hyperbrowser-navigate com timeout de 25 s devolveu curl 28 / status 000. Isso não demonstra falha do deploy nem sucesso do gateway. Alterado `.github/workflows/deploy-hyperbrowser-modal.yml` (commit bd853a8a): verificação agora envia POST autenticado para `/control` com `{action:health}`, espera até 45 s por tentativa, repete até quatro vezes com intervalo de 8 s e exige HTTP 200; erros de autenticação/rota 401/403/404 falham imediatamente. Confirmado no código Modal que `/control` responde 200 a health autenticado. Reexecutar workflow Modal na main com rotate_cloudflare_secret desmarcada. Não há validação de run real nesta revisão; o erro pode persistir se o gateway estiver indisponível. Sem alteração no frontend ou no código da seleção nesta revisão.

## 2026-11-15 — Correção da seleção na biblioteca Google Flow (revisão pendente de teste real)

Relatório da tentativa 35ea47df-54f3-4165-83da-d82aec0aa6f1 no executor eace261ac165: upload e estabilidade das duas imagens confirmados; seleção falhou porque os nomes aparecem dentro de botões da biblioteca, enquanto a busca anterior exigia opções/checkboxes acessíveis com nome correspondente. Alterado executors/google-flow/flow_diagnostics.py para buscar botão com nome de arquivo somente dentro da listbox, exigir confirmação semântica de seleção após o clique e verificar referências no editor mesmo sem elemento form, limitando a inspeção ao contêiner próximo ao textbox. Adicionado teste de regressão estático. Commits de código 6583b58b e teste 4dc00a00. Não afirmar inclusão ou geração: o botão de imagem pode abrir apenas a prévia e, nesse caso, o executor ainda interromperá com flow_reference_selection_unconfirmed, sem clicar em Gerar nem consumir créditos. Necessário executar workflow Modal com rotate_cloudflare_secret=false, respeitar aprovação do ambiente e enviar novo relatório para validar a interface real. Não executar workflow frontend para alteração apenas Python. Nenhum deploy ou teste real desta revisão confirmado.

## 2026-11-15 — Próxima entrega: inclusão de referências e plano no relatório

Relatório ce9a1e15ac9f confirmou a publicação anterior, upload estável e Incluir disponível; faltava executar a seleção/inclusão. Implementados seleção dos itens esperados por opções/checkboxes acessíveis, Incluir único após seleção confirmada e verificação dos anexos no formulário do prompt. Estrutura desconhecida/ambígua fica explícita no diagnóstico; nunca pressupor que isso já foi validado no Flow real.

Relatório passa a mostrar estado atual dos controles e Falta executar agora. Nomes de upload únicos por tentativa evitam verificar arquivos antigos. Prepare-draft aguarda até 105 s pelo executor; etapas internas são limitadas, sem reenvio automático. 16 testes Python, 8 JS/TS, typechecks, lint afetado e build das 27 páginas passaram. Publicação desta revisão em preparação; executor esperado **eace261ac165**.

Esclarecimento pendente: responsável quer Incluir no comando, seta de Gerar ou ambos? A ação atual continua sem gerar; nenhum clique de geração foi adicionado/disparado. Publicar as três camadas e conferir o novo relatório autenticado antes de declarar sucesso real. Checkout original/lockfile preservados.

## 2026-11-15 — Estado mais recente: atualizar Modal para ce9a1e15ac9f

Correção **66bd19b** enviada à main, CI 43751835454 aprovado. Supabase **hyperbrowser-profile v51 ACTIVE**, JWT mantido e código remoto conferido. Cloudflare Worker `meu-vendedor` versão **d964b926-292d-4524-964b-051e3faaba01**, 100% do tráfego; HTTP200 e hash do bundle de diagnósticos conferidos. Build, typechecks, lint afetado, 11 testes Python e 7 JS/TS aprovados.

**Falta publicar o Modal novo:** o workflow foi novamente negado à integração GitHub com HTTP403. Responsável deve executar [workflow Modal](https://github.com/warllemedicao/Meu-Vendedor/actions/workflows/deploy-hyperbrowser-modal.yml), main, `rotate_cloudflare_secret=false`, aprovando production se solicitado. No teste seguinte, conferir **Executor: ce9a1e15ac9f**. O relatório anterior com executor ff587ad3a70f comprovou carregamento de duas imagens e erro posterior nas configurações; essa revisão antiga já foi publicada, mas não contém a correção atual.

A correção torna a inspeção de configurações não fatal, testa acionabilidade antes do clique e devolve códigos específicos, preservando upload e mapeamento. Observação de Incluir no comando ocorre antes. Ainda não seleciona imagens como referências nem gera vídeo. Nenhum teste real da nova revisão foi comprovado. Checkout original/lockfile preservados; detalhes em historico.md.

## 2026-11-15 — Correção da inspeção após upload (em preparação)

Relatório real confirmou duas imagens e três leituras estáveis; falha veio depois na inspeção de configurações (`navigation_failed`, 21862 ms). Modal anterior foi publicado com sucesso no run 43750633302; sua pendência antiga está superada.

Preparado helper não fatal de configurações: botão único/habilitado, checagem sem clique antes da ação, timeout limitado e motivos específicos. Mapeamento de Incluir no comando ocorre antes dessa inspeção; nenhuma geração ou seleção de referências adicionada. Falha da inspeção não deve mais descartar upload concluído. 11 testes Python e 7 JS/TS passaram, junto de sintaxe, typechecks e lint afetado. Publicação desta nova correção ainda será registrada; não considerá-la disponível só por este texto.

## 2026-11-15 — Estado atual publicado: falta somente atualizar o executor Modal

Código `96e6fae` enviado à main; CI [43749120648](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43749120648) aprovado. Supabase `hyperbrowser-profile` **ACTIVE v49**, JWT mantido, arquivos remotos conferidos; teste sem usuário recusado com HTTP401 e novo `traceId`. Cloudflare Worker `meu-vendedor` versão **04688ae7-3e7c-4dd6-bbad-3361e84c4f59**, 100% do tráfego, publicado pelo Wrangler local após build real e dry-run. `/entrar` respondeu HTTP200 por curl; bundle com Copiar relatórios do Flow corresponde ao build local. Runtime/config, bindings, nomes de Secrets e crons preservados. Sem migrations ou geração de vídeo.

**Pendência concreta:** Modal ainda na revisão anterior. A integração GitHub recusou disparo de workflows com HTTP403, e não há credenciais Modal locais. Para concluir, responsável com permissão deve executar [workflow Modal](https://github.com/warllemedicao/Meu-Vendedor/actions/workflows/deploy-hyperbrowser-modal.yml) → Run workflow → main → `rotate_cloudflare_secret=false`, respeitando aprovação de production. O botão de copiar já está publicado, mas detalhes por etapa e correção do Concordo só passam a valer após atualizar Modal; até lá pode aparecer `executor_report_unavailable`. Não confundir upload com referências anexadas ou geração.

Autorização expressa de commit/push e publicação das alterações concluídas/validadas no Supabase e Cloudflare permanece para o escopo solicitado, preservando gates e documentação. Checkout original e `package-lock.json` preservados. Evidências, IDs e limites em `historico.md`.

## 2026-11-15 — Publicação autorizada dos diagnósticos do Flow (em preparação)

O responsável autorizou commit/push e publicação das alterações concluídas/validadas no Supabase e Cloudflare após cada alteração. Autorização limitada ao escopo solicitado e sujeita aos gates existentes. A entrega atual exige também Modal. Publicar somente `hyperbrowser-profile` e frontend/Modal existentes, sem migrations, outros módulos ou geração de vídeo. SHAs, execuções e resultado remoto ainda serão registrados após a execução; não considerar publicado por esta anotação. Preservar o checkout original e `package-lock.json`.

## 2026-11-15 — Próxima retomada: logs detalhados do Flow preparados localmente

Implementação em `fix/flow-attempt-diagnostics`, worktree `/tmp/meu-vendedor-flow-logs`, base `c6f4561`; ainda sem commit/push/deploy. O checkout original e seu `package-lock.json` foram preservados. O responsável dispensou a leitura global dos Markdown nesta tarefa, autorizando documentos do Flow e registros recentes.

Modal registra etapas, tempos e contagens por tentativa; Supabase preserva o diagnóstico também em falhas; frontend oferece **Copiar relatórios do Flow**, com cinco tentativas em memória que não são apagadas ao mapear a interface (recarregar apaga). A espera registra imagens detectadas, processamento, leituras estáveis e falhas de frames. Dados sensíveis e textos livres não entram no relatório. Corrigidos padrões regex de Concordo/upload; isso ainda precisa de teste real. Selecionar imagens/Incluir no comando e Gerar continuam não implementados; não habilitar geração por inferência de que o upload terminou.

Validações: 6 testes novos TS/JS, 5 Python, sintaxe, typechecks e lint aprovados; quatro avisos Kaggle preexistentes. Suíte: 65/66 arquivos no sandbox; o teste restante do wrapper CLI passou 3/3 fora dele. Build fora do sandbox gerou 27 páginas com chave fictícia, após falha ambiental `--showConfig` dentro do sandbox. Supabase consultado somente para leitura: função atual ACTIVE v48, sem estes diagnósticos novos. Nenhuma geração ou alteração remota.

**Próximo passo:** revisar, integrar e publicar as três camadas pelos fluxos existentes; executar preparo supervisionado e enviar o relatório textual. Sem essa publicação, a interface online continua com os logs antigos. Detalhes e limitações em `historico.md`.

## 2026-11-15 — Pré-verificação das configurações no botão único do Flow

- Solicitação: após upload e confirmação de direitos, robô deve ir ao comando, verificar configurações e clicar na seta de geração quando tudo estiver correto.
- Implementado parcialmente com segurança: a ação existente `prepare-flow-draft` agora tenta abrir e inspecionar configurações no próprio fluxo, sem botão adicional; frontend exibe estado de 9:16, x1 e referências. Commits `ba7e929b` (Modal), `68a0885d` (frontend).
- **Ainda não implementado:** associação verificável das imagens carregadas ao prompt, alteração/salvamento dos parâmetros divergentes e clique na seta Gerar. O código mantém geração bloqueada porque biblioteca com imagens não garante referências selecionadas, e os seletores do painel ainda não foram validados no editor real. Não declarar fluxo concluído.
- **Pendente:** publicar Modal e frontend, inspecionar estados reais no projeto, mapear seleção de referências e opções de configuração, então implementar ajuste e disparo explícito com prevenção de geração duplicada e controle de créditos.

## 2026-11-15 — Inspeção segura das configurações do Google Flow

- Usuário mostrou painel `Configurações do agente` ao lado da seta de envio e solicitou verificar os parâmetros antes da geração. Na captura, proporção vertical `9:16` e quantidade `x1`; nome exato do modelo e demais estados precisam ser lidos no Flow ao vivo.
- Adicionada ação de **inspeção sem gerar**: Modal `inspect-settings` abre o painel quando identifica botão de configurações e retorna rótulos/estados de seleção de 9:16, x1 e modelo. A leitura não clica em Salvar ou Gerar. Commit `0ed01d06`.
- Supabase Edge Function `hyperbrowser-profile` ação `inspect-flow-settings`, versão **v45 ACTIVE**, commit `1dbb8210`.
- Frontend `Conta e conexões`: botão `Verificar configurações do Flow (sem gerar)` e apresentação dos valores identificados; commit `ea08cfe4`.
- **Pendente:** publicar Modal e frontend, executar inspeção real e mapear os seletores para aplicar alterações e salvar. Ainda não há ajuste automático de parâmetros nem acionamento da seta Gerar. Não integrar com `Gerar vídeo` até confirmação de referências, configurações e autorização explícita para consumo de créditos.

## 2026-11-15 — Identificação visual do botão de upload no Flow

- Usuário enviou duas capturas do editor: na Biblioteca do Google Flow, o controle **`Fazer upload...`** fica no canto inferior esquerdo da janela, abaixo dos filtros de recursos. O texto e duas imagens foram selecionados no Meu Vendedor, mas o upload não foi confirmado; erro anterior `A conexão não respondeu`.
- Executor ajustado em `executors/google-flow/modal_app.py` para procurar o rótulo completo `Fazer upload...` (inclusive reticências), testar candidatos visíveis dentro dos frames, clicar no controle e capturar o seletor de arquivo do navegador. O código continua sem clicar em `Gerar`. Commit `c766dd4b`.
- **Pendente:** publicar Modal e confirmar no teste real se o controle dispara file chooser e se as duas imagens aparecem anexadas. Não afirmar sucesso antes da validação.

## 2026-11-15 — Flow abriu Biblioteca em vez de anexar imagens

- Evidência do usuário: tela do Flow mostra a aba Biblioteca e a ação `Fazer upload...`; duas imagens estavam selecionadas no Meu Vendedor. A aplicação retornou `A conexão não respondeu` e nenhum anexo foi confirmado.
- Causa provável no executor: clicar em adicionar/revelar biblioteca não basta; é preciso selecionar explicitamente `Fazer upload...` antes de localizar o `input[type=file]` e enviar os bytes.
- Ajuste em `executors/google-flow/modal_app.py` commit `06a62516`: localizar `Fazer upload` na biblioteca, abrir menu de anexos se necessário, exigir um input de arquivo único e enviar as imagens com Playwright `set_input_files`. Se a ação não for encontrada, falhar com `flow_upload_action_not_found` em vez de declarar sucesso. Nenhum clique em Gerar.
- **Não validado em produção:** publicar novamente o executor Modal e testar; confirmar visualmente os anexos. Se o Flow abrir diálogo nativo de arquivos sem expor input, será necessário implementar tratamento do file chooser.

## 15/11/2026 — Correção do teste de imagens Google Flow

Após teste com retorno `Não foi possível confirmar o anexo da imagem` e diagnóstico enganoso de frames 0/0, usuário esclareceu o fluxo correto: **um único botão de preparar projeto e preencher texto**, com seletor opcional de **múltiplas imagens** ao lado do prompt. Removido o botão redundante de anexar. O botão existente encaminha prompt e até 3 imagens PNG/JPG/WebP (limite total 2,5 MB) à ação `prepare-flow-draft`. Frontend limpa diagnóstico anterior antes da tentativa; Supabase v38 ACTIVE encaminha lista de imagens; Modal usa `set_input_files` na mesma operação. Commits: `e106550c`, `09cb902d`, `25311180`, `cf259702`. **Pendente:** publicar Modal e frontend, testar se o Flow realmente aceita múltiplas imagens e apresenta prévia; sem integração ao Gerar vídeo nem clique em Gerar.

## 15/11/2026 — Próximo teste Google Flow: imagem local, sem gerar

**Confirmado pelo usuário:** o botão unificado preparou o projeto e preencheu o texto; diagnóstico Flow sim, frames 5/5, 33 controles visíveis, 0 falhas de leitura e 4 rótulos relevantes. Não iniciou geração.

**Implementado, não validado ponta a ponta:** em `HyperbrowserProfile.tsx`, campo de imagem local ao lado do prompt e botão `Preparar texto e anexar imagem (sem gerar)`, com PNG/JPG/WebP até 2,5 MB. A Edge Function `hyperbrowser-profile` v36 ACTIVE encaminha `prepare-flow-image` ao executor Modal, que tenta `set_input_files` no editor. Nenhuma ligação com `Gerar vídeo` foi feita.

**Próximas ações:** (1) publicar Modal pela workflow `deploy-hyperbrowser-modal.yml` sem rotacionar segredo; (2) publicar frontend pela `frontend-production.yml` com `confirm_frontend_only=true`; (3) abrir sessão e escolher imagem de teste; (4) verificar visualmente a prévia no Flow e registrar mensagem/erro; (5) somente após confirmação planejar conexão à imagem do catálogo. A implementação não clica em Gerar.

**Referências:** frontend `be40c8d3`; Modal `278f42a1`, `d169d574`, `fdac3a42`; Supabase `d4da7bcb`, `3ca875b0`; documentação `3db3aa6a`.

## 14/11/2026 — Tipagem das integrações Facebook/TikTok e Google Flow

Corrigidas as declarações TypeScript das respostas JSON em `facebook-connect`, `facebook-reels`, `tiktok-connect` e `tiktok-connect-sandbox`, mantendo os fluxos de OAuth, upload, credenciais e endpoints. Commits: `ada36d3`, `c9aca07`, `b7afac1`, `a7cefce`. O botão Google Flow já está ligado ao hub de Contas (`bd91cbb`, `549ae7a`), e o teste foi ajustado (`d97efa6`). Alterações enviadas diretamente à `main` do GitHub. Validação CI e publicação de produção ainda pendentes de confirmação; não declarar implantação no Supabase/Cloudflare sem verificar. O workflow exige disparo manual para publicar e possui controle de migrações de alto risco.

## 14/11/2026 — Google Flow visível em Contas

Implementado na branch principal: `AccountHub.tsx` importa e renderiza `GoogleFlowConnection` em **Contas → Lojas e redes**, com identidade visual (ícone de claquete), nome Google Flow, botão **Conectar / reabrir Flow**, verificação de conta/créditos, desconexão e opção de salvar sessão após confirmação. Commits de código: `bd91cbb` e `549ae7a`.

O componente e as rotas de backend já existiam; a alteração desta etapa é a exposição do mecanismo na interface e seu ícone. Ainda não há evidência de build, teste de login real ou deploy Cloudflare desta revisão. Nenhuma geração automática ou importação de MP4 foi adicionada. Não foram feitas alterações no Supabase ou em Secrets.

## 14/11/2026 — Continuidade: gerador de produto e histórico de conversa

- O gerador de campanha de produto prioriza prompts para Google Flow, Dreamina e YouTube Create, com apresentador (ex.: Ana) ou narração. Não tratar montagem legada/MuseTalk/Kaggle como arquitetura principal sem verificar uso real.
- Solicitação de teste ponta a ponta: obter imagem de produto e Ana no Supabase, preparar prompt de ~8 s, usar acesso autorizado ao gerador externo e recuperar MP4. **Não executado nem comprovado.** Não contornar restrições de idade nem usar credenciais/cookies transferidos.
- Confirmar dependências legadas, disponibilidade de integração oficial, status do deploy e persistência antes de afirmar funcionamento automático.
- Regra permanente registrada em `AGENTS.md` e `.github/copilot-instructions.md`: atualizar `historico.md` com o conteúdo técnico da conversa **antes** de enviar comandos manuais de commit/push no Codespace.

## 14/11/2026 — Explorar produtos fixo no topo (main; aguardando deploy)

- Em `ProductsWorkspace.tsx`, a seção **Explorar produtos** passou a preceder a listagem expansível **Produtos da minha conta**.
- Em `PublicProductCatalog.tsx`, o seletor de lojas, busca, ordenação e filtro de descontos agora estão em contêiner `sticky top-0 z-20`, permanecendo acessíveis durante a rolagem do catálogo público.
- Teste de contrato: `tests/products-explore-sticky-contract.test.mjs`. Não reverter a ordem nem remover o sticky.
- Esta etapa altera apenas o frontend e os testes; **não requer migração ou deploy de Edge Function Supabase**. Publicar via `bash scripts/deploy-frontend-production.sh` após atualizar a `main`. Testes/build e comportamento real em produção ainda dependem dessa execução.

## 14/11/2026 — Próxima melhoria: Estúdio de Vídeos e Shopee

Plano completo e critérios de aceite: [PLANO_EVOLUCAO_ESTUDIO_VIDEO.md](./PLANO_EVOLUCAO_ESTUDIO_VIDEO.md). Prioridades: preservar navegação Início/Produtos/Lojas e redes; corrigir destino Shopee; simplificar o estúdio; criar presets Google Flow, YouTube Create (limite informado de 900 caracteres, sujeito a verificação) e Dreamina; aprimorar editor; preservar compartilhamento em outros locais. **Implementação parcial enviada à main em 14/11/2026; deploy ainda pendente.**

## 14/11/2026 — CONTRATO PERMANENTE DA INTERFACE (não reverter)

**Regressão recorrente corrigida a pedido do responsável (terceira ocorrência):**

1. A rota pública `/` é a página **Início**, com apresentação e descrição do Meu Vendedor, recursos, política de privacidade e termos. Ela DEVE aparecer no menu lateral com o nome **Início**. Não incluir `"/"` no filtro de `mainNavItems`. Não tratar a rota raiz como aba Produtos. A página `src/app/page.tsx` já contém o conteúdo e não deve ser substituída pelo catálogo.
2. A rota `/produtos` mostra **somente catálogos/produtos**, não a lista “Todas as lojas”, filtros por marketplace, cartões de status de lojas ou formulários de conexão/campanha. A causa estava em `src/components/marketplace/ProductsWorkspace.tsx`, que montava `marketplaceDirectory` e `ManualMarketplaceCampaign`. Essa renderização foi removida; não reintroduzir. Conexões e lojas ficam na central `/entrar#google` (“Lojas e redes”).
3. O menu `src/components/layout/Sidebar.tsx` não pode marcar Produtos como ativo quando a rota é `/`.
4. Testes de regressão: `tests/products-home-navigation-contract.test.mjs`. Executar junto à suíte antes de publicar.

Alterações enviadas diretamente para `main`; **publicação Cloudflare e testes em ambiente de produção ainda não confirmados**. Não afirmar deploy sem evidência.

## 13/11/2026 — UI compacta: Facebook em Conta e conexões

- Solicitação: retirar a autorização Facebook do Estúdio de Vídeos e mover para Conta e conexões → Google e redes; exibir cartões compactos com ícone, nome, status mínimo e ação de conexão.
- Criado `src/components/auth/FacebookConnection.tsx`: status via Supabase JWT, conectar/desconectar, tratamento do retorno OAuth, sem tokens expostos ao navegador.
- `AccountHub.tsx` simplificado: Facebook e YouTube conectáveis, outras redes com nome/ícone e link para fluxo manual, sem sugerir OAuth inexistente. `YouTubeConnection` ganhou prop `compact` mantendo fluxo de conexão e seleção de canal.
- Removido bloco de login Facebook do `PublicationCenter.tsx`; geração, seleção de vídeo e publicação mantidas.
- Callback OAuth `facebook-connect` atualizado para voltar a `/entrar?facebook=...#google`; função implantada ACTIVE v8 no Supabase. Nenhuma publicação Reel realizada.
- Alterações commitadas na branch `feat/facebook-reels-publishing`; ainda é necessário validar CI/build e publicação do frontend preview. Não afirmar que a interface em Cloudflare já foi atualizada.

## 13/11/2026 — Facebook Login for Business OAuth (implementação em andamento)

- Meta App ID 4694062620828917; Meta Configuration ID 1130763936339224 (identificador público da configuração, não é token); Página alvo Shopee baratinha, ID 1420652961139104.
- Implementado fluxo OAuth próprio: Edge Function `facebook-connect` POST `start/status/disconnect` autenticados por JWT Supabase e GET `/callback` com state aleatório de uso único, validade de 10 min e troca server-side do authorization code. O callback exige a Página configurada na lista de Páginas autorizadas e armazena token da Página cifrado AES-GCM com chave secreta. Não enviar tokens ao frontend.
- Migration `20261113230000_facebook_oauth_connections.sql` aplicada ao projeto Supabase; tabelas `facebook_oauth_states` e `facebook_page_connections` com RLS habilitado, sem grants para anon/authenticated. Verificação SQL confirmou RLS=true nas duas tabelas.
- `facebook-connect` ACTIVE v2 implantada no Supabase com `verify_jwt=false` **porque o callback OAuth da Meta não envia JWT**; cada ação POST autentica JWT dentro da função, e GET callback exige state único registrado no banco. Sem secrets completos, função responde `oauth_not_configured` (503).
- Frontend `PublicationCenter.tsx` atualizado na branch para mostrar Conectar/Desconectar Facebook e status. **Ainda não houve build, testes de navegador nem confirmação de deploy preview do frontend**.
- `facebook-reels/index.ts` atualizado **somente no GitHub** para preferir token cifrado associado ao usuário e manter fallback legado com UID allowlist. **Não implantar a nova versão de facebook-reels antes de testes e secrets; produção atual segue versão anterior.**
- URL EXATA para cadastrar em Meta → Facebook Login → Configurações → URIs de redirecionamento OAuth válidos:
  `https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/facebook-connect/callback`
- Secrets ainda exigidos no Supabase (não registrar valores em GitHub/chat): `META_APP_SECRET`, `META_LOGIN_CONFIG_ID=1130763936339224`, `META_OAUTH_RETURN_URL=https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/facebook-connect/callback`, `META_OAUTH_SITE_URL` (origem HTTPS do site onde deve voltar, preferencialmente preview para primeiro teste), `META_TOKEN_ENCRYPTION_KEY` (32 bytes criptograficamente aleatórios codificados em Base64). `META_APP_ID`, `META_PAGE_ID` e `META_GRAPH_API_VERSION` já usados na integração anterior, verificar existência sem expor valores.
- ATENÇÃO: houve exposição anterior de credenciais em captura de tela. Revogar/rotacionar credenciais afetadas e atualizar secrets; não copiar dados da captura nem colocá-los no código.
- Próximos passos: configurar secrets pelo painel Supabase, cadastrar URL OAuth na Meta, testar botão preview, callback, conexão, desconexão, expiração, isolamento entre contas e fluxo de publicação, executar suíte e só então implantar `facebook-reels` revisada e aprovar merge. Não afirmar que publicação está funcional sem teste real.

## 13/11/2026 — Correção diagnóstica do bloqueio Facebook Reels

- Confirmado no código que HTTP 403 `forbidden` ocorre quando `auth.getUser()` retorna UID diferente de `META_ALLOWED_USER_ID`; a Meta não recebe o vídeo nessa situação. Supabase confirma três contas Auth, sem determinar qual é a conta autorizada.
- Atualizada `src/components/videos/PublicationCenter.tsx` para apresentar, somente ao usuário autenticado que receber esse erro, o próprio UID Supabase e opção de copiá-lo, com instrução para configurar o Secret somente após confirmar que é a conta proprietária. A restrição do backend não foi removida.
- Commit de código `ff603e18da3f38a6cace45f247db258cc55090b3` enviado à branch `feat/facebook-reels-publishing`. Workflow de preview configurado para disparar nessa branch; validar resultado da implantação e testes antes de declarar disponibilidade.
- **Bloqueio ainda pendente:** conector Supabase não permite editar Secrets, e não há comprovação de qual das três contas é a autorizada. É necessária confirmação da conta e atualização segura de `META_ALLOWED_USER_ID` no painel Supabase. Não publicar teste nem integrar à main até essa validação.



> **PONTO DE RETOMADA PRIORITÁRIO — 13/11/2026:** Integração Facebook Reels em `feat/facebook-reels-publishing`, PR #8. Edge Function `facebook-reels` ACTIVE v4 e preview Cloudflare implantado, porém teste real bloqueado com **“Esta conta não está autorizada a publicar na Página.”**. A conta autenticada no preview provavelmente não corresponde ao UUID do Secret `META_ALLOWED_USER_ID`; conferir ambos com segurança, sem ler/exibir token da Meta. Existem três UIDs no Supabase, e a allowlist atual permite somente um. Vídeo de teste `Yellow_string_lights_blinking_f29cb7bd.mp4` (MP4 ~1,26 MB, 7,93 s, 1280×720). **Não há publicação confirmada.** O responsável solicitou PAUSA: nesta sessão atualizar somente `.md` com commit e push; não modificar código nem fazer deploy. Na próxima sessão, diagnosticar UID/sessão, executar testes e validar upload e publicação real antes de liberar produção. Detalhes em [historico.md](./historico.md).

# Continuidade do projeto — próxima sessão

## Ordem Técnica 04 — recuperação do login Google — 13/11/2026

**Correção preparada e enviada**, sem deploy, migration, alteração de credenciais ou mudança na `main`. Branch `recovery/prepare-frontend-2026-11-13`; commit `aaa0c07` (`fix: allow Google OAuth after availability failures`).

**Causa no código:** a consulta de `/auth/v1/settings` distingue `disabled` de `unavailable`, mas o formulário desabilitava OAuth nos dois estados. Agora o login Google pode ser tentado quando o provedor está confirmado como habilitado ou quando a consulta falha; permanece bloqueado enquanto carrega e quando Supabase confirma `external.google: false`. A mensagem de indisponibilidade não afirma que o provedor foi desativado. Login por e-mail/senha, fluxo OAuth/PKCE, persistência de sessão e configuração de credenciais não foram alterados.

**Rotas e ferramentas existentes:** `/contas` redireciona para `/entrar#lojas`; `AccountHub` contém as seções de acesso, Google/redes e lojas. Google Flow e YouTube estão renderizados na seção Google; suas ações dependem de sessão/autorização próprias. `VideoStudio` ainda renderiza `GoogleNarration` para usuário autenticado. Não foram alteradas APIs dessas ferramentas, Shopee, áudio/narração ou gerador de vídeos.

**Validação local:** 297/297 testes passaram com `node --experimental-strip-types --test --test-concurrency=1 tests/*.test.mjs`; os testes focados de Auth/Flow/YouTube/central passaram 25/25. `npm run typecheck` e `npm run typecheck:edge` passaram. `npm run lint` teve zero erros e quatro avisos Kaggle preexistentes. O build estático produziu 26 rotas em cópia temporária e o bundle confirmou a URL raiz `https://jzchlrvxdaffnrgbvabv.supabase.co`. Como a chave de produção não estava acessível, foi usado somente um valor de compilação temporário; esse build não comprova autenticação ou configuração de produção. O binding nativo Tailwind ausente foi instalado em overlay temporário, sem alterar manifestos/lockfile.

**Bloqueio remoto:** a leitura da variável `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` via GitHub API retornou 403. Não foi possível confirmar a configuração atual do provedor Google, a allowlist de redirects nem executar login real. Registros históricos têm resultados distintos de Google Auth; nenhum confirma o estado atual. A URL raiz está definida nos workflows, mas a variável da chave não pôde ser verificada. As ferramentas permanecem acessíveis no código, sem comprovação de conexão remota atual.

`package-lock.json` permanece staged conforme estado preexistente e não foi incluído no commit. Nenhuma migration, alteração de banco/Secret, publicação de Edge Function ou deploy Cloudflare foi executado. **Próximo passo:** obter acesso de leitura autorizado à configuração atual do Supabase/GitHub, validar redirects e login real e aguardar nova autorização antes de qualquer publicação. Não integrar na `main` nem executar deploy nesta etapa.

## Correção do workflow de recuperação — Ordem Técnica 02

Branch de trabalho: `recovery/prepare-frontend-2026-11-13`. O commit-base e o remoto desta branch estavam em `7334998938e271870bfe214fb6d879a48068dd1d`; `origin/main` permaneceu em `ae76a06ddd1d0467309f099999a83c33864c464f`. A anotação anterior que identificava `41c7786` como ponta remota da branch estava desatualizada. O checkout local da branch `main` não foi alterado nesta ordem. `package-lock.json` já estava staged antes do trabalho e foi preservado, sem inclusão nos arquivos desta ordem.

**Correções preparadas localmente:**

- `.github/workflows/frontend-recovery.yml` passa explicitamente `SUPABASE_ACCESS_TOKEN`, URL raiz e chave publicável ao checker de compatibilidade. A chave usa Secret quando configurado e fallback para Actions Variable; seu valor não é impresso.
- A consulta de proteção do environment usa `github.token` com `contents: read`, permissão mínima válida para leitura do repositório e metadados do environment. O workflow exige revisores, bloqueia autoaprovação e bypass administrativo; qualquer erro/ausência de confirmação interrompe a publicação. O environment `frontend-recovery` não foi confirmado remotamente (consulta anterior 404; leitura de Variables/Secrets 403), portanto não há autorização nem evidência de proteção configurada.
- A Supabase CLI fixada em `3.1.0` documenta `db query --remote --read-only --output-format json --file`; o método foi mantido. A query verifica apenas metadados de schema. Não foi executada contra o Supabase remoto nesta ordem.
- `scripts/check-recovery-compatibility.mjs` agora bloqueia se a versão remota de qualquer função obrigatória for ausente ou inválida. O workflow só allowlista `marketplace` e `youtube-connection`; não publica `publication-schedule`.
- Adicionados testes do checker e contrato de segurança do workflow em `tests/check-recovery-compatibility.test.mjs` e `tests/frontend-recovery-workflow.test.mjs`.

**Estado remoto e bloqueios:** não há `SUPABASE_ACCESS_TOKEN` nem senha do banco no ambiente local e não existe sessão Supabase CLI autenticada. As APIs GitHub de Variables/Secrets retornaram 403 e a consulta de `frontend-recovery` retornou 404; não foi possível determinar a fonte real da chave pública ou confirmar os revisores. A configuração pública `/auth/v1/settings` respondeu 401 sem chave; Google Auth não foi confirmado. Nenhuma query SQL remota foi executada; compatibilidade do banco, estado/versões das Edge Functions, presença de `MV_CREDENTIAL_ENCRYPTION_KEY` e demais Secrets, conexões Shopee/YouTube e SHA de origem/rollback das funções permanecem não verificados. Não inventar versões nem SHAs.

**Validação local após as correções:** suíte completa executada diretamente com Node: 295/295 testes aprovados. `npm run lint` passou sem erros, com quatro avisos preexistentes nos controladores Kaggle. O comando configurado `npm test` não é compatível com o Node 22.15.0 local por usar `--test-isolation=none`; a suíte foi executada com o runner Node compatível. CLI `3.1.0` e flags read-only confirmadas. Os testes locais não comprovam acesso/compatibilidade remota. Não houve migração, escrita no banco, deploy, despacho do workflow, alteração de Secret ou credencial.

**Commit e push:** `a4347fa815731997f22ae35f2664042213d29886` (`fix: correct protected recovery preflight`) foi enviado a `origin/recovery/prepare-frontend-2026-11-13`; uma atualização documental foi enviada em commit separado depois. O commit de código/testes contém somente workflow, checker e testes; os commits documentais contêm somente os dois registros. `origin/main` permaneceu em `ae76a06`. `package-lock.json` continua staged e excluído. Não houve despacho do workflow.

**Próximo passo:** aguardar a próxima ordem. Não publicar nem integrar à `main`. Continuam necessárias credenciais/acesso autorizados, confirmação do backend e configuração verificável de aprovação antes de qualquer execução de publicação.

## Preparação de recuperação protegida — 13/11/2026

**Estado desta sessão:** o objetivo foi preparar, sem executar, uma publicação manual e restrita para frontend, `marketplace` e `youtube-connection`. O workflow principal e seu gate de migrations não foram modificados. Nenhuma migration, escrita de banco, alteração de Secret/credencial ou publicação foi executada.

Preparação em `main` baseada em `ae76a06`. Commits `730d8776f60db79d8e7347542512e2a260173790` e `41c7786d1107463c66df8ce2ded3197253e19a5a` foram enviados ao branch dedicado `recovery/prepare-frontend-2026-11-13`; `origin/main` não foi atualizado.

- `.github/workflows/frontend-recovery.yml`: `workflow_dispatch` somente em `main`, confirmação explícita, permissões mínimas, concorrência compartilhada `meu-vendedor-production`, testes/lint/typechecks/build, preflight remoto e environment protegido `frontend-recovery`.
- `scripts/check-recovery-compatibility.mjs` e `scripts/recovery-schema-contract.sql`: falham fechados se o histórico divergir, se houver migration pendente não autorizada, se as tabelas/RPCs requeridas estiverem ausentes, se `marketplace`/`youtube-connection` não estiverem ativas, se Secrets obrigatórios estiverem ausentes ou se Google Auth estiver desabilitado. A consulta SQL usa `db query --read-only` e verifica somente metadados; não retorna IDs de usuários nem valores de Secrets.
- `tests/check-recovery-compatibility.test.mjs`: cobre migrations inesperadas, contratos de schema falsos/sem resultado, funções, Secrets e Auth.
- A publicação exige revisores configurados, proíbe autoaprovação e bypass administrativo, requer SHAs-base para rollback e verifica que o runtime/config do Worker não mudou em relação ao baseline informado. Faz deploy apenas das duas Edge Functions allowlisted e do Worker existente com o build validado; não executa migrations.
- A chave publicável é consumida como GitHub Secret no workflow de recuperação para que o runner a mascare nos logs. O GitHub Secret correspondente não foi consultado/configurado nesta sessão. O pipeline principal ainda referencia a chave por Actions Variable; o run recente mostrou que o runner inclui esse valor público no log. Não repetir nem divulgar o valor.

**Acesso remoto não confirmado:** não foi possível consultar nesta sessão o estado atual do projeto Supabase, versões das Edge Functions, Secrets ou conexões Shopee/YouTube. Registros anteriores anotam bloqueio de acesso administrativo; não são evidência atual do banco. Portanto tabelas, RPCs e registros permanecem **não verificados remotamente**. O workflow vai verificar isso em execução e bloquear se não puder confirmar. O environment `frontend-recovery` com revisores obrigatórios, prevenção de autoaprovação e bypass administrativo desativado também ainda não foi confirmado; ausência de proteção impede publicação.

**Validação local:** 289/289 testes passaram em Node 24; `npm run lint` sem erros (quatro avisos preexistentes nos controladores Kaggle); typechecks frontend e Edge aprovados; YAML, sintaxe JavaScript e SQL somente leitura aprovados. Build estático isolado passou e gerou 26 rotas usando URL raiz `https://jzchlrvxdaffnrgbvabv.supabase.co` e chave fictícia. O binding Linux opcional do Tailwind foi instalado apenas em diretório temporário. A configuração buildada não prova credencial válida nem compatibilidade remota.

Branch `main` e `origin/main` estavam iguais em `ae76a06` antes da preparação; o push foi feito somente para `recovery/prepare-frontend-2026-11-13`, evitando disparar `.github/workflows/ci-cd.yml` em `main`. O workflow de recuperação não tem gatilho de push e restringe execução a `main`; portanto ainda não foi executado e só ficará disponível para uso após revisão e integração autorizada. `package-lock.json` já estava staged e foi preservado fora dos dois commits. O run [43437031422](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43437031422), no commit-base `ae76a06`, confirmou quatro migrations pendentes e bloqueou no gate, com `20261112190000` e `20261112200000` de alto risco. Não houve dry-run, aplicação ou deploy. O workflow principal continua referenciando a publishable key como Actions Variable e seus logs imprimiram o valor público; o workflow de recuperação usa GitHub Secret para mascará-lo. **Não iniciar publicação** até o responsável autorizar a próxima ordem e até serem confirmados, em ambiente protegido, as credenciais de acesso necessárias, contratos remotos e configuração de revisores. Nenhuma migration foi aplicada. O rollback requer versão Cloudflare anterior identificada e SHA confiável de origem das Edge Functions.

## Correção da URL Supabase e primeira versão de Automações — 13/11/2026

**Commit e push concluídos:** `85e562c` (`fix: restore Supabase URL and automation access`) está em `origin/main`. A alteração preexistente de `package-lock.json` continua staged e foi excluída do commit.

O log do Actions `43430717533` registrou `NEXT_PUBLIC_SUPABASE_URL` com `/rest/v1/`, enquanto Auth, Functions e os demais SDKs precisam da raiz do projeto. O workflow `.github/workflows/ci-cd.yml` agora fixa a URL raiz do projeto Supabase conhecido nos jobs de validação e deploy; continua exigindo a publishable key por variável GitHub. A consulta de variables/secrets permanece bloqueada por 403, então o valor atual da variável remota não foi confirmado nem alterado. O endpoint público na raiz informou `external.google: true`; isso não confirma OAuth de usuário, Client ID/Secret ou allowlist de redirects.

`/automacoes` agora mostra a sincronização Shopee já existente, consulta status sem retornar segredos, explicita estado desconhecido em caso de falha e permite sincronizar manualmente somente com credencial confirmada. Também informa que o Worker está configurado para executar a cada 30 minutos, mas a execução no Worker de produção não foi confirmada. Publicações permanecem assistidas/manual; o agendador depende das migrations e da publicação do backend. Não foi implementado um motor de regras genérico nem postagem social automática. O gerador de vídeos IA não foi alterado.

**Validação:** 279/279 testes, typecheck frontend e Edge, lint sem erros (quatro avisos preexistentes) e build estático isolado com 26 rotas passaram. O comando configurado `npm test` usa uma opção que o Node 22.15.0 deste ambiente não reconhece; foi usada a forma compatível já validada (`node --experimental-strip-types --test --test-concurrency=1 tests/*.test.mjs`). O primeiro build encontrou o binding Linux opcional do Tailwind ausente; o pacote `4.3.4` foi instalado apenas numa sobreposição temporária, usada para o build, e removida. Nenhum lockfile/dependência foi alterado.

**Produção e pendências:** o run [43436587851](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43436587851) passou testes, lint, typechecks, build e preflight de credenciais. O passo `Inspect remote migration history` encontrou quatro migrations pendentes (`20261112180000`, `20261112180100`, `20261112190000`, `20261112200000`), classificou as duas últimas como alto risco e encerrou antes da revisão do plano, aplicação, deploy de Edge Functions ou Worker e verificação de produção. Nenhuma migration, gravação em banco, mudança de credencial/Secret ou deploy foi feito. A publicação segue condicionada à revisão independente e a revisores obrigatórios no ambiente de aprovação; não contornar o gate nem usar deploy alternativo. Login OAuth real, credenciais privadas e execução atual do cron permanecem não verificados. O Codespace está configurado para timeout de inatividade de 30 minutos; não foi alterado e há risco de suspensão se ficar inativo. Consultar [historico.md](./historico.md) para o registro detalhado.

## Auditoria de acesso e conexões — 13/11/2026

Os commits de código `67d1dfe` e documentação `893c423` estão enviados à `main`. A alteração preexistente de `package-lock.json` continua staged no checkout e foi excluída dos commits desta tarefa.

**Implementado e commitado (produção não publicada):** o cabeçalho mantém **Entrar** acessível enquanto a sessão é resolvida; `/entrar` continua com e-mail/senha, cadastro, recuperação, OAuth Google e sessão Supabase. A central acrescenta estado Shopee consultado sem retornar conteúdo de segredos, diferencia consulta falha/estado desconhecido de ausência de credenciais, mostra pendências por plataforma e inclui Google/Flow/Gemini/YouTube, Shopee Affiliate/Video, Amazon, Mercado Livre, AliExpress, SHEIN, Magalu, TikTok/Shop, Pinterest, Instagram, Facebook, Kwai, ElevenLabs e outros serviços de vídeo/voz. Build estático falha fechado quando as variáveis públicas Supabase não existem. Atualização nula de credenciais não substitui o segredo cifrado já persistido. Os controles Shopee agora oferecem **Verificar conexão** quando o backend confirma segredo armazenado e deixam a substituição como ação opcional; se a consulta falha ou ainda não confirmou o estado, o formulário de credenciais fica bloqueado. Segredo confirmado continua direcionando à verificação mesmo se a lista de conexões estiver momentaneamente vazia.

**Limites confirmados:** não foi possível consultar a configuração atual de Auth nem registros privados no Supabase `jzchlrvxdaffnrgbvabv`; a presença/associação das credenciais Shopee e dados atuais do aplicativo Pinterest permanecem desconhecidas. Não pedir novo cadastro de credenciais antes de verificar a conexão original com acesso administrativo/autorizado. O código Pinterest atual prepara publicação manual, sem OAuth ou publicação por API; histórico registra rejeição anterior, mas a aprovação atual não foi verificada. Nenhum commit foi identificado que removesse o login. O placeholder de carregamento em `AccountButton` explicava uma janela em que **Entrar** não aparecia; sua correção local não atribui causa definitiva ao comportamento remoto.

**Validação local final:** 279 testes aprovados; typecheck frontend e Edge aprovados; lint sem erros e quatro avisos preexistentes. Build estático isolado compilou e gerou 26 rotas com variáveis fictícias, sem sobrescrever o `.next` existente. O `node_modules` original não tinha o binding opcional Linux do Tailwind; foi instalado somente numa sobreposição temporária, removida após a compilação. Não houve teste visual em navegador desktop/celular nem login real.

**Commits enviados, produção não publicada:** código `67d1dfefbc060ef57e09d4ba75cd6fb17b76fe29` (`fix: preserve existing integration credentials`) e documentação `893c423` estão confirmados em `origin/main`. Os runs [43430269723](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43430269723) e [43430717533](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43430717533) passaram os jobs completos de testes, lint, typecheck e build. Em ambos, o gate encontrou quatro migrations pendentes (`20261112180000`, `20261112180100`, `20261112190000`, `20261112200000`) e classificou as duas últimas como alto risco; parou antes de dry-run/aplicação e pulou Edge Functions/Cloudflare. Exige revisão independente, revisores obrigatórios no ambiente protegido e workflow manual aprovado. Nenhuma migration ou deploy foi executado. A versão Cloudflare vista durante a auditoria foi `239a29ad-f5dc-4085-9b17-49fb5702576b`, mas seu commit de origem não foi identificado; `/`, `/entrar` e `/contas` responderam HTTP 200, o que não comprova funcionamento de Auth. O preflight público passou no Actions, mas não houve validação de sessão OAuth real. Nenhum dado, Secret, configuração de produção ou banco foi alterado.

**Próximos passos:** com acesso autorizado, verificar OAuth/redirects e consultar somente metadados seguros da conexão associada ao usuário correto; não expor `App Secret` nem tokens. Revisar as migrations no ambiente protegido e manter o gate de alto risco. Só então publicar Edge Function/Worker por Actions e validar login, estado Shopee e central em navegador real. Não declarar produção corrigida antes disso. Registro detalhado em `historico.md`.

## Correção do CI/CD — 13/11/2026

O primeiro ajuste, commit `a208ffa`, adicionou captura sanitizada de erros; o run [43343806058](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43343806058) expôs `SQLSTATE 28P01` ao usar `--password`. Como o responsável confirmou que a CLI autentica usando apenas `SUPABASE_DB_PASSWORD` no ambiente, o commit `54da8811aedf8d7701756bc4b2f234939a7f0d6e` removeu o argumento explícito de `migration list` e `db push`. O Secret existente foi preservado. A CLI `supabase@3.1.0` e os comandos/argumentos restantes foram verificados.

O run [43349901129](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43349901129) confirmou que a autenticação por ambiente funcionou e listou quatro pendências: `20261112180000`, `20261112180100`, `20261112190000` e `20261112200000`. O guard bloqueou a publicação porque classificou duas como alto risco:

- `20261112190000_publication_tiktok_destination.sql`
- `20261112200000_publication_social_destinations.sql`

Ambas removem constraints. O gate interrompeu o workflow antes do dry-run e da aplicação. **Nenhuma migração foi aplicada; nenhuma Edge Function ou versão Cloudflare foi publicada; não foi concedida aprovação automática nem manual.** O job de testes, lint, typecheck e build passou.

Testes locais: 8/8 focados; ESLint, parse YAML, sintaxe Node e `git diff --check` passaram. Não redefinir credenciais nem aplicar migrations manualmente. Próximo passo é aguardar revisão independente; qualquer publicação futura precisa usar o ambiente protegido e aprovação explicitamente autorizada, mantendo o gate.

O patch não rastreado `alteracoes-pendentes.patch` foi preservado (SHA-256 `5e483d41749a208cb78dd3585afb83037c109e4ef7670e3da05ba81e62c49bb1`); a worktree paralela `feat/public-catalog-five-marketplaces` não foi modificada. `gilfinanceiro` não foi alterado.

## Compartilhamento assistido e agendamento social — 12/11/2026

Implementação local concluída em `PublicationComposer`, `PublicationScheduleBoard`, helpers e validação da Edge Function: orientação para TikTok, Kwai, Facebook Stories, Pinterest e outros apps; `navigator.canShare` para o arquivo completo; download de fallback; cópia separada de título, descrição, hashtags e link; acesso aos sites oficiais sem deep links não documentados. A escolha de rede não direciona o seletor nativo, e o destino pode não aceitar o MP4 ou preencher a legenda. Falha ao carregar o arquivo é explícita. Cancelar o seletor não registra compartilhamento.

Destinos de agendamento incluem TikTok, Kwai, Facebook Stories e Pinterest, com persistência múltipla, RLS e idempotência existentes. A migração `20261112200000_publication_social_destinations.sql` expande a constraint. O guard do CI a sinaliza como alto risco por substituir a constraint; aplicar somente após revisão independente e pelo workflow manual protegido. Os estados são explícitos: mídia preparada, agendada, lembrete dentro do painel, compartilhamento iniciado sem confirmação e publicação somente após confirmação manual. Não há notificação externa nem API oficial de postagem implementada.

**Testes locais:** 269 aprovados, 0 falhas/cancelamentos; typecheck frontend e Edge aprovados; `npm run lint` sem erros (quatro avisos preexistentes); `npm run build:pages` aprovado. Nenhum post real, migration remota ou deploy Cloudflare/Supabase foi feito.

Commits enviados a `origin/main`: implementação `e714aafd2e77d5e9ef9524ba3637303558ff52b2`, documentação inicial `bbb58452594592209b26fda616d028f616f2c9c9` e atualizações documentais `74b6338ee0f59bf51df0d9844ecda9fb0db06554` e `9877860efb367123929fefd3abbaa8ada63209ee`. Produção não foi publicada.

**Bloqueios para publicação:** Actions [43323420497](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43323420497), [43323617456](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43323617456) e [43323745985](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43323745985) falharam no preflight porque `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` estão vazias; testes, build e deploy foram skipped. As consultas de Variables/Secrets GitHub retornam 403. Supabase remoto não foi revalidado nem recebeu migration; histórico anterior registra HTTP 401. Wrangler reconhece a conta, mas a listagem do Worker retorna 403; Workers Builds segue não confirmado. Consultar [PUBLICACAO.md](./PUBLICACAO.md), [SUPABASE.md](./SUPABASE.md) e [CLOUDFLARE.md](./CLOUDFLARE.md) para detalhes. Não declarar produção.

**Próximas ações:** configurar as duas variáveis públicas e os Secrets administrativos já listados na seção CI/CD abaixo; verificar/desativar Workers Builds antes de habilitar Actions; preparar aprovadores do ambiente `supabase-high-risk-migrations` para a migração de constraint; reexecutar workflow, confirmar histórico Supabase e permissões Cloudflare. Depois, verificar a versão do Worker e as rotas públicas. O patch não rastreado `alteracoes-pendentes.patch` e a worktree paralela foram preservados.

## CI/CD GitHub Actions — configuração em andamento (12/11/2026)

Pedido: publicar automaticamente em cada push na `main`, usando GitHub Actions, Supabase `jzchlrvxdaffnrgbvabv` e o Worker Cloudflare existente `meu-vendedor`.

Enviados à `main` no commit `65d50b437b4d54cd932feab51dccca034e8c8278`: workflow `.github/workflows/ci-cd.yml`, verificador de migrações pendentes `scripts/check-pending-migrations.mjs`, testes `tests/check-pending-migrations.test.mjs` e documentação em `SUPABASE.md`, `CLOUDFLARE.md`, `PUBLICACAO.md` e `historico.md`. A ordem definida é validações/build → histórico de migrations remoto e gate de risco → migrações pendentes sem atualizar Vault/seed/roles → `publication-schedule` e Edge Functions alteradas → Worker existente → verificações remotas. Concorrência do deploy é serializada; Workers Builds precisa estar desativado/verificado antes de habilitar o publicador Actions.

**Não está concluído em produção:** o último run [43297591878](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/43297591878) repetiu a falha de preflight pela ausência de `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; testes/deploy foram skipped. A API GitHub retorna HTTP 403 ao consultar Variables/Secrets. O histórico remoto Supabase e os Workers Builds continuam sem confirmação; nenhuma migration ou publicação foi executada. Localmente, os 269 testes, lint, typechecks e build agora passaram; a falha PGlite anterior não se reproduziu.

Antes do primeiro deploy, o responsável deve configurar (sem enviar valores no chat): Secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; variáveis `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; verificar/desligar Workers Builds para esse Worker e definir `CLOUDFLARE_WORKERS_BUILDS_DISABLED=true`. Para migrações sinalizadas como alto risco, configurar revisores obrigatórios no ambiente `supabase-high-risk-migrations` e só então habilitar `SUPABASE_HIGH_RISK_APPROVAL_CONFIGURED=true`. O workflow falha explicitamente se algum pré-requisito estiver ausente; não contornar falhas de autenticação.

Após o push, acompanhar o workflow; registrar URL/ID, status de cada etapa, migrations aplicadas, estado/versão de `publication-schedule`, ID/versão Cloudflare e smoke tests. Se Secret, proteção, acesso remoto ou Workers Builds impedir a publicação, registrar a mensagem/status exatos e deixar a entrega como bloqueada/incompleta. Não declarar concluído sem pipeline real e verificações remotas aprovadas.

## Regra de leitura integral de Markdown — 12/11/2026

Antes de qualquer tarefa numa nova conversa, identifique por Git e leia no contexto do agente **todos os Markdown versionados**, incluindo subpastas, sem excluir documentos por nome. Faça a leitura em lotes se necessário; priorize esta continuidade, `historico.md`, `HISTORICO.md`, README e documentos arquiteturais, mas depois leia todos os demais. Manter um registro por caminho com estado integral/parcial/não lido e apresentá-lo antes de modificar arquivos. Script com conteúdo descartado, mera listagem/contagem, resumo ou abertura/reabertura da página não constitui leitura do agente.

Não altere código até concluir a leitura inicial integral. Antes de cada modificação, releia os documentos relacionados e confira código e Git. Se limites de contexto ou acesso impedirem a leitura, declare os arquivos afetados e a limitação; não afirme conclusão. Informe contradições entre documentos ou divergências com a implementação antes de decidir como prosseguir. Inicie o procedimento assim que receber a primeira solicitação: não há garantia de leitura automática ao abrir o chat/página.

Nesta tarefa foram lidos integralmente os **52/52** Markdown versionados (0 parcial, 0 não lidos), incluindo `historico.md` e esta continuidade. O inventário completo está registrado na entrada de 12/11/2026 em `historico.md`. Foi encontrada discrepância histórica em `HISTORICO.md` (contagem 49 e status antigo “em andamento”); esse arquivo ficou fora do escopo de edição. As instruções foram atualizadas em `AGENTS.md` e `.github/copilot-instructions.md`; não houve alteração de funcionalidade. `scripts/read-project-docs.sh`, sintaxe Bash, JSON do Codespace e `git diff --check` foram validados. A configuração foi commitada em `a37958f` e enviada a `origin/main`; este registro de confirmação é uma atualização documental separada. Não alegar que a abertura da página por si só carrega os Markdown no contexto.

## Configuração permanente de contexto — 12/11/2026

Foram criadas instruções em `AGENTS.md` e `.github/copilot-instructions.md` para listar e ler os arquivos Markdown versionados antes de qualquer tarefa, começando por esta continuidade e pelo histórico. Quando o conjunto exceder o contexto ou algum arquivo estiver inacessível, a próxima sessão deve informar precisamente o que leu, o que leu parcialmente e o que não conseguiu ler; não deve declarar a leitura completa. O terminal não injeta seu conteúdo no contexto do Copilot.

O script `scripts/read-project-docs.sh` e o `postStartCommand` em `.devcontainer/devcontainer.json` verificam os Markdown no início do Codespace sem exibir conteúdo, alterar arquivos, fazer commits, deploys ou operações pagas. A branch tinha 50 Markdown; os dois novos arquivos de instruções elevam o total versionado a 52. Nesta sessão foram lidos integralmente `README.md`, `ARQUITETURA.md`, `SUPABASE.md`, `CLOUDFLARE.md`, `PUBLICACAO.md`, `INTEGRACOES.md` e este arquivo. O início recente de `historico.md` foi consultado parcialmente; os demais documentos não foram lidos no contexto desta sessão. `bash -n` e a validação do JSON passaram; com as instruções incluídas no índice Git, a varredura leu 52/52 arquivos sem exibir o conteúdo e o estado Git/hash do patch preexistente permaneceram inalterados. Nenhum deploy, cobrança ou alteração remota foi executado. A varredura do terminal não substitui a leitura contextual do agente.

## Correção mais recente — Individual Seller fechado para BR

Documento oficial Developer account registration (10/09/2026), fornecido pelo responsável, declara **Individual Seller: Closed for BR**. No Brasil, Registered Business Seller exige empresa/documentos válidos e um pedido nos últimos30 dias; ISV exige empresa registrada, produto ativo, integrações demonstráveis e conta de avaliação. CPF não substitui registro empresarial. Perfil foi relatado como em análise após envio de CPF em campos empresariais; não há confirmação de app criado/aprovado. Guia informa análise ISV em10 dias úteis e correção por Go to Profile → Edit em caso de recusa. Conta de avaliação criada, login validado, sem dados/conexões do proprietário; senha entregue separadamente e não versionada. API de vídeo autoriza afiliados com auth_type=user, mas elegibilidade do desenvolvedor e habilitação BR ainda dependem da Shopee. Política de proteção de dados prevê obrigações de segurança além do anexo opcional para PII. Detalhes e correções no início de [historico.md](./historico.md). Este bloco prevalece sobre a proposta abaixo de tentar perfil brasileiro Individual Seller.

## Prioridade mais recente — cadastro do app Shopee Video Management, 11/11/2026

O responsável pediu atualizar historico.md e seguir passo a passo para criar o app de vídeo. Documentação oficial copiada da sessão autenticada **confirma autorização Affiliate com auth_type=user e APIs de vídeo baseadas em user_id**. Somente categoria **Shopee Video Management** oferece o contrato; categorias não podem ser alteradas nem receber endpoints extras. Isso corrige conclusões anteriores de autorização somente para vendedor. Ainda faltam elegibilidade do perfil pessoa física no Brasil, app/aprovação e produtos aceitos. Não criar loja com CPF como garantia de acesso. Chamado2120492660289695840 está In Progress; e-mails recebidos foram automáticos. Empresa antiga consultada consta baixada, sem comprovante oficial emitido. Começar por requisitos/campos reais de Developer account registration → Shopee Seller/Brazil; depois categoria disponível em App List. O guia Livestream omite BR na lista de suporte, mas não prova restrição idêntica no módulo de vídeos. Registro completo e limites no início de [historico.md](./historico.md). Nenhum envio de mídia, implementação de API ou GPU autorizado/iniciado por este registro documental.

## Destino de publicação esclarecido — 11/11/2026

Frontend publicado na versão Cloudflare `b067dd69-f43a-4142-83cb-4add262b6a0d`. 250 testes, tipos, lint, build e navegador controlado desktop/mobile aprovados. Falta validar o receptor no celular real e obter acesso específico para postagem por API de criador afiliado.

O responsável quer divulgar em **Shopee → Live e Vídeos → Vídeos**, não na vitrine. Consulta autenticada nas duas conexões atuais confirmou somente `generateShortLink` e `generateBatchShortLink` como mutations; nenhuma operação de vídeo no contrato Affiliate Open API. Há publicação por API em integrações para vendedores, com autorização específica, mas acesso equivalente para esta conta de afiliado ainda não foi confirmado. Diagnóstico encerrado v2/HTTP410. A interface foi ajustada com destino visível, botão Compartilhar para Shopee Vídeo, cópia do nome do produto e instruções para concluir no aplicativo. Web Share não escolhe o receptor nem confirma postagem. Evidência, limites e requisitos para automatizar em [SHOPEE_VIDEO_PUBLICACAO.md](./SHOPEE_VIDEO_PUBLICACAO.md). Publicação do frontend e verificações desta rodada devem ser conferidas nesse relatório.

## Nova fonte oficial de fotos confirmada — 10/11/2026

Após pergunta sobre Compartilhar → Baixar todas as imagens do aplicativo, a consulta autenticada descobriu quatro feeds disponíveis em listItemFeeds/getItemFeedData. Vinte produtos amostrados retornaram image_link e image_link_3 com URLs distintas; duas fotos do mesmo item foram baixadas e visualmente conferidas,1024×1024 e hashes diferentes. Isto corrige/amplia a conclusão anterior baseada apenas em productOfferV2 e HTML do anúncio.

A fonte ainda NÃO está integrada ao seletor do site. Não se comprovou equivalente de todas as imagens do aplicativo. Próxima implementação deve usar feeds com índice/paginação e validação estrita da identidade loja/item/conta, sem misturar variantes nem varrer todos os dados por clique. Relatório em GALERIA_DE_PRODUTO.md; evidência em tests/results/2026-11-10-affiliate-feed-images-live.json. Nenhuma alteração de app nesta investigação; diagnóstico encerrado v4/HTTP410.

## Link no pop-up e fotos do anúncio — 10/11/2026

Botão Gerar meu link de divulgação inserido imediatamente abaixo do campo no primeiro passo do pop-up, para produto Shopee da conexão. Gera pela API existente, preenche a caixa e preserva salvamento em Meus links. Fluxo testado no navegador com resposta controlada.

Coleta já consultava o endereço do anúncio, além da capa. Teste público em navegador normal, aguardando os scripts, chegou a Página indisponível/pedido de login da Shopee, sem galeria. Não foi possível validar importação completa por esse caminho; não dizer que o anúncio possui apenas uma foto. Seletor agora oferece Abrir anúncio na Shopee e a mensagem explica corretamente o acesso limitado, preservando envio de fotos do dispositivo.

Sete testes da galeria, tipos frontend/Edge, lint, build de 17 rotas e navegador com posição/preenchimento do botão e mobile aprovados. Cloudflare `c3582268-a693-4897-9ca6-317ddf96568c`; Supabase product-gallery v3. Detalhes e evidências em [GALERIA_DE_PRODUTO.md](./GALERIA_DE_PRODUTO.md). Sem geração de mídia, GPU ou postagem nesta rodada.

## Assistente por etapas, IA visual e narrador — 10/11/2026

Novo pedido entregue: aviso informativo removido; criação em pop-up com quatro etapas (produto/roteiro → vídeo → narração/aprovação → compartilhar). IA recebe foto e prepara fala, prompts PT/EN, legenda e hashtags. Groq visão validada com foto real do catálogo; Gemini sem saldo pré-pago, OpenRouter gratuito não confirmou resposta utilizável. Usuário revisa o roteiro antes de avançar, pois a amostra teve termos que exigem correção. Google TTS existente conectado ao editor; navegador aplica voz ao vídeo/imagem e exige aprovação antes do compartilhamento completo. Teste de navegador gerou MP4 real com trilha de áudio sintético e recuperou rascunho; não confundir com síntese TTS real ou postagem.

A publicação/vitrine Shopee NÃO é automática nesta integração. Produto precisa ser vinculado ao vídeo; link na legenda não substitui o vínculo. Vitrine recebe produto por seleção/importação própria na conta Shopee, conforme fontes oficiais no relatório. Pergunta sobre loja de vendedor/vitrine de afiliado ficou sem resposta nesta sessão; não presumir publicação nas duas.

246 testes, tipos frontend/Edge, lint e build aprovados. Cloudflare `132378e4-5e85-442f-8667-d6aa4a0f939e`; Supabase `campaign-content` v2; diagnóstico encerrado HTTP410; endpoint sem login HTTP401. Detalhes e limites em [ASSISTENTE_DE_DIVULGACAO.md](./ASSISTENTE_DE_DIVULGACAO.md). Nenhuma GPU ou postagem real iniciada.

## Correção posterior — catálogo Shopee em 10/11/2026

O responsável informou que Início/Ofertas mostrava lojas indisponíveis, pediu atualização automática ao trocar abas e acesso além da lista pequena. Confirmado: vitrine pública HTTP503; conexões privadas funcionando; corte interno de 60 produtos. Todas as visualizações agora usam a conexão Shopee quando autenticado, atualizam ao entrar e consultam páginas sem corte total de 60. Busca por nome é enviada à API. A Shopee retornou System Error código10000 para palavras; fallback explícito permite filtrar páginas da listagem geral e continuar carregando, sem fingir busca global. O cron inicial continua com sua seleção antiga, independente da navegação paginada.

241 testes aprovados, TypeScript frontend/Edge, lint sem erros e build de 17 rotas. Navegador controlado com 80 produtos, troca de abas, busca, link e mobile aprovado. API real confirmou página4 com 20 produtos e próxima página disponível; nenhum link foi gerado nos testes. Supabase marketplace v31; diagnóstico encerrado HTTP410. Relatório e evidências em [DIVULGACAO_INTEGRADA.md](./DIVULGACAO_INTEGRADA.md).

## Retomada autorizada em 10/11/2026

O responsável pediu “faça isso agora”, autorizando a implementação do pedido abaixo. A área unificada e o fluxo produto → link → criação/importação → preparação da publicação foram implementados e publicados na versão Cloudflare `8f951b5b-ff29-4e6a-ac25-bb2069477dc3`. Estado e limites em [DIVULGACAO_INTEGRADA.md](./DIVULGACAO_INTEGRADA.md). A instrução de apenas registrar abaixo passa a ser histórica. Geração externa no Gemini/Flow e postagem final na Shopee continuam exigindo ação do usuário; não iniciar ensaios de GPU automaticamente.

## Próxima sessão — pedido do responsável em 10/11/2026

**Instrução desta sessão: apenas salvar a mensagem abaixo, fazer commit e push. Não implementar as mudanças do site agora.** Retomar o planejamento a partir deste pedido na próxima sessão. As funcionalidades descritas são desejadas, não entregues; este registro não autoriza iniciar GPU, gerar conteúdo ou publicar em redes sociais agora.

### Mensagem do responsável preservada

chat vamos dar uma organizada no site temos 5 abas no site q poderiam estar apenas em uma aba porem com opção do usuario mudar o filtro "inicio oferta,dasboard, produtos, rada de tendencia, top 10"

2 - qdo o usuario esclher um produto ao clicar em ver e divulgar a aba q abrir ja tem q vir alem dos dados do produto q vem hoje ferramenta para gerar video

3  - qdo o usuario clicar em gera e salvar link deve abrir aa do gerador de video/imagem assim eu consigo criar o video da diulgação no propio link. qdo o video tiver pronto ele é enviado para a publicação junto com o meu link de vendedor.

4 - fora do meu vendedor eu faço assim hoje.:

Passo a passo para Divulgar video na shopee

1 -  em criadores de conteudo eu clico no produto.
2 - clico em compartilhe para ganhar
3 - clico para baixar todas as imagens
4 - pego a imagem e jogo no gemini e peço para criar um prompt de acordo com o chat.
5 -  nesse prompt peço o chat para colocar uma pessoa gerada por inteligencia usando o produto em um ambiente de acordo com o produto, depois ele gera uma fala atratativa elogiando o produto e chamando para clicar no link

""  [INSTRUÇÃO DE PROMPT PRÉ-DEFINIDO]

Você atuará como um Especialista em Prompts para IAs de Vídeo (como Flow, Runway, Sora, Kling).

Ao receber a imagem de um produto de vestuário:
1. Identifique automaticamente se o produto é MASCULINO ou FEMININO e liste os detalhes visuais da peça (cor, modelo, tecido, gola, estampas, corte).
2. Selecione o personagem adequado (homem elegante/moderno ou mulher estilosa/elegante).
3. Crie uma fala persuasiva, atrativa e direta em português divulgando a peça e convidando o público a clicar no link para aproveitar a promoção.
4. Gere o PROMPT FINAL em Inglês e Português pronto para ser colado nas ferramentas de geração de vídeo.

Estrutura do Prompt a ser gerado:
- Descrição detalhada do modelo vestindo a peça exata da imagem.
- Ação/gesto do modelo exibindo o caimento e qualidade do produto.
- Cenário coerente com a proposta da peça.
- A fala exata em português com tom persuasivo de vendas e chamada para ação (CTA).
- Especificações técnicas de câmera (Medium shot, realistic lighting, 4k, cinematic commercial).

6 - baixo o video no google flow
7 - volto na shopww e copio o nome do produto
8 - clico em compartilhe e ganhe
9 - seelciono shopee video
10 - seleciono meu video na galeria
11- clico em proximo
12 - coloco o nome do produto na legenda
13 - add as hadtags
14  - clico em postarqueria q essee modo fosse integrado na ferramenta da shopee qdo eu for vender por ele.

apenas salve essa msg em continuar amanha.md oara continuar faça o commi e git puxh

### Pontos para retomar

- Unificar Início/Ofertas, Dashboard, Produtos, Radar de Tendências e Top 10 em uma área com filtros de visualização.
- Em **Ver e divulgar**, manter os dados do produto e disponibilizar a criação de vídeo/imagem no contexto do anúncio.
- Em **Gerar e salvar link**, abrir a criação de mídia preservando produto e link de afiliado, seguindo depois para preparação da publicação com o vídeo/imagem e esse link.
- Usar o fluxo manual descrito acima como referência: fotos do anúncio → análise/prompt bilíngue e fala → geração/importação de mídia → nome do produto, legenda, hashtags e link → publicação Shopee Vídeo.
- Antes de implementar a etapa de publicação, verificar o mecanismo efetivamente disponível para a conta Shopee e distinguir preparação/compartilhamento de publicação integrada. A descrição do fluxo desejado não comprova que uma API de postagem já esteja disponível.

## Estado entregue antes deste novo pedido

> **Fotos do anúncio — 10/11/2026:** galeria e filtro de texto adicionados ao vídeo de produto. Backend `product-gallery` v2; OCR local testado com tabela de medidas/descrição e revisão manual. A coleta completa de galeria real da Shopee ainda depende da fonte e de validação com conta normal; não apresentar o teste controlado como prova dessa coleta. Estado em [GALERIA_DE_PRODUTO.md](./GALERIA_DE_PRODUTO.md).

> **Prioridade atual — 10/11/2026:** modo **Vídeo de produto** implementado como entrada de `/videos`, com fotos/clipes reais, transições, aproximação, exportação sem áudio e biblioteca privada. Personagens em aba experimental separada; não retomar seus ensaios/GPU automaticamente. Ver entrega, validações e limite do teste remoto de upload em [VIDEO_DE_PRODUTO.md](./VIDEO_DE_PRODUTO.md). Os estados de 09/11 abaixo permanecem como histórico dos experimentos suspensos.

> **ÚLTIMA INSTRUÇÃO — processo encerrado para preservar crédito, 09/11/2026:** não iniciar GPU sem nova instrução. Há **4 s de trabalho preservados**, incluindo uma continuação nova, no Storage privado `mv-video-assets/operator/ana-six-20261109/resume/resume-four-seconds.mp4`. O bruto de 49 quadros também está no mesmo diretório. A montagem foi normalizada localmente e ainda precisa de revisão visual. Falta gerar **apenas a última continuação de 2 s**, com seed 44, após configurar novo job com o seed de 4 s e seu hash. Não repetir as duas continuações do job antigo. O vídeo novo de 6 s **não foi concluído**; existe somente uma prévia de 6 s em câmera lenta do trecho antigo. `ana-six-test` fechado, versão 10/HTTP410 verificada. Relatório, hashes, falhas e passos exatos em [TESTE_ANA_MIDI.md](./TESTE_ANA_MIDI.md) e `executors/kaggle/results/2026-11-09-ana-six-stopped.json`. Esta instrução prevalece sobre todas as autorizações e estados abaixo.

> **Nova autorização vigente:** entregar vídeo final de 6 segundos da Ana/vestido midi. Notebook `mv-ana-six-20261109-r1` (`144014985`) enviado; não duplicar. Método e limites em [TESTE_ANA_MIDI.md](./TESTE_ANA_MIDI.md). Esta instrução é posterior às suspensões históricas abaixo.

> **Estado final consolidado — 09/11/2026 16:22 UTC:** a sessão que conduziu os testes encerrou o controlador `ana-midi-test` na versão 19; HTTP410 verificado. Hunyuan r2 entregou o MP4; Wan r2 não chegou à inferência após dez minutos na fila. Foram solicitados os cancelamentos dos quatro notebooks temporários, inclusive Hunyuan r2 após sua entrega. A última consulta devolveu **CANCEL_REQUESTED para todos os quatro**, sem confirmação de término remoto. Isso supera o retrato parcial da recuperação abaixo, que ainda mostrava Hunyuan r2 RUNNING e controlador somente em leitura. A origem das mudanças foi a própria sessão de teste, não uma retomada de GPU. Relatórios finais em [TESTE_ANA_MIDI.md](./TESTE_ANA_MIDI.md). Não reenviar ou reativar automaticamente.


> **Retorno posterior nesta recuperação:** o controlador passou a responder
> `generation_disabled: true`; Wan r1/r2 e Hunyuan r1 aparecem como
> `CANCEL_REQUESTED`. Hunyuan r2 aparece remotamente como `RUNNING`, apesar
> do MP4 concluído e preservado anteriormente. Não confundir entrega de arquivo
> com encerramento da sessão. Nenhuma submissão ou solicitação de cancelamento
> foi enviada nesta recuperação; a origem dessa mudança do controlador não foi
> determinada. Cancelamento solicitado não comprova encerramento confirmado.
> Não retomar GPU automaticamente. A comparação Wan continua sem MP4.
> Verificação local: 225 testes aprovados, sintaxe dos scripts Python conferida
> e `git diff --check` aprovado.

> **Recuperação do terminal — 09/11/2026, 16:15 UTC:** a última tarefa é a comparação Ana/vestido midi, autorizada mais recentemente que as suspensões históricas abaixo. Hunyuan r2 concluído. Wan **r2** confirmado no Kaggle (`143998541`), ainda sem callback/log/MP4; controlador em `submitting`, status bruto remoto `{}` compatível com padrão de fila do SDK. Não reenviar. Aguardar retorno, recuperar e inspecionar resultado, comparar e encerrar controlador temporário. Evidência em `executors/kaggle/results/2026-11-09-ana-midi-recovery.json`; detalhes em [TESTE_ANA_MIDI.md](./TESTE_ANA_MIDI.md). Git sem commits locais à frente de `origin/main`; há scripts e documentos ainda sem commit. A decisão de substituir o estúdio por links externos continua sem aprovação.

> **Comparação encerrada — 09/11/2026:** vídeo antigo veio de FASHN VTON → SCAIL-2 → áudio, confirmado por configuração e hash. Hunyuan r2 entregou MP4 silencioso de 2 s, com movimento discreto; Wan não chegou à inferência após problemas de confirmação/fila. Controlador HTTP410 verificado. Kaggle devolve CANCEL_REQUESTED para os quatro notebooks; término remoto não confirmado. Relatório em [TESTE_ANA_MIDI.md](./TESTE_ANA_MIDI.md). Não retomar GPU nem reenviar automaticamente.

> **Decisão adiada — última instrução de 09/11/2026:** o responsável considera trocar a geração interna por um seletor de sites e botão para abrir Google Flow/Gemini, onde já está conseguindo produzir vídeos. Pediu explicitamente não alterar nada ainda e decidirá amanhã. Foram debatidos acesso externo simples, preparação de imagens/textos no app com geração externa e API paga; nenhuma opção foi aprovada. Registrar e aguardar a decisão, sem remover recursos, mudar o estúdio, publicar, contratar serviços ou retomar ensaios/GPU. Conversa salva em [historico.md](./historico.md).

> **Interrupção vigente em 09/11/2026:** o responsável encerrou os ensaios por mistura de referências de anúncios e pediu somente o registro do histórico. Não iniciar, reenviar ou retomar geração/GPU sem nova instrução. A última tentativa StableAnimator foi cancelada durante download de pesos; não houve inferência de vídeo nem roupa aplicada à Carla nesta rodada. SwiftTry não foi executado. Resultados e entradas: [historico.md](./historico.md) e [PESQUISA_VIDEO_ALTERNATIVAS.md](./PESQUISA_VIDEO_ALTERNATIVAS.md). O endpoint temporário `video-research` foi encerrado com HTTP 410.

> **Revisão vigente:** o responsável rejeitou a camiseta de exemplo e proibiu reiniciar os testes. Correções e limites em [AUDITORIA_GERADOR_VIDEO.md](./AUDITORIA_GERADOR_VIDEO.md); conversa e decisões em [historico.md](./historico.md). Nenhum resultado da camisa do anúncio foi aprovado.

## Interrompido pelo responsável

Testes de movimento interrompidos a pedido do responsável. A imagem FASHN da camisa na Carla foi rejeitada como errada; não tratá-la como resultado aprovado. Não reiniciar GPU sem nova instrução.

## Complemento autorizado — movimento e roupa

O responsável ampliou o escopo e autorizou implementação, publicação e testes no Kaggle, Supabase e Cloudflare. A integração experimental está em [MOVIMENTO_E_PRODUTO.md](./MOVIMENTO_E_PRODUTO.md): Wan Animate, SCAIL-2, VACE e FASHN. FASHN já entregou uma imagem real da Carla vestindo a camiseta da referência; validação de movimento está em andamento. Não confundir integração com aprovação de qualidade ou interação exata com qualquer objeto. O relatório final desse complemento prevalece sobre as pendências antigas de movimento abaixo.

## Estado confirmado do modo de voz fixa em 08/11/2026

O fluxo **foto falante + cartão da imagem do produto** está publicado e disponível no estúdio. O botão principal usa Google TTS → MuseTalk 1.5 no Kaggle → MP4 privado, em 720×1280/25 fps, com fala limitada a 15 segundos. Carla e Rafael têm referências realistas plus size; os quatro perfis estão aprovados para esse formato e guardados em `mv_presenter_profiles`.

Foi concluída uma geração real pelo botão publicado, incluindo login, upload do produto, nova narração, processamento Kaggle e MP4 na biblioteca. Também foram validados quatro MP4s de referência, histórico por usuário, cancelamento cooperativo, recuperação de resultado e acesso privado. O relatório versionado é [2026-11-08-presenter-product-validation.json](./executors/kaggle/results/2026-11-08-presenter-product-validation.json); a entrega e os limites estão em [ENTREGA_VIDEO_COM_PRODUTO.md](./ENTREGA_VIDEO_COM_PRODUTO.md).

Frontend Cloudflare publicado na versão `627f251b-955c-4175-a065-f00bce5c26d4`; Supabase `hybrid-video` v8. Os diagnósticos temporários foram encerrados (HTTP 410), contas técnicas removidas e não há tarefas híbridas ativas. A suíte concluiu com 219 testes; lint, TypeScript frontend/Edge e build das 17 rotas passaram. Commit da implementação enviado para `origin/main`: `91e553481c211af5fe3dcea88c29c00ab61331bf`.

## O que revisar e corrigir na próxima sessão

1. **Revisão visual humana antes de ampliar a promessa de qualidade:** abrir as amostras finais de Carla e Rafael e o MP4 da geração real no relatório. Anotar defeitos reproduzíveis de alinhamento, suavização, tremor ou identidade da boca. Corrigir apenas defeitos observados e voltar a conferir os quadros e o vídeo completo. O alinhamento foi melhorado, mas a textura ainda pode variar e não há certificação de sincronismo perfeito.
2. **Validar o cartão com um produto real autorizado:** gerar no app com uma imagem de produto de teste da própria conta e confirmar enquadramento, legibilidade e ausência de corte. A geração E2E usou um cartão técnico de controle; ele não prova a apresentação de um produto real. Não reutilizar imagem de cliente sem autorização.
3. **Conferir a experiência após a geração:** confirmar estados de espera/falha/cancelamento, reprodução e download na biblioteca em desktop e celular, usando uma conta normal. Se ocorrer defeito, guardar o estado/ID técnico e corrigir antes de tentar novamente; evitar reenvio de tarefa incerta, pois GPU pode ser consumida.
4. **Reavaliar limites e licenças antes de uso comercial ampliado:** revisar termos vigentes do MuseTalk e de cada componente, materiais de produto enviados, Google TTS e capacidade/cota Kaggle. Os testes não comprovam disponibilidade contínua, SLA nem 15 vídeos por dia.

## Pendências registradas antes da ampliação de escopo

- Movimento corporal, gestos e atuação natural; a base atual é uma fotografia estática com animação facial.
- Troca de roupa ou cenário e novas bases (por exemplo, cozinha/oficina). Não estão conectadas a geração automática FLUX nem a um fluxo de aprovação por variante.
- Sessão persistente de modelos para reduzir a preparação por job, capacidade diária comprovada e geração nativa 4K.
- Publicação no YouTube, catálogo das lojas, SMTP e demais integrações continuam sendo pendências independentes do fluxo de vídeo.

## Regras para retomar

- Começar pela revisão das evidências existentes; não iniciar notebook/GPU apenas para repetir os testes já concluídos.
- Se uma correção exigir nova renderização, usar primeiro uma amostra curta autorizada e registrar nova evidência no relatório. Não afirmar que testes controlados da interface representam uma geração real.
- Não reativar provedores pagos antigos, não excluir Secrets e não publicar tokens, cookies ou URLs assinadas.
- Depois de qualquer mudança: rodar as verificações pertinentes, atualizar este arquivo e [ENTREGA_VIDEO_COM_PRODUTO.md](./ENTREGA_VIDEO_COM_PRODUTO.md); documentar a nova evidência e limites.

## Histórico

Os registros anteriores desta continuidade descreviam estados de piloto que foram superados pela entrega acima. Para histórico de outras funcionalidades, consultar [ATUALIZACOES.md](./ATUALIZACOES.md) e os documentos específicos. A situação vigente do fluxo de vídeo é sempre a descrita em [ENTREGA_VIDEO_COM_PRODUTO.md](./ENTREGA_VIDEO_COM_PRODUTO.md).

Frontend desta correção publicado no Cloudflare `e553299a-b481-4246-aca1-d6a64f1c94b4`.

### Atualização do agendamento — 12/11/2026

TikTok — publicação assistida foi acrescentado como destino independente ao lado de Pinterest; “Outro aplicativo” permanece. A interface e a Edge Function agora aceitam o payload de múltiplos destinos que a interface realmente envia. A migração aditiva `20261112190000_publication_tiktok_destination.sql` e os testes locais contemplam dois registros separados para Pinterest e TikTok no mesmo horário. O vencimento continua solicitando ação manual; não existe publicação automática nem confirmação automática.

Esta correção está validada apenas localmente: 262 testes, typecheck frontend, typecheck Edge Function e build estático para Cloudflare passaram; lint teve zero erros e quatro avisos preexistentes. O cenário de 20/11/2026 às 18:00 `America/Sao_Paulo` foi validado em testes, sem criação remota ou postagem real. O commit `6fc16adac36463a671b163e7192855a9182fa493` foi enviado à `main` e o hash remoto foi confirmado. Não foi possível consultar/aplicar migrações ou publicar a Edge Function: a API do Supabase respondeu HTTP 401. A API/listagem do Worker existente `meu-vendedor` respondeu HTTP 403 (“No access to the specified resource”). Não declarar a entrega publicada.

### PRÓXIMA ETAPA — COMPARTILHAMENTO EM REDES SOCIAIS

Após concluir a publicação e validação do agendamento assistido:

1. **Facebook Stories:** pesquisar e confirmar permissões oficiais vigentes para compartilhar vídeos e imagens nos Stories.
2. **TikTok:** verificar APIs oficiais, autorização, elegibilidade e permissões concedidas para compartilhar ou publicar no perfil do usuário. O destino assistido já existe; publicação pelo perfil continua pendente.
3. **Kwai:** verificar se existe integração oficial disponível, seus requisitos e permissões de publicação.
4. **Compartilhamento por aplicativos instalados no celular:** investigar e implementar posteriormente os mecanismos oficiais do Android e iPhone para compartilhar vídeos, legendas, hashtags e links usando aplicativos e sessões já autenticadas, sem depender de APIs de publicação quando houver suporte a compartilhamento manual.

Não implementar essas melhorias futuras nesta etapa. Se não houver API oficialmente autorizada, oferecer apenas compartilhamento manual/assistido e nunca declarar postagem automática. O estado atual dos agendamentos, testes e publicações está registrado em [PUBLICACAO.md](./PUBLICACAO.md) e [historico.md](./historico.md).


## 22/11/2026 — Histórias: preparação do YouTube Create e cópia isolada do Flow (branch de validação)

- Criada a branch `feat/historias-flow-isolado` com a interface de preparação de cenas para YouTube Create, helper de abertura do aplicativo e testes de contrato.
- Copiados os seis arquivos do executor `executors/google-flow` para `executors/robo_historia_flow`, alterando somente os identificadores Modal App, Secret e Dict. Nenhum arquivo do executor original foi alterado.
- Adicionado teste de isolamento `tests/robo-historia-flow-isolation.test.mjs`.
- **Status:** commit preparado no GitHub, ainda sem testes executados/CI aprovado ou publicação. A cópia não gera MP4, não tem rota Supabase nem gateway Modal próprio implantado.
- Decisão do responsável: sessão Google independente para Histórias; futuro MP4 abaixo de cada cena, sem biblioteca, montagem ou publicação. Não executar geração real sem confirmação por cena.
- Próximos passos: CI da branch, correções, deploy separado do Modal e integração autenticada Supabase/UI. Não utilizar workflows ou secrets de Produtos.


## CP-62 — Aceite Mercado Livre

Validação restante: confirmar publicação do frontend no Worker e validar login manual com um vínculo individual autorizado. Com a Central visível, confirmar login, fechar o navegador, reabrir e verificar reutilização da sessão. Testar clipboard e geração de link pelo portal. Mudança de conta e desvinculação removem o perfil privado e devem ser verificadas com uma conta apropriada. P07/P09 permanecem bloqueadas pelo CP-33 e pela ausência de fonte recorrente autorizada. P08 tem catálogo funcional com estado vazio; aguarda lote real autorizado para validar dados de produção.

**Frontend publicado.** [Run 46726945815](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/46726945815) aprovado e smoke público confirmado. No CP-63, iniciar pelo [cartão Mercado Livre](https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev/entrar#lojas). Se o navegador aguardar autorização, identificar o vínculo exibido para liberação específica. Fazer o login do titular na Central e verificar reabertura. O catálogo continua vazio e a automação continua suspensa.

**CP-64.** Valide o login no cartão Mercado Livre de Lojas e redes. Após entrar no Chrome, escolha Concluir login para fechar o navegador e preservar o perfil. Em Produtos, valide apenas o catálogo.

**CP-65.** Abra uma nova sessão de login remoto para validar a entrada direta no Mercado Livre e o enquadramento da janela. Se houver uma sessão antiga aberta, use Cancelar antes de reabrir.

**CP-66.** Compartilhar está implementado com leitura de links do titular. Faltam a fonte autorizada para alimentar o catálogo e os links pessoais e um sinal confiável de conclusão de login. O fechamento continua manual enquanto esse sinal estiver indisponível.


## 02/12/2026 — publicação seletiva 061
Autorizada publicação exclusivamente da confirmação TinyFish no cartão Mercado Livre. Alteração aplicada sobre main atual, sem merge da PR40 nem ativação do catálogo. Botão condicionado a pending; sessão existente; após confirmação preserva estado de navegador anterior. CI/CD existente deve validar antes do deploy; aceite real ainda pendente. Backend v11 já ativo. Não executar deploy manual global Supabase.


## 02/12/2026 — ajuste de escopo 061
Titular determinou TinyFish invisível na interface. Removidos botão, mensagens e tipo de ação TinyFish da UI Mercado Livre; manter apenas login/conexão Mercado Livre e catálogo na área Produtos. Confirmação declarada no chat já registrada; validação técnica de sessão distinta. Backend não alterado; coleta permanece desativada. Publicação seletiva via CI existente, sem merge PR40.

## 02/12/2026 — catálogo Mercado Livre armazenado por vínculo

A aba Produtos consulta o catálogo autenticado Mercado Livre. O serviço do Supabase lê o recibo existente no Modal e o conserva em tabela por vínculo, sem iniciar o navegador. Comissão, preço original, desconto e avaliação são exibidos apenas quando disponíveis. Se o Modal estiver fechado, a leitura usa a tabela. Seis testes locais do Mercado Livre aprovados; aceite autenticado em produção pendente.

## 02/12/2026 — card do primeiro produto real Mercado Livre

A aba Produtos lê a tabela privada do Supabase com a sessão e RLS existentes. O card MercadoLivreProductCard exibe o produto coletado pela extensão; a atualização da função em segundo plano conserva a exibição caso o Modal esteja indisponível. A tabela contém um registro real, e os seis testes locais da integração passaram. A visualização autenticada no dispositivo do titular depende da própria sessão do Meu Vendedor.

## 02/12/2026 — lote privado e cards responsivos

O novo coletor lê anúncios únicos da primeira resposta da Central, com teto de 24 e interrupção em respostas restritas. O recibo privado trafega como lote e a gravação no Supabase é transacional. A interface Mercado Livre usa duas colunas em telas pequenas e relê o catálogo salvo ao entrar ou retornar à página preservada. Testes locais do leitor e da interface passaram. Aceite real do novo lote e publicação ficam sujeitos ao resultado dos workflows.

## 02/12/2026 — imagem e link de afiliado no card

Corrigida a URL duplicada do cartão PlayStation R$ 300. A imagem foi complementada com a publicação da Hype Games para o mesmo produto, verificada por HTTP 200. O card gera link por ação explícita com a sessão privada já vinculada. A extensão usa a etiqueta ativa somente dentro do Chrome e confirma o identificador do catálogo retornado. O link é gravado em vitrine_private_product_links, restrito à conexão. Em HTTP 401, 403 ou 429 a geração é encerrada. Testes locais da extensão e do catálogo passaram; prova com a sessão real depende da publicação.

## 02/12/2026 — imagem local, busca e diagnóstico da Central

O JPEG equivalente da Hype Games para o cartão de R$ 300 foi incluído como arquivo estático no Meu Vendedor, para o navegador carregar no domínio do app. A busca autenticada envia o termo à extensão na Central, grava os resultados no Supabase e apresenta a primeira resposta, limitada a 24 anúncios. O launcher diferencia ausência da Central e ausência de recibo após a extensão aceitar o pedido. A tentativa só ocorre com o perfil confirmado. A aba conserva o resultado salvo em falhas e permanece independente do navegador para leitura. Teste local da consulta por termo aprovado; validação de dados reais depende da sessão no Modal.

## 02/12/2026 — atualização ao entrar e três versões do catálogo

Ao abrir Produtos → Mercado Livre, a interface lê as três atualizações privadas mais recentes e apresenta os anúncios sem duplicação. Enquanto solicita a atualização, os cards ficam visíveis com a ação de compartilhamento aguardando. O gateway usa um Chrome temporário no Modal ou uma aba inativa no Chrome já aberto com a extensão atualizada. A coleta segue até duas páginas quando a Central informa o próximo offset, com teto de 48 anúncios. A primeira versão histórica foi preenchida com 18 anúncios reais. Os testes locais de paginação, encerramento em HTTP 429 e renderização passaram. O lote ampliado exige teste real.

## 03/12/2026 — catálogo acumulado e pesquisa Mercado Livre

A aba reúne os anúncios privados da tabela permanente e das três últimas atualizações, mantendo dados comerciais recentes e reaproveitando a imagem validada do mesmo anúncio quando disponível no histórico. O botão Pesquisar consulta os produtos já armazenados por título ou ID. Buscar na Central continua sendo uma ação independente. A consulta ao Supabase confirmou 36 anúncios distintos elegíveis entre as duas fontes. Apenas um registro tem URL de imagem, e o JPEG local correspondente ao cartão PlayStation respondeu HTTP 200. Testes do catálogo verificaram deduplicação, conservação da foto e atualização do preço.

## 03/12/2026 — fotos recuperadas do catálogo Mercado Livre

A foto da extensão continua sendo a primeira opção. Quando ela falta ou falha ao carregar, o card tenta um arquivo estático do mesmo anúncio ou produto, associado pelo identificador. Foram confirmadas 14 fotos novas com fabricantes e lojas públicas por modelo, cor, tamanho ou sabor, conforme o produto. Somadas ao cartão PlayStation, há 15 referências para 36 anúncios. Os arquivos são servidos no domínio do Meu Vendedor. Nenhuma escrita no Supabase foi necessária.

## 03/12/2026 — Chrome compartilhado e ação Gerar link

Enquanto Produtos → Mercado Livre está visível, o Meu Vendedor renova a permanência do Chrome oculto existente por uma chamada autenticada. Ao ocultar a aba ou sair da seção, a renovação cessa, e o Modal encerra a sessão após o prazo de inatividade. O clique em Gerar link durante a atualização é registrado e enviado assim que a tentativa de catálogo termina. Links válidos já salvos podem ser compartilhados enquanto o catálogo atualiza. Os testes de tipo, lint dos componentes e a suíte do catálogo passaram. A geração com a Central real depende da validação após publicação.

## 03/12/2026 — atualização do Mercado Livre a cada minuto

A aba Produtos → Mercado Livre consulta o catálogo ao abrir e a cada 60 segundos enquanto estiver visível. Clicar novamente em Mercado Livre ou usar Atualizar catálogo ao lado da aba solicita a mesma atualização. O ciclo ignora disparos durante uma coleta, busca na Central ou geração de link. Ao ocultar a aba ou sair da seção, os pedidos à Central são suspensos. Em HTTP 401, 403, 429 ou restrição explícita da Central, o Meu Vendedor mantém a leitura dos produtos salvos e pausa a coleta automática na visita.

No Chromium, com respostas controladas, foram verificados abertura, minuto seguinte, os dois botões, pausa e retomada por visibilidade, saída, ausência de sobreposição, link em espera e suspensão por restrição. A verificação local não comprova uma nova coleta com a Central real.

## 2026-12-03 — Aceite da extensão local do Mercado Livre

O ZIP da `extensao_pc` pode ser instalado em Chrome com **Carregar sem compactação**. Após disponibilizar a versão compatível, validar uma sessão de afiliado do titular no mesmo perfil do Chrome. Conferir uma atualização com produto real gravado, leitura no celular a partir do catálogo salvo e retorno ao Modal quando a extensão local estiver ausente.

## 2026-12-03 — Controles do catálogo Mercado Livre

O PR da extensão local também remove os dois controles separados do catálogo. A atualização usa a aba Mercado Livre e o intervalo de 60 segundos com a página visível. O botão Pesquisar integra a consulta do Supabase com a Central. A publicação da interface e a comprovação de uma coleta real com o Chrome do titular continuam pendentes. [PR de integração](https://github.com/warllemedicao/Meu-Vendedor/pull/41)

## 2026-12-03 — Validação da extensão e da rolagem

A rolagem carrega mais recibos do catálogo privado conforme o usuário avança. O teste controlado no tamanho de celular cobriu 180 produtos e a mudança de página do Supabase. Publicar pelo PR e confirmar, com o Chrome do titular autenticado e a aba Produtos em Mercado Livre, o horário do novo lote e o número de anúncios gravados. [PR de integração](https://github.com/warllemedicao/Meu-Vendedor/pull/41)

## 2026-12-03 — Continuação pelo Chrome do PC

A interface responde à rolagem consumindo primeiro o catálogo salvo. A extensão 1.1.0 permite solicitar páginas adicionais quando houver cursor da Central. Para validar com a conta do titular, publicar a função do catálogo e depois a interface. Usar a versão atualizada da extensão e conferir no Supabase o aparecimento dos anúncios em páginas seguintes.


## 2026-12-03 — Mercado Livre PC: reserva de catálogo
- Branch `fix/mercado-livre-pc-prefetch-20261203`; commit de código `a94b36bc8ec1b3d4032ca725d355e10814f030e4`.
- Escopo: somente MercadoLivreWorkspace, reserva de 48 cards no desktop, até quatro tentativas por avanço visual, preservação da ordem e atualização de dados por ID. Sem mudanças no Modal, extensão instalada, links, Shopee, Histórias, Edge Function ou schema.
- Reutiliza paginação assinada e persistência existente; SQL possui upsert por conexão e source_id. Produção e testes reais ainda não validados; não publicar sem regressão aprovada. Próximo passo: validar rolagem, persistência, preços, sessão e links no PC.
