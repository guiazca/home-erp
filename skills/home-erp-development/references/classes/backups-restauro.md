# Backups, restauro e ciclo de vida dos ficheiros

Aplica-se a **qualquer módulo que guarde dados novos**, sobretudo ficheiros: o que
não estiver no backup, nas contagens e no ensaio perde-se em silêncio.
Testes obrigatórios: [Standard §3.6](../../../../docs/engineering/01-engineering-standard.md).

## «Êxito» tem de significar «restaura»
QA-001: BKP-001, BKP-002, BKP-003.
- **Prevenir:** tudo o que se compara descreve o **mesmo instante** e um original em falta não passa por êxito. Técnicas: snapshot comum, copiar os ficheiros depois dele, conferir cada original no artefacto final. **Por decidir (DE-1):** o que um backup tem de cumprir para se declarar «com êxito».
- **Detetar:** escrever e importar **entre** os passos **e dentro de cada um** (por exemplo, enquanto se arquiva), com volume para o passo demorar, e em contínuo; alterar e apagar um original; ensaiar **cada** backup declarado com êxito.
- **Rever:** passos em instantes diferentes; verificação que só confere o que o próprio backup produziu; armazenamento novo fora do que o backup copia e o ensaio confere.

## A retenção nunca destrói o último ponto de regresso
QA-001: BKP-004, BKP-006.
- **Prevenir:** a retenção não pode deixar a instalação sem um conjunto que restaure. Direções **propostas** (critérios da 1.0.0 por aprovar, D13; ver DE-1): contar só conjuntos completos, nunca apagar o atual nem o último comprovadamente restaurável. Horas perdidas dão **uma** execução (é o que o documento 09 promete).
- **Detetar:** pastas estranhas ou com data futura; paragem longa com relógio falso; backups maus seguidos.
- **Rever:** ordenar por nome e apagar o excedente sem validar.
- **Aprendido no R1.3:** há duas implementações da retenção (o *script* que apaga e a que o ecrã mostra): um teste de paridade corre as duas sobre as mesmas pastas. Um conjunto de segurança feito de um estado danificado guarda-se, mas **nunca se apresenta como restaurável** (ecrã, API, registos e *scripts*). Uma marca de proteção só se retira com **prova contra o próprio conjunto**: uma falha do ambiente não é prova.

## Um erro não é «não existe», e a dúvida bloqueia
QA-001: BKP-007, BKP-008, BKP-010.
- **Prevenir:** distinguir consulta falhada de resultado vazio; nunca apagar o que a execução não criou; esperar que o bloqueio de escritas esteja ativo e sem pedidos em curso; uma instalação já iniciada nunca arranca vazia e aberta.
- **Detetar:** interromper em **cada** fase, incluindo a do rollback; parar a base a meio; repetir a recuperação; escrever durante o restauro.
- **Rever:** função que devolve falso em erro; `DROP` ou `rm` em limpezas; «estado reposto» sem o verificar; `migrate` no arranque.
- **Aprendido no R1.4:** uma consulta tem três respostas (sim, não, não sei), e um `if funcao` em *shell* junta as duas últimas. Declarar um êxito (retirar um bloqueio) exige **prova positiva**; uma **marca informa, não autoriza** a apagar um ficheiro de recuperação. Um nome com aspas e sem aspas não é o mesmo nome no PostgreSQL: um teste que planta uma base confirma que ela existe. Para o agente, a saída 1 quer dizer «nada mudou» e **retira o bloqueio**: confirmar quem lê cada código. A falta de uma marca não distingue «por terminar» de «antigo»: marcar o estado **antes** da operação, num objeto que **exista em todos os caminhos** (sem base de destino não há cópia que leve a marca). **Um restauro não apaga cópias nem pastas anteriores** (#53, regra do proprietário: não eliminar ficheiros de recuperação sem comprovar a integridade dos dados): verificar o estado novo não prova nada sobre o antigo, e a data no nome de uma pasta não diz a que cópia pertencem os ficheiros. Numa lista `||`, o `set -e` está desligado: verificar cada comando antes de um `rm`. Testar a recuperação pelo **comando que o proprietário corre** (`recover.sh`, `restore-full.sh`): os passos antes do restauro real podem falhar primeiro e sugerir opções que saltam proteções. Um comando de Compose num documento leva o `-f`.
- **Arranque (R1.4):** um comando que «só aplica migrations» também **cria a base**. O que distingue uma instalação nova de uma perdida tem de viver **fora** do que se perde, e uma proteção de arranque muda a recuperação documentada: ensaiá-la até ao fim, com o volume perdido.

## Vazio com êxito e nomes repetidos
Achados da remediação: BKP-020, BKP-021.
- **Prevenir:** um backup de uma base que perdeu os dados também tem «êxito»: não pode contar para apagar os que os têm. Antes de alterar, recusar se algum nome que a execução vai criar já existir: um *rollback* não pode tratar como seu o que encontrou (BKP-021, corrigido em [#187](https://github.com/guiazca/home-erp/pull/187): o regex das cópias aceita o sufixo `-N` que `get_unique_stamp()` dá em colisões).
- **Detetar:** esvaziar a base com o agendamento ligado; repetir uma operação com o mesmo carimbo de tempo.
- **Rever:** «êxito» medido só por contagens iguais; *rollback* que apaga por nome.

## Depois do restauro, o serviço volta a funcionar
Achados da remediação: BKP-018, BKP-019.
- **Prevenir:** **nunca chamar `$disconnect()` com a API a servir:** uma consulta que comece durante o `stop` do motor do Prisma deixa-o partido até ao reinício (lido no Prisma 6.19.3). Depois do restauro, esperar que o *pool* volte a servir. `unhealthy` não reinicia nada sozinho. Um ensaio apaga o que criou, volumes incluídos.
- **Detetar:** restaurar **com carga** nas rotas que ficam abertas durante a manutenção e confirmar depois uma rota que use a base, passados vários segundos; uma execução verde não exclui uma corrida.
- **Rever:** `$disconnect()` fora do encerramento; caminho «que não toca na base» sem o confirmar no código; uma atualização do Prisma sem correr o teste da religação.

## Backup, restauro e rollback preservam as restrições de segurança
QA-001: BKP-009, BKP-011, BKP-012.
Um restauro pode repor a palavra-passe antiga, um acesso retirado, uma sessão terminada ou o registo aberto. Vale para **todas** as restrições aplicáveis: palavras-passe, papéis e acessos retirados, bloqueios, sessões, convites e ligações de recuperação, registo fechado, limites de tentativas, regras de visibilidade e o rasto de auditoria. Vale também para quem pode ler o backup e as cópias temporárias, com as mesmas proteções dos dados originais. **Um módulo novo que acrescente uma restrição acrescenta-a a esta verificação.**
- **Prevenir:** regra **aprovada** (D12, [ADR-0020](../../../../docs/decisions/ADR-0020-access-control.md)): o restauro aplica o estado **mais restritivo** entre o backup e a base que substitui (acesso retirado, só leitura, conta desativada), mantém as palavras-passe atuais, **fecha o registo**, termina sessões, recuperações e convites pendentes, e **bloqueia até revisão do administrador** o que não puder confirmar, incluindo **tudo menos o administrador** quando o estado atual não é legível. **Um aviso não substitui o bloqueio.** Documentar o que um rollback não reconcilia. **Por decidir (D15):** a troca de administrador entre o backup e o restauro.
- **Detetar:** listar as restrições em vigor antes; compará-las uma a uma depois, incluindo restauros repetidos, interrompidos e rollback para a versão anterior; confirmar quem consegue ler os conjuntos e as cópias que sobram.
- **Rever:** caminho de recuperação que salta a reconciliação; dados novos de acesso que ela não abrange.

## Compatibilidade e restos
QA-001: BKP-013, BKP-014, BKP-015, BKP-016, BKP-017, CON-016.
(BKP-015 é uma suspeita por leitura.)
- **Prevenir:** um controlo nunca passa em silêncio o que não percebe; **por decidir (D15, BKP-017):** o que fazer a uma versão não reconhecida (a recomendação é exigir reconhecimento e gravar a versão da build); apagar cópias temporárias (contentores **e volumes**); um só dono do bloqueio.
- **Detetar:** versões não reconhecidas; variável em falta; procurar bases, pastas, volumes e ficheiros órfãos depois de falhas; duas recuperações ao mesmo tempo; executar a documentação à letra.
- **Rever:** `${VAR:-omissão}` num seletor de versão; `docker rm` sem `-v`; limpeza armada para um **nome** antes de o recurso existir, que apaga o de outro (a posse prova-se com uma etiqueta própria da execução, e um teste de limpeza também só apaga o que provar ser seu); documento que promete o que o código não faz.
