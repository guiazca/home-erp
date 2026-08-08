# ADR-0010 — Storage em filesystem através de um adapter

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O sistema vai guardar extratos, faturas, contratos, documentos médicos e outros
ficheiros. O volume esperado para uma família é da ordem das centenas de ficheiros
por ano, não milhões.

## Decisão

Os blobs ficam no **filesystem local**, acedidos exclusivamente através de uma
**porta de storage** definida pelo domínio:

```
StoragePort
  put
  get
  delete
  exists
  checksum
```

Os metadados ficam em PostgreSQL. Uma implementação para S3 ou MinIO pode substituir
o adapter sem alterar o domínio.

## Alternativas consideradas

### S3 ou MinIO desde o início

Recusado. Para centenas de ficheiros por ano, acrescenta um serviço a instalar,
configurar, proteger, monitorizar e incluir no backup — sem resolver nenhum problema
atual. A abstração mantém a porta aberta a custo praticamente nulo.

### Blobs dentro do PostgreSQL

Recusado. Inflaciona a base de dados, torna os dumps pesados e lentos, e degrada o
tempo de restore — que é critério de aprovação do Gate 5.

### Filesystem sem abstração

Recusado. O custo da porta é uma interface de cinco métodos. O custo de não a ter é
espalhar caminhos de ficheiro por todo o domínio e tornar a migração futura numa
reescrita.

## Regras de armazenamento

Todas normativas, derivadas do invariante I10:

- O nome físico **nunca** deriva do nome enviado pelo utilizador; o nome original é
  guardado apenas como metadado.
- Hash **SHA-256** de cada ficheiro, para deduplicação e verificação de integridade.
- Guardar tamanho, MIME **declarado** e MIME **detetado** — a extensão nunca
  determina o tratamento.
- Caminhos não previsíveis, derivados do identificador interno.
- Volume dedicado, **fora** da árvore servida diretamente pelo servidor web.
- Conteúdo carregado nunca é executado.
- Estado de processamento e de retenção por ficheiro.

## Pipeline previsto

```
Upload
→ limites e validação
→ hashing
→ armazenamento em quarentena
→ registo de metadados
→ verificação de duplicado
→ antivírus (futuro)
→ OCR (futuro)
→ extração estruturada (futuro)
→ revisão
```

Os passos futuros não são implementados agora, mas o pipeline é desenhado para os
acomodar sem reestruturação.

## Consequências

### Positivas

- Zero infraestrutura adicional.
- Backup dos blobs é uma cópia de diretório com checksums.
- Restore local rápido.
- Substituição por object storage é uma alteração de infraestrutura isolada.

### Negativas

- Os ficheiros passam a fazer parte do backup e da consistência com a base de
  dados — que precisam de um ponto lógico comum.
- Não há replicação nem versionamento nativos.
- O espaço em disco do host passa a ser um limite operacional real.

### Riscos aceites

A consistência entre base de dados e blobs é o risco principal, e é tratado no
procedimento de backup do Gate 5: marcar início, produzir dump, copiar os blobs
referenciados, gravar manifest, validar checksums.

## Quando reconsiderar

- Se o volume de ficheiros deixar de caber confortavelmente no host.
- Se surgir necessidade de acesso a partir de mais do que um host.
- Se a estratégia de backup exigir versionamento de objetos.
