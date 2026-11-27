// node seed.mjs <stackN> <ver> [bulkRows]
import { stack, setup, bulkSeed } from './xlib.mjs';
const s = stack(process.argv[2], process.argv[3]);
const ctx = await setup(s);
const n = Number(process.argv[4] ?? 100000);
if (n > 0) bulkSeed(s, ctx, n);
console.log(s.sql(`select (select count(*) from transactions), (select count(*) from postings), (select count(*) from file_objects), (select pg_size_pretty(pg_database_size('homeerp'))), (select sum(amount) from postings)`));
