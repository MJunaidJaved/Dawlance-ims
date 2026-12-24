import { useState, useEffect, useRef } from 'react';
import Receipt, { COPY_TYPES, type ReceiptData, type CopyType } from './Receipt.js';

const COPY_TABS: { value: string; label: string }[] = [
  { value: 'all', label: 'Both Copies' },
  { value: 'customer', label: 'Customer' },
  { value: 'shop', label: 'Shop' },
];

function estimateHeightMm(copyCount: number, itemCount: number): number {
  const HEADER_FOOTER_MM = 65;
  const PER_ITEM_MM = 7;
  const perCopy = HEADER_FOOTER_MM + Math.max(1, itemCount) * PER_ITEM_MM;
  return Math.max(60, Math.ceil(perCopy * Math.max(1, copyCount)));
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

function writePageSize(pageMm: number, heightMm: number): void {
  let tag = document.getElementById('receipt-page-size') as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'receipt-page-size';
    document.head.appendChild(tag);
  }
  tag.textContent = `@media print { @page { size: ${pageMm}mm ${heightMm}mm; margin: 0; } }`;
}

async function sizePageToReceipt(copyCount: number, itemCount: number): Promise<void> {
  const roll = { pageMm: 80, contentMm: 72 };

  document.documentElement.style.setProperty('--receipt-width', `${roll.contentMm}mm`);
  await nextPaint();

  if (document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => setTimeout(resolve, 400)),
      ]);
    } catch { /* best effort */ }
  }

  try {
    const area = document.getElementById('printable-area');
    const copies = document.querySelectorAll('#printable-area .receipt-copy');

    if (!area || !copies.length) {
      writePageSize(roll.pageMm, estimateHeightMm(copyCount, itemCount));
      return;
    }

    area.classList.add('measuring-print');
    const heightPx = Math.max(...Array.from(copies, (c) => (c as HTMLElement).offsetHeight));
    area.classList.remove('measuring-print');

    if (!heightPx) {
      writePageSize(roll.pageMm, estimateHeightMm(copyCount, itemCount));
      return;
    }

    const heightMm = Math.ceil((heightPx * 25.4) / 96) + 5;
    writePageSize(roll.pageMm, heightMm);
  } catch {
    writePageSize(roll.pageMm, estimateHeightMm(copyCount, itemCount));
  }
}

interface Props {
  open: boolean;
  onClose: () => void;
  data: ReceiptData | null;
  autoPrint?: boolean;
}

export default function ReceiptModal({ open, onClose, data, autoPrint = false }: Props) {
  const [selection, setSelection] = useState('all');
  const printedFor = useRef<string | null>(null);

  const tryEscPos = async (copyTypes: CopyType[]): Promise<boolean> => {
    if (typeof window === 'undefined') return false;
    const api = (window as any).electronAPI;
    if (!api?.printEscPos || !api?.listPrinters || !data) return false;

    try {
      const printers: string[] = await api.listPrinters();
      if (!printers.length) return false;
      const result = await api.printEscPos({ data, copyTypes, printerName: printers[0] });
      return result?.success === true;
    } catch {
      return false;
    }
  };

  const handlePrint = async () => {
    if (!data) return;
    const copies: CopyType[] = selection === 'all' ? [...COPY_TYPES] : [selection as CopyType];

    const printed = await tryEscPos(copies);
    if (printed) return;

    await sizePageToReceipt(copies.length, data.items.length);
    window.print();
  };

  useEffect(() => {
    if (!open || !data) {
      printedFor.current = null;
      return;
    }
    if (!autoPrint) return;

    const key = data.saleNo;
    if (printedFor.current === key) return;
    printedFor.current = key;

    let cancelled = false;
    const copies: CopyType[] = selection === 'all' ? [...COPY_TYPES] : [selection as CopyType];
    tryEscPos(copies).then((printed) => {
      if (cancelled || printed) return;
      sizePageToReceipt(copies.length, data.items.length).then(() => {
        if (!cancelled) window.print();
      });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data, autoPrint]);

  if (!open || !data) return null;

  const copiesToPrint: CopyType[] = selection === 'all' ? [...COPY_TYPES] : [selection as CopyType];

  const printLabel = selection === 'all'
    ? 'Print Both Copies'
    : `Print ${COPY_TABS.find(t => t.value === selection)?.label} Copy`;

  return (
    <div
      className="print-root"
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(17,17,17,0.6)',
        backdropFilter: 'blur(4px)',
        zIndex: 50,
        overflowY: 'auto',
        padding: '24px 16px',
      }}
      onClick={onClose}
    >
      <div
        className="print-root"
        onClick={e => e.stopPropagation()}
        style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          width: '100%', maxWidth: 400, margin: '0 auto',
        }}
      >
        {/* Close button */}
        <div className="no-print" style={{ width: '100%', display: 'flex', justifyContent: 'flex-end', marginBottom: 16, paddingRight: 16 }}>
          <button
            onClick={onClose}
            style={{
              width: 36, height: 36, borderRadius: 18,
              background: '#FFFFFF', color: '#111827',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: 'none', cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(17,17,17,0.12)',
              fontSize: 20, lineHeight: 1,
            }}
          >
            &times;
          </button>
        </div>

        {/* Change to hand back, shown big the moment the sale completes (screen only, never printed) */}
        {data && data.changeDue != null && data.changeDue > 0 && (
          <div
            className="no-print"
            role="alert"
            style={{
              width: '100%', marginBottom: 16, padding: '14px 18px', borderRadius: 12, textAlign: 'center',
              background: '#FFF3E0', border: '2px solid #F57C00', color: '#7A3E00',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 600 }}>GIVE CHANGE TO CUSTOMER</div>
            <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.2 }}>{'Rs ' + Math.round(data.changeDue / 100).toLocaleString('en-PK')}</div>
            <div style={{ fontSize: 12 }}>Received Rs {Math.round((data.amountTendered ?? 0) / 100).toLocaleString('en-PK')}</div>
          </div>
        )}

        {/* Copy selector tabs */}
        <div
          className="no-print"
          style={{
            display: 'flex', gap: 6, marginBottom: 16,
            background: '#FFFFFF', padding: 6, borderRadius: 12,
            boxShadow: '0 4px 12px rgba(17,17,17,0.10)',
          }}
        >
          {COPY_TABS.map(tab => {
            const active = selection === tab.value;
            return (
              <button
                key={tab.value}
                onClick={() => setSelection(tab.value)}
                style={{
                  padding: '8px 14px', borderRadius: 8,
                  fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  fontFamily: 'Inter, sans-serif',
                  background: active ? '#111111' : 'transparent',
                  color: active ? '#FFFFFF' : '#6B6B63',
                  border: 'none',
                  transition: 'all 140ms',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Printable area */}
        <div
          id="printable-area"
          style={{ marginBottom: 24, display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          {copiesToPrint.map(copyType => (
            <Receipt key={copyType} data={data} copyType={copyType} />
          ))}
        </div>

        {/* Print button */}
        <button
          onClick={handlePrint}
          className="no-print"
          style={{
            height: 48, padding: '0 32px', borderRadius: 24,
            background: '#1B3A5C',
            boxShadow: '0 4px 20px rgba(27,58,92,0.35)',
            color: '#FFFFFF', fontSize: 16, fontWeight: 700,
            border: 'none', cursor: 'pointer',
            fontFamily: 'Inter, sans-serif',
            marginBottom: 24,
            display: 'flex', alignItems: 'center', gap: 8,
          }}
        >
          &#x1F5A8; {printLabel}
        </button>
      </div>
    </div>
  );
}
