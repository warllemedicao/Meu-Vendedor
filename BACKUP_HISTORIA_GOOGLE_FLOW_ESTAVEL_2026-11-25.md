# Backup integral de codigo — Historia Google Flow ESTAVEL (25/11/2026)

**Status declarado pelo usuario:** navegador de Historia Google Flow voltou a abrir e permanecer operacional depois da correcao de travas de abertura.

## Ponto exato de restauracao do codigo

- Repositorio: `warllemedicao/Meu-Vendedor`
- Commit original de referencia (NAO modificar): `f8d79450e355e3b09cd74fb498450a105a427602`
- Branch de preservacao: `backup/historia-google-flow-estavel-2026-11-25`
- A branch nasceu no commit exato acima e contem **TODOS os 526 arquivos versionados** desse commit, nao apenas os arquivos de Historia.
- Este documento e as copias das Edge Functions ativas sao **arquivos adicionais apenas da branch de backup**. Nao foram inseridos na `main`.
- Para obter os arquivos originais sem a documentacao extra, fazer checkout do SHA original e nao da ponta documental da branch.

## Abrangencia dos arquivos versionados no commit

- Navegador Modal isolado de Historias: `executors/historia_flow/` inteiro, incluindo `modal_app.py`, `app.py`, `compat_control.py`, perfil configurado em codigo, `story_auto_chain.py`, `story_generate_locator.py`, Treinamentos A+B, seletores, testes e dependencias
- Integracao web: `src/components/stories/StoriesStudio.tsx`, `src/components/auth/FlowBrowserAccounts.tsx`, `src/components/auth/HistoryFlowChromeFrame.tsx`, `src/lib/stories/flow-video.ts`, bibliotecas compartilhadas e assets
- Supabase: todas as funcoes e migracoes do repositorio; especificamente `supabase/functions/story-flow-scene/index.ts`, `supabase/functions/hist-flow-browser/index.ts`, schema de jobs e RLS
- Implantacao: `.github/workflows/`, `scripts/deploy-historias-flow-executor.py`, `wrangler.jsonc`, projeto Next.js e configuracoes
- Arquitetura e rastreabilidade: `arquitetura_historia_flow.md`, `historico.md`, `HISTORIAS.md`, demais documentos do commit
- O snapshot do Git contem outros modulos do repositorio por completude; **nao autoriza restaurar ou modificar Produtos** em uma recuperacao de Historia.

## Estado remoto verificado no momento da criacao

- Modal app: `meu-vendedor-historia-flow`, workspace `proelite-gil4`
- URL do gateway: `https://proelite-gil4--meu-vendedor-historia-flow-gateway.us-east.modal.run`
- Secret MODAL por nome: `mv-historia-flow-control` (valor NAO copiado)
- Modal Volume do perfil: `mv-historia-flow-profile`, montado em `/data/browser` (dados NAO copiados)
- Supabase projeto: `jzchlrvxdaffnrgbvabv`
- Edge `story-flow-scene`: versao **7**, ACTIVE, JWT true. Codigo vivo salvo adicionalmente em `BACKUP_RUNTIME_SUPABASE/story-flow-scene/index.ts`; tambem corresponde ao commit original.
- Edge `hist-flow-browser`: versao **22**, ACTIVE, JWT true. Codigo vivo salvo em `BACKUP_RUNTIME_SUPABASE/hist-flow-browser/index.ts`; **esta versao publicada tem divergencia do index.ts da main** (diagnostico de `hist_flow_owner_mismatch`). Para restaurar exatamente, usar a copia runtime desta branch, preservando segredos existentes.
- Edge `private-browser`: versao 45, ACTIVE; nao faz parte do robô isolado de Historias e NAO deve ser redeployado por este procedimento.
- Deploy Modal Histórias validado no GitHub Actions #45537973921.
- Validacao Historias: GitHub Actions #45538146630 (success).
- CI e publicacao Cloudflare: GitHub Actions #45538146592 (success).
- Build de referencia `f8d79450e355e3b09cd74fb498450a105a427602`.

## Procedimento de recuperacao com isolamento

1. Confirmar com o responsavel o escopo da recuperacao e capturar diagnosticos atuais. **Nao executar rollback global da main**, para nao afetar Produtos e outras abas.
2. Fazer branch de trabalho baseada no estado atual e copiar SOMENTE arquivos do modulo Histórias do commit `f8d79450e355e3b09cd74fb498450a105a427602` ou desta branch de backup. Comparar cuidadosamente arquivos compartilhados antes de sobrescrever.
3. Recuperar, se necessario, executor Modal somente de `executors/historia_flow/` e script `scripts/deploy-historias-flow-executor.py`. Nao tocar em `executors/google-flow/` nem no robo de Produtos.
4. Para Supabase, conferir o codigo realmente ativo: as copias precisas de `story-flow-scene` e `hist-flow-browser` estao em `BACKUP_RUNTIME_SUPABASE/`. Nao redeployar `private-browser`.
5. Preservar o secret Modal, os valores Supabase, `historia-owner.sha256`, o perfil persistido, cookies, tokens e sessao Google; **nao remover nem rotacionar** essas configuracoes automaticamente.
6. Validar testes, lint, typecheck, build e deploy isolado; realizar teste de abertura sem gerar video, depois um teste de video somente com autorizacao do usuario.

## Limites materiais deste backup — IMPORTANTES

**Esta branch e um backup completo do CODIGO versionado e de duas Edge Functions ativas; nao e um clone byte a byte dos estados externos.**

- Os bytes internos do Modal Volume `mv-historia-flow-profile` (perfil e login Google, banco do Chrome, arquivos temporarios) **nao estao copiados**. Fazer snapshot/exportacao separada usando a conta Modal e armazenamento privado, sem divulgar cookies ou tokens.
- Secrets Modal/Supabase/GitHub/Cloudflare **nao sao exportados** nem devem entrar no Git. A recuperacao pressupoe que continuam configurados ou sejam recuperados de um cofre seguro.
- Dados vivos do banco Supabase e arquivos do Storage, incluindo videos MP4, **nao estao copiados**. Um backup de banco/Storage separado e necessario para restaurar os dados, caso sejam perdidos.
- A configuracao de producao externa (deploys historicos/Workers) esta registrada em nomes e versoes, mas nao ha snapshot dos servidores externos.
- A existencia desta branch nao garante restauracao integral do login Google se o Modal Volume for alterado ou perdido.

**Regra:** este snapshot e imutavel na pratica: em nova alteracao, criar outra branch de backup; nao sobrescrever este ponto.
