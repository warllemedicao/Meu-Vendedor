# yt_auditor.ts — documentação técnica

Fonte: [yt_auditor.ts](./yt_auditor.ts). Referência da implementação analisada: `ab31185b079bd97715cc649167ae6264e5ccc181` (08/12/2026).

## Responsabilidade
Auditoria textual determinística das falas presentes em um prompt de vídeo.

## Função
- `verifyPromptDialogue(text, dialogue): boolean`: percorre as falas na ordem aprovada, procurando o texto literal a partir do cursor anterior. Exige que o nome do falante apareça no segmento anterior à fala, com normalização NFC e comparação sem distinção de maiúsculas/minúsculas. Retorna falso quando falta uma fala ou o nome correspondente.

## Contrato e limites
Não usa IA, banco ou armazenamento. Não verifica a duração, a quantidade de caracteres, a qualidade visual, a posição exata do rótulo do falante ou a inexistência de falas adicionais. Uma lista vazia é aprovada. Não certifica a aceitação do prompt pelo Google.

## Integração
Consumido por `yt_prompt.ts` na geração individual, correção e geração em lote. Preserve a ordem e literalidade dos diálogos; não confunda esta auditoria com a auditoria literária compartilhada.

## Escopo
Documenta a implementação existente. Não altera código, regras compartilhadas, banco, automação ou outras plataformas. Em caso de divergência, consultar o código-fonte e seus testes.
