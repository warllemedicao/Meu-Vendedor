# yt_diretor.ts — documentação técnica

Fonte: [yt_diretor.ts](./yt_diretor.ts). Referência da implementação analisada: `ab31185b079bd97715cc649167ae6264e5ccc181` (08/12/2026).

## Responsabilidade
Direção do caminho de quantidade de cenas predefinida, distinto da direção dinâmica.

## Função
`directYoutube(input: DirectionInput)` recebe história, totalScenes, elenco e cenas salvas. Retorna JSON com cenas, validated, sceneWarnings e missingCharacters.

## Fluxo
1. Extrai diálogos explícitos e distribui candidatos cronologicamente.
2. Preserva cenas salvas válidas e avisos existentes.
3. Seleciona até quatro cenas pendentes, evitando reutilizar falas de cenas salvas.
4. Solicita direção à IA com candidatos e cenas bloqueadas; máximo de 3000 tokens por chamada.
5. Compila cada resultado. Se a chamada ou compilação falhar, tenta recuperação editorial com a fonte e cenas vizinhas.
6. Emite avisos para cenas recuperadas ou com menos de dez palavras; registra progresso no log youtube_compiler_progress.
7. Considera concluído quando todas as posições contêm cenas; informa personagens ausentes.

## Regras
10 segundos, 1–3 personagens, até duas falas e 22 palavras somadas; preserve falas que cabem. Condensação semântica é permitida para falas acima do orçamento neste caminho. Ação física, reação e continuidade devem respeitar a história. Limites de título 160 (compilador), cenário 140, ação 280 e transição 180 caracteres.

## Dependências e limites
`yt_roteiro.ts` e contrato `shared/direcao.ts`. A recuperação não garante fidelidade narrativa integral. Não confundir validated com aprovação cinematográfica independente nem com a cobertura literal do caminho dinâmico.

## Escopo
Documenta a implementação existente. Não altera código, regras compartilhadas, banco, automação ou outras plataformas. Em caso de divergência, consultar o código-fonte e seus testes.
