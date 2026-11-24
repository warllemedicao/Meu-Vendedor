# BACKUP FINAL — HIST_FLOW (24/11/2026)

## Identificação
- Estado: **finalizado e confirmado em teste real pelo responsável**.
- Repositório: `warllemedicao/Meu-Vendedor`.
- Snapshot consolidado: código de aplicação da `main` no commit `6a36a550e8e27b741a7926b0b9df274f530c8de6` e **árvore integral do executor Histórias** de `feat/historias-treino-b-download-existente-20261124` no commit `52edd10821198c5369627dad92af83bb705a9f52`.
- Árvore exata do executor `executors/historia_flow/`: `22f6fdbbd8dc08ff3fcde12bd1193b88d18301b7` (Git SHA de árvore).
- Árvore da aplicação original: `11801b55878b780fbfe11b4401ac7c2d1437cdd2`.
- Antiga referência de backup substituída (não usada para recuperação): `backup/historia-flow-geracao-confirmada-20261124` anteriormente em `18bb8edb0146dabea94c78ca11ca60a8ec676b26`.
- **Esta referência de backup é uma fotografia, não um ambiente implantado.** Não executa deploy nem interfere no robô de Produtos.

## Fluxo funcional preservado
1. Treinamento A: projeto do Flow, prompt, 1–3 imagens de referência autorizadas, configurações do vídeo, clique em Gerar; somente uma geração autorizada por solicitação.
2. Monitor A→B: primeira checagem em 90s, segunda em 120s; outras dez checagens aos 130, 140, 150, 160, 170, 180, 190, 200, 210 e 220s, contando do clique em Gerar. Confere mídia NOVA com baseline, não reaproveita miniatura antiga, interrompe ao detectar disponibilidade ou limite.
3. Treinamento B: abrir editor do vídeo verificado, download em 720p, aguardar 6s após 720p, comprovar MP4 concluído, localizar Concluir no cabeçalho e confirmar que o editor fechou.
4. Transferência: entregar o último MP4 autorizado pelo navegador Modal Histórias à interface Meu Vendedor via Edge Function autenticada; player, download local e vínculo opcional à cena 1–12 no bucket privado `mv-story-clips`.
5. Segurança: proprietário pinado, sessão Google privada e distinta de Produtos; não copiar cookies, credenciais, Secrets, MP4s nem tokens a este backup. A persistência de perfil/conta do Modal depende do Volume remoto e não está embutida neste commit.

## Validação e referências de publicação
- Publicação Modal de Histórias: GitHub Actions `45394955433`, resultado **success**.
- Publicação Cloudflare/frontend: GitHub Actions `45395037502`, resultado **success**.
- Supabase Edge `hist-flow-browser`: versão 21 ativa com verificação JWT (confirmada na implantação).
- O responsável confirmou posteriormente: **"Chat tudo perfeito, Finalizamos o treinamento hist_flow"**.
- Histórico de decisões: `historico.md` e `CONTINUAR_AMANHA.md` presentes neste snapshot.

## Recuperação segura
Use este commit/branch de backup como origem única do `hist_flow`. Conferir o arquivo `executors/historia_flow/PARIDADE.json`, executar `python -m unittest discover -s executors/historia_flow/tests -v` e `python -m compileall -q executors/historia_flow`, além de lint, typecheck e build da aplicação. Confirmar contratos de autenticação do Supabase e implantação isolada do Modal. **Não restaurar perfil, credenciais, tokens, login ou MP4s a partir do código Git, pois não estão incluídos.**

Não alterar os módulos de Produtos. Não restaurar uma referência de backup de geração anterior por engano.
