#!/usr/bin/env bash
# Prints the source lines cited in the findings (read only).
cd <repo>/apps/api/src
grep -n "billAdjustment.count({ where: { householdId, billId, revokedAt: null } })" contracts/bill-settlement.ts
