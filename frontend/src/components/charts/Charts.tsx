import { useMemo, useState, type ReactNode } from 'react';
import { type HeatCell, formatBps, formatHour } from '@dawlance/shared';
import styles from './charts.module.css';

/** Categorical slots 1..6 from the validated reference palette (fixed order, never cycled). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#6a4ce2'];
export const INK = '#1B3A5C';

export interface Point { readonly label: string; readonly value: number; readonly sub?: string }

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

function Empty({ children }: { children?: ReactNode }) {
  return <div className={styles.empty}>{children ?? 'No data for this period'}</div>;
}

/** Period-over-period change badge. `bps` is basis points, null when there was no prior value. */
export function Delta({ bps, invert = false }: { bps: number | null; invert?: boolean }) {
  if (bps === null) return <span className={`${styles.delta} ${styles.flat}`}>no prior data</span>;
  if (bps === 0) return <span className={`${styles.delta} ${styles.flat}`}>no change</span>;
  const good = invert ? bps < 0 : bps > 0;
  return (
    <span className={`${styles.delta} ${good ? styles.up : styles.down}`}>
      {bps > 0 ? '▲' : '▼'} {formatBps(Math.abs(bps))} vs previous
    </span>
  );
}

/** Line + area over time with crosshair tooltip. */
export function TrendChart({ data, formatValue, formatAxis, height = 200 }: {
  data: readonly Point[]; formatValue: (v: number) => string; formatAxis?: (v: number) => string; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, padL = 52, padR = 12, padT = 12, padB = 24;
  const max = useMemo(() => niceMax(Math.max(0, ...data.map(d => d.value))), [data]);
  if (data.length === 0 || data.every(d => d.value === 0)) return <Empty />;
  const iw = W - padL - padR, ih = height - padT - padB;
  const x = (i: number) => padL + (data.length === 1 ? iw / 2 : (i * iw) / (data.length - 1));
  const y = (v: number) => padT + ih - (v / max) * ih;
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1).toFixed(1)},${padT + ih} L${x(0).toFixed(1)},${padT + ih} Z`;
  const ticks = [0, 0.5, 1].map(t => t * max);
  const labelEvery = Math.max(1, Math.ceil(data.length / 7));
  const fmtAxis = formatAxis ?? formatValue;
  const hd = hover !== null ? data[hover] : undefined;

  return (
    <div className={styles.chart}>
      <svg className={styles.svg} viewBox={`0 0 ${W} ${height}`} role="img"
        onMouseLeave={() => setHover(null)}
        onMouseMove={e => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - padL) / iw) * (data.length - 1));
          setHover(Math.max(0, Math.min(data.length - 1, Number.isFinite(i) ? i : 0)));
        }}>
        {ticks.map(t => (
          <g key={t}>
            <line className={styles.grid} x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} />
            <text className={styles.axis} x={padL - 6} y={y(t) + 3} textAnchor="end">{fmtAxis(t)}</text>
          </g>
        ))}
        <path d={area} fill={SERIES[0]} opacity={0.12} />
        <path d={line} fill="none" stroke={SERIES[0]} strokeWidth={2} strokeLinejoin="round" />
        {data.map((d, i) => (i % labelEvery === 0 || i === data.length - 1) && (
          <text key={d.label + i} className={styles.axis} x={x(i)} y={height - 6} textAnchor="middle">{d.label}</text>
        ))}
        {hover !== null && hd && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ih} stroke="var(--color-gray-400)" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(hd.value)} r={4} fill={SERIES[0]} stroke="#fff" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hd && hover !== null && (
        <div className={styles.tip} style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(hd.value) / height) * 100}%` }}>
          <div>{formatValue(hd.value)}</div><div className={styles.tipSub}>{hd.sub ?? hd.label}</div>
        </div>
      )}
    </div>
  );
}

/** Vertical columns (e.g. busiest hours). Highest column uses the accent colour. */
export function ColumnChart({ data, formatValue, height = 180 }: {
  data: readonly Point[]; formatValue: (v: number) => string; height?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, padL = 30, padR = 8, padT = 10, padB = 24;
  const rawMax = Math.max(0, ...data.map(d => d.value));
  if (data.length === 0 || rawMax === 0) return <Empty />;
  const max = niceMax(rawMax);
  const iw = W - padL - padR, ih = height - padT - padB;
  const slot = iw / data.length, bw = Math.max(3, slot - 3);
  const peak = data.reduce((b, d, i) => (d.value > (data[b]?.value ?? 0) ? i : b), 0);
  const hd = hover !== null ? data[hover] : undefined;
  return (
    <div className={styles.chart}>
      <svg className={styles.svg} viewBox={`0 0 ${W} ${height}`} role="img" onMouseLeave={() => setHover(null)}>
        {[0, 0.5, 1].map(t => (
          <g key={t}>
            <line className={styles.grid} x1={padL} x2={W - padR} y1={padT + ih - t * ih} y2={padT + ih - t * ih} />
            <text className={styles.axis} x={padL - 5} y={padT + ih - t * ih + 3} textAnchor="end">{Math.round(t * max)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const h = (d.value / max) * ih;
          const cx = padL + i * slot + slot / 2;
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)}>
              <rect x={padL + i * slot} y={padT} width={slot} height={ih} fill="transparent" />
              <rect x={cx - bw / 2} y={padT + ih - h} width={bw} height={h} rx={2}
                fill={i === peak ? SERIES[1] : SERIES[0]} opacity={hover === null || hover === i ? 1 : 0.5} />
              {(i % 3 === 0) && <text className={styles.axis} x={cx} y={height - 6} textAnchor="middle">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      {hd && hover !== null && (
        <div className={styles.tip} style={{ left: `${((padL + hover * slot + slot / 2) / W) * 100}%`, top: '10%' }}>
          <div>{formatValue(hd.value)}</div><div className={styles.tipSub}>{hd.sub ?? hd.label}</div>
        </div>
      )}
    </div>
  );
}

/** Horizontal ranked bars with value on the right. */
export function BarList({ rows, formatValue, color = SERIES[0] }: {
  rows: readonly Point[]; formatValue: (v: number) => string; color?: string;
}) {
  const max = Math.max(0, ...rows.map(r => r.value));
  if (rows.length === 0 || max === 0) return <Empty />;
  return (
    <div>
      {rows.map(r => (
        <div key={r.label} className={styles.barRow} title={r.sub ? `${r.label} — ${r.sub}` : r.label}>
          <div className={styles.barLabel}>{r.label}{r.sub && <div className={styles.barSub}>{r.sub}</div>}</div>
          <div className={styles.barTrack}><div className={styles.barFill} style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: color }} /></div>
          <div className={styles.barVal}>{formatValue(r.value)}</div>
        </div>
      ))}
    </div>
  );
}

/** Donut with legend listing value and share. Max 6 slices; the rest fold into "Other". */
export function Donut({ slices, formatValue, centerLabel }: {
  slices: readonly Point[]; formatValue: (v: number) => string; centerLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const positive = slices.filter(s => s.value > 0);
  const total = positive.reduce((s, p) => s + p.value, 0);
  if (total === 0) return <Empty />;
  const top = positive.slice(0, 5);
  const restVal = positive.slice(5).reduce((s, p) => s + p.value, 0);
  const shown: Point[] = restVal > 0 ? [...top, { label: 'Other', value: restVal }] : top;
  const R = 56, r = 36, C = 70;
  let acc = 0;
  const arcs = shown.map((s, i) => {
    const a0 = (acc / total) * Math.PI * 2 - Math.PI / 2;
    acc += s.value;
    const a1 = (acc / total) * Math.PI * 2 - Math.PI / 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const full = shown.length === 1;
    const p = (rad: number, a: number) => `${(C + rad * Math.cos(a)).toFixed(2)},${(C + rad * Math.sin(a)).toFixed(2)}`;
    const d = full
      ? `M${C},${C - R} A${R},${R} 0 1 1 ${C - 0.01},${C - R} L${C - 0.01},${C - r} A${r},${r} 0 1 0 ${C},${C - r} Z`
      : `M${p(R, a0)} A${R},${R} 0 ${large} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${large} 0 ${p(r, a0)} Z`;
    return { d, color: SERIES[i % SERIES.length]!, s, i };
  });
  return (
    <div className={styles.donutWrap}>
      <svg viewBox="0 0 140 140" width={140} height={140} role="img" onMouseLeave={() => setHover(null)}>
        {arcs.map(a => (
          <path key={a.s.label} d={a.d} fill={a.color} stroke="#fff" strokeWidth={2}
            opacity={hover === null || hover === a.i ? 1 : 0.5} onMouseEnter={() => setHover(a.i)} />
        ))}
        {centerLabel && <text x={C} y={C + 4} textAnchor="middle" style={{ fontSize: 11, fill: 'var(--color-gray-600)' }}>{centerLabel}</text>}
      </svg>
      <div className={styles.legend}>
        {arcs.map(a => (
          <div key={a.s.label} className={styles.legendRow} onMouseEnter={() => setHover(a.i)} onMouseLeave={() => setHover(null)}>
            <span className={styles.swatch} style={{ background: a.color }} />
            <span>{a.s.label}</span>
            <span className={styles.legendVal}>{formatValue(a.s.value)}</span>
            <span className={styles.legendPct}>{formatBps(Math.round((a.s.value * 10000) / total))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Weekday x hour heatmap of sale counts, single hue light→dark. */
export function Heatmap({ cells }: { cells: readonly HeatCell[] }) {
  const max = Math.max(0, ...cells.map(c => c.sales));
  if (max === 0) return <Empty />;
  const by = new Map(cells.map(c => [c.weekday * 24 + c.hour, c]));
  const shade = (n: number): string => {
    if (n === 0) return 'var(--color-gray-100)';
    const t = n / max;
    const a = t < 0.25 ? 0.25 : t < 0.5 ? 0.45 : t < 0.75 ? 0.7 : 1;
    return `rgba(27, 58, 92, ${a})`;
  };
  return (
    <div className={styles.heatScroll}>
      <div className={styles.heat}>
        <span />
        {Array.from({ length: 24 }, (_, h) => <span key={h} className={styles.heatHead}>{h % 3 === 0 ? h : ''}</span>)}
        {DAYS.map((d, wd) => (
          <FragmentRow key={d} day={d}>
            {Array.from({ length: 24 }, (_, h) => {
              const c = by.get(wd * 24 + h);
              const n = c?.sales ?? 0;
              return <span key={h} className={styles.heatCell} style={{ background: shade(n) }}
                title={`${d} ${formatHour(h)} — ${n} sale${n === 1 ? '' : 's'}`} />;
            })}
          </FragmentRow>
        ))}
      </div>
    </div>
  );
}

function FragmentRow({ day, children }: { day: string; children: ReactNode }) {
  return <><span className={styles.heatDay}>{day}</span>{children}</>;
}
