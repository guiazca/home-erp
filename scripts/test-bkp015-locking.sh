#!/usr/bin/env bash
# Test BKP-015: Concurrent lock management
# Verifies that lock_operation() in lib.sh correctly prevents
# concurrent backup/restore operations.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_DIR="$SCRIPT_DIR/deploy"
TEST_DIR="$(mktemp -d)"

# Source lib.sh to get utility functions
source "$DEPLOY_DIR/scripts/lib.sh"

cleanup() {
  rm -rf "$TEST_DIR"
}
trap cleanup EXIT

echo "Testing BKP-015: Concurrent lock management"

# Check if flock is available
# Sem flock o teste não se pode fazer: sai com erro, para não ficar «passou» sem correr (L13-10).
if ! command -v flock >/dev/null 2>&1; then
  echo "✗ flock indisponível: os testes de bloqueio não correram. Instala util-linux (ou flock) e volta a correr." >&2
  exit 1
fi

LOCK_FILE="$TEST_DIR/operation.lock"

# Test 1: First lock acquisition succeeds
export OPERATION_LOCK="$LOCK_FILE"
unset HOME_ERP_LOCK_HELD

(
  cd "$DEPLOY_DIR"
  source scripts/lib.sh
  if lock_operation; then
    echo "✓ Test 1: First lock acquisition succeeded"
  else
    echo "✗ Test 1 FAILED: First lock acquisition failed"
    exit 1
  fi
)

# Test 2: a second operation is refused while the first one still holds the lock.
# The holder stays alive in the background (`exec sleep` replaces its shell, so
# killing it also closes the lock's file descriptor).
(
  cd "$DEPLOY_DIR"
  source scripts/lib.sh
  export OPERATION_LOCK="$LOCK_FILE"
  unset HOME_ERP_LOCK_HELD
  lock_operation || exit 1
  exec sleep 30
) &
HOLDER=$!
sleep 0.5

if (
  cd "$DEPLOY_DIR"
  source scripts/lib.sh
  export OPERATION_LOCK="$LOCK_FILE"
  unset HOME_ERP_LOCK_HELD
  lock_operation
) >/dev/null 2>&1; then
  code=0
else
  code=$?
fi
kill "$HOLDER" 2>/dev/null || true
wait "$HOLDER" 2>/dev/null || true

if [[ "$code" -eq 75 ]]; then
  echo "✓ Test 2: Second lock acquisition correctly failed with code 75"
else
  echo "✗ Test 2 FAILED: second acquisition returned $code, expected 75"
  exit 1
fi

# Test 3: Lock file has restrictive permissions
if [[ -e "$LOCK_FILE" ]]; then
  PERMS=$(stat -c %a "$LOCK_FILE" 2>/dev/null || stat -f %Lp "$LOCK_FILE")
  if [[ "$PERMS" == "600" ]]; then
    echo "✓ Test 3: Lock file has restrictive permissions ($PERMS)"
  else
    echo "✗ Test 3 FAILED: Lock file permissions must be 600, found $PERMS" >&2
    exit 1
  fi
else
  echo "✗ Test 3 FAILED: Lock file not created"
  exit 1
fi

# Test 4: Lock is released when file descriptor is closed
(
  cd "$DEPLOY_DIR"
  source scripts/lib.sh
  export OPERATION_LOCK="$LOCK_FILE"
  if lock_operation; then
    # Close the lock by exiting the subshell
    exit 0
  fi
)

# Wait a moment for lock release
sleep 0.5

# Try to acquire lock again - should succeed now
(
  cd "$DEPLOY_DIR"
  source scripts/lib.sh
  export OPERATION_LOCK="$LOCK_FILE"
  if lock_operation; then
    echo "✓ Test 4: Lock was properly released after first holder exited"
  else
    echo "✗ Test 4 FAILED: Lock was not released"
    exit 1
  fi
)

# Test 5: HOME_ERP_LOCK_HELD prevents duplicate lock acquisition
(
  cd "$DEPLOY_DIR"
  source scripts/lib.sh
  export OPERATION_LOCK="$LOCK_FILE"
  export HOME_ERP_LOCK_HELD=1
  if lock_operation; then
    echo "✓ Test 5: HOME_ERP_LOCK_HELD=1 bypasses lock check"
  else
    echo "✗ Test 5 FAILED: HOME_ERP_LOCK_HELD=1 should bypass lock"
    exit 1
  fi
)

echo ""
echo "All BKP-015 tests passed!"
