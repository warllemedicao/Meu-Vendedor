# yt_roteiro.ts — documentação técnica

Fonte: [yt_roteiro.ts](./yt_roteiro.ts). Referência da implementação analisada: `ab31185b079bd97715cc649167ae6264e5ccc181` (08/12/2026).

## Responsabilidade
Compilação e validação técnica determinística das cenas, sem chamadas a provedores ou persistência.

## Tipos
DialogueLine (speaker, text), SourceLine (fala com id), ClipScene (number, durationSeconds=10, title, setting, action, characters, dialogue, transition).

## Funções
- `words(text)`: conta palavras separadas por espaços.
- `extractSourceLines(source, names)`: extrai falas rotuladas por nomes autorizados ou Narrador, agrupa frases curtas e conserva frases longas inteiras para eventual condensação.
- `distributeSourceLines(lines, total)`: distribui candidatos cronologicamente, ponderados por número de palavras.
- `youtubePromptLength(scene)`: estima o tamanho do prompt básico usando cenário, ação, nomes/referências e falas. Não inclui perfis visuais/vocais ou instruções opcionais.
- `compileYoutubeScene(raw, number, total, names, pool, hasExplicitDialogue)`: verifica campos, elenco, IDs de fala e ordem, preserva falas dentro do orçamento; aceita condensação semântica sob condições para seleções acima de 22 palavras. Retorna cena válida ou null.
- `isSavedYoutubeScene(raw, number, names)`: verifica cenas persistidas com limites visuais mais amplos, conservando duração, elenco, diálogos e comprimento básico.
- `recoverYoutubeScene(raw, number, total, names, pool, source, neighbors)`: recuperação editorial usando candidatos, fonte e cenas vizinhas; pode compactar descrições visuais, omitir fala acima do orçamento com aviso e retornar null se ainda inválida.

## Limites técnicos
Novas cenas: título 160, cenário 140, ação 280 e transição 180 caracteres. Cenas salvas: título 160, cenário 1000, ação 1600, transição 500. Ambas: duração 10s, 1–3 personagens distintos, até duas falas, 22 palavras totais e comprimento básico até 900. Narrador é exceção à exigência de estar no elenco visível.

## Integração e manutenção
Consumido pelos diretores e pelo planejador dinâmico. A estimativa básica deve acompanhar o gerador local em workflow.ts, sem modificar suas funções de outras plataformas. Não confundir recuperação com confirmação integral da narrativa. Testes relevantes: tests/story-youtube-compiler.test.mjs e tests/story-visual-identity.test.mjs.

## Escopo
Documenta a implementação existente. Não altera código, regras compartilhadas, banco, automação ou outras plataformas. Em caso de divergência, consultar o código-fonte e seus testes.
