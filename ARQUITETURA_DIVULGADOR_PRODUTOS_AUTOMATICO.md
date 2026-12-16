# Divulgador automático de Produtos — arquitetura iniciada

Estado: núcleo de orquestração e busca paginada em desenvolvimento; **não publicado e ainda sem adaptadores de produção**. Não iniciar nenhuma geração real a partir desta branch.

## Decisão do responsável

- Um clique em Produtos inicia uma divulgação, sem depender de o app/navegador pessoal permanecer aberto.
- Futuro disparo programado por horário chama a mesma operação de enfileiramento. Não implementa horários nesta fase.
- Elegibilidade: produto ativo e disponível, imagem realmente válida, ainda não divulgado pelo usuário e não reservado em outra execução. Não exigir comissão mínima, número de vendas, categoria ou quantidade maior de fotos.
- Primeira integração proposta: Shopee, por já possuir catálogo Turso e analisador Flow de Produtos. Mercado Livre não deve ser alterado sem expansão de escopo.
- Operador não precisa clicar em gerar link, analisar, aprovar prompt, iniciar Flow ou Gerar. Nenhuma publicação social automática nesta fase.

## Evidência atual e por que mover a execução

O componente ProductFlowProduction usa setTimeout, fetch e Blob/URL.createObjectURL no cliente. Fechar a tela interrompe o monitoramento e deixa o MP4 sem transferência persistente. O executor Produtos no Modal já roda Chrome remotamente com perfil preservado; a geração, monitoramento e download foram validados na integração manual. A função privada private-browser está ativa no Supabase, mas não consta na árvore Git consultada: recuperar e versionar o contrato antes de alterar a proteção de concorrência.

## Componentes

1. UI somente enfileira com idempotência, indica que um vídeo pode consumir créditos e consulta status/resultado por usuário.
2. Backend autentica usuário, verifica se é o proprietário autorizado do executor, rejeita avaliação/restrição, grava job e retorna rapidamente. Schedule futuro usa identidade e permissão persistidas, não token de acesso do usuário.
3. Tarefa recorrente existente do Cloudflare chama um worker exclusivo autenticado. O worker reclama etapa com lease em banco, processa um trecho e persiste checkpoint. Não manter uma Edge Function dormindo por minutos nem fazer polling necessário no frontend; o cron renova o processamento.
4. Catálogo Turso: usar consulta indexada por conexão e identidade. Começar em pivô aleatório, percorrer lotes e dar a volta no final, sem ORDER BY RANDOM de todo o catálogo ou limite à página aberta. Verificar oferta atual na API oficial (ausência de estoque explícito não pode ser confundida com confirmação de estoque real), imagem real via fonte aprovada e reserva atômica por plataforma/identificador original/usuário. Histórico anterior manual guardado só em navegador não pode ser inferido como completo: verificar fonte durável antes de alegar ausência de repetições históricas.
5. Reutilizar open_product e generate_link do marketplace por porta interna autenticada de escopo exclusivo, sem copiar credenciais ou usar sessão de cliente. Reutilizar analyzeFlowProduct do campaign-content e validações existentes. Não criar motores de IA novos.
6. Reserva exclusiva do Chrome Produtos no nível do executor, abrangendo controle manual e automático; não interromper sessão manual. Usar chamadas existentes start/ready/stage/video_generated_ready/video_train/video_download; verificar confirmação de inclusão de imagens. Persistir intenção irreversível antes de stage; timeout ou reinício só permite reconciliar aquela execução. Nunca reenviar Gerar.
7. Validar MP4 e persistir privadamente antes de concluir; não armazenar vídeo como base64 no banco. Definir armazenamento durável e retenção compatíveis com limites de infraestrutura (preferir destino privado de objetos para vídeos; não reusar bucket de Histórias nem colocar o vídeo no Turso). Encerrar apenas Chrome reservado pelo job quando seguro.
8. Status needs_review impede outro job até resolver resultado ambíguo; falhas anteriores à geração podem ser tratadas separadamente. Respeitar a autenticação e os créditos do Flow; parar se login obrigatório.

## Implementado nesta branch

- _shared/orchestrator.ts: máquina de estados, portas de integração, checkpoints, validação, proteção contra reenvio de geração e resultado obrigatório antes de conclusão.
- _shared/catalog-selection.ts: seleção por cursor com volta ao início e limites de leitura, não termina ao receber um lote sem elegível.
- _shared/schema.draft.sql: proposta de isolamento, índice de unicidade, lease por compare-and-swap, RLS. Não é uma migração aplicada ou testada; precisa ser convertida em migração e validada em banco de teste.
- Testes de unidade simulados: elegibilidade, busca em páginas diferentes, esgotamento real, conflito de reserva, sequência, retomada sem reenvio, navegador ocupado, prompt/link inválidos, download não confirmado.

## Antes de publicação

Conectar as portas às funções existentes com credenciais de servidor e controle de concorrência real; testar SQL/RLS/lease, reserva compartilhada com manual, destino persistente e UI; executar CI e simulação com o app fechado. Não afirmar conclusão apenas com testes unitários. Não alterar Histórias, Publicações, YouTube, Dreamina, catálogo existente ou treinos do executor.
