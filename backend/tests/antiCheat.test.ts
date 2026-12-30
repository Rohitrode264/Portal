import crypto from 'crypto';
import { describe, it, expect } from '@jest/globals';
import {
  applyOptionPermutation,
  getOptionPermutation,
  mapCanonicalToDisplayed,
  mapDisplayedToCanonical,
  OPTION_LETTERS,
  shouldShuffleQuestionOptions,
} from '../src/utils/examShuffle';
import { AuthService } from '../src/services/auth.service';

describe('Anti-Cheat Option Shuffling & Auth Hardening', () => {
  it('deterministically shuffles options per student and maps letters round-trip accurately', () => {
    const options = ['10 N', '20 N', '30 N', '40 N'];
    const permA = getOptionPermutation('CP001', 'exam1', 'q1', options);
    const permB = getOptionPermutation('CP002', 'exam1', 'q1', options);

    expect(permA).toHaveLength(4);
    expect([...permA].sort()).toEqual([0, 1, 2, 3]);
    expect(getOptionPermutation('CP001', 'exam1', 'q1', options)).toEqual(permA);
    expect(permB).toHaveLength(4);

    const displayed = applyOptionPermutation(options, permA);
    for (const canonical of OPTION_LETTERS) {
      const disp = mapCanonicalToDisplayed(canonical, permA);
      const back = mapDisplayedToCanonical(disp, permA);
      expect(back).toBe(canonical);
      expect(displayed[OPTION_LETTERS.indexOf(disp)]).toBe(
        options[OPTION_LETTERS.indexOf(canonical)]
      );
    }
  });

  it('skips option shuffling for positional references like Both A and B, All of the above, and Table A', () => {
    expect(shouldShuffleQuestionOptions(['2 m/s', '4 m/s', '6 m/s', 'All of the above'])).toBe(false);
    expect(shouldShuffleQuestionOptions(['Option 1', 'Option 2', 'Both (A) and (B)', 'None of these'])).toBe(false);
    expect(shouldShuffleQuestionOptions(['Table A', 'Table B', 'Table C', 'Table D'])).toBe(false);
    expect(getOptionPermutation('CP001', 'exam1', 'q2', ['Table A', 'Table B', 'Table C', 'Table D'])).toEqual([0, 1, 2, 3]);
  });

  it('uses bcryptjs for new passwords and transparently verifies legacy SHA-256 hashes', () => {
    const auth = new AuthService();
    const bcryptHash = auth.hashPassword('StrongPass@123');
    expect(auth.isBcryptHash(bcryptHash)).toBe(true);
    expect(auth.verifyPassword('StrongPass@123', bcryptHash)).toBe(true);
    expect(auth.verifyPassword('WrongPass', bcryptHash)).toBe(false);
    expect(auth.needsPasswordUpgrade(bcryptHash)).toBe(false);

    const legacySha = crypto.createHash('sha256').update('OldPass@123').digest('hex');
    expect(auth.isBcryptHash(legacySha)).toBe(false);
    expect(auth.verifyPassword('OldPass@123', legacySha)).toBe(true);
    expect(auth.verifyPassword('WrongOld', legacySha)).toBe(false);
    expect(auth.needsPasswordUpgrade(legacySha)).toBe(true);
  });

  it('generates 6-digit numeric OTPs via crypto.randomInt', () => {
    const auth = new AuthService();
    for (let i = 0; i < 20; i++) {
      const otp = auth.generateOtp();
      expect(otp).toMatch(/^\d{6}$/);
    }
  });
});
