# Histórias — Manual funcional e técnico do Meu Vendedor

> Registro do estado do código em **22/11/2026**. Este documento descreve a implementação inspecionada no repositório, não garante que o último deploy tenha passado. Consulte o GitHub Actions para a situação de produção.

## 1. Objetivo e escopo

O módulo **Histórias** organiza a criação de narrativas curtas, com duração-alvo de **2 minutos**, divididas em **12 cenas de 10 segundos**. O usuário define tema, estilo e elenco, gera ou edita o roteiro, prepara prompts por cena e leva esses prompts e as imagens de referência para ferramentas externas de geração de vídeo. A interface trabalha com **uma cena por vez**, para permitir revisão, correção e produção incremental.

**Importante:** gerar roteiro/prompt não significa gerar ou publicar um MP4. O fluxo editorial atual não deve ser confundido com o robô separado de Google Flow nem com o Estúdio de vídeos de produtos. Os dados legados de vídeos não são apagados automaticamente por este módulo.

## 2. Caminho do usuário

1. Abrir **Histórias → Temas**.
2. Escolher o **tipo de personagens**: **Frutinhas**, **Infantil** ou **Pessoas com cabeça de fruta**.
3. Definir o assunto/tema, gênero e quantidade de sugestões (a interface trabalha com geração em lotes, com limite definido no fluxo).
4. Gerar sugestões, revisar, salvar as desejadas e consultar a biblioteca de temas pelos filtros. É possível marcar e excluir temas, mediante confirmação; roteiros já criados são tratados separadamente.
5. Selecionar o tema e os **quatro personagens** do elenco, com apoio da biblioteca de personagens e de imagens de referência.
6. Criar ou reabrir o roteiro. A implementação procura reutilizar um projeto existente quando as identidades do elenco coincidem; criar outra versão exige confirmação explícita.
7. Gerar o roteiro em blocos ou editar manualmente as **12 cenas**, uma por vez. Cada cena contém título, ambiente, ação, personagens, falas e transição.
8. Revisar o roteiro, salvar rascunhos e aprovar quando as cenas estiverem completas.
9. Escolher a plataforma de prompt para cada cena, revisar o texto, copiar e baixar as referências visuais pertinentes.
10. Produzir os vídeos na ferramenta escolhida, fora do fluxo editorial, conforme a disponibilidade e as limitações da plataforma.

## 3. Temas

- O módulo mantém tema/assunto, gênero, sinopse, estilo visual dos personagens e sinalização de tema salvo.
- As sugestões geradas ficam em uma etapa de **revisão** antes de serem gravadas definitivamente.
- A biblioteca oferece filtros de assunto, gênero, busca, estilo e favoritos/salvos.
- A exclusão de temas selecionados pede confirmação; não deve ser interpretada como exclusão de todos os roteiros associados.
- O backend usa uma chave específica para a geração de temas, separada das chaves de roteiro e imagem.

## 4. Elenco e imagens

### Quatro personagens iniciais

A história é estruturada em torno de **quatro personagens escolhidos no início**. Cada ficha do personagem pode conter nome, papel, descrição visual, voz, caminho da imagem de referência e prompt de imagem.

A biblioteca permite cadastrar/reutilizar personagens, associar imagens, renomear, fazer upload e baixar imagens de referência privadas. O código aceita imagens **PNG, JPEG e WebP** e valida tipo/tamanho nos pontos de upload. A imagem opcional gerada por IA exige configuração e autorização próprias.

### Personagens por cena

Uma cena pode conter **2, 3 ou 4 personagens** do elenco. Na edição manual, a seção **Personagens presentes nesta cena (até 4)** exibe caixas de seleção para os quatro integrantes. Marcar um personagem inclui-o na cena; desmarcar remove-o da lista da cena. A escolha não deve modificar o elenco global.

A seção **Falas (Nome: texto)** permite editar as falas diretamente. Há também o seletor **Adicionar fala de um personagem**, que insere o nome escolhido como início de uma nova fala e inclui esse personagem entre os presentes, caso necessário. Depois de inserir o nome, o usuário precisa completar o texto da fala.

### Alterar personagem — substituição local

Na etapa de roteiro, acima da cena aberta, **Alterar personagem** tem apenas dois filtros e um botão:

- **Filtro superior — Personagem que vai entrar:** exibe os integrantes do elenco que **não** estão na cena atual.
- **Filtro inferior — Personagem que vai sair:** exibe os integrantes **presentes** na cena atual.
- **Trocar nesta cena:** substitui um integrante por outro **somente na cena aberta**, após confirmação.

A operação preserva os quatro personagens da história e as outras 11 cenas. No código atual, a troca atualiza a lista de participantes, os nomes dos falantes nas falas e referências textuais ao nome na ação. Os prompts persistidos da cena modificada são invalidados; os prompts das outras cenas não são excluídos por essa operação. É preciso revisar manualmente o sentido dramático, as falas e as descrições após a troca, pois a substituição de nome não reescreve semanticamente toda a narrativa.

**Limitação atual:** se todos os quatro personagens já estiverem na cena, não haverá personagem disponível no filtro superior. Nesse caso, use as caixas de seleção para retirar um participante primeiro. A interface de substituição local foi desenhada para trocar participantes, não para adicionar um quinto personagem.

## 5. Editor de roteiro manual

Cada cena contém:

| Campo | Finalidade |
| --- | --- |
| Título | Identificação da cena |
| Ambiente | Local e contexto visual |
| Ação | O que acontece durante os 10 segundos |
| Falas | Linhas no formato `Nome: texto` |
| Personagens presentes | Seleção dos integrantes do elenco |
| Transição | Continuidade com a cena seguinte |

A edição preserva o texto digitado enquanto o usuário trabalha; há validações para falas incompletas antes de salvar ou preparar prompts. A interface mostra a contagem de palavras e o alvo de duração. O botão de continuação avança na revisão sem regenerar automaticamente todo o roteiro.

O roteiro pode ser salvo como **rascunho parcial**; a aprovação exige que as cenas necessárias estejam preenchidas. A geração automática de cenas é dividida em blocos persistidos para evitar perder todo o trabalho após uma falha de provedor. Não é necessário chamar a IA novamente apenas para revisar ou corrigir uma cena.

## 6. Geração de temas, roteiros e imagens por IA

O código da Edge Function `supabase/functions/story-studio/index.ts` define atualmente:

| Função | Modelo configurado no código | Segredo |
| --- | --- | --- |
| Temas | `gemini-3.5-flash-lite` | `HIST_TEMA_GEMINI_API_KEY` |
| Roteiros | `gemini-3.5-flash-lite` | `HIST_ROTEIRO_GEMINI_API_KEY` |
| Imagem opcional de personagem | `gemini-3.1-flash-lite-image` | `HIST_IMAGEM_GEMINI_API_KEY` |

**Atenção:** o modelo de roteiro acima é o que consta no código inspecionado, mesmo que registros históricos mencionem outros modelos. A geração paga de imagem também requer `HIST_IMAGEM_API_PAGA_AUTORIZADA=true`; sem isso, o usuário deve usar upload manual. Não registrar chaves reais neste documento.

O backend contém tratamento de erros de autenticação, indisponibilidade, limite/cota, timeout e retorno inválido. O frontend apresenta mensagens específicas e, em determinadas falhas, impõe espera antes de nova tentativa. Evitar repetições automáticas que consumam cota.

## 7. Prompts e plataformas

O usuário pode preparar prompts para **YouTube Create**, **Google Flow** e **Dreamina**. A seleção pode variar por cena; os prompts são revisáveis, copiáveis e armazenados por projeto, número da cena e plataforma.

### YouTube Create

- O código define **limite absoluto de 900 caracteres**, com alvo interno de aproximadamente 850.
- As instruções visuais devem ser preferencialmente em inglês, mantendo as **falas em português brasileiro**.
- A identificação de imagens anexadas é feita pela **ordem dos anexos** e pelo nome do personagem correspondente, por exemplo `Image 1 = Tião`; não se deve presumir que a plataforma interpretará o nome original do arquivo.
- O usuário anexa as imagens na ferramenta externa; o prompt, por si só, não realiza o upload.
- A geração local prepara microações por clipe e verifica personagens faltantes. Se uma cena tiver elenco ou falas incompatíveis, revisar antes de copiar.

### Google Flow e Dreamina

O módulo mantém guias e formatos de prompt próprios dessas plataformas. A criação e a execução do vídeo dependem da ferramenta externa e das integrações específicas disponíveis. Não afirmar que o módulo Histórias publica automaticamente vídeos nessas plataformas.

### Invalidação e revisão

A alteração de personagem em uma cena invalida seus prompts antigos persistidos. O usuário deve **preparar novamente o prompt da cena alterada** e conferir se imagens, nomes, ações e falas estão coerentes. O editor permite editar e salvar prompts; a cópia do prompt não substitui o salvamento das alterações de roteiro.

## 8. Persistência, autenticação e privacidade

O frontend usa autenticação Supabase e restringe consultas e gravações ao usuário autenticado. Principais recursos:

- `mv_story_topics`: temas e suas propriedades.
- `mv_story_projects`: projetos, elenco, cenas, estado do roteiro e datas de atualização.
- `mv_story_characters`: biblioteca de personagens e referências.
- `mv_story_prompts`: prompts por projeto, cena e plataforma.
- Storage `mv-story-images`: arquivos privados de referência, acessados por URLs assinadas quando necessário.

As operações críticas verificam o projeto e o usuário. O backup de código **não** inclui automaticamente registros do Postgres, imagens do Storage, chaves/segredos, configurações do painel Supabase nem arquivos MP4 externos.

## 9. Arquitetura e arquivos principais

- `src/components/stories/StoriesStudio.tsx`: interface, estados, edição manual, seleção de elenco, upload, prompts, chamadas ao Supabase e navegação entre cenas.
- `src/lib/stories/workflow.ts`: tipos e funções editoriais locais, formatos de prompt, limites, contagens e utilitários. Não gera mídia diretamente.
- `supabase/functions/story-studio/index.ts`: endpoint autenticado de geração e diagnóstico, com seleção de modelos e integração Gemini.
- `supabase/functions/story-studio/_shared/agents/`: instruções dos agentes de prompt.
- `tests/story-editorial.test.mjs`: testes da interface editorial.
- `tests/story-global-character-change.test.mjs`: testes de comportamento de troca de personagens; parte dos testes históricos cobre a função global auxiliar, mas a interface atual usa troca **por cena**.
- `historico.md`: registro cronológico das decisões e mudanças do projeto.

## 10. Validação e publicação

O repositório usa **GitHub Actions** para testes, lint, verificação de tipos e build/publicação. Uma alteração enviada à `main` **não equivale a publicação aprovada**. Conferir a execução de **Validate Histórias** e a execução de **Validate and deploy production**, incluindo os respectivos números e conclusões.

Falhas observadas no desenvolvimento recente incluíram:
- testes que ainda exigiam o antigo botão de troca global;
- remoção acidental da função `updateScene`, necessária ao editor manual;
- teste que ainda esperava o antigo campo de personagens separados por vírgula após sua substituição por caixas de seleção.

Esses casos motivaram commits de correção, mas cada novo commit deve passar por validação independente.

## 11. Cuidados para mudanças futuras

1. **Não alterar o robô separado de upload de imagens do Flow**, nem os arquivos específicos de imagem 1, 2 e 3, ao trabalhar em Histórias.
2. **Não substituir automaticamente personagens nas 12 cenas** ao editar uma única cena.
3. Manter os quatro personagens iniciais como elenco-base e permitir a presença de 2 a 4 por cena.
4. Preservar texto de falas em PT-BR e o limite de 900 caracteres do YouTube Create.
5. Evitar poluição visual: filtros compactos, imagens sem resumos longos de prompts à vista, uma cena por vez.
6. Não apagar vídeos antigos, projetos, personagens, imagens ou temas sem pedido explícito e confirmação adequada.
7. Atualizar testes junto com mudanças legítimas de interface; não reintroduzir recursos antigos só para satisfazer testes obsoletos.
8. Conferir erros de GitHub Actions antes de declarar sucesso ou publicação.
9. Registrar marcos e alterações importantes em `historico.md`.

## 12. Recuperação do momento documentado

Uma branch de backup deve apontar para o commit que contém este documento e o código correspondente. Para recuperar, abrir a branch de backup no GitHub, comparar com `main` e restaurar seletivamente os arquivos ou criar uma branch de trabalho a partir do snapshot. **Não fazer reset destrutivo da `main` sem verificar alterações posteriores.**

O snapshot preserva **o repositório Git**, não uma exportação completa do banco Supabase. Para backup integral do ambiente, são necessárias cópias independentes do banco, Storage, segredos e configurações de deploy, armazenadas com segurança.
