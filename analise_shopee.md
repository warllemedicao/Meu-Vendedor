# Análise da API oficial de afiliados Shopee

**Data dos testes:** 12/12/2026 — Brasil
**Projeto:** Meu Vendedor — Produtos / Shopee
**Estado:** histórico da investigação nas seções 1–16 e registro da implementação na seção 17.

## 1. Objetivo e restrições

Enriquecer o popup de produtos do Meu Vendedor com imagens adicionais, descrição, especificações, variações, preços, avaliações, vídeos e demais informações comerciais que a API oficial disponibilizar. Prioridade: recuperar a galeria do anúncio e identificar os limites reais da API, sem presumir que o menu do Explorer representa todo o esquema.

Usar as credenciais existentes da API de afiliados; nunca registrar AppId/Secret ou assinaturas de autenticação neste documento. Não usar API privada, scraping como solução de produção, extensões ou novos serviços Modal. Não modificar Mercado Livre, Histórias, Flow ou autenticação. Não publicar alterações antes de validar a hipótese com consultas reais.

## 2. Ambiente e ferramentas

- Explorer V2: https://open-api.affiliate.shopee.com.br/explorer/v2 — formulário visual, consultas predefinidas, seleção de campos, cópia de GraphQL/cURL/resposta.
- Explorer V1: https://open-api.affiliate.shopee.com.br/explorer — GraphiQL editável, permite introspecção e aliases. Preencher credenciais localmente, clicar `set`, executar com Ctrl+Enter.
- O Changelog fornecido pelo usuário registra a substituição do GraphiQL pelo formulário visual em 15/01/2025 (v2.0.0); v2.0.1 introduziu indicadores de depreciação; v2.0.2 validação de parâmetros; v2.0.3 alterou rótulo required/guaranteed; v2.0.4, 05/03/2025, acrescentou compartilhamento, idiomas, restauração da sessão e Changelog. Não é um histórico das operações do servidor.
- O navegador conectado permite ler a página, mas não executar cliques nesta sessão. GraphiQL virtualiza a resposta: a leitura pode mostrar apenas parte; copiar resposta integral quando necessário.

## 3. Evidências: consultas individuais autenticadas

### 3.1 Gloss labial

`itemId=22994656838`, `shopId=1347491961`, loja AMOR SHANG MEI LTDA.

Consulta `productOfferV2` com todos os campos: HTTP 200, 12/12/2026 10:16:51 UTC. Request ID `333552ab626d1b6aa50ed1b58ea0b300:000000fbe9d65fc5:0000000000000000`.

- Nome: Mel Lip Oil Essence Gloss Transparente Hidratante Glaze Com Chaveiro Pode Ser Pendurado No Saco.
- Preço R$15,66; desconto 48%; 343 vendas; avaliação 4,9.
- Comissão 11% (5% vendedor + 6% Shopee); valor retornado 1,7226.
- Uma imagem: https://cf.shopee.com.br/file/sg-11134201-821g8-mgk8xh9ddqfj95
- Link: https://shopee.com.br/product/1347491961/22994656838
- Link afiliado: [link de afiliado reservado]

`shopOfferV2(shopId:1347491961)` retornou HTTP 200 às 10:37:18 UTC; comissão 11%, avaliação 4,9, `bannerInfo:null`, `remainingBudget:0` (ilimitado segundo descrição do Explorer), `sellerCommCoveRatio:"0.0000"`. Imagem da loja, não do produto: `br-11134216-7r98o-m15zyjdcycsu39`. Link da loja: https://shopee.com.br/shop/1347491961. Banner não pode ser tratado como galeria do anúncio.

### 3.2 Progressiva Valyente — alvo principal atual

`itemId=22999359742`, `shopId=1755491323`, loja Yara Beauty.

Página comercial aberta pelo usuário: https://shopee.com.br/product/1755491323/22999359742

| Informação | Página comercial observada | productOfferV2 |
|---|---|---|
| Nome | Progressiva Valyente 5D - Seu Segredo para Fios Impecáveis | Progressiva Valyente Liss Única 300ml Alisamento Profissional - Com Óleos Especiais! |
| Preço | R$27,80 | R$27,80 |
| Preço original | R$79,90 | Não retornado |
| Desconto | 65% | 65% |
| Vendas | 100 mil+ exibidos | 642 |
| Avaliação | 5,0 | 4,8 |
| Avaliações | 3,7 mil exibidas | Não retornadas |
| Favoritos | 1,4 mil | Não retornados |
| Variações | 300ml / 1000ml | Não retornadas |
| Marca | Kerafyto | Não retornada |
| Estoque | Disponível | Não retornado |
| Envio | Goianira, Goiás | Não retornado |
| Imagens | 5 miniaturas distintas observadas | 1 URL |
| Comissão | Não exibida | 26% (20% vendedor + 6% Shopee), R$7,228 |

Consulta autenticada HTTP 200, 10:44:00 UTC; Request ID `333552ab626d7c7ea0b59e0c05d26d00:000000dbb0edacb0:0000000000000000`. Link afiliado [link de afiliado reservado]. Categorias API `[100630,100659,100871]`.

IDs de imagens observados na galeria comercial (links CDN abaixo reconstruídos, downloads ainda não validados nesta sessão):

- https://cf.shopee.com.br/file/br-11134207-7r98o-lyi6jz4fqtn9bf
- https://cf.shopee.com.br/file/br-11134207-7r98o-lyi6jz4fl7dhc4
- https://cf.shopee.com.br/file/br-11134207-7r98o-lyi6jz4fmlxxe1
- https://cf.shopee.com.br/file/br-11134207-7r98o-lyi6jz4fo0idc1
- https://cf.shopee.com.br/file/br-11134207-7r98o-lyi6jz4fpf2t35

Imagem da API: https://cf.shopee.com.br/file/br-11134207-81zu3-ml3koykkbxtud6 (diferente da capa comercial).

A página comercial mostra descrição gerada por IA, avaliações de compradores e de produtos similares, fotos e vídeos de avaliações. Não confundir mídia de compradores, mídia de similares e galeria do vendedor. O URL continha `display_model_id=179725399694`, `rModelId=179725399694`, `vItemId=58258170040`, `vModelId=199620253692`, `vShopId=1665239494`. São pistas para investigar agrupamento/variações; significado e relação exata ainda não confirmados. Diferenças de vendas, título e nota não demonstram sozinhas a causa. Não misturar IDs de anúncios distintos.

## 4. Catálogos de produtos: evidência oficial

`listItemFeeds` sem filtro retornou HTTP 200 às 10:18:21 UTC (Request ID `333552ab626d20cb0d8925080b5a4d00:000000fd946e8889:0000000000000000`). Quatro feeds, todos de 11/12/2026:

| Nome | Modo | Registros | datafeedId |
|---|---|---:|---|
| Shopee Brasil - 2022 | FULL | 10.000 | `428535457031659520_FULL_2026-12-11` |
| Shopee Oficial BR - 2022 | FULL | 100.000 | `428536169534861312_FULL_2026-12-11` |
| Shopee Brasil - 2022 | DELTA | 19.765 | `428535457031659520_DELTA_2026-12-11` |
| Shopee Oficial BR - 2022 | DELTA | 173.644 | `428536169534861312_DELTA_2026-12-11` |

Campos de metadados: `datafeedId`, `referenceId`, `datafeedName`, `description` (vazio nesta resposta), `totalCount`, `date`, `feedMode`.

**Divergência comprovada da documentação:** o Explorer exemplifica data `YYYYMMDD`, mas o servidor retorna `YYYY-MM-DD`, inclusive no identificador. O identificador real com hífens funcionou em `getItemFeedData`. A suspeita de que o filtro do Meu Vendedor rejeita esse formato precisa ser confirmada no código atual antes de atribuir definitivamente a causa da falha. Usar ID opaco exatamente como retornado, sem reconstruí-lo.

`getItemFeedData(datafeedId,offset,limit)` retorna `rows { columns updateType }` e `pageInfo { offset limit totalCount hasMore }`. `columns` é string JSON; interpretar com JSON.parse. Offset inicial 0, limite documentado máximo 500, testar efetivo. DELTA pode conter NEW/UPDATE/DELETE; nos FULL observados updateType=null. Não somar DELTA e FULL como total de produtos únicos.

### 4.1 Amostras reais FULL

| Feed | Registros examinados | Uma URL | Duas URLs distintas | Mais de duas |
|---|---:|---:|---:|---:|
| Shopee Brasil | 100 | 6 | 94 | 0 |
| Shopee Oficial BR | 100 | 22 | 78 | 0 |
| Total | 200 | 28 | 172 | 0 |

As contagens são de URLs distintas, não de arquivos visualmente validados. Amostras não aleatórias e não representam necessariamente todo o catálogo. Nem gloss nem progressiva foram localizados nessas páginas (a progressiva ainda não foi procurada sistematicamente).

Campos observados no primeiro feed (16): `description`, `discount_percentage`, `global_category1`, `global_category2`, `global_catid1`, `global_catid2`, `global_item_attributes`, `image_link`, `image_link_3`, `item_rating`, `itemid`, `price`, `product_link`, `product_short link`, `sale_price`, `title`.

Campos observados no segundo feed (24): `cb_option`, `condition`, `description`, `discount_percentage`, `global_category1`, `global_category2`, `global_category3`, `global_catid1`, `global_catid2`, `global_catid3`, `image_link`, `image_link_3`, `item_rating`, `itemid`, `like`, `model_ids`, `model_names`, `price`, `product_link`, `product_short link`, `sale_price`, `shop_name`, `shop_rating`, `title`.

`model_ids` e `model_names` podem ser listas separadas por `|`; nomes contêm vírgulas. Exemplo: sandália item 20097976828, 24 variações de cor/tamanho. Validar correspondência e comprimento das listas. `global_item_attributes` é JSON serializado com attr_id, attr_val_id, formatted_value, status. Não interpretar dados faltantes como ausência real do atributo.

Exemplo calça de brim item 58256117313, loja 1753398912, preço 111,90, promoção 56,00, desconto 50%, nota 4,94, descrição com composição e tamanhos. URLs distintas:
- https://cf.shopee.com.br/file/br-11134207-820lc-mlcxia1jwq9z6d
- https://cf.shopee.com.br/file/br-11134207-820li-mlcxia1nw07927

## 5. Introspecção GraphQL: resultados confirmados

A introspecção funciona no Explorer V1. Foram listadas 12 operações Query, 8 não descontinuadas e 4 descontinuadas. Não descontinuada significa presente no esquema, não garantia de permissão ou execução bem-sucedida.

| Query | Depreciação | Teste real |
|---|---|---|
| brandOffer | Sim | Pendente |
| shopOfferV2 | Não | HTTP 200 |
| shopeeOffer | Sim | Pendente |
| shopeeOfferV2 | Não | Pendente |
| productOffer | Sim | Pendente |
| productOfferV2 | Não | HTTP 200 |
| conversionReport | Não | Não necessário consultar pedidos pessoais para mapear esquema |
| validatedReport | Não | Idem |
| checkAffiliateId | Sim | Pendente, baixa relevância |
| partnerOrderReport | Não | Descoberta fora do menu V2; esquema pendente |
| listItemFeeds | Não | HTTP 200 |
| getItemFeedData | Não | FULL confirmado; DELTA pendente |

### 5.1 Tipos listados pelo servidor

AttributionType, Banner, BannerInfo, BatchShortLinkInput, BatchShortLinkItem, BatchShortLinkResult, Boolean, BrandOffer, BrandOfferConnection, BrandOfferOrder, BuyerType, CampaignType, CategoryType, ConversionReport, ConversionReportConnection, ConversionReportOrder, ConversionReportOrderItem, ConversionStatus, DeltaDataUpdateType, Detail, DeviceType, DisplayItemStatus, DisplayOrderStatus, ExtInfo, FeedMode, Float, FraudStatus, ID, Int, Int64, ItemFeed, ItemFeedDataConnection, ItemFeedDataRow, ItemFeedListConnection, ItemFeedPageInfo, Mutation, Offer, OfferStatus, OfferType, OfferUpdate, PageInfo, PartnerOrder, PartnerOrderReportConnection, PartnerReportOrderItem, ProductOffer, ProductOfferConnection, ProductOfferConnectionV2, ProductOfferOrder, ProductOfferV2, ProductType, Query, RateUnit, Result, SearchNextPageInfo, ShopOfferConnectionV2, ShopOfferV2, ShopType, ShopeeOffer, ShopeeOfferConnection, ShopeeOfferConnectionV2, ShopeeOfferOrder, ShopeeOfferType, ShopeeOfferV2, ShortLinkInput, ShortLinkResult, String, ValidatedReport, ValidatedReportConnection, ValidatedReportOrder, ValidatedReportOrderItem, __Directive, __DirectiveLocation, __EnumValue, __Field, __InputValue, __Schema, __Type, __TypeKind.

Não há tipo explícito ProductImage, ProductVideo, ProductReview, ProductDetail ou ProductVariation nessa lista. Isso não exclui dados em campos JSON, feeds ou campos escalares.

### 5.2 Campos confirmados por introspecção

- `Detail`: catName, commissionRate, appExistRate, appNewRate, webExistRate, webNewRate — detalhes de comissão por categoria, não descrição de produto.
- `ExtInfo`: clickId, videoId, userType — todos String. Hipótese de atribuição de conversão; vínculo com relatórios ainda precisa ser confirmado. videoId não é URL de vídeo nem prova de acesso a mídia comercial.
- `OfferUpdate`: originalOfferStatus, updateOfferStatus, updateTime.
- `Offer` (interface): commissionRate, appExistRate, appNewRate, webExistRate, webNewRate, imageUrl.
- `ProductOffer` V1 (19 campos): commissionRate, appExistRate, appNewRate, webExistRate, webNewRate, commission, price, sales, imageUrl, productName, offerStatus, shopName, shopId, itemLink, shopLink, isBrandProduct, periodEndTime, periodStartTime, offerUpdates.
- `ProductOfferV2` (25 campos): itemId, commissionRate, appExistRate, appNewRate, webExistRate, webNewRate, commission, price, sales, imageUrl, productName, shopName, productLink, offerLink, periodEndTime, periodStartTime, priceMin, priceMax, productCatIds, ratingStar, priceDiscountRate, shopId, shopType, sellerCommissionRate, shopeeCommissionRate.
- Todos os campos das duas estruturas de produto estavam marcados como não descontinuados, embora a operação V1 esteja descontinuada. Nenhuma delas expõe uma galeria adicional declarada.

## 6. Consulta histórica de introspecção (parcialmente executada; retomada atual na seção 10)

No Explorer V1, substituir o editor pelo código abaixo, executar e copiar a resposta JSON completa. Esta foi a última consulta proposta ao usuário antes de solicitar este documento.

```graphql
{
  consultas: __type(name: "Query") {
    fields(includeDeprecated: true) {
      name
      type { name kind ofType { name kind ofType { name kind } } }
      args { name defaultValue type { name kind ofType { name kind ofType { name kind } } } }
    }
  }
  campanhaV2: __type(name: "ShopeeOfferV2") { fields(includeDeprecated: true) { name } }
  campanhaV1: __type(name: "ShopeeOffer") { fields(includeDeprecated: true) { name } }
  marca: __type(name: "BrandOffer") { fields(includeDeprecated: true) { name } }
  conversao: __type(name: "ConversionReport") { fields(includeDeprecated: true) { name } }
  itemConversao: __type(name: "ConversionReportOrderItem") { fields(includeDeprecated: true) { name } }
  itemParceiro: __type(name: "PartnerReportOrderItem") { fields(includeDeprecated: true) { name } }
  resultado: __type(name: "Result") { fields(includeDeprecated: true) { name } }
  mutacoes: __type(name: "Mutation") { fields(includeDeprecated: true) { name isDeprecated } }
}
```

Se a resposta for extensa, dividir em blocos. Para cada campo candidato, solicitar `description`, tipo completo, argumentos e `deprecationReason`. Se o nome do campo for extInfo, confirmar o tipo e o encadeamento até a operação raiz.

## 7. Plano de testes restantes (ordem recomendada)

### T01 — concluir mapa do esquema
- [ ] Executar consulta da seção 6. Registrar operações de Mutation sem executar mutações desnecessárias.
- [ ] Introspectar os tipos de conexão e seus campos, especialmente `ProductOfferConnection`, `ShopeeOfferConnectionV2`, `ItemFeedDataConnection`, `PartnerOrder`, `PartnerOrderReportConnection`, `ValidatedReport`, `ValidatedReportOrder`, `ValidatedReportOrderItem`, `ConversionReportOrder`, `Banner`, `BannerInfo` e `SearchNextPageInfo`.
- [ ] Localizar referências a `ExtInfo`, `Detail`, `Result` e demais tipos candidatos; distinguir marketing, atribuição, pedidos e dados de catálogo.
- [ ] Confirmar descrições e argumentos antes de construir consultas reais. Não coletar dados pessoais de compradores sem necessidade.

Consulta auxiliar para inspeção de qualquer tipo (alterar a variável local no painel Query Variables):

```graphql
query InspecionarTipo($nome: String!) {
  __type(name: $nome) {
    name kind description
    fields(includeDeprecated: true) {
      name description isDeprecated deprecationReason
      type { name kind ofType { name kind ofType { name kind ofType { name kind } } } }
      args { name description defaultValue type { name kind ofType { name kind } } }
    }
    enumValues(includeDeprecated: true) { name description isDeprecated }
  }
}
```

Variáveis: `{"nome":"PartnerOrder"}`. Repetir para os tipos relevantes.

### T02 — ProductOffer V1 e campanhas
- [x] Consultar argumentos de `productOffer` e testar quatro IDs: todos retornaram erro 10010. Operação desativada; não repetir.
- [ ] Testar `shopeeOfferV2` com campos confirmados por introspecção, procurando coleções, bannerInfo e links de mídia. Não confundir banners de campanha com fotos do produto.
- [ ] Testar `brandOffer` e `shopeeOffer` somente se o esquema mostrar utilidade; registrar eventual erro de depreciação/permissão.
- [ ] Verificar `shopOfferV2` em outra loja que possua banners, se necessário, sem atribuí-los a produtos.

### T03 — confirmar identidade e agrupamento do anúncio
- [x] Consultar V2 para os dois pares de IDs e virtual sem loja; títulos, IDs, links e capas distintos confirmados. Preços/comissões do virtual não comparados nesta rodada. Não assumir que são o mesmo anúncio.
- [ ] Consultar por keyword `Progressiva Valyente` e por loja `1755491323`, usando filtros documentados, para identificar anúncios/volumes relacionados. Conferir IDs e imagens de cada anúncio.
- [ ] Comparar identificadores de modelos do feed com os parâmetros de modelo da página, caso encontrados.

Consulta de comparação pronta (somente leitura):

```graphql
{
  principal: productOfferV2(itemId: 22999359742, shopId: 1755491323) {
    nodes { itemId shopId productName shopName imageUrl price priceMin priceMax sales ratingStar commissionRate productLink offerLink }
  }
  referencia: productOfferV2(itemId: 58258170040, shopId: 1665239494) {
    nodes { itemId shopId productName shopName imageUrl price priceMin priceMax sales ratingStar commissionRate productLink offerLink }
  }
}
```

### T04 — catálogos DELTA e paginação
- [ ] Atualizar `listItemFeeds` e usar os IDs retornados na data do teste; não fixar IDs antigos em produção.
- [x] Consultar os dois feeds DELTA com amostra inicial de 100, registrando campos, updateType, imagens, descrição, atributos e variações. Não usar linhas DELETE para enriquecer produtos.
- [ ] Testar limites 5, 100 e 500 e offset subsequente; conferir tamanho realmente retornado, totalCount, hasMore e ausência de lacunas/duplicações. Não supor que limite solicitado é o efetivo.
- [x] Investigar filtros de item/loja: não existem no esquema consultado; planejar ingestão paginada.

```graphql
{
  listItemFeeds { feeds { datafeedId referenceId datafeedName description totalCount date feedMode } }
}
```

```graphql
query LerFeed($id: String!, $offset: Int, $limit: Int) {
  getItemFeedData(datafeedId: $id, offset: $offset, limit: $limit) {
    rows { columns updateType }
    pageInfo { offset limit totalCount hasMore }
  }
}
```

Variáveis de exemplo histórico: `{"id":"428535457031659520_DELTA_2026-12-11","offset":0,"limit":100}`. Substituir pelo ID vigente.

### T05 — localizar os dois produtos exatos nos feeds
- [ ] Percorrer FULL e DELTA autorizados, respeitando quotas e paginação, sem despejar centenas de milhares de linhas na conversa.
- [ ] Comparar `itemid` como string e extrair shopId de `product_link` validado; chave composta shopId:itemId. Registrar feed, offset e data da ocorrência.
- [ ] Para cada alvo, registrar todos os campos retornados, URLs únicas e relação com a capa V2. Se não encontrado, declarar ausência no conjunto efetivamente percorrido, não na Shopee inteira.
- [ ] Inspecionar se outros campos de mídia aparecem além de `image_link` e `image_link_3` em amostras maiores. Não inventar URLs por numeração de arquivos.
- [ ] Validar HTTP, MIME, dimensões e hash dos arquivos de imagem; deduplicar por URL e conteúdo. Verificar que não são banners ou imagens de outros vendedores. Testar carregamento no popup real.

### T06 — esclarecer vídeos, avaliações e outros dados
- [ ] Confirmar origem e semântica de ExtInfo.videoId por introspecção; se pertencer a relatórios, não tratá-lo como vídeo comercial.
- [ ] Verificar documentação oficial de afiliados sobre mídia, reviews, detalhes, feeds e permissões adicionais. Separar API de vendedores (que pode exigir autorização do lojista) da API de afiliados. Não supor acesso a endpoints de vendedores com credenciais de afiliado.
- [ ] Verificar se dados de estoque, frete, preço por variação, número de avaliações, marca e vídeos são efetivamente expostos. Classificar cada campo como confirmado, ausente do esquema consultado, não autorizado ou não testado.
- [ ] Se não existir galeria completa na API autorizada, registrar a limitação e não prometer recuperar todas as fotos por essa via.

## 8. Integração Meu Vendedor — contexto técnico e auditoria necessária

Repositório `warllemedicao/Meu-Vendedor`; Supabase projeto `jzchlrvxdaffnrgbvabv`; Edge Function `product-gallery`; arquivo `supabase/functions/product-gallery/affiliate-feed.ts`. Contexto de trabalho anterior: PR70, merge `09cc8ff75ab8431c2192f7623b880f80a5d13111`, função v131; estes dados precisam ser reverificados no repositório/ambiente antes de nova alteração. Testes anteriores do gloss mostraram listingUrls=0, feedUrls=0, validatedFiles=1, stored=1. A leitura anterior era limitada em tempo/páginas, portanto um resultado negativo não demonstrava ausência no catálogo inteiro.

- [ ] Conferir regex/validação de datas e IDs; testar IDs com hífens reais e formatos documentados. Não reconstruir identificador.
- [ ] Conferir limite de tempo, paginação, limite de cache/índice e seleção de feeds; 110 mil registros FULL exigiriam pelo menos 220 páginas se 500 forem efetivamente retornados. Não fazer varredura integral a cada popup.
- [ ] Avaliar sincronização inicial FULL e atualização DELTA com persistência, checkpoints de paginação internos, isolamento de usuário, deduplicação e tratamento de exclusões; arquitetura a aprovar antes de implementar.
- [ ] Preservar comissões e links da productOfferV2; enriquecer campos exclusivamente a partir de correspondência exata; registrar fonte e data. Não substituir preço atual por feed antigo sem regra de atualização.
- [ ] Logs sem segredos: feed selecionado, offset, quantidade, hasMore, alvo encontrado, URLs candidatas/validadas, motivo de falha.
- [ ] Testes unitários com resposta real anonimizada, tipos string/número, datas, JSON inválido, paginação, DELTA, URLs duplicadas, anúncios de lojas diferentes, ausência de campos, quotas e erros HTTP.
- [ ] Teste real autenticado dos dois produtos; comparar armazenamento e popup. Garantir ausência de regressão em Shopee e outras áreas. Publicar somente após aprovação e validação.

## 9. Critérios de conclusão

1. Mapa completo do esquema acessível e das operações relevantes efetivamente testadas.
2. Evidência real por campo desejado, com origem, parâmetros, resposta, limitações e identificação correta do produto.
3. Busca sistemática dos alvos nos feeds disponíveis, com cobertura documentada.
4. Imagens verificadas por conteúdo e carregamento no popup; distinção entre duas imagens do feed e galeria completa.
5. Conclusão explícita sobre vídeos, avaliações, estoque, variações e dados indisponíveis, sem confundir hipótese com resultado.
6. Correção de integração validada e publicada apenas em etapa posterior autorizada.

**Estado atual:** substituído pela atualização consolidada da seção 10.

## 10. Atualização da investigação — 12/12/2026

**Prioridade definida pelo usuário:** localizar mais imagens do mesmo produto pela API oficial de afiliados. Vídeos, avaliações, comissões e outros dados ficam em segundo plano. Nenhuma alteração no aplicativo ou na produção foi feita nesta etapa.

### 10.1 Esquema e operações descartadas

A introspecção confirmou 12 consultas, 8 não descontinuadas e 4 descontinuadas. `ProductOfferV2` e `ProductOffer` possuem somente `imageUrl` como campo de imagem. `Offer` também possui `imageUrl`; `Detail` contém taxas de comissão por categoria, `OfferUpdate` contém estados e horário, `ExtInfo` contém `clickId`, `videoId`, `userType` (sem vínculo com mídia comercial comprovado). `ConversionReportOrderItem` contém uma `imageUrl` por item de pedido, e `PartnerReportOrderItem` não possui campo de imagem. `ShopeeOfferV2` possui imagem de campanha, não uma galeria de anúncio. Não há operação dedicada de galeria no esquema acessível.

A operação antiga `productOffer(productId: ...)` foi testada com garrafa, podador, kit escolar e progressiva. Todas retornaram código 10010: `offerV1 API has already deprecated, please use offerV2 API`. Não repetir esse teste. A existência de um tipo no esquema não implica funcionamento do resolver.

A introspecção de `FeedMode` retornou apenas FULL e DELTA. `ItemFeed` contém datafeedId, referenceId, datafeedName, description, totalCount, date, feedMode. `ItemFeedListConnection` contém feeds; `ItemFeedDataConnection` contém rows e pageInfo; `ItemFeedDataRow` contém columns e updateType. `getItemFeedData` aceita apenas datafeedId (String!), offset (Int, padrão 0) e limit (Int, padrão 500). Não há filtro de item/loja, seleção de colunas internas nem modo de galeria. Evidência: resposta de introspecção enviada em `Texto colado(8).txt` e respostas copiadas no chat.

### 10.2 DELTA — resultados verificados novamente no JSON original

Arquivo `Texto colado(7).txt`, parse do JSON externo e de cada `rows[].columns`. Duas páginas, offset 0, limit efetivo 100, hasMore=true. Contagem de URLs distintas, não de hashes de imagens.

| Feed | Linhas | 1 URL | 2 URLs | 3+ URLs | NEW | UPDATE | DELETE |
|---|---:|---:|---:|---:|---:|---:|---:|
| Brasil DELTA | 100 | 5 | 95 | 0 | 44 | 0 | 56 |
| Oficial DELTA | 100 | 12 | 88 | 0 | 39 | 1 | 60 |
| Total DELTA | 200 | 17 | 183 | 0 | 83 | 1 | 116 |

Os únicos campos de imagem nas duas amostras DELTA são `image_link` e `image_link_3`. Somando as amostras FULL anteriores (94 e 78 registros com duas URLs), são 400 registros observados, 355 com duas URLs (88,75%), 45 com uma e nenhum com três ou mais. São registros, não necessariamente 400 anúncios únicos, e não representam a cobertura do catálogo. Os 116 DELETE não devem ser usados como ofertas ativas nem para enriquecer galerias atuais. O DELTA deve ser aplicado em ordem de atualização sobre a base FULL, respeitando o significado de cada evento e a identidade do feed.

### 10.3 Cruzamento real V2 + DELTA

Os três anúncios NEW abaixo foram localizados no arquivo original. A resposta V2 retornou exatamente a mesma URL de `image_link` em todos eles.

| shopId:itemId | Produto | ID de image_link / imageUrl V2 | ID de image_link_3 | URLs únicas |
|---|---|---|---|---:|
| 283185672:15896461609 | Garrafa infantil | sg-11134201-23020-klg0q6ra2onvfa | sg-11134201-23020-yagrg9ua2onv0e | 2 |
| 1177369665:18999199634 | Podador | br-11134207-81z1k-mg3oup9c6io016 | br-11134207-81z1k-mg3opqbpmzus94 | 2 |
| 436723291:8280577177 | Kit escolar | br-11134207-820la-mw5uyv7at81t99 | br-11134207-820m3-mw5vv4zs1ds10c | 2 |

Prefixo CDN de todas: `https://cf.shopee.com.br/file/`. Nenhuma terceira URL nesses testes; downloads e hashes desses três pares ainda não verificados.

### 10.4 Progressiva — registros original e virtual confirmados

| Campo | Original | Virtual |
|---|---|---|
| itemId | 22999359742 | 58258170040 |
| shopId | 1755491323 | 1665239494 |
| Nome | Progressiva Valyente Liss Única 300ml Alisamento Profissional - Com Óleos Especiais! | Progressiva Valyente 5D - Seu Segredo para Fios Impecáveis |
| imageUrl | https://cf.shopee.com.br/file/br-11134207-81zu3-ml3koykkbxtud6 | https://cf.shopee.com.br/file/br-11134207-7r98o-lyi6jz4fqtn9bf |
| productLink | https://shopee.com.br/product/1755491323/22999359742 | https://shopee.com.br/product/1665239494/58258170040 |

A consulta virtual sem shopId retornou o mesmo registro virtual. A capa virtual coincide com a primeira imagem da galeria comercial observada. Isso confirma a existência de dois registros consultáveis associados à URL observada, mas não prova equivalência integral, nem autoriza unir fotos de lojas/itens distintos. A V2 ainda retorna só uma imagem por registro. Nenhum dos dois pares apareceu nas amostras DELTA analisadas; a busca integral permanece pendente.

### 10.5 É possível obter mais de duas imagens por produto?

**Resposta atual: possibilidade em aberto, não comprovada.** A API oficial demonstrou fornecer duas URLs por registro em muitos casos. Não existe evidência de uma operação de galeria completa, nem de um terceiro campo de imagem nas 400 linhas amostradas. Também não existe comprovação de um limite global rígido de duas imagens por anúncio.

Hipóteses restantes, em ordem de utilidade:

1. Registros fora das amostras podem conter outros campos de imagem no JSON `columns`, que é opaco ao esquema GraphQL.
2. Um mesmo par shopId:itemId pode aparecer em mais de um feed FULL autorizado com conjuntos diferentes de imagens contemporâneas.
3. A capa V2 pode diferir das duas imagens do feed em outros anúncios; nos três testados isso não ocorreu.
4. FULL e DELTA podem apresentar imagens diferentes do mesmo par; isso pode refletir substituição de fotos ao longo do tempo, não uma galeria maior atual. Validar vigência; não acumular imagens removidas.
5. Registros original/virtual podem ajudar a identificar o anúncio correto, mas não contam como mais imagens do mesmo anúncio sem vínculo explícito e validação da galeria.

Se nenhuma hipótese resultar em três arquivos distintos, atuais e corretamente associados ao mesmo anúncio, a conclusão prática será oferecer as imagens disponíveis (uma ou duas), sem prometer galeria completa. Não inventar URLs, não recorrer a API privada ou scraping. A API de vendedores é outro produto, com autorização própria; não se presume acesso com credenciais de afiliado.

### 10.6 Próximo teste prioritário — diagnóstico integral automatizado

Os totais históricos de 11/12/2026 são 10.000 + 100.000 FULL e 19.765 + 173.644 DELTA, total 303.409 registros. Com páginas efetivas de 500, são 608 consultas de dados (20 + 200 + 40 + 348), sem contar listagem, retries ou V2. Não executar centenas de chamadas manuais; verificar quotas, limites efetivos e permissões antes da execução.

- [ ] Criar diagnóstico temporário isolado, autorizado, com credenciais existentes do próprio usuário; sem segredos em logs, sem alterar produção ou criar Modal/extensões. Ainda não implementado.
- [ ] Atualizar listItemFeeds, usar IDs exatos retornados; confirmar paginação de 5/100/500, offsets, contagens, hasMore e tratamento de erros/retries com limites.
- [ ] Ingerir FULL em índice persistente e aplicar DELTA conforme data e semântica; registrar cobertura por feed e evitar repetir varredura a cada popup.
- [ ] Analisar todos os campos internos de mídia, incluindo listas e estruturas aninhadas; registrar distribuição de URLs distintas por registro e por par shopId:itemId, origem e data.
- [ ] Localizar os pares exatos do gloss, progressiva original e virtual; cruzar feeds e V2 de uma amostra de anúncios ativos, com prioridade aos candidatos de 3+ URLs.
- [ ] Validar HTTP, MIME, dimensões, hash e pertinência de cada imagem. Distinguir fotos atuais de fotos históricas, duplicatas e registros DELETE. Não misturar vendedores.
- [ ] Gerar relatório com cobertura real, contagens de 0/1/2/3+ arquivos válidos, exemplos verificáveis, falhas, limites e conclusão explícita sobre a existência de 3+ imagens do mesmo anúncio.
- [ ] Investigar separadamente por que Meu Vendedor apresenta só uma foto quando o feed oferece duas; validar em popup real antes de publicar qualquer correção.

**Critério decisivo:** pelo menos um anúncio ativo com o mesmo shopId:itemId, três ou mais imagens distintas efetivamente retornadas pela API oficial, arquivos validados e evidência de que pertencem à galeria atual. Até aqui esse critério não foi atingido. O mapa do esquema relevante para imagens está concluído; não repetir introspecção geral. Retomar pelo diagnóstico integral acima.

## 11. Auditoria do código atual e escopo de evolução — 12/12/2026

### 11.1 Defeito confirmado no leitor de feeds

Leitura direta do GitHub, branch padrão, arquivo `supabase/functions/product-gallery/affiliate-feed.ts` (https://github.com/warllemedicao/Meu-Vendedor/blob/main/supabase/functions/product-gallery/affiliate-feed.ts).

O filtro atual exige `^\d+_FULL_\d{8}$` para datafeedId e `^\d{8}$` para date. A resposta autenticada de listItemFeeds forneceu `428535457031659520_FULL_2026-12-11` e date `2026-12-11`. Ambos são rejeitados pelo filtro atual. Isso comprova incompatibilidade do código com o formato observado, e explica a possibilidade de índice vazio e ausência de imagens extras; ainda falta confirmar causalidade no ambiente de produção após correção. O código também consulta apenas FULL, impõe orçamento de 11 segundos por rodada, 8 passes, limite de 32.000 itens indexados e cache em memória de 15 minutos. A capacidade é inferior aos 110.000 registros FULL observados. Não é adequado depender da varredura integral no momento de abrir o popup.

### 11.2 Inventário do conteúdo comercial e evolução esperada

| Conteúdo | productOfferV2 | Feeds observados | Evolução planejada |
|---|---|---|---|
| Capa | imageUrl | image_link | Preservar a capa da V2 e sua origem |
| Foto adicional | Não | image_link_3 | Exibir quando válida e distinta |
| 3+ fotos atuais do mesmo anúncio | Não demonstrado | Não demonstrado | Somente se comprovado no diagnóstico |
| Descrição do vendedor | Não | description | Exibir texto original; fornecer contexto à IA |
| Atributos técnicos | Não | global_item_attributes (quando presente) | Interpretar JSON interno e apresentar valores disponíveis; não inventar nomes de atributos |
| Variações | Não | model_ids e model_names em amostra do feed Oficial | Apresentar nomes e IDs se a correspondência for válida; não inferir estoque, preços ou fotos de cada variante |
| Categorias | productCatIds | global_category1/2/3 e global_catid1/2/3, conforme feed | Enriquecer com nomes |
| Preço | price, priceMin, priceMax, priceDiscountRate | price, sale_price, discount_percentage | Manter V2 para oferta atual; preço original e promocional explicitamente separados no feed, não confundir faixa min/max com preço antes/depois |
| Avaliação média | ratingStar | item_rating | Preservar a avaliação da fonte atual |
| Vendas, comissão e link afiliado | sales, commission, commissionRate, offerLink etc. | Vendas e comissão não observadas; product_short link presente | Preservar integração V2 e link existente |
| Marca, material, dimensões, garantia e conteúdo da embalagem | Sem campos dedicados para esses detalhes | Podem constar na descrição ou atributos | Mostrar somente quando realmente informados; descrição pode conter erros ou contradições |
| Estoque por variante, frete individual, comentários, vídeos e galeria completa | Não encontrados | Não encontrados nas amostras | Não prometer; investigar apenas fontes oficiais autorizadas se necessário |

Resultado esperado após implementação: uma ou duas imagens em muitos anúncios, descrições e atributos mais ricos onde houver correspondência de feed, nomes de variações quando presentes. Não há garantia de cobertura universal. A amostra de 400 registros inclui DELETE e não é estimativa confiável de cobertura dos produtos ativos. URLs distintas não equivalem necessariamente a imagens distintas por conteúdo.

### 11.3 Decisão do usuário: investigar primeiro, implementar depois

O usuário solicitou concluir a investigação e registrar as alterações necessárias antes de alterar o Meu Vendedor. Nenhuma alteração de código, deploy, migration ou configuração de produção foi realizada nesta etapa. A auditoria acima foi somente leitura.

É possível concluir a investigação de dados fora do aplicativo: cliente diagnóstico local/isolado, com autenticação oficial usando as credenciais do próprio usuário em ambiente seguro (sem pedir segredo no chat), exportação de resultados sanitizados e análise offline. Se for indispensável usar os segredos já cifrados no Supabase, uma função temporária isolada exigirá autorização específica e autenticação/isolamento; não substituir a função produtiva. O conector disponível não oferece execução direta de Edge Function autenticada; a varredura integral não foi executada. Não afirmar conclusão da investigação antes dessa evidência.

### 11.4 Pendências de investigação antes de implementação

- Atualizar listItemFeeds, verificar limites de requisição e paginação efetiva; ler os feeds autorizados integralmente em ambiente isolado, com retomada e cobertura por catálogo.
- Inventariar campos e taxa de preenchimento (descrição, atributos, variantes, categorias, imagens) por feed e por anúncio ativo; identificar colisões e divergências.
- Cruzar por shopId:itemId, respeitar DELTA e DELETE, não juntar registros virtuais/originais sem relação comprovada; testar candidatos de 3+ URLs com V2 e validar conteúdo e atualidade das imagens.
- Localizar gloss e progressiva (original e virtual), além dos três anúncios NEW usados nos testes; comparar com a página comercial apenas para validação manual, sem scraping.
- Produzir conclusão explícita sobre quantidade de imagens e cobertura real dos demais campos; se não houver 3+ comprovadas, declarar o limite observado e não prometer a galeria completa.

### 11.5 Mudanças propostas para fase posterior (não executadas)

1. Corrigir filtro de datas e IDs, usar identificador retornado pela API sem reconstrução; testes com formatos reais com hífens e compacto.
2. Substituir busca limitada em memória por índice persistente e sincronização FULL/DELTA, com paginação, limites, retomada e segregação por conexão quando necessária; não varrer catálogo a cada popup.
3. Enriquecer o modelo de produto por correspondência exata, preservando V2 para comissão, vendas, preço atual e link afiliado. Registrar origem, data e ausência de campos.
4. Exibir galeria deduplicada, descrição, especificações e variações disponíveis no popup, sem inventar informações. Usar carregamento sob demanda de imagens e fallback para capa.
5. Fornecer descrição e atributos confirmados ao gerador de conteúdo de Produtos, sem alterar motores de Histórias, Mercado Livre ou integrações não relacionadas. Definir mudanças de UI e geração somente depois do relatório final.
6. Validar testes unitários, integração autenticada, carregamento real do popup, conteúdo enviado à IA e ausência de regressões; publicar somente após conclusão da investigação e autorização.

**Estado:** falha de formato confirmada em código; enriquecimento de conteúdo demonstrado em amostras; varredura integral e conclusão de 3+ imagens pendentes. Próxima ação é o diagnóstico isolado, não a publicação de correção.

## 12. Diagnóstico independente — ferramenta preparada e teste offline executado

Criado `diagnostico_shopee.py`, cliente Python 3.9+ sem dependências externas, com assinatura SHA256 conforme implementação existente em `marketplace/_shared/shopee.ts`, entrada local de App ID e Secret oculto, listagem dinâmica de feeds, paginação com verificação de offset, armazenamento SQLite local e retomada por ID exato do feed. Não altera Meu Vendedor, Supabase ou GitHub. O relatório não inclui credenciais ou links de afiliado. A busca recursiva de mídia identifica URLs candidatas no CDN cf.shopee.com.br; outros hosts não são abrangidos nesta versão. Não valida bytes, MIME, atualidade ou vínculo visual; união entre feeds é apenas uma lista de candidatos, não uma galeria atual, inclusive quando há DELETE em outro feed. Não implementa ainda reconciliação temporal FULL/DELTA nem consultas V2 automatizadas.

Teste offline real com `Texto colado(7).txt`: 200 registros, 100 em cada DELTA. Brasil: 95 com duas URLs, 5 com uma, 44 NEW e 56 DELETE; Oficial: 88 com duas URLs, 12 com uma, 39 NEW, 1 UPDATE, 60 DELETE. Todos os 200 com identidade válida e descrição preenchida; 89/100 do Brasil com global_item_attributes, 100/100 do Oficial com model_ids e model_names. Excluindo registros DELETE, 84 identidades candidatas: 76 com duas URLs, 8 com uma, zero com três ou mais. Isso não estabelece disponibilidade atual nem cobertura global. Relatório gerado: `resultado_amostra_shopee.json`.

Próximo teste autenticado, no PC: `python diagnostico_shopee.py --pages 4 --limit 100`. Se aprovado, verificar quotas oficiais e testar páginas de 500 antes da varredura completa (`--pages 0 --limit 500`, somente se autorizado pela quota). A execução autenticada não ocorreu neste chat: conector não invoca a API assinada com segredo existente e não foi solicitado segredo em chat. Banco local mantém progresso por ID; usar relatório de uma mesma data para análises comparáveis. Ainda necessário cruzar V2, reconciliar DELTA, validar candidatos por bytes e galeria comercial. Nenhuma mudança em produção.


## 13. Diagnóstico autenticado no Codespace e análise SQLite — 12/12/2026

Execução autenticada bem-sucedida no Codespace isolado, sem mudanças no Meu Vendedor. Banco `shopee_diagnostico.sqlite` enviado pelo usuário, aberto em modo somente leitura; `PRAGMA quick_check` retornou `ok`. Análise offline efetivamente executada sobre 38.001 registros, 37.859 identidades únicas válidas. Brasil FULL: 10.001 registros (API anuncia 10.000, divergência de uma linha a investigar), concluído; Oficial FULL: 28.000/100.000, parcial; DELTA: nenhum registro neste banco.

| Feed | 1 URL | 2 URLs | 8 URLs | Descrição preenchida | Atributos preenchidos | IDs e nomes de variantes preenchidos |
|---|---:|---:|---:|---:|---:|---:|
| Brasil FULL | 630 | 9.371 | 0 | 9.982 | 8.938 | 0 |
| Oficial FULL | 3.905 | 24.094 | 1 | 27.921 | 0 | 28.000 |

Por identidade única: 4.526 com uma URL, 33.332 com duas, 1 com oito. 140 identidades compartilhadas pelos dois FULL, todas com conjuntos de URLs idênticos; cruzamento não acrescentou URLs nesses casos. Nenhuma identidade inválida. Campos de imagem dedicados observados continuam `image_link` e `image_link_3`. O coletor busca URLs no CDN cf.shopee.com.br recursivamente em todos os valores da linha; o banco conserva a lista de URLs e nomes de campos preenchidos, mas não os valores originais nem a associação URL/campo. Portanto, cobertura de campos significa presença de valor não vazio, não qualidade ou validade semântica.

### 13.1 Candidato excepcional: oito URLs em uma linha

- shopId: 1856312126; itemId: 58273937065; feed Oficial FULL `428536169534861312_FULL_2026-12-11`; posição zero-based 22668.
- https://shopee.com.br/product/1856312126/58273937065
- URLs candidatas: `https://cf.shopee.com.br/file/` + `br-11134207-7r98o-m9zxhkm6osn6d7`, `br-11134207-820l4-mmj0xmm93pc70b`, `br-11134208-7r98o-lp9l5fci2k6qd5`, `br-11134208-7r98o-lp9l5fci3yr678`, `br-11134208-7r98o-lp9l5fciazr9d7`, `br-11134208-7r98o-lp9l5fcicebp53`, `br-11134208-7r98o-lp9l5fcidsw59f`, `br-11134208-7r98o-lp9l5fcif7gld1`.
- Próximo teste: consultar getItemFeedData no mesmo ID, offset 22668, limit 1, retornar rows.columns e pageInfo. Confirmar identidade na resposta, localizar campo de origem de cada URL, comparar com V2 e verificar bytes/pertinência/galeria atual. Se limit 1 não aceito, usar offset 22500, limit 500 e localizar a linha por itemid (posição relativa 168). Não confundir imagens em descrição com galeria oficial.

### 13.2 Decisão técnica

Há evidência de mais de duas URLs CDN no conteúdo de um anúncio retornado pela API, mas não ainda de oito fotos válidas da galeria. Não repetir varredura integral neste momento; priorizar recuperação da linha original. Os dois FULL analisados confirmam alto potencial de segunda imagem e enriquecimento de campos. Relatório offline `resultado_shopee_parcial.json` gerado. Limites: amostra parcial, DELTA não cruzado neste banco, V2 não coletada em massa, URLs não verificadas por bytes/atualidade, conteúdo textual não armazenado. Nenhuma mudança em produção.

## 14. Confirmação da descrição estendida — 12/12/2026

Consulta autenticada `getItemFeedData` no Oficial FULL, offset 22668, limit 1, retornou exatamente shopId 1856312126 / itemId 58273937065 (Aspirador Gaabor). O campo `columns` é JSON serializado e seu campo `description` contém outro JSON serializado. Caminho confirmado: `JSON.parse(columns).description` → `JSON.parse(description).extended_description.field_list[]` → entradas `field_type: image` → `image_info.image_url` e `image_id`; entradas `field_type: text` → `text`.

Foram confirmadas 2 URLs dedicadas e 6 URLs de imagens da descrição, total 8 URLs distintas do mesmo anúncio. Não são necessariamente oito fotos da galeria principal: a descrição é uma fonte separada. Disponibilidade, conteúdo visual e duplicidade por bytes ainda não verificados. A API de afiliados comprovadamente pode fornecer mais de duas referências de imagem por anúncio, sem scraping. Na amostra parcial anterior, somente 1 de 37.859 identidades apresentou mais de duas URLs; não extrapolar esse percentual para toda a Shopee.

A descrição informa marca Gaabor, modelo GVCW-M15A, 650 W, sucção 16.000 Pa, capacidade 1,5 L, peso 1,4 kg, dimensões 150x150x520 sem unidade, garantia de um ano, embalagem com aspirador e manual; variantes 127V e 220V. Texto contém '10V' ambíguo, não corrigir nem usar em publicidade automaticamente. Preços do feed 319 e 158 reais, avaliação 5. São alegações do anúncio, não verificações independentes.

### Alterações futuras (não implementadas)

- Corrigir filtro de datas dos feeds para aceitar identificadores reais com hífens.
- Interpretar descrição simples e JSON estendido; preservar ordem dos blocos, separar texto de imagens, não renderizar JSON bruto.
- Extrair imagens dedicadas e de descrição com procedência por shopId:itemId, validar CDN, tipo MIME, bytes, dimensões, duplicidade e pertinência; não confundir com galeria principal nem misturar vendedores.
- Persistir descrição, atributos, variantes e referências de imagem; tratar DELTA e atualização de registros; não depender apenas de cache temporário.
- No popup, separar fotos do anúncio e imagens da descrição; no gerador de propaganda, aproveitar texto e imagens válidas, sem inferir especificações ausentes ou contraditórias.

### Próximo teste isolado

Consultar `productOfferV2(itemId:58273937065,shopId:1856312126)` para verificar se a capa V2 coincide com uma das oito URLs. Abrir/baixar as oito referências para validar imagens e comparar com página comercial. Para medir frequência de descrições estendidas, usar amostras adicionais direcionadas e não reiniciar varredura integral sem necessidade. Nenhuma mudança no Meu Vendedor, GitHub ou Supabase realizada nesta etapa.

## 15. Comparação final V2 e validação de mídia — 12/12/2026

Resposta autenticada fornecida pelo usuário para shopId 1856312126 / itemId 58273937065: `productOfferV2.imageUrl` coincide exatamente com `image_link` (`br-11134207-820l4-mmj0xmm93pc70b`). Preço 158, comissão 0,06 (estimativa aritmética R$ 9,48, não garantia de pagamento), vendas 1, avaliação 5. A união permanece em oito URLs: duas dedicadas e seis da descrição. Não há nona URL nesse teste.

Tentativa de validação dos arquivos: acesso HTTP direto no ambiente de análise falhou por resolução DNS; as oito URLs também foram tentadas pelo navegador de pesquisa e retornaram inacessíveis à ferramenta. Isso não demonstra que os arquivos estejam indisponíveis para o usuário. Nenhum byte foi validado nesta etapa. Criado `validar_imagens_shopee.py`, compilação Python aprovada, para teste isolado no Codespace com Pillow: HTTP, MIME declarado, decodificação, dimensões, SHA256 do arquivo e dos pixels, relatório JSON. Não requer credenciais, não consulta GraphQL e não modifica produção. A igualdade exata de pixels não detecta todas as duplicatas visuais (redimensionamento, recortes, compressão).

### Conclusão e escopo de implementação posterior

- Encerrar exploração de operações GraphQL: nenhuma operação de galeria completa localizada; mais de duas referências oficiais comprovadas via descrição estendida. Não prometer oito fotos para todos os anúncios.
- Cobertura observada no banco parcial: 33.332/37.859 identidades com duas URLs, uma com oito, 4.526 com uma. FULL Oficial parcial; cruzamento integral DELTA não executado. Não extrapolar para todo o marketplace.
- Separar fotos dedicadas e imagens de descrição, preservar texto e origem; usar V2 para dados de oferta atuais. Corrigir filtro de datas, sincronização/indexação persistente por identidade e conexão, tratamento de DELETE por feed, fallback quando anúncio não consta no feed; não varrer catálogo por abertura de popup.
- Validar parser com descrição simples/estendida, JSON inválido, campos ausentes, variantes, duplicidade, datas reais, paginação e isolamento. Validar integração autenticada, popup e conteúdo publicitário antes de publicação. Preservar Mercado Livre, Histórias e demais integrações.
- Investigação estrutural concluída; validação de bytes e pertinência visual pendente. Nenhuma alteração de código do Meu Vendedor, migration ou publicação nesta etapa. Implementação futura separada.

## 16. Validação final das imagens no Codespace — 12/12/2026

O usuário executou `validar_imagens_shopee.py` com Pillow e forneceu o log completo. As oito URLs do anúncio Gaabor (shopId 1856312126, itemId 58273937065) retornaram HTTP 200, MIME image/jpeg, decodificação JPEG válida, oito SHA256 de arquivo distintos e oito SHA256 de pixels distintos. Nenhuma duplicidade exata detectada.

| Origem | ID da imagem | Dimensões (px) | Bytes |
|---|---|---|---:|
| Capa | br-11134207-820l4-mmj0xmm93pc70b | 1024 × 1024 | 779721 |
| Secundária | br-11134207-7r98o-m9zxhkm6osn6d7 | 1024 × 1024 | 213567 |
| Descrição | br-11134208-7r98o-lp9l5fciazr9d7 | 1536 × 812 | 94320 |
| Descrição | br-11134208-7r98o-lp9l5fcicebp53 | 1536 × 614 | 105531 |
| Descrição | br-11134208-7r98o-lp9l5fcidsw59f | 1536 × 614 | 120419 |
| Descrição | br-11134208-7r98o-lp9l5fcif7gld1 | 1536 × 614 | 75845 |
| Descrição | br-11134208-7r98o-lp9l5fci2k6qd5 | 1536 × 577 | 160017 |
| Descrição | br-11134208-7r98o-lp9l5fci3yr678 | 1536 × 245 | 33985 |

Conclusão: comprovada a recuperação de oito imagens válidas com pixels distintos associadas a um único anúncio pela API oficial, incluindo seis da descrição estendida. Isso não comprova oito ângulos fotográficos, pertinência visual independente, ausência de duplicatas aproximadas ou acesso à galeria comercial completa. Não generalizar para todos os produtos; a amostra FULL é parcial e o cruzamento integral DELTA não foi realizado. Investigação encerrada para o escopo de implementação proposto, sem novas varreduras obrigatórias. Próxima etapa: implementar e testar o enriquecimento conforme seções 14 e 15; priorizar correção de datas, persistência e consulta por identidade, parser da descrição, imagens com procedência e seleção pelo usuário. Não alterar Mercado Livre, Histórias ou outras integrações. Nenhuma mudança ou publicação do Meu Vendedor realizada nesta etapa.

## 17. Enriquecimento no Meu Vendedor — 12/12/2026

- O serviço de galeria lê por conexão e pelo par `shop_id + item_id`. A capa se mantém na oferta V2. O catálogo complementa a oferta com descrição, atributos, variantes, categorias, dados comerciais e mídia vinculada ao mesmo anúncio.
- A migration `20261212135758_shopee_affiliate_feed_sync.sql` cria as tabelas privadas de execução, cursores e anúncios. O agendamento SQL entrega uma autorização de uso único à Edge Function `product-gallery`. A função usa as credenciais Shopee cifradas da conexão. Alteração ou exclusão das credenciais invalida o índice anterior.
- A descoberta usa o ID integral fornecido pela API. Cada lote grava as linhas e o próximo offset em uma transação. A rotina aplica FULL antes de DELTA para a mesma referência. UPDATE parcial preserva campos omitidos e DELETE afeta a associação daquele catálogo. A conclusão de um FULL remove registros da mesma referência ausentes do novo retrato. A deduplicação de páginas compara hashes dentro do cursor.
- O parser preserva a descrição original no banco. O popup apresenta texto, características, variações e dados comerciais em seções expansíveis. O preço e a avaliação da oferta têm precedência. Imagens da descrição são identificadas separadamente e ficam inicialmente desmarcadas na seleção de referências.
- A campanha usa o texto recuperado como conteúdo do vendedor, filtra trechos com voltagem incompatível e conserva os limites de referências e de texto do gerador. As limitações da API sobre galeria comercial, avaliações de compradores, disponibilidade, parcelamento e frete continuam aplicáveis.
- Arquivos principais em `supabase/functions/product-gallery`, `src/components/marketplace`, `src/components/videos/ProductCampaign.tsx`, `src/lib/product-campaign-gallery.ts` e `tests/shopee-affiliate-feed.test.mjs`.
- Validação local inicial com 552 testes aprovados, verificação TypeScript do frontend e das funções, lint com zero erros e build estático completo. O teste Gaabor usa dados da consulta histórica e verifica duas referências dedicadas e seis da descrição. Os testes do banco cobrem integridade dos cursores, sobreposição, FULL, DELTA e permissões.
- Migration aplicada no Supabase e Edge Function `product-gallery` v132 publicada. Os resultados de sincronização autenticada, mídia em produção e interface devem constar no registro de validação depois da execução.

### 17.1 Ativação por conta e validação em produção

- A migration `20261212140118_shopee_affiliate_feed_enrollment.sql` restringe o agendamento às conexões habilitadas por uma ação autenticada de conectar ou verificar a própria conta. A função `marketplace` v157 registra essa habilitação. A rotina pré-existente de ofertas e o cron de enriquecimento seguem independentes.
- Um disparo inicial foi interrompido porque o agendamento selecionava conexões já cadastradas sem distinguir a conta desta validação. A migration removeu o cache derivado desse disparo. A execução seguinte foi habilitada exclusivamente pela sessão autenticada desta validação.
- Na sessão autenticada, a verificação da conexão atualizou 250 ofertas. A busca pelo URL exato encontrou o Gaabor com preço de R$ 158,00, uma venda, comissão de 6% e estimativa de R$ 9,48. O primeiro lote do enriquecimento reconheceu os quatro catálogos FULL e DELTA e gravou 2.999 associações até o offset 3.000 do primeiro FULL.

### 17.2 Recuperação de erro no lote real

- O PostgreSQL rejeitou um lote no offset 4.000 com `unsupported Unicode escape sequence`. O cursor permaneceu no início daquele lote.
- A Edge Function `product-gallery` v133 trata NUL e unidades UTF-16 isoladas em textos antes de gravar JSONB. O teste inclui caracteres inválidos, texto original e um emoji válido. Após nova execução, o cursor passou do offset 4.000 para 9.000 no FULL Brasil e o erro foi limpo.
- No popup autenticado, o anúncio Óculos de Sol Capri, loja `1386775107`, item `21399546341`, exibiu duas fotos oficiais. A navegação, a ampliação e a desmarcação da foto adicional responderam à interação.
- Merge da implementação em `5121ee26f2a6ffef1dde4a040238585007740f2f`, PR #71. A validação na Actions aprovou testes, lint, TypeScript e build.

### 17.3 Publicação e teste de campanha

- A execução [48983237822](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/48983237822) concluiu a publicação no Cloudflare. Na ficha publicada do Capri, apareceram descrição, características, informações da loja e preço original do catálogo. No teste com viewport reduzido, o diálogo não apresentou rolagem horizontal.
- A versão 134 de `product-gallery` intercala referências de catálogo independentes. O FULL Brasil foi concluído com 10.001 linhas lidas. Às 11h14 no horário da Bahia, o DELTA Brasil já havia alcançado o offset 8.000, enquanto o FULL Oficial havia alcançado 20.500.
- A primeira análise do Capri respondeu HTTP 503. A versão 129 de `campaign-content` passou a registrar códigos HTTP e falhas de transporte em tentativas sem expor o conteúdo da solicitação. Na repetição, Groq processou duas imagens e retornou um roteiro de 87 caracteres exibido no campo de fala do narrador. Esse teste encerrou na geração do roteiro.

### 17.4 Evidência autenticada do Gaabor em produção

Em 12/12/2026, item `58273937065`, loja `1856312126`. A execução autenticada leu o anúncio no FULL Oficial e gravou oito referências. O servidor registrou `feedUrls=8`, `validatedFiles=8`, `stored=8`. A ficha publicada exibiu oito miniaturas, identificou seis como imagens da descrição e decodificou no visualizador a imagem selecionada de 1536 × 245. A capa e a foto adicional são as duas imagens dedicadas. O popup abriu na rota Produtos.

- Oferta V2 a R$ 158,00, comissão de 6% com estimativa de R$ 9,48, uma venda e avaliação 5. O feed apresentou preço original de R$ 319,00, texto do vendedor e variações 127V e 220V.
- A ficha exibiu o aviso de divergência de voltagem. O texto original permaneceu visível ao abrir a descrição. O trecho ambíguo sobre 10V ficou fora do contexto publicitário preparado pelo parser.
- O Meu Vendedor gerou o link oficial de afiliado e confirmou o salvamento em Meus links. O compartilhamento externo e a renderização de vídeo não fizeram parte do teste real.
- A primeira solicitação do Gaabor, com três referências, chegou aos provedores e terminou sem roteiro. O diagnóstico registrou resposta HTTP 200 do OpenRouter sem saída utilizável, HTTP 429 da Groq e tempo de espera excedido no Gemini. A segunda, com a capa e uma imagem informativa selecionada, gerou pelo OpenRouter uma fala de 84 caracteres sem a voltagem ambígua.
- Na medição do banco às 11h18 na Bahia, havia 35.499 associações persistidas, o FULL Brasil estava concluído, o FULL Oficial no offset 25.500 e o DELTA Brasil no offset 12.000. A cobertura integral prossegue via agendamento. Os testes automatizados também exercitam a retomada, as operações NEW, UPDATE e DELETE e o isolamento por conexão.
- Regressão automatizada com 552 testes aprovados. Lint sem erros, com 33 avisos fora do código alterado. As três tabelas da integração permanecem com RLS e acessíveis somente pelo backend de serviço.

## 18. Descoberta de anúncios enriquecidos e apresentação comercial — 12/12/2026

- Diagnóstico anterior à correção: 2.519 ofertas V2 gravadas, 109.526 identidades no índice e somente 39 em comum (1,55% das ofertas gravadas). Das identidades no índice, 14.608 tinham uma referência, 94.917 duas e uma tinha três ou mais, pela maior contagem entre as associações de cada identidade. Havia 109.146 descrições, 8.937 conjuntos de atributos e 97.708 registros com variações. As quatro cargas haviam terminado e somavam 110.000 associações.
- A consulta normal preserva a pesquisa V2 e agrega candidatos da conexão enfileirados por página. Os filtros combináveis consultam o banco por termo e conteúdo antes de paginar. A V2 valida candidatos em lote GraphQL, com identificação exata da loja e do item. Resultados históricos sem oferta atual ficam fora da lista.
- A busca usa título do feed quando disponível, descrição e títulos V2 já cadastrados. O parser passa a gravar o título em sincronizações futuras. Os metadados dos cards contam referências distintas de URL sem baixar arquivos. A ficha apresenta o número de imagens verificadas após baixar a galeria.
- Os preços separam o menor valor do teto da faixa. O preço original só aparece riscado quando o valor promocional do feed coincide com o preço único da oferta. A comissão usa a estimativa da Shopee e informa quando a base da estimativa da faixa é desconhecida.
- A migração `20261212183158_shopee_catalog_discovery.sql` cria o índice textual e as consultas acessíveis exclusivamente pelo serviço, com verificação de titularidade. Edge Functions publicadas nesta etapa: `marketplace` v158 e `product-gallery` v135.
- Regressão local de 555 testes aprovada. A mudança ficou circunscrita aos arquivos da Shopee e seus testes. Os robôs, a automação do Google Flow e seus contratos permanecem iguais ao estado anterior.

### 18.1 Verificação em produção e ajuste da consulta

A consulta inicial excedeu 10 segundos no banco de produção. A migration `20261212184044_shopee_discovery_query_plan.sql` passou a restringir primeiro os resultados por termo e usar o índice textual. A busca sem termo usa a ordenação indexada pela quantidade de referências. A versão `marketplace` v159 preserva a lista geral ao priorizar conteúdo e mantém as correspondências do índice mesmo em caso de resposta parcial da pesquisa geral.

A consulta de produção com prazo total de 12 segundos recuperou 42 candidatos nos sete termos abaixo, mais seis no modo sem termo. O Gaabor foi encontrado pelo nome, em primeiro lugar no modo que prioriza conteúdo. As chaves registradas são Shop ID:Item ID e provêm do banco de produção. Esta etapa confirma descoberta no catálogo complementar. A elegibilidade V2 atual, carregamento no navegador e vídeo exigem teste na sessão autenticada.

| Termo | Identidades dos seis candidatos |
|---|---|
| aspirador gaabor | 1856312126:58273937065, 1542039589:22494215727, 1574084758:18299882246, 1782022476:23694928041, 1782022476:58273262186, 1925728473:22095224458 |
| caneca personalizada | 1178905054:58261795614, 1287270788:23697972215, 1361314234:22699891383, 1386134438:58204952601, 1658163480:23694642726, 1679548381:43834706998 |
| fone bluetooth | 1020402982:58262951439, 1210714652:58254368665, 1321227794:21499335427, 1412860792:22194669410, 1441546266:23099495552, 1441546266:23594243197 |
| hidratante facial | 1141968092:19699076310, 1237076968:22894535890, 1296768672:58221460240, 1306027289:20698269891, 1413389556:23293580005, 1536623405:57304995806 |
| organizador cozinha | 1044412229:22197690070, 1044412229:58252150544, 1070082309:54816167045, 1183692372:22798992520, 1223641329:58268305253, 1231469825:23597675801 |
| tênis corrida | 1315853207:23693217013, 1315853207:58267042060, 1335085606:58270864426, 1474553742:23994355799, 1479085997:22394640115, 1617545297:58218745247 |
| vestido feminino | 1010036107:58269203729, 1034923212:23699445293, 1056405635:45716900179, 1063365470:58264397703, 1072158131:58224445760, 1077665316:53256294416 |

A publicação inicial consta no PR #73 e na execução [49010796058](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/49010796058). A análise de cobertura incluiu os quatro cursores concluídos. A cobertura medida é das ofertas gravadas naquela consulta, sujeita ao conjunto de buscas e à atualização do catálogo.

### 18.2 Estabilidade de Produtos e sincronização FULL/DELTA

Em 12/12/2026, o PostgreSQL cancelava repetidamente gravações de páginas da Shopee com o código `57014`. A migração `20261212202027_shopee_feed_bulk_and_discovery.sql` agrupa escritas de identidades distintas. Eventos repetidos para a mesma identidade continuam na ordem da origem. O cursor e o lote seguem commits atômicos. A descoberta textual seleciona candidatos pelo índice antes de montar os metadados da conexão.

A função `product-gallery` v136 usa páginas de até 250 linhas e reduz para 100 ou 25 após cancelamento da escrita. A tentativa reutiliza o cursor anterior e mantém o limite de chamadas por execução. A função `marketplace` v160 usa a busca oficial V2 como alternativa quando a consulta ao índice excede o tempo, continua aplicando os filtros sobre metadados confirmados e sinaliza resultado parcial.

Na interface publicada, a busca normal por **caneca personalizada** com os filtros de fotos adicionais e descrição passou de 12 para 33 cards após o carregamento de mais páginas. O anúncio **Caneca Personalizada Promovida A Bisavó**, loja `1490269163`, item `22798541910`, foi exibido após confirmação pela V2. A oferta retornou **R$ 29,60**, **16%** de comissão e estimativa de **R$ 4,74**. O popup exibiu duas imagens verificadas, descrição e preço anterior de **R$ 54,99**.

A execução desta etapa foi limitada à integração Shopee e ao popup de Produtos. Os PRs #73 e #74 são ancestrais das alterações. Foram aprovados 10 testes focados na Shopee e 556 verificações automatizadas de regressão no repositório.

### 18.3 Revalidação após a publicação do PR #75

Em 12/12/2026, às 18h09 de São Paulo, a pesquisa autenticada por **aspirador gaabor**, com o filtro **Com fotos adicionais**, exibiu o anúncio da loja `1856312126`, item `58273937065`. A consulta V2 atualizou a oferta às 18h09min23s e confirmou o preço de **R$ 158,00**, a comissão de **6%** e a estimativa de **R$ 9,48**. O card indicou oito referências, e o popup confirmou **oito imagens verificadas**, descrição do vendedor e variações **127 V** e **220 V**. Em uma abertura, a confirmação da galeria levou mais de 16 segundos e apareceu na leitura seguinte.

Na consulta ao Supabase às 18h08, sete dos oito cursores FULL/DELTA estavam completos. A carga DELTA ainda ativa havia avançado até o offset **47.650**. As duas conexões estavam sem erro registrado na última execução. A publicação do código ficou no [PR #75](https://github.com/warllemedicao/Meu-Vendedor/pull/75), com validação e publicação do frontend aprovadas no [GitHub Actions](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/49021842134).

A revalidação foi limitada à pesquisa e ao popup de Produtos. Foram executados os 10 testes focados na integração Shopee.

## 19. Correções finais da integração Shopee — 12/12/2026

[PR #76](https://github.com/warllemedicao/Meu-Vendedor/pull/76) integrado em `03137fc55ca78a2ffaf433dffb8e4ce0fbeed90b`. O [GitHub Actions](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/49030296560) confirmou a validação e a publicação do frontend no Cloudflare. No Supabase, a migração `20261212214517_shopee_named_image_modes` foi aplicada e as funções `marketplace` v161 e `product-gallery` v137 ficaram ativas. O PR descende de #73, #74 e #75.

### Pesquisa e paginação

A busca abre com o filtro de duas ou mais imagens conhecidas por anúncio. A caixa **Somente produtos com uma foto** troca para exatamente uma. Desmarcar restaura duas ou mais e reinicia a paginação. Os filtros de descrição e informações técnicas seguem combináveis. A consulta por nome restringe os candidatos por quantidade antes do limite no índice e confere novamente os anúncios após a oferta oficial V2 e a leitura dos metadados. O contador do card indica referências distintas. O popup verifica os arquivos, deduplica pelo SHA-256 e identifica as imagens informativas do vendedor.

Na tela inicial, sem termo de busca, a amostra mostrou 12 de 12 cards com duas ou mais referências no modo padrão e 20 de 20 com uma no modo marcado. Na busca normal por **fone bluetooth**, foram observados 24 e depois 44 cards no modo de uma foto. Todos os 44 cards tinham uma imagem indicada. Ao desmarcar, surgiram 12 cards com duas ou três imagens. A paginação chegou a 24, todos com duas ou mais.

### Galeria, preços e amostra autenticada

| Busca e anúncio (loja:item) | Imagens verificadas | Preço publicado | Comissão e estimativa | Complemento no popup |
|---|---:|---|---|---|
| aspirador gaabor · Aspirador de Pó Vertical Gaabor (`1856312126:58273937065`) | 8 | R$ 158,00, original R$ 319,00 | 6%, R$ 9,48 | Descrição, variações 127 V e 220 V, seis imagens marcadas como informativas |
| aspirador gaabor · Gaabor Portátil GVCW-M15A (`1782022476:23694928041`) | 2 | R$ 147,99 | 14%, R$ 20,72 | Descrição e seção de variações |
| caneca personalizada · Caneca Dia das Mães (`1490269163:22393866546`) | 2 | R$ 29,60, original R$ 39,99 | 16%, R$ 4,74 | Descrição e características técnicas |
| fone bluetooth · Fone Handsfree (`1314013169:58254761147`) | 3 | R$ 26,98 a R$ 46,95 | 6%, R$ 1,62 | Descrição e características técnicas |
| fone bluetooth · Fones D6/D5 (`1006215031:44177930656`) | 1 | R$ 20,85 a R$ 26,30 | 13%, R$ 2,71 | Mensagem de sincronização e, após o DELTA, de ausência no catálogo. A oferta continuou visível. |

A V2 confirmou as cinco identidades nos registros de oferta atualizados pela busca publicada em 12/12. O preço original aparece riscado quando os dados complementares corroboram o preço promocional. Nos anúncios com faixa, os extremos vêm da V2 e a comissão estimada é identificada em campo próprio.

No Gaabor de oito imagens, o intervalo entre clicar em **Ver produto** e a confirmação no popup foi de **4,80 s na primeira abertura** e **4,15 s na reabertura**. Os logs registraram **3.136 ms** e **752 ms** no backend, respectivamente, com **8/8** arquivos reaproveitados na segunda abertura e zero falhas. O registro anterior para o mesmo anúncio superava 16 s. O cache dura até dez minutos por instância, conta e anúncio. As gravações ocorrem em lotes concorrentes e o botão **Tentar novamente** força nova verificação. A abertura ainda depende da rede e do armazenamento para entregar as imagens ao navegador.

O popup dos Fones D6/D5 mostrou “Catálogo complementar em sincronização” durante o DELTA. Depois de concluídos os oito cursores, a mesma oferta mostrou “Anúncio sem correspondência no catálogo complementar”. A oferta, a faixa de preços e a comissão continuaram visíveis. O teste automatizado simulou uma imagem com HTTP 503, confirmou a resposta parcial e depois confirmou a recuperação da imagem na nova tentativa. A mensagem de falha temporária e o botão de repetição estão ligados a esse estado no frontend. Nenhuma falha foi induzida na interface publicada.

### Cobertura medida

Após a sincronização, às 19h24 de São Paulo, o cruzamento por conexão, loja e anúncio encontrou **378 de 2.709 ofertas gravadas** com correspondência no catálogo complementar (14,0%). A distribuição foi de **366 com duas ou mais imagens** (13,5%), **2.343 com uma**, **376 com descrição** e **125 com atributos técnicos**. O índice complementar continha **219.052 identidades por conexão**. O denominador representa ofertas já gravadas pelo Meu Vendedor. Os 219.052 registros de identidade do índice ainda precisam passar pela consulta V2 quando apresentados na busca.

### Sincronização e testes

O Supabase confirmou **4/4 cursores FULL** e **4/4 cursores DELTA** concluídos em 12/12. O último DELTA terminou às **19h23min18s de São Paulo**. O timeout de gravação detectado às 18h43 foi recuperado pela rotina existente. Na verificação final, as duas conexões estavam com zero falhas ativas e sem último erro registrado.

Foram aprovados **34 testes focados na Shopee**, a checagem de tipos do frontend e das Edge Functions e o lint dos arquivos alterados. O pipeline confirmou o build e a publicação. A validação autenticada parou no popup **Ver produto**.

## Pesquisa e atalhos oficiais da Shopee — 12/12/2026

**Todos**, sem termo, usa `productOfferV2(listType: 2)` para exibir a seleção TOP_PERFORMING da Shopee na ordem de origem. No modo de duas ou mais fotos, a primeira página também exibe ofertas verificadas do catálogo complementar, identificadas no card e exibidas após os produtos da seleção oficial. Com termo, a pesquisa usa `keyword` e tenta aplicar `sortType` quando o usuário escolhe uma ordenação. Se a Shopee rejeitar a combinação, a busca tenta manter o termo sem a ordenação. O catálogo complementar continua contribuindo com anúncios cuja oferta é confirmada pela V2. A opção **Mais vendidos entre os carregados** ordena pelo campo `sales` dos anúncios já exibidos.

Dentro de um atalho, a pesquisa também confere o termo no título. O Explorer aceitou `keyword: "hidratante"` em Beleza, mas incluiu ofertas sem o termo no nome.

Os atalhos usam `productOfferV2(listType: 3, matchId: …)` para cada categoria do grupo. O mapeamento usa as duas páginas de `shopeeOfferV2` do Explorer brasileiro e o ID adicional `102187`, confirmado diretamente em `productOfferV2`.

| Atalho | IDs consultados |
|---|---|
| Moda | 100011, 100017, 100012, 100532, 100009, 100533, 100016, 100633, 100534 |
| Casa e construção | 100636, 100010 |
| Veículos | 102187, 100640, 100641 |
| Eletrônicos | 100013, 100535, 100644, 100635, 100634 |
| Beleza | 100630 |
| Esportes | 100637 |
| Pets | 100631 |

O Explorer retornou produtos e `hasNextPage: true` na página 7 de TOP_PERFORMING e na primeira página de Casa e construção (`100636`) e Veículos (`102187`). Os antigos IDs de Construção (`101197`) e Ferramentas (`101191`) retornaram vazios em LANDING_CATEGORY, então os atalhos de casa, construção e ferramentas foram reunidos em **Casa e construção**. O código usa a rota LANDING_CATEGORY que retornou ofertas. Uma consulta por nome combinada com a ordenação pode devolver o erro `10000`, observado com **fone bluetooth** no Explorer.

Cada carregamento lê uma página por categoria ativa, com até três requisições simultâneas por carregamento. O próximo carregamento pula as categorias cujo `hasNextPage` é falso. A interface deduplica novos cards por loja e anúncio. Após três páginas consecutivas sem novos cards, o botão **Carregar mais produtos** permite continuar manualmente. O padrão segue exigindo duas ou mais fotos conhecidas e a caixa **Somente produtos com uma foto** seleciona exatamente uma.

### Validação na interface publicada

Foram exercitados os sete atalhos com **Somente produtos com uma foto** marcado. Cada card das amostras indicou exatamente uma foto.

| Atalho | Cards na primeira página com uma foto |
|---|---:|
| Casa e construção | 39 |
| Veículos | 60 |
| Moda | 178 |
| Eletrônicos | 98 |
| Beleza | 20 |
| Esportes | 19 |
| Pets | 20 |

Em **Pets**, seis acionamentos de **Carregar mais produtos** levaram a lista de 20 para 137 cards na sétima página, ainda com mais resultados disponíveis. Em **Beleza**, a busca por **hidratante** retornou 15 cards com o termo no título. Em **Todos**, **fone bluetooth** retornou 12 cards com duas fotos indicadas após desmarcar a caixa de uma foto.

Na versão final, **Todos** abriu em **Recomendados pela Shopee** com 12 ofertas verificadas do catálogo complementar, identificadas nos cards. As quantidades indicadas eram de duas a oito fotos. A busca por **fone bluetooth** também foi exercitada na opção **Mais vendidos entre os carregados**. A busca por **aspirador gaabor** retornou sete cards e a validação terminou no popup **Ver produto** do **Aspirador de Pó Vertical Gaabor**. O popup exibiu **oito imagens verificadas**, preço de **R$ 158,00** (original de **R$ 319,00**), comissão de **6%** e estimativa de **R$ 9,48**, além da descrição e das variações.

A correção foi publicada pelos [PR #79](https://github.com/warllemedicao/Meu-Vendedor/pull/79) e [PR #80](https://github.com/warllemedicao/Meu-Vendedor/pull/80). A Edge Function `marketplace` ficou ativa na versão 168 e a [execução final no GitHub Actions](https://github.com/warllemedicao/Meu-Vendedor/actions/runs/49050226149) aprovou os testes, o lint, a checagem de tipos, o build e a publicação do frontend. A suíte executou 563 testes com sucesso.
