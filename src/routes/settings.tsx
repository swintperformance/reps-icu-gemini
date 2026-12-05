import { createFileRoute } from '@tanstack/react-router';
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';
export const Route = createFileRoute('/settings')({ head: () => pageHead('Workspace settings', 'Manage your reps.icu workspace and connection.'), component: () => <TrainingApp page="Settings" /> });