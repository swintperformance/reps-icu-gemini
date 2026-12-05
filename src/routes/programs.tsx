import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/programs')({ head: () => pageHead('Program library', 'Build multi-week strength programs and assign them to athletes.'), component: () => <TrainingApp page="Programs" /> });