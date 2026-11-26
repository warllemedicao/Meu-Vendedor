# Ponto de restauração — Meu Vendedor — 26/11/2026

## Snapshot do código

| Escopo | Referência Git imutável | Branch de backup |
| --- | --- | --- |
| Aplicação principal (main) | `368b5db457185d83a95898611d056dfa8c94e942` | `backup/meu-vendedor-main-20261126-0838` |
| Navegador de Produtos e seleção de perfis (feature) | `b7c123082959c686dc9d004e4193e66debff329b` | `backup/produtos-chrome-perfis-20261126-0838` |

As árvores preservam todo o conteúdo versionado de cada referência (incluindo seus respectivos históricos, testes, documentação e infraestrutura em código). As branches de backup não devem receber commits novos. Restaurar o código por ref/SHA específico após conferir diferenças e validar CI; **não** fazer force-push na main, nem substituir História Flow sem análise de diff e autorização específica.

## Contexto operacional validado pelo usuário

Em 26/11/2026 o usuário confirmou que a consulta de perfis internos do Chrome de Produtos ficou correta após o workflow de deployment do Modal (execução #34 exibida como aprovada). O serviço usa o volume Modal `mv-private-browser-profile`, com perfis internos em `/data/browser/flow-accounts/account-*/`, e nomes em `Local State → profile.info_cache`. O código da feature inclui seleção por `--profile-directory`. Isso **não** prova que os dados do volume foram copiados para o GitHub.

## Recursos remotos NÃO incluídos neste snapshot Git

- Volume persistente Modal `mv-private-browser-profile`, perfis Chrome, cookies, senhas e sessões Google.
- Outros volumes do Modal, MP4s e downloads de vídeos privados.
- Dados do Supabase (tabelas, Storage, autenticação e dados dos usuários), versões implantadas de Edge Functions e Secrets.
- Configurações e Secrets do Cloudflare Worker e recursos externos não versionados.
- Dados de contas e sessões nos provedores externos.

**Não confundir backup do código com backup integral da produção.** Qualquer snapshot externo dos volumes/bancos exige ferramentas e permissões específicas, procedimento seguro para consistência dos dados e armazenamento privado; nunca copiar cookies, tokens ou credenciais para o repositório.

## Recuperação

1. Diagnosticar primeiro se a falha é do código, deployment ou dados persistentes.
2. Conferir os SHAs acima e comparar a branch atual com o ponto de restauração.
3. Para regressões de Chrome Produtos, partir da referência de backup de Produtos; para a aplicação principal, da referência main. Não misturar commits indiscriminadamente.
4. Validar testes e workflows dos serviços afetados antes de qualquer redeploy. O deploy Modal de Produtos é independente do frontend Cloudflare e do módulo Histórias.
5. Perfis Chrome não poderão ser restaurados dessas branches; para isso é necessário backup separado do volume Modal.

**Escopo desta operação:** somente branches Git e manifesto; sem modificação da aplicação em produção, sem inicialização do Chrome, sem geração de vídeos e sem alteração dos serviços Histórias.
