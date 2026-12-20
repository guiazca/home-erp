import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// With a config file, the Prisma CLI stops loading .env itself. Load it here as
// before: variables already set in the environment win, as they did.
if (existsSync('.env')) process.loadEnvFile('.env');

// The seed moved here from package.json#prisma, which Prisma 7 removes. The
// datasource URL is still read from DATABASE_URL by the schema.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
});
