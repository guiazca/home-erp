# Backups, restauro e ciclo de vida dos ficheiros

Aplica-se a **qualquer módulo que guarde dados novos**, sobretudo ficheiros: o que
não estiver no backup, nas contagens e no ensaio perde-se em silêncio.
Testes obrigatórios: [Standard §3.6](../../../../docs/engineering/01-engineering-standard.md).

## «Êxito» tem de significar «restaura»
QA-001: BKP-001, BKP-002, BKP-003.
- **Prevenir:** tudo o que se compara sai do **mesmo instante** (snapshot); copiar ficheiros depois desse instante; conferir cada original no artefacto final.
- **Detetar:** escrever e importar **entre** os passos **e dentro de cada um** (por exemplo, enquanto se arquiva), com volume para o passo demorar, e em contínuo; alterar e apagar um original; ensaiar **cada** backup declarado com êxito.
- **Rever:** passos em instantes diferentes; verificação que só confere o que o próprio backup produziu; armazenamento novo fora do que o backup copia e o ensaio confere.

## A retenção nunca destrói o último ponto de regresso
QA-001: BKP-004, BKP-006.
- **Prevenir:** só contam conjuntos completos; nunca apagar o atual nem o último comprovadamente restaurável; horas perdidas dão **uma** execução.
- **Detetar:** pastas estranhas ou com data futura; paragem longa com relógio falso; backups maus seguidos.
- **Rever:** ordenar por nome e apagar o excedente sem validar.

## Um erro não é «não existe», e a dúvida bloqueia
QA-001: BKP-007, BKP-008, BKP-010.
- **Prevenir:** distinguir consulta falhada de resultado vazio; nunca apagar o que a execução não criou; esperar que o bloqueio de escritas esteja ativo e sem pedidos em curso; uma instalação já iniciada nunca arranca vazia e aberta.
- **Detetar:** interromper em **cada** fase, incluindo a do rollback; parar a base a meio; repetir a recuperação; escrever durante o restauro.
- **Rever:** função que devolve falso em erro; `DROP` ou `rm` em limpezas; «estado reposto» sem o verificar; `migrate` no arranque.

## Backup, restauro e rollback preservam as restrições de segurança
QA-001: BKP-009, BKP-011, BKP-012.
Um restauro pode repor a palavra-passe antiga, um acesso retirado, uma sessão terminada ou o registo aberto. Vale para **todas** as restrições aplicáveis: palavras-passe, papéis e acessos retirados, bloqueios, sessões, convites e ligações de recuperação, registo fechado, limites de tentativas, regras de visibilidade e o rasto de auditoria. Vale também para quem pode ler o backup e as cópias temporárias, com as mesmas proteções dos dados originais. **Um módulo novo que acrescente uma restrição acrescenta-a a esta verificação.**
- **Prevenir:** reconciliar os acessos com o estado que vai ser substituído, ficando o **mais restritivo** (interpretação aprovada, ADR-0020); quando não houver estado para ler, parar ou dizê-lo; documentar os passos depois de um rollback. **Por decidir (D15):** a troca de administrador entre o backup e o restauro.
- **Detetar:** listar as restrições em vigor antes; compará-las uma a uma depois, incluindo restauros repetidos, interrompidos e rollback para a versão anterior; confirmar quem consegue ler os conjuntos e as cópias que sobram.
- **Rever:** caminho de recuperação que salta a reconciliação; dados novos de acesso que ela não abrange.

## Compatibilidade e restos
QA-001: BKP-013, BKP-014, BKP-015, BKP-016, BKP-017, CON-016.
(BKP-015 é uma suspeita por leitura.)
- **Prevenir:** controlo que não percebe a entrada **recusa** (nunca passa); versão obtida do que foi construído, sem omissão silenciosa; apagar cópias temporárias (contentores **e volumes**); um só dono do bloqueio.
- **Detetar:** versões não reconhecidas; variável em falta; procurar bases, pastas, volumes e ficheiros órfãos depois de falhas; duas recuperações ao mesmo tempo; executar a documentação à letra.
- **Rever:** `${VAR:-omissão}` num seletor de versão; `docker rm` sem `-v`; documento que promete o que o código não faz.
