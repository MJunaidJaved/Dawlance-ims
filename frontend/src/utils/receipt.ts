interface ReceiptItem {
  product_name: string;
  model_code: string;
  quantity: number;
  unit_sale_price: number;
  line_total?: number;
  serial_no?: string;
}

interface ReceiptData {
  saleNo: string;
  saleDate?: string;
  customerName?: string;
  customerPhone?: string;
  saleType?: string;
  items: ReceiptItem[];
  totalPayable: number;
  amountPaid?: number;
  balance?: number;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatRs(paisa: number): string {
  return 'Rs ' + Math.round(paisa / 100).toLocaleString('en-PK');
}

function formatDate(iso?: string): string {
  if (!iso) {
    const d = new Date();
    return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  const d = new Date(iso);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

export function buildReceiptHtml(data: ReceiptData): string {
  const itemRows = data.items.map(i => {
    const total = i.line_total ?? i.unit_sale_price * i.quantity;
    return `
      <tr>
        <td style="padding:2px 0;vertical-align:top">${escapeHtml(i.product_name)}${i.serial_no ? `<br><span style="font-size:9px;color:#666">S/N: ${escapeHtml(i.serial_no)}</span>` : ''}</td>
        <td style="padding:2px 4px;text-align:center">${i.quantity}</td>
        <td style="padding:2px 0;text-align:right;white-space:nowrap">${formatRs(total)}</td>
      </tr>`;
  }).join('');

  const saleTypeLabel = data.saleType === 'credit' ? 'Credit / Udhaar'
    : data.saleType === 'installment' ? 'Installment / Qist'
    : 'Cash';

  let paymentSection = '';
  if (data.amountPaid != null && data.amountPaid > 0) {
    paymentSection += `<div style="display:flex;justify-content:space-between"><span>Paid</span><span>${formatRs(data.amountPaid)}</span></div>`;
  }
  if (data.balance != null && data.balance > 0) {
    paymentSection += `<div style="display:flex;justify-content:space-between;font-weight:700;color:#c00"><span>Balance Due</span><span>${formatRs(data.balance)}</span></div>`;
  }

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Receipt ${data.saleNo}</title>
<style>
@page { size: 80mm auto; margin: 2mm 4mm; }
@media print { body { margin: 0; } }
* { box-sizing: border-box; }
body {
  font-family: 'Courier New', Courier, monospace;
  font-size: 11px;
  line-height: 1.4;
  width: 72mm;
  max-width: 100%;
  margin: 0 auto;
  padding: 4px;
  color: #000;
}
.center { text-align: center; }
.divider { border: none; border-top: 1px dashed #000; margin: 4px 0; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 10px; border-bottom: 1px solid #000; padding: 2px 0; }
.total-row { font-weight: 700; font-size: 13px; }
.footer { font-size: 9px; text-align: center; margin-top: 6px; color: #444; }
</style></head><body>

<div class="center" style="font-size:14px;font-weight:700">DAWLANCE FRANCHISE</div>
<div class="center" style="font-size:9px;margin-bottom:2px">Inventory Management System</div>
<hr class="divider"/>

<div style="display:flex;justify-content:space-between"><span>Sale No:</span><span style="font-weight:700">${escapeHtml(data.saleNo)}</span></div>
<div style="display:flex;justify-content:space-between"><span>Date:</span><span>${escapeHtml(formatDate(data.saleDate))}</span></div>
<div style="display:flex;justify-content:space-between"><span>Type:</span><span>${escapeHtml(saleTypeLabel)}</span></div>
${data.customerName ? `<div style="display:flex;justify-content:space-between"><span>Customer:</span><span>${escapeHtml(data.customerName)}</span></div>` : '<div>Walk-in Customer</div>'}
${data.customerPhone ? `<div style="display:flex;justify-content:space-between"><span>Phone:</span><span>${escapeHtml(data.customerPhone)}</span></div>` : ''}
<hr class="divider"/>

<table>
  <thead><tr><th>Item</th><th style="text-align:center;width:30px">Qty</th><th style="text-align:right">Amount</th></tr></thead>
  <tbody>${itemRows}</tbody>
</table>
<hr class="divider"/>

<div class="total-row" style="display:flex;justify-content:space-between">
  <span>Total</span><span>${formatRs(data.totalPayable)}</span>
</div>
${paymentSection ? `<hr class="divider"/>${paymentSection}` : ''}
<hr class="divider"/>

<div class="footer">Thank you for your purchase!<br/>Exchange within 7 days with receipt.</div>
</body></html>`;
}

export function printReceipt(data: ReceiptData): void {
  const html = buildReceiptHtml(data);

  if (window.electronAPI?.printReceipt) {
    window.electronAPI.printReceipt(html).catch(() => {});
    return;
  }

  const w = window.open('', '_blank', 'width=320,height=600');
  if (w) {
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
  }
}
