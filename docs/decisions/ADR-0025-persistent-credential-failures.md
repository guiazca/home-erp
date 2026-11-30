# ADR-0025 — Os limites de autenticação sobrevivem a um reinício da API

| Campo | Valor |
| --- | --- |
| **Estado** | **Proposto** (implementado em branch isolada; aguarda decisão do proprietário) |
| **Data** | 2026-11-26 |
| **Gate** | 2 (autenticação), no âmbito da exceção autorizada para a SEC-001 |
| **Aprovador** | — |
| **Substitui** | Se aceite: em [ADR-0020](ADR-0020-access-control.md), «Contagens em memória: um reinício da API limpa-as» |
| **Substituído por** | — |

## Contexto

Os contadores de falhas (8 por endereço e conta, 30 por endereço, em 10 minutos)
vivem em memória. Na [SEC-001](../operations/24-contencao-sec-001.md), quem não
tinha conta reiniciava a API quando queria: 48 palavras-passe avaliadas em 66 s.
A correção da SEC-001 fecha **essa** forma de reiniciar. Restam as outras:
qualquer defeito futuro que derrube o processo, falta de memória, um reinício do
contentor ou da máquina.

## Decisão

1. A decisão continua a ser tomada **em memória, num passo síncrono**, antes de
   qualquer espera: é o que impede rajadas, e não muda.
2. Cada tentativa é **gravada no PostgreSQL antes de o segredo ser verificado**.
   Se não se puder gravar, o segredo não é verificado (falha fechada, I15).
3. Ao arrancar, e antes de aceitar pedidos, a API recarrega os últimos 10 minutos.
4. Tabela `credential_failures`, sem `household_id`: são dados da instância,
   anteriores à autenticação. As chaves são **SHA-256**; não se guardam
   endereços nem emails em claro.
5. Um sucesso apaga a própria tentativa e desliga da conta as restantes, que
   **continuam a contar para o endereço** (regra do ADR-0020).
6. Só se gravam tentativas avaliadas; os pedidos recusados não escrevem, por isso
   o que um endereço pode acrescentar está limitado pelo próprio limite. As linhas
   com mais de 10 minutos são apagadas na escrita seguinte.
7. Uma falha ao limpar nunca estraga um login certo: fica a contagem mais
   estrita e um aviso no registo, sem chaves.

Os limites, a janela e as rotas abrangidas não mudam.

## Alternativas consideradas

- **Manter em memória** e depender da correção das quedas: cada novo defeito que
  derrube a API volta a anular o limite.
- **Limitar só no nginx** (`limit_req`): conta pedidos e não falhas, não conhece
  a conta, e o seu estado também se perde ao reiniciar o `web`. O contorno
  encontrado na mitigação da 0.3.0 mostra o risco de decidir por caminho.
- **Ficheiro num volume:** a API corre com o sistema só de leitura; misturaria
  estado de segurança com os ficheiros dos backups; sem atomicidade.
- **Redis ou semelhante:** dependência estrutural nova, para um agregado familiar.

## Consequências

### Positivas

Reiniciar a API deixa de dar tentativas novas. Sem dependências novas.

### Negativas

- **Deixa de haver desbloqueio por reinício.** Quem se enganar 8 vezes espera 10
  minutos, mesmo que o administrador reinicie a API.
- Uma escrita e uma limpeza por cada tentativa de autenticação, incluindo as
  certas (que depois se apagam).
- **Uma migration nova.** Para o restauro, um backup feito antes dela passa a ter
  um esquema mais antigo e só se restaura com `recover.sh --allow-older-schema`,
  reiniciando depois a API ([09](../operations/09-backup-e-restauracao.md)). A
  tabela não entra nas contagens de verificação do backup.
- Um restauro repõe as linhas do momento do backup; com mais de 10 minutos são
  ignoradas.

### Riscos aceites

- Continua a pressupor **uma** instância: duas não partilhariam a decisão em
  memória.
- SHA-256 sem segredo não esconde um endereço ou um email de quem já leia a base
  (que, de resto, contém os emails). Evita guardar texto escrito por um atacante.
- Não trava um ataque distribuído por muitos endereços (limite já no ADR-0020),
  nem o contorno da mitigação da 0.3.0, que é do nginx e do código da 0.3.0.

## Quando reconsiderar

Se houver mais do que uma instância da API, ou se a espera sem desbloqueio por
reinício se revelar um problema real.
