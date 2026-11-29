# Automate Android → Meu Vendedor: upload MP4 (preparação)

## Estado
A Edge Function `ytc-automate-upload` foi adicionada **em branch isolada**; não está publicada no Supabase. O envio pelo celular e a miniatura vinculada ao job ainda exigem integração e teste real.

## Contrato do endpoint (após deploy)
`POST https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/ytc-automate-upload`

Cabeçalhos:
- `Authorization: Bearer <JWT de usuário autenticado>` (nunca service_role)
- `apikey: <chave publicável do projeto>`
- `Content-Type: video/mp4`
- `x-ytc-job-id: <UUID do job existente>`

Body: bytes binários integrais do MP4, não caminho local, JSON ou multipart.

Retorno 200: `{"ok":true,"job_id":"...","bytes":...}`. Outros códigos: 401, 404, 409, 413, 415, 502. Só enviar uma vez por job.

## Condições de segurança
- JWT é validado via Supabase Auth, com vínculo `job.user_id`.
- Job deve estar em estado de execução e sem vídeo prévio; bloqueia cancelados/concluídos.
- Arquivo limitado a 100 MiB, MIME `video/mp4` e assinatura `ftyp`.
- Upload privado no bucket `mv-story-clips` em `<user>/youtube-create/<job>/<uuid>.mp4`.
- Persistência do caminho e tamanho no `mv_ytc_jobs`; se atualização falhar, tenta remover o arquivo enviado.
- Não incluir chaves administrativas no Automate.

## Pontos ainda necessários antes de declarar pronto
1. Verificar se o Automate envia o corpo binário do arquivo local via bloco HTTP request ou se precisa de bloco intermediário.
2. Obter um JWT de usuário com renovação segura, sem credenciais permanentes embutidas no fluxo.
3. Garantir que a execução do Automate receba o UUID correto do job e não selecione um MP4 antigo de `/storage/emulated/0/Download`.
4. Integrar o frontend de Histórias para consultar `mv_ytc_jobs.video_path`, criar URL assinada e exibir miniatura/player na cena correta. O job atual não tem `project_id`/`scene_number`, portanto **não associar automaticamente a uma cena sem metadados confiáveis**.
5. Revisar o endpoint, testar auth/erros/upload real, publicar Edge Function e verificar resposta 200 + reprodução do vídeo.

**Não alterar os robôs Google Flow nem o fluxo já funcional do Automate.**
