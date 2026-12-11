import type { Question } from '../api';
import { fillAnswerVariants } from './fillBlank';
import type { PracticeAnswerValue, PracticeQuestion } from '../types/viewModels';

export const shuffleArray = <T>(array: T[]): T[] => {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

export const shuffleQuestionOptions = (question: PracticeQuestion): PracticeQuestion => {
  const originalOptions = Array.isArray(question.options) ? question.options : [];
  const shuffledOptions = shuffleArray(originalOptions);

  const idMap = new Map<string, string>();
  const remappedOptions = shuffledOptions.map((opt, index) => {
    const newId = String.fromCharCode(65 + index);
    if (opt && opt.id != null) idMap.set(String(opt.id), newId);
    return { ...opt, id: newId };
  });

  let remappedAnswer = question.answer;
  if (typeof question.answer === 'string' && question.answer.length > 0) {
    if (question.type === 'multiple') {
      remappedAnswer = question.answer
        .split('|')
        .map((a) => idMap.get(a) || a)
        .sort()
        .join('|');
    } else if (question.type === 'single') {
      remappedAnswer = idMap.get(question.answer) || question.answer;
    }
  }

  return { ...question, options: remappedOptions, answer: remappedAnswer };
};

export const normalizeFillAnswer = (
  value: PracticeAnswerValue | undefined,
  blankCount: number,
): string[] => {
  const n = Math.max(0, Number(blankCount) || 0);
  const arr = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? n === 1
        ? [value]
        : value.split('|')
      : [];

  const normalized = arr.map((v) => String(v ?? ''));
  while (normalized.length < n) normalized.push('');
  if (normalized.length > n) normalized.length = n;
  return normalized;
};

// Imported method names can contain layout spaces inside their empty parentheses.
const EMPTY_METHOD_CALL =
  /^([_\p{ID_Start}][_\p{ID_Continue}]*(?:\.[_\p{ID_Start}][_\p{ID_Continue}]*)*)\(\s*\)$/u;

const fillAnswerForComparison = (value: string) => value.trim().replace(EMPTY_METHOD_CALL, '$1()');

export const isFillAnswerCorrect = (
  question: Pick<Question, 'content' | 'answer' | 'sourceMeta'>,
  userValue: PracticeAnswerValue | undefined,
): boolean => {
  const variants = fillAnswerVariants(question);
  const submitted = normalizeFillAnswer(userValue, variants.length).map(fillAnswerForComparison);
  return (
    variants.length > 0 &&
    variants.every(
      (choices, index) =>
        !!submitted[index] &&
        choices.some((choice) => fillAnswerForComparison(choice) === submitted[index]),
    )
  );
};

export const questionPoints = (points: number | null | undefined) =>
  typeof points === 'number' && Number.isFinite(points) && points > 0 ? points : 1;

export const formatPoints = (points: number) =>
  new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(points);

export function hasExamAnswer(answer: PracticeAnswerValue | undefined) {
  return Array.isArray(answer) ? answer.some((value) => value.trim()) : !!answer?.trim();
}
