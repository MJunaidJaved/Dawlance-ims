import { useLocation } from 'react-router-dom';
import { FormLayout } from '@/components/shell/PageLayout.js';

export function PlaceholderPage() {
  const { pathname } = useLocation();
  const name = pathname.slice(1).replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) || 'Page';

  return (
    <FormLayout>
      <div style={{ padding: '20px', color: 'var(--color-gray-500)', fontSize: '12px' }}>
        <strong style={{ color: 'var(--color-black)' }}>{name}</strong> — this page is under construction.
      </div>
    </FormLayout>
  );
}
