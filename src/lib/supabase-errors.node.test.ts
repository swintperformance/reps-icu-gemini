import assert from 'node:assert/strict';
import test from 'node:test';
import {
  friendlyAuthError,
  friendlySupabaseError,
  isSessionMissingError,
} from './supabase-errors';

test('friendlySupabaseError maps network failures without technical jargon', () => {
  const msg = friendlySupabaseError('save your workout', 'TypeError: Failed to fetch');
  assert.match(msg, /offline/i);
  assert.doesNotMatch(msg, /typeerror|fetch/i);
});

test('friendlySupabaseError maps RLS and permission errors calmly', () => {
  const msg = friendlySupabaseError(
    'approve this 1RM',
    'new row violates row-level security policy for table "athlete_maxes"',
  );
  assert.match(msg, /permission/i);
  assert.doesNotMatch(msg, /row-level security|athlete_maxes|42501/i);
});

test('friendlySupabaseError maps expired JWT sessions', () => {
  const msg = friendlySupabaseError('load your schedule', { code: 'PGRST301', message: 'JWT expired' });
  assert.match(msg, /session expired/i);
  assert.doesNotMatch(msg, /jwt|pgrst/i);
});

test('friendlySupabaseError maps missing table/column codes gracefully', () => {
  const msg = friendlySupabaseError('load exercises', 'PGRST205: Could not find table in schema cache');
  assert.match(msg, /isn't fully set up/i);
  assert.doesNotMatch(msg, /pgrst|schema cache/i);
});

test('friendlySupabaseError maps duplicate and foreign key codes', () => {
  assert.match(
    friendlySupabaseError('save this exercise', { code: '23505', message: 'duplicate key value' }),
    /already exists/i,
  );
  assert.match(
    friendlySupabaseError('save your workout', { code: '23503', message: 'foreign key violation' }),
    /refresh and try again/i,
  );
});

test('friendlySupabaseError falls back cleanly for unknown messages', () => {
  const msg = friendlySupabaseError('load your workspace', 'weird postgres panic 0xDEAD');
  assert.equal(msg, "We couldn't load your workspace. Please try again in a moment.");
});

test('isSessionMissingError detects normal signed-out state', () => {
  assert.equal(isSessionMissingError('Auth session missing!'), true);
  assert.equal(isSessionMissingError('JWT expired'), false);
});

test('friendlyAuthError translates common auth errors', () => {
  assert.match(
    friendlyAuthError('signin', 'Invalid login credentials'),
    /didn’t match/i,
  );
  assert.match(
    friendlyAuthError('signup', 'User already registered'),
    /already exists/i,
  );
  assert.match(
    friendlyAuthError('forgot', 'For security purposes, you can only request this after 42 seconds (429)'),
    /wait a minute/i,
  );
  assert.match(
    friendlyAuthError('reset', 'New password should be different from the old password.'),
    /different from your current one/i,
  );
});
