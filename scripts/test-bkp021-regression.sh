#!/usr/bin/env bash
# Regression tests for BKP-021: Timestamp collision detection
# Tests the actual get_unique_stamp() function from restore-live.sh
# Run against production code to prevent regressions

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_DIR="$SCRIPT_DIR/deploy"
TEST_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$TEST_DIR"
}
trap cleanup EXIT

echo "BKP-021 Regression Tests: Testing production function"
echo ""

# Source the actual production code
export MODE="direct"
export HOME_ERP_MODE="direct"
export DB="homeerp_test"
export FILES_DIR="$TEST_DIR/files"
export MAINTENANCE_FILE=""
export OPERATION_LOCK=""
mkdir -p "$FILES_DIR"

# Source lib.sh which provides db_state and die
source "$DEPLOY_DIR/scripts/lib.sh"

# Mock PostgreSQL connectivity for testing
db_state_original() {
  local db="$1"
  case "$db" in
    *_pre_restore_preexisting*)
      return 0  # Exists (collision)
      ;;
    *_pre_restore_error*)
      return 2  # PostgreSQL error
      ;;
    *)
      return 1  # Doesn't exist (OK)
      ;;
  esac
}

# Replace db_state with our mock for testing
db_state() {
  db_state_original "$@"
}

# Source the actual function from production
source <(sed -n '/^get_unique_stamp()/,/^}/p' "$DEPLOY_DIR/scripts/restore-live.sh")

echo "✅ TEST 1: Normal operation (no collisions)"
STAMP1=$(get_unique_stamp)
echo "   Generated timestamp: $STAMP1"
[[ "$STAMP1" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "   ✗ FAILED: Invalid format"; exit 1; }
echo "   ✓ Format valid"
echo ""

echo "✅ TEST 2: Pre-restore database collision detection"
# Create both directory and reference to trigger collision
mkdir -p "$FILES_DIR/.pre-restore-$STAMP1"
export DB="homeerp_test_pre_restore_preexisting"
STAMP2=$(get_unique_stamp) || {
  echo "   ✗ FAILED: Function failed unexpectedly"
  exit 1
}
[[ "$STAMP2" != "$STAMP1" ]] || {
  echo "   ✗ FAILED: Should generate different timestamp"
  exit 1
}
echo "   Different timestamp generated: $STAMP2"
echo "   ✓ Collision detected correctly"
echo ""

echo "✅ TEST 3: Multiple simultaneous collisions"
export DB="homeerp_test"
mkdir -p "$FILES_DIR/.restore-staging-$STAMP2"
mkdir -p "$FILES_DIR/.pre-restore-$STAMP2"
STAMP3=$(get_unique_stamp)
[[ "$STAMP3" != "$STAMP1" && "$STAMP3" != "$STAMP2" ]] || {
  echo "   ✗ FAILED: Should generate unique timestamp"
  exit 1
}
echo "   Generated: $STAMP3"
echo "   ✓ Multiple collisions handled"
echo ""

echo "✅ TEST 4: PostgreSQL error handling"
export DB="homeerp_test_pre_restore_error"
if get_unique_stamp 2>&1 | grep -q "não foi possível consultar o PostgreSQL"; then
  echo "   ✓ PostgreSQL error detected"
else
  echo "   ✗ FAILED: Should detect PostgreSQL error"
  exit 1
fi
echo ""

echo "✅ TEST 5: Microse cond precision with repeated collisions"
export DB="homeerp_test"
STAMP4=$(date -u +%Y%m%dT%H%M%SZ)
# Create collision with that exact second
mkdir -p "$FILES_DIR/.restore-staging-$STAMP4"
STAMP5=$(get_unique_stamp)
[[ "$STAMP5" =~ Z-[0-9]+ ]] || {
  echo "   ✗ FAILED: Should add microsecond precision"
  exit 1
}
echo "   Generated with microseconds: $STAMP5"
echo "   ✓ Microsecond precision working"
echo ""

echo "✅ All BKP-021 regression tests passed!"
echo ""
echo "Tested scenarios:"
echo "  - Normal operation without collisions"
echo "  - Pre-restore database collision detection"
echo "  - Multiple simultaneous collisions"
echo "  - PostgreSQL error handling (rc=2)"
echo "  - Microsecond precision for repeated timestamps"
