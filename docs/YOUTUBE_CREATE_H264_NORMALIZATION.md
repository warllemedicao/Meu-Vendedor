# YouTube Create → Meu Vendedor: MP4 de edição (H.264/AAC)

## Diagnóstico verificado em 02/12/2026
O arquivo da Cena 1 enviado pelo titular continha **HEVC/H.265 + AAC**, 720×1280, 30 fps, ~10 segundos. O Windows exibiu erro 0xc00d5212 e reproduziu apenas o áudio. O MP4 tinha uma faixa de vídeo válida; faltava compatibilidade do decodificador.

## Contrato obrigatório de saída
- Contêiner: MP4; vídeo H.264/AVC, pixel format yuv420p; áudio AAC.
- Proporção e resolução originais preservadas (720×1280 na amostra). Sem mudar o conteúdo ou as falas.
- Preservar `job_id` do Automate e vínculo da Cena 1; o frontend aponta para o **MP4 já normalizado**, sem subir o original HEVC como vídeo final.
- Somente concluir o registro `mv_ytc_imports` quando o arquivo corrigido tiver sido salvo com sucesso.
- Falha no normalizador: erro explícito (502/503); não marcar `completed`, não salvar um arquivo HEVC disfarçado de MP4 compatível.

## Arquitetura em código
`supabase/functions/ytc-automate-pair/index.ts` recebe bytes de vídeo autenticados e os envia por HTTPS ao serviço isolado `executors/ytc_transcode/modal_app.py` antes de salvar em `mv-story-clips`. Serviço Modal independente usa `ffprobe`, `ffmpeg` e revalida codecs após conversão. Não altera os robôs Google Flow, nem o fluxo Android Automate.

## Requisitos para ativação em produção
1. Criar **um segredo forte novo** compartilhado, fora do código: `MV_YTC_TRANSCODE_SECRET`. Registrar no GitHub Actions como Secret da aplicação **e** no Supabase Edge Function Secrets com o mesmo valor. Não usar credenciais de usuário do navegador nem o segredo do robô Flow.
2. Usar o workflow manual `.github/workflows/deploy-ytc-transcoder.yml`. Requer os Secrets já existentes `MODAL_TOKEN_ID` e `MODAL_TOKEN_SECRET`, além do segredo novo. Ele provisiona Secret Modal `mv-ytc-transcode` e publica `meu-vendedor-ytc-transcode`.
3. Obter a URL HTTPS efetivamente publicada pelo Modal para `gateway` e configurar no Supabase Secret `MV_YTC_TRANSCODE_URL` com **/normalize** no final. Somente URLs `https://*.modal.run/normalize` são aceitas.
4. Confirmar que o normalizador rejeita POST sem `x-ytc-transcode-secret` (401). Confirmar POST autenticado do MP4 HEVC de teste retorna `video/mp4`, header `X-Video-Codecs: h264,aac`, arquivo de vídeo decodificável.
5. Só após esses passos, publicar `ytc-automate-pair` no Supabase; sua atualização no GitHub **não equivale** à implantação da Edge Function.
6. Teste real: iniciar Cena 1 no Meu Vendedor; confirmar `job_id`, geração Android, upload, `mv_ytc_imports.completed`, `mv_story_clips` vinculado, reprodução e download no Windows e em editor de vídeo. Usar `ffprobe` no arquivo retornado.
7. Preservar todos os vídeos anteriores até uma migração de arquivos comprovada e aprovada, sem reescrever caminhos de `mv_story_clips` sem validação.

## Limitações atuais
Os arquivos e testes de contrato foram adicionados ao GitHub, e os parâmetros de FFmpeg foram testados localmente com o MP4 HEVC real (resultado H.264/AAC). **Não foi confirmado** deploy do novo serviço Modal, secrets de produção ou teste real após implantação. Não ativar a nova Edge Function com secrets faltantes; se ativada sem o normalizador, novos uploads retornariam `video_normalizer_not_configured` (HTTP 503). O serviço Modal pode consumir capacidade/cobrança da conta: verificar antes de uso em escala.
