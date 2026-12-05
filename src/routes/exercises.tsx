import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/exercises')({ head: () => pageHead('Exercise library', 'Manage canonical movements, training tiers, effort defaults, and plyometric ratings.'), component: () => <TrainingApp page="Exercises" /> });