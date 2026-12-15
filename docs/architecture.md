# Coffee Lab · Decisões de arquitetura

## 7.1 · Contrato HTTP e regras de negócio

A versão 18.42 aceita `/api/v1/` e mantém os endereços `/api/` usados por instalações antigas e pela fila offline. As duas formas chegam à mesma rota, autenticação e transação. A versão é identificada pelo cabeçalho `API-Version`. Consulte [o contrato da v1](https://coffee-lab.onrender.com/api/v1/openapi.json) no servidor da aplicação. O OpenAPI legado continua em `/openapi.json`.

- Rotas de estoque, extrações e dashboard autenticam a conta e entregam seu identificador aos serviços em `backend/services/`. O relógio do dashboard é passado pela rota para permitir testes em datas específicas.
- Escritas de estoque e extrações mantêm os comprovantes, a auditoria e o saldo na mesma transação. Preserve o identificador e o corpo da operação em novas tentativas, inclusive ao trocar a versão do endereço.
- Os modelos e esquemas da comunidade estão em `community_models.py` e `community_schemas.py`. O módulo `models.py` continua importando as tabelas para o Alembic. As permissões compartilhadas entre comunidade, perfil e notificações ficam em `services/community.py`.
- Serviços sinalizam falhas de negócio com `ServiceError`. A camada HTTP em `backend/api.py` mantém o status, os cabeçalhos de controle e o campo `detail`, com `code` para identificação programática. A validação retorna uma lista de campos, tipos e mensagens sem repetir o conteúdo bruto. Uma falha imprevista recebe resposta genérica. Respostas de sucesso mantêm seus formatos, incluindo listas e arquivos.

A migração é incremental. Os demais domínios ainda podem conter regras nas rotas. Ao extrair outro serviço, mantenha a autorização na entrada, filtre os registros pelo dono dentro do serviço e cubra o contrato nas duas URLs. Para mudanças incompatíveis, crie uma versão separada e preserve a v1 durante a transição.

## 7.2 · Navegação, sessão e eventos

- `shared/state.js` concentra a sessão e as coleções por conta. Use `collectionLoader` para descartar respostas atrasadas de buscas ou contas anteriores. O cache e a fila conservam as chaves antigas quando o transporte usa a v1.
- `shared/actions.js` associa ações permitidas a um contêiner e trata cliques em cartões gerados depois da abertura da tela. Identificadores devem ser inteiros positivos. A ação em andamento desativa o respectivo botão.
- `router.js` distingue telas imediatas das carregadas sob demanda. Estatísticas, comunidade, descoberta, bebidas e editor de compartilhamento usam importações dinâmicas. O service worker mantém seus arquivos disponíveis para instalação offline. Isso adia a execução do código, mas a instalação ainda baixa os módulos.
- A calculadora é inicializada uma vez. O preparo guiado e o planejamento usam exportações de módulos. Alguns manipuladores antigos, como os do explorador sensorial, ainda usam o objeto global.

### Escolha de linguagem

Manter módulos JavaScript nativos preserva a publicação direta no Render e a instalação da PWA. A primeira candidata para tipagem gradual é a camada de estado, com JSDoc e checagem sem emissão. Antes de introduzir TypeScript compilado, medir erros evitados, custo de build e impacto na lista de arquivos offline. Não há nova dependência de compilação nesta versão.

### Verificação

Execute `python -m pytest -q` e `node --experimental-vm-modules --test tests/*.test.cjs`. O GitHub Actions também testa migrações, concorrência no PostgreSQL e navegação com Playwright. O teste de dependências recusa importações de rotas e frameworks HTTP pelos serviços. O teste de módulos verifica arquivos offline, ciclos e carregamento sob demanda.
