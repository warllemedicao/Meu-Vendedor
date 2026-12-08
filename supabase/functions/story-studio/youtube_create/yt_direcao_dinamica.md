# yt_direcao_dinamica.ts — documentação técnica

Fonte: [yt_direcao_dinamica.ts](./yt_direcao_dinamica.ts). Referência da implementação analisada: `ab31185b079bd97715cc649167ae6264e5ccc181` (08/12/2026).

## Responsabilidade
Direção cinematográfica do caminho dinâmico, preservando os slots obrigatórios da história original.

## Função
`directDynamicYoutube(input: DirectionInput)` devolve JSON com cenas, validated, sceneWarnings, missingCharacters e coverage.

## Fluxo
1. Planeja slots a partir da história e elenco.
2. Reaproveita cenas salvas somente se passam pela validação técnica e correspondem ao slot.
3. Seleciona até quatro slots pendentes e conserva avisos das cenas válidas.
4. Solicita à IA (papel direction) apenas os números pendentes, incluindo contexto anterior e posterior. Orçamento máximo de 3000 tokens por chamada.
5. Exige uma única resposta por número e sourceRepresented=true.
6. Injeta as falas originais, compila e valida a correspondência; mantém lacunas e avisos em caso de rejeição.
7. Audita cobertura e informa personagens ausentes quando concluído.

## Regras de direção
Clipe de 10 segundos, 1–3 personagens, ação física concreta, posição inicial/final, reações dos ouvintes e continuidade. A instrução à IA pede cenário até 100, ação até 200 e transição até 140 caracteres. Não antecipar outros slots nem criar fatos. Ações cotidianas incidentais compatíveis podem ser acrescentadas.

## Dependências e limites
`yt_dinamico.ts`, `yt_roteiro.ts`, `yt_regras.ts` e o contrato compartilhado `shared/direcao.ts`. Não escreve no banco nem gera vídeo. A confirmação sourceRepresented é declaração da IA, não prova independente de fidelidade semântica. Não há fallback editorial neste arquivo; falhas deixam slots pendentes ou propagam erro de chamada.

## Escopo
Documenta a implementação existente. Não altera código, regras compartilhadas, banco, automação ou outras plataformas. Em caso de divergência, consultar o código-fonte e seus testes.
