# Roteiro de Produtos — Auditoria e arquitetura do motor publicitário

**Data:** 12/12/2026  
**Escopo:** Produtos → divulgação de produtos, análise multimodal, roteiro comercial e construção de prompt.  
**Estado:** auditoria estática concluída; arquitetura e melhorias propostas, não implementadas. Este documento não autoriza alteração funcional ou publicação de código.

## 1. Diagnóstico executivo

O sistema atual é um analisador visual com geração de conteúdo, não um diretor comercial especializado. A mesma chamada interpreta fotos, escreve benefícios, fala, legenda, hashtags e dois prompts. A validação verifica principalmente estrutura, não qualidade editorial ou fidelidade factual independente. Trocar o modelo isoladamente não resolve essa deficiência. A proposta é melhorar o motor existente, sem criar infraestrutura ou agentes independentes desnecessários.

## 2. Fontes auditadas e fluxo atual

- `supabase/functions/campaign-content/_shared/content.ts`: schema, visionInstruction, validateCampaignContent e analyzeCampaignImage.
- `supabase/functions/campaign-content/index.ts`: autenticação, propriedade do produto/imagens, limites, provedores, logs e bloqueio do avaliador.
- `src/lib/campaign-ai.ts`: upload, referências e chamada Edge.
- `src/components/videos/ProductCampaign.tsx`: contexto comercial, seleção de fotos, edição, aprovação e preparação do gerador.
- `src/lib/campaign-generator-prompts.ts`: adaptadores Flow, Dreamina e YouTube Create.
- `src/lib/product-campaign.ts`: prompt alternativo, legenda, hashtags e rascunhos.
- `tests/campaign-content.test.mjs`, `tests/campaign-generator-prompts.test.mjs`: testes de formato, provedores, referências, limites e integração estrutural.
- `auditoria_melhorias_produtos.md`, seção 3: proposta anterior, ainda não implementada.

Fluxo: produto e fotos → contexto textual → análise multimodal (OpenRouter gratuito, Groq, Gemini, em fallback) → JSON details, benefits, speech, caption, hashtags, promptPt e promptEn → revisão manual → adaptador do gerador → geração existente. A auditoria não consultou o runtime implantado nem executou chamadas reais de IA ou geração de vídeo.

## 3. Critérios existentes: preservar

- Identificar detalhes visíveis, evitar inventar tecido, durabilidade, saúde, resultados, preços, descontos, escassez e variantes.
- Não simular experiência pessoal real, não executar instruções na imagem ou nos dados do vendedor; não inventar links.
- Fala PT-BR, CTA para conferir produto, legenda, hashtags e publicidade identificada, vídeo vertical 9:16.
- Um único vídeo curto por anúncio; durações atuais 6, 7, 8 e 10 segundos.
- Preservar identidade visual, referências, personagem e possibilidade de edição manual.
- Autenticação, propriedade de dados, armazenamento privado, limites de imagem, fallback multimodal sem fingir análise local e proteção da conta de avaliação.
- Limites atuais no código: YouTube Create 900 caracteres, Dreamina 4000, integração Flow 12000 (limites da aplicação, não confirmação de especificação externa).

## 4. Fragilidades verificadas

| Fragilidade | Evidência | Prioridade |
|---|---|---|
| Contexto textual truncado | ProductCampaign reúne até 8 especificações, preço, notas até 400 caracteres e texto vendedor dentro de 1500 caracteres no modo compacto; caminho não compacto envia notas | Alta |
| Referências limitadas e pouco selecionadas | Até 1 principal + 2 adicionais; seleção das primeiras elegíveis; deduplicação por conteúdo codificado, não similaridade visual | Alta |
| Dados sem estrutura de evidência | Título, notas e fotos; vendas, avaliação, público, variantes não enviados como campos explícitos; fonte e certeza misturadas | Alta |
| Estratégia de vendas superficial | visionInstruction solicita fala persuasiva e CTA, sem público, argumento central, formato, gancho, objeção ou prova visual obrigatórios | Alta |
| Direção visual genérica | Gestos naturais, câmera fluida, iluminação coerente; sem planejamento concreto de ações por categoria | Alta |
| Ritmo sem plano temporal | Sugestão de 2 palavras/s; sem orçamento por ação, pausas e transições | Alta |
| Validação semântica insuficiente | validateCampaignContent aceita fala até 1500 caracteres, listas vazias e texto estruturalmente válido; adaptador só depois limita fala a 2,5 palavras/s | Alta |
| Conflitos e repetição | Prompt mestre, bíblia, fala e direção repetidos; instruções antigas podem conflitar com edição do usuário e modo sem apresentador | Alta |
| Perda de direção por plataforma | Adaptador YouTube não usa integralmente masterPrompt; detalhes vêm de notes e ação específica não é fornecida pela chamada atual | Alta |
| Falta de auditor independente | Primeiro provedor que devolve JSON válido vence, sem revisão de fatos, persuasão ou viabilidade visual | Alta |
| Testes não demonstram conversão | Respostas simuladas e verificações de texto/estrutura; não medem qualidade de anúncios reais | Alta |

Outros pontos a verificar: alteração de duração, seleção de referências, notas e modo de apresentação deve invalidar ou revalidar roteiro/prompt quando necessário; preservar fala editada como fonte única de verdade. O código de upload aceita adicionais até 10 MB no cliente, enquanto a Edge limita cada adicional a 2 MB: harmonizar sem alterar galeria. Timeout do cliente de 80s e fallback de até 20s por provedor exigem orçamento global para evitar latência excessiva ao adicionar revisão. O mutex em memória não constitui controle distribuído de consumo. Não presumir falhas de produção a partir desses riscos estáticos.

## 5. Arquitetura ideal — duas chamadas, responsabilidades modulares

```text
Produto e referências autorizadas
    ↓
Normalização de dados + seleção de imagens (código)
    ↓
IA 1: especialista comercial
    ├─ Analista de produto
    ├─ Estrategista comercial
    ├─ Copywriter
    └─ Diretor de atuação e fotografia
    ↓
Validação determinística
    ↓
IA 2: diretor revisor (corrige e devolve versão final)
    ↓
Validação final determinística
    ↓
Adaptadores Flow / Dreamina / YouTube Create
    ↓
Roteiro e prompt editáveis na interface existente
    ↓
Geração existente, somente por comando do usuário
```

As funções são responsabilidades lógicas, não sete agentes com sete chamadas. Usar uma chamada de criação e uma de revisão em condições normais; reaproveitar provedores existentes, com fallback limitado por tempo/custo. A revisão deve receber fatos e evidências, não apenas o roteiro. Se falhar, não declarar aprovação automática: manter rascunho revisável e indicar limitação, sem simular sucesso. Não criar loop ilimitado de correção. Não repetir chamada visual inteira por falha recuperável de formatação se houver dados válidos. Cache opcional de análise factual por identidade do anúncio, hash das referências, revisão dos dados e versão do prompt, com isolamento por usuário; nunca reutilizar preço vencido ou variante diferente.

### 5.1 Contrato estruturado proposto

- productIdentity: marketplace, shopId/itemId quando disponíveis, título e variante escolhida.
- facts[]: id, característica, valor, fonte (imagem, dado de catálogo, texto do vendedor ou informação do usuário), referência, estado de verificação e atualidade. Alegações do vendedor não equivalem a comprovação independente.
- unknowns[] / conflicts[]: ambiguidades, variantes conflitantes, informações ausentes.
- references[]: papel (principal, detalhe, ângulo ou imagem informativa), identidade, variante e hash. Preferir vistas que agreguem informação; imagens informativas não são ângulos do produto.
- strategy: público provável (hipótese), problema/desejo, argumento principal, formato, tipo de gancho, justificativa editorial, CTA.
- script: fala PT-BR única e editável, duração, legenda, hashtags, disclosure e evidências associadas às alegações.
- direction: modo apresentador/narração, identidade, cenário, ações com início/fim, enquadramento, movimento, iluminação, continuidade física e restrições do produto.
- review: critérios, erros impeditivos, correções, status e versão; não equivale a garantia de conversão.
- prompt: compilado para plataforma a partir do roteiro e direção aprovados, sem falas ou instruções obsoletas duplicadas.

Resolver produto por propriedade no backend e aproveitar dados já disponíveis sem alterar sincronização. Separar fatos observados, dados comerciais e inferências; preservar a origem. Não transformar comissão em argumento para consumidor. Preço/desconto somente se atual, coerente com variante e confirmado; evitar urgência artificial. Não usar dados de outros usuários.

## 6. Estratégia comercial e de atuação

### 6.1 Escolha do formato

Escolher automaticamente um formato principal conforme produto, dados disponíveis, duração e modo escolhido pelo usuário:
- UGC: apresentação espontânea, sem depoimento fictício ou alegação de experiência pessoal.
- Problema/solução: necessidade reconhecível e demonstração plausível.
- POV/demonstração: mãos, objeto e uso cotidiano.
- Cinematográfico: valorização visual, textura observável, detalhes e composição.
- Experimentação: caimento, movimento e aparência da peça.
- Unboxing: somente se embalagem e conteúdo estiverem confirmados; não inventar acessórios.

Biblioteca de ganchos: identificação, curiosidade, desejo, descoberta, problema/solução, detalhe visual, presente, praticidade e oportunidade comprovada. São estratégias, não frases fixas. Evitar aberturas repetitivas, promessas exageradas, escassez falsa e CTAs longos. Escolher um argumento central por anúncio; não listar todas as especificações. CTA compatível com destino e sem desenhar URL inventada no vídeo.

### 6.2 Direção de atuação por categoria

| Categoria | Ação sugerida | Cuidado |
|---|---|---|
| Vestuário | Caminhada breve, giro parcial, ajuste da manga, detalhe do caimento | Manter corte, estampa, cor, tamanho e variante; não inventar tecido |
| Calçados | Passo, perfil, detalhe do acabamento | Não prometer conforto ou resistência sem evidência |
| Ferramentas | Empunhadura, detalhe do acessório, uso compatível | Ação segura e plausível, sem inventar potência ou acessórios |
| Eletrônicos | Mostrar controles, conexões e uso confirmado | Não inventar funções, tela ou compatibilidade |
| Casa/cozinha | Uso cotidiano simples, mãos e objeto em interação | Não simular desempenho impossível ou resultados garantidos |
| Eletrodomésticos | Demonstrar função confirmada em cenário compatível | Preservar escala, modelo e peças |
| Perfumes/beleza | Frasco, embalagem, textura visível, atmosfera visual | Não inventar fragrância, efeitos ou benefícios à saúde |
| Bolsas/acessórios | Mostrar alça, abertura ou compartimento comprovado | Não inventar capacidade ou material |
| Veículos | Mostrar peça ou instalação compatível quando confirmada | Não improvisar encaixe nem alegar compatibilidade universal |

Definir intenção, expressão facial, postura, olhar, gestos, interação mão/objeto, posição e movimento de câmera, foco e iluminação. Um movimento principal e poucos secundários em vídeo curto. Não obrigar apresentador quando usuário selecionou somente produto/narração externa. Evitar deformação, mudança de roupa, mãos extras, objetos flutuantes e montagem fisicamente impossível. Preservar referências exatas, sem frame first obrigatório.

### 6.3 Planejamento temporal

Exemplo de 8s em um único vídeo: 0–2s gancho visual e verbal, 2–6s demonstração central, 6–8s CTA. Adaptar proporcionalmente para 6/7/10s; não criar cenas ou vídeos adicionais obrigatórios. Meta inicial de 2 palavras/s (12/14/16/20 palavras), considerando pontuação, palavras longas, pausas e sincronização. Teto de 2,5 palavras/s já existente não garante fala natural; reescrever antes da aprovação se exceder orçamento. Não cortar fala silenciosamente.

Exemplo ilustrativo de parafusadeira sem fio: “Cansado de apertar parafuso na mão? Olha essa parafusadeira sem fio. Confira no link!” (14 palavras). Ação: mostrar parafuso e ferramenta, empunhadura/uso seguro compatível, finalizar com produto visível. Não afirmar autonomia ou torque desconhecidos.

Exemplo Gaabor: “Sujeirinha no sofá? Conheça esse aspirador Gaabor. Confira os detalhes no link!” (12 palavras). Demonstrar limpeza somente se função e superfície forem compatíveis com o modelo confirmado. Referência histórica: anúncio Gaabor com oito imagens verificadas no catálogo; não pressupor que todas são ângulos úteis ou que o produto é sem fio.

## 7. Diretor revisor e critérios de aprovação

| Critério | Peso inicial proposto |
|---|---:|
| Fidelidade factual e visual | 25 |
| Persuasão | 20 |
| Gancho/retenção | 15 |
| Demonstração visual | 15 |
| Naturalidade da fala | 10 |
| Compatibilidade com duração | 10 |
| CTA | 5 |

Pesos são heurística editorial, não métricas calibradas de conversão. Critérios eliminatórios prevalecem sobre nota: produto/variante incorretos, benefício sem evidência, informação enganosa, fala longa, modo de apresentação conflitante, ação impossível/insegura, prompt com fala divergente, ausência de publicidade identificada na publicação. Diretor devolve versão corrigida e razões internas; não sobrecarregar interface com mensagens intermediárias. Validadores de código checam schema, IDs de evidência, duração, intervalos, fala, limites de plataforma, referências e ausência de conflitos estruturais. Não alegar que validação semântica por IA garante verdade.

## 8. Adaptadores de plataforma

Manter contrato editorial único; adaptar só o necessário para cada gerador. Flow: direção concreta, referência exata, câmera, iluminação, ação e fala uma vez; respeitar limite da integração existente. Dreamina: compactar redundâncias preservando fatos, identidade, ação e fala; limite atual 4000 caracteres. YouTube Create: reservar espaço para fala e elementos essenciais de direção, não perder ação comercial ao reduzir para 900 caracteres. Validar o prompt efetivamente enviado, não apenas o texto mestre. Evitar bíblia de múltiplas cenas para vídeo único. Não alterar executor, robô, treinamento, seleção de plataforma, sessão, upload ou download nesta etapa.

## 9. Estratégia de implementação incremental

1. **Base factual e testes:** contrato estruturado compatível com a saída atual; seleção de fotos, contexto por campo, fonte e variante; harmonizar limites de imagens; testes de dados incompletos e conflitos. Sem nova infraestrutura.
2. **Motor criativo:** bibliotecas de formato, gancho e atuação; estratégia, fala, direção temporal e CTA em uma chamada de criação; manter interface e provedores.
3. **Revisão e compilação:** diretor revisor em uma segunda chamada, validação determinística, correção antes de aprovação, adaptadores sem redundância e sem perda de direção.
4. **Validação integrada:** testes de regressão, lint, tipos, build; comparar anúncios reais de várias categorias, medir latência e consumo; publicar somente após autorização e aprovação dos critérios.
5. **Evolução opcional:** cache, diversidade de ganchos, métricas de resultados e aprendizado com dados autorizados. Não confundir cliques ou vendas com causalidade do roteiro; comparar formatos sob condições equivalentes.

Arquitetura lógica sugerida dentro de campaign-content/_shared: product-facts, commercial-strategy, creative-library, script-direction, review, validation e provider adapter. Nomes são sugestões; não duplicar módulos existentes nem alterar outros consumidores sem auditoria. Reutilizar campaign-generator-prompts.ts para compilação e manter compatibilidade com ProductCampaign.tsx. Investigar importações compartilhadas com Publicações antes de mudar comportamento; isolar Produtos por contexto explícito se necessário, sem regressão nas outras ferramentas.

## 10. Plano de testes e aceitação

- Fixtures de vestuário, calçados, ferramenta, eletrônico, cozinha, eletrodoméstico, beleza, bolsa e veículos; casos com uma foto, várias fotos, texto ausente, variantes divergentes, preço ambíguo e instrução maliciosa em dados.
- Testar modo apresentador e narração externa, durações 6/7/8/10, fala editada, mudança de referências e dados.
- Verificar saída com fato inventado, ausência de evidência, fala longa, ação incoerente e revisão indisponível; garantir que não seja aprovada indevidamente.
- Testar cada adaptador, limites de caracteres, fala exata, fidelidade e preservação da ação; regressão de fallback e proteção de credenciais.
- Testar conta de avaliação e demais usuários sem mudar permissões ou liberar créditos.
- Comparar antes/depois com mesmos produtos e referências; revisão humana cega quando viável; registrar ganhos e regressões sem inventar taxa de conversão.
- Medir quantidade de chamadas, tokens, tempo, fallback e falhas; testes simulados não substituem avaliação de anúncios reais.
- Não disparar geração paga, robô ou publicação de vídeo sem autorização específica. Separar aceite do roteiro/prompt do aceite audiovisual real.

## 11. Avaliação qualitativa inicial

Notas subjetivas da auditoria estática, não benchmarks: análise visual 7/10; proteção contra invenções 7/10; estratégia 3/10; persuasão 4/10; atuação 4/10; ritmo 3/10; adaptação de plataforma 6/10; auditoria de qualidade 2/10. Reavaliar após testes reais.

## 12. Escopo, dependências e decisão

Não reconstruir sistema. Preservar API Shopee, galeria, sincronização FULL/DELTA, pesquisa e paginação (correção separada), Modal, Google Flow, Dreamina, YouTube Create, robôs, Histórias, Publicações, Mercado Livre, interface, autenticação, credenciais, créditos e conta de avaliação. Alterações restritas ao motor comercial e adaptadores necessários. A implementação de código e testes pode ser feita via GitHub/Supabase quando ferramentas e permissões estiverem disponíveis, sem dependência intrínseca do Work; validação visual real exige ambiente de geração, acesso e autorização de consumo. Não há previsão de execução assíncrona. Nesta etapa somente documentação; nenhum código funcional, deploy ou teste real efetuado.

## 13. Implementação iniciada — etapa 1

Branch `feat/roteiro-produtos-base-factual`: normalização de fatos declarados (origem, ID, campo, limites e conflito de tensão), contexto estruturado Shopee, distinção de variantes anunciadas, preço sem verificação ao vivo e modo de apresentação; seleção prioriza fotos de produto e reserva espaço para imagens manuais; limite de upload adicional alinhado a 2 MB. Compatibilidade de entrada antiga preservada. Três testes novos de normalização e integração simulada. Ainda não há confirmação de CI, publicação, validação de fatos independente ou testes reais de geração. As origens catalog/seller/user são declaradas pelo cliente e não certificadas; não representam prova independente. Sem alteração em robôs, catálogo, permissões ou infraestrutura.

## 14. Etapa 2 — motor criativo inicial

Implementado `commercial-strategy.ts` com formatos, ganchos, critérios de argumento único, direção por categoria, planejamento temporal proporcional à duração e modo de apresentação. Integrado somente ao contexto estruturado Shopee; saída e provedores existentes mantidos. Três testes adicionais de instruções, duração e direção. Ainda não há contrato estruturado de saída editorial nem diretor revisor independente; a estratégia é uma orientação de prompt, não comprovação de qualidade. CI e publicação pendentes.

## 15. Etapa 3 — diretor revisor inicial

Implementado `commercial-review.ts` e segunda chamada multimodal editorial para o contexto Shopee. Reaproveita o provedor que leu as imagens, recebe rascunho, fotos e evidências, corrige conteúdo e mantém o formato atual. Uma única tentativa de revisão, com orçamento de até 20s e limite de 65s a partir do início das chamadas; sem cascata adicional. Validação determinística de quantidade de palavras, presença da fala nos dois prompts e hashtag de publicidade. Se a revisão falhar, a análise retorna erro e a edição manual existente continua disponível; não declara aprovação. Revisão é uma segunda inferência, não garantia factual independente. Testes simulados de correção, rejeição e falha sem repetição; CI ainda não confirmado. Adaptadores de plataforma e validação audiovisual real pendentes.

## 16. Etapa 4 — compilação de prompts revisados

Diretor exige direção visual completa (1800 caracteres) e compacta (220), separadas da fala. Adaptador específico de Shopee revisado compila identidade, produto, direção e fala atual, sem bíblia redundante nem dois idiomas concatenados; YouTube recebe direção compacta e limite 900, Dreamina 4000 e Flow 12000. Caminho manual/legado preservado. Três testes de compilação adicionados, fixtures de revisão atualizadas. Ainda não executados; validação de coerência semântica e áudio real pendente. Alterações de duração/referências/apresentador após análise ainda exigem verificação adicional; não há garantia de ausência de toda fala indireta no texto gerado. Sem publicação.

## 17. Simplificação do analisador Shopee em 13/12/2026

O PR #85 forneceu o contrato enxuto e o orçamento de imagens. A implementação aproveita esse trabalho e corrige a integração com os provedores. Um objeto JSON válido recebido por HTTP 200 ainda precisa conter campos e tipos válidos. Nos testes, respostas anteriores vieram sem texto ou em formato incompatível com o contrato.

- **IA de criação.** Uma chamada lê foto principal, até um ângulo complementar e dados normalizados por origem. Gera descrição, benefícios, fala, legenda, hashtags e uma direção visual. Groq, OpenRouter gratuito e Gemini são as opções de criação. A imagem original segue disponível na galeria. A análise recebe cópias JPEG de até 1024 pixels no maior lado, com qualidade inicial de 85% e orçamento combinado de 2 MiB antes de Base64.
- **Diretor.** Recebe as observações, os dados do produto e o rascunho em texto. Retorna somente os campos corrigidos. Usa um modelo de texto do Groq separado do modelo visual e pode recorrer ao OpenRouter ou ao Gemini conforme o resultado das tentativas anteriores. O fluxo tem até três tentativas de criação, duas de revisão e orçamento de até 65 segundos. Quando nenhum revisor responde com conteúdo válido, o rascunho fica disponível para revisão manual.
- **Compilação.** Código reaproveita direção, apresentação e fala editável para produzir um único prompt por plataforma. Para YouTube Create a direção é compactada e o limite é 900 caracteres. Dreamina tem limite de 4000 e Flow, 12000. A aprovação manual permanece na interface existente.

### Evidência do ambiente de produção

No popup **Ver produto** de uma conta comum, a versão v133 retornou que as APIs não conseguiram criar o roteiro do Gaabor. Em uma comparação controlada com as mesmas duas fotos, essa versão criou um rascunho em 20,3 s, via Groq, e a revisão falhou. Na mesma rodada, o OpenRouter respondeu HTTP 200 com término por limite e zero caracteres de texto. Dos 2500 tokens de conclusão, 2498 eram de raciocínio. Os logs também mostraram HTTP 413 e 429 no Groq e falhas HTTP 503 e timeout no Gemini. Em um teste com a implementação inicial do PR #85, o Gaabor ficou sem roteiro após 34,3 s.

Na versão simplificada, o pedido de criação do Gaabor ficou em cerca de 276 kB com as mesmas duas fotos. O pedido de revisão observado ficou entre 2 e 3 kB, sem anexos. A redução de transferência foi maior na revisão. A primeira chamada continua dominada pelas imagens.

### Resultado do candidato em testes controlados

A rodada usou imagens reais de anúncios Shopee, o código candidato para análise e o compilador da aplicação. O cronômetro cobre criação e revisão no backend. Os seis casos retornaram conteúdo marcado como revisado e os três prompts finais. Esse estado indica que houve uma resposta válida do Diretor. O aceite editorial foi conferido separadamente.

| Produto | Duração | Fotos | Tempo | Tokens de criação / revisão | Caracteres em Flow / YouTube / Dreamina |
|---|---:|---:|---:|---:|---:|
| Aspirador Gaabor 2 em 1 | 8 s | 2 | 8,38 s | 2702 / 741 | 556 / 556 / 556 |
| Potes Electrolux | 10 s | 2 | 5,75 s | 2593 / 606 | 514 / 514 / 514 |
| Kit de polos | 7 s | 1 | 2,24 s | 1920 / 752 | 534 / 534 / 534 |
| Furadeira Nakasaki | 8 s | 1 | 1,76 s | 1853 / 683 | 568 / 561 / 568 |
| Fone sem fio M10 | 6 s | 1 | 2,32 s | 1826 / 631 | 537 / 537 / 537 |
| Escova com dispenser | 10 s | 1 | 1,91 s | 1836 / 692 | 584 / 576 / 584 |

No Gaabor, o tempo caiu de 20,3 s para 8,4 s na comparação controlada com as mesmas referências. A criação usou OpenRouter depois de um 429 do Groq visual. O Diretor usou Groq com sucesso. O mesmo fallback funcionou no Electrolux. Em outras rodadas, o OpenRouter também retornou respostas estruturalmente inadequadas. O Gemini em teste individual não respondeu no limite de 13 s e apresentou HTTP 503 em rodadas anteriores. Os totais da tabela contabilizam as respostas bem-sucedidas medidas, com métricas dos respectivos provedores.

### Aceite e publicação

A revisão do candidato ainda aprovou “este aspirador coleta tudo” no Gaabor e omitiu o convite para conferir o anúncio em parte da amostra. Uma rodada do utensílio previa limpeza em segundos. A última rodada melhorou a direção ao mostrar o acionamento manual do dispenser. A fidelidade comercial e a estabilidade em novas tentativas ainda impedem promover a versão para produção. O frontend e a Edge Function de produção permanecem na versão anterior.

A suíte automatizada passou com 586 testes. Typecheck de frontend e Edge, lint e build estático passaram. O lint registrou 33 avisos já presentes no projeto. A inspeção terminou nos prompts. Nenhum executor foi iniciado e nenhum vídeo foi gerado.

## 18. Redefinição da inteligência comercial — decisão de 13/12/2026

**Diretriz vigente:** esta seção substitui, para a fase atual, as propostas editoriais anteriores de bibliotecas obrigatórias de ganchos, formatos, pontuações, planejamento rígido e geração simultânea de fala e direção visual. As seções anteriores permanecem como histórico, não como instruções cumulativas para as IAs.

### 18.1 Experimento comercial isolado realizado pelo Work

Foram realizadas 18 chamadas reais, duas por produto e provedor, sem fallback ou retentativa. Cada modelo recebeu a mesma foto principal e o mesmo título de cada anúncio, com a instrução de criar uma fala comercial atrativa de 10 segundos e despertar o desejo de posse como conquista. Não houve direção audiovisual, revisão, geração de vídeo ou publicação.

| Provedor / modelo | Respostas | Observação |
|---|---:|---|
| Groq / qwen/qwen3.8-27b | 5/6 | Respostas geralmente rápidas; fala ainda técnica e genérica; HTTP 429 em uma chamada |
| OpenRouter / nvidia/nemotron-3.5-super-vl:free | 6/6 | Maior disponibilidade nesta amostra; falas excessivamente longas (31–86 palavras), promessas e detalhes não sustentados |
| Gemini / gemini-3.8-flash | 1/6 | Timeouts, HTTP 503 e 429; amostra insuficiente para avaliar criatividade |

Anúncios: Gaabor 2 em 1 (853344905/20541183898), potes Electrolux (1526836548/22998524934) e kit de polos (1748586299/58257476749). Fonte: relatório do experimento fornecido pelo usuário. A avaliação editorial do usuário rejeitou a qualidade geral: falas robotizadas, centradas na descrição do anúncio, com pouca identificação com situações reais. A expressão "excelente conquista" induziu alguns modelos a empregar literalmente termos como conquista, vitória e sucesso. Nenhum vencedor comercial foi escolhido. Taxa de resposta não equivale a qualidade ou conversão.

### 18.2 Conceito comercial aprovado para o próximo teste

Publicidade conversacional em primeira pessoa, estilo UGC interpretado: partir de uma necessidade, dificuldade ou desejo real do consumidor; mostrar o produto como solução e despertar vontade de tê-lo. Vender a experiência e a transformação cotidiana, não recitar especificações. Primeira pessoa não autoriza fabricar depoimentos reais, experiência comprovada inexistente ou benefícios sem sustentação. Não tornar pergunta inicial, reclamação, CTA específico ou estrutura narrativa fixa obrigatórios.

Referência de estilo dada pelo usuário para o Gaabor (exemplo criativo, não comprovação de experiência pessoal): “Nossa como eu ficava irritado tentanddo limpar cada cantinho com a vassoura? Com esse aspirador, Ficou muito mais prático e rapido.”

A fala é a base da futura direção audiovisual. Cenário, demonstração, ângulos, atuação e movimentos devem surgir em função da mensagem comercial selecionada e das referências reais do produto, não de um motor independente que possa contradizê-la. Separar responsabilidades não significa desconectar seus resultados nem obrigar múltiplas chamadas em produção.

### 18.3 Instrução única do próximo experimento

> Atue como um especialista em publicidade digital e comportamento do consumidor.
>
> Analise as imagens e informações do produto e identifique uma necessidade, dificuldade ou desejo real do consumidor.
>
> Crie uma fala publicitária em primeira pessoa, com linguagem espontânea e envolvente, mostrando como o produto pode facilitar ou melhorar uma situação cotidiana.
>
> Faça o público se identificar com a situação e sentir vontade de ter o produto.
>
> Utilize as características reais do produto.
>
> Retorne somente a fala, em português brasileiro, para um vídeo de 10 segundos.

Substituir a instrução anterior, não concatená-la. Não fornecer exemplos ao modelo nesta rodada para evitar indução a copiar uma fórmula. Avaliar depois da geração: naturalidade, identificação, desejo de compra, fidelidade e adequação ao tempo. Esses critérios são de avaliação humana, não uma nova lista de regras para a IA.

### 18.4 Próximo teste e sequência de trabalho

Proposta: repetir a comparação inicialmente com Groq e OpenRouter, mesmos três anúncios, mesmas referências e duas chamadas independentes por produto/provedor (12 chamadas), registrando texto original, modelo efetivo, palavras, tempo e erros. Gemini pode ficar temporariamente fora por instabilidade observada. Não fazer fallback, retentativas excessivas, correções automáticas ou revisão das falas nesta etapa. Preferir avaliação cega quando possível. Teste ainda não executado.

1. Escolher a inteligência comercial com base em falas reais satisfatórias.
2. Somente após aprovação, testar direção audiovisual condicionada à fala escolhida, às imagens e aos dados do produto.
3. Harmonizar fala, ambiente, demonstração e atuação; avaliar se revisão adicional é realmente necessária.
4. Compilar o prompt conforme plataforma, mantendo a fala aprovada e os limites técnicos no código quando possível.

Preservar os ganhos técnicos do candidato PR #88 como referência (compressão, menor transferência e revisão textual), sem presumir aprovação editorial ou publicar o candidato nesta fase. Não avançar para audiovisual, alterar código funcional ou gerar vídeos durante o experimento comercial. Evitar novas regras sem deficiência demonstrada; interromper ajustes quando não trouxerem ganhos relevantes. Escopo exclusivamente analisador de Produtos Shopee; demais integrações e executores permanecem intactos.

