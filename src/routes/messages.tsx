import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/messages')({
  validateSearch: (search: Record<string, unknown>): { athlete?: string } => ({
    ...(typeof search['athlete'] === 'string' && search['athlete'].length > 0
      ? { athlete: search['athlete'] }
      : {}),
  }),
  head: () =>
    pageHead(
      'Messaging Dashboard',
      '1-on-1 coach and athlete text messaging with real-time updates.',
    ),
  component: () => <TrainingApp page="Messages" />,
});
