## 02/12/2026 — Mercado Livre: login exclusivo Redes e concessão remota

- Titular recebeu 'Acesso remoto expirado ou indisponível' em Redes após deploy Modal confirmado (46915011073). Erro corresponde à validação local do grant; hipótese diferença relógio, não comprovada.
- Edge vitrine-connections v13 publicada no projeto existente, inclui grant_server_now (commit backend 3c890db). Frontend calcula validade com horário servidor e performance.now, desconta latência total; mantém host, token, TTL e validação servidor. Não registra concessão em logs. Corrige dependência do relógio civil do aparelho.
- Redes passa a permitir reabrir/fechar mesmo após login confirmado ou falha de acesso, e concluir login novamente. Produtos não monta navegador nem login; mantém catálogo e compartilhamento privado. Nenhuma mudança fora dos componentes Mercado Livre.
- Perfil não resetado pelo assistente. Coleta automatizada externa desativada. CI e publicação Cloudflare deste commit e teste visual pelo titular pendentes; não considerar sessão persistente validada.

## 01/12/2026 — CP-69: decisão permanente de login e navegação

Referência: [ADR de modos Mercado Livre](https://github.com/warllemgil/Pagina-de-produtos/blob/ae46daa71f2946a339337d451a9715fa0a48d6b0/docs/DECISAO-MODOS-NAVEGADOR-MERCADO-LIVRE.md).
Legado: app vitrine-mercadolivre-sync, volume vitrine-ml-browser-profile, token administrativo e noVNC. Meu Vendedor: vitrine-ml-private-browser, volume vitrine-ml-user-{UUID hex}, Supabase Auth e grant privado. Não são a mesma sessão. CP-64 removeu Central de Produtos; CP-65 passou a iniciar no login explícito; CP-68 registrou HTTP 403 em diagnóstico automatizado, não prova de falha de login manual.
Regra permanente: Redes abre mode login; Produtos abre mode central, ambos no mesmo vínculo e perfil privado. O modo altera apenas destino inicial do sandbox novo; janela ativa é reutilizada. Não apagar/migrar perfil legado, compartilhar cookies, retirar Central sem autorização ou confundir catálogo com navegação. Fechar preserva perfil. Login confirmado manualmente não comprova persistência. CP-33 permanece vigente. Preservar Histórias, Shopee, Flow, autenticação e dados.
Implementação na branch de recuperação: API envia mode somente em open; confirmação explícita; estado sem promessa de sessão válida. Backend CP-69 registrado na Página de Produtos. Deploy obrigatório na ordem Modal, Edge Function, frontend; testes e aceite real pendentes. Nenhum perfil alterado.

# Mercado Livre — integração aditiva no Meu Vendedor

## 01/12/2026 — Recuperação da Central interativa (CP-62)

- Titular autorizou restaurar a Central em Produtos > Mercado Livre. Recuperado acesso interativo via backend privado existente; mantidos catálogo e links privados atuais, autorização individual, grant curto e isolamento. Controles de login em Conta e conexões preservados. Sem alteração de Modal, Supabase, perfis, coleta automática ou demais módulos. CP-33 permanece vigente.
- Validação: revisão de código realizada; CI, build, publicação e teste autenticado ainda pendentes. O perfil legado da Página de Produtos não foi migrado para o vínculo privado.

Data: 2026-12-01. A entrega parcial da Central foi autorizada e implementada na branch `feat/mercado-livre-integracao`. O plano e a arquitetura histórica abaixo permanecem como referência.

## Fluxo vigente a partir do CP-64

Em Conta e conexões > Lojas e redes, o cartão Mercado Livre usa o Chrome privado somente para o login. Depois de autenticar diretamente no Mercado Livre, o titular escolhe **Concluir login** para fechar o Chrome e preservar o perfil. O cartão exibe o estado da conexão e oferece **Sair do Mercado Livre** para desvincular. A API vigente informa o estado do vínculo e não retorna o nome da conta no Mercado Livre.

Produtos > Mercado Livre apresenta somente o catálogo. A verificação automática de login e a coleta recorrente permanecem suspensas conforme CP-33. A autorização do navegador continua limitada a vínculos aprovados. [Validação com contas descartáveis](https://github.com/warllemgil/Pagina-de-produtos/actions/runs/46732968331)

## Integração inicialmente publicada no CP-62

- `ProductsWorkspace.tsx` acrescenta a aba Mercado Livre. O catálogo existente permanece montado para conservar estado ao alternar.
- `AccountHub.tsx` substitui o conteúdo do cartão Mercado Livre. As duas entradas usam `MercadoLivreConnection` e a sessão Supabase existente, com autorização decidida por `vitrine-connections`. O acesso permanece restrito aos vínculos habilitados pelo backend.
- O frontend carrega noVNC 1.7.0 sob demanda e mantém a concessão em memória até expirar. O gateway continua responsável por isolar perfis e revogar acessos. O titular entra no Chrome remoto e usa a Central oficial para pesquisar e gerar links.
- `MercadoLivreWorkspace` lê `vitrine-catalog` e pagina os resultados recebidos. Os cards omitem frete porque o contrato publicado não oferece esse campo. Links pessoais ficam na Central. A atualização automática permanece desativada.
- A função de conexões passou a aceitar a origem exata do Worker de produção. As origens configuráveis continuam disponíveis. Deploy isolado: https://github.com/warllemgil/Pagina-de-produtos/actions/runs/46725951736.
- A origem do app de testes do Modal continua autorizada. Origem não cadastrada recebe HTTP 403 e acesso anônimo ao estado recebe HTTP 401. O catálogo público respondeu HTTP 200 com zero produtos e cache de 21600 segundos.

## Decisão do responsável
Trazer a ferramenta nova da Página de Produtos para Produtos > Mercado Livre e Conta e conexões > Lojas e Redes. Substituir somente a conexão antiga Mercado Livre. Não usar dados, tabelas comerciais, RPCs ou conectores do Meu Vendedor para esta integração. Reutilizar recursos vitrine_* definidos no Supabase jzchlrvxdaffnrgbvabv da integração Mercado Livre, sem alterar recursos existentes de outros projetos. Auth existente do Meu Vendedor somente para identificação/autorização; validar a confiança entre serviços antes de implementar. Não presumir que projetos físicos sejam distintos: a referência informa Supabase compartilhado. Não compartilhar perfil ou links entre usuários.

## Análise de leitura da main
- src/app/produtos/page.tsx monta ProductsWorkspace; este usa PublicProductCatalog e ProductCatalog Shopee quando conectada.
- PublicProductCatalog lista Shopee, Amazon e TikTok; preservar integralmente seu comportamento. Adicionar aba Mercado Livre separada no workspace, sem modificar componentes Shopee.
- src/app/mercado-livre/page.tsx usa MarketplacePage; MercadoLivreCampaign delega a ManualMarketplaceCampaign. Preservar campanhas e links existentes.
- src/app/contas/page.tsx usa AccountRedirect; localizar a tela final Lojas e Redes antes de editar. ConnectionControls mostra integração em preparação para plataformas diferentes de Shopee. marketplace-directory.ts anuncia API pendente para Mercado Livre. Substituir apenas a apresentação e ações Mercado Livre.
- MarketplaceProvider lê mv_connections por usuário; não usar essa tabela para persistir nova conexão. AuthProvider fornece identidade Supabase existente.
- supabase/functions/catalog/_shared/mercadolivre.ts usa accessToken e categoryId na API api.mercadolibre.com; não usar esse caminho na nova ferramenta. Auditar consumidores antes de desativar qualquer rota antiga.
- supabase/functions/marketplace/index.ts implementa Shopee, rejeita outras plataformas; não modificar. Migração 20261104000200_marketplace_connections.sql contém mv_connections, mv_products, mv_generated_links, locks e RPCs Shopee; preservar todos.
- PrivateBrowserConnection.tsx já possui navegador remoto exclusivo Flow Produtos, inclusive iframe e abertura externa. Não modificar ou reutilizar seu perfil, backend, secrets ou executor. Histórias e seus serviços são intocáveis.

## Experiência planejada
Produtos: preservar Explorar produtos; adicionar Mercado Livre com Central de Afiliados autenticada, pesquisa, ofertas, comissões, compartilhamento e catálogo automático quando validado. Visualização responsiva, maximização e alternativa de abertura externa protegida. Conta e conexões: cartão Mercado Livre com Fazer login, Concluir login, Abrir central, Mudar de conta e Sair; estados não conectado, conectando, conectado, expirado e erro. URL temporária gerada pelo backend, nunca link fixo com token. Login manual uma vez enquanto válido, perfil persistente individual; fechar navegador ou sair do Meu Vendedor não desvincula marketplace. Sair do marketplace e mudar conta são ações explícitas com confirmação. Não solicitar Client ID, Client Secret, Access Token ou cookies. Não exigir Codespace do usuário final.

## Segurança e implantação
Backend novo exclusivo; validar identidade no servidor, vínculo por usuário e marketplace, isolamento de perfis, catálogo e links. Recursos vitrine_* atuais precisam de revisão multiusuário: chave marketplace/source_id e leitura pública não bastam para dados privados. Não modificar dados existentes sem plano aprovado; separar catálogo público de links privados e impedir acesso cruzado entre aplicações. Modal separado dos serviços Flow/Histórias; locks por vínculo, escala zero, persistência após encerramento. Não copiar perfil único atual para todos. Validar autorização do provedor e parar em bloqueios. Não registrar secrets.
A implementação em branch isolada exige diff restrito, regressão de Shopee, Histórias, Flow e autenticação, testes de dois usuários, persistência, logout, troca, celular e desktop. Nenhum deploy automático sem revisão. Preservar links e campanhas existentes. Não apagar arquivos antigos compartilhados sem auditoria de dependências.
O CP-61 consolidou a documentação de referência. O login privado pelo Meu Vendedor e a persistência após fechar e reabrir ainda dependem de aceite com a conta real do titular.

## Referência técnica original (cópia para reprodução)
Fonte: https://github.com/warllemgil/Pagina-de-produtos/blob/feat/modal-assisted-login/docs/ARQUITETURA-MERCADO-LIVRE-REFERENCIA.md
As decisões específicas acima prevalecem para Meu Vendedor; a referência abaixo descreve o projeto de origem.

# Arquitetura de referência — Mercado Livre e próximos marketplaces
Data: 2026-12-01 | CP-25 | Branch feat/modal-assisted-login

## 1. Objetivo e evidências
Vitrine pública independente da sessão privada; administração móvel e desktop; acesso à Central de Afiliados e geração de links pelo titular; catálogo atualizado sob demanda. Não exigir extensão nem credenciais OAuth indisponíveis ao titular. O usuário relatou que o atendimento não fornece acesso à criação de apps para sua conta; não generalizar isso a todas as contas.
Confirmado: Chrome oficial iniciado diretamente no Modal, login manual aprovado, Central de Afiliados autenticada com produtos, preços e diálogo Compartilhe para ganhar dinheiro. O usuário confirmou deploy e acesso. A opção de dimensionamento remoto no noVNC foi orientada e o usuário aprovou a visualização. Não há retorno registrado de login_verified, nem prova de persistência após reinício, sincronização, atribuição de comissão ou importação. Não declarar produção pronta.

## 2. Arquitetura e responsabilidades
```
Admin autenticado -> Configurações -> backend privado -> Modal login/start
                         <- URL temporária noVNC <-
Titular -> Chrome oficial remoto -> portal oficial -> perfil no Volume
Visitante -> Cloudflare Pages -> API catálogo -> Supabase vitrine_*
                                   | cache vencido (6h)
                                   -> lock -> Modal worker -> importador
```
Frontend público nunca recebe acesso ao navegador privado. Backend valida identidade e autorização administrativa antes de qualquer operação. Catálogo e sessão são independentes. Modal escala a zero quando ocioso; sessão gráfica aberta consome recursos. TTL 21600 segundos; entregar cache existente imediatamente, atualizar em segundo plano quando vazio ou vencido, evitar concorrência. Gatilho automático precisa ser restaurado: a função vitrine-catalog atual é somente leitura. Não confundir arquitetura alvo com implementação publicada.

## 3. Recursos e reprodução do ambiente
Repo warllemgil/Pagina-de-produtos. Workflow .github/workflows/modal-deploy.yml na main, checkout feat/modal-assisted-login, Python 3.12, compilação dos helpers, instalação modal/requirements.txt, modal deploy modal/mercadolivre.py. Secrets GitHub PAGINA_ID_MODAL e pagina_secret_modal; valores nunca em docs.
Modal app vitrine-mercadolivre-sync; endpoint https://warllemleitorvoz--vitrine-mercadolivre-sync-web.us-east.modal.run; Sandbox vitrineassistedlogin; Volume vitrine-ml-browser-profile montado /mnt/ml-profile; perfil histórico /mnt/ml-profile/chromium. Sandbox timeout 3600s, idle 1800s, porta 6080 criptografada.
modal/login_browser.py: Xvfb :99 1440x1000x24, fluxbox, x11vnc porta 5900, websockify/noVNC 6080. Chrome oficial instalado via playwright install chrome; executável /usr/bin/google-chrome-stable iniciado por subprocess.Popen com user-data-dir persistente. Playwright não controla o login manual. A verificação e coleta posteriores usam channel="chrome". O helper é incorporado em base64 na imagem em modal/mercadolivre.py; qualquer alteração precisa atualizar ambas as cópias, ou substituir por empacotamento confiável no build. Não repetir erro de arquivo local inexistente no runtime. Restringir VNC ao ambiente privado e túnel autenticado; revisar isolamento e flags no-sandbox antes de produção. Não usar técnicas de evasão de controles.
Visualização: URL atual usa resize=scale; noVNC permite ajuste local/remoto conforme suporte do servidor. Redimensionamento remoto e maximização permanentes ainda precisam de teste em desktop e celular.

## 4. Contrato de login existente e futuro
Existente: GET /health público; POST /admin/login/start, GET /admin/login/status, POST /admin/login/finish protegidos por Bearer VITRINE_LOGIN_SECRET. Start cria/reutiliza Sandbox e devolve browser_url com token temporário; não armazenar URL no frontend, logs, Git ou banco. Finish sinaliza /tmp/vitrine-login-finished, aguarda encerramento e verifica perfil, grava .login-verified. Revisar commit/reload do Volume entre containers e confirmar encerramento limpo antes de confiar na persistência. A verificação atual baseada em URL sem login/entrar é insuficiente: confirmar acesso real ao painel autenticado, sem expor dados pessoais. Start atual remove marcador; separar abrir sessão existente de iniciar novo login. POST /sync usa VITRINE_MODAL_SYNC_SECRET e exige marcador.
Secrets Modal: vitrine-login-secret (VITRINE_LOGIN_SECRET); vitrine-ml-runtime-secrets (VITRINE_MODAL_SYNC_SECRET, VITRINE_ML_BRIDGE_SECRET, VITRINE_CATALOG_IMPORT_URL). Capturas confirmam existência e nomes, não valores. Import URL https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/vitrine-import.
Configurações planejadas: cartões Mercado Livre, Amazon, Shopee, estado não conectado/conectando/conectado/expirado/erro. Fazer login chama backend autenticado e abre URL recém-gerada em nova aba; Concluir login chama finish; Abrir central reutiliza perfil, sem invalidar sessão desnecessariamente; Sair encerra sessão no provedor quando possível e remove perfil local somente mediante confirmação; Mudar de conta encerra sessão anterior, limpa perfil exclusivo e inicia login novo. Fechar navegador sem sair é ação separada e preserva perfil. Não afirmar que apagar perfil revoga sessão no servidor. Não implementar logout por exclusão de Volume compartilhado. Bloquear coleta durante login, troca ou logout; lock por plataforma e conta. Não reutilizar perfil entre contas. Nunca coletar senhas, MFA ou cookies no frontend. Sessão pode expirar e exigir login manual. Backend deve usar secrets privados, autorização por usuário, proteção CSRF quando aplicável, respostas no-store, sem token em logs. Nenhum iframe público; nova aba é padrão, incorporação opcional somente após teste de segurança e clipboard móvel.

## 5. Pesquisa e extração já comprovadas
Fonte histórica docs/METODO-EXTRACAO-MERCADO-LIVRE-AFILIADOS.md e docs/INVESTIGACAO-PAINEL-AFILIADOS-E-SELLER.md. Referência comunitária https://github.com/sophismartai-sudo/ml-afiliados/blob/main/SKILL.md. Testes no contexto da Central autenticada retornaram HTTP 200. Host www.mercadolivre.com.br.
GET /affiliate-program/api/v2/stripe/user/tags: localizar tags com in_use true. POST /affiliate-program/api/hub/search?is_affiliate=true&device=desktop: corpo {"search":"","sort":"relevance","filters":[{"id":"best_seller","value":true}],"offset":0}. Resposta polycard_client_model.polycards e next_offset. Offsets 0,18,36,54 retornaram 18,14,18,18 cards, total 68; não presumir tamanho fixo nem catálogo integral. Deduplicar por ID, parar sem avanço. POST /affiliate-program/api/v2/stripe/user/links com {"url":"<URL produto>","tag":"<etiqueta ativa>"} retornou created true, short_url, origin_url. Redirecionamento e atribuição não validados.
Coletor atual modal/mercadolivre.py usa fetch no contexto autenticado, até 12 páginas, até 100 cards, tentativa de imagem em página individual, gera links sequencialmente. Revisar normalização de URL sem esquema, campos de preço, imagem e tratamento de falhas antes de sync. O código atual captura algumas falhas individualmente; corrigir para interromper em 401/403/429 e desafios, não mascarar bloqueios. Endpoints internos não são API oficial nem garantia de autorização de automação; verificar termos e permissões. Preferir APIs oficiais quando disponíveis em outras plataformas. Não contornar CAPTCHA, MFA ou bloqueios. Não exportar cookies. Não presumir que Playwright seja necessário ou dispensável na coleta até validar método permitido.

## 6. Supabase e contrato de catálogo
Projeto compartilhado jzchlrvxdaffnrgbvabv; não tocar no projeto vendedor. Migration supabase/migrations/20261201020000_vitrine_isolated_catalog.sql; tabelas vitrine_affiliate_products e vitrine_affiliate_sync_state; RPCs vitrine_claim_affiliate_sync e vitrine_release_affiliate_sync. Conferir schema antes de aplicar; deployment não comprovado. Edge Functions vitrine-import e vitrine-catalog. Importador valida segredo próprio, URLs HTTPS, 1–500 produtos, upsert marketplace/source_id; RLS leitura pública apenas ativos, escrita privada. Dados: marketplace, source_id, product_id, title, price, original_price, discount_label, commission_label, rating_label, sold_label, image_url, product_url, affiliate_url, timestamp de observação. Não inventar imagem ou preço; não publicar link inválido; preservar catálogo anterior em falha. Troca de conta exige política explícita para links antigos, não apagar outros marketplaces. Não expor service role. Validar lock distribuído e concorrência com sessão gráfica.

## 7. Roteiro replicável Amazon e Shopee
1. Verificar programa, conta, país, termos, APIs e ferramentas oficiais disponíveis; registrar fonte e data. Não presumir que restrições do Mercado Livre se aplicam a outros.
2. Identificar portal oficial e autenticar manualmente pelo titular. Se ambiente remoto não aceito, parar e avaliar método oficialmente aceito.
3. Criar app/sandbox/volume/secrets exclusivos por plataforma e conta, sem copiar sessão Mercado Livre. Reutilizar infraestrutura gráfica e contrato administrativo, não endpoints específicos.
4. Investigar mecanismos autorizados de catálogo e links; registrar método, schema, paginação, limites e evidências sanitizadas. Testar poucos produtos, validar URL final e atribuição por métodos permitidos.
5. Implementar adaptador normalizado para catálogo comum; validar erros, preços, imagens, deduplicação e limites. Não assumir que as APIs de Mercado Livre funcionam nas outras plataformas.
6. Testar persistência após fechamento/reabertura, expiração, logout, troca de conta, isolamento, celular e desktop.
7. Importar lote pequeno em recursos vitrine isolados; validar RLS, lock, cache, links e rollback; só então habilitar atualização sob demanda.
8. Documentar checkpoints com commit, deploy, teste, resultado e pendências. Não registrar tokens, URLs noVNC, cookies ou dados pessoais.

## 8. Critérios de aceite e ordem de trabalho
A. Login manual Mercado Livre: comprovado. B. Persistência e verificação real: pendente. C. Configurações administrativas com login/abrir/concluir/sair/mudar conta: planejado, não implementado. D. Coleta autorizada pequena e validação de links: pendente. E. Supabase isolado e importação: pendente. F. Catálogo público e TTL: pendente. G. Replicação Amazon/Shopee: pendente.
Não alterar sessão ativa, executar sync, apagar perfil ou publicar frontend administrativo antes de revisar autenticação existente. Este documento é a referência atual; documentos anteriores são histórico quando divergirem.


## CP-26 — Plataforma multiusuário e sessão persistente por conta
Requisito confirmado pelo titular em 2026-12-01: cada usuário autentica-se na própria plataforma com suas credenciais e vincula Mercado Livre, Amazon e Shopee uma vez, reutilizando a sessão enquanto válida. A aba de cada marketplace abre diretamente a central autenticada, sem exigir novo login manual a cada acesso. Configurações oferece conexão inicial, reconexão quando expirada, sair e mudar conta. Fechar navegador ou sair da nossa plataforma não deve apagar a conexão do marketplace. Não prometer sessão permanente: o provedor pode expirar ou revogar autenticação.
Arquitetura alvo: autenticação própria (avaliar Supabase Auth existente sem alterar projeto vendedor), identidade verificada no backend, vínculo por user_id autenticado + marketplace + identificador interno de conta; perfil/Volume e Sandbox isolados por vínculo, nunca usar user_id fornecido pelo cliente como autorização. RLS por proprietário para dados privados, catálogo público separado quando aplicável, links afiliados associados ao proprietário correto. Secrets operacionais exclusivamente no servidor. URL noVNC temporária emitida sob demanda após autorização; não armazenar token em banco ou frontend persistente. Reabrir Chrome oficial com perfil salvo, escala a zero após encerramento limpo e persistência verificada; não manter container ativo apenas para manter login. Lock por vínculo impede concorrência entre sessão gráfica e coleta; logout/troca de conta revoga acesso remoto e invalida vínculo, com confirmação e política explícita de links antigos. Testar dois usuários distintos, acesso cruzado negado, reinício do Sandbox, expiração, troca de conta, celular e custos. O perfil único atual não é multiusuário e não deve ser exposto a terceiros. Migração da sessão existente somente após identificar seu proprietário e validar persistência, sem apagar perfil atual. Implementação, deploy e testes pendentes; nenhuma alteração operacional nesta etapa.


## CP-27 — Finalizar na Página de Produtos antes de integrar ao Meu Vendedor (2026-12-01)
Decisão de continuidade: concentrar desenvolvimento e validação em warllemgil/Pagina-de-produtos, branch feat/modal-assisted-login. Não iniciar implementação no Meu Vendedor enquanto o módulo Mercado Livre não passar nos critérios de aceite. Preparar desde agora módulo independente, com componentes de interface reutilizáveis e contrato de backend versionado, sem dependência dos componentes internos do Meu Vendedor. Preferir serviço compartilhado Modal e recursos Supabase vitrine_* já definidos, sem duplicar infraestrutura nem utilizar tabelas comerciais mv_*; validar autorização entre aplicativos, emissor e identidade autenticada, isolamento por usuário e aplicação, RLS, origens permitidas e associação explícita de contas. E-mail igual não prova identidade. Não compartilhar perfil único atual nem links privados entre usuários. A estratégia de backend compartilhado é proposta sujeita a validação.
Ordem de execução:
1. Login manual Chrome oficial: comprovado na origem.
2. Próxima etapa imediata: verificar estado do sandbox atual, concluir login com encerramento limpo, confirmar commit/reload do Volume e acesso real ao painel após reinício sem novo login; preservar perfil existente. Não declarar persistência antes do teste.
3. Implementar identidade e autorização multiusuário, perfis exclusivos, locks, expiração e testes de acesso cruzado.
4. Configurações: Fazer login, Concluir login, Abrir central, Mudar de conta, Sair e estado da conexão. Fechar navegador não desvincula conta.
5. Aba Mercado Livre: Central de Afiliados autenticada incorporada, dimensionamento remoto, tela cheia, compartilhamento e clipboard desktop/celular; alternativa protegida em nova aba se incorporação não funcionar.
6. Validar coleta autorizada de produtos, preços, imagens, comissões e links; respeitar termos e limites, parar em bloqueios.
7. Validar importação e catálogo Supabase vitrine_*, separar dados públicos e privados, restaurar atualização sob demanda com TTL de 6 horas, cache e locks; não alterar recursos de outros projetos.
8. Modularizar, documentar contrato e instalação, executar testes de regressão, segurança, persistência, troca de conta, celular e custos. Registrar commits, deploys e evidências reais.
9. Somente após aceite e autorização, integrar em warllemedicao/Meu-Vendedor: Produtos > nova aba Mercado Livre; Conta e conexões > Lojas e Redes > substituir apenas conexão Mercado Livre antiga. Preservar Histórias integralmente, Shopee, Flow Produtos, vídeos, demais lojas/redes, autenticação e dados existentes. Respeitar AGENTS.md e leitura documental integral antes de código; não alterar dependências fora do escopo sem autorização.
Referência no destino: https://github.com/warllemedicao/Meu-Vendedor/blob/main/ARQUITETURA_MERCADO_LIVRE.md. Nesta etapa somente documentação; nenhuma alteração de código, banco, sessão, Modal ou deploy. Persistência, multiusuário, importação, atribuição e integração final permanecem pendentes.
