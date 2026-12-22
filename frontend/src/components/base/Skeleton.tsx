import styles from './Skeleton.module.css';

export function SkeletonRows({ rows = 10, cols = 5 }: { rows?: number; cols?: number }) {
  const widths = ['30%', '20%', '25%', '15%', '20%', '30%', '18%', '22%'];
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className={styles.row}>
          {Array.from({ length: cols }).map((_, c) => (
            <div key={c} className={styles.cell} style={{ flex: 1, maxWidth: widths[(r + c) % widths.length] }} />
          ))}
        </div>
      ))}
    </>
  );
}
