# Divulgador automático de Produtos — arquitetura iniciada

Estado: integração servidor, interface, persistência proposta e reserva Modal implementadas na branch; validação completa e publicação pendentes. Não iniciar geração real antes da implantação coordenada.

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
- Migração 20261216105825_divulgador_produtos_automatico.sql: fila, unicidade, lease e controle de acesso; testada na suíte de banco e aplicada ao Supabase; RLS e permissões verificadas; fila vazia, nenhuma geração solicitada.
- Edge Function real e botão Produtos, cron técnico Cloudflare e reserva/entrega exclusiva no Modal. Testes de integração do executor com dependências simuladas. Não houve ainda um vídeo real desta ferramenta.
- Testes de unidade simulados: elegibilidade, busca em páginas diferentes, esgotamento real, conflito de reserva, sequência, retomada sem reenvio, navegador ocupado, prompt/link inválidos, download não confirmado.

## Antes de publicação

Validar SQL/RLS/lease, integração efetiva das portas com os serviços remotos, reserva compartilhada com manual, destino persistente e UI; executar CI e simulação com o app fechado. Não afirmar conclusão apenas com testes unitários. Não alterar Histórias, Publicações, YouTube, Dreamina, catálogo existente ou treinos do executor.

## Decisões de integração (16/12/2026)

- Entrega inicial exclusiva de Shopee. A nova ferramenta fica em Produtos, sem alterar a navegação/produção manual. Um clique autoriza uma geração (incluindo uso de créditos); a execução será criada em estado persistente e o botão não será a fila.
- O backend usa uma função Edge exclusiva com rota `enqueue`/ `status`/ `download` autenticada e `tick` somente com segredo de worker. Um cron técnico separado do Cloudflare dispara `tick` a cada dois minutos; o clique inicia o primeiro trecho imediatamente, e a fila técnica continua sem o aplicativo. Não armazenar JWT do usuário. A identidade do proprietário usa a configuração existente do executor de Produtos; conta de avaliação não pode executar.
- Cada etapa é curta e isolada; reserva de tarefa com lease e versão; o banco só guarda metadados. Seleção por cursor no Turso com reserva atômica por usuário/plataforma/ID de loja:item, excluindo todas as seleções anteriores do divulgador (inclusive falhas), e observando ofertas oficiais atuais. Não deduzir disponibilidade de estoque quando a API não informa estoque físico. Registrar novas conclusões manuais e revalidá-las após a reserva do Chrome. Não prometer deduplicação de campanhas manuais históricas que só existam no navegador.
- O worker chama a operação existente de abrir produto e gerar link através de uma autorização servidor restrita ao proprietário/ação; reutiliza o analisador existente e o importador de imagem. Escolhe uma referência válida no limite de upload do robô; não exige múltiplas imagens.
- O executor reserva o Chrome Produtos de forma exclusiva quando encerrado; operações manuais mutáveis são bloqueadas durante uma reserva. Não fechar Chrome manual. Após erro ambíguo, manter a tarefa em revisão; permitir recuperação explícita, nunca clicar Gerar novamente. A reserva e o vídeo final são persistidos no volume Modal exclusivo de Produtos; a API de download concede ticket temporário apenas ao proprietário e à tarefa concluída. Não armazenar MP4 no Supabase, Turso ou bucket História Flow. O volume necessita política futura de retenção e botão de exclusão, não apagar vídeos existentes.
- Não configurar horário recorrente de divulgação nesta fase: somente cron técnico que processa a fila. Um agendamento futuro enfileira a mesma tarefa, com autorização explícita de consumo de créditos, sem depender de UI aberta.

## Programador semanal (16/12/2026)
- Configuração por dia da semana (domingo=0), horário de Brasília e 1–20 vídeos, somente após ativação/consentimento explícito.
- Lote idempotente por usuário/data local; ativa a partir de horário futuro, sem gerar retroativamente após ativação. O cron técnico existente verifica a programação e abre apenas uma tarefa quando não há outra ativa. Cada vídeo preserva o fluxo e a reserva atuais, inclusive a proibição de reenviar Gerar.
- Lote criado mantém quantidade original mesmo que ultrapasse a meia-noite; pausar cancela itens não iniciados, nunca interrompe o vídeo corrente. Falha terminal interrompe o lote; needs_review bloqueia a fila até resolução. Sem criação de conta, troca automática ou ampliação de escopo.
- Robô de Produtos seleciona duração de 10 segundos na página de configurações de vídeo, verificando o estado selecionado antes de Gerar. Sem confirmação, falha fechada.
- A API de status identifica tarefas programadas e progresso do último lote; programação nunca é ativada automaticamente pelo deploy.

## Exclusão de vídeos concluídos
- Excluir exige confirmação do proprietário, remove o MP4 do Modal e invalida tickets ainda não consumidos; só confirma após persistir o volume. Bloqueado enquanto o Chrome de Produtos estiver em uso. O registro concluído permanece para deduplicação e contagem de lote, mas o cartão sai do histórico visível. Nenhuma exclusão em lote nem alteração de vídeos manuais.
- Novos downloads automáticos tentam remover a cópia nativa já confirmada após a transferência verificada; cópias nativas legadas sem associação confiável não são apagadas automaticamente.
