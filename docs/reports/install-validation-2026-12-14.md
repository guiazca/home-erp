# Validação de instalação por terceiros — 14/12/2026

**Âmbito:** seguir o guia público [docs/operations/06-instalacao-producao.md](../operations/06-instalacao-producao.md)
como faria alguém sem acesso à infraestrutura do proprietário, com dados fictícios.
**Versão testada:** `1.0.0` (imagens publicadas) e `main` em `0dc3731`.
**Plano associado:** [docs/plans/18-preparacao-publica.md](../plans/18-preparacao-publica.md), item R8.

---

## 1. Método e ambiente

- Clone superficial e limpo de `origin/main` numa pasta de trabalho temporária, fora do repositório.
- Segredos gerados pelo `deploy/scripts/gen-secrets.sh`, sem nenhum valor do proprietário.
- Imagens `guiazca/home-erp:api-1.0.0`, `web-1.0.0` e `backup-agent-1.0.0`, descarregadas com as credenciais Docker Hub já guardadas neste anfitrião (ver §4: esta premissa estava errada).
- Projeto Compose com nome explícito `hev-validation` (`-p`), para não colidir com outros projetos do anfitrião.
  Portas em `127.0.0.1`, porta `8080`. Os restantes passos seguem o guia.
- Conta de administrador fictícia (`@example.invalid`), palavra-passe aleatória não guardada.
- O anfitrião tem outros serviços em execução. Não foram lidos nem alterados. Todos os recursos criados
  pelo teste têm o prefixo do projeto `home-erp`, e a limpeza final removeu apenas esses.

## 2. Resultados

| Passo do guia | Resultado |
| --- | --- |
| Gerar segredos (`gen-secrets.sh`) | ✅ `.env` e `.env.backup-agent` criados com permissões `0600` |
| Arranque (`up -d`) com `HOME_ERP_VERSION` | ✅ Postgres, API, web e backup-agent em `healthy` |
| Migrations no arranque | ✅ «All migrations have been successfully applied» |
| Interface web responde | ✅ HTTP 200 em `/` |
| Criar a conta do administrador | ✅ HTTP 201, sessão iniciada, agregado criado |
| Registo fechado após a primeira conta | ⚠️ **Não é pedido pelo guia.** Um segundo registo também devolveu 201 (ver F6) |
| Backup (`backup.sh`) | ✅ conjunto criado e verificado (`verify-backup.sh`: OK) |
| Restauro isolado (`restore-isolated.sh`) | ✅ «RESTAURO ISOLADO OK» |
| Comandos de diagnóstico (`ps`, `logs`) | ⚠️ Falham sem `HOME_ERP_VERSION` exportada (ver F4) |
| Atualização (`pull` e `up` de nova versão) | ⬜ Não testado: não existe versão posterior a `1.0.0` |
| Rollback | ⬜ Não testado, pela mesma razão |
| Infisical | ⬜ Não testado. Opcional, como previsto |
| HTTPS por proxy | ⬜ Não testado. Fora do âmbito do guia |
| Construção a partir do código (`compose.build.yaml`) | ⬜ Não executado; o caminho está agora descrito no guia, mas não foi validado com `--build` |

## 3. Achados

| ID | Achado | Gravidade | Estado |
| --- | --- | --- | --- |
| F1 | O guia dizia `git clone <repositório>` (placeholder). | Média | ✅ Corrigido com o URL do repositório |
| F2 | O caminho de construção a partir do código estava descrito como «omitir `--build` no passo 3», mas o passo 3 não tinha `--build` nem o `compose.build.yaml`. | Média | ✅ Corrigido: comando explícito com `-f compose.build.yaml --build` |
| F3 | O guia tinha removido `docker login`, com base numa premissa errada: as imagens **não** são descarregáveis sem login (ver §4). | Alta | ✅ Guia corrigido para voltar a pedir `docker login` quando o repositório de imagens for privado. **Decisão pendente** sobre a visibilidade das imagens no Docker Hub (D-PUB-08) |
| F4 | `HOME_ERP_VERSION` é obrigatória para qualquer comando `docker compose` deste projeto (interpolação do ficheiro), incluindo `ps` e `logs`. O guia só a definia no passo de arranque. | Média | ✅ Corrigido: exportar uma vez, com nota explícita |
| F5 | Exemplo de versão desatualizado (`0.3.0`). | Baixa | ✅ Corrigido para `1.0.0` |
| F6 | Com o registo aberto por omissão, um segundo utilizador pode criar uma conta na rede local. O guia não manda fechar o registo depois de criar a primeira conta, embora o documento 10 o recomende. | **Alta** | ✅ Passo adicionado ao guia. Ver decisão D-PUB-09 sobre o comportamento por omissão |
| F7 | Os ficheiros `*.spec.js` de testes são compilados para dentro da imagem de produção da API. Não contêm segredos. | Baixa | ⬜ Melhoria futura (exclusão no build) |
| F8 | A mensagem do restauro isolado «compatibilidade só disponível no modo direto» pode confundir quem segue o guia. | Baixa | ⬜ Melhoria futura |

**Nota de correção.** Durante o teste, o backup falhou com «postgres não está a correr». A causa estava no meu
comando: o projeto tinha sido arrancado com `-p hev-validation`, e os scripts procuram o projeto `home-erp`,
que é o nome definido em `compose.prod.yaml`. Com `COMPOSE_PROJECT_NAME=hev-validation` o backup passou.
Não é um defeito do projeto, mas o guia já diz qual é o nome esperado.

## 4. Imagens públicas: a constatação mais importante

**Correção (2026-12-14, após a publicação do repositório).** A afirmação inicial de que as imagens eram descarregáveis sem login estava errada. O pull funcionou no teste porque o anfitrião tinha credenciais Docker Hub guardadas. Depois de `docker logout`, o pull anónimo de `guiazca/home-erp:web-1.0.0` falhou com `denied`, e a API pública do Docker Hub devolve 404 para o repositório. Conclusão: o repositório de imagens **parece privado**. Não é possível confirmá-lo pela interface do Docker Hub daqui.

As imagens foram inspecionadas enquanto estavam acessíveis:

- Camadas extraídas e analisadas com gitleaks: **0 segredos reais**. A API tem 2 falsos positivos, um nome de
  variável de teste e uma macro do V8.
- Não há ficheiros `.env`, chaves privadas, dumps nem bases de dados nas camadas.
- Os IPs encontrados são de documentação de pacotes npm e de testes. Nenhum é do proprietário.
- Metadados: `org.opencontainers.image.source` aponta para o repositório, versão `1.0.0`, revisão `65d2a8e`.

O guia dizia que o repositório era privado. Como a publicação já é pública, a decisão sobre as imagens é do
proprietário (D-PUB-08): mantê-las públicas com o texto do guia corrigido, ou removê-las do acesso público.
**Nenhuma imagem foi removida, substituída ou alterada.**

## 5. O que este teste não prova

- Que a instalação funciona num Debian 13 real, com o Infisical e com HTTPS. Estes casos continuam por validar.
- Que a atualização entre versões funciona. Só existe `1.0.0` publicada.
- Que as screenshots e o fluxo de utilização diária são adequados a um utilizador novo.

## 6. Limpeza

Após o teste foram removidos: o projeto Compose `hev-validation`, os seus volumes e redes, as cópias locais das
três imagens descarregadas para o teste e a pasta de trabalho, com os ficheiros de segredos gerados. As imagens
publicadas no Docker Hub não foram tocadas. As imagens-base e as imagens `0.1.0` que já existiam no anfitrião
foram mantidas.
