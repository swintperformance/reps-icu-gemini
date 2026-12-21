import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCoachInviteUrl,
  classifyScheduledSession,
  filterSessionsBySource,
  isValidInviteCode,
  normalizeInviteCode,
  parseAuthPortalPath,
  resolveLandingAuthMetadata,
  sessionSourceLabel,
} from './onboarding';
import { defaultViewRoleFor, hasExternalCoach, resolvePostAuthPath } from './auth';

test('normalizeInviteCode accepts safe coach codes and rejects invalid or unsafe input', () => {
  assert.equal(normalizeInviteCode('coach-abc_123'), 'coach-abc_123');
  assert.equal(normalizeInviteCode('  00000000-0000-4000-8000-000000000001  '), '00000000-0000-4000-8000-000000000001');
  assert.equal(normalizeInviteCode('ab'), null);
  assert.equal(normalizeInviteCode('bad code!'), null);
  assert.equal(normalizeInviteCode('../admin'), null);
  assert.equal(normalizeInviteCode('<script>'), null);
  assert.equal(isValidInviteCode('team-2026'), true);
  assert.equal(isValidInviteCode(''), false);
});

test('buildCoachInviteUrl produces an encoded /join?coach= URL', () => {
  assert.equal(
    buildCoachInviteUrl('https://reps.icu/', 'coach-alpha-99'),
    'https://reps.icu/join?coach=coach-alpha-99',
  );
  assert.equal(buildCoachInviteUrl('https://reps.icu', 'bad!'), null);
});

test('resolveLandingAuthMetadata never self-escalates privileges on signup', () => {
  assert.deepEqual(resolveLandingAuthMetadata('athlete', 'Jordan', 'coach-123'), {
    full_name: 'Jordan',
    role: 'athlete',
    training_mode: 'coached',
    coach_invite_code: 'coach-123',
  });
  assert.deepEqual(resolveLandingAuthMetadata('self_coached', 'Alex'), {
    full_name: 'Alex',
    role: 'athlete',
    training_mode: 'self_coached',
    self_coached: true,
  });
  assert.deepEqual(resolveLandingAuthMetadata('coach', 'Sam'), {
    full_name: 'Sam',
    role: 'coach',
    training_mode: 'coach',
  });
  assert.equal(parseAuthPortalPath('self-coached'), 'self_coached');
  assert.equal(parseAuthPortalPath('unknown'), 'athlete');
});

test('resolvePostAuthPath and defaultViewRoleFor respect both role and coach_id', () => {
  assert.equal(
    resolvePostAuthPath('athlete', '/programs', { userId: 'ath-1', coachId: 'coach-1' }),
    '/athlete',
  );
  assert.equal(
    resolvePostAuthPath('both', null, { userId: 'ath-1', coachId: 'coach-1' }),
    '/athlete',
  );
  assert.equal(
    resolvePostAuthPath('both', null, { userId: 'coach-1', coachId: 'coach-1' }),
    '/',
  );
  assert.equal(
    defaultViewRoleFor('both', { userId: 'ath-1', coachId: 'coach-1' }),
    'athlete',
  );
  assert.equal(
    defaultViewRoleFor('both', { userId: 'ath-1', coachId: 'ath-1' }),
    'coach',
  );
  assert.equal(hasExternalCoach({ id: 'ath-1', coachId: 'coach-1' }), true);
  assert.equal(hasExternalCoach({ id: 'coach-1', coachId: 'coach-1' }), false);
  assert.equal(hasExternalCoach({ id: 'ath-1', coachId: null }), false);
});

test('classifyScheduledSession and filterSessionsBySource separate coach-assigned and personal drafts', () => {
  const viewer = { id: 'ath-1', role: 'both' as const, coachId: 'coach-1' };
  const coachAssigned = {
    athleteId: 'ath-1',
    programId: 'prog-1',
  };
  const explicitDraft = {
    athleteId: 'ath-1',
    programId: 'prog-2',
    sourceType: 'personal_draft' as const,
  };
  const selfAssigned = {
    athleteId: 'ath-1',
    assignedByCoachId: 'ath-1',
  };

  assert.equal(classifyScheduledSession(coachAssigned, viewer), 'coach_assigned');
  assert.equal(classifyScheduledSession(explicitDraft, viewer), 'personal_draft');
  assert.equal(classifyScheduledSession(selfAssigned, viewer), 'personal_draft');
  assert.equal(sessionSourceLabel('coach_assigned'), 'Coach assigned');
  assert.equal(sessionSourceLabel('personal_draft'), 'Personal draft');

  const all = [coachAssigned, explicitDraft, selfAssigned];
  assert.equal(filterSessionsBySource(all, 'all', viewer).length, 3);
  assert.equal(filterSessionsBySource(all, 'coach_assigned', viewer).length, 1);
  assert.equal(filterSessionsBySource(all, 'personal_draft', viewer).length, 2);
});

test('resolvePermanentInviteCode prefers permanent invite_code and never rotates', async () => {
  const { resolvePermanentInviteCode, validateAddAthleteInput } = await import('./onboarding');
  assert.equal(
    resolvePermanentInviteCode({
      id: '00000000-0000-4000-8000-000000000001',
      inviteCode: 'PERM-CODE-42',
      coachInviteCode: 'LEGACY-99',
    }),
    'PERM-CODE-42',
  );
  assert.equal(
    resolvePermanentInviteCode({
      id: '00000000-0000-4000-8000-000000000001',
      inviteCode: null,
      coachInviteCode: 'LEGACY-99',
    }),
    'LEGACY-99',
  );
  assert.equal(
    resolvePermanentInviteCode({
      id: '00000000-0000-4000-8000-000000000001',
      inviteCode: null,
      coachInviteCode: null,
    }),
    '00000000-0000-4000-8000-000000000001',
  );

  assert.equal(validateAddAthleteInput({ name: '', email: 'a@b.com' }), 'Enter the athlete’s full name.');
  assert.equal(validateAddAthleteInput({ name: 'Sam', email: 'not-email' }), 'Enter a valid email address.');
  assert.equal(validateAddAthleteInput({ name: 'Sam', email: 'sam@example.com', bodyweight: -5 }), 'Starting bodyweight must be a positive number.');
  assert.equal(validateAddAthleteInput({ name: 'Sam', email: 'sam@example.com', bodyweight: 185 }), null);
  assert.equal(validateAddAthleteInput({ name: 'Sam', email: 'sam@example.com' }), null);
});

