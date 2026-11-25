# PRODUTO_FLOW — Ponto de restauração validado em 25/11/2026

> **NOVO PONTO DE RESTAURAÇÃO (substitui o anterior `produtos_flow`).**
> O usuário confirmou em teste real que **a mensagem foi exibida e o encerramento com espera de 20 segundos funcionou perfeitamente**. Preservar rigorosamente essa versão. Nenhum arquivo do História Flow pode ser alterado na criação ou na restauração deste backup.

## Identificação exata da versão confirmada

- Repositório: `warllemedicao/Meu-Vendedor`.
- Backup principal atualizado: `backup/produto_flow`.
- Backup independente do robô Modal de Produtos: `backup/produto_flow_modal`.
- **Frontend e integração de Produtos (árvore integral):** `main@3aeaa7856b2f95f09c697ed87a7767bbe1d27f23`.
- **Executor de Produtos/Modal (árvore integral):** `feat/navegador-proprio-chromium@66d30c975fd0da48eb019d31ff019c217120a722`.
- **Diretório inteiro `prod_flow/`** duplicado neste snapshot em `BACKUP_PRODUTO_FLOW/modal/prod_flow/`, árvore Git `cd2ab5ffa382ce5f39a325f5c8826e4688c5fa7d`.
- **Supabase — função `private-browser`: v49 `ACTIVE`, `verify_jwt=true`, projeto `jzchlrvxdaffnrgbvabv`. Fonte **copiada da implantação ativa**, `BACKUP_PRODUTO_FLOW/supabase/private-browser/index.ts`.
- Migrações aplicadas e estruturas públicas: `BACKUP_PRODUTO_FLOW/supabase/inventory.json` (**inventário, não dump**).
- Publicações verificadas: frontend [Actions 45675593241](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45675593241) **success**; Modal [Actions 45670077545](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/45670077545) **success**.

## Comportamento que deve permanecer inalterado

1. O botão **Iniciar** prepara o Chrome **de Produtos**, invisível ao usuário, sem gerar vídeo.
2. O botão **Gerar produção** envia o prompt e as referências já aprovadas e executa os treinamentos de Produtos no Google Flow; **nenhum clique Gerar é repetido automaticamente**.
3. Durante a espera, a miniatura 9:16 mostra progresso estimado. O observador Playwright/MuationObserver lê mensagens visíveis e encaminha avisos para a interface, sem clicar no Flow nem modificar o prompt.
4. A interface mostra um resumo em português e mantém a mensagem original do Google Flow para conferência.
5. Em aviso **novo e inequivocamente terminal**, **somente após Gerar ser confirmado**, a interface mostra a notificação **antes de qualquer encerramento** e inicia uma contagem de **20 segundos**.
6. Durante a contagem há **Manter navegador aberto** para cancelar. Avisos informativos/antigos não encerram o Chrome. Se o vídeo ficar pronto antes da contagem terminar, a parada é cancelada e o download segue.
7. Passados 20 segundos, se a falha persistir e a tentativa ainda for a mesma, a ação autenticada existente `stop` encerra somente a sessão Chrome de Produtos. A notificação permanece na tela. Se a parada falhar, reportar e manter opção de encerramento manual.
8. O vídeo bem-sucedido retorna **à miniatura de Produtos** como MP4, com visualização, download e área de compartilhamento/link do produto.
9. **Nunca tocar História Flow**, seus arquivos, sessão Chrome, funções Supabase, treinamentos, dados ou backup. Não alterar YouTube Create/Dreamina por consequência.
10. O botão Exibir/Ocultar navegador de Produtos deve continuar disponível para acompanhar um erro, sem iniciar geração.

## Conteúdo incluído

- O **commit inteiro** do frontend `3aeaa785...` (não apenas arquivos selecionados); preserva código, rotas, integrações, testes, workflows, arquitetura e documentação então versionados.
- O **commit inteiro** da branch Modal `66d30c97...` na branch de backup independente, além da cópia da árvore `prod_flow/` embutida no backup principal.
- Cópia da **fonte real** da função Supabase `private-browser` v49, com rota de notificações e contrato `fresh/terminal` e autenticação.
- Inventário de 33 migrações e 46 tabelas públicas, apenas nomes e indicadores RLS, sem registros.
- Referências imutáveis aos commits publicados e aos Actions de validação.

## Recuperação segura — nunca restaurar automaticamente

1. Verificar o backup via Git, a função v49 preservada e as referências de commits acima. Antes de qualquer restauração, proteger o estado atual em outro snapshot, pois o projeto pode ter evoluído.
2. Comparar os **arquivos de Produtos** atuais com o commit frontend `3aeaa785...`. Aplicar somente diferenças necessárias em uma branch de restauração; **nunca usar `git reset --hard main`**, nem reverter indiscriminadamente módulos de História.
3. Comparar o executor atual com a branch `backup/produto_flow_modal`, preservando treinamentos de clique e download; fazer deploy somente do Modal de **Produtos**, se autorizado.
4. Comparar o Supabase atual com `BACKUP_PRODUTO_FLOW/supabase/private-browser/index.ts`, mantendo `verify_jwt=true`. Publicar **somente a função de Produtos** `private-browser`, se autorizado. O código versionado não inclui valores de Secrets; preservá-los em sua gestão remota.
5. Aguardar CI completo e conferir funcionamento dos botões, geração, monitoramento, aviso em português, espera de **20s**, possibilidade de cancelar, encerramento controlado e MP4 na mesma tela de Produtos. Qualquer geração real pode consumir créditos e requer autorização.
6. Não modificar `executors/historia_flow`, `story-studio`, `hist-flow-browser`, nem perfis/volumes do Chrome de Histórias.

## Limites honestos do ponto de restauração

Este backup é completo para **fontes de código, estrutura Git e configuração versionável**, mas **não** constitui backup físico de PostgreSQL, Storage, Secrets, sessões Google, cookies/perfil Chrome no Volume persistente Modal, binários implantados ou arquivos MP4 privados. Tais dados exigem cópias externas privadas e seguras, não armazenamento no repositório.

## Procedimento de substituição do backup anterior

Depois de criar e verificar os dois snapshots **novos** acima, apontar os nomes legados `backup/produtos_flow_20261125` e `backup/produtos_flow_modal_20261125` para os snapshots atualizados. Isso **substitui a versão antiga indicada por essas branches**, mas não apaga a história imutável de commits do Git. Uma exclusão física das branches, se exigida, requer ferramenta/permissão de remoção de referências e é desnecessária para a recuperação.

## Segurança documental

A leitura integral dos 65 documentos Markdown exigida por `AGENTS.md` **não foi concluída** nesta tarefa pontual; foram conferidos os documentos críticos e o estado atual dos serviços. Esta limitação não deve ser apresentada como conformidade total. Nenhuma modificação da produção, dos Secrets, das migrações ou do HIST_FLOW é autorizada por este backup.
