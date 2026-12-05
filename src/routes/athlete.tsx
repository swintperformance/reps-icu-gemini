import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/athlete')({ head: () => pageHead('Athlete companion', 'Track bodyweight, see your training calendar, and complete scheduled workout sets.'), component: () => <TrainingApp page="Athlete companion" /> });