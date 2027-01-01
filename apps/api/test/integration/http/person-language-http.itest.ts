import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { textOrCodeIn } from '../../../src/shared/error-catalog';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './app';

/** The language of each person over real HTTP (ADR-0064): guard, request scope and answer together. */
let t: TestApp;
let english: Session;
let polish: Session;
let none: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  english = await signUp(t, 'Lang En');
  polish = await signUp(t, 'Lang Pl');
  none = await signUp(t, 'Lang None');
});

afterAll(async () => {
  await t?.close();
});

const choose = (who: Session, language: string | null) =>
  t.http().patch('/api/v1/profile').set('Cookie', who.cookie).send({ preferences: { language } });
const languageOf = async (who: Session) => (await t.http().get('/api/v1/auth/me').set('Cookie', who.cookie).expect(200)).body.language;
/** A validation message is still built by the API, so it shows the language of the request. */
const refusalOf = async (who: Session) =>
  (await t.http().patch('/api/v1/profile').set('Cookie', who.cookie).send({ displayName: 5 }).expect(400)).body;

describe('language of each person over HTTP', () => {
  it('answers each person in their own language, also when the requests overlap', async () => {
    await choose(english, 'en').expect(200);
    await choose(polish, 'pl').expect(200);

    const people = [english, polish, none, english, polish, none];
    expect(await Promise.all(people.map(languageOf))).toEqual(['en', 'pl', 'pt-PT', 'en', 'pl', 'pt-PT']);

    const [en, pl, pt] = await Promise.all([english, polish, none].map(refusalOf));
    for (const [body, locale] of [
      [en, 'en'],
      [pl, 'pl'],
      [pt, 'pt-PT'],
    ] as const) {
      expect(body.errors.displayName).toContain(textOrCodeIn(locale, 'VALIDATION_IS_STRING'));
      expect(body.messageCode).toBe('VALIDATION_FAILED');
      expect(body).not.toHaveProperty('detail');
    }
  });

  it('goes back to the installation language when the choice is cleared', async () => {
    await choose(english, null).expect(200);
    expect(await languageOf(english)).toBe('pt-PT');
  });

  it('ignores an old choice without a catalog, and refuses a new one', async () => {
    await t.prisma.userPreference.update({ where: { userId: polish.userId }, data: { language: 'en-GB' } });
    expect(await languageOf(polish)).toBe('pt-PT');
    await choose(polish, 'en-GB').expect(400);
  });
});
