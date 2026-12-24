import { formatDateTime, formatMoney } from '@/utils/format.js';

export interface PaymentReceiptData {
  receipt_no: string;
  customer_name: string | null;
  purpose: string;
  method: string;
  amount: number;
  received_at: string;
  needs_verification: number;
  verified: number;
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PURPOSES: Record<string, string> = {
  cash_sale: 'Cash sale', advance: 'Advance', installment: 'Installment', credit: 'Credit payment',
  late_fee: 'Late fee', early_settlement: 'Early settlement', bank_installment_settlement: 'Bank settlement',
};

/** Prints a small 80 mm payment slip via a hidden frame, so it never touches the page being viewed. */
export function printPaymentReceipt(p: PaymentReceiptData): void {
  const status = p.needs_verification ? (p.verified ? 'Verified' : 'PENDING VERIFICATION - not yet counted') : 'Received in cash';
  const row = (k: string, v: string) => `<tr><td>${esc(k)}</td><td class="r">${esc(v)}</td></tr>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(p.receipt_no)}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  body { font-family: monospace; font-size: 12px; width: 72mm; margin: 0 auto; padding: 4mm 0; color: #000; }
  h1 { font-size: 15px; text-align: center; margin: 0 0 2px; }
  .c { text-align: center; } .big { font-size: 18px; font-weight: bold; }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; } td { padding: 2px 0; vertical-align: top; } td.r { text-align: right; }
</style></head><body>
<h1>PAYMENT RECEIPT</h1>
<div class="c">${esc(p.receipt_no)}</div><hr>
<table>
${row('Date', formatDateTime(p.received_at))}
${row('Customer', p.customer_name ?? 'Walk-in')}
${row('For', PURPOSES[p.purpose] ?? p.purpose)}
${row('Method', p.method)}
</table><hr>
<div class="c big">${esc(formatMoney(p.amount))}</div>
<div class="c">${esc(status)}</div><hr>
<div class="c">Thank you</div>
</body></html>`;

  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) { frame.remove(); return; }
  doc.open(); doc.write(html); doc.close();
  win.onafterprint = () => frame.remove();
  setTimeout(() => { win.focus(); win.print(); setTimeout(() => frame.remove(), 60_000); }, 150);
}
