# QA-001 — Relatório de acessibilidade

> Redigido por um agente que **não participou** na auditoria, a partir do mandato e dos relatórios originais; a coordenação conferiu contagens e caminhos.

**Não se declara conformidade com a WCAG 2.2, em nenhum nível.** Não houve percurso critério a critério, leitor de ecrã, utilizadores reais nem avaliação humana. Commit `71db752`; Chrome 158 sem interface; dados sintéticos. As verificações «manuais» foram feitas por um agente de IA com teclas e medições, não por uma pessoa. Detalhe em [achados/browser.md](achados/browser.md); saídas em `docs/reports/qa/evidence/browser/evidence/`.

## Verificações automáticas

Guiões próprios. Não se usou o axe-core.

| Verificação | Resultado | Alcance |
| --- | --- | --- |
| Contraste de texto | Sem falhas nos estados sem itens arquivados | 32 estados por tema (7135 nós) em Vite; mais 4419 nós em claro. Com arquivados: UI-016 |
| Contraste não textual | Falha: UI-012 | Contornos entre 1,36 e 1,95:1 |
| Rótulos e nomes | Sem campos sem rótulo nem controlos sem nome | Estados medidos |
| Estrutura | Um `h1`, sem saltos de nível nem IDs repetidos; `lang` e marcos presentes | Observação: há tabelas sem nome acessível, não contadas como defeito |
| Título de página | Falha: UI-011 | Todos os ecrãs com o mesmo título |

## Verificações manuais ou por medição

| Verificação | Resultado | Alcance |
| --- | --- | --- |
| Teclado | UI-013, UI-017 | Login, navegação e despesa; tema escuro |
| Foco visível | Inconclusivo num campo | 8 ecrãs, cerca de 70 tabulações cada |
| Diálogos | Foco preso, Escape e regresso OK | 5 diálogos na build; a falha em Vite era do modo de desenvolvimento |
| Reflow, texto e espaçamento | Cortes no calendário (UI-024) | 22 páginas: 320×256, texto a 200%, espaçamento |
| Cor | UI-024 | Calendário: «Concluído» e «Vencido» só diferem na cor do contorno |
| Alvos | Sem falha mantida | Calendário; a alegação inicial sobre tamanho de alvo foi retirada |
| Movimento | Não aplicável | Sem transições nem animações observadas |

## Defeitos

| ID | G | Resumo |
| --- | --- | --- |
| UI-011 | P2 | Mesmo título em todos os ecrãs |
| UI-012 | P2 | Contorno dos campos sem contraste suficiente |
| UI-013 | P2 | O foco perde-se após login, ao gravar e no menu estreito |
| UI-014 | P2 | Erros genéricos ou em inglês, sem associação ao campo |
| UI-016 | P2 | Itens arquivados abaixo do contraste exigido |
| UI-024 | P2 | Estado só pela cor; títulos cortados |

**Relacionados:** UI-010 (P2, valores fora de vista em larguras estreitas), UI-017 (P3, ano que não se consegue escrever), UI-025 (P3, foco e retorno na importação).

Os seis defeitos da tabela têm **um só auditor, com reprodução**. A revisão cruzada da interface não os cobriu.

## Itens da secção 17 do mandato

| Item | Estado | Nota |
| --- | --- | --- |
| Critérios aplicáveis WCAG 2.2 AA | PARCIAL | Sem lista de critérios com veredicto |
| Só teclado | FALHOU | UI-013, UI-017; fluxos principais |
| Ordem de foco | PARCIAL | Sem veredicto sistemático |
| Foco visível | PARCIAL | 8 ecrãs |
| Retenção e devolução de foco | PASSOU | 5 diálogos |
| Nomes acessíveis | PASSOU | Automático |
| Labels | PASSOU | Automático |
| Erros associados aos campos | FALHOU | UI-014 |
| Contraste | FALHOU | UI-012, UI-016 |
| Zoom a 200% | PARCIAL | Só emulação por dimensão e texto; zoom real não |
| Redimensionamento de texto | FALHOU | UI-024 |
| Informação só por cor | FALHOU | UI-024; outros ecrãs sem percurso dedicado |
| Áreas de toque | PARCIAL | Sobretudo calendário; sem toque real |
| Leitor de ecrã real | NÃO TESTADO | Declarado indisponível pelo auditor |
| Movimento reduzido | PASSOU | Não aplicável nos estados observados |
| Não declarar conformidade só com ferramentas | PASSOU | Nenhuma declaração |
| Registo separado de manual e automático | PASSOU | Secções acima |

## Nunca verificado

VoiceOver, NVDA ou TalkBack; controlo por voz; cores forçadas e alto contraste do sistema; zoom real do browser ou do sistema; Safari, Firefox e telemóveis; toque; percurso de teclado e formulários abertos em tema claro; anúncio real de mensagens de estado; textos alternativos e demais critérios sem linha acima.

**Para fechar:** corrigir os defeitos, percorrer os critérios aplicáveis um a um, testar com pelo menos um leitor de ecrã real e ter revisão humana.
