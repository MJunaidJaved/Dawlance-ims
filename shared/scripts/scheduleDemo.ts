import { buildSchedule } from '../src/schedule.js';
import { paisa, formatPKR } from '../src/money.js';

const rows = buildSchedule({
  financedPaisa: paisa(9_200_000),
  months: 12,
  firstDueDate: '2026-01-15',
});

console.log('#  | dueDate     | amountPaisa | formatted');
console.log('---+-------------+-------------+-----------------');
let sum = 0;
for (const r of rows) {
  sum += r.amountPaisa;
  console.log(
    `${String(r.installmentNo).padStart(2)} | ${r.dueDate}  | ${String(r.amountPaisa).padStart(11)} | ${formatPKR(paisa(r.amountPaisa))}`,
  );
}
console.log('---+-------------+-------------+-----------------');
console.log(`sum of amountPaisa = ${sum}`);
console.log(`financedPaisa      = 9200000`);
console.log(`match              = ${sum === 9_200_000}`);
