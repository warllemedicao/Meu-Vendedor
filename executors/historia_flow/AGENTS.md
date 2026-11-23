# AGENTS — Robô História Flow (cópia fiel)

## Fonte imutável
A origem do robô treinado é `feat/navegador-proprio-chromium:browser-service/` no commit `8e661568685358f4ec25d91eaa645119407076e2`. Nunca usar `executors/google-flow/` como fonte substituta.

## Regra de paridade
Os arquivos descritos em `PARIDADE.json` são cópias bit a bit. Antes e depois de qualquer ação, executar `python -m unittest discover -s executors/historia_flow/tests -v` e `python -m compileall -q executors/historia_flow`. Não editar os módulos de seleção de 1/2/3 imagens, clique, espera, configuração ou download do robô treinado sem aprovação explícita e novo registro de comparação de hashes. O `app.py` também faz parte da base imutável.

## Isolamento obrigatório
Nunca editar ou publicar arquivos de Produtos, nunca usar os nomes de aplicação, volume ou secret de Produtos. Modal de Histórias: `meu-vendedor-historia-flow`; secret: `mv-historia-flow-control`; perfil: `mv-historia-flow-profile`. Variáveis (nomes, não valores): `HIST_MODAL_TOKEN_ID`, `HIST_MODAL_TOKEN_SECRET`, `HIST_FLOW_EXECUTOR_SECRET`, `HIST_FLOW_EXECUTOR_URL`, `HIST_FLOW_BROWSER_PUBLIC_ORIGIN`, `MV_BROWSER_CONTROL_SECRET`, `MV_BROWSER_PUBLIC_ORIGIN`. Não salvar valores/cookies/senhas no repositório.

## Integração e publicação
Uma cópia de código não é integração concluída. A implementação original expõe endpoints `/session/*` e `/viewer`; o backend Histórias atual espera `POST /control` e `/view#...`. Não publicar automaticamente: validar ponte/contrato e segurança das sessões primeiro, mantendo produção antiga até migração confirmada. Este documento não autoriza testes com créditos ou login, nem elimina verificações Google.

## Regras do projeto
Seguir também `/AGENTS.md`: leitura documental integral, estado da árvore Git antes de alterar, atualização de `historico.md` e `CONTINUAR_AMANHA.md`, preservação de segredos, diffs e CI. Registrar explicitamente diferenças, alterações, testes e pendências.

## Exceção de teste documentada
O teste herdado `tests/test_api.py` foi ajustado somente na asserção do nome de serviço `chromium` para `chrome`. Não considerar este teste um arquivo de paridade binária; manter todos os módulos do robô idênticos.

## Compatibilidade
Qualquer adaptação de API deve ficar em `compat_control.py`, não em `app.py` ou `flow_references/`. A ponte /control está sujeita a teste de autenticação, pinning de usuário e integração real antes de deploy. O salvamento explícito encerra a sessão ativa. Não habilitar autosave periódico que finalize o Chrome durante a geração.

## Deploy sem novos Secrets
O workflow isolado usa a origem HTTPS pública verificada da função `gateway` e apenas os três Secrets de repositório existentes. Não criar ou copiar credenciais para Markdown. Se mudar URL/região do Modal, interromper deploy e revalidar o contrato antes de editar Supabase.

## Compatibilidade da subpágina de vídeo
Apenas o módulo isolado `story_video_settings.py` pode adaptar a nova UI de `Padrões de vídeo`; `modal_app.py` instala a função na aplicação Histórias ao carregar `app.py`. NÃO editar `app.py` ou `flow_references/`, nem alterar modelo, x1, configurações de imagem, cache, perfis ou botões de Produtos. Ao trocar versão do Flow, exigir novo teste funcional de navegação sem gerar vídeo.
