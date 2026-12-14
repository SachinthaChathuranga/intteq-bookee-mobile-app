import { Global, Inject, Injectable, Module } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import type { PoolClient, QueryResultRow } from 'pg';
import { ENVIRONMENT, readEnvironment } from '../config/environment.js';
import type { Environment } from '../config/environment.js';

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly pool: pg.Pool;

  constructor(@Inject(ENVIRONMENT) env: Environment) {
    this.pool = new pg.Pool({
      connectionString: env.databaseUrl,
      max: env.databasePoolMax,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
      idle_in_transaction_session_timeout: 10000,
    });
    this.pool.on('error', (error) => console.error('PostgreSQL idle connection failed', error instanceof Error ? error.message : error));
  }

  query<T extends QueryResultRow>(sql: string, values: unknown[] = []) {
    return this.pool.query<T>(sql, values);
  }

  async transaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      const result = await run(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [{ provide: ENVIRONMENT, useFactory: () => readEnvironment() }, Database],
  exports: [ENVIRONMENT, Database],
})
export class DatabaseModule {}
