export interface Clock {
  nowMs(): number;
  nowIso(): string;
  today(): string;
}

export class SystemClock implements Clock {
  nowMs(): number {
    return Date.now();
  }
  nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }
  today(): string {
    const d = new Date(this.nowMs());
    const y = d.getUTCFullYear().toString().padStart(4, '0');
    const m = (d.getUTCMonth() + 1).toString().padStart(2, '0');
    const day = d.getUTCDate().toString().padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}

export class FixedClock implements Clock {
  constructor(private readonly iso: string) {}
  nowMs(): number {
    return Date.parse(this.iso);
  }
  nowIso(): string {
    return this.iso;
  }
  today(): string {
    return this.iso.slice(0, 10);
  }
}
