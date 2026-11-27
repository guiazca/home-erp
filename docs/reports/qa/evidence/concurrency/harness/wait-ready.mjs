// Readiness poll for scripts that start an API (used from background jobs). usage: node wait-ready.mjs <base>
import { setTimeout as delay } from 'node:timers/promises';
for (let i = 0; i < 200; i++) { try { if ((await fetch(`${process.argv[2]}/health/ready`)).ok) process.exit(0); } catch { /* starting */ } await delay(100); }
process.exit(1);
