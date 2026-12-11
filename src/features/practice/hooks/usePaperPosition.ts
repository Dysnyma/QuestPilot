import { useCallback, useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react';
import { rememberPracticeQuestion } from '../practiceDraft';

export function usePaperPosition(
  viewport: RefObject<HTMLDivElement>,
  attemptKey: string | undefined,
  initialQuestionId: number | undefined,
  reviewing: boolean,
) {
  const lastRecorded = useRef<number>();
  const jumpScroll = useRef<number>();

  const remember = useCallback(
    (id: number) => {
      if (!attemptKey || reviewing || lastRecorded.current === id) return;
      lastRecorded.current = id;
      rememberPracticeQuestion(attemptKey, id);
    },
    [attemptKey, reviewing],
  );

  const jump = useCallback(
    (id: number) => {
      const pane = viewport.current;
      const target = pane?.querySelector<HTMLElement>('#practice-question-' + id);
      if (!pane || !target) return;
      target.focus({ preventScroll: true });
      pane.scrollTop += target.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8;
      jumpScroll.current = pane.scrollTop;
      remember(id);
    },
    [remember, viewport],
  );

  useLayoutEffect(() => {
    lastRecorded.current = undefined;
    jumpScroll.current = undefined;
    if (initialQuestionId !== undefined) jump(initialQuestionId);
  }, [initialQuestionId, jump]);

  const onScroll = () => {
    const pane = viewport.current;
    if (!pane || !attemptKey || reviewing) return;
    if (jumpScroll.current === pane.scrollTop) return;
    jumpScroll.current = undefined;
    const articles = pane.firstElementChild?.children;
    if (!articles?.length) return;
    const top = pane.getBoundingClientRect().top + 9;
    let low = 0;
    let high = articles.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (articles[middle].getBoundingClientRect().bottom <= top) low = middle + 1;
      else high = middle;
    }
    const id = Number((articles[low] as HTMLElement).dataset.questionId);
    if (Number.isSafeInteger(id) && id > 0) remember(id);
  };

  const onFocusCapture = (event: FocusEvent<HTMLDivElement>) => {
    const article = event.target.closest<HTMLElement>('article[data-question-id]');
    const id = Number(article?.dataset.questionId);
    if (Number.isSafeInteger(id) && id > 0) remember(id);
  };

  return { jump, onScroll, onFocusCapture };
}
