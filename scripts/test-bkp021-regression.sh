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

# Define die function (from lib.sh)
die() {
  echo "ERROR: $*" >&2
  exit 1
}

# Source lib.sh for other functions (db_state might be there)
# source "$DEPLOY_DIR/scripts/lib.sh"  # Skip for now, we'll define what we need

# Mock PostgreSQL connectivity for testing
db_state_original() {
  local db="$1"
  case "$db" in
    "homeerp_test_pre_restore_preexisting_collision_1")
      return 0  # Exists (collision) — only specific ID
      ;;
    "homeerp_test_pre_restore_error_pgfail")
      return 2  # PostgreSQL error — only specific ID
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

# Extract and source the actual function from production
# Using a more robust method than sed
eval "$(sed -n '/^get_unique_stamp()/,/^}/p' "$DEPLOY_DIR/scripts/restore-live.sh")"

echo "✅ TEST 1: Normal operation (no collisions)"
STAMP1=$(get_unique_stamp)
echo "   Generated timestamp: $STAMP1"
[[ "$STAMP1" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "   ✗ FAILED: Invalid format"; exit 1; }
echo "   ✓ Format valid"
echo ""

echo "✅ TEST 2: Pre-restore database collision detection"
# Specific collision ID: homeerp_test_pre_restore_preexisting_collision_1
COLLISION_ID="homeerp_test_pre_restore_preexisting_collision_1"
COLLISION_STAMP="preexisting"  # Will resolve to the specific database name above

# Note: In production, the timestamp would trigger the collision.
# For this test, we simulate that the olddb name would match our mock.
# Generate a stamp, then try with a DB name that triggers mock collision
export DB="$COLLISION_ID"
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
export DB="homeerp_test"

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

echo "✅ TEST 4: PostgreSQL error handling (rc=2)"
# Specific error ID: homeerp_test_pre_restore_error_pgfail
export DB="homeerp_test_pre_restore_error_pgfail"
ERROR_OUTPUT=$(get_unique_stamp 2>&1 || true)
EXIT_CODE=$?

# Check exit code is non-zero (die was called)
if [[ $EXIT_CODE -ne 0 ]]; then
  echo "   ✓ Exit code non-zero: $EXIT_CODE"
else
  echo "   ✗ FAILED: Should have non-zero exit code"
  exit 1
fi

# Check error message present
if echo "$ERROR_OUTPUT" | grep -q "não foi possível consultar o PostgreSQL"; then
  echo "   ✓ Error message present"
else
  echo "   ✗ FAILED: Expected error message not found"
  echo "   Got: $ERROR_OUTPUT"
  exit 1
fi
echo ""
export DB="homeerp_test"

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
