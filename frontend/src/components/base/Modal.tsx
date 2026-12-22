import type { ReactNode } from 'react';
import styles from './Modal.module.css';

type ModalSize = 'sm' | 'default' | 'lg' | 'xl';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
}

export function Modal({ open, onClose, title, children, footer, size = 'default' }: ModalProps) {
  if (!open) return null;

  return (
    <div className={styles.overlay}>
      <div
        className={`${styles.modal} ${size !== 'default' ? styles[size] : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className={styles.header}>
          <span className={styles.title}>{title}</span>
          <button className={styles.close} onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>
  );
}
