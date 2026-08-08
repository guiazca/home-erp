#!/usr/bin/env bash
#
# secret-scan.sh — verificação de segredos antes de commit.
#
# Uso:
#   scripts/secret-scan.sh            # verifica ficheiros versionados e em staging
#   scripts/secret-scan.sh --all      # verifica toda a árvore de trabalho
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

# Compatível com bash 3.2 (o que o macOS traz) — sem mapfile.
if [[ "${1:-}" == "--all" ]]; then
  list_files() { git ls-files 2>/dev/null || find . -type f -not -path './.git/*'; }
else
  list_files() { git ls-files; }
fi

# Excluir o próprio script e a política, que contêm os padrões por definição.
filtered=()
while IFS= read -r f; do
  [[ "$f" == "scripts/secret-scan.sh" ]] && continue
  [[ "$f" == "docs/security/03-secrets-policy.md" ]] && continue
  [[ -f "$f" ]] && filtered+=("$f")
done < <(list_files)

if [[ ${#filtered[@]} -eq 0 ]]; then
  echo "${GRN}Nada para verificar.${NC}"
  exit 0
fi

report() {
  printf '%s[SUSPEITO]%s %s\n' "$RED" "$NC" "$1"
  findings=$((findings + 1))
}

# --- 1. Ficheiros que nunca devem estar versionados ----------------------------
while IFS= read -r f; do
  case "$f" in
    *.pem|*.key|*.p12|*.pfx|id_rsa|id_ed25519|*.jks|*.keystore)
      report "ficheiro de chave versionado: $f" ;;
    .env|.env.*)
      [[ "$f" == ".env.example" ]] || report "ficheiro de ambiente versionado: $f" ;;
  esac
done < <(printf '%s\n' "${filtered[@]}")

# --- 2. Padrões de conteúdo ---------------------------------------------------
declare -a patterns=(
  'BEGIN [A-Z ]*PRIVATE KEY|chave privada'
  'gh[pousr]_[A-Za-z0-9]{30,}|token GitHub'
  'sk-[A-Za-z0-9]{20,}|chave de API estilo OpenAI'
  'sk-ant-[A-Za-z0-9_-]{20,}|chave de API Anthropic'
  'AKIA[0-9A-Z]{16}|access key AWS'
  'AIza[0-9A-Za-z_-]{35}|chave de API Google'
  'xox[baprs]-[0-9A-Za-z-]{10,}|token Slack'
  '(postgres|postgresql|mysql|mongodb)://[^:/@[:space:]]+:[^@[:space:]]+@|string de ligação com credenciais'
  '-----BEGIN OPENSSH PRIVATE KEY-----|chave SSH privada'
)

for entry in "${patterns[@]}"; do
  regex="${entry%%|*}"
  label="${entry##*|}"
  if hits=$(grep -InE "$regex" "${filtered[@]}" 2>/dev/null); then
    while IFS= read -r line; do
      report "$label -> ${line%%:*}:$(echo "$line" | cut -d: -f2)"
    done <<< "$hits"
  fi
done

# --- 3. Atribuições suspeitas com valor literal longo -------------------------
assign='(password|passwd|secret|api_?key|apikey|access_?token|auth_?token|private_?key|encryption_?key)[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"'$\{[:space:]]{12,}["'"'"']'
if hits=$(grep -IlnE "$assign" "${filtered[@]}" 2>/dev/null); then
  while IFS= read -r f; do
    # Ignorar exemplos manifestamente falsos.
    if grep -IE "$assign" "$f" | grep -qvE 'example|placeholder|changeme|your[_-]|xxx|<.*>|dummy|fake|sample|redacted'; then
      report "atribuição com valor literal longo: $f"
    fi
  done <<< "$hits"
fi

# --- Resultado ----------------------------------------------------------------
echo
if [[ $findings -eq 0 ]]; then
  echo "${GRN}Secret scan limpo — ${#filtered[@]} ficheiros verificados.${NC}"
  echo "${YEL}Lembrete: isto apanha o óbvio. Lê o diff.${NC}"
  exit 0
fi

echo "${RED}Secret scan encontrou $findings ocorrência(s).${NC}"
echo "${YEL}Se algum segredo real foi exposto, RODA A CREDENCIAL primeiro.${NC}"
echo "${YEL}Ver docs/security/03-secrets-policy.md${NC}"
exit 1
