# Coffee Lab no Northflank

A aplicação e a API usam um único contêiner. O banco continua no Neon. Não crie outro PostgreSQL para produção. Mantenha o Render disponível até terminar as verificações. Não use uma URL de produção para executar ops/staging.py.

## Preparação

1. Entre em [Northflank](https://app.northflank.com/), selecione Developer Sandbox e conecte o GitHub. Se não houver recursos gratuitos disponíveis, pare antes de selecionar uma opção paga.
2. Crie um projeto e um **Combined Service** para vaoliverosdev/coffeeLab, branch **deploy/northflank**. Use a raiz do repositório como contexto e o arquivo **Dockerfile** na raiz. Mantenha o comando da imagem. Defina uma instância, a menor configuração gratuita compatível e uma única porta HTTP pública **8080**. A imagem executa um worker e inicia o Alembic antes de aceitar requisições.
3. Configure a verificação HTTP de atividade em **/health/live**. Use **/health/ready** na validação da publicação para conferir também a conexão com o Neon. Evite consultar o banco a cada poucos segundos.
4. Configure as variáveis abaixo no ambiente de execução. Não as salve em build arguments, commits ou logs. Na homologação use uma base descartável, sem disparar e-mails ou notificações para pessoas reais. Antes de conectar o banco ativo, confira a recuperação disponível e confirme que os dois serviços usam a mesma revisão de migrações.

## Variáveis de execução

| Nome | Valor |
| --- | --- |
| APP_ENV e PORT | A imagem define production e 8080 |
| DATABASE_URL | Mesmo endereço TLS do Neon usado no Render, com driver compatível |
| SECRET_KEY | Exatamente a mesma chave forte do Render, inclusive para manter a identidade do push |
| PUBLIC_BASE_URL e ALLOWED_ORIGINS | Se houver apenas um endereço gerado em NF_HOSTS, deixe ambas ausentes. Para domínio próprio, defina ambas com a origem HTTPS exata, sem barra final |
| GOOGLE_CLIENT_ID | Cliente existente. Adicione a nova origem HTTPS nas origens JavaScript autorizadas, preservando a antiga durante a transição |
| SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL, SMTP_FROM_NAME | Reproduza a configuração do remetente e confirme que o provedor aceita a saída do novo ambiente |
| OPENROUTER_API_KEY, AI_MINUTE_LIMIT, AI_DAILY_LIMIT, AI_DAILY_CREDIT_LIMIT | Preserve o provedor da Moka e os limites em uso |
| COMMUNITY_MODERATORS, OPS_METRICS_TOKEN | Preserve os moderadores e o segredo de métricas, se configurados |

O domínio é selecionado a partir de NF_HOSTS, nunca do cabeçalho Host. Se o domínio automático não estiver disponível, informe explicitamente PUBLIC_BASE_URL e ALLOWED_ORIGINS. Não reutilize a origem onrender.com como endereço do novo serviço.

## Validação e troca

- No GitHub Actions, execute **Coffee Lab availability** na main com a URL HTTPS em **candidate**. Isso valida o service worker, a disponibilidade da aplicação, o acesso ao banco e a recusa de uma requisição sem login. Não altera o destino do monitoramento agendado.
- Confirme login por senha e Google, fotos, estoque, histórico, IA, notificações e domínio dos links de recuperação usando conta de teste. Compare os dados em modo de leitura. Confira o uso de CPU e memória antes de liberar a URL.
- Antes de trocar de origem, sincronize as pendências no endereço antigo e conclua preparos locais. Dados em IndexedDB, cookies, notificações e instalação da PWA pertencem à origem. Entre novamente, instale a PWA no novo endereço e reative o push. Não copie tokens entre domínios.
- O destino padrão é https://p01--coffee-lab--z6fy6grlsgby.code.run. COFFEE_LAB_URL permite alterar o destino das verificações. Para pausar a promoção defina NORTHFLANK_PROMOTE como false. A etapa de verificação compara o commit da main com o cabeçalho X-Coffee-Revision de /health/live, consulta /health/ready e testa a proteção da API e o service worker. O CI passa a avançar deploy/northflank após a aprovação dos testes de um push na main, sem forçar a referência. Habilite build e deploy da branch no Northflank. Verifique o primeiro deploy automático. Mantenha o Render ativo durante os testes até uma decisão explícita sobre sua desativação.
- Em caso de falha, desative NORTHFLANK_PROMOTE e a publicação automática, retorne ao último build compatível no painel ou ao endereço anterior e restaure COFFEE_LAB_URL. Confirme a compatibilidade do esquema antes de reverter código. O workflow Render recovery opera exclusivamente no Render.

Referências do provedor: [Dockerfile](https://northflank.com/docs/v1/application/build/build-with-a-dockerfile), [variáveis](https://northflank.com/docs/v1/application/secure/inject-secrets), [portas](https://northflank.com/docs/v1/application/network/configure-ports) e [planos](https://northflank.com/pricing).
