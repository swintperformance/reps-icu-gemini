import { describe, expect, it } from 'vitest';
import {
  normalizeRoundingIncrement,
  normalizeWeightUnit,
  resolveEffectiveRole,
  resolvePostAuthPath,
  validateAuthForm,
  validatePasswordReset,
} from '@/lib/auth';

describe('auth domain rules', () => {
  it('prioritizes verified user_roles over editable profile role strings', () => {
    expect(resolveEffectiveRole(['athlete'], 'coach')).toBe('athlete');
    expect(resolveEffectiveRole(['coach'], 'athlete')).toBe('coach');
    expect(resolveEffectiveRole([], null)).toBe('athlete');
  });

  it('routes coaches to dashboard and athletes to companion while blocking open or auth-loop redirects', () => {
    expect(resolvePostAuthPath('coach')).toBe('/');
    expect(resolvePostAuthPath('athlete')).toBe('/athlete');
    expect(resolvePostAuthPath('coach', '/calendar')).toBe('/calendar');
    expect(resolvePostAuthPath('coach', 'https://evil.example/steal')).toBe('/');
    expect(resolvePostAuthPath('athlete', '//evil.example')).toBe('/athlete');
    expect(resolvePostAuthPath('coach', '/auth')).toBe('/');
    expect(resolvePostAuthPath('athlete', '/reset-password')).toBe('/athlete');
    expect(resolvePostAuthPath('both', null, { userId: 'ath-1', coachId: 'coach-1' })).toBe('/athlete');
    expect(resolvePostAuthPath('both', null, { userId: 'coach-1', coachId: 'coach-1' })).toBe('/');
  });

  it('validates sign-in, sign-up, and forgot-password forms', () => {
    expect(validateAuthForm('signin', { email: '', password: 'secret' })).toBe('Enter your email address.');
    expect(validateAuthForm('signin', { email: 'not-an-email', password: 'secret' })).toBe('Enter a valid email address.');
    expect(validateAuthForm('signin', { email: 'coach@reps.icu', password: '' })).toBe('Enter your password.');
    expect(validateAuthForm('signin', { email: 'coach@reps.icu', password: 'secret' })).toBeNull();

    expect(validateAuthForm('signup', { email: 'coach@reps.icu', password: 'secret', fullName: '' })).toBe('Enter your full name.');
    expect(validateAuthForm('signup', { email: 'coach@reps.icu', password: '123', fullName: 'Alex' })).toBe('Password must be at least 6 characters.');
    expect(validateAuthForm('signup', { email: 'coach@reps.icu', password: 'password123', fullName: 'Alex' })).toBeNull();

    expect(validateAuthForm('forgot', { email: 'coach@reps.icu' })).toBeNull();
  });

  it('validates password reset inputs', () => {
    expect(validatePasswordReset('', '')).toBe('Enter a new password.');
    expect(validatePasswordReset('12345', '12345')).toBe('Password must be at least 6 characters.');
    expect(validatePasswordReset('newpass1', 'newpass2')).toBe('Passwords do not match.');
    expect(validatePasswordReset('newpass1', 'newpass1')).toBeNull();
  });

  it('normalizes rounding increments and weight units to allowed profile values', () => {
    expect(normalizeRoundingIncrement(2.5)).toBe(2.5);
    expect(normalizeRoundingIncrement(5)).toBe(5);
    expect(normalizeRoundingIncrement(null)).toBe(5);
    expect(normalizeWeightUnit('kg')).toBe('kg');
    expect(normalizeWeightUnit('lb')).toBe('lb');
    expect(normalizeWeightUnit(null)).toBe('lb');
  });
});