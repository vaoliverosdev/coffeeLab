# Coffee Lab · Revisão mobile 18.36

[Versão examinada](https://github.com/vaoliverosdev/coffeeLab/tree/845e4f1352defe2930a47af467943455d6ff0e8a) · Dezembro de 2026

Chrome emulado com toque, HTML e módulos reais e dados fictícios. A revisão isolou as telas do login, do carregamento inicial e dos serviços externos. O avatar externo e alguns ícones da navegação podem faltar nas capturas. Os testes não cobrem Safari, instalação como PWA, teclado virtual nem câmera física.

## 375 × 812 · Tema escuro

| Início | Notificações | Preparo |
| --- | --- | --- |
| ![Favorito vazio](home.jpg) | ![Sino aberto](bell.jpg) | ![Segunda etapa](brew.jpg) |

O painel do sino ocupa 351 px e deixa 12 px dos dois lados. Os itens excedentes rolam dentro da lista. Em 320, 390 e 430 px o painel também permaneceu dentro da largura disponível. A ação Limpar pode ganhar uma área de toque maior. O aviso de favorito vazio cabe em duas linhas e pode ser encurtado para “Escolher favorito”.

O botão principal ocupa toda a largura útil e tem 72 px de altura. Pausar e Reiniciar têm 48 px. A etapa de 50 g seguida de mais 80 ml mostrou 130 g. A água exibida é uma estimativa baseada no texto. Em teste da função de leitura, “Despeje 2 vezes 50 g” resultou em 50 g. Para preparo com dose ajustada, unificar o número da instrução e a meta calculada. Preservar a correção manual e distinguir água prevista de água efetivamente registrada.

## Compartilhamento

| Ao abrir | Após escolher cor e fonte |
| --- | --- |
| ![Story](share.jpg) | ![Controles após rolagem](options.jpg) |

Na primeira imagem, o rodapé cobre parte das amostras. Para chegar às fontes, o usuário rola e perde o topo da prévia. A largura dos carrosséis permite acessar a última opção. Recomendo manter uma prévia compacta acima de uma faixa de controles com abas Cor, Fonte, Texto e Formato. A câmera deve continuar acessível e o rodapé deve manter o botão de exportação visível.

## Feed com foto e telas menores

| 320 × 568 | 390 × 844 | Notificações no tema claro |
| --- | --- | --- |
| ![Feed compacto](share320.jpg) | ![Feed claro](share390.jpg) | ![Sino claro](bell390.jpg) |

Os botões da foto cobrem as medidas na prévia do feed. Movê-los para fora da arte. Eles não fazem parte do canvas exportado.

| Última etapa em 320 × 568 | Última etapa em 390 × 844 |
| --- | --- |
| ![Preparo compacto](brew320.jpg) | ![Preparo claro](brew390.jpg) |

O total de 250 g está correto nas duas telas. Na menor, após avançar, o tempo saiu da área visível. Manter o relógio compacto fixo, reduzir o bloco de próxima etapa e ocultá-lo no fim.

O serviço publicado respondeu com coffee-lab-v18.36 em /sw.js. [Teste de Story](https://github.com/vaoliverosdev/coffeeLab/actions/runs/49422342811) · [Teste de feed e verificação de versão](https://github.com/vaoliverosdev/coffeeLab/actions/runs/49422604574).

## Ordem recomendada do roadmap

1. **6.1 + 6.5** — Escolha explícita do pacote, reabastecimento com identificador de operação e lançamento único. Testar reenvio após perda de resposta, duas compras legítimas de mesmo peso e concorrência no PostgreSQL. Saldo final e histórico precisam concordar.
2. **6.2** — Preservar os parâmetros no momento da extração. Corrigir repetições de despejo e a escala ao repetir uma receita. Cobrir pausa, recuperação, virada do dia e edição posterior da receita.
3. **6.3** — Uma sincronização por conta entre abas, espera progressiva, estado da última sincronização e revisão individual de conflitos. Validar troca de conta com fila pendente.
4. **6.4** — Revalidar perfis privados, bloqueios, denúncias, remoção de conteúdo e notificações em testes com duas contas.
5. **6.5** — Converter medições desta revisão em testes com limites explícitos. Validar em Safari iOS, Chrome Android e PWA instalada. Os testes desta branch são exploratórios.

Antes de ampliar o beta, antecipar da fase 7 a homologação, restauração de backup e monitoramento. Corrigir o editor na fase 8. Antecipar de 10.1 o cadastro mínimo de equipamentos que alimenta a fase 9. Depois, ampliar gestão, comunidade e integrações nas fases 10 a 12. Medir retenção e custos durante o beta antes de decidir os planos das fases 13 e 14.
