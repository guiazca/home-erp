# Integration Tests (`.itest.ts`)

## Overview

Integration tests validate functionality that requires a **real PostgreSQL database**. These tests are located in `test/integration/` with the `.itest.ts` extension.

**Key defects covered:**
- **IMP-009**: Bank line + card payment concurrent confirmation (double-debit prevention)
- **IMP-014**: Import confirmation atomicity (transaction consistency)

## Setup

### Local Execution

Integration tests run **automatically** when `TEST_DATABASE_URL` is defined:

```bash
# Set the database URL (replace your_password with your local test database password)
export TEST_DATABASE_URL="postgresql://homeerp:your_password@localhost:5434/homeerp_it?schema=public"

# Run specific integration tests
npx vitest run --run test/integration/import-atomic-confirmation.itest.ts
npx vitest run --run test/integration/import-concurrent-payment.itest.ts

# Or run all integration tests
npx vitest run --run test/integration/*.itest.ts
```

### Pre-commit Hook

The `.husky/pre-commit-integration-tests` hook **automatically runs** before commit if `TEST_DATABASE_URL` is set:

```bash
# Tests run on git commit (if TEST_DATABASE_URL is defined)
# If tests fail, commit is aborted
# If TEST_DATABASE_URL is not set, tests are skipped
```

### CI/Pipeline

Integration tests are **excluded** from the default CI pipeline because:
- GitHub Actions doesn't have PostgreSQL configured
- Tests require real database, can't use in-memory alternative
- Failure is expected in CI, not a real issue

## Running Tests

### All at once
```bash
npx vitest run --run test/integration/
```

### Specific test file
```bash
npx vitest run --run test/integration/import-atomic-confirmation.itest.ts
```

### Watch mode (local development)
```bash
npx vitest test/integration/ --include="**/*.itest.ts"
```

## Writing New Integration Tests

1. Create file: `test/integration/my-feature.itest.ts`
2. Import helpers from `test/integration/helpers.ts`
3. Use real database via `connect()` function
4. Each test suite should be independent (new households, accounts)
5. Tests run in real PostgreSQL transaction (auto-rollback not guaranteed, use separate households)

Example:
```typescript
import { connect, makeHousehold } from './helpers';

const { prisma } = connect();

describe('my feature (IMP-XXX)', () => {
  it('validates transaction consistency', async () => {
    const household = await makeHousehold(prisma, 'TEST-001');
    // ... test logic
  });
});
```

## Database Requirements

- PostgreSQL 17+ (same version as development)
- Database must have name ending in `_it` (e.g., `homeerp_it`)
- Must be accessible via `TEST_DATABASE_URL` environment variable
- Database is **not** automatically cleaned between runs (create new households per test)

## Troubleshooting

| Issue | Solution |
|-------|----------|
| "Defina TEST_DATABASE_URL" error | Set the environment variable before running tests |
| Tests pass locally but fail in CI | Expected behavior — tests excluded from CI |
| Test conflicts (data already exists) | Use unique household names per test |
| Database connection refused | Check PostgreSQL is running and credentials are correct |

## Related

- [[home-erp-imp009-imp014-regression]] — Memory note on this feature
- PR #80: Original fixes for IMP-009 and IMP-014
- PR #101: Regression tests for this feature
