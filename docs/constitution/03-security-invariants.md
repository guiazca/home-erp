# Invariantes de Segurança

**Estado:** aprovado no Gate 0
**Natureza:** normativo. Uma violação é um defeito crítico, não uma questão de estilo.

Cada invariante indica como é verificado. Um invariante sem verificação é uma
intenção, não um invariante.

---

## I1 — Isolamento por household

Toda a entidade privada pertence a um `household_id`. Nenhuma consulta a dados
privados é executada sem filtro por household.

**Verificação.** Testes negativos obrigatórios: um utilizador do household A não
consegue ler, alterar nem apagar dados do household B, por nenhum endpoint. Estes
testes são critério de aprovação do Gate 2 e correm em CI a partir daí.

**Cobertura real (27/11/2026), que não altera o requisito:** há testes negativos
entre households em várias áreas, unitários e de integração, **sem percorrer todos
os endpoints**. O [CI](../../.github/workflows/ci.yml) corre os unitários quando
há código e a integração quando mudam a API, as dependências ou o próprio CI. O
varrimento rota a rota (`pnpm smoke:isolation`) é **manual**: não corre no CI nem
na release.

**Nota.** Utilizador e pessoa da família não são a mesma entidade. Memberships
definem papel e estado. O acesso a dados médicos pode ser mais restrito do que o
acesso ao resto do household.

## I2 — Autorização no backend

A decisão de autorização acontece sempre no servidor, em guards e nos casos de uso.

O frontend esconde ou mostra elementos por conveniência de interface. Isso nunca é
um controlo de segurança e nunca é a única barreira.

**Verificação.** Testes de API que chamam endpoints diretamente, sem passar pela
interface, com sessões de papéis insuficientes.

## I3 — Credenciais

- Passwords com **Argon2id**, com parâmetros versionados para permitir rehash.
- Tokens de sessão opacos e aleatórios; a base de dados guarda **apenas o hash**
  do token.
- Cookies `HttpOnly`, `Secure` em produção, `SameSite` restritivo.
- Rotação de sessão após login e após alterações sensíveis.
- Expiração absoluta e por inatividade; revogação por dispositivo.
- Proteção CSRF obrigatória para autenticação baseada em cookies.
- Rate limiting em login e em recuperação de conta.
- Mensagens de erro que não revelam se uma conta existe.

**Verificação.** Suite de testes de autenticação no Gate 2, incluindo sessão
expirada, sessão revogada, CSRF e limites de tentativas.

## I4 — Segredos fora do controlo de versões

Nenhum segredo é versionado: passwords, tokens, chaves de API, chaves privadas,
certificados, strings de ligação com credenciais, chaves de cifra de backup.

**Verificação.** `scripts/secret-scan.sh` antes de cada commit; verificação em CI a
partir do Gate 1.

Exposição — ainda que suspeita, ainda que em repositório privado — obriga a
rotação da credencial. Remover o commit não é suficiente.

## I5 — Nenhum dado pessoal real fora de produção

Fixtures, seeds, testes, exemplos de documentação e ambientes de desenvolvimento
usam exclusivamente dados sintéticos.

**Verificação.** Revisão em pull request. A autorização para usar dados reais é
uma decisão expressa do proprietário no Gate 5.

## I6 — Dados proibidos em logs e auditoria

Nunca são escritos em log, auditoria, telemetria ou mensagem de erro:

- passwords e respetivos hashes;
- tokens e cookies de sessão;
- números completos de cartão ou de conta bancária;
- conteúdo integral de documentos carregados;
- resultados médicos completos;
- payloads externos por sanitizar.

A auditoria regista **quais campos** mudaram; valores sensíveis são redigidos.

**Verificação.** Testes que asseguram ausência destes padrões no output de log em
cenários de erro.

## I7 — Sem stack traces para o cliente

Em produção, respostas de erro seguem o formato Problem Details, com mensagem
genérica e um identificador de correlação. O detalhe fica no log do servidor.

## I8 — Imutabilidade financeira

O registo original importado é imutável. Um lançamento contabilizado não é
reescrito silenciosamente.

Correções produzem evento de correção, ligação ao estado anterior, motivo, autor e
novo estado, de forma a permitir reconstrução histórica.

**Verificação.** Testes de correção e de reconciliação no Gate 3 e no Gate 4.

## I9 — A IA não escreve em dados

Modelos e heurísticas produzem sugestões num espaço separado, com modelo, versão,
confiança e estado de revisão.

Só ação humana — ou regra previamente autorizada por escrito pelo proprietário —
converte sugestão em alteração de dados, e essa conversão é auditada com origem
automática identificada.

**Verificação.** Ausência de qualquer caminho de escrita direta de `ai` para
tabelas de domínio; critério de aprovação do Gate 10.

## I10 — Uploads não são confiáveis

- O nome físico do ficheiro nunca deriva do nome enviado pelo utilizador.
- A extensão declarada nunca determina o tratamento; o tipo é detetado.
- Conteúdo carregado nunca é executado.
- Os blobs ficam fora da árvore servida diretamente pelo servidor web.
- Limites de tamanho e de tipo aplicados antes do armazenamento.

**Verificação.** Testes com ficheiros malformados, extensões enganadoras e nomes
com travessia de diretórios, no Gate 4.

## I11 — Superfície de rede mínima

PostgreSQL não é exposto publicamente. Redes internas entre containers. TLS
terminado por reverse proxy aprovado. Endpoints operacionais não devolvem dados
privados.

## I12 — Containers sem privilégios desnecessários

Imagens multi-stage, utilizador não-root, `NODE_ENV=production`, filesystem
read-only sempre que possível, capabilities removidas, limites de recursos
definidos.

## I13 — Migrations com rede de segurança

Migrations correm por job explícito, não por cada réplica da aplicação ao arrancar.
Migrations destrutivas exigem backup validado. Alterações incompatíveis usam
expand-and-contract. A preferência de reversão é forward-fix.

## I14 — Restore testado

Um backup sem restore testado não conta como recuperação. O restore é validado num
ambiente limpo antes do primeiro uso com dados reais e, depois, com periodicidade
definida.

**Verificação.** Relatório de restore, critério de aprovação do Gate 5.

## I15 — Fail-closed

Na ausência de decisão afirmativa de autorização, negar. Erro de configuração de
segurança produz indisponibilidade, nunca exposição.
