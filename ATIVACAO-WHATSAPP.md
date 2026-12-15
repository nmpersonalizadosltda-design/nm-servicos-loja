# NM Serviços Personalizados · Ativação do WhatsApp

O site em produção continua como está até a publicação. Os valores secretos devem entrar diretamente nas configurações do projeto na Vercel. Não os mande pelo chat, não use prefixo VITE_ e não salve arquivos de credenciais na pasta do site.

## Lista única para ativar

1. **Meta Business**. Confirmar a conta comercial, o aplicativo com WhatsApp Cloud API e um número remetente habilitado, diferente do WhatsApp comercial que receberá os alertas. Manter o número atual da loja. Confirmar o consentimento do destinatário e os custos antes de autorizar qualquer envio. Gerar token de usuário do sistema limitado aos ativos necessários, com whatsapp_business_messaging e whatsapp_business_management para envio e consulta.
2. **Modelo na Meta**. Solicitar aprovação em português do Brasil, com o nome nm_novo_orcamento, corpo de texto e dez parâmetros posicionais, sem cabeçalho nem botões. Usar dados fictícios nos exemplos. A categoria e aprovação dependem da Meta.

> Novo orçamento {{1}} recebido em {{2}}.
>
> Cliente {{3}} · Telefone {{4}}
>
> Produto {{5}} · Variação {{6}}
>
> Quantidade {{7}} · Unitário {{8}} · Total {{9}}
>
> Personalização solicitada pelo cliente — {{10}}
>
> Consulte os detalhes no painel da NM Serviços Personalizados.

3. **Firebase**. No projeto nm-servicos-sistema, identificar o UID da administradora em Authentication. Criar uma conta de serviço exclusiva com acesso aos documentos necessários do Firestore e consulta de usuários para validar sessões revogadas. Verificar as regras publicadas antes da mudança. O repositório não inclui essas regras. Bloquear totalmente para navegadores as coleções nm_notifications e nm_limits. Restringir clients e quotes à administração após a migração dos formulários, preservando o acesso do painel. Conferir regras amplas sobrepostas, pois uma permissão ampla pode continuar permitindo acesso. Testar em ambiente isolado, inclusive catálogo e avaliações. Não substituir o conjunto de regras por um exemplo genérico.
4. **Vercel**. Cadastrar no ambiente Production as variáveis abaixo. Usar credenciais e destinos separados em qualquer ambiente de teste. Não habilitar disparos em Preview. A gravação exige FIREBASE_SERVICE_ACCOUNT e QUEUE_SECRET mesmo com envio desligado. Conferir antes da publicação para não interromper os orçamentos.

| Variável | Conteúdo |
| --- | --- |
| FIREBASE_SERVICE_ACCOUNT | JSON completo da conta de serviço em uma linha, preservando as quebras escapadas da chave |
| QUEUE_SECRET | Segredo aleatório exclusivo de pelo menos 32 caracteres, mantido estável |
| CRON_SECRET | Outro segredo aleatório de pelo menos 32 caracteres para o agendador da Vercel |
| WA_ADMIN_UID | UID da administradora no Firebase |
| WA_VERSION | Versão Graph API suportada pelo aplicativo, no formato vNN.N |
| WA_PHONE_ID | ID do número remetente fornecido pela Meta |
| WA_TOKEN | Token privado de acesso à WhatsApp Cloud API |
| WA_TO | Número comercial de destino confirmado pela proprietária, somente dígitos com 55 e DDD |
| WA_TEMPLATE | nm_novo_orcamento |
| WA_ORDER_TEMPLATE | nm_novo_pedido. Sem essa variável, pedidos são gravados sem criar avisos. |
| WA_APP_SECRET | Segredo do aplicativo Meta para conferir as assinaturas dos eventos |
| WA_VERIFY_TOKEN | Terceiro segredo aleatório exclusivo de pelo menos 32 caracteres para validar o webhook |
| WA_ENABLED | false até a autorização de ativação. Somente true habilita a fila e os envios |

5. **Publicação e teste**. Aprovar separadamente push e produção antes de qualquer publicação. Verificar se o GitHub dispara deploy automático ao atualizar main. Preferir branch de revisão. Após disponibilizar a rota, cadastrar na Meta o webhook https://www.nmpersonalizadosltda.com.br/api/meta-status usando WA_VERIFY_TOKEN e assinar messages para a conta. Em Configurações, usar “Testar API sem enviar”. O teste consulta o número remetente e a fila. Não prova a aprovação do modelo ou a entrega. Confirmar o destino e autorizar explicitamente antes de habilitar WA_ENABLED e fazer um teste real controlado. Alterações de variáveis exigem nova publicação na Vercel. A loja só aceita solicitações dos dois domínios oficiais.
6. **Acompanhamento**. A primeira tentativa é imediata em segundo plano. Recusas temporárias explícitas permitem até cinco tentativas no total. Os intervalos mínimos são 1, 5, 30 e 120 minutos. Cada nova solicitação também verifica até dois trabalhos vencidos. Há uma conferência diária de até cinco registros às 12h UTC. Sem tráfego, a repetição pode demorar até o próximo ciclo e nem todas as tentativas cabem nas 26 horas de validade. Se o plano atual já permitir, programar a rota /api/fila a cada cinco minutos antes da publicação. Não contratar plano automaticamente.

## Como conferir falhas

O documento em nm_notifications tem o mesmo identificador que o orçamento. Não há busca retroativa em quotes. Com o envio desligado, novos registros ficam sem tarefa de envio. Desligar pausa tarefas já existentes. Conferir pendências antes de reativar.

- accepted indica que a Meta aceitou a mensagem. O campo delivery com delivered confirma a entrega e failed indica falha posterior. Sem o webhook, a entrega fica sem confirmação.
- unknown ou sending por tempo prolongado exigem conferência manual antes de qualquer novo envio. O sistema evita repetir uma mensagem cuja aceitação é incerta.
- configuration, rejected, expired ou exhausted exigem revisão. Consultar o orçamento original no painel. Mensagens longas usam um resumo de até 375 caracteres da personalização e preservam o texto completo no painel.
- A fila usa apenas o destino do servidor. O telefone informado pelo visitante aparece como conteúdo. O controle de frequência usa chaves protegidas e janelas de dez minutos. Solicitações idênticas por cinco minutos retornam o mesmo orçamento. Avaliar retenção dos documentos de controle pelo campo expires em nm_limits, sem aplicar expiração em clientes ou orçamentos.
- A validação local usa npm test e npm run build com Node 24. As verificações simuladas não substituem a confirmação de entrega em produção.

Referências técnicas da [Meta](https://www.postman.com/meta/whatsapp-business-platform/request/o65u5m5/send-message-template-text), do [Firebase](https://firebase.google.com/docs/firestore/security/get-started) e da [Vercel](https://vercel.com/docs/cron-jobs/usage-and-pricing).

## Pedidos criados no painel

A rota /api/pedido usa o mesmo UID autorizado para o teste da integração. Conferir se corresponde à conta que cria pedidos. A conversão cria pedido e produção na mesma transação e identifica o orçamento como convertido. O cadastro direto cria apenas o pedido, como antes. A fila é criada na mesma transação, com destino WA_TO e modelo separado. Edições e registros antigos não geram disparos. O modelo de pedido usa os mesmos dez parâmetros, sem notas internas. Restringir a escrita de orders e production no Firestore à equipe autorizada e conferir o acesso do painel antes de publicar.
