import { describe, expect, it } from 'vitest';
import { isFillAnswerCorrect } from '../../../src/lib/practiceHelpers';

const question = (answer: string) => ({ content: '请填写 ____。', answer });

describe('fill-in-the-blank grading', () => {
  it('accepts empty method parentheses with the spaces from a Chaoxing export', () => {
    expect(
      isFillAnswerCorrect(question('append(\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0)'), [
        'append()',
      ]),
    ).toBe(true);
    expect(isFillAnswerCorrect(question('items.append()'), ['items.append( )'])).toBe(true);
  });

  it.each([
    ['append()', 'Append()'],
    ['append()', 'extend()'],
    ['append()', 'append(1)'],
    ['items.append()', 'append()'],
    ['append("a b")', 'append("ab")'],
    ['"append( )"', '"append()"'],
    ['data science', 'datascience'],
  ])('still distinguishes the reference %s from %s', (answer, submitted) => {
    expect(isFillAnswerCorrect(question(answer), [submitted])).toBe(false);
  });

  it('accepts alternatives for the correct blank, including a literal pipe', () => {
    const fill = {
      content: '填写 ____ 和 ____。',
      answer: 'append()|a|b',
      sourceMeta: {
        blank_count: 2,
        fill_answers: [
          ['append()', 'append'],
          ['a|b', 'a | b'],
        ],
      },
    };
    expect(isFillAnswerCorrect(fill, ['append', 'a|b'])).toBe(true);
    expect(isFillAnswerCorrect(fill, ['append( )', 'a | b'])).toBe(true);
    expect(isFillAnswerCorrect(fill, ['a|b', 'append'])).toBe(false);
    expect(isFillAnswerCorrect(fill, ['Append', 'a|b'])).toBe(false);
  });

  it('compares each blank separately', () => {
    const fill = { content: '填写 ____ 和 ____。', answer: 'append( )|**' };
    expect(isFillAnswerCorrect(fill, ['append()', '**'])).toBe(true);
    expect(isFillAnswerCorrect(fill, ['append()', ''])).toBe(false);
    expect(isFillAnswerCorrect(fill, ['**', 'append()'])).toBe(false);
  });
});
