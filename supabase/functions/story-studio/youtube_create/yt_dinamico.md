# yt_dinamico.ts — documentação técnica

Fonte: [yt_dinamico.ts](./yt_dinamico.ts). Referência da implementação analisada: `ab31185b079bd97715cc649167ae6264e5ccc181` (08/12/2026).

## Responsabilidade
Converter a história original em unidades narrativas (slots) para cenas de duração fixa, sem escolher arbitrariamente uma quantidade fixa de cenas.

## Funções e constantes
- `YOUTUBE_MAX_SCENES = 60`; `YOUTUBE_BLOCK_SIZE = 4`.
- `validYoutubeCount(n)`: aceita inteiros de 1 a 60.
- `youtubeSpeechBudget(cast, speakers)`: 22 palavras normalmente, 16 para ritmo Lento, Hesitante ou Cadenciado; desconta duas palavras quando há mais de uma entrada de falante.
- `splitYoutubeSpeech(text, budget)`: prefere fronteiras de pontuação, depois palavras; preserva a sequência de palavras.
- `planYoutubeSlots(source, cast)`: reconhece rótulos de personagens e Narrador; separa frases de prosa em slots de ação e divide falas conforme o orçamento. Combina falas adjacentes quando cabem; lança `youtube_scene_budget_exceeded` se a quantidade estiver fora dos limites.
- `matchesYoutubeSlot(scene, slot, cast)`: verifica número, quantidade, falante, texto literal, orçamento de fala e estimativa do prompt com instruções vocais.
- `auditYoutubeSlots(slots, scenes, cast)`: devolve totais de falas e ações, cobertura e indicador de conclusão.

## Dependências
`shared/character-profile.ts` (perfil vocal e instruções de voz); `yt_roteiro.ts` (tipo de cena, contagem de palavras e comprimento estimado).

## Limites e manutenção
O orçamento é uma estimativa, não uma medição de áudio. A cobertura de ação verifica a correspondência estrutural do slot, não a qualidade semântica da encenação. A estimativa de caracteres não inclui todos os identificadores visuais. Não alterar módulos compartilhados para ajustes exclusivos desta plataforma.

## Escopo
Documenta a implementação existente. Não altera código, regras compartilhadas, banco, automação ou outras plataformas. Em caso de divergência, consultar o código-fonte e seus testes.
