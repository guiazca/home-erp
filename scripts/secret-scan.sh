#!/usr/bin/env bash
#
# secret-scan.sh — verificação de segredos antes de commit.
#
# Uso:
#   scripts/secret-scan.sh            # ficheiros conhecidos do git (commit ou staging)
#   scripts/secret-scan.sh --all      # o mesmo; fora de um repositório, toda a pasta
#
# Lê o conteúdo que está na árvore de trabalho, não o que está em staging.
#
# Saída: 0 se limpo, 1 se encontrar algo suspeito.
#
# Este script apanha o óbvio. NÃO substitui a leitura do diff.
# Ver docs/security/03-secrets-policy.md

set -euo pipefail

RED=$'\033[0;31m'; YEL=$'\033[0;33m'; GRN=$'\033[0;32m'; NC=$'\033[0m'
findings=0

repo_root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$repo_root"

# Um scan que não conseguiu ver tudo não pode dar nada como limpo.
incomplete() {
  echo "${RED}Secret scan incompleto: $1. Nada foi dado como limpo.${NC}" >&2
  exit 1
}

# O commit leva o ÍNDICE, não a árvore de trabalho (L11-08): um segredo em stage que depois
# é apagado da árvore passaria. Verifica-se também o índice, exportado para uma pasta
# temporária, com este mesmo script (a pasta não é um repositório, por isso não recursa).
if [[ "${1:-}" != "--all" && -z "${SECRET_SCAN_INDEX_PASS:-}" ]] && git rev-parse --git-dir >/dev/null 2>&1; then
  self="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
  index_tree="$(mktemp -d "${TMPDIR:-/tmp}/secret-scan-index.XXXXXX")" || incomplete 'não foi possível criar a pasta temporária do índice'
  git checkout-index -a --prefix="$index_tree/" || { rm -rf "$index_tree"; incomplete 'não foi possível exportar o índice'; }
  index_status=0
  (cd "$index_tree" && SECRET_SCAN_INDEX_PASS=1 bash "$self" --all) || index_status=$?
  rm -rf "$index_tree"
  if [[ $index_status -ne 0 ]]; then
    printf '%s[SUSPEITO]%s o índice (o que vai para o commit) tem achados, ver a saída acima\n' "$RED" "$NC"
    findings=$((findings + 1))
  fi
fi

# Compatível com bash 3.2 (o que o macOS traz) — sem mapfile.
# Separados por NUL: sem isso o git cita nomes não ASCII e esses ficheiros
# ficavam por verificar. A lista vai para um ficheiro porque o estado de uma
# substituição de processo perde-se: uma listagem falhada lia-se como vazia.
list="$(mktemp "${TMPDIR:-/tmp}/secret-scan.XXXXXX")" || incomplete 'não foi possível criar um ficheiro temporário'
trap 'rm -f "$list"' EXIT
if ! git ls-files -z > "$list"; then
  [[ "${1:-}" == "--all" ]] || incomplete 'o git ls-files falhou'
  find . -type f -not -path './.git/*' -print0 > "$list" || incomplete 'o find falhou'
fi

# «Não é um ficheiro» pode ser: apagado na árvore de trabalho, uma ligação, um
# submódulo — ou uma pasta onde não se consegue entrar, que esconde o conteúdo.
reachable() {
  local dir="$1"
  while :; do
    case "$dir" in
      */*) dir="${dir%/*}" ;;
      *) return 0 ;;
    esac
    if [[ -d "$dir" ]]; then
      [[ -x "$dir" ]]
      return
    fi
  done
}

# Excluir o próprio script e a política, que contêm os padrões por definição.
filtered=()
yaml_files=()
while IFS= read -r -d '' f; do
  [[ "$f" == "scripts/secret-scan.sh" ]] && continue
  [[ "$f" == "docs/security/03-secrets-policy.md" ]] && continue
  if [[ ! -f "$f" ]]; then
    reachable "$f" || incomplete "não foi possível examinar $f"
    continue
  fi
  [[ "$f" == "-" ]] && f="./-" # «-» seria a entrada padrão para o grep
  filtered+=("$f")
  case "$f" in *.yml|*.yaml) yaml_files+=("$f") ;; esac
done < "$list"
# Sem «trap» daqui para a frente: no bash 3.2, com um trap EXIT, um erro de
# «set -u» sai com 0.
rm -f "$list"
trap - EXIT

if [[ ${#filtered[@]} -eq 0 ]]; then
  echo "${GRN}Nada para verificar.${NC}"
  exit 0
fi

report() {
  printf '%s[SUSPEITO]%s %s\n' "$RED" "$NC" "$1"
  findings=$((findings + 1))
}

# O grep devolve 1 quando não encontra nada. Acima disso não verificou tudo (um
# ficheiro ilegível, um padrão inválido) e o resultado não pode ser «limpo».
hits=''
search() {
  local status=0
  hits=$(grep "$@") || status=$?
  [[ $status -le 1 ]] || incomplete "o grep falhou (código $status)"
}

# --- 1. Ficheiros que nunca devem estar versionados ----------------------------
# Pelo nome do ficheiro, em qualquer pasta.
for f in "${filtered[@]}"; do
  case "${f##*/}" in
    *.pem|*.key|*.p12|*.pfx|id_rsa|id_ed25519|*.jks|*.keystore)
      report "ficheiro de chave versionado: $f" ;;
    .env.example) ;;
    .env|.env.*|*.env)
      report "ficheiro de ambiente versionado: $f" ;;
  esac
done

# --- 2. Padrões de conteúdo ---------------------------------------------------
# O relatório mostra ficheiro e linha, nunca o conteúdo.
declare -a patterns=(
  'BEGIN [A-Z ]*PRIVATE KEY|chave privada'
  'gh[pousr]_[A-Za-z0-9]{30,}|token GitHub'
  'github_pat_[A-Za-z0-9_]{40,}|token GitHub fine-grained'
  'dckr_pat_[A-Za-z0-9_-]{20,}|token Docker Hub'
  'sk-[A-Za-z0-9]{20,}|chave de API estilo OpenAI'
  'sk-ant-[A-Za-z0-9_-]{20,}|chave de API Anthropic'
  'AKIA[0-9A-Z]{16}|access key AWS'
  'AIza[0-9A-Za-z_-]{35}|chave de API Google'
  'xox[baprs]-[0-9A-Za-z-]{10,}|token Slack'
)

for entry in "${patterns[@]}"; do
  regex="${entry%|*}"
  label="${entry##*|}"
  # -H: com um só ficheiro o grep omitia o nome e o relatório mostrava a linha.
  search -IHnE -e "$regex" -- "${filtered[@]}"
  if [[ -n "$hits" ]]; then
    while IFS= read -r line; do
      report "$label -> ${line%%:*}:$(echo "$line" | cut -d: -f2)"
    done <<< "$hits"
  fi
done

# --- 3. Valores literais em atribuições e strings de ligação -------------------
# Nesta secção o valor encontrado é avaliado sozinho: a mesma palavra noutro ponto
# da linha (um comentário, o nome da variável) não desculpa nada.
# Referências e valores mascarados não são literais.
reference='^([$<{]|[*]+$)'
# Exemplos manifestamente falsos. Ancorados: o padrão tem de estar no início do valor,
# ou ser um segmento separado por «-» ou «_» (ex.: «senha-fake-123»). Uma subcadeia dentro
# de um segredo aleatório («Kq9fakeXz2») não o desculpa (L11-07).
placeholder_prefix='^(example|placeholder|changeme|CHANGE_ME|your[_-]|<.*>)'
placeholder_segment='(^|[-_])(dummy|fake|sample|redacted|x{3,})([-_]|$)'
# Valores sintéticos que já estão no repositório (testes, seeds, evidência da
# QA-001, que não se edita). Comparação com o valor INTEIRO: outro valor no mesmo
# ficheiro continua a ser assinalado. Para um valor novo, usa «dummy» ou «fake»
# no próprio valor em vez de acrescentar aqui.
known_fixtures=(
  'qa-synthetic-session-secret-0123456789abcdef'
  'synthetic-password-123'
  'synthetic-passphrase-trc-001'
  'synthetic-consistency-only'
  'Kq9fakeXz2LmRt8Wp' # exemplo citado no relatório da revisão sénior (docs/reports, L11-07)
  'qa-synthetic-password-123'
  'qa-perf-synthetic-password-123'
  'palavra-passe-de-teste-123'
  'palavra-passe-sintetica-qa-123'
  'demonstracao-local-123'
  'current-password' # atributo HTML autocomplete
  'test_only_pw'
  'abc123'
  'p'
)

excused() {
  [[ "$1" =~ $reference || "$1" =~ $placeholder_prefix || "$1" =~ $placeholder_segment ]] && return 0
  local known
  for known in "${known_fixtures[@]}"; do
    [[ "$1" == "$known" ]] && return 0
  done
  return 1
}

# literals <rótulo> <quoted|plain|url> <opções do grep> <expressão> <ficheiros...>
literals() {
  local label="$1" form="$2" options="$3" regex="$4" hit file rest value
  shift 4
  search "$options" -e "$regex" -- "$@"
  [[ -n "$hits" ]] || return 0
  while IFS= read -r hit; do
    file="${hit%%:*}"
    rest="${hit#*:}"
    value="${rest#*:}"
    case "$form" in
      quoted)
        value="${value%?}"
        value="${value##*[\"\']}" ;;
      plain)
        value="${value#*[:=]}"
        value="${value#"${value%%[![:space:]]*}"}"
        value="${value%%[[:space:]]*}" ;;
      url) # esquema://utilizador:VALOR@
        value="${value#*://}"
        value="${value#*:}"
        value="${value%@}" ;;
    esac
    excused "$value" || report "$label -> $file:${rest%%:*}"
  done <<< "$hits"
}

connection='(postgres|postgresql|mysql|mongodb)://[^:/@[:space:]]+:[^@[:space:]]+@'
literals 'string de ligação com credenciais' url -IHnoE "$connection" "${filtered[@]}"

# 3a. Valor entre aspas, em qualquer ficheiro; a chave pode vir entre aspas (JSON).
quoted='(password|passwd|secret|api_?key|apikey|access_?token|auth_?token|private_?key|encryption_?key)["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'$\{[:space:]]{12,}["'"'"']'
literals 'atribuição com valor literal longo' quoted -IHnoiE "$quoted" "${filtered[@]}"

# Nomes de variável terminados em _TOKEN, em maiúsculas (em minúsculas seria
# código normal: tokenType, csrfTokenHeader).
quoted_token='[A-Z0-9_]+_TOKEN["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'$\{[:space:]]{12,}["'"'"']'
literals 'token com valor literal' quoted -IHnoE "$quoted_token" "${filtered[@]}"

# 3b. Sem aspas. Um valor que começa ou contém «$», crase ou aspas é uma
# referência ou uma expressão, não um literal.
plain='[^][:space:]"'"'"'$<{([&*|>`][^[:space:]"'"'"'$`]{11,}'

# Forma de ambiente (CHAVE_EM_MAIÚSCULAS=valor), em qualquer ficheiro.
environment='^[[:space:]]*(-[[:space:]]+|(export|ENV|ARG)[[:space:]]+)?[A-Z0-9_]*(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_KEY|ENCRYPTION_KEY|ACCESS_KEY|SECRET_KEY)='"$plain"'([[:space:]]|$)'
literals 'variável de ambiente com valor literal' plain -IHnoE "$environment" "${filtered[@]}"

# Forma YAML (chave: valor), só em YAML; noutros ficheiros seria código normal.
if [[ ${#yaml_files[@]} -gt 0 ]]; then
  yaml='^[[:space:]]*(-[[:space:]]+)?[A-Za-z0-9_.-]*(password|passwd|secret|token|api_?key|private_?key|encryption_?key|access_?key)[[:space:]]*:[[:space:]]+'"$plain"'([[:space:]]+#.*)?[[:space:]]*$'
  literals 'valor literal em YAML' plain -IHnoiE "$yaml" "${yaml_files[@]}"
fi

# --- Resultado ----------------------------------------------------------------
echo
if [[ $findings -eq 0 ]]; then
  # A passagem pelo índice (ver acima) não anuncia «limpo»: só o resultado final conta.
  if [[ -z "${SECRET_SCAN_INDEX_PASS:-}" ]]; then
    echo "${GRN}Secret scan limpo — ${#filtered[@]} ficheiros verificados.${NC}"
    echo "${YEL}Lembrete: isto apanha o óbvio. Lê o diff.${NC}"
  fi
  exit 0
fi

echo "${RED}Secret scan encontrou $findings ocorrência(s).${NC}"
echo "${YEL}Se algum segredo real foi exposto, RODA A CREDENCIAL primeiro.${NC}"
echo "${YEL}Ver docs/security/03-secrets-policy.md${NC}"
exit 1
