import { useEffect, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Play, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { SessionBlocks } from '@/components/session-blocks';
import { estimateWorkoutSeconds, formatProjectedDuration, sessionClock, sessionSteps } from '@/lib/session-timer';
import { mesocycleProgressionCards } from '@/lib/workout-zoom';
import type { Athlete, CoachExerciseAttributeToken, Exercise, Scheduled } from '@/lib/training';

type PreWorkoutOverviewProps = {
  workout: Scheduled;
  athlete: Athlete | undefined;
  exercises?: Exercise[];
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>;
  sessions: Scheduled[];
  onStart: () => void;
  onStartOver?: () => void;
  onClose: () => void;
};

export function PreWorkoutOverview({ workout, athlete, exercises = [], coachExerciseDefaults = {}, sessions, onStart, onStartOver, onClose }: PreWorkoutOverviewProps) {
  const cards = mesocycleProgressionCards(workout, sessions);
  const selectedIndex = Math.max(0, cards.findIndex(c => c.isSelected));
  const [focusedIndex, setFocusedIndex] = useState(selectedIndex);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const projected = formatProjectedDuration(estimateWorkoutSeconds(workout));
  const isInProgress = !workout.completed && (workout.status === 'in_progress' || Boolean(workout.savedTimer));

  useEffect(() => {
    setFocusedIndex(selectedIndex);
    const carousel = carouselRef.current;
    if (!carousel) return;
    const card = carousel.children[selectedIndex] as HTMLElement | undefined;
    if (!card) return;
    const left = Math.max(0, card.offsetLeft - (carousel.clientWidth - card.clientWidth) / 2);
    if (typeof carousel.scrollTo === 'function') carousel.scrollTo({ left, behavior: 'auto' });
  }, [workout.id, selectedIndex]);

  const scrollToWeek = (index: number) => {
    setFocusedIndex(index);
    const carousel = carouselRef.current;
    const card = carousel?.children[index] as HTMLElement | undefined;
    if (!carousel || !card) return;
    const left = Math.max(0, card.offsetLeft - (carousel.clientWidth - card.clientWidth) / 2);
    if (typeof carousel.scrollTo === 'function') carousel.scrollTo({ left, behavior: 'smooth' });
  };

  const handleCarouselScroll = () => {
    const carousel = carouselRef.current;
    if (!carousel || cards.length <= 1) return;
    const center = carousel.scrollLeft + carousel.clientWidth / 2;
    let closest = 0;
    let minDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < carousel.children.length; i++) {
      const child = carousel.children[i] as HTMLElement;
      const dist = Math.abs(child.offsetLeft + child.clientWidth / 2 - center);
      if (dist < minDistance) {
        minDistance = dist;
        closest = i;
      }
    }
    setFocusedIndex(closest);
  };

  return (
    <>
      <section className="preworkout-header" aria-label="Pre-workout overview">
        <div className="preworkout-meta-row">
          <div className="player-topbar-meta">
            <DialogTitle className="player-topbar-title truncate">{workout.name}</DialogTitle>
            <DialogDescription className="player-topbar-sub truncate">
              {athlete?.name ?? ''}{athlete ? ' · ' : ''}{format(parseISO(workout.date), 'EEE, MMM d')}
            </DialogDescription>
          </div>
          <Button variant="ghost" size="icon" className="player-close" aria-label="Close workout" onClick={onClose}>
            <X />
          </Button>
        </div>

        <div className="preworkout-action-row">
          <div className="preworkout-length">
            <span className="timer-label">{isInProgress ? 'In progress' : 'Projected length'}</span>
            <strong className="preworkout-duration" data-testid="projected-duration">{projected}</strong>
            {isInProgress && workout.sessionSeconds !== undefined && (
              <span className="preworkout-elapsed-note">Elapsed {sessionClock(workout.sessionSeconds)}</span>
            )}
          </div>
          <div className="preworkout-start-actions">
            {isInProgress && onStartOver && (
              <Button type="button" variant="ghost" className="preworkout-restart-btn" onClick={onStartOver}>
                Start Over
              </Button>
            )}
            <Button type="button" className="preworkout-start-btn" onClick={onStart}>
              <Play size={16} fill="currentColor" />
              {isInProgress ? 'Resume Workout' : 'Start Workout'}
            </Button>
          </div>
        </div>

        {cards.length > 1 && (
          <div className="overview-week-nav" role="tablist" aria-label="Mesocycle weeks">
            {cards.map((card, index) => (
              <Button
                key={card.weekNumber}
                type="button"
                variant="ghost"
                role="tab"
                aria-selected={focusedIndex === index}
                className={`overview-week-pill ${focusedIndex === index ? 'active' : ''}`}
                onClick={() => scrollToWeek(index)}
              >
                Week {card.weekNumber}
              </Button>
            ))}
          </div>
        )}
      </section>

      <div
        ref={carouselRef}
        className={`overview-carousel ${cards.length === 1 ? 'overview-carousel-single' : ''}`}
        role="region"
        aria-label="Mesocycle progression overview"
        onScroll={handleCarouselScroll}
      >
        {cards.map((card) => {
          const cardSession = card.session;
          const cardSteps = cardSession ? sessionSteps(cardSession) : [];
          const cardEstimate = cardSession ? formatProjectedDuration(estimateWorkoutSeconds(cardSession)) : 'Rest';
          return (
            <article
              key={card.weekNumber}
              data-week={card.weekNumber}
              data-selected={card.isSelected ? 'true' : 'false'}
              className={`overview-week-card ${card.isSelected ? 'overview-week-card-selected' : ''}`}
            >
              <header className="overview-week-head">
                <div>
                  <strong>Week {card.weekNumber}</strong>
                  <small>{format(parseISO(card.date), 'EEE, MMM d')}</small>
                </div>
                <span className={`overview-week-badge ${card.isSelected ? 'selected' : ''}`}>
                  {card.isSelected ? 'Today’s session' : cardSession?.completed ? 'Completed' : cardEstimate}
                </span>
              </header>
              {cardSession ? (
                <SessionBlocks
                  mode="overview"
                  workout={cardSession}
                  athlete={athlete}
                  exercises={exercises}
                  coachExerciseDefaults={coachExerciseDefaults}
                  steps={cardSteps}
                  activeStepIndex={0}
                  onChangeWorkout={() => {}}
                />
              ) : (
                <div className="overview-empty-week">No session scheduled for Week {card.weekNumber}.</div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}