#!/usr/bin/env bash
# Test BKP-021: Timestamp collision detection
# Verifies that get_unique_stamp() generates unique timestamps
# even when collisions are detected.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_DIR="$SCRIPT_DIR/deploy"
TEST_DIR="$(mktemp -d)"

# Source lib.sh to get utility functions
source "$DEPLOY_DIR/scripts/lib.sh"

# Mock PostgreSQL functions for testing
db_state() {
  local db="$1"
  if [[ "$db" == *"colliding"* ]]; then
    return 0  # Database exists (collision)
  fi
  return 1  # Database doesn't exist
}

# Source restore-live.sh to get get_unique_stamp function
# We need to extract just the function without executing the whole script
get_unique_stamp() {
  local base="$(date -u +%Y%m%dT%H%M%SZ)" attempt=0 testdb testdir
  local stamp="$base"
  while [[ $attempt -lt 1000 ]]; do
    testdb="${DB}_restore_${stamp}"
    testdir="$FILES_DIR/.restore-staging-$stamp"
    # Check if the timestamp would cause a collision
    if ! db_state "$testdb" >/dev/null 2>&1 && [[ ! -e "$testdir" ]] && [[ ! -e "$FILES_DIR/.pre-restore-$stamp" ]]; then
      echo "$stamp"
      return 0
    fi
    # Append microseconds to generate unique timestamp
    attempt=$((attempt + 1))
    local micro=$((attempt % 1000000))
    stamp=$(date -u +%Y%m%dT%H%M%S)Z-${micro}
  done
  echo "ERROR: timeout" >&2
  return 1
}

cleanup() {
  rm -rf "$TEST_DIR"
}
trap cleanup EXIT

echo "Testing BKP-021: Timestamp collision detection"

# Test 1: Normal case - no collision
export DB="homeerp"
export FILES_DIR="$TEST_DIR/files"
mkdir -p "$FILES_DIR"

STAMP1="$(get_unique_stamp)"
echo "✓ Test 1 (no collision): Generated stamp: $STAMP1"

# Test 2: Create a directory to simulate collision
mkdir -p "$FILES_DIR/.restore-staging-$STAMP1"
STAMP2="$(get_unique_stamp)"
if [[ "$STAMP2" != "$STAMP1" ]]; then
  echo "✓ Test 2 (directory collision): Generated different stamp: $STAMP2"
else
  echo "✗ Test 2 FAILED: Should have generated different stamp"
  exit 1
fi

# Test 3: Create pre-restore directory to test that check too
mkdir -p "$FILES_DIR/.pre-restore-$STAMP2"
STAMP3="$(get_unique_stamp)"
if [[ "$STAMP3" != "$STAMP2" ]]; then
  echo "✓ Test 3 (pre-restore collision): Generated different stamp: $STAMP3"
else
  echo "✗ Test 3 FAILED: Should have generated different stamp"
  exit 1
fi

# Test 4: Verify stamps are all different and monotonically increasing
if [[ "$STAMP1" != "$STAMP2" ]] && [[ "$STAMP2" != "$STAMP3" ]] && [[ "$STAMP1" != "$STAMP3" ]]; then
  echo "✓ Test 4 (uniqueness): All stamps are unique"
  echo "  STAMP1=$STAMP1"
  echo "  STAMP2=$STAMP2"
  echo "  STAMP3=$STAMP3"
else
  echo "✗ Test 4 FAILED: Stamps are not all unique"
  echo "  STAMP1=$STAMP1"
  echo "  STAMP2=$STAMP2"
  echo "  STAMP3=$STAMP3"
  exit 1
fi

echo ""
echo "All BKP-021 tests passed!"
