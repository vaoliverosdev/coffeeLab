# Coffee Lab

Aplicação web para registrar e explorar o preparo de cafés especiais, reunindo receitas, estoque, extrações, diário sensorial, estatísticas e recursos de IA em um único lugar.

O projeto foi desenvolvido como uma aplicação completa, conectando **frontend, backend, banco de dados, APIs, PWA e Inteligência Artificial**.

## Visão geral

O Coffee Lab nasceu de uma ideia simples: transformar o registro de cada café em um espaço para experimentar, comparar e aprender.

A aplicação permite acompanhar desde o café disponível em estoque até a receita utilizada, os parâmetros de preparo e as percepções sensoriais depois da extração.

## Principais recursos

- Autenticação, perfil e sessão persistente.
- Biblioteca de cafés com busca, filtros, fotos e favoritos.
- Controle de estoque e histórico de movimentações.
- Livro de receitas com etapas, duplicação, compartilhamento e modo guiado.
- Cálculo de café e água a partir do ratio e da quantidade desejada.
- Cronômetro de preparo com registro de extrações.
- Diário sensorial e explorador de perfil sensorial.
- Caderno de bebidas autorais.
- Dashboard com estatísticas e atividade.
- Barista de IA integrado via OpenRouter.
- PWA instalável com recursos offline.
- Cache local e fila para operações realizadas sem conexão.
- Notificações locais.
- Compartilhamento de cafés, receitas, bebidas e extrações em PNG.

## Stack

| Área | Tecnologias |
| --- | --- |
| Backend | Python, FastAPI, SQLAlchemy 2.0, Pydantic 2 |
| Banco de dados | PostgreSQL, NeonDB, Alembic |
| Frontend | HTML5, CSS3, JavaScript Vanilla |
| PWA | Manifest, Service Worker, IndexedDB |
| Visualização | Chart.js |
| Inteligência Artificial | OpenRouter API |
| Desenvolvimento | Git, GitHub, ambiente virtual Python |

## Arquitetura

```text
Coffee Lab
│
├── Backend
│   ├── FastAPI
│   ├── SQLAlchemy
│   ├── Pydantic
│   └── Alembic
│
├── Banco de dados
│   └── PostgreSQL / NeonDB
│
├── Frontend
│   ├── HTML
│   ├── CSS
│   └── JavaScript
│
├── PWA
│   ├── Manifest
│   ├── Service Worker
│   └── IndexedDB
│
└── IA
    └── OpenRouter API
```

## Estrutura principal

```text
.
├── main.py                 # Inicialização da API e registro de rotas
├── core.py                 # Compatibilidade com importações antigas
├── backend/                # Configuração, banco, modelos, schemas e serviços
│   └── routers/            # Rotas FastAPI por domínio
├── requirements.txt        # Dependências Python
├── alembic.ini             # Configuração Alembic
├── alembic/                # Migrações
├── static/
│   ├── index.html          # Interface principal
│   ├── css/                # Estilos na ordem definida em index.html
│   ├── js/                 # app.js, router.js, features/, shared/ e offline/
│   ├── manifest.json       # Manifest PWA
│   └── icons/              # Ícones
└── sw.js                   # Service Worker
```

O navegador carrega os módulos diretamente a partir de `static/js/app.js`. Ao adicionar JS ou CSS, inclua os arquivos em `APP_SHELL` no `sw.js` e atualize a versão do cache e as URLs versionadas no HTML e no Service Worker. Use Node.js 24 para testar as importações e o cache offline.

## Executando localmente

### 1. Clone o projeto

```bash
git clone https://github.com/vaoliverosdev/coffeeLab.git
cd coffeeLab
```

### 2. Crie o ambiente virtual

Use Python 3.14 (versão do Render em `.python-version`). A CI também testa 3.12.

```bash
python -m venv .venv
```

Windows:

```bash
.venv\Scripts\activate
```

Linux/macOS:

```bash
source .venv/bin/activate
```

### 3. Instale as dependências

```bash
python -m pip install --require-hashes -r requirements.txt
```

### 4. Configure o ambiente

Crie um `.env` na raiz quando quiser utilizar PostgreSQL/NeonDB ou recursos externos:

```env
DATABASE_URL=postgresql+psycopg2://USER:PASSWORD@HOST/DBNAME?sslmode=require
SECRET_KEY=uma-chave-longa-e-segura
OPENROUTER_API_KEY=sua-chave
APP_ENV=development
PUBLIC_BASE_URL=http://localhost:8000
ALLOWED_ORIGINS=http://localhost:8000
GOOGLE_CLIENT_ID=seu-client-id-google-opcional
```

Sem `DATABASE_URL`, o ambiente local pode utilizar SQLite para desenvolvimento.

- Sem `.env`, o ambiente local usa SQLite em `coffee_lab_dev.db`.
- Use a connection string do NeonDB em `DATABASE_URL` quando quiser testar com dados reais.
- `OPENROUTER_API_KEY` é necessária para o Barista IA e a leitura visual opcional de embalagens.
- Nunca use o valor padrao de `SECRET_KEY` em producao.
- `GOOGLE_CLIENT_ID` habilita o botao "Continuar com Google"; sem ele o app informa que o provedor esta indisponivel no ambiente atual.

## Testes Automatizados

O projeto possui testes de autenticacao, CRUD principal, isolamento por usuario, protecao contra XSS no frontend, PWA e travas de configuracao de producao.

```bash
python -m pip install --require-hashes -r requirements-dev.txt
python -m pytest -q
node --experimental-vm-modules --test tests/*.test.cjs
```

Esses testes usam um banco SQLite temporario e nao alteram o banco local de desenvolvimento.

Nunca publique chaves ou credenciais no repositório.

### 5. Inicie a aplicação

```bash
uvicorn main:app --reload
```

A aplicação ficará disponível em:

```text
http://localhost:8000
```

Para testar em outro dispositivo da mesma rede:

```bash
uvicorn main:app --host 0.0.0.0 --port 8000
```

## PWA e funcionamento offline

O Coffee Lab foi pensado para continuar útil mesmo quando a conexão não está disponível.

A aplicação utiliza:

- App shell em cache.
- Service Worker versionado.
- Navegação offline.
- Persistência local da sessão.
- IndexedDB para dados previamente carregados.
- Fila de operações de escrita realizadas offline.
- Sincronização quando a conexão retorna.
- Proteção contra sincronizações simultâneas.

O Service Worker não intercepta diretamente as rotas de API. O controle de cache e sincronização dos dados da aplicação é feito pela camada de acesso da própria aplicação.

## Banco de dados

O projeto utiliza SQLAlchemy para acesso ao banco e Alembic para evolução controlada do schema.

Comandos úteis:

```bash
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

## Deploy

O projeto possui configuração para deploy no Render por meio de `render.yaml` e pode utilizar PostgreSQL hospedado no NeonDB.

Em produção, configure as variáveis de ambiente necessárias e utilize uma `SECRET_KEY` segura. Para recursos de e-mail, login social e IA, configure também suas respectivas credenciais no ambiente de deploy.

## Segurança

O projeto inclui validação de senha, verificação de e-mail, recuperação de senha, controle de sessão, limitação de tentativas em rotas sensíveis e validação de uploads.

Credenciais e configurações sensíveis devem permanecer exclusivamente em variáveis de ambiente.

## Deploy Gratuito

O projeto esta preparado para deploy no Render usando `render.yaml`.

Fluxo recomendado:

1. Crie ou mantenha um banco PostgreSQL no Neon.
2. Copie a connection string do Neon com SSL.
3. Entre no Render e crie um novo Blueprint a partir deste repositorio.
4. Configure as variaveis:
   - `DATABASE_URL`
   - `SECRET_KEY`
   - `PUBLIC_BASE_URL`, com a URL publica do Render
   - `ALLOWED_ORIGINS`, com a mesma origem publica do app
   - `SMTP_HOST`
   - `SMTP_PORT`
   - `SMTP_USERNAME`
   - `SMTP_PASSWORD`
   - `SMTP_FROM_EMAIL`
   - `SMTP_FROM_NAME`
   - `GOOGLE_CLIENT_ID`, se quiser ativar login com Google
   - `OPENROUTER_API_KEY`, para o Barista IA e a leitura visual opcional
5. O Render executara:

```bash
python -m pip install --require-hashes -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port $PORT
```

Observacoes:

- O plano gratuito do Render e bom para testes e MVP, mas pode dormir quando fica sem acessos.
- Para uso serio em producao, considere migrar para um plano pago pequeno.
- Mantenha o banco no Neon para preservar dados entre deploys.
- Em `APP_ENV=production`, o app bloqueia startup com `SECRET_KEY` fraca, `ALLOWED_ORIGINS=*`, `PUBLIC_BASE_URL` local ou banco SQLite.

## PWA e Offline

O app possui:

- Manifest PWA valido.
- Service Worker versionado.
- App shell em cache.
- Navegacao offline.
- Sessao local persistente.
- Cache IndexedDB para requisicoes GET por usuario.
- Fila offline para POST, PUT, PATCH e DELETE de dados da aplicacao.
- Sincronizacao automatica quando a conexao retorna.
- Protecao contra sincronizacoes simultaneas.
- Tratamento de erro temporario e permanente.
- Barista IA bloqueado para novas mensagens offline.
- Historico da IA cacheavel quando carregado previamente.

O Service Worker nao intercepta `/api/`, evitando cache inseguro de autenticacao ou respostas da IA. Dados de API sao controlados por `apiFetch()` em `static/js/shared/api.js`.

Se o app instalado nao atualizar, remova o PWA instalado ou limpe os dados do site no navegador. O Service Worker usa versionamento de cache para facilitar atualizacoes.

## Testes Recomendados

1. Online: criar conta, logar, navegar por todas as secoes e cadastrar dados.
2. Cache offline: abrir cafes, estoque, receitas, extracoes, diario sensorial, explorador, bebidas, estatisticas e historico de IA.
3. Desconectar internet e recarregar a pagina.
4. Confirmar que a sessao permanece ativa e os dados carregados aparecem.
5. Criar/editar/excluir dados offline e verificar o indicador de fila.
6. Reconectar e confirmar sincronizacao, atualizacao da interface e fila vazia.
7. Instalar o PWA em navegador compativel e abrir novamente offline.
8. Testar responsividade em desktop, Android e iOS/Safari.
9. Testar compartilhamento PNG em telas desktop e mobile.
10. Testar notificacoes com permissao concedida e negada.

## Producao

Antes de publicar:

- Configure `SECRET_KEY` forte.
- Restrinja CORS para os dominios reais.
- Use NeonDB com SSL.
- Configure `PUBLIC_BASE_URL` com a URL publica do app, por exemplo `https://p01--coffee-lab--z6fy6grlsgby.code.run`.
- Configure SMTP para verificacao de e-mail e recuperacao de senha:
  - `SMTP_HOST`
  - `SMTP_PORT`
  - `SMTP_USERNAME`
  - `SMTP_PASSWORD`
  - `SMTP_FROM_EMAIL`
  - `SMTP_FROM_NAME`
- Configure `GOOGLE_CLIENT_ID` para ativar login com Google.
- Confira a revisão do Alembic e o último teste de recuperação antes da publicação.
- Uploads de imagem ja possuem limite de tamanho, formato e resolucao.
- O backend envia headers basicos de seguranca e evita expor detalhes internos em erros da IA.
- Teste PWA em Chrome desktop, Android e iOS/Safari.
- Configure variaveis de ambiente no provedor de deploy.

## Autenticacao e Seguranca

O Coffee Lab possui validacao de senha forte, verificacao de e-mail por token, recuperacao de senha por link temporario, troca de senha no perfil, login com Google configuravel e limitacao simples de tentativas em rotas sensiveis.

Em desenvolvimento, quando o SMTP nao estiver configurado e `APP_ENV=development`, a API retorna links de teste para verificacao/reset. Em producao, configure SMTP para que os links sejam enviados por e-mail.

Uploads de avatar e foto de cafe aceitam JPG, PNG e WebP ate 5 MB e 16 megapixels. Arquivos invalidos sao rejeitados antes de serem salvos.

## Monetizacao com Anuncios

O caminho mais comum e Google AdSense, mas a aprovacao depende de conteudo publico original, paginas institucionais e conformidade com politicas.

Antes de solicitar AdSense, recomenda-se ter:

- Dominio proprio.
- Pagina "Sobre".
- Pagina de privacidade.
- Pagina de termos de uso.
- Conteudo publico util, nao apenas uma area privada apos login.
- Navegacao clara e sem telas quebradas no mobile.
- Trafego real minimo para validar engajamento.

Como o Coffee Lab e principalmente uma aplicacao logada, anuncios tendem a funcionar melhor em paginas publicas complementares, como blog, guias de preparo, receitas publicas e landing page. Dentro da area privada, anuncios podem atrapalhar a experiencia e reduzir retencao.

## Status

O Coffee Lab está em desenvolvimento ativo, com foco atual em testes gerais, responsividade, PWA instalado, ajustes de produção, documentação e validação antes de uso intensivo.

## Autor

Victor Oliveros

- GitHub: https://github.com/vaoliverosdev
- LinkedIn: https://www.linkedin.com/in/victor-andres-oliveros-p%C3%A9rez-087035382

## Fotos e avatares (18.11)

Os novos uploads são privados e ficam na tabela `stored_images` do mesmo banco da aplicação.
Em produção, use PostgreSQL persistente com backups. A aplicação executa o Alembic ao iniciar
e a migração Alembic 004 atende instalações versionadas. O downgrade remove as imagens.
Monitore a cota do banco, incluindo índices e backups.

Aceita JPG, PNG e WebP estáticos até 5 MB e 16 megapixels. O servidor corrige a orientação,
remove metadados e grava apenas a versão WebP (avatar até 512 px e 128 KiB, café até 1280 px
e 512 KiB). A substituição remove a versão anterior. Guarde os originais separadamente.
A leitura de /api/images/{key} exige Bearer da conta proprietária e conexão.
Avatares do Google continuam externos. Fotos de compartilhamento não entram no banco.

### Importar arquivos antigos

Use um backup confiável fora de static, com as pastas avatars e coffees e os nomes originais.
Configure DATABASE_URL para o banco correspondente, faça backup dele e confira a simulação.

```sh
python import_images.py /caminho/backup/uploads
python import_images.py /caminho/backup/uploads --apply
```

A ferramenta só altera registros que ainda apontam para o mesmo arquivo legado. Pode ser repetida.
Não remove originais nem recupera arquivos ausentes. Sem backup, envie a foto novamente.

## Sessões da conta (18.12)

A migração 005 adiciona users.session_version. A inicialização da aplicação também atualiza bancos existentes. Tokens anteriores à versão 18.12 continuam válidos até vencer ou até a primeira revogação.

- PUT /api/auth/me/password retorna detail e um novo access_token. Substitua o token anterior no cliente. Todos os anteriores perdem acesso, inclusive os emitidos pelo login Google no Coffee Lab.
- POST /api/auth/reset-password consome o link uma vez e exige novo login em todos os dispositivos.
- POST /api/auth/logout-all requer autenticação e encerra todas as sessões do Coffee Lab. O botão Sair comum continua local.

O servidor verifica a versão a cada solicitação autenticada. A revogação não apaga dados offline de outros aparelhos. A fila de alterações fica separada por conta e precisa de nova autenticação para sincronizar.

## Controle de consumo e autenticação (18.13)

Os contadores compartilhados usam PostgreSQL ou SQLite 3.35+ e são criados na inicialização ou com a migração 006.
O limite de autenticação usa janelas por operação e origem. Cadastro, login, recuperação, reenvio e alterações autenticadas também têm contadores por conta. Os identificadores são derivados por HMAC, sem gravar IP ou e-mail na tabela. As janelas vencidas são removidas na próxima tentativa. Verifique a configuração do proxy para que request.client.host corresponda ao cliente real. As tentativas incluem sucessos. Ao atingir o limite, a API responde 429 com Retry-After em segundos.

### Barista IA

| Variável opcional | Padrão por conta |
| --- | --- |
| AI_MINUTE_LIMIT | 4 tentativas nos últimos 60 segundos |
| AI_DAILY_LIMIT | 20 tentativas por dia UTC |
| AI_DAILY_CREDIT_LIMIT | Sem teto financeiro por padrão. Defina um decimal positivo em créditos OpenRouter, com ponto decimal. |

Uma consulta simultânea por usuário. A reserva expira para fins de concorrência após 90 segundos se o processo for interrompido. O tempo máximo de espera pela resposta do provedor é 35 segundos. Não há reenvio automático. Tentativas admitidas, inclusive falhas, contam na cota. Pedidos recusados pelo limite ou por ausência de chave não contam.

GET /api/ai/usage retorna o resumo diário do usuário autenticado. A interface mostra o horário da renovação no fuso local. Os custos vêm de usage.cost e os tokens de usage.total_tokens. Ausência de custo é sinalizada separadamente. O limite financeiro, se configurado, bloqueia a próxima consulta depois de atingir o valor conhecido. A última chamada pode ultrapassá-lo. Para um limite financeiro global, controle também o orçamento na conta do provedor.

Com DATABASE_URL configurada, o operador pode consultar o mês atual via `python ai_report.py`, ou filtrar com `python ai_report.py --month 2026-12 --user-id 42`. O relatório inclui tentativas, tokens informados, créditos conhecidos e custos ausentes por estado. Ele não substitui a fatura. O histórico começa após a instalação da versão. A tabela ai_usage não armazena perguntas nem respostas, e a exclusão de uma conversa não apaga o registro de uso.

## Integração contínua

[Coffee Lab CI](https://github.com/vaoliverosdev/coffeeLab/actions/workflows/ci.yml) roda em pushes, pull requests para main e disparos manuais. A configuração em `.github/workflows/ci.yml` usa permissões de leitura. Não requer credenciais de produção.

- Python 3.12 e 3.14 em Linux, verificação dos pacotes, importação da aplicação antes de instalar pytest, migrações em SQLite e testes da API.
- PostgreSQL 17 temporário com Alembic e testes de concorrência separados. Para reproduzir use DATABASE_URL de um banco vazio de testes, execute `python -m alembic upgrade head`, `python -m alembic check` e `python -m pytest -q tests/postgres_concurrency.py`.
- Node 24 verifica a sintaxe da aplicação e do service worker e executa os testes em `tests/*.test.cjs`.

O workflow não publica versões. Para condicionar a publicação no Render ao resultado dos testes, selecione **After CI Checks Pass** em **Auto-Deploy** no serviço.

### Atualizar dependências

Edite as versões diretas em `requirements.in` e `requirements-dev.in`. O segundo arquivo contém apenas ferramentas adicionais de teste. Recrie os dois arquivos .txt com uv 0.13.14 e revise as alterações antes de enviar.

```bash
uv pip compile requirements.in --python-version 3.12 --universal --generate-hashes --no-header --no-annotate --upgrade -o requirements.txt
uv pip compile requirements-dev.in --python-version 3.12 --universal --generate-hashes --no-header --no-annotate --upgrade -o requirements-dev.txt
python -m pip install --require-hashes -r requirements.txt -r requirements-dev.txt
python -m pip check
```

A revisão 007 cria as tabelas de conversas quando ausentes. Em bancos anteriores já criados pela aplicação, preserva o histórico. O downgrade para 006 também mantém essas tabelas.

## Desempenho

- O painel usa GET /api/dashboard com contagem do dia em America/Sao_Paulo e dados da conta autenticada.
- GET /api/extractions aceita limit de 1 a 100 e offset a partir de zero. Sem limite, devolve o historico completo para clientes antigos e estatisticas. A linha do tempo pede 21 registros para exibir 20 e detectar a proxima pagina.
- A migracao 008 cria o indice por usuario, data e ID. O servidor aplica a revisão pelo Alembic.
- Server-Timing informa os milissegundos ate a resposta da API ficar pronta para envio. Erros HTTP e chamadas a partir de 500 ms geram avisos com metodo, modelo da rota, status e tempo.
- O cache de fotos privadas em memoria guarda ate 24 imagens ou 8 MiB por sessao. Sair da conta limpa esse cache.

## Repetir preparo

Em Extrações, use **Repetir preparo** quando o café e a receita ainda existirem. A prévia online consulta o saldo e recupera a dose efetivamente descontada. Registros antigos sem comprovante usam a dose atual, identificada na tela. Desde a versão 18.38, cada novo preparo guarda sua receita, inclusive moagem, etapas e água prevista. Registros anteriores sem essa cópia dependem da receita atual.

Abrir ou cancelar a prévia não altera o estoque. A confirmação revalida a origem, a dose e o saldo no servidor. Cada novo preparo tem uma chave própria para permitir reenvios sem baixa duplicada.

Use **Avaliar** no histórico para vincular uma degustação à extração. As estrelas opcionais (1 a 5) representam quanto você gostou do preparo. Uma nova escolha atualiza as estrelas do mesmo preparo. Deixar a opção inicial preserva a avaliação anterior. As cinco medidas sensoriais (1 a 10) continuam independentes. Após uma repetição confirmada, a comparação na mesma sessão usa a última avaliação vinculada à origem e a média dos cinco atributos de 1 a 10. O Diário guarda as avaliações. As novas repetições ficam vinculadas em **Extrações → Comparações**, mesmo depois de recarregar a página.

## Favoritos inteligentes e histórico

Em **Extrações**, marque preparos como favoritos ou salve a receita de destaque no livro de receitas. Os destaques não alteram seus favoritos. O melhor preparo é o de maior média sensorial, com preferência pelo mais recente em caso de empate. A melhor receita usa a média das últimas degustações vinculadas a cada preparo avaliado. Em caso de empate, a receita com mais preparos avaliados tem prioridade.

Busque por café, receita, método, observações ou notas percebidas. Combine datas inclusivas em America/Sao_Paulo, método, nota mínima e ordenação. A busca e os favoritos precisam de conexão. A linha do tempo sem filtros e as comparações já consultadas usam o cache offline por conta.

Marque dois preparos em **Comparar** e escolha **Salvar comparação**. Os pares ficam na conta e mostram as avaliações mais recentes, o tempo medido e a dose registrada quando disponível. Nome e método são os do preparo quando há uma cópia histórica. Remover uma comparação mantém os preparos. A migração 009 cria as tabelas de favoritos e comparações. Repetições anteriores à migração podem ser vinculadas manualmente.

## Estoque inteligente

O app soma as baixas de consumo confirmadas de cada café nos últimos 30 dias (datas de São Paulo, incluindo hoje). Divide pelo número de dias desde o primeiro consumo, limitado a 30, incluindo dias sem preparo. Compras e ajustes alteram o saldo, sem entrar na média. Após três dias distintos com consumo na janela, o app projeta a demanda semanal e arredonda para cima os dias de duração e de chegada ao mínimo. A demanda pode superar o saldo disponível.

Em Estoque → Ajustar, defina o mínimo em gramas. Com até sete dias para atingir esse valor, aparece o aviso de reposição. Ao atingir o limite, o alerta de estoque baixo ou crítico tem prioridade mesmo sem histórico. Zero desativa os alertas daquele café. O sino respeita as preferências de estoque. Notificações do sistema dependem de permissão e do app em execução. Offline, a previsão corresponde à última consulta salva.

## Perfil sensorial e Barista

No Explorador sensorial, cada nota conta uma vez por degustação (separe com vírgula, ponto e vírgula ou quebra de linha). As cinco mais frequentes aparecem junto das médias de percepção. As estrelas de preparos vinculados a cafés indicam quais torras tiveram boa avaliação. Uma torra precisa de pelo menos dois preparos, média mínima de 4/5 e liderança sem empate entre as elegíveis para aparecer em destaque.

O app compara notas percebidas em pelo menos duas degustações com os rótulos de cafés com saldo positivo. Soma as frequências das notas coincidentes e usa a torra destacada e os favoritos para desempatar. Sem coincidências, pode sugerir a torra destacada. As sugestões locais não gastam créditos.

Consultar o Barista IA prepara uma pergunta editável com a opção de resumo marcada. Revise antes do envio. Com a opção ativa, a pergunta inclui médias, notas recorrentes, destaque de torra e indicação de estoque quando disponíveis. Comentários do diário e notas não percebidas ficam fora desse resumo. O chat mantém o contexto habitual de cafés, receitas e mensagens anteriores. A resposta pode mencionar o perfil e fica no histórico da conversa.

## Fase 5 · Perfil, conquistas e compartilhamento

Use a migração Alembic 010. Perfis começam privados. Nome de usuário exclusivo, bio pública, métodos e capa são os únicos dados de identidade exibidos pelo link público. O avatar e as notas da conta continuam privados. A capa é reprocessada e os metadados são descartados. O editor local cria avatares sem enviar o desenho a um serviço de IA.

O progresso usa todos os registros atuais, com 10 XP por preparo e 5 por degustação. Níveis em 0, 50, 150, 350, 750 e 1500 XP. A sequência inclui ontem quando ainda não houve preparo hoje. As metas são três dias de preparo na semana e cinco degustações no mês, no horário de São Paulo. A retrospectiva exporta um PNG de 1080 × 1920 do mês ou ano corrente.

O formulário de receita não vincula grão. A API preserva a compatibilidade com clientes anteriores. Em Preparar, escolha um café com saldo e ajuste a dose. A água segue a proporção da receita. O preparo ajusta as quantidades de água reconhecidas nas instruções. Revise passos ambíguos. A dose confirmada é registrada para a repetição, as estatísticas e a baixa idempotente. A água da repetição usa a proporção atual.

Link e QR criam uma cópia acessível a qualquer pessoa com o link. Revogue o link antes de gerar uma nova versão. Revogar não apaga cópias já importadas. A importação requer uma conta. O editor Story continua disponível para imagens.

Em Cafés, abra o cadastro, toque na câmera e use **Tirar foto** ou **Escolher foto**. A leitura padrão roda no aparelho com o Tesseract em português. O primeiro uso requer baixar o leitor. Para tabelas, fotografe de frente, com as linhas visíveis. Se necessário, recorte o rótulo e repita a leitura local. O app destaca sugestões editáveis e mantém os campos digitados. Confira os dados antes de salvar.

A opção **Usar IA** envia a imagem ao servidor para processamento e ao OpenRouter para análise visual. Evite capturas com informações pessoais. O servidor valida e redimensiona a imagem, remove metadados e usa a mesma cota do Barista. A operação não salva a foto no banco, não cria conversa e não cadastra o café. Sem chave, cota ou resposta válida, o leitor local continua disponível.

## Etapa 5.4 · Comunidade

O menu Comunidade oferece Recentes, Seguindo, Salvas e Minhas. Use uma conta conectada. Para publicar e comentar, ative o perfil público. As publicações são visíveis no aplicativo para contas autenticadas e não ficam na fila offline. Tornar o perfil privado oculta suas publicações e comentários dos demais participantes. Eles reaparecem ao reativar o perfil. É possível apagar os próprios posts em Minhas inclusive com perfil privado.

Cada publicação contém texto, foto opcional e, se selecionado, um cartão com método e tempo do preparo ou as cinco notas da degustação. O cartão é uma cópia. Editar ou apagar a origem não modifica o post. As notas privadas e o estoque não são copiados. O autor pode remover comentários de sua publicação. Bloquear interrompe os vínculos de seguimento e oculta o conteúdo entre as contas na comunidade. Perfis públicos e links externos de receitas mantêm suas regras de acesso.

A migração 011 cria as tabelas da comunidade. Configure COMMUNITY_MODERATORS no ambiente do servidor com os e-mails de contas verificadas, separados por vírgula. Sem essa configuração a fila permanece restrita. Moderadores veem o número de denúncias no sino do aplicativo e podem manter ou remover o conteúdo em Comunidade → Moderação. Não há mensagem por e-mail. A denúncia oculta o conteúdo para quem denunciou mesmo se a moderação o mantiver. A fila não mostra a identidade do denunciante.

## Explorar e notificações

Em Comunidade → Publicar, escolha uma ficha de receita ou um café com avaliação de 1 a 5. A prévia indica os campos públicos. Explorar considera os últimos 500 cartões visíveis, agrupa cafés por nome, torrefação, origem e torra e usa a nota mais recente de cada autor. Receitas são ordenadas por curtidas. A afinidade usa notas recorrentes e a torra preferida do visitante.

A central mantém até 50 interações recentes visíveis de perfis públicos, além de desafios e avisos do app. Leituras e filtros de notificação ficam no navegador por conta. Push de seguidores, curtidas e comentários é opcional por dispositivo e usa avisos genéricos com intervalo de dois minutos. Os demais alertas atualizam com o app aberto.

Em produção, configure HTTPS, PUBLIC_BASE_URL e SECRET_KEY estável. A chave VAPID deriva de SECRET_KEY com separação de domínio. Se trocar o segredo, reative o push nos dispositivos. Trate endpoints de assinatura como dados confidenciais. A migração 012 adiciona as tabelas community_alerts e push_devices.

## Estoque e preparo mobile (18.37)

Aplique a migração Alembic 013 antes de publicar a API. Os novos registros de saldo e estado do pacote ficam em stock_audits, vinculados à movimentação e, quando aplicável, à extração. Registros anteriores continuam disponíveis sem saldos reconstruídos. O histórico pertence ao pacote e é removido junto com ele.

O POST /api/stock/{stock_id}/refill exige operation_id (UUID) na query. Mantenha o mesmo UUID em cada tentativa da mesma compra. Uma nova compra requer outro UUID mesmo se o peso for igual. Uma repetição retorna o saldo atual sem fazer nova entrada. Alterar o pacote, peso ou observação da mesma operação gera conflito. Clientes anteriores precisam atualizar a PWA. A fila antiga usa o UUID da ação para reenvios.

Para preparar, deslize entre os cafés com saldo e toque no pacote desejado. A seleção é explícita mesmo com apenas uma opção. O volume indicado é uma meta editável. Não representa uma leitura de balança.

## Precisão dos preparos (18.38)

A migração 014 acrescenta o histórico de parâmetros sem reconstruir valores antigos. Aplique `alembic upgrade head` antes de atualizar o servidor.

- Em cada etapa, informe opcionalmente quantos gramas adicionar ou o total na balança e a duração em segundos. Sem quantidade explícita, o app tenta interpretar o texto.
- Ao finalizar, o relógio para. Informe a água medida ou confirme a sugestão se ela coincidir com a balança. Deixar em branco preserva a medida como desconhecida. Ao repetir, confirme a água novamente.
- O horário de conclusão acompanha a fila offline. A data do histórico segue São Paulo. As estatísticas de consumo usam apenas medidas conhecidas.

## Sincronização offline (18.39)

Abra **Menu → Sincronização** ou toque em **Revisar** no aviso de pendências. A central mostra os dados da conta ativa neste navegador e o horário do último envio confirmado da fila em São Paulo.

- Para ajustes em conflito, compare o estoque atual e confirme o novo saldo ou escolha **Manter servidor**. O app envia a versão conferida. Uma mudança posterior exige nova revisão.
- **Descartar** remove apenas a ação local selecionada. Não desfaz alterações já recebidas pelo servidor.
- Com o app aberto e conectado, falhas temporárias elegíveis aguardam 5, 10, 20 segundos e assim por diante até 5 minutos, respeitando esperas maiores solicitadas pelo servidor. Envios de criação sem chave de operação e sem confirmação exigem conferência manual para evitar duplicação.
- A fila permanece no navegador após sair. Entre novamente com a mesma conta. Limpar os dados locais ou desinstalar o navegador pode apagar pendências.
- As abas coordenam envios por conta via Web Locks. Em navegadores sem esse recurso, uma transação IndexedDB coordena a reserva temporária. Preparos e reabastecimentos mantêm o identificador da operação no reenvio.

## Revisão da comunidade (18.40)

- Em Comunidade → Meus comentários, veja e exclua suas respostas mesmo com o perfil privado. A lista mostra apenas o que você escreveu, sem expor a publicação original.
- Dentro do aplicativo, bloquear interrompe os vínculos de seguidor nos dois sentidos e oculta as interações entre as contas. Desbloquear não restaura os vínculos. O cartão público continua acessível sem login pelo link. Para ocultá-lo de todos, desative o perfil público.
- Excluir uma publicação remove o conteúdo e os comentários da comunidade, limpa alertas e marcações vinculados e encerra denúncias da conversa. O registro original no diário permanece intacto.
- As datas da comunidade e os desafios das notificações seguem o horário de São Paulo.

## Cold Brew 2.0 (18.43)

Em **Preparo → Cold Brew**, defina o estilo, a moagem, a água, a dose, o filtro e o tempo na geladeira (15 minutos a 48 horas). Salve a receita. Em **Preparar**, escolha o café e confirme o horário de início, inclusive se já começou nas últimas 48 horas.

O início exige conexão e desconta os grãos uma vez. Acompanhe várias infusões em **Início**, mesmo durante outro preparo. O relógio continua com o app fechado. Ative as notificações do navegador e marque o lembrete para receber o aviso. A entrega pode atrasar se o servidor estiver suspenso.

Toque em **Iniciar filtragem** ao retirar o café da infusão. Registre o volume filtrado, a diluição, a nota e as observações. A finalização offline fica na fila local até reconectar na mesma conta e navegador. Descartar exige conexão e mantém o consumo dos grãos.

### Testes de navegador

O job Playwright em `.github/workflows/ci.yml` inicia a API em loopback com SQLite descartável e usa o Chrome com toque e telas móveis simulados. O teste em `tests/browser/flows.cjs` cria duas contas locais, registra uma receita pelo formulário, simula o intervalo da infusão, encerra o preparo offline e verifica estoque e histórico após reconectar duas abas. O endereço do servidor de escrita permanece fixo em loopback. Os testes PostgreSQL cobrem concorrência em sessões independentes. Para repetir, execute o fluxo Coffee Lab CI em Actions.

## Arquitetura (18.42)

Consulte as [decisões do backend e frontend](docs/architecture.md) e o [OpenAPI v1](https://p01--coffee-lab--z6fy6grlsgby.code.run/api/v1/openapi.json).


## Banco de dados (18.44)

O servidor aplica `alembic upgrade head` antes de aceitar tráfego. No PostgreSQL um bloqueio transacional serializa as inicializações. A migração 016 só acrescenta índices. Para uma instalação antiga sem versão, inicie a aplicação antes de usar a CLI. Ela verifica a presença das tabelas e colunas da versão 18.43 antes de registrar a revisão 015. Bancos incompletos exigem revisão manual. Não use stamp para ignorar divergências.

O histórico aceita `cursor` retornado em `next_cursor`, mantendo filtros e ordenação. Recomece da primeira página ao alterar filtros ou notas. O parâmetro offset continua disponível para clientes anteriores e comparações. A rota autenticada `/api/v1/stats` aceita period, method e profile. Os dias seguem America/Sao_Paulo. O serviço lê os campos necessários em lotes de 256 e agrega no servidor.

### Cópia diária opcional

O workflow backup.yml fica desativado até configurar o destino. Para PostgreSQL com acesso direto via TLS, use uma conta com leitura de todas as tabelas e sequências necessárias. Crie um bucket S3 privado com versionamento, política de retenção e uma credencial de escrita limitada ao prefixo coffee-lab/. Guarde a chave privada de age fora do GitHub, em local recuperável e com acesso restrito.

1. Gere o par com `age-keygen -o coffee.key` em máquina segura e obtenha o destinatário público com `age-keygen -y coffee.key`.
2. Restrinja o ambiente GitHub database-backup à main. Cadastre PGHOST, PGDATABASE, PGUSER, PGPASSWORD, AWS_ACCESS_KEY_ID e AWS_SECRET_ACCESS_KEY como secrets do ambiente. Use o host direto do Neon. Cadastre AGE_RECIPIENT (público), BACKUP_BUCKET e AWS_DEFAULT_REGION como variáveis do ambiente.
3. Defina a variável **do repositório** BACKUPS_ENABLED como true. Execute manualmente e valide a primeira recuperação isolada. O agendamento diário é às 06h17 UTC. Monitore as falhas do workflow e a idade da última cópia no destino. Remova a variável para suspender novas cópias.

### Recuperação

O CI gera uma chave efêmera, cifra o dump de teste, restaura em outro PostgreSQL lógico no mesmo serviço descartável e verifica dados, revisão e metadados. Repita periodicamente com uma cópia real em ambiente isolado, sem envio de e-mails ou notificações. Use cliente e servidor PostgreSQL compatíveis com a versão de pg_dump. O arquivo inclui os dados do banco e as imagens nele armazenadas. Credenciais externas, papéis e permissões do cluster exigem gestão separada.

```bash
# Configure PGHOST, PGUSER e autenticação do destino isolado antes de continuar.
set -eo pipefail
createdb coffee_recovery
age -d -i /secure/coffee.key backup.dump.age | pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d coffee_recovery
psql -d coffee_recovery -c 'SELECT version_num FROM alembic_version'
psql -d coffee_recovery -c 'SELECT count(*) FROM users'
```

Confira as contagens e amostras de saldo, histórico, fotos e preparos em andamento. Registre o tempo de restauração e a data da cópia. Valide a aplicação isolada antes de decidir qualquer troca de banco.


## Segurança e privacidade (18.45)

Será necessário entrar novamente. Os tokens anteriores à migração 017 não estão no registro de sessões. A PWA solicita o modo de navegador com X-Coffee-Session. O JWT permanece em cookie HttpOnly, SameSite Strict e Secure em produção. O marcador no navegador precisa corresponder ao cookie. Integrações com Bearer ainda recebem um token por login e precisam protegê-lo. Sessões duram sete dias e o servidor valida cada uma na mesma consulta da conta.

Em Perfil → Dispositivos e privacidade, cada login mostra navegador, plataforma aproximada e datas de entrada e vencimento. A revogação vale para novas consultas ao servidor. Um aparelho sem conexão pode continuar exibindo informações armazenadas. Sair offline não encerra a sessão remota. Use outro aparelho para revogá-la. Após trocar a senha ou sair de todos os dispositivos, reative o push se necessário.

A exportação em JSON inclui dados sincronizados, com binários em Base64. A conta pode gerar até três arquivos por hora. O arquivo contém dados privados. Para excluir a conta, digite EXCLUIR e confirme com a senha atual ou, para contas exclusivamente Google, com a identidade vinculada. A operação remove dados ativos e as conversas das publicações excluídas. Não recupera informações já copiadas ou compartilhadas por terceiros. Backups e logs seguem a retenção de seus respectivos serviços.

Antes do lançamento, revisar com profissional de privacidade as finalidades, bases legais, prazos de retenção, operadores externos (incluindo IA), transferências, solicitações de titulares, resposta a incidentes e tratamento de exclusões durante uma recuperação de backup. A implementação não certifica conformidade jurídica.

## Operação (7.5)

- O CI restaura um PostgreSQL de teste e inicia uma homologação temporária em loopback. Executa 80 consultas com oito clientes concorrentes, valida respostas, exige p95 abaixo de 3 segundos e verifica a exportação e a exclusão da conta fictícia. O resultado mede o executor de CI.
- O serviço expõe /health/live e /health/ready. A segunda rota exige acesso ao banco. O workflow Coffee Lab availability verifica a versão pública a cada seis horas, incluindo a recusa de acesso sem login. Falhas aparecem no GitHub Actions. Esse intervalo reduz chamadas ao plano gratuito e não garante detecção imediata.
- Os logs estruturados de API incluem rota parametrizada, status, duração até os cabeçalhos e X-Request-ID. O resumo do processo é emitido a cada cinco minutos enquanto o servidor fica ativo. Consulte os logs no Render. Para consultar o resumo e os últimos 30 erros 5xx por processo, configure OPS_METRICS_TOKEN aleatório de pelo menos 32 caracteres no servidor e envie em X-Ops-Token para /api/ops/metrics. Sem segredo, a rota responde 404. Nunca inclua essa chave na PWA. O p95 usa até 1024 solicitações recentes. Reiniciar limpa os contadores em memória.
- render.yaml define publicação após aprovação do CI e verificação de atividade sem consulta ao banco para serviços geridos pelo Blueprint. Serviços criados manualmente precisam de configurações equivalentes no painel. Use --no-access-log no Uvicorn para evitar registros padrão com URLs completas.
- Para reverter o código, restrinja o ambiente GitHub render-recovery à main, configure aprovação de um responsável e secrets RENDER_API_KEY e RENDER_SERVICE_ID com privilégio mínimo. Execute Render recovery com o ID de um deploy anterior desativado e compatível com o banco. Verifique a saúde e os fluxos após a reversão. O workflow não desfaz migrações. Corrija também a main antes de publicar de novo. Sem as credenciais, use a reversão do painel do Render.


## Hospedagem em Docker (7.6)

[Coffee Lab no Northflank](https://p01--coffee-lab--z6fy6grlsgby.code.run) é o endereço principal. O Render permanece disponível durante a validação. Antes de trocar de endereço, sincronize os registros offline no aparelho de origem.

Consulte o [guia de implantação e reversão no Northflank](docs/northflank.md). Mantenha a origem anterior durante a validação e a sincronização das filas offline.
