# YouTube Create — importação Android e apresentação compacta (27/11/2026)

## Entregue em código

- Histórias / Personagens: botão **Iniciar YouTube Create** antes da etapa de prompt, reutilizando a Edge Function existente de dispatch ao Android na conta `warllemleitorvoz`.
- No prompt, `GERAR` com miniatura vertical de progresso desfocado e porcentagem **estimada**. Sem lista de logs ou descrições de cada etapa.
- Conexão direta do navegador Meu Vendedor com painel privado da sessão GitHub via HTTPS `*.trycloudflare.com` e token de 256 bits; o painel exige token e limita CORS à origem oficial do Meu Vendedor. URL/token são inseridos em um controle recolhido e **não são gravados** em Supabase, localStorage ou GitHub.
- Imagens escolhidas no projeto são transferidas do bucket privado `mv-story-images` ao Android com nomes efêmeros. O prompt UTF-8 íntegro é preparado no Android. O app YouTube Create é aberto.
- O sistema registra os MP4 existentes como referência, observa novos arquivos em diretórios de mídia (inclusive subpastas), baixa somente MP4 novo pelo painel, verifica assinatura `ftyp` e limite de tamanho, grava em `mv-story-clips`, insere registro em `mv_story_clips` e mostra miniatura clicável abaixo de `GERAR`.
- Player com baixar e excluir, utilizando os métodos existentes do estúdio para vídeos privados.

## Limites técnicos honestos

**Ainda não há cliques automáticos validados** para selecionar imagens, preencher campo de prompt e clicar na seta de geração dentro da UI do YouTube Create. O executor prepara imagem/prompt e abre o aplicativo, mas neste momento informa que é necessário confirmar a geração manualmente no Android. A automação real depende de mapear os controles da interface que o usuário mostrou funcionar. Não inventar percentual real: a porcentagem é estimativa temporal, 95% no máximo até encontrar e importar o arquivo.

**O login Google ainda não é persistente**: GitHub Actions oferece runner descartável. A prova anterior de snapshot ADB falhou. O painel conectado é da sessão que estiver ativa; depois de terminar exige novo link e token. Esta integração não usa R2.

**Importação de MP4 depende da exportação efetiva do app.** Se `Salvar` somente gravar dentro do armazenamento privado do app, os arquivos não aparecerão na API de exportações; isso precisa ser diagnosticado na próxima sessão real. Não falsificar MP4 nem confirmar vídeo se o arquivo não foi realmente encontrado.

## Segurança

- Não enviar Google credentials em querystring, body de prompt, GitHub inputs ou Supabase.
- Não buscar vídeo anterior como se fosse novo; baseline de exportação registrada imediatamente antes da geração.
- Limite 100 MB e assinatura de MP4 antes de upload.
- Endpoints do Android usam `X-Lab-Token` e CORS explícito; GitHub UI entrega token ao usuário.
- Não alterar robôs Flow. Corrigido ainda um botão **Consultar sessão** que estava, por engano, dentro do bloco exclusivo do Flow.
- Testes de código sem inicializar Android, para economizar minutos.

## Validação real ainda pendente

Na próxima sessão autenticada no painel, conectar URL/token no controle recolhido, apertar `GERAR`, confirmar manualmente anexos e prompt no aplicativo, exportar vídeo e verificar miniatura aparecer. Para completar **geração 100% automática**, treinar o fluxo UI a partir de capturas e hierarquia acessível reais; essa etapa ainda não pode ser declarada concluída.
