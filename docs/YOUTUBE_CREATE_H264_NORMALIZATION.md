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
1. O workflow `.github/workflows/deploy-ytc-transcoder.yml` é acionado por push no próprio arquivo ou no serviço isolado, e também permite disparo manual. Ele exige os **Secrets existentes** do GitHub Actions: `MODAL_TOKEN_ID`, `MODAL_TOKEN_SECRET` e `SUPABASE_ACCESS_TOKEN`. Caso falte algum, encerra sem ativar a nova Edge Function.
2. A rotina gera uma credencial criptograficamente aleatória para `MV_YTC_TRANSCODE_SECRET`, mascara-a no log e provisiona-a no Secret Modal `mv-ytc-transcode` e no Supabase. Não reutiliza credenciais do Flow.
3. Após publicar `meu-vendedor-ytc-transcode`, resolve a URL real de `gateway` pelo SDK Modal e valida `https://*.modal.run/normalize`.
4. Testa que POST sem autenticação recebe HTTP 401; gera um MP4 HEVC sintético, envia-o autenticado e exige resposta com vídeo H.264 e áudio AAC, verificados com `ffprobe`.
5. Somente quando o teste real do conversor passar, configura `MV_YTC_TRANSCODE_URL`/`MV_YTC_TRANSCODE_SECRET` no Supabase e publica `ytc-automate-pair`. Um commit no GitHub isoladamente **não comprova** que essa publicação ocorreu.
6. Teste real: iniciar Cena 1 no Meu Vendedor; confirmar `job_id`, geração Android, upload, `mv_ytc_imports.completed`, `mv_story_clips` vinculado, reprodução e download no Windows e em editor de vídeo. Usar `ffprobe` no arquivo retornado.
7. Preservar todos os vídeos anteriores até uma migração de arquivos comprovada e aprovada, sem reescrever caminhos de `mv_story_clips` sem validação.

## Limitações atuais
Os arquivos e testes de contrato foram adicionados ao GitHub, e os parâmetros de FFmpeg foram testados localmente com o MP4 HEVC real (resultado H.264/AAC). **Não foi confirmado** deploy do novo serviço Modal nem teste real após implantação; a execução do GitHub Actions deve ser verificada. Não ativar a nova Edge Function com secrets faltantes; se ativada sem o normalizador, novos uploads retornariam `video_normalizer_not_configured` (HTTP 503). O serviço Modal pode consumir capacidade/cobrança da conta: verificar antes de uso em escala.
