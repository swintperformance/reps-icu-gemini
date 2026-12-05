import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/workouts')({ head: () => pageHead('Workout library', 'Build structured training sessions with exercises, sets, and effort targets.'), component: () => <TrainingApp page="Workouts" /> });