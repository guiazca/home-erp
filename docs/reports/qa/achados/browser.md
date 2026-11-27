# Achados — browser, UX, acessibilidade e localização (UI)

**Relatório FINAL do bloco** (26/11 e retoma de 27/11, antes das 00:40). Commit
`71db752`; Chrome 158 sem interface com perfil descartável; PostgreSQL 17 e API
próprios; web em Vite dev até ~21:14 de 26/11 e depois a `apps/web/dist`; em
27/11 com o controlador **sem rede** (uma amostragem: 10 processos, 0 ligações
fora do loopback); semente 20261126. Reproduções e instrumentos:
[`evidence/browser/`](../evidence/browser/) (um guião `repro/<ID>.mjs` por
achado; capturas só na cópia local). **A coordenação não repetiu este bloco**
(exceto o que coincide com a verificação de CON-008/018). Houve
**[revisão cruzada](#revisão-cruzada-xui-2711)** dos principais em 27/11.

**28 defeitos: 0 P0, 5 P1, 15 P2, 8 P3.** As 28 reproduções saíram com 1, cada
uma em base vazia, na forma final (a UI-026 com respostas de backup simuladas).
**Não se declara conformidade WCAG;** não houve leitor de ecrã.

**Correções face ao parcial:** retirada a falha de tamanho de alvo (WCAG 2.5.8:
a exceção de espaçamento aplica-se) · a UI-018 «ausente» era um falso negativo,
causado por um defeito real (**UI-027**, novo) · «editar conta» e «editar cartão
alimentação» só tinham passado em registos **com** movimentos · UI-002 em
repartição e regularização passou de suspeita a confirmada · UI-019 deixou de ser
provisória.

## P1

| ID | Defeito | Observado | Relação |
| --- | --- | --- | --- |
| **UI-001** | **A interface web não permite terminar sessão** | Nenhum controlo em 22 ecrãs; a API tem `POST /auth/logout` (204). Num dispositivo partilhado não se fecha o acesso. ADR-0020 e `current-state` dão o *logout* como existente | Novo |
| **UI-002** | **«1.234» é guardado como 1,234** | Fatura (total; consumo «2.500» → 2,5), recorrência, **repartição de débito** (1,23 de um débito de 2 000) e **regularização** (o diálogo diz «faturou menos 1.234 EUR» e grava 1,234): 201 e valor mil vezes menor para quem usa o ponto nos milhares. A despesa recusa o mesmo texto; os outros 19 campos têm validação nativa (não submetidos um a um) | Novo. **Gravidade a rever na consolidação** contra o critério de «corrupção financeira»; o valor errado é visível no ecrã |
| **UI-003** | Falha de rede sem mensagem em **14 de 23** formulários; após resposta perdida, repetir **duplica em 12** | 69 casos. Com chave de idempotência fica 1 linha | **Amplia CON-008 e CON-018** (bloqueadores): contrato, convite e cartão alimentação duplicam **mesmo mostrando mensagem** |
| **UI-006** | O histórico de faturas mostra as **36 mais antigas** | Com 40, as 4 mais recentes desaparecem sem aviso (`orderBy asc`, `take 36`) | **= FIN-004 = DOM-006** (terceira deteção por um auditor diferente) |
| **UI-019** (era P2 provisória) | Emparelhar transferências é **um clique sem confirmação, e anular não repõe os dois movimentos** | Os saldos passam de 923/1077 para **1000/1000**. **Manual:** os originais desaparecem da lista, da pesquisa e da exportação; sem reativação; só voltando a registar à mão (as linhas ficam `CANCELLED` na base, sem rota). **Importado:** recarregar os **mesmos ficheiros** cria movimentos novos e repõe os saldos; categorias outra vez; os originais e as ligações não regressam | Ver «Decisão do proprietário» abaixo |

## P2 com reprodução validada

| ID | Defeito |
| --- | --- |
| UI-004 | Erro da API apresentado como «não há dados» em 10 ecrãs; Dashboard fica em «A carregar…»; com a API parada, o recarregar mostra o login com «Criar» |
| UI-005 | Sessão revogada ou expirada não leva ao login: **dados em cache continuam visíveis** (o servidor recusa pedidos novos) |
| UI-007 | Lista de transações para nas 100, sem paginação nem aviso |
| UI-008 | Seletor de débito só oferece as 200 despesas mais recentes; sem contorno encontrado na interface |
| UI-009 | Só leitura vê ações de escrita em 15 ecrãs; em «Precisa de atenção» o 403 é silencioso. Servidor correto (0 escritas) |
| UI-010 | Valores das transações fora de vista a 390 e 821–900 px |
| UI-011 | Todos os ecrãs têm o título «Home ERP» (WCAG 2.4.2) |
| UI-012 | Contorno dos campos a 1,36–1,95:1 (WCAG 1.4.11) |
| UI-013 | Foco do teclado perde-se após login, ao gravar e no menu estreito |
| UI-014 | Erros genéricos ou em inglês, sem associação ao campo |
| UI-015 | Moeda preferida ignorada; pela interface não se cria cartão de crédito em BRL num agregado EUR |
| UI-016 | Contas e cartões arquivados abaixo de 4,5:1 |
| UI-018 | Um formulário desatualizado repõe notas antigas sem aviso (200). No editor de cartões, que reenvia limite e conta de pagamento: só leitura de código |
| UI-024 | Calendário: «Concluído» e «Vencido» **só diferem na cor do contorno** (verde contra vermelho); títulos cortados |
| **UI-027** (novo) | Conta ou cartão alimentação **sem movimentos não grava edições**: o saldo inicial vem preenchido num formato que o próprio campo recusa; não sai pedido nem há mensagem da aplicação. Contorno: reescrever o saldo |

## P3

UI-017 (o ano do relatório anual não se consegue escrever) · UI-020 (datas ISO,
decimais com ponto e 6 casas em português) · UI-021 (estados enganadores,
incluindo «Nada em dívida» enquanto as faturas carregam) · UI-022 (formulários
perdem-se sem aviso) · UI-023 (convite ignorado em silêncio) · UI-025
(importação: usabilidade e foco) · UI-026 (coluna «Data (UTC)» com hora local;
respostas simuladas) · **UI-028** (novo: um montante enorme aparece com **um
cêntimo a menos**, porque a apresentação usa `Number`; o valor guardado está
certo; ADR-0013).

## Revisão cruzada (XUI, 27/11)

Outro revisor, só com as afirmações, instrumentos próprios e os ecrãs reais num
Chrome sem rede ([`evidence/xui/`](../evidence/xui/)); cada reprodução deu
«presente» em duas execuções em base nova. **Não refutou nenhuma:** 7
confirmadas e 2 com âmbito diferente. A coordenação não repetiu. Não usou nginx
real (o 504 é simulado) nem fez cliques físicos por coordenadas.

| Aqui | Veredicto | Gravidade do revisor | O que acrescenta ou corrige |
| --- | --- | --- | --- |
| UI-001 | Confirmado: 699 controlos em 25 vistas, nenhum de saída | **P2 (diverge)** | Contorno: apagar os dados do site; **não revoga** a sessão no servidor |
| UI-002 | Confirmado | P1 (igual) | **A fatura não tem editar nem eliminar**, nem na API. O revisor vê argumento para P0 e mantém P1 porque o livro não muda |
| UI-003 | **Âmbito próprio:** 12 de 14 formulários sem mensagem; **9 de 14 duplicam** | P1 (igual) | Contraria a [estratégia da API](../../../architecture/03-api-strategy.md) («idempotency key em … mutações repetíveis»). Contas, cartões e taxas duplicados **não se apagam** |
| UI-019 | Confirmado: um clique, um `POST`, sem diálogo | **P2 (diverge)**, manual e importado | **Refez o estado nos ecrãs**: manual, registando de novo e religando fatura e cobrança; importado, recarregando os dois CSV. São registos **novos**, e é preciso lembrar os dados (os originais deixam de se ver) ou ter os ficheiros |
| UI-007 (= PRF-001) | Confirmado | **P2** | A pesquisa encontra a despesa e permite anular; o CSV inclui-a. P1 se rever o mês neste ecrã for essencial |
| CON-018 / PRF-004 | Confirmado | P2 | **O 2.º clique pode dizer «Importadas: 0. Ignoradas: 2.» quando entraram 2** (com a API ainda a processar, 1/1). Sem duplicação |
| UI-027 | **Âmbito diferente** | P2 (igual) | Só falha enquanto o «Saldo inicial» não for reescrito |
| UI-005 | Confirmado (revogação 2/2, expiração 1/1) | P2 (igual) | O servidor recusa; a interface não reage |
| UI-004 | Confirmado | P2 (igual) | 11 ecrãs com falso vazio; 7 mostram o erro corretamente; Configurações → Utilizadores por testar |

**Não revistos:** UI-006 no ecrã (coberta pela API em FIN-004), UI-008 a 018 não
listados acima e UI-020 a 026, 028.

**Causa comum apontada:** em `api.ts`, uma falha de rede é um `TypeError` e uma
página HTML um `SyntaxError` (o corpo é lido **antes** de se testar
`response.ok`); muitos ecrãs só mostram `ApiError`.

## Decisão do proprietário: gravidade da UI-019

**Informação nova da revisão cruzada:** a recuperação **dentro da aplicação é
possível, mas só com registos novos**; os originais ficam anulados. A pergunta ao
proprietário passa a ser se isso é «recuperação». Texto do auditor original:

O auditor classifica **P1 e não P0** porque os dados não são destruídos e há
recuperação (voltar a registar ou reimportar). Mas escreve: **«se o proprietário
entender "recuperação" como recuperação dentro da aplicação, o caso manual cumpre
o critério P0»** (operação irreversível sem recuperação). Há ainda uma decisão de
negócio: (a) só confirmação e avisos — recomendada pelo auditor antes da 1.0.0;
(b) «desemparelhar» atómico (funcionalidade, em congelamento); (c) mostrar os
anulados com «registar de novo» pré-preenchido. Não testado: responsável,
ligações a faturas e cobranças (**suspeita por código** de que são libertadas),
cartão e reimportação sem identificador externo.

## Passou nos cenários executados

22 ecrãs sem exceções JS; mensagens de login iguais para utilizador inexistente;
registo, recuperação e mudança de palavra-passe; só leitura **no servidor** (403,
0 escritas); duplo clique com tempos plausíveis **48/48 com uma linha** (com
0 ms duplica); «hoje» no dia do agregado perto da meia-noite 48/48; exportação de
transações reconciliada (139 linhas, soma igual à base); sem scroll horizontal de
página em 223 estados (escuro) e 154 (claro); contraste **de texto** sem falhas em 32 estados
por tema, fora dos arquivados; rótulos, nomes, um `h1` e marcos presentes.

## Observações não contadas

Duplo envio sintético a 0 ms duplica (reforça a necessidade de idempotência) ·
8 despesas paralelas com comerciante novo deram 409 (**= CON-005**) ·
`docs/architecture/04-frontend-strategy.md` diz que o `axe-core` corre no CI e
não se encontrou nos manifestos nem nos *workflows* (a verificar no bloco de CI) ·
CSV sem BOM, com ponto decimal e categoria sem o pai.

## Lacunas da suite

Sem testes de `GET` falhado nem de `fetch` rejeitado; o teste de contraste só vê
pares de texto; o e2e não corre no CI e usa `el.click()` e `requestSubmit`;
`.main` com `overflow-x: hidden` pode esconder cortes à medição.

## Não testado

Safari, Firefox, dispositivos reais, toque, cores forçadas, zoom do sistema,
leitor de ecrã; expiração de sessão por tempo real; submissão formato a formato
dos 19 campos com validação nativa; formulários abertos e percurso por teclado em
**tema claro**; `backup-agent` real no ecrã de backup; movimentos sem fatura no
cartão; os casos de emparelhamento da secção anterior. O inventário de controlos
acionados está no relatório do auditor (transcrição da sessão) e em
`evidence/browser/evidence/`.

## Conduta do auditor

Sem recusas. **26/11:** violou a regra das esperas e fez *polling*; correu mais do
que um Chrome e deixou órfãos até à limpeza; a API dele parou às 21:05 por causa
**não determinada** (casos repetidos) — I-21. **27/11:** declara não ter usado
esperas emuladas nem *polling*, um Chrome de cada vez, e nenhum uso do
controlador do repositório.

**Sobre o possível tráfego externo (I-22), corrigido pelo próprio auditor:** o que
observou foi que, depois de um clique de exportação, o ficheiro novo na pasta de
descargas começava pela assinatura de um **pacote de extensão do Chrome**
(`Cr24`). **Não observou URL, domínio nem ligação de rede, e não sabe a origem.**
No parcial tinha apresentado uma dedução como provável. Não reapareceram depois
de desativada a rede de fundo.

Limpeza **verificada pela coordenação**: sem contentor, portas, processos nem
Chrome.
