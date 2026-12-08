# yt_regras.ts — documentação técnica

Fonte: [yt_regras.ts](./yt_regras.ts). Referência da implementação analisada: `ab31185b079bd97715cc649167ae6264e5ccc181` (08/12/2026).

## Responsabilidade
Centralizar a configuração textual específica do YouTube Create, exportada em youtubeCreateAgent.

## Configuração atual
| Campo | Valor |
|---|---|
| name | YouTube Create |
| target | 890 caracteres |
| maximum | 900 caracteres |
| duration | até 10 segundos, conforme disponibilidade da conta |

## Diretrizes (notes)
- Um clipe por microação: sujeito, ação, ambiente e movimento de câmera.
- Descrição visual preferencialmente em inglês e falas literais em português brasileiro, com indicação de idioma e áudio.
- Até três referências anexadas manualmente, quando disponíveis.
- Nome, referência e identificador visual confirmado uma única vez.
- Ações e reações positivas, sem comandos visuais redundantes.
- Proporção e iluminação configuradas no aplicativo; evitar repetir controles externos.
- Meta de 890 como teto editorial, não mínimo; não inventar acontecimentos ou cortar falas.

## Limites
Este arquivo é configuração, não executor nem validador. O limite deve permanecer coerente com os compiladores e geradores consumidores. Alterações aqui não substituem testes de comprimento real. Não modificar regras de outras plataformas.

## Escopo
Documenta a implementação existente. Não altera código, regras compartilhadas, banco, automação ou outras plataformas. Em caso de divergência, consultar o código-fonte e seus testes.
