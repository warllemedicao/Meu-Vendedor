# ARQUITETURA_PRODUTOS_FLOW

**Projeto:** Meu Vendedor — módulo Produtos → Criar vídeos → Google Flow.  
**Data da especificação:** 25/11/2026.  
**Estado:** especificação aprovada para a integração; este documento não significa que o código foi implementado, testado ou publicado.

> **RESTRIÇÃO ABSOLUTA DE ESCOPO — HISTÓRIA FLOW:** NÃO modificar, mover, renomear, formatar, excluir, refatorar, atualizar dependências específicas ou publicar alterações em NENHUM arquivo, função, executor, componente, configuração, sessão Chrome, perfil, treinamento, workflow, bucket, tabela ou backup do **História Flow / HIST_FLOW**. O arquivo `arquitetura_historia_flow.md` é **somente referência de leitura**. Sua arquitetura orienta o desenho, mas **não autoriza alteração ou reutilização de sua sessão/infraestrutura privada**. O robô, os treinamentos A+B, os arquivos e o navegador de Histórias devem permanecer exatamente como estão. Se uma implementação exigir tocar qualquer recurso compartilhado com Histórias, PARAR e informar o impacto antes de prosseguir; não realizar alterações presumidas ou colaterais. Comparar o diff antes de cada commit e recusar mudanças em caminhos de Histórias. Não tocar em backups existentes.

## Objetivo

Integrar ao fluxo de **Produtos** o robô Google Flow de **Produtos/Redes** já treinado, com a mesma experiência de automação do História Flow, mas com **isolamento rigoroso** de todos os recursos de Histórias. O usuário aprova o roteiro de produto, seleciona Google Flow, inicia seu Chrome de Produtos **ocultamente**, revisa prompt e imagens, clica **Gerar produção** e é levado à próxima área do **mesmo produto**, onde acompanha uma miniatura 9:16. Ao terminar, **o MP4 deve retornar para essa exata área de Produtos**, substituir a miniatura de carregamento pelo vídeo concluído e permitir visualização e download. **Não enviar o resultado para Histórias, aba Redes, cena de História ou página diferente.**

## Sequência funcional aprovada

1. **Produtos:** o usuário entra na aba Produtos, escolhe o produto e segue o fluxo atual, sem alterações desnecessárias.
2. **Aprovação do roteiro:** o usuário confere e aprova o roteiro. Só depois avança para **Criar vídeos**.
3. **Gerar seu vídeo com IA:** manter as opções já existentes **Google Flow**, **YouTube Create** e **Dreamina**, seus botões/links normais e a organização geral da interface. **Preservar o ícone atual do Google Flow**, sem substituir ícones ou redesenhar os botões vizinhos.
4. **Seleção do Google Flow:** ao escolher Google Flow, mostrar logo abaixo um botão simples **Iniciar**. Não iniciar automaticamente ao apenas selecionar a opção.
5. **Iniciar:** abre/prepara **o mesmo navegador Google Flow de Produtos existente em Redes** por meio de sua integração atual, **de modo oculto**; não abrir viewer, iframe, nova janela ou aba visível ao usuário. Não criar um segundo robô nem uma segunda sessão independente; não usar o Chrome de Histórias.
6. **Aguardar aprovação:** com o Chrome de Produtos preparado, o usuário pode conferir, preencher/editar e aprovar o prompt e as imagens na própria etapa de criação. O início do navegador **não aciona Gerar nem consome créditos de geração**.
7. **Controles manuais condicionais:** apenas quando Google Flow estiver escolhido, ocultar na mesma etapa os controles desnecessários **Copiar prompt**, **Baixar prompt**, **Baixar foto do produto** e **Baixar foto do personagem**. Não excluir nem modificar os dados de origem. Para YouTube Create e Dreamina, preservar os controles, links e comportamentos existentes.
8. **Referências existentes:** usar o **prompt aprovado**, a **foto do produto** e a **foto do personagem** já presentes no fluxo de Produtos. Não exigir upload duplicado nem que o usuário copie ou baixe os arquivos manualmente. Preservar a correspondência e ordem entre cada imagem e seu papel no prompt; adaptar temporariamente formato/tamanho apenas se necessário para o executor, sem alterar as imagens originais.
9. **Gerar produção:** ao clicar no botão existente **Gerar produção**, verificar se o Chrome de Produtos está disponível, o prompt foi aprovado, as referências estão prontas e não há geração concorrente. Encaminhar **prompt + imagem do produto + imagem do personagem** diretamente às entradas/caixas esperadas pelo **robô treinado de Google Flow Produtos em Redes**; executar os treinamentos já validados de preenchimento, seleção/inclusão das referências, configurações e clique em Gerar. O clique de **Gerar produção** é a autorização explícita para uma geração, que pode consumir créditos. **Não mudar as rotinas treinadas**; se for necessária adaptação de integração, criar camada isolada no escopo de Produtos.
10. **Tela de espera do mesmo produto:** após o comando ser aceito, avançar automaticamente para a próxima área da criação **desse produto**, sem abrir a sessão do navegador. Mostrar uma **miniatura pequena vertical 9:16** com animação discreta e porcentagem central de carregamento; evitar painel extenso, slider, textos longos e elementos extras. Identificar como **estimativa** qualquer porcentagem que não venha de telemetria real. Não mostrar 100% antes da confirmação do MP4 recebido.
11. **Monitoramento e download:** usar a lógica já treinada no Produtos Flow para detectar **somente vídeo novo da geração corrente**, sem selecionar vídeos antigos nem clicar novamente em Gerar. Preservar, caso ainda vigente, a sequência de verificações aos **90s, 120s, 130s, 140s, 150s, 160s, 170s, 180s, 190s, 200s, 210s e 220s**; conferir o comportamento real antes de integração. Quando confirmado pronto, executar o treinamento existente de download **720p** e obter o MP4 pela transferência autenticada do robô de Produtos, sem redirecionar para História Flow.
12. **Entrega do vídeo em Produtos — obrigatório:** associar o resultado à **produção/produto/tarefa correta e ao usuário autenticado**. **A miniatura que estava carregando nessa mesma tela deve passar a exibir o MP4 final**; o usuário clica nela para assistir ou usa a ação **Baixar**. Não exibir o arquivo somente na aba Redes, não vincular o MP4 a uma cena de Histórias e não mudar de página inesperadamente. Validar formato MP4, integridade e origem antes de declarar sucesso. Definir o destino privado e a política de persistência de Produtos somente após verificar estruturas existentes; **não reutilizar o bucket `mv-story-clips` ou a tabela `mv_story_clips`**.
13. **Erro e recuperação manual:** em qualquer falha, parar o fluxo com mensagem objetiva (ex.: navegador indisponível, login necessário, prompt/imagens inválidos, falha do Flow, vídeo não encontrado, download/transferência incompleto). Mostrar **Encerrar** quando houver uma falha recuperável que requeira fechamento da sessão. Ao clicar, encerrar/confirmar o fechamento do **Chrome de Produtos**, preservando o login/perfil necessário. Só liberar nova produção após confirmar que a execução anterior não continuará. Orientar o usuário a **voltar à página anterior e clicar novamente em Gerar produção**, após reinicializar o navegador quando necessário. **Nunca repetir a geração automaticamente**, nunca clicar em Gerar novamente em resposta a timeout e nunca consumir novos créditos sem nova autorização.
14. **Outras ferramentas:** se o usuário selecionar YouTube Create ou Dreamina, manter fluxo e botões originais sem iniciar robô Google Flow.

## Arquitetura de integração e proteção

- **Frontend de Produtos:** localizar a etapa atual de aprovação de roteiro, o seletor **Gerar seu vídeo com IA**, o botão **Gerar produção** e a área seguinte que mostra a miniatura. Alterar exclusivamente o mínimo necessário para estados de Produtos (ex.: `idle`, `starting`, `ready`, `generating`, `downloading`, `completed`, `failed`, `closing_failed`), envio de referências, miniatura 9:16 e player MP4.
- **Robô/Chrome de Produtos em Redes:** reutilizar o componente e os endpoints já existentes, incluindo `src/components/auth/PrivateBrowserConnection.tsx`, função `private-browser` e executor próprio de Produtos, **apenas após verificar os contratos atuais**. Manter os controles de treinamento e a operação da aba Redes funcionando. Não clonar sessão, não misturar autenticação, não criar outro navegador desnecessário.
- **Backend/Modal de Produtos:** uma camada de orquestração de Produtos pode acionar as mesmas etapas treinadas, acompanhar geração, download e transferência, sem alterar seletores/tempos/treinos confirmados sem pedido específico.
- **Identidade da tarefa:** vincular cada geração a usuário autenticado, produto/produção e identificador único de execução; impedir retorno de MP4 para produto errado, colisões entre abas, tarefa duplicada e download de vídeo antigo. Reconciliar tarefa ativa após atualização da página quando houver estado persistente confiável.
- **Proteção de dados:** manter JWT, autorização do proprietário, Storage privado se houver persistência, limites de upload e transferência. Não registrar imagem, prompt completo, cookies, tokens ou URLs privadas em logs. O arquivo final é do usuário autorizado.
- **Sessão Chrome:** usar somente o Chrome de Produtos. Encerramento após sucesso e tratamento de falha devem preservar sessão/login Google e não interferir no Chrome de Histórias.
- **Progresso:** porcentagem baseada em estados confirmados da execução; interpolação temporal pode ser exibida apenas como **estimativa** e não deve indicar que o download/persistência ocorreu antes de confirmação.
- **Fora de escopo:** qualquer arquivo ou comportamento de **Histórias/HIST_FLOW**, seus executores, Edge Functions, componentes, cronogramas, tabelas, buckets, perfis, treinamentos, backups e publicações; reorganização geral da UI de Produtos; alteração de YouTube Create/Dreamina; refatoração ampla; geração de outro vídeo por engano.

## Falhas e ações visíveis

| Situação | Resposta esperada |
| --- | --- |
| Navegador não inicializa ou requer login | Informar erro; permitir recuperação/encerramento seguro do Chrome de Produtos |
| Prompt/imagens não estão prontos | Não acionar Gerar; manter conteúdo para correção |
| Falha na inclusão das referências ou configurações | Mostrar etapa/motivo seguro; não repetir clique Gerar |
| Flow não confirmou vídeo novo no limite | Informar timeout; não usar vídeo antigo nem gerar novamente |
| Download ou envio do MP4 falhou | Não declarar 100%; preservar evidências/arquivo recuperável conforme suporte existente, sem gerar outro vídeo |
| Falha terminal com Chrome ativo | Exibir **Encerrar**; confirmar parada no servidor antes de liberar novo **Gerar produção** |
| Sucesso | Substituir a miniatura de espera pelo **vídeo correto na própria aba Produtos**; disponibilizar **Visualizar** e **Baixar** |

## Critérios de aceite

1. Seleção Google Flow mantém ícone e opções vizinhas, mostrando botão **Iniciar** abaixo.
2. Iniciar prepara o Chrome existente de **Produtos/Redes** oculto, sem abrir viewer ou nova janela.
3. Usuário permanece responsável por revisar e aprovar prompt/referências; nenhuma geração no Iniciar.
4. No Google Flow, comandos manuais de cópia/download de prompt e fotos ficam ocultos; em YouTube Create e Dreamina permanecem.
5. **Gerar produção** reaproveita prompt, foto do produto e foto do personagem já carregados, sem upload manual, e aciona somente o treinamento existente de Produtos.
6. A tela seguinte do **produto atual** exibe miniatura pequena 9:16 com porcentagem estimada, sem declarar precisão inexistente.
7. Monitor seleciona exclusivamente o MP4 novo; download 720p e retorno autenticado comprovados; sem duplicar geração.
8. **O MP4 aparece no lugar da miniatura de carregamento na própria área de Produtos onde o usuário aguardava**, com opções de visualizar e baixar. Não fica restrito a Redes nem é enviado a Histórias.
9. Erros informam o problema e permitem **Encerrar**, retornar e usar **Gerar produção** novamente mediante nova decisão do usuário.
10. Regressão confirmada: **zero arquivos de História Flow alterados**; seus treinamentos, sessão, armazenamento e funcionalidades continuam intactos. O robô de Produtos em Redes também permanece operante.
11. Antes de implementar, seguir `AGENTS.md`: inventário e leitura documental completos, inspeção de código, backup/ponto de restauração quando aplicável, testes específicos, revisão do diff com escopo restrito e distinção entre implementação, CI, publicação e teste real.
12. **Não iniciar deploy, migração, alteração em Supabase/Modal/Cloudflare ou modificação de outros arquivos apenas por criar esta especificação.** Qualquer desenvolvimento posterior deve seguir autorização de escopo específica.

## Checklist obrigatório antes de qualquer alteração futura

- [ ] Ler `AGENTS.md`, `historico.md`, `CONTINUAR_AMANHA.md`, `arquitetura_historia_flow.md` (somente leitura) e toda documentação exigida pelo repositório.
- [ ] Identificar caminhos reais de Produtos e dependências compartilhadas; documentar o diff previsto antes de editar.
- [ ] Confirmar os treinamentos e a sessão de Produtos realmente em uso, sem assumir equivalência de endpoints com Histórias.
- [ ] Verificar integridade do backup e preservar referência de restauração.
- [ ] Restringir modificações a Produtos e à documentação autorizada; nenhum arquivo de Histórias deve aparecer no diff.
- [ ] Validar que vídeo retorna à tela que apresenta a miniatura em Produtos, não à aba Redes.
- [ ] Testar falhas sem disparar geração repetida; testar invariantes de autenticação e concorrência.
- [ ] Relatar separadamente alterações, testes, CI, deploy e teste real.

**Regra final:** a semelhança com `arquitetura_historia_flow.md` é **funcional e de experiência do usuário**, e jamais autorização para tocar no módulo História Flow. **Preservar Histórias integralmente é condição obrigatória da integração de Produtos.**

## Observação opcional do Chrome durante Acompanhar vídeo (25/11/2026)

- Pedido adicional aprovado: na etapa **Acompanhar vídeo** de **Produtos**, incluir **Exibir navegador** / **Ocultar navegador** para inspecionar em tempo real o **mesmo Chrome privado de Produtos/Redes**, inclusive se a geração falhar. A tela é exibida por `private-browser` com ação autenticada `view`, ticket temporário e `iframe` com `referrerPolicy="no-referrer"`.
- **Iniciar** continua preparando o navegador de modo oculto; somente o clique explícito em **Exibir navegador** solicita um ticket e abre o viewer. **Ocultar navegador** desmonta a visualização e **não** encerra o Chrome, não interfere no treinamento nem refaz geração. É possível exibir novamente pedindo outro ticket.
- Ao concluir com MP4 ou clicar **Encerrar**, retirar a visualização temporária; preservar o vídeo já recebido e o perfil/login conforme regras anteriores. Se o serviço de visualização falhar, mostrar erro próprio sem marcar a geração como falha nem disparar novo clique em Gerar.
- Alteração de frontend exclusivamente em `src/components/videos/ProductFlowProduction.tsx`. Nenhum arquivo, endpoint, executor ou sessão de **História Flow** pode ser modificado. Diferenciar código/CI/deploy de verificação real do viewer pelo responsável.
