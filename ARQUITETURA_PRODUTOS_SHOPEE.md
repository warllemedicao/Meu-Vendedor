# Arquitetura de Produtos — Shopee

**Data:** 14/12/2026  
**Estado:** arquitetura aprovada como direção de trabalho; implementação, testes de conexão, migração e publicação pendentes.  
**Escopo:** exclusivamente catálogo oficial Shopee em Produtos do Meu Vendedor.

## 1. Contexto e incidente

O catálogo complementar `public.mv_shopee_feed_items` chegou a 1.413 MB e aproximadamente 523.419 registros (estimativa PostgreSQL, não contagem exata de produtos únicos). O banco apresentou modo somente leitura, falhas de autenticação e timeout. O cron `mv-shopee-affiliate-feed` (job 4) foi desativado. Após reiniciar o projeto, a conexão PostgreSQL 17 foi recuperada; foi exportado um backup customizado com pg_dump 17, de aproximadamente 388 MiB, validado por leitura integral via pg_restore --file=/dev/null e enviado pelo responsável ao Google Drive proelite.gil5@gmail.com. A equivalência SHA-256 da cópia remota e a restauração integral ainda devem ser verificadas.

A tabela foi esvaziada com TRUNCATE RESTRICT. Resultado observado: banco 45 MB, tabela 56 kB, zero registros. Não restaurar o catálogo integral no Supabase. O login final não foi testado após a limpeza.

## 2. Arquitetura-alvo

```mermaid
flowchart TD
 A[Meu Vendedor / Cloudflare atual] --> B[Backend autenticado]
 B --> S[Supabase: Auth, conexões, links e estado]
 B --> T[Turso: catálogo SQL pesquisável]
 B --> P[API oficial Shopee: ofertas e links]
 J[Sincronizador FULL / DELTA] --> P
 J --> R[Cloudflare R2 privado: feeds e arquivos brutos]
 J --> T
 J --> S
 T --> D[Backups verificáveis]
 R --> D
 D --> G[Google Drive Proelite: cópia externa]
```

| Serviço | Responsabilidade | Não utilizar para |
|---|---|---|
| Supabase existente | Auth, usuários, permissões, credenciais Shopee, produtos selecionados, links, metadados pequenos de sincronização | Cópia integral dos feeds, descrições em massa, imagens em massa |
| Turso | Produtos normalizados, identidade loja/item/conexão, categorias, texto pesquisável, preços de referência, fotos URL, atributos e proveniência | Arquivos binários grandes, credenciais de usuário |
| Cloudflare R2 em conta separada | Objetos privados com feeds brutos/comprimidos, manifestos e backups operacionais | Consultar todo catálogo a cada pesquisa |
| Google Drive Proelite | Backup externo de emergência e cópias periódicas verificadas quando houver autorização | Banco operacional, consultas por produto |
| Cloudflare atual | Hospedagem do app, preservada | Migração desnecessária da hospedagem |

O Turso é a fonte operacional do catálogo complementar. A API oficial é a referência para ofertas atuais, vendas, comissão e emissão de links. R2 é armazenamento, não motor SQL. Uma falha do catálogo deve resultar em indisponibilidade localizada da Shopee, nunca impedir login ou afetar outras ferramentas. Nenhum serviço externo deve ser exigido no caminho crítico de autenticação.

## 3. Infraestrutura e configuração

Repositório: `warllemedicao/Meu-Vendedor`. Supabase: `jzchlrvxdaffnrgbvabv`. Bucket R2 privado: `meu-vendedor-shopee`, classe Standard, conta separada da hospedagem atual.

Secrets cadastrados pelo responsável (existência/autenticação ainda a validar, nunca imprimir valores):

- SHOPEE_R2_ACCOUNT_ID
- SHOPEE_R2_BUCKET_NAME
- SHOPEE_R2_ENDPOINT
- SHOPEE_R2_ACCESS_KEY_ID
- SHOPEE_R2_SECRET_ACCESS_KEY
- SHOPEE_TURSO_DATABASE_URL
- SHOPEE_TURSO_AUTH_TOKEN

Usar exclusivamente no backend, com escopo mínimo, TLS, logs sanitizados e rotação de credenciais. Não criar novo usuário Supabase para acessar Turso/R2. Google Drive não é dependência operacional; manter o OAuth existente do editor intacto. Se automatizar backup externo, usar autorização própria para essa finalidade sem substituir a conexão de vídeos. O backup manual existente não prova autorização OAuth.

## 4. Organização dos dados

Modelo lógico proposto (nomes definitivos conforme código e testes):

- products: connection_id, shop_id, item_id; título, descrição, preços de referência, atributos, URLs, data e origem. Identidade composta, sem confundir lojas ou contas.
- feed_memberships: connection_id, reference_id, shop_id, item_id, datafeed_id, feed_day; preservar participação em múltiplos feeds e semântica DELETE por origem.
- product_categories e product_photos: relações indexadas, ordem e proveniência das fotos; sem armazenar JPEGs no SQL.
- search: índice de texto (FTS se suportado e validado no serviço escolhido), normalização de acentos e consultas parametrizadas.
- sync_state: geração publicada, cursor, idempotência e falhas; manter uma autoridade para o avanço de cursor e não duplicar estados sem necessidade.

Índices para identidade composta, categorias, filtros de fotos e consultas ordenadas. Evitar duplicar grandes JSONs e descrições entre referências; preservar conteúdo específico da origem quando necessário. Valores monetários exatos, IDs sem perda de precisão. Não confundir quantidade de memberships com produtos únicos.

Estrutura sugerida de chaves R2 (prefixos virtuais, criados automaticamente por gravação):
```text
shopee/<connection_id>/full/<generation>/<reference_id>/<page>.json.gz
shopee/<connection_id>/delta/<feed_day>/<reference_id>/<page>.json.gz
shopee/<connection_id>/manifests/<generation>.json
shopee/backups/<date>/<backup-file>
```
Sem acesso público. O manifesto registra tamanho, hash, versão de schema, contagens e cursores. Dados brutos só são necessários para processamento, auditoria e recuperação; não para abrir cada card.

## 5. Fluxo de sincronização

```mermaid
sequenceDiagram
 participant J as Worker Shopee
 participant A as API Shopee
 participant R as R2
 participant T as Turso
 participant S as Estado de sincronização
 J->>S: Obter lease e cursor
 J->>A: Buscar página autorizada
 J->>R: Gravar objeto e validar integridade
 J->>T: Aplicar lote idempotente
 J->>S: Confirmar cursor após persistência
 Note over J,T: Repetir com limites e backoff
 J->>T: Publicar geração FULL validada
```

FULL: obter catálogo por páginas respeitando contrato real, registrar dados brutos, normalizar e aplicar em lotes limitados. Preparar nova geração sem expor catálogo incompleto; validar contagens/manifesto e alternar geração ativa de forma segura. Não manter gerações completas duplicadas se não houver espaço; dimensionar antes. Retirar geração antiga somente após publicação e recuperação verificáveis.

DELTA: aplicar NEW/UPDATE/DELETE idempotentemente, preservar campos omitidos em atualização parcial, respeitar ordem e versão do feed e excluir apenas a participação correspondente até não haver outras origens válidas. Persistir cursor apenas após R2 e Turso confirmarem; se houver interrupção entre serviços, repetir o lote com idempotência. Não alegar transação distribuída. Reconciliar estado antigo do Supabase com a tabela esvaziada: não continuar cursor antigo como se os dados estivessem presentes.

Usar lease por conexão, exclusão mútua, limites de tempo e tamanho, backoff, respeito a rate limits e observabilidade. A sincronização não deve ser acionada pelo login. Preservar cron desativado durante migração e ativar somente após validação completa. Não espalhar flags ou bloqueios temporários; usar uma política permanente de capacidade e estado de sincronização clara.

## 6. Fluxo de consulta e interface

```mermaid
sequenceDiagram
 participant U as Produtos
 participant B as Backend
 participant A as API Shopee
 participant T as Turso
 U->>B: Categoria / pesquisa / filtros / cursor
 B->>A: Ofertas atuais ordenadas
 B->>T: Enriquecimento por IDs em lote e busca complementar indexada
 B-->>U: Lote progressivo de produtos elegíveis
 U->>B: Ver produto / galeria
 B->>T: Detalhes por loja e item
 B-->>U: Fotos, descrição, atributos e dados disponíveis
```

- Página visual de até 100 produtos; carregar progressivamente (primeiro lote pequeno, por exemplo 20–24) e imagens lazy-load. Não confundir paginação da interface com limite de cada endpoint Shopee; validar limites reais e reunir várias páginas quando necessário.
- Deduplicar por identidade canônica; preservar cursor, contexto, ordenação decrescente por vendas e desempate estável. Não afirmar ordenação global se só houver ordenação de uma amostra; não usar vendas inventadas. Limitar número de chamadas por interação e indicar fim real, falha ou resultados parciais.
- Preservar TOP_PERFORMING inicial, LANDING_CATEGORY + matchId dos atalhos, busca por nome, filtros, comissões, links oficiais e card/popup existente. Não substituir ofertas atuais por dados antigos sem regra de precedência e data de atualização.
- Modo padrão: produtos com pelo menos duas imagens distintas; manter opção de somente uma foto. Completar páginas progressivamente conforme elegibilidade e disponibilidade, sem travar em três páginas sem novos itens e sem varredura ilimitada.
- Preservar preços original/promocional/faixa, variações, atributos, descrições, fotos adicionais, fonte e disponibilidade quando fornecidos pela API. Não inventar campos ausentes. Buscar galeria somente quando necessário; não baixar todas as imagens dos 100 cards.
- Preservar conta demonstrativa, isolamento, restrições de emissão de links e autorização por titular/conexão. Nunca aceitar connection_id fornecido pelo cliente sem validação.
- Se Turso ou R2 falhar, mostrar mensagem localizada e usar ofertas oficiais quando viável; não iniciar FULL como fallback, não repopular Supabase e não bloquear autenticação.

## 7. Pontos de integração existentes

Ler e adaptar as dependências reais antes de modificar:
- supabase/functions/marketplace/index.ts (ofertas, pesquisa e descoberta complementar).
- supabase/functions/product-gallery/index.ts e módulos de feed/service/feed-content (enriquecimento e sincronização).
- RPCs e migrations que referenciam mv_shopee_feed_items, incluindo descoberta por categoria, busca textual, bulk FULL/DELTA e review access.
- ProductCatalog.tsx e seus contratos atuais, preservando outros marketplaces.
- testes shopee-affiliate-feed.test.mjs, shopee-catalog-discovery.test.mjs, shopee-review.test.mjs e demais testes afetados.

Referências: analise_shopee.md, GALERIA_DE_PRODUTO.md, auditoria_melhorias_produtos.md, ARQUITETURA.md, SUPABASE.md, AGENTS.md. Verificar código implantado e branch antes de alteração. Não remover a estrutura antiga nem suas RPCs até identificar consumidores e validar substituições; nunca voltar a inserir o catálogo completo nela.

## 8. Migração do backup

1. Validar acesso de leitura/escrita a Turso e R2 com objeto/registro de teste isolado e removê-lo após validação; registrar apenas resultado sanitizado.
2. Localizar backup original no Codespace ou cópia autorizada do Drive. Confirmar SHA-256, tamanho e testar restauração em PostgreSQL 17 temporário isolado, nunca no Supabase de produção. O dump é parcial e pode exigir dependências de schema; se necessário extrair somente dados em ambiente controlado.
3. Medir amostra representativa, contagem exata por conexão e referência, tamanho SQL com índices e custo de operações. Verificar capacidade para importação e futura sincronização antes de prosseguir.
4. Importar por lotes idempotentes, com transformação validada e sem expor credenciais. Registrar rejeições, contagens e hashes por lote.
5. Comparar dados de origem/destino, identidades, memberships, fotos, atributos, preços e consultas. Atualizar com FULL/DELTA oficiais para eliminar obsolescência. Não declarar dados atuais apenas porque foram restaurados.
6. Manter backup anterior intacto. Se não estiver acessível, avaliar reconstrução pela API oficial; não afirmar importação concluída sem evidências.

## 9. Capacidade e custos

Franquias discutidas: Supabase Free 500 MB de banco; Turso Free 5 GB e R2 Standard 10 GB-mês. Conferir valores vigentes e cotas de leitura/escrita, número de bancos, operações, egress e faturamento nas páginas oficiais antes de ativar. Não assumir custo zero nem contornar limites de provedores com contas adicionais. A conta R2 separada tem finalidade de isolamento operacional.

| Serviço | Alerta proposto | Limite operacional inicial proposto |
|---|---:|---:|
| Supabase | 250 MB | 300 MB |
| Turso | 3 GB | 4 GB |
| R2 | 7 GB | 8 GB |

Limites sujeitos a dimensionamento e medição real; reservar espaço para índices, migração, gerações e processamento. Medir linhas lidas/escritas e operações mensais, não apenas bytes. Antes de iniciar um lote, verificar margem de segurança e projeção de crescimento; em risco, suspender apenas sincronização Shopee com motivo explícito. Não excluir backup válido ou catálogo ativo automaticamente para acomodar lote novo. Definir retenção/expiração de objetos brutos e gerações antigas com política documentada e sem comprometer recuperação. Nenhuma contratação ou cobrança adicional sem autorização.

## 10. Critérios de validação e publicação

- Conexões reais Turso/R2; verificação de objeto privado e acesso por escopo.
- Testes unitários de normalização, identidade, duplicações, FULL/DELTA, DELETE, atualização parcial, cursor, retomada, falhas de rede e limites.
- Comparação de amostra e contagens do catálogo migrado; testes de pesquisa por nome e todas as categorias, dois modos de fotos, preços/variações e galeria.
- Validar paginação de até 100 elegíveis, ordem por vendas no conjunto consultado, ausência de repetição entre páginas e carregamento progressivo.
- Medir p50/p95, chamadas, bytes e consumo de cotas. Metas iniciais: primeiros cards em até 1 s, pesquisa/troca de categoria e metadados de galeria em até 2 s em condições representativas; medir também cache frio e rede real, não apresentar metas como garantias.
- Demonstrar que falha/timeout Turso, R2 ou Shopee não impede login, Histórias, Mercado Livre, vídeos e publicações. Não gerar vídeos, acionar robôs nem consumir créditos para validar catálogo.
- Confirmar tabela antiga vazia, espaço do Supabase estável e cron ainda desativado antes de publicar. Executar testes de regressão e revisão de segurança.
- Publicar somente após validação; registrar commit/PR, versões implantadas, evidências e limitações. Testar login no novo ambiente e catálogo real antes de reativar cron. Monitorar a primeira sincronização e crescimento.
- Rollback: manter sincronização desativada e preservar Turso/R2/backup; se necessário retornar código seguro que consulte ofertas oficiais sem inserir feeds no Supabase. Não restaurar versão que repopule a tabela de 1,4 GB.

## 11. Estado e limites do escopo

Concluídos: diagnóstico, pausa do cron, exportação original, leitura do backup, envio manual ao Drive, limpeza do banco, definição da arquitetura e cadastro dos sete Secrets informado pelo responsável. Pendentes: validar cópia remota, testar Secrets, dimensionar e implementar migração, adaptar leitores/escritores, testes reais, publicação, login e reativação.

Não alterar Histórias, Modal, geradores de vídeo, Mercado Livre, editor de vídeos, Publicações, OAuth existente, usuários ou projeto financeiro. Não criar novo usuário Proelite como requisito de armazenamento. Não modificar permissões globais nem publicar credenciais. Este documento é uma especificação, não evidência de implementação.
