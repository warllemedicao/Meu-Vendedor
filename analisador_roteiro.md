# Analisador de roteiro — Produtos Shopee

Data: 13/12/2026. Documento de referência para o desenvolvimento exclusivo do analisador de Produtos. Complementa o histórico de experimentos em `roteiro_produtos.md`; não acumular instruções antigas no prompt ativo.

## 1. Escopo e decisão do responsável

Aproveitar os princípios funcionais observados na análise já concluída de Histórias, sem voltar a consultar, modificar, testar ou publicar aquele módulo. A partir deste registro, trabalhar exclusivamente em Produtos. Não copiar regras narrativas, personagens, memória de episódios, divisão em cenas ou dependências de Histórias. Preservar catálogo/API Shopee, Mercado Livre, Publicações, autenticação, credenciais, robôs e executores de vídeo.

Esta etapa documenta a arquitetura e a metodologia; não modifica código funcional nem produção.

## 2. Evidências da análise anterior

A inspeção já realizada do escritor de Histórias confirmou que o mesmo modelo Qwen usado em Produtos pode ser empregado com uma arquitetura diferente:

| Aspecto | Escritor de Histórias (referência já inspecionada) | Teste anterior de Produtos |
|---|---|---|
| Modelo | qwen/qwen3.8-27b | qwen/qwen3.8-27b |
| Temperatura | 0.6 | padrão da API |
| Limite de saída | 2000 tokens | 300 tokens |
| reasoning_effort | none | none |
| Instrução | system | user, junto aos dados |
| Dados | mensagem user separada | texto e imagem na mensagem user |
| Formato criativo | texto livre | fala com 18–25 palavras |
| Restrições técnicas | adaptação posterior | duração e palavras já na criação |

O adaptador técnico da referência usa GPT-OSS 120B, temperatura 0.1, reasoning_effort low e JSON estruturado. A criação e a adaptação são independentes. O compilador preserva as falas e verifica limites e referências; testes de isolamento impedem que o escritor receba regras de plataformas. A história original é preservada em falhas de adaptação.

Referências da inspeção concluída: creative/escritor.ts, creative/system-prompt.ts, technical/adaptar.ts, technical/prompt.ts, tests/story-creative-isolation.test.mjs, tests/story-literary-first.test.mjs, tests/story-multiprovider.test.mjs, tests/story-situational-dialogue.test.mjs e PR #65. Estes nomes são somente registro de procedência; não autorizam novos acessos ao módulo.

Não foi localizada a íntegra das inferências reais históricas que antecederam a escolha do escritor. Os parâmetros e testes de código são evidência verificável da estrutura, não prova de que esses parâmetros isoladamente causem melhor publicidade.

## 3. Princípios reaproveitáveis

- Isolar a criação comercial das regras técnicas de vídeo.
- Separar instrução estável dos dados variáveis e imagens do produto.
- Criar em texto livre, sem JSON ou formatos de plataformas na etapa experimental.
- Preservar a fala original, inclusive quando a adaptação falhar.
- Desenvolver ambiente, atuação e demonstração a partir da fala escolhida, não em paralelo sem vínculo.
- Usar configuração própria de criatividade e, se necessário, outra configuração/modelo para adaptação técnica.
- Validar limites verificáveis por código, sem transformar toda falha em regra criativa adicional.
- Manter testes de regressão de isolamento e integridade da fala.

## 4. Arquitetura-alvo exclusiva de Produtos

```text
Fotos + dados reais do anúncio
          ↓
Escritor comercial (criação livre)
          ↓
Fala comercial original preservada
          ↓
Avaliação editorial e de duração
          ↓
Adaptador audiovisual condicionado à fala
          ↓
Compilador específico da plataforma
```

A fala deve apresentar uma situação reconhecível, necessidade ou desejo e o produto como solução, em primeira pessoa, com português brasileiro natural. Não recitar especificações sem propósito, não inventar benefícios, não simular depoimentos reais como comprovados. Não tornar perguntas, gírias, exclamações ou CTA obrigatórios. A direção audiovisual deve mostrar o benefício que a fala comunica, respeitar as referências e evitar contradições. O compilador preserva literalmente a fala aprovada e aplica limites técnicos próprios da plataforma. A separação lógica não implica multiplicar chamadas sem necessidade.

## 5. Próximo experimento controlado

Preservar integralmente a última instrução comercial, sem acrescentar regras. Testar primeiro a configuração inspirada na referência como um conjunto, antes de mudar a instrução. Se houver ganho, isolar variáveis quando necessário; a mudança simultânea de parâmetros não identifica causalidade individual.

- Provedor: Groq; modelo qwen/qwen3.8-27b.
- Temperatura: 0.6; reasoning_effort: none; max_completion_tokens: 2000 (teto, não meta de consumo).
- System: instrução comercial abaixo.
- User: título/dados e foto principal do anúncio, sem outras instruções.
- Texto livre; sem response_format JSON, diretor, fallback ou reescrita.
- Mesmas referências dos três anúncios: Gaabor 20541183898, Electrolux 22998524934, polos 58257476749. Duas chamadas independentes por produto; seis chamadas iniciais. Registrar HTTP 429 sem insistência; não substituir silenciosamente modelo ou referências.
- Medir fala original, palavras, tempo, modelo efetivo, status, tokens se disponíveis e término da geração. Comparar naturalidade, situação concreta, valor comercial, primeira pessoa, fidelidade e duração com a melhor rodada anterior. Não apresentar avaliação editorial como conversão comprovada.

### Instrução comercial vigente para o experimento

> Atue como um especialista em publicidade digital e comportamento do consumidor.
>
> Analise as imagens e informações do produto e identifique uma necessidade, dificuldade ou desejo real do consumidor.
>
> Crie uma fala publicitária em primeira pessoa, com linguagem espontânea e envolvente, mostrando como o produto pode facilitar ou melhorar uma situação cotidiana.
>
> Faça o público se identificar com a situação e sentir vontade de ter o produto.
>
> Transforme as características reais do produto em benefícios percebidos pelo consumidor.
>
> Retorne somente a fala, em português brasileiro, com 18 a 25 palavras, para um vídeo de 10 segundos.

O intervalo de palavras permanece nesta rodada para evitar modificar também o prompt. Em rodada posterior, se houver motivo, avaliar duração como objetivo criativo e validar adequação separadamente. A contagem de palavras é aproximação, não garantia de duração falada.

## 6. Estado dos experimentos de Produtos

As rodadas anteriores demonstraram boa contextualização em algumas respostas e regressões ao alterar diversas instruções juntas. O limite de palavras reduziu extensão, mas não assegurou naturalidade. No teste direto de 12 chamadas via Supabase, Qwen retornou 2/6 falas e Nemotron 0/6; dez erros 429. Em seguida, 15 chamadas com alternativas: Gemini 3.1 Flash Lite retornou 3/3 falas curtas mas publicitárias convencionais; Gemini 2.5 Flash Lite 0/3 (404); Gemma 4 31B via OpenRouter 0/3 (429); Muse Ember 0/3 com teto 300 (respostas vazias por length), e 2/3 com teto 2000 (21 e 22 palavras, primeira pessoa, situações concretas; polos 429). Esses resultados não demonstram superioridade definitiva de nenhum modelo. O teto e a separação de mensagens precisam ser avaliados sem novas mudanças comerciais.

A função experimental isolada foi desativada, sem alteração no analisador de produção. Não expor credenciais nem usar chaves de outros módulos para contornar limites.

## 7. Sequência de trabalho

1. Validar experimentalmente o escritor comercial com a configuração acima.
2. Se resultados forem adequados, testar consistência em produtos diferentes; caso contrário, corrigir um ponto por vez preservando a melhor configuração conhecida.
3. Só depois desenvolver/testar o adaptador audiovisual a partir da fala aprovada e dos fatos visuais.
4. Integrar o compilador e as validações determinísticas, preservando edição, limites de plataforma e demais fluxos.
5. Validar regressões e publicar somente no escopo autorizado.

Não gerar vídeos durante testes de fala ou prompt. Não executar auditorias gerais nem reabrir Histórias. Não inserir regras sem necessidade demonstrada. Este documento é a referência de trabalho para o analisador de Produtos; `roteiro_produtos.md` conserva o histórico.

## 8. Resultado do teste da configuração criativa — 13/12/2026

Seis chamadas reais à Groq com Qwen 3.8 27B, temperatura 0.6, reasoning_effort none, teto 2000 tokens, instrução integral em system e título JSON + foto principal em user. Sem revisão ou fallback. Duas respostas HTTP 200 e quatro HTTP 429; retry-after de 18 segundos nos quatro erros. Ordem intercalada por produto.

| Produto | Tentativa | Fala original | Palavras | Tempo | Tokens entrada/saída | Status |
|---|---|---|---:|---:|---|---|
| Gaabor | 1 | Cansada de lutar com aspiradores pesados? Esse é leve, potente e limpa tudo, do chão ao sofá, em segundos. | 19 | 1,17 s | 1464/30 | 200 |
| Electrolux | 1 | Chega de comida mofando na geladeira. Com essa kit de doze potes herméticos, meu armazenamento ficou organizado e tudo durou muito mais tempo. | 23 | 0,51 s | 1452/35 | 200 |
| Polos | 1 | — | — | 0,08 s | — | 429 |
| Gaabor | 2 | — | — | 0,60 s | — | 429 |
| Electrolux | 2 | — | — | 0,10 s | — | 429 |
| Polos | 2 | — | — | 0,08 s | — | 429 |

Avaliação: duração textual dentro do intervalo nas duas respostas; contexto de uso presente; primeira pessoa ausente no Gaabor e parcial no Electrolux; erro de concordância (“essa kit”), promessas absolutas ou não verificadas e linguagem comercial convencional persistem. A amostra é insuficiente para demonstrar ganho da configuração. Os 2000 tokens são teto e não consumo: saídas reais de 30 e 35 tokens. Próximo teste deve respeitar o intervalo de limitação indicado pela API e preservar a configuração antes de alterar o prompt. Sem retentativas nesta rodada. Função experimental desativada após execução. Nenhuma alteração funcional ou acesso ao módulo Histórias.

## 9. Teste de primeira pessoa durante o uso — 13/12/2026

Única mudança na instrução comercial: substituir o terceiro parágrafo por “Crie uma fala publicitária em primeira pessoa, como se o apresentador estivesse utilizando o produto e contando espontaneamente o benefício que ele trouxe para sua rotina.” Demais parágrafos preservados. Qwen 3.8 27B, temperatura 0.6, teto 2000 tokens, reasoning_effort none, system separado de user com título e foto. Seis chamadas reais intercaladas, com pausa de 20 s entre chamadas, sem fallback, revisão ou retentativa. 

| Produto | Tentativa | Fala original | Palavras | Tempo | Tokens entrada/saída | Status |
|---|---|---|---:|---:|---|---|
| Gaabor | 1 | Chega de arrastar aspirador pesado. Com esse modelo vertical, limpo a casa toda sem cansaço, e a força da sucção impressiona. | 21 | 2,29 s | 1467/35 | 200 |
| Electrolux | 1 | Chega de comida estragando no fundo da geladeira! Com esses potes herméticos, minha despensa ficou organizada e os alimentos duram muito mais tempo frescos. | 24 | 0,46 s | 1455/37 | 200 |
| Polos | 1 | Chega de repetir a mesma camiseta. Com esse kit, você acorda pronto, com estilo e conforto, sem o estresse de escolher o que vestir. | 24 | 0,56 s | 1464/33 | 200 |
| Gaabor | 2 | Cansada de se cansar limpando? Esse aspirador leve transformou minha faxina. Com sucção forte, limpo tudo em segundos, sem esforço. | 20 | 0,90 s | 1467/35 | 200 |
| Electrolux | 2 | — | — | 0,09 s | — | 429 (Retry-After: 971 s) |
| Polos | 2 | — | — | 0,09 s | — | 429 (Retry-After: 957 s) |

Avaliação: quatro respostas válidas; todas entre 18 e 25 palavras; três incluem primeira pessoa, embora duas alternem com interpelação ao público ou abertura impessoal. Três começam com “Chega de”. Persistem linguagem publicitária convencional, pouca variedade, exageros e benefícios não verificados. Amostra insuficiente para atribuir ganho causal exclusivamente ao prompt. Não aprovar para produção ainda. A nova instrução fica registrada como candidata, não como regra acumulada. A API indicou limitação mais longa no fim da rodada; não insistir nesta execução. Função experimental desativada; nenhuma mudança funcional em produção ou acesso a Histórias.

## 10. Teste de experiência natural — 13/12/2026

Substituição exclusiva do terceiro parágrafo: “Crie uma fala em primeira pessoa, como alguém utilizando o produto e compartilhando naturalmente sua experiência durante uma situação cotidiana.” Demais instruções e parâmetros da seção 9 preservados. Planejadas seis chamadas intercaladas com intervalo de 20 segundos e interrupção ao primeiro 429. A primeira chamada real (Gaabor, tentativa 1) retornou HTTP 429 em 0,43 s, Retry-After 386 s. As demais cinco não foram executadas. Nenhuma fala gerada; não há evidência para julgar a qualidade da alteração. Função experimental desativada. Nenhuma mudança funcional em produção ou acesso a Histórias.

## 11. Retomada do teste de experiência natural — 13/12/2026

Mesma instrução e configuração da seção 10, Qwen 3.8 27B, temperatura 0.6, teto 2000 tokens, reasoning_effort none, system separado dos dados e foto em user, intervalo de 20 segundos, interrupção no primeiro 429. Sem fallback, revisão ou retentativas.

| Produto | Tentativa | Fala original | Palavras | Tempo | Tokens entrada/saída | Status |
|---|---|---|---:|---:|---:|---|
| Gaabor | 1 | Aquele peso no braço acabou. Agora, com essa sucção forte e leveza, limpo o chão e o sofá sem nem perceber o esforço. | 23 | 1,34 s | 1458/34 | 200 |
| Electrolux | 1 | Chega de comida estragando na geladeira. Com esses potes herméticos, meus alimentos ficam frescos por muito mais tempo, organizando minha rotina. | 21 | 0,63 s | 1446/34 | 200 |
| Polos | 1 | — | — | 0,13 s | — | 429 (Retry-After: 588 s) |

As três segundas tentativas não foram executadas. As duas falas contêm primeira pessoa e respeitam o intervalo de palavras, mas permanecem formulações publicitárias convencionais e afirmações de benefício não verificadas. Amostra insuficiente para concluir ganho causal ou aprovar a instrução. Preservar a candidata para avaliação adicional; não adicionar regras cumulativas. Função experimental desativada; nenhuma alteração funcional em produção ou acesso a Histórias.

## 12. Aprovação editorial pelo responsável e teste com produtos inéditos — 13/12/2026

O responsável aprovou a instrução e o estilo da seção 11, determinando expressamente que não sejam modificados. Esta decisão prevalece sobre a recomendação anterior de alteração da frase inicial. Preservar a instrução integral, inclusive o papel de especialista em publicidade digital e comportamento do consumidor, e a configuração Qwen 3.8 27B, temperatura 0.6, teto 2000 tokens, reasoning_effort none, mensagens system/user separadas. Aprovação do estilo não equivale à autorização de publicação.

Novas referências reais do catálogo Shopee selecionadas para ampliar a diversidade de usos:

| Produto | Item ID | Resultado |
|---|---|---|
| Mochila executiva para notebook | 13714442123 | HTTP 429, 0,82 s, Retry-After 314 s |
| Sandália Anabela Nobuck | 10600935770 | Não executado |
| Ventilador de mesa Mondial VSP-30-B | 15848213372 | Não executado |
| Mochila profissional delivery 45 L | 11586619166 | Não executado |

Cada teste usa o título e a foto principal cadastrados no catálogo. Planejada uma chamada por produto, com espaçamento de 20 s e interrupção ao primeiro 429. Não houve fala nesta rodada. Não mudar o prompt para resolver limitação de API. Função experimental desativada; nenhum acesso ou alteração em Histórias; analisador de produção intacto.

## 13. Retomada com novos produtos — 13/12/2026

Instrução aprovada e parâmetros da seção 12 integralmente preservados. Chamadas reais Groq com título e foto principal, intervalo de 20 segundos e interrupção ao primeiro 429.

| Produto | Fala original | Palavras | Tempo | Tokens entrada/saída | Status |
|---|---|---:|---:|---:|---|
| Mochila executiva para notebook | Cansada de mochilas que desabam e não aguentam meu notebook? Essa é reforçada, espaçosa e me dá total segurança no dia a dia. | 23 | 1,10 s | 1447/37 | 200 |
| Sandália Anabela | — | — | 0,09 s | — | 429 (Retry-After: 1131 s) |
| Ventilador Mondial | — | — | — | — | Não executado |
| Mochila delivery | — | — | — | — | Não executado |

Uma fala válida em produto inédito. Há contextualização e primeira pessoa, mas abertura pouco natural e promessa absoluta não verificada (“total segurança”). Não modificar a instrução aprovada; amostra ainda incompleta. Nenhuma alteração funcional, nenhum acesso a Histórias. Função experimental encerrada.

## 14. Teste de primeira pessoa integral — 13/12/2026

Após o responsável identificar a pergunta publicitária na fala da mochila, substituiu-se exclusivamente o terceiro parágrafo por: “Crie uma fala inteiramente em primeira pessoa, como alguém utilizando o produto e contando naturalmente sua própria experiência, sem fazer perguntas ao público.” Demais instruções e parâmetros preservados. Planejado teste com mochila executiva, sandália Anabela e ventilador Mondial, intervalo de 20 s. A primeira chamada real (mochila) retornou HTTP 429 em 0,81 s, Retry-After 528 s. Outras duas não executadas. Nenhuma fala retornada; candidata ainda não validada. Função experimental desativada, nenhuma alteração funcional em produção ou acesso a Histórias.

## 15. Diagnóstico confirmado de cota Groq — 13/12/2026

Diagnóstico real: requisição textual mínima HTTP 200, limite RPD 1000, restante 999, TPM 8000, restante 7909. Teste multimodal com instrução da seção 14 intacta, teto de saída reduzido de 2000 para 100, temperatura 0.6, reasoning_effort none:

- Mochila: HTTP 200, 1,80 s, 23 palavras, 1450/34 tokens. Fala original: “Cansada de mochilas que rasgam e não cabem meu notebook? Essa é resistente, espaçosa e me dá total segurança no dia a dia.” Ainda descumpre a proibição de perguntas ao público.
- Sandália: HTTP 429, 0,11 s. Erro estruturado rate_limit_exceeded, tokens per day (TPD), limite 200000, usado 199954, solicitado 2248, retry-after 952 segundos. TPM restante 6967, RPD restante 998. Ventilador não executado.
- Causa confirmada: cota diária de tokens da organização/modelo, não RPM ou TPM nesta rejeição. Não inferir consumo exclusivo de Produtos; a cota é compartilhada conforme organização. Redução de teto não elimina a cota. Não rotacionar chaves para contornar limites.
- Correção operacional: teto experimental 100, captura dos cabeçalhos e erro estruturado, interrupção no primeiro 429, sem repetição antes de Retry-After. Registrar bloqueio até o prazo informado; não confundir cabeçalhos de TPM/RPD com TPD. Preservar prompt e referências. Para disponibilidade garantida, não há solução local que aumente a cota; avaliar capacidade contratada ou fallback explicitamente identificado e validado, sem mudança silenciosa de modelo. Fonte: https://console.groq.com/docs/rate-limits.
- Função experimental encerrada. Produção e Histórias não alteradas.

## 16. Novos produtos com a instrução aprovada da seção 11 — 13/12/2026

Retomado exatamente o prompt da seção 11, conforme pedido de preservar o estilo aprovado e variar somente os produtos. Parâmetros: Qwen 3.8 27B, temperatura 0.6, reasoning_effort none, teto operacional de 100 tokens da seção 15, instrução system separada de título e foto em user. Intervalo de 20 s, interrupção ao primeiro 429. Sem revisão, fallback ou reescrita.

| Produto | Fala original | Palavras | Tempo | Tokens entrada/saída | Status |
|---|---|---:|---:|---:|---|
| Sandália Anabela | “Essa sandália é perfeita: uso o dia todo sem dor, e o estilo com franjas me deixa linda em qualquer lugar.” | 21 | 0,47 s | 1443/29 | 200 |
| Ventilador Mondial | Esqueci de ligar o ar-condicionado no trabalho. Com esse ventilador na mesa, o ar forte das seis pás me salvou do sufoco do calor. | 24 | 0,49 s | 1452/36 | 200 |
| Mochila delivery | — | — | 0,10 s | — | 429 |

Erro confirmado TPD: limite 200000, usado 198455, solicitado 2277, retry-after 317 s. Duas falas em primeira pessoa sem perguntas; ventilador apresenta situação concreta, sandália contém promessa de conforto não comprovada. Não acrescentar regras nem modificar prompt nesta rodada. Função experimental encerrada. Nenhuma alteração funcional ou acesso a Histórias.
