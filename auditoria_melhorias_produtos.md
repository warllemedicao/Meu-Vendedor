# Auditoria e melhorias — Produtos Shopee / Produtos Flow

**Data:** 10/12/2026  
**Finalidade:** documento exclusivamente consultivo para orientar correções por partes. Não é autorização para implementar, publicar, migrar ou modificar treinamentos.  
**Base auditada:** main, árvore 12a9581bc3e5c026dcd5904cb936e0fdeb3b1537.  
**Estado:** auditoria estática parcial; logs Modal, executor efetivamente publicado, API Shopee ao vivo e geração real ainda não validados.

## 1. Prioridade imediata — recuperar o robô Flow

- [ ] Identificar a causa real das falhas intermitentes ao iniciar o navegador e gerar.
- [ ] Confirmar conta Modal, app, versão implantada, perfil Chrome, endpoint e branch efetivamente utilizados por Produtos/Redes.
- [ ] Consultar logs da inicialização, prontidão, preparação de imagens, clique, geração, download e encerramento; correlacionar por tarefa.
- [ ] Reproduzir falha e aplicar a menor correção possível, preferencialmente no Modal se a evidência confirmar essa origem. Não presumir que o problema esteja exclusivamente no Modal.
- [ ] Validar inicialização fria, sessão existente, intervalo entre Iniciar e Gerar, geração real, download e retorno à própria produção, encerramento e nova execução.
- [ ] Preservar treinamentos, perfil/login e fluxo funcional; não repetir automaticamente o clique Gerar ou consumir créditos sem nova autorização.

### Experiência obrigatória

A intenção é operar sem visualizar o navegador: iniciar ocultamente, confirmar prontidão, aprovar prompt/referências, gerar, acompanhar e receber o MP4 na aba Produtos. O visualizador permanece temporariamente como ferramenta de diagnóstico, sob comando explícito do usuário; abrir/fechar a visualização não deve iniciar, encerrar ou interromper a geração. Não tornar o viewer requisito operacional. Sua eventual remoção será decidida após estabilização.

### Evidências estáticas

Em `src/components/videos/ProductFlowProduction.tsx`: após start, uma única consulta status exige running=true; verifyEditor realiza até seis consultas ready com intervalos de 2 s (10 s de espera programada, além do tempo das requisições); revalida editor antes de stage; stage agrega prompt, imagens, configuração e geração; confirmação generationStarted obrigatória; monitoramento e transferência MP4 coordenados no frontend; falha em uma consulta de monitoramento ou transferência pode levar ao estado failed; falha de stop após sucesso é ignorada. Eventos de diagnóstico mostram até 20 códigos. Limites de 12.000 caracteres, 3.300.000 caracteres de referências codificadas, e download 720p. Hipóteses a testar: cold start, sessão expirada, prontidão falsa, falhas de rede/timeout, upload, seletor/configuração, confirmação perdida e download. Não são causas comprovadas do incidente.

### Melhorias condicionadas à evidência

Confirmação progressiva de prontidão real do Chrome/login/editor; recuperação de conexão e download sem repetir geração; distinguir erro transitório de terminal; estados claros e correlação por job; persistência e reconciliação de tarefa no backend se necessário, para não perder a produção ao navegar/recarregar. Preservar vídeo recuperado mesmo se encerramento falhar. Mudanças estruturais apenas se necessárias; iniciar com ajustes mínimos.

## 2. Localização e isolamento do Produtos Flow

Na main não existe pasta exclusiva `produtos_flow` nem subpasta Flow em `src/app/produtos/`. A rota contém page.tsx. Existem `executors/google-flow/`, `executors/historia_flow/`, `publi_flow/`, `worker/flow-executor.ts`, `worker/flow-session.ts`, `worker/google-flow.ts`, `src/components/videos/ProductFlowProduction.tsx` e `ARQUITETURA_PRODUTOS_FLOW.MD`. Não presumir que executors/google-flow seja o robô privado efetivamente utilizado: o componente chama a Edge Function private-browser.

O workflow `.github/workflows/deploy-private-browser-modal.yml` é manual e condiciona execução à branch feat/navegador-proprio-chromium, com deploy de browser-service/modal_app.py. A árvore consultada dessa branch (b7c123082959c686dc9d004e4193e66debff329b) contém supabase/functions/private-browser/index.ts e workflows relacionados, mas não apresentou browser-service nem produtos_flow. Investigar divergência entre workflow, fontes e versão implantada antes de publicar. Não criar pasta, mover arquivos ou trocar conta Modal nesta etapa. Avaliar isolamento em pasta própria depois de localizar o executor real.

## 3. Gerador comercial — etapa posterior

- [ ] Auditar o caminho efetivo de geração e aprovação do roteiro até o prompt Flow.
- [ ] Substituir orientações vagas por estratégia comercial e ações concretas compatíveis com o produto.
- [ ] Criar biblioteca de formatos: experimentação de roupas, problema/solução, unboxing, cinematográfico, UGC e POV/demonstração.
- [ ] Criar biblioteca de ganchos: curiosidade, identificação, descoberta, desejo, demonstração, presente, oportunidade, praticidade e detalhe visual. Evitar frases fixas repetidas, alegações não confirmadas e depoimentos fictícios.
- [ ] Selecionar atuação e movimentos por categoria: roupas (caimento, caminhada, giro, ajuste da manga), calçados (passos/perfil), ferramentas (uso correto), eletrônicos (controles confirmados), cozinha (uso cotidiano), perfumes (frasco/embalagem), bolsas (alça/compartimentos).
- [ ] Definir expressão, intenção, ação física, enquadramento, movimento de câmera, iluminação e fala PT-BR natural. Preservar identidade e referências. Em oito segundos, usar poucos movimentos coerentes e fala compatível com duração.
- [ ] Revisar e aprovar automaticamente qualidade comercial, fidelidade, duração, coerência e alegações; entregar roteiro editável, sem mensagens intermediárias desnecessárias.
- [ ] Validar com produtos de categorias diferentes e comparar resultados reais.

Evidências: campaign-content/_shared/content.ts solicita details, benefits, speech, caption, hashtags, promptPt/promptEn, cerca de duas palavras por segundo, CTA e fidelidade; não exige estrutura específica de gancho, formato ou direção de atuação detalhada. campaign-generator-prompts.ts utiliza instruções genéricas como câmera fluida e gestos naturais e repete continuidade/roteiro. ProductCampaign.tsx permite aprovação/edição. Arquivos adicionais: src/lib/product-campaign.ts, src/lib/campaign-ai.ts, src/components/videos/ProductCampaign.tsx.

Arquitetura proposta (não implementada): analista de produto, estrategista comercial, copywriter, diretor comercial, engenheiro de prompt, auditor e regras Flow; bibliotecas de ganchos, formatos, movimentos, expressões, enquadramentos e CTA. Agrupar em poucas chamadas IA (proposta: criação e revisão), sem excesso de regras. Avaliar pasta exclusiva somente após identificar dependências e preservar outros geradores.

Exemplo de oito segundos, roupa masculina: 0–2s caminhada em direção à câmera, 2–6s ajuste da manga e detalhe do caimento, 6–8s expressão natural e convite. Fala ilustrativa: “Olha o caimento desse conjunto! Dá pra montar um visual completo sem complicação. Confere aí!” Validar duração real; não afirmar material, desconto ou benefícios não confirmados. Referências metodológicas a consultar: TikTok Creative Center/Creative Codes e guia de prompts de vídeo Google Flow/Veo; não tratar exemplos como evidência de conversão.

## 4. Catálogo Shopee — etapa posterior

- [ ] Medir quantidade real por consulta, página, duplicados, hasNextPage, produtos exibidos e erros.
- [ ] Revisar sincronização limitada a três páginas de vinte (máximo teórico 60 antes de deduplicação).
- [ ] Revisar consulta de navegação em páginas de vinte e pré-carregamento controlado.
- [ ] Corrigir tratamento de pesquisa por palavra: erro interno provider_system_error leva a consulta sem keyword e filtragem local; fallback desativa carregamento automático.
- [ ] Revisar filtros, categorias, ordenação, diversidade e retentativas respeitando limites e regras da API.
- [ ] Corrigir apresentação de Top 10 (atualmente até dez dos resultados carregados) e tendências (sem histórico temporal).
- [ ] Avaliar histórico de preços/vendas somente quando permitido pela API; não persistir dados contra licenças.

Arquivos: supabase/functions/marketplace/_shared/shopee.ts e src/components/marketplace/ProductCatalog.tsx. A consulta interativa não está limitada globalmente a 60: esse teto pertence à rotina de sincronização fetchShopeeProducts. Ainda não comprovado qual caminho explica a quantidade observada na interface.

## 5. Inteligência comercial — futuro

- [ ] Avaliar ranking de oportunidades com demanda/vendas, comissão, potencial de demonstração, preço e avaliação.
- [ ] Pesos iniciais ilustrativos (não calibrados): 30%, 25%, 20%, 15%, 10%, respectivamente.
- [ ] Aprender com retenção, visualizações, cliques e conversões disponíveis legitimamente; validar resultados antes de atribuir eficácia.

## 6. Ordem e limites

1. Robô Flow: correção mínima, funcionamento oculto e teste real.
2. Motor criativo comercial.
3. Catálogo Shopee.
4. Inteligência de oportunidades.
5. Aprendizado por resultados.

Preservar História Flow, Publicações Flow, Mercado Livre, demais geradores, autenticação, sessões, secrets e integrações existentes. Não executar deploy ou alteração funcional por causa deste documento. Cada etapa será autorizada separadamente. Registrar evidência, correção, testes, publicação e teste real como estados distintos. Nenhuma credencial deve ser registrada.

## 7. Estado de validação

Auditoria estática dos arquivos indicados concluída parcialmente. Sem alteração funcional, sem logs reais Modal, sem teste real de geração, sem validação de API ao vivo, sem confirmação do executor implantado. Este documento consolida propostas; não declara implementação.
