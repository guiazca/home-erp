# 0.2.0 — o que ficou pendente para a instalação definitiva

A 0.2.0 foi fundida na `main` e etiquetada `v0.2.0` depois de lint, typecheck, build, 88 + 330 testes unitários, auditoria funcional (169), 7 smoke tests, backup/restauro em Docker isolado (136) e cadastro controlado (27) passarem. Tudo com **dados fictícios em Docker local (arm64)**. Nada foi publicado no Docker Hub e o OnPromise não foi tocado.

## A validar no servidor real (por quem instala)

1. **Imagens:** publicar `api`, `web` e `backup-agent` `0.2.0` (workflow manual) e testar em **linux/amd64** (só se testou arm64).
2. **Segredos:** `add-agent-token.sh` (ou `gen-secrets.sh`) → `.env.backup-agent`; com Infisical, a sub-pasta `/home-erp/backup-agent` e o 2.º modelo; arrancar com `ENV_FILE` e `BACKUP_AGENT_ENV_FILE`.
3. **Destino de backup:** `/srv/backups/home-erp` (ou `BACKUP_HOST_DIR`) existente, montado e com dono uid 1000; idealmente **outro disco/máquina**.
4. **Backup real:** Backup agora → Verificar → Ensaiar restauro com os dados reais (tempo, tamanho, espaço; `/tmp` do agente tem 1 GB para o ensaio).
5. **`recover.sh`** com o Docker/Compose do servidor (Debian 13). **Nunca foi executado um restauro em ambiente real.**
6. **Migration `instance_settings`** numa base real: confirmar o administrador atribuído (utilizador mais antigo) e **fechar o registo** (Configurações → Utilizadores).
7. **Agendamento:** fuso (`BACKUP_TZ`) e hora; confirmar um backup automático sem browser aberto.
8. **Restauro de backups com metadados antigos/esquema diferente** com a aplicação real (só foi testado com migrations simuladas).
9. **Parcelamentos:** correr a query de `08-regra-parcelamentos.md` e decidir, plano a plano, se os planos antigos são recriados com a nova regra (nada foi alterado automaticamente).
10. Smoke/auditoria contra a instalação (`node scripts/audit-functional.mjs <url>`), cabeçalhos e portas (o nginx continua a ser o único serviço publicado).

## Limitações conhecidas (decisões futuras)

- Cadastro **aberto por omissão**; um restauro devolve o estado do cadastro do backup.
- Sem convites/gestão de utilizadores (avaliação em `10-registo-de-utilizadores.md`).
- Backups não cifrados nem copiados para fora do servidor; destino no mesmo disco não protege de falha do disco.
- Backup de esquema mais antigo só por `recover.sh --allow-older-schema` e exige reiniciar a API; não há migração automática.
- O agente tem a palavra-passe da base e escrita no volume de ficheiros (necessário para restaurar).
- Sem testes de browser automáticos; verificação visual manual (1280 px e 390 px).
- HTTPS (Traefik) e edição/arquivo de cartões e contas continuam por fazer (0.3.0+).
