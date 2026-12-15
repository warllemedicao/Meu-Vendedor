# prod_flow — Navegador Chromium de Produtos (treinamento Google Flow)

Este diretório pertence exclusivamente ao robô de Produtos e é independente de `executors/historia_flow/`. Os módulos Python internos mantêm seus nomes para preservar imports; o namespace de diretório e os caminhos CI/deploy foram renomeados.


Este serviço contém um Chromium visível em Xvfb e uma API privada com autenticação por bearer token. **Ainda não é um produto pronto para login**: o VNC fica somente em loopback e há um proxy WebSocket com ticket efêmero de uso único e validação de origem, mas a integração de emissão de tickets pelo backend autenticado ainda está pendente. Não exponha as portas 5900/6080 nem configure proxy aberto.

## Configuração
- `MV_BROWSER_CONTROL_SECRET`: segredo aleatório de pelo menos 32 caracteres, exclusivo deste serviço.
- `MV_BROWSER_PROFILE_DIR`: volume privado persistente para o perfil, padrão `/data/browser`.
- `DISPLAY=:99` definido na imagem.

## API privada
- `GET /health`
- `POST /session/start`
- `GET /session/status`
- `POST /session/stop`

Todas as rotas exigem `Authorization: Bearer <secret>`. Não envie esse segredo ao frontend: use um backend autenticado com autorização por usuário.

## Pendências bloqueadoras antes do deploy público
1. Publicar exclusivamente atrás de HTTPS; configurar `MV_BROWSER_PUBLIC_ORIGIN` com a origem HTTPS exata e implementar a emissão de tickets pelo backend Supabase autenticado (nunca enviar o segredo de serviço ao navegador).
2. Isolar sessões por usuário e evitar controle simultâneo do robô e da pessoa.
3. Definir armazenamento persistente criptografado, rotação e exclusão de sessões.
4. Verificar disponibilidade, limites e persistência do provedor de hospedagem.
5. Integrar a API ao Meu Vendedor e migrar conexão CDP do Modal.
6. Testar em ambiente isolado e só então retirar o provedor anterior.

Não há mecanismo de anti-hibernação, bypass de detecção, exportação de cookies nem envio de senhas ao aplicativo.

## Visualização (implementação parcial)
- `POST /session/view-ticket` exige o bearer secreto e só emite ticket com navegador ativo. Ticket expira em 60 segundos e é consumido uma única vez.
- `GET /viewer?ticket=...` carrega a interface noVNC; o ticket é removido da barra de endereço imediatamente.
- `WS /viewer/ws?ticket=...` aceita somente origem igual a `MV_BROWSER_PUBLIC_ORIGIN` e ticket válido, encaminhando dados ao websockify em loopback.
- **Não habilitar acesso público ainda:** falta integrar autenticação Supabase e isolamento de sessões, testar imagem Docker e execução real, além de confirmar armazenamento privado persistente.

## Inicialização segura
O processo agora recusa inicialização se `MV_BROWSER_CONTROL_SECRET` não tiver 32 caracteres ou se `MV_BROWSER_PUBLIC_ORIGIN` não for uma origem HTTPS exata. Tickets pendentes são invalidados ao encerrar o Chromium. A interface visual ainda requer uma ponte de autenticação com a sessão do Meu Vendedor, isolamento e validação end-to-end antes de qualquer publicação pública.


## Hospedagem Modal (implementada em código, ainda não implantada)
- Aplicação: `produtos_robo_flow/modal_app.py`, nome `meu-vendedor-private-browser`.
- Imagem: Chromium Playwright, Xvfb, fluxbox, x11vnc e websockify em loopback.
- Perfil: volume privado Modal `mv-private-browser-profile`, montado em `/data/browser`. O volume é persistente, mas **não é um cofre criptográfico de aplicação**; verificar a proteção em repouso do provedor e não afirmar que o perfil esteja cifrado pela aplicação.
- Secret Modal a cadastrar **fora do repositório**: `mv-private-browser-control` com `MV_BROWSER_CONTROL_SECRET` (aleatório, mínimo 32 caracteres) e `MV_BROWSER_PUBLIC_ORIGIN` (origem HTTPS exata do endpoint Modal publicado). Não enviar os valores ao chat.
- Workflow manual: `.github/workflows/deploy-private-browser-modal.yml`, dependente de `MODAL_TOKEN_ID` e `MODAL_TOKEN_SECRET` já cadastrados no GitHub Actions. O workflow não é disparado automaticamente.
- A Edge Function `private-browser` também exige `MV_PRIVATE_BROWSER_URL`, `MV_PRIVATE_BROWSER_SECRET`, `MV_PRIVATE_BROWSER_OWNER_USER_ID` e `MV_APP_ORIGIN` em segredos Supabase. O segredo de controle deve ser idêntico ao do Modal, nunca publicado no frontend.
- **Bloqueios antes de liberar login:** confirmar URL e origem HTTPS reais, validar acesso no celular, proteger a persistência do perfil conforme o nível de segurança pretendido, integrar CDP do executor Flow e executar testes end-to-end. Não retirar Hyperbrowser ainda.

## Consolidação na main — 15/12/2026
O código do executor foi incorporado à main sem alterar os módulos Python. O workflow exclusivo valida Python, testes e Docker antes da publicação autorizada no Modal. A infraestrutura e os perfis existentes são preservados.
