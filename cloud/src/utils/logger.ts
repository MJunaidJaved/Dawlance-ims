export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export class JsonLogger implements Logger {
  info(msg: string): void {
    process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: 'info', message: msg }) + '\n');
  }

  warn(msg: string): void {
    process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: 'warn', message: msg }) + '\n');
  }

  error(msg: string): void {
    process.stderr.write(JSON.stringify({ ts: new Date().toISOString(), level: 'error', message: msg }) + '\n');
  }
}
