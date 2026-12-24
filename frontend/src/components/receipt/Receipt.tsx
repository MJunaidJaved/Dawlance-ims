interface ReceiptItem {
  product_name: string;
  model_code?: string;
  quantity: number;
  unit_sale_price: number;
  line_total?: number;
  serial_no?: string;
}

export interface ReceiptData {
  saleNo: string;
  saleDate?: string;
  saleType?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  items: ReceiptItem[];
  totalPayable: number;
  amountPaid?: number;
  balance?: number;
  cashierName?: string;
  paymentMethod?: string;
  /** Cash handed over and change returned (paisa), for cash sales. */
  amountTendered?: number;
  changeDue?: number;
  planInfo?: string;
}

export const COPY_TYPES = ['customer', 'shop'] as const;
export type CopyType = (typeof COPY_TYPES)[number];

const COPY_LABELS: Record<string, string> = {
  customer: 'Customer Copy',
  shop: 'Shop Copy',
};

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

function formatTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const s = {
  copy: {
    width: 340,
    background: '#FFFFFF',
    borderRadius: 10,
    boxShadow: '0 4px 20px rgba(0,0,0,0.10)',
    border: '1px solid #DDDDDD',
    display: 'flex' as const,
    flexDirection: 'column' as const,
    fontFamily: "'Courier New', Courier, monospace",
    margin: '0 auto',
    overflow: 'hidden' as const,
    color: '#111111',
  },
  banner: {
    textAlign: 'center' as const,
    padding: '12px 0 0',
    fontSize: 12.5,
    fontWeight: 800,
    letterSpacing: 2,
    color: '#111111',
  },
  header: { padding: '18px 20px 14px', textAlign: 'center' as const },
  shopName: { fontWeight: 800, fontSize: 20, color: '#111111', letterSpacing: 0.2 },
  tagline: { fontSize: 12, color: '#444444', marginTop: 3, fontStyle: 'italic' as const },
  meta: { padding: '2px 20px 14px', display: 'flex' as const, justifyContent: 'space-between' as const, fontSize: 12, color: '#333333' },
  metaCol: { display: 'flex' as const, flexDirection: 'column' as const, gap: 4 },
  divider: (dashed: boolean) => ({ borderTop: dashed ? '1.5px dashed #999999' : '1.5px solid #111111', margin: '0 20px' }),
  itemHeader: { display: 'flex' as const, fontSize: 10.5, color: '#666666', fontWeight: 700, marginBottom: 10, letterSpacing: 0.4 },
  itemRow: { display: 'flex' as const, alignItems: 'center' as const },
  itemName: { flex: 1, fontWeight: 500, fontSize: 13, color: '#111111' },
  itemQty: { width: 50, textAlign: 'center' as const, fontSize: 13, color: '#111111' },
  itemAmt: { width: 80, textAlign: 'right' as const, fontWeight: 700, fontSize: 13, color: '#111111' },
  serialNo: { fontSize: 9, color: '#666666', marginTop: 1 },
  totalLabel: { fontWeight: 800, fontSize: 14, color: '#111111' },
  totalValue: { fontWeight: 800, fontSize: 18, color: '#111111' },
  balanceDue: { fontWeight: 700, fontSize: 14, color: '#CC0000' },
  footer: { padding: '16px 20px 20px', textAlign: 'center' as const },
  cutMargin: { height: 14 },
};

export default function Receipt({ data, copyType }: { data: ReceiptData; copyType?: CopyType }) {
  const saleTypeLabel = data.saleType === 'credit' ? 'Credit / Udhaar'
    : data.saleType === 'installment' ? 'Installment / Qist'
    : data.saleType === 'bank_installment' ? 'Bank Installment'
    : 'Cash';

  return (
    <div className="receipt-copy" style={s.copy}>
      {copyType && COPY_LABELS[copyType] && (
        <div style={s.banner}>{COPY_LABELS[copyType]}</div>
      )}

      {/* Header */}
      <div style={s.header}>
        <div style={s.shopName}>Dawlance Franchise</div>
        <div style={s.tagline}>Inventory Management System</div>
      </div>

      <div style={s.divider(false)} />

      {/* Meta */}
      <div style={s.meta}>
        <div style={s.metaCol}>
          <div>Sale No: {data.saleNo}</div>
          <div>Date: {formatDate(data.saleDate)}</div>
          <div>Time: {formatTime()}</div>
        </div>
        <div style={{ ...s.metaCol, textAlign: 'right' }}>
          <div>Type: {saleTypeLabel}</div>
          {data.cashierName && <div>Cashier: {data.cashierName}</div>}
          {data.paymentMethod && <div>Payment: {data.paymentMethod}</div>}
        </div>
      </div>

      {/* Customer info */}
      {data.customerName && (
        <>
          <div style={s.divider(true)} />
          <div style={{ padding: '12px 20px', fontSize: 12, color: '#222222' }}>
            <div style={{ fontSize: 10.5, color: '#666666', fontWeight: 700, marginBottom: 6, letterSpacing: 0.5 }}>
              Customer
            </div>
            <div style={{ fontWeight: 700, fontSize: 13 }}>{data.customerName}</div>
            {data.customerPhone && <div style={{ marginTop: 2 }}>{data.customerPhone}</div>}
            {data.customerAddress && <div style={{ marginTop: 2, lineHeight: 1.35 }}>{data.customerAddress}</div>}
          </div>
        </>
      )}

      <div style={s.divider(true)} />

      {/* Items */}
      <div style={{ padding: '14px 20px' }}>
        <div style={s.itemHeader}>
          <div style={{ flex: 1 }}>Item</div>
          <div style={{ width: 50, textAlign: 'center' }}>Qty</div>
          <div style={{ width: 80, textAlign: 'right' }}>Amount</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {data.items.map((item, idx) => {
            const total = item.line_total ?? item.unit_sale_price * item.quantity;
            return (
              <div key={idx}>
                <div style={s.itemRow}>
                  <div style={s.itemName}>
                    {item.product_name}
                    {item.model_code && <span style={{ fontSize: 10, color: '#666', marginLeft: 4 }}>({item.model_code})</span>}
                  </div>
                  <div style={s.itemQty}>x{item.quantity}</div>
                  <div style={s.itemAmt}>{formatRs(total)}</div>
                </div>
                {item.serial_no && <div style={s.serialNo}>S/N: {item.serial_no}</div>}
              </div>
            );
          })}
        </div>
      </div>

      <div style={s.divider(true)} />

      {/* Totals */}
      <div style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12.5, color: '#222222', fontWeight: 500 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Subtotal</span>
          <span>{formatRs(data.totalPayable)}</span>
        </div>
      </div>

      <div style={s.divider(false)} />
      <div style={{ padding: '12px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={s.totalLabel}>Total</span>
        <span style={s.totalValue}>{formatRs(data.totalPayable)}</span>
      </div>
      <div style={s.divider(false)} />

      {/* Cash received and change given back */}
      {(data.amountTendered != null && data.amountTendered > 0) && (
        <div style={{ padding: '8px 20px', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Cash received</span>
            <span style={{ fontWeight: 700 }}>{formatRs(data.amountTendered)}</span>
          </div>
          {data.changeDue != null && data.changeDue > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Change returned</span>
              <span style={{ fontWeight: 700 }}>{formatRs(data.changeDue)}</span>
            </div>
          )}
        </div>
      )}

      {/* Payment info */}
      {(data.amountPaid != null && data.amountPaid > 0) && (
        <div style={{ padding: '8px 20px', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Paid</span>
            <span style={{ fontWeight: 700 }}>{formatRs(data.amountPaid)}</span>
          </div>
          {data.balance != null && data.balance > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={s.balanceDue}>Balance Due</span>
              <span style={s.balanceDue}>{formatRs(data.balance)}</span>
            </div>
          )}
        </div>
      )}

      {/* Plan info */}
      {data.planInfo && (
        <div style={{ padding: '4px 20px 8px', fontSize: 11, color: '#444' }}>
          {data.planInfo}
        </div>
      )}

      {/* Footer */}
      <div style={s.divider(true)} />
      <div style={s.footer}>
        <div style={{ fontWeight: 700, fontSize: 13, color: '#111111' }}>
          Thank you for your purchase!
        </div>
        <div style={{ fontSize: 10, color: '#666', marginTop: 4 }}>
          Exchange within 7 days with receipt.
        </div>
      </div>

      <div style={s.cutMargin} />
    </div>
  );
}
