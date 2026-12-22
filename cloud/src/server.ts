import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { loadConfig } from './config/index.js';
import { createPool, createMigrationPool } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { JsonLogger } from './utils/logger.js';
import { createCloudApp } from './app.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const logger = new JsonLogger();
  const config = loadConfig();

  // Run migrations via direct connection (pooler doesn't support DDL reliably)
  const migrationPool = createMigrationPool(config.databaseUrl);
  const migrationsDir = join(__dirname, 'db', 'migrations');
  await runMigrations(migrationPool, migrationsDir);
  await migrationPool.end();
  logger.info('Migrations applied');

  // All runtime queries go through the transaction pooler
  const pool = createPool(config.databasePoolUrl);

  const { app } = createCloudApp(pool, config, logger);

  app.listen(config.port, () => {
    logger.info(`Cloud sync server listening on port ${config.port}`);
  });
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
