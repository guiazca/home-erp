import { lookup } from 'node:dns/promises';
import type { Resolve } from '../extraction';

/** Every address the host name resolves to. The fetcher checks each one before connecting. */
export const resolveHost: Resolve = async (hostname) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
};
