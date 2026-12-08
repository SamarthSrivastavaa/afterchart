/** Errors shared by the I/O modules and the pure engines (no dependencies). */

export class BudgetExceededError extends Error {
  constructor(max: number) {
    super(`search budget exceeded (${max} requests)`);
    this.name = 'BudgetExceededError';
  }
}

export class DeadlineExceededError extends Error {
  constructor() {
    super('data timeout');
    this.name = 'DeadlineExceededError';
  }
}

export class CoinGeckoHttpError extends Error {
  readonly status: number;
  readonly path: string;
  constructor(status: number, path: string) {
    super(`CoinGecko returned ${status}`);
    this.name = 'CoinGeckoHttpError';
    this.status = status;
    this.path = path;
  }
}
