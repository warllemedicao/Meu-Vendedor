# yt_prompt.ts — documentação técnica

Fonte: [yt_prompt.ts](./yt_prompt.ts). Referência da implementação analisada: `ab31185b079bd97715cc649167ae6264e5ccc181` (08/12/2026).

## Responsabilidade
Gerar prompts com IA para cenas aprovadas do YouTube Create. Não é o gerador local sem IA.

## Funções
- `ytPromptScene(input: PromptSceneInput)`: verifica cenário, ação e nomes; monta elenco na ordem da cena, com attachedImage e visualIdentity cadastrada. Reserva caracteres para instruções de voz. Pede descrições em inglês e falas literais em português brasileiro. Valida comprimento, diálogos e presença literal dos identificadores visuais; permite uma correção e revalida. Acrescenta as instruções vocais e retorna o prompt.
- `ytPrompts(input: PromptBatchInput)`: solicita um prompt por cena em lote, normaliza o resultado, verifica diálogos e acrescenta instruções vocais. Não aplica a mesma checagem explícita de visualIdentity nem a correção individual neste caminho.

## Regras
Usar nome, referência e identificador visual uma única vez; não inventar aparência, cenas ou falas. Descrever movimento, reação e continuidade de forma positiva, sem instruções redundantes de controle de identidade. Meta de caracteres como teto, não obrigação de preenchimento.

## Dependências
`shared/character-profile.ts` (normalizeCharacterProfile, voiceDirections, addVoiceDirections), contratos `shared/prompt-context.ts`, `yt_auditor.ts` e regras/serviços recebidos por parâmetro.

## Erros e limitações
scene_incomplete, prompt_limit_or_sequence_invalid, prompt_dialogue_mismatch. A validação de texto não garante associação visual correta no vídeo, nem aceitação pelas proteções do Google. O caminho individual verifica presença literal do identificador, não sua posição exata. Não remover a auditoria para obter aprovação artificial.

## Escopo
Documenta a implementação existente. Não altera código, regras compartilhadas, banco, automação ou outras plataformas. Em caso de divergência, consultar o código-fonte e seus testes.
