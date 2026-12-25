# Threat Model Inicial

**Estado:** aprovado no Gate 0
**Âmbito:** fundação. Cada Gate que introduza superfície nova acrescenta o seu
próprio threat model — o Gate 2 para identidade, o Gate 4 para ficheiros e
importação, o Gate 10 para IA.

---

## 1. O que estamos a proteger

| Ativo | Porque importa | Impacto de comprometimento |
| --- | --- | --- |
| Dados financeiros da família | Saldos, transações, contratos, património | Crítico |
| Dados médicos | Informação de saúde por pessoa | Crítico |
| Credenciais e sessões | Acesso a tudo o resto | Crítico |
| Documentos carregados | Faturas, contratos, documentos de identificação | Alto |
| Trilha de auditoria | Integridade do histórico | Alto |
| Backups | Cópia completa de tudo acima | Crítico |
| Disponibilidade | Acesso do proprietário aos próprios dados | Médio |

A disponibilidade é deliberadamente a menos crítica: um sistema em baixo é um
incómodo; um sistema que vaza é irreparável. Daí a postura **fail-closed**.

## 2. Quem são os adversários

| Adversário | Capacidade | Motivação | Probabilidade |
| --- | --- | --- | --- |
| Varredura automatizada da internet | Baixa, mas incessante | Oportunista | **Alta** |
| Atacante que obtém uma credencial | Média | Fraude financeira, extorsão | Média |
| Membro do household com acesso legítimo | Média | Curiosidade, conflito familiar | Média |
| Dispositivo comprometido do proprietário | Alta | Variável | Baixa |
| Furto do host físico ou de um backup | Alta sobre dados em repouso | Oportunista | Baixa |
| Adversário direcionado com recursos | Muito alta | Improvável neste alvo | Muito baixa |

O adversário mais realista não é sofisticado: é um varrimento automático que
encontra um serviço exposto, ou uma password reutilizada. O desenho protege
primeiro contra esses.

O **membro do household** merece atenção explícita: é o único adversário que já
está autenticado. Daí a distinção entre utilizador e pessoa, os papéis por
membership, e permissões mais restritas para dados médicos.

## 3. Ameaças por categoria

### Spoofing — fazer-se passar por outro

| Ameaça | Mitigação | Gate |
| --- | --- | --- |
| Adivinhação ou reutilização de password | Argon2id, rate limiting, mensagens que não revelam existência de conta | 2 |
| Roubo de token de sessão | Cookies `HttpOnly` e `Secure`, apenas hash em base de dados, expiração, revogação | 2 |
| Fixação de sessão | Rotação após login e após alterações sensíveis | 2 |
| CSRF | Proteção obrigatória, `SameSite=Lax` no cookie de sessão, mais validação de origem | 2 |

### Tampering — alteração indevida

| Ameaça | Mitigação | Gate |
| --- | --- | --- |
| Alteração de registo financeiro sem rasto | Imutabilidade do original, revisões ligadas, auditoria append-only | 3, 4 |
| Injeção SQL | Consultas parametrizadas via ORM; SQL controlado e revisto | 1+ |
| Manipulação de import para injetar transações | Registos originais imutáveis, revisão humana antes do efeito | 4 |
| Alteração de auditoria | Append-only; sem endpoints de alteração | 4 |

### Repudiation — negar o que se fez

| Ameaça | Mitigação | Gate |
| --- | --- | --- |
| Alteração sem autor identificável | Auditoria com ator, tipo de ator, instante, correlation ID | 4 |
| Ação automática confundida com humana | Tipos de ator distintos: `human`, `system`, `rule`, `ai`, `integration` | 4, 10 |

### Information disclosure — fuga de dados

| Ameaça | Mitigação | Gate |
| --- | --- | --- |
| **Acesso cruzado entre households** | `household_id` obrigatório no repositório; testes negativos em CI | **2** |
| Enumeração de registos por identificador | UUIDv7; posse de ID nunca é autorização | 2 |
| Segredos em logs | Lista de dados proibidos; testes de sanitização | 1+ |
| Stack traces para o cliente | Problem Details com mensagem genérica em produção | 1 |
| Base de dados exposta | Redes internas; PostgreSQL sem exposição pública | 1 |
| Backup em claro | Cifra antes de sair do host; chave fora do backup | 5 |
| Acesso indevido a dados médicos dentro do household | Permissões mais restritas que o resto | 7 |

O acesso cruzado entre households é **a ameaça número um** deste sistema. É a única
que transforma uma falha pontual numa fuga total, e é a única com testes negativos
obrigatórios como critério de Gate.

### Denial of service

| Ameaça | Mitigação | Gate |
| --- | --- | --- |
| Força bruta em login | Rate limiting | 2 |
| Upload a esgotar disco | Limites de tamanho e de tipo antes do armazenamento | 4 |
| Consulta pesada a bloquear a base de dados | Paginação obrigatória; filtros por allowlist | 1+ |
| Disco cheio a parar o sistema | Monitorização de espaço; o host tem 89% de ocupação | 5 |

### Elevation of privilege

| Ameaça | Mitigação | Gate |
| --- | --- | --- |
| Autorização apenas no frontend | Decisão sempre no backend, em guards e casos de uso | 2 |
| Membro a exceder o seu papel | Papéis por membership, verificados no servidor | 2 |
| Escape de container | Utilizador não-root, capabilities removidas, filesystem read-only | 1, 5 |
| IA a escrever em dados | Sem caminho de escrita direta; aprovação humana obrigatória | 10 |

## 4. Superfícies por Gate

| Gate | Superfície introduzida | Threat model dedicado |
| --- | --- | --- |
| 1 | HTTP, container, base de dados local | Coberto aqui |
| 2 | Autenticação, sessões, autorização | **Obrigatório** |
| 3 | Dados financeiros reais em estrutura | Revisão |
| 4 | Upload de ficheiros, importação, parsing | **Obrigatório** |
| 5 | Exposição em rede, backups, dados reais | **Obrigatório** |
| 7 | Dados médicos | **Obrigatório**, bloqueia o Gate |
| 9 | Integrações externas | **Obrigatório** |
| 10 | IA sobre dados sensíveis | **Obrigatório** |

## 5. O que este modelo não cobre

Declarado explicitamente, para não gerar falsa confiança:

- Comprometimento do dispositivo pessoal do proprietário.
- Comprometimento da cadeia de fornecimento de dependências. **Hoje não há
  verificação automática de dependências** no CI nem na release (estado a
  27/11/2026).
- Adversário com acesso físico persistente ao host.
- Ataques a nível de hipervisor ou de firmware.
- Coação sobre o proprietário.
