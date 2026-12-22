import { useToast } from '@/hooks/useToast.js';
import styles from './ToastContainer.module.css';

export function ToastContainer() {
  const { toasts, removeToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div className={styles.container}>
      {toasts.map((t) => (
        <div key={t.id} className={`${styles.toast} ${styles[t.type]}`}>
          <span>{t.message}</span>
          <button className={styles.close} onClick={() => removeToast(t.id)}>
            &times;
          </button>
        </div>
      ))}
    </div>
  );
}
