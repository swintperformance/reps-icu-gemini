import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/athletes')({ head: () => pageHead('Your athletes', 'Manage athlete birthdays, bodyweights, and exercise one-rep maxes.'), component: () => <TrainingApp page="Athletes" /> });