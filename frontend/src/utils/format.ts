const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatMoney(paisa: number): string {
  if (paisa === 0) return 'Rs. 0';

  const negative = paisa < 0;
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100);
  const paisaRemainder = abs % 100;

  const rupeeStr = rupees.toString();
  let formatted: string;
  if (rupeeStr.length <= 3) {
    formatted = rupeeStr;
  } else {
    const last3 = rupeeStr.slice(-3);
    let rest = rupeeStr.slice(0, -3);
    const groups: string[] = [];
    while (rest.length > 2) {
      groups.unshift(rest.slice(-2));
      rest = rest.slice(0, -2);
    }
    if (rest.length > 0) groups.unshift(rest);
    formatted = groups.join(',') + ',' + last3;
  }

  const sign = negative ? '-' : '';

  if (paisaRemainder === 0) {
    return `Rs. ${sign}${formatted}`;
  }

  const paisaStr = paisaRemainder.toString().padStart(2, '0');
  return `Rs. ${sign}${formatted}.${paisaStr}`;
}

export function formatDate(isoString: string): string {
  const datePart = isoString.slice(0, 10);
  const [y, m, d] = datePart.split('-');
  const month = MONTHS[parseInt(m!, 10) - 1];
  return `${parseInt(d!, 10)} ${month} ${y}`;
}

export function formatDateTime(isoString: string): string {
  const datePart = formatDate(isoString);
  const timePart = isoString.includes('T') ? isoString.slice(11, 16) : null;
  if (!timePart) return datePart;

  const [hStr, mStr] = timePart.split(':');
  let h = parseInt(hStr!, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  if (h > 12) h -= 12;
  if (h === 0) h = 12;
  return `${datePart}, ${h}:${mStr} ${ampm}`;
}

export function formatCNIC(cnic: string, masked = false): string {
  const digits = cnic.replace(/\D/g, '');
  if (digits.length !== 13) return cnic;
  if (masked) {
    return `*****-${digits.slice(5, 12)}-*`;
  }
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return phone;
}

/** Compact paisa for chart axes: 1,250,000 paisa -> "Rs 12.5K"; lakh/crore aware. Integer maths only. */
export function formatCompactMoney(paisa: number): string {
  const neg = paisa < 0;
  const rupees = Math.floor(Math.abs(paisa) / 100);
  const one = (n: number, unit: number, suffix: string): string => {
    const whole = Math.floor(n / unit);
    const dec = Math.floor(((n % unit) * 10) / unit);
    return `${whole}${dec ? `.${dec}` : ''}${suffix}`;
  };
  let s: string;
  if (rupees >= 10_000_000) s = one(rupees, 10_000_000, ' Cr');
  else if (rupees >= 100_000) s = one(rupees, 100_000, ' L');
  else if (rupees >= 1_000) s = one(rupees, 1_000, 'K');
  else s = String(rupees);
  return `${neg ? '-' : ''}Rs ${s}`;
}

/** Local calendar date (YYYY-MM-DD) in the browser's timezone, not UTC. */
export function localToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function formatShortDate(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-');
  return `${parseInt(d!, 10)} ${MONTHS[parseInt(m!, 10) - 1]}`;
}

/** Trigger a browser download of text content (CSV exports). */
export function downloadText(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
