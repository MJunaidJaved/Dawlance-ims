export function defaultTtl(path: string): number {
  if (path.startsWith('/api/categories')) return 5 * 60_000;
  if (path.startsWith('/api/products')) return 2 * 60_000;
  if (path.startsWith('/api/plan-templates')) return 5 * 60_000;
  if (path.startsWith('/api/dashboard/summary')) return 30_000;
  if (path.startsWith('/api/dashboard/today-sales')) return 30_000;
  if (path.startsWith('/api/dashboard/upcoming-dues')) return 60_000;
  if (path.startsWith('/api/customers')) return 60_000;
  if (path.startsWith('/api/inventory')) return 90_000;
  return 60_000;
}
