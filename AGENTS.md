## Regra permanente — historico.md antes de commit manual no Codespace

Sempre que o assistente for fornecer ao responsável comandos para executar `git add`, `git commit` ou `git push` manualmente no Codespace, deverá **antes** atualizar `historico.md` com o conteúdo técnico relevante da conversa atual: decisões, escopo, alterações, commits, testes, falhas, resultados confirmados, limitações e próximos passos. Distinguir planejamento de implementação, teste de deploy e resultado real; nunca registrar segredo. Se não puder editar o repositório, informar claramente essa limitação, fornecer o trecho Markdown a ser registrado e **não apresentar o histórico como atualizado**. Preservar as demais exigências de segurança e escopo.

# Instrucoes permanentes do Meu Vendedor

## Leitura documental direcionada à tarefa

1. Antes de alterar código, consulte os documentos diretamente relacionados à tarefa, a arquitetura aplicável e as pendências relevantes. Consulte trechos relevantes dos históricos extensos, ampliando a leitura quando necessário.
2. Confira o código atual, a branch, os commits e as evidências de testes e publicação. Não presuma conclusão com base apenas em documentação.
3. Investigue divergências materiais e dependências antes de alterar os componentes afetados. Registre limitações reais e não declare como lido ou testado o que não foi.
4. Não é obrigatório listar ou ler integralmente todos os arquivos Markdown do repositório, nem repetir leituras já suficientes. A leitura de documentos não relacionados não deve bloquear a execução autorizada.
5. Preserve as regras de segurança, escopo, regressão e registro de histórico abaixo.

## Seguranca e escopo

6. Iniciar uma sessao nao autoriza executar deploy, alterar codigo ou modificar documentos. Nenhum desses atos deve ocorrer apenas por iniciar uma sessao.
7. Preserve alteracoes locais e worktrees existentes. Nunca descarte trabalho local alheio a tarefa.
8. Nao modifique o projeto `gilfinanceiro`.
9. Nunca registre credenciais, tokens, cookies, chaves ou Secrets em arquivos Markdown.
10. Registros de histórico e continuidade são auxiliares, quando necessários, e não constituem condição de início ou conclusão da implementação. Não interrompa a execução para produzir relatórios intermediários.

## Inicializacao do Codespace

O script `scripts/read-project-docs.sh` e apenas auxiliar: lista e le arquivos sem exibir seus conteudos. Sua execucao nao carrega os documentos para o contexto do Copilot e nunca conta como leitura efetiva. Abrir ou reabrir a pagina/chat, por si so, nao garante execucao automatica; inicie o procedimento documental assim que receber a primeira solicitacao da conversa.

## Diretriz declarada pelo responsável — titularidade e Google Flow (14/11/2026)

O responsável pelo repositório declarou ser maior de idade e informou que pretende autenticar-se pessoalmente no Google Flow com uma conta Google de titular maior de idade e elegível ao serviço. Trata-se de uma declaração do responsável, não de uma verificação independente de idade ou de elegibilidade pelo Google.

A integração deve disponibilizar um fluxo de acesso autorizado, respeitando as verificações do provedor, sem contornar restrições de idade ou autenticação. Não solicitar nem registrar senhas, cookies, tokens ou segredos no repositório. Diferenciar conexão de conta, automação implementada e geração real de MP4 comprovada. Esta diretriz não altera as exigências de leitura documental, testes e publicação.


## Regra permanente — integração aditiva Mercado Livre (2026-12-01)
A integração descrita em [ARQUITETURA_MERCADO_LIVRE.md](./ARQUITETURA_MERCADO_LIVRE.md) é uma ferramenta nova, não uma autorização para reformular o Meu Vendedor. Preservar tudo que já funciona. Escopo permitido somente após autorização de implementação: Produtos > nova aba Mercado Livre e Conta e conexões > Lojas e Redes > cartão Mercado Livre, mais recursos novos exclusivos necessários. É proibido alterar Histórias (interface, prompts, executores, workflows, serviços, tabelas, secrets e deploys), Shopee em Produtos ou conexões, Flow Produtos, geradores de vídeo, outras lojas/redes, autenticação existente e demais funcionalidades. Não alterar componentes compartilhados de modo que mude seu comportamento fora do escopo. Não usar tabelas comerciais mv_* ou conectores existentes para a nova integração; usar infraestrutura vitrine_* definida na Página de Produtos, com isolamento por usuário e revisão de segurança. Não apagar dados, perfis ou links existentes. Se uma dependência exigir mudança fora do escopo, interromper e pedir autorização explícita. Antes de publicar, revisar diff, executar testes de regressão e demonstrar isolamento; não publicar se houver regressão ou validação insuficiente.

## Regra permanente — execução de tarefas autorizadas
Quando o responsável solicitar explicitamente implementação ou correção, execute as alterações funcionais dentro do escopo autorizado. Não exija checkpoint, relatório intermediário ou atualização de histórico como condição para avançar. Documentação e testes não substituem a correção solicitada; não encerre após apenas reproduzir um defeito se houver correção autorizada e executável. Prossiga nas atividades independentes quando houver bloqueio específico. Preserve as regras de segurança, acesso autorizado, escopo e validação antes de publicar.
