# Política de Segredos

**Estado:** aprovado no Gate 0

---

## Princípio

**Nenhum segredo entra no repositório.** Nem cifrado, nem em ficheiro de exemplo,
nem em comentário, nem "temporariamente", nem por ser um repositório privado.

Um repositório privado não é um cofre. É um repositório com menos leitores.

## O que conta como segredo

- Passwords e strings de ligação com credenciais.
- Tokens de API, tokens de sessão, tokens pessoais de acesso.
- Chaves privadas, certificados, ficheiros `.pem`, `.key`, `.p12`.
- Chaves de cifra de backup.
- Segredos de assinatura de cookies e de sessão.
- Credenciais de integrações externas.
- Qualquer valor cuja exposição obrigue a rotação.

## Onde vivem os segredos

| Ambiente | Mecanismo |
| --- | --- |
| Desenvolvimento | `.env` local, ignorado pelo Git, com valores **sintéticos** |
| Testes | Valores sintéticos fixos, sem qualquer ligação a sistemas reais |
| CI | Segredos do GitHub Actions; nunca segredos de produção |
| Produção | Injetados no ambiente ou montados como ficheiro; **nunca** embutidos na imagem |

Existe um `.env.example` versionado, com as **chaves** necessárias e valores
manifestamente falsos. Serve de documentação, nunca de configuração.

## Verificação

`scripts/secret-scan.sh` corre:

- antes de cada commit;
- em CI, a partir do Gate 1, com falha bloqueante.

O script procura padrões conhecidos — chaves privadas, tokens de fornecedores
comuns, strings de ligação com credenciais, ficheiros de ambiente por engano no
índice.

**O script não substitui a revisão.** Uma verificação automática apanha o óbvio; a
leitura do diff apanha o resto.

## Rotação após exposição

Se um segredo for versionado, ainda que por engano e ainda que removido no commit
seguinte:

1. **Rodar a credencial imediatamente.** Este é o primeiro passo, não o último.
2. Remover do histórico se ainda não tiver sido publicado.
3. Se já tiver sido publicado, assumir comprometimento definitivo — o histórico
   pode ter sido clonado ou indexado.
4. Registar o incidente.

Reescrever o histórico **não** desfaz a exposição. Só a rotação desfaz.

## Chave de cifra dos backups

Merece tratamento separado por ser o segredo com maior consequência:

- Não é guardada junto dos backups.
- Não é guardada no repositório.
- É guardada fora do host que produz os backups.
- Tem um responsável designado pela sua recuperação.
- Sem ela, os backups são inúteis — o que significa que a sua perda é equivalente à
  perda de todos os dados.

O destino dos backups, a gestão da chave e o responsável pela recuperação são
decisões pendentes do proprietário que **bloqueiam o Gate 5**.

## Regras para agentes de IA

- Nunca escrever um segredo real num ficheiro do repositório.
- Nunca imprimir o valor de um segredo em output.
- Nunca fazer login automaticamente em serviços em nome do proprietário.
- Ao mostrar output de comandos que possam conter tokens, redigir antes de mostrar.
