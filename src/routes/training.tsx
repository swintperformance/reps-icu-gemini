import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/training')({
  head: () =>
    pageHead(
      'Training Dashboard',
      'Live weight-room runner supporting 1 to 4 athletes side-by-side.',
    ),
  component: () => <TrainingApp page="Training" />,
});
