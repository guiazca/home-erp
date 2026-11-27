# QA-001 — Relatório de compatibilidade

> Redigido por um agente que **não participou** na auditoria, a partir do mandato e dos relatórios originais; a coordenação conferiu contagens e caminhos.

Descreve o que foi usado. **Não é uma lista de plataformas suportadas** e usar um ambiente não significa que nele tudo passou.

## Sistema e CPU

| Ambiente | Usado | Limite |
| --- | --- | --- |
| macOS (Darwin 27.2.0), arm64, Apple M2, 16 GB | Todos os blocos | Máquina de desenvolvimento, com carga alheia em alguns momentos |
| Docker Desktop 29.1.2 (8 CPU, 8 GB); Compose 2.40.3 num bloco | PostgreSQL, nginx e stacks | Não é Docker em Linux nativo |
| `linux/amd64` **emulado** | Suite de backup e restauro de `71db752`: 161/161, uma vez, com a imagem PostgreSQL ajustada numa cópia; validações da correção SEC-001 em branches | Atualização do commit auditado e desempenho nunca |
| `linux/amd64` **em hardware real**, Debian, Proxmox | **Nunca** | É o destino previsto |

## Runtime e base de dados

| Componente | Auditoria | CI e imagens | Diferença |
| --- | --- | --- | --- |
| Node | 24.15.0 nos processos locais (API, testes) | CI: 22; imagens: `node:22-bookworm-slim` | A suite não foi corrida pela auditoria em Node 22. As stacks Docker usaram imagens construídas localmente; o Node 22 nelas infere-se do Dockerfile |
| pnpm | 10.25.0 | `packageManager` igual | — |
| PostgreSQL | 17.12 em contentores descartáveis; blocos Docker com PostgreSQL 17 | CI e Compose de desenvolvimento: `17-alpine`; produção: `17-bookworm` | Sem outras versões nem atualização de versão principal |
| nginx | 1.28 (1.28.3 alpine num bloco) com a configuração do repositório, por vezes só com o destino alterado | Imagem web: `nginx-unprivileged:1.28-bookworm` | As matrizes de proxy não usaram todas a imagem real |

## Versões da aplicação

| Versão ou percurso | O que se fez | O que falta |
| --- | --- | --- |
| 0.4.0-alpha.0 (`71db752`) | Auditoria completa descrita na matriz | Imagens publicadas nunca testadas |
| 0.3.0 (imagens construídas da tag) | SEC-001, mitigação e contenção, vários P0 de backup | Não são as imagens publicadas |
| 0.3.0 para 0.4.0-alpha.0 | 86/86 em arm64, uma execução no commit auditado; também na 2.ª branch | amd64; comparação completa de esquema e ficheiros na suite |
| Rollback para 0.3.0 | Dados recuperados; acessos antigos regressam (BKP-012) | — |
| Restaurar o `prerestore` do rollback | Passou segundo o bloco backups | — |
| 0.2.0 | **Nunca executada.** Só resolução do Compose (BKP-014); SEC-001 apenas inferida | Atualização e rollback desde 0.2.0 |
| Versões beta e etiquetas de canal | Guarda de versão testada com etiquetas (BKP-017) | Imagens do registo público nunca consultadas |

**Compatibilidade entre backup e aplicação:** as barreiras por migrations bloquearam os casos testados; a guarda de «versão mais recente» falha com versões não comparáveis e entre pré-lançamentos (BKP-017). Sem `HOME_ERP_VERSION`, o Compose resolve para 0.2.0 (BKP-014).

## Browsers

| Browser | Estado |
| --- | --- |
| Chrome sem interface (158 nos blocos de browser e revisão da interface; versão não indicada em todos) | Usado, com perfil descartável |
| Chrome com interface, Safari, Firefox, Edge | **Nunca** |
| Telemóveis, tablets, toque | **Nunca**; só larguras emuladas |

## Larguras e temas

- 320, 390, 430, 768, 1024, 1440 e 1920 px, em claro e escuro, sem scroll horizontal de página; UI-010 em larguras estreitas.
- Sondagens adicionais a 821, 860 e 900 px; diálogos a 320×568, 390×664, 568×320 e 1440×900 (não todos); 320×256 e texto a 200%.
- Formulários abertos só medidos em escuro; percurso por teclado só em escuro.

## Línguas, formatos e fusos

| Área | Usado |
| --- | --- |
| Língua da interface | pt-PT; mensagens nativas do Chrome em inglês |
| Preferências de formato | pt-PT, pt-BR, en-GB, por amostra (UI-020) |
| Moedas | EUR e BRL; outras só em casos pontuais de validação e arredondamento (JPY, KWD) |
| Fuso do agregado | Europe/Lisbon; America/Sao_Paulo definido por SQL (não configurável: DOM-017); extremos GMT-14 e GMT+12 num cenário |
| Fuso do servidor | Pacific/Auckland e America/Los_Angeles no bloco de domínio |
| Fuso do browser | São Paulo, Auckland e Lisboa |
| Agendador de backup | Lisboa, São Paulo, UTC; relógio do contentor não alterado |

## Ficheiros

- **Entrada:** UTF-8, com e sem BOM, e Windows-1252; defeitos com UTF-16 (IMP-016) e acentos em benefícios (IMP-021). Fins de linha: LF e CRLF; só CR é recusado; CR misto falha (TRC-003).
- **Bancos:** Millennium, Banco do Brasil e Bradesco **só com ficheiros sintéticos**.
- **Saída:** CSV e JSON comparados por guião. O CSV não tem BOM e **não foi aberto em nenhuma folha de cálculo**.

## Nunca exercitado

Hardware amd64; Debian e Proxmox; Docker em Linux nativo; imagens publicadas; 0.2.0 em execução; outras versões de PostgreSQL; TLS e HTTPS reais; IPv6; proxy externo à frente do nginx; Safari, Firefox, Edge e dispositivos reais; leitor de ecrã; extratos reais; mudança real do relógio do sistema; funcionamento prolongado.

**Para fechar o mínimo:** o proprietário define os ambientes suportados e repete-se, na candidata, instalação, atualização, restauro e percursos essenciais no hardware e nos browsers escolhidos, fora da produção.
