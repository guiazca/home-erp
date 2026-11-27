# Aprendizagem contínua

**Quando:** um defeito confirmado em qualquer módulo, encontrado em testes,
revisão, QA, uso ou auditoria; ou uma falha de processo que custou trabalho.

No **mesmo PR** que corrige (ou num PR próprio, se for só a aprendizagem). A
rotina diária **não** altera `skills/`: a [reserva de áreas](../../../docs/operations/03-registo-diario.md)
não o permite, por isso regista a aprendizagem no corpo do PR.

1. **Teste:** há um teste automático que falhe com este defeito? Se não, é ele a
   primeira entrega. Se não puder haver, dizer porquê.
2. **Automatizar antes de escrever:** uma regra de *lint*, uma guarda, uma
   restrição na base ou uma verificação no CI apanha a classe inteira? Se sim,
   preferi-la, e encurtar o texto que ela torna dispensável.
3. **Classe:** pertence a uma [referência](classes/)?
   - **Padrão já descrito:** juntar o identificador à linha de origem. Se escapou
     apesar do texto, melhorar o sinal de «Detetar» ou «Rever».
   - **Padrão novo numa classe existente:** nova secção curta, com Prevenir,
     Detetar e Rever.
   - **Nenhuma classe serve:** propor uma nova no PR.
4. **Pergunta de pronto:** só muda nas
   [seis perguntas](../SKILL.md#seis-perguntas-antes-de-dar-por-pronto) se o padrão
   atravessar módulos. Trocar uma, não acumular.
5. **Verificar:** `pnpm test:release` (inclui a verificação das *skills*).

**No fecho de cada onda de remediação** (Standard, secções 11 e 15): ver o que
voltou a aparecer, o que as referências não apanharam e o que se pode **retirar**.

Uma entrada generaliza: diz o padrão e o sinal. A história do incidente fica no PR
e no catálogo.

## Cobertura da QA-001

Cada identificador do
[catálogo](../../../docs/reports/qa/catalogo-de-defeitos.md) (126 defeitos
confirmados, 2 suspeitas e 15 de testes e CI) está citado em pelo menos uma
referência de classe. `scripts/release/skills.test.mjs` falha se um identificador
do catálogo ficar sem classe, se uma classe sair da tabela de encaminhamento ou se
uma secção com origem não tiver Prevenir, Detetar e Rever.

**Limites:** prova que foi classificado, **não** que o texto basta para o prevenir
nem que está certo. Defeitos de módulos futuros, com outros prefixos, não são
exigidos até entrarem no catálogo. O CI trata alterações só em `*.md` como
documentação e **salta esta verificação**: depois de mexer no catálogo ou nas
referências, correr `pnpm test:release` localmente.
