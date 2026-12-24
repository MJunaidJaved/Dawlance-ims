const ESC = 0x1b;
const GS = 0x1d;

const CMD = {
  INIT: Buffer.from([ESC, 0x40]),
  ALIGN_LEFT: Buffer.from([ESC, 0x61, 0]),
  ALIGN_CENTER: Buffer.from([ESC, 0x61, 1]),
  BOLD_ON: Buffer.from([ESC, 0x45, 1]),
  BOLD_OFF: Buffer.from([ESC, 0x45, 0]),
  DOUBLE_ON: Buffer.from([GS, 0x21, 0x11]),
  DOUBLE_OFF: Buffer.from([GS, 0x21, 0x00]),
  FEED: (n: number) => Buffer.from([ESC, 0x64, n]),
  CUT: Buffer.from([GS, 0x56, 0x01]),
};

function charsPerLine(paperWidthMm: number): number {
  return paperWidthMm === 58 ? 32 : 42;
}

const ASCII_MAP: Record<string, string> = {
  '\u00B7': '-', '\u2022': '-', '\u2013': '-', '\u2014': '-',
  '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"',
  '\u2026': '...',
};

function toAscii(text: string): string {
  let out = '';
  for (const ch of String(text)) {
    if (ASCII_MAP[ch]) { out += ASCII_MAP[ch]; continue; }
    const code = ch.codePointAt(0)!;
    out += (code >= 0x20 && code <= 0x7e) ? ch : '?';
  }
  return out;
}

function line(text = ''): Buffer {
  return Buffer.concat([Buffer.from(toAscii(text), 'ascii'), Buffer.from('\n')]);
}

function divider(width: number, dashed = true): Buffer {
  return line((dashed ? '-' : '=').repeat(width));
}

function fit(text: string | null | undefined, len: number): string {
  const s = toAscii(text == null ? '' : text);
  return s.length > len ? s.slice(0, Math.max(0, len - 1)) + '.' : s.padEnd(len, ' ');
}

function fitRight(text: string | null | undefined, len: number): string {
  const s = toAscii(text == null ? '' : text);
  return s.length > len ? s.slice(0, Math.max(0, len - 1)) + '.' : s.padStart(len, ' ');
}

function itemLines(name: string, qty: string, amount: string, width: number): Buffer {
  const qtyW = 6;
  const amtW = 10;
  const nameW = width - qtyW - amtW;
  const qtyS = fit(qty, qtyW);
  const amtS = fitRight(amount, amtW);

  if (name.length <= nameW) {
    return line(fit(name, nameW) + qtyS + amtS);
  }

  const words = name.split(' ');
  const rows: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > nameW) { rows.push(cur); cur = w; } else { cur = next; }
  }
  if (cur) rows.push(cur);

  const out: Buffer[] = [];
  rows.forEach((row, i) => {
    if (i < rows.length - 1) {
      out.push(line(row));
    } else {
      out.push(line(fit(row, nameW) + qtyS + amtS));
    }
  });
  return Buffer.concat(out);
}

function totalsLine(label: string, value: string, width: number): Buffer {
  const valueW = 12;
  return line(fit(label, width - valueW) + fitRight(value, valueW));
}

function formatRs(paisa: number): string {
  return 'Rs ' + Math.round(paisa / 100).toLocaleString('en-PK');
}

function formatDate(iso?: string): string {
  if (!iso) {
    const d = new Date();
    return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
  }
  const d = new Date(iso);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function formatTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

interface ReceiptItem {
  product_name: string;
  model_code?: string;
  quantity: number;
  unit_sale_price: number;
  line_total?: number;
  serial_no?: string;
}

interface ReceiptData {
  saleNo: string;
  saleDate?: string;
  saleType?: string;
  customerName?: string;
  customerPhone?: string;
  items: ReceiptItem[];
  totalPayable: number;
  amountPaid?: number;
  balance?: number;
  cashierName?: string;
  paymentMethod?: string;
}

const COPY_LABELS: Record<string, string> = {
  customer: 'CUSTOMER COPY',
  shop: 'SHOP COPY',
};

function buildCopyBuffer(data: ReceiptData, copyType: string, paperWidthMm: number): Buffer {
  const width = charsPerLine(paperWidthMm);
  const parts: Buffer[] = [CMD.INIT];

  if (COPY_LABELS[copyType]) {
    parts.push(CMD.ALIGN_CENTER, CMD.BOLD_ON, line(COPY_LABELS[copyType]), CMD.BOLD_OFF, line(''));
  }

  parts.push(CMD.ALIGN_CENTER, CMD.DOUBLE_ON, line('DAWLANCE FRANCHISE'), CMD.DOUBLE_OFF);
  parts.push(line('Inventory Management System'));
  parts.push(CMD.ALIGN_LEFT, divider(width, false));

  const saleTypeLabel = data.saleType === 'credit' ? 'Credit / Udhaar'
    : data.saleType === 'installment' ? 'Installment / Qist'
    : data.saleType === 'bank_installment' ? 'Bank Installment'
    : 'Cash';

  parts.push(line(`Sale No: ${data.saleNo}`));
  parts.push(line(`Date: ${formatDate(data.saleDate)}`));
  parts.push(line(`Time: ${formatTime()}`));
  parts.push(line(`Type: ${saleTypeLabel}`));
  if (data.cashierName) parts.push(line(`Cashier: ${data.cashierName}`));
  if (data.paymentMethod) parts.push(line(`Payment: ${data.paymentMethod}`));

  if (data.customerName) {
    parts.push(divider(width), CMD.BOLD_ON, line('CUSTOMER'), CMD.BOLD_OFF);
    parts.push(line(data.customerName));
    if (data.customerPhone) parts.push(line(data.customerPhone));
  }

  parts.push(divider(width), CMD.BOLD_ON, line('ITEM'), CMD.BOLD_OFF);
  for (const item of data.items) {
    const total = item.line_total ?? item.unit_sale_price * item.quantity;
    const name = item.model_code ? `${item.product_name} (${item.model_code})` : item.product_name;
    parts.push(itemLines(name, `x${item.quantity}`, formatRs(total), width));
    if (item.serial_no) parts.push(line(`  S/N: ${item.serial_no}`));
  }

  parts.push(divider(width));
  parts.push(totalsLine('Subtotal', formatRs(data.totalPayable), width));
  parts.push(divider(width, false), CMD.BOLD_ON, CMD.DOUBLE_ON);
  parts.push(totalsLine('TOTAL', formatRs(data.totalPayable), Math.ceil(width / 2)));
  parts.push(CMD.DOUBLE_OFF, CMD.BOLD_OFF, divider(width, false));

  if (data.amountPaid != null && data.amountPaid > 0) {
    parts.push(totalsLine('Paid', formatRs(data.amountPaid), width));
    if (data.balance != null && data.balance > 0) {
      parts.push(CMD.BOLD_ON, totalsLine('Balance Due', formatRs(data.balance), width), CMD.BOLD_OFF);
    }
    parts.push(divider(width));
  }

  parts.push(CMD.ALIGN_CENTER, CMD.BOLD_ON);
  parts.push(line('Thank you for your purchase!'));
  parts.push(CMD.BOLD_OFF);
  parts.push(line('Exchange within 7 days with receipt.'));

  parts.push(CMD.FEED(4), CMD.CUT);
  return Buffer.concat(parts);
}

export function buildReceiptBuffer(data: ReceiptData, copyTypes: string[], paperWidthMm = 80): Buffer {
  return Buffer.concat(copyTypes.map((ct) => buildCopyBuffer(data, ct, paperWidthMm)));
}
