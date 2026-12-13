# Frontend e acessibilidade

O frontend não tem regras de negócio ([AGENTS.md](../../../../AGENTS.md)). Erros e
listas estão em [erros](erros-e-falhas-silenciosas.md); sessão e papéis em
[segurança](seguranca-permissoes.md). Browser:
[Standard §3.5](../../../../docs/engineering/01-engineering-standard.md).
**Não declarar conformidade WCAG sem leitor de ecrã e verificação manual.**

## Estado e informação não dependem só da cor nem da posição
QA-001: UI-024, UI-012, UI-016.
- **Prevenir:** estado com texto ou ícone com nome; contraste de texto 4,5:1 e de contornos 3:1, **também nos estados arquivado e desativado**, nos dois temas.
- **Detetar:** teste de contraste que inclui esses estados e os contornos; ver em escala de cinzentos.
- **Rever:** classe que só muda a cor; opacidade sobre texto; botão só com ícone sem nome acessível.

## Cada ecrã identifica-se e o teclado não se perde
QA-001: UI-011, UI-013, UI-025.
- **Prevenir:** título próprio por ecrã; depois de entrar, gravar ou abrir um menu, o foco vai para um sítio previsível; o resultado é anunciado.
- **Detetar:** percorrer o fluxo só com teclado e ver onde está o foco após cada ação.
- **Rever:** rota nova sem título; elemento focado removido sem destino.

## A interface mostra a ordem e o sentido do que aconteceu
QA-001: UI-029, UI-032, UI-033.
- **Prevenir:** listas de categorias ordenadas como a pessoa as lê (pai e filho, em português); a seta de uma transferência ou de um pagamento de cartão segue o sentido do dinheiro; uma lista que depende de uma tarefa em curso atualiza-se quando ela termina.
- **Detetar:** ver a ordem e a seta com dados reais; terminar um backup e confirmar, sem recarregar, que a lista do destino mostra o novo.
- **Rever:** `sort` sem `localeCompare` em português; seta fixa por tipo de movimento; lista carregada uma vez e nunca invalidada.

## Em ecrãs estreitos nada fica inalcançável
QA-001: UI-010.
- **Prevenir:** conteúdo que reflui ou rola dentro da sua área; nada de `overflow-x: hidden` a esconder valores.
- **Detetar:** 320, 390, 821 a 900 px e texto a 200%, com valores longos; confirmar que valores e ações se **veem**, não só que não há barra horizontal.
- **Rever:** larguras fixas; medição que passa porque o corte está escondido.
