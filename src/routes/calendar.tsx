import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/calendar')({ head: () => pageHead('Training calendar', 'Assign personalized programs and manage athlete scheduled workouts.'), component: () => <TrainingApp page="Calendar" /> });