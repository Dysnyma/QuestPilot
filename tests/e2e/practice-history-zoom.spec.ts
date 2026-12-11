import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const timestamp = '2026-11-28T12:00:00.000Z';
const bank = {
  id: 1,
  name: '作业二',
  description: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const questions = [
  {
    id: 1,
    bankId: 1,
    type: 'single',
    content: '哪项属于数据预处理？',
    options: [
      { id: 'A', text: '填补缺失值' },
      { id: 'B', text: '部署模型' },
    ],
    answer: 'A',
    analysis: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
  {
    id: 2,
    bankId: 1,
    type: 'fill',
    content: '请填入 ____ 的结果。',
    options: null,
    answer: '42',
    analysis: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  },
];

test('Ctrl-wheel scales the paper and preserves the toolbar and grouped original numbers', async ({
  page,
}) => {
  await page.setViewportSize({ width: 2048, height: 900 });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_bank_id: { data: questions, total: 2, page: 1, pageSize: 1000, totalPages: 1 },
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: '开始练习' }).click();
  const pane = page.getByRole('region', { name: '整卷题目' });
  const navigator = page.getByRole('complementary', { name: '答题卡' });
  const toolbar = page.getByLabel('试卷工具条');
  await expect(
    navigator.getByRole('region', { name: '单选题' }).getByRole('button', { name: /^跳到第 1 题/ }),
  ).toBeVisible();
  await expect(
    navigator.getByRole('region', { name: '填空题' }).getByRole('button', { name: /^跳到第 2 题/ }),
  ).toBeVisible();
  const article = pane.getByRole('article').first();
  const original = await article.boundingBox();
  const toolbarBefore = await toolbar.boundingBox();
  const navigatorBefore = await navigator.boundingBox();
  await article.hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await expect(page.getByRole('button', { name: /当前 110%/ })).toBeVisible();
  expect((await article.boundingBox())!.width).toBeGreaterThan(original!.width);
  expect(await toolbar.boundingBox()).toEqual(toolbarBefore);
  expect(await navigator.boundingBox()).toEqual(navigatorBefore);
  await page.getByRole('button', { name: '缩小试卷' }).click();
  await expect(page.getByRole('button', { name: /当前 100%/ })).toBeVisible();
  await page.getByRole('button', { name: '放大试卷' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: /当前 110%/ })).toBeVisible();
  await page.getByRole('button', { name: /恢复试卷缩放/ }).click();
  await expect(page.getByRole('button', { name: /当前 100%/ })).toBeVisible();

  await page.setViewportSize({ width: 1000, height: 760 });
  await page.getByRole('button', { name: '放大试卷' }).click();
  await expect
    .poll(() => pane.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(1);
});

test('confirming one log removes only that attempt and refreshes the history', async ({ page }) => {
  const common = {
    status: 'submitted',
    startedAt: timestamp,
    finishedAt: timestamp,
    durationMs: 5000,
    total: 1,
    answered: 1,
    graded: 1,
    correct: 1,
  };
  const chosen = { ...common, id: 22, mode: 'exam', attemptKey: 'trial', bankCount: 2 };
  const kept = { ...common, id: 14, mode: 'ordered', attemptKey: 'kept', bankCount: 1 };
  const history = {
    sessions: [chosen, kept],
    totalSessions: 2,
    completedSessions: 2,
    averageDurationMs: 5000,
    byType: [{ questionType: 'single', seen: 2, answered: 2, graded: 2, correct: 2 }],
  };
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    practice_get_attempt_history: history,
    practice_get_attempt_detail: [],
  });
  await page.goto('/#/practice-history/1');
  await page.evaluate(
    (remaining) => {
      const tauri = (
        window as unknown as {
          __TAURI_INTERNALS__: {
            invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__;
      const invoke = tauri.invoke;
      let deleted = false;
      tauri.invoke = async (command, args) => {
        const result = await invoke(command, args);
        if (command === 'practice_delete_attempt') deleted = args?.sessionId === 22;
        if (command === 'practice_get_attempt_history' && deleted) return remaining;
        return result;
      };
    },
    {
      ...history,
      sessions: [kept],
      totalSessions: 1,
      completedSessions: 1,
      byType: [{ questionType: 'single', seen: 1, answered: 1, graded: 1, correct: 1 }],
    },
  );

  const exam = page.getByRole('row').filter({ hasText: '模拟机考' });
  await exam.getByRole('button', { name: '查看明细' }).click();
  await expect(page.getByRole('heading', { name: /^逐题明细/ })).toBeVisible();
  const deleteButton = exam.getByRole('button', { name: /^删除模拟机考/ });
  const dialog = page.getByRole('alertdialog', { name: '删除本次答题记录？' });
  await deleteButton.click();
  await expect(dialog).toContainText('这场涉及 2 个题库');
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(deleteButton).toBeFocused();
  expect(await readTauriInvocations(page, 'practice_delete_attempt')).toHaveLength(0);

  await deleteButton.click();
  await dialog.getByRole('button', { name: '删除这次记录', exact: true }).click();
  await expect(page.getByText('已删除本次答题记录', { exact: true })).toBeVisible();
  await expect(exam).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: '顺序练习' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^逐题明细/ })).toHaveCount(0);
  expect((await readTauriInvocations(page, 'practice_delete_attempt'))[0].args).toEqual({
    bankId: 1,
    sessionId: 22,
  });
});

test('submission and explicit exit save per-question logs and display them from the bank', async ({
  page,
}) => {
  const summary = {
    id: 10,
    status: 'submitted',
    mode: 'ordered',
    startedAt: timestamp,
    finishedAt: timestamp,
    durationMs: 5000,
    total: 2,
    answered: 1,
    graded: 2,
    correct: 1,
  };
  await page.clock.install();
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_bank_id: { data: questions, total: 2, page: 1, pageSize: 1000, totalPages: 1 },
    practice_get_attempt_history: {
      sessions: [summary],
      totalSessions: 1,
      completedSessions: 1,
      averageDurationMs: 5000,
      byType: [{ questionType: 'single', seen: 1, answered: 1, graded: 1, correct: 1 }],
    },
    practice_get_attempt_detail: [
      {
        bankId: 1,
        questionId: 1,
        position: 1,
        snapshot: questions[0],
        answer: 'A',
        outcome: 'correct',
        isCorrect: true,
        firstAnswerAt: timestamp,
        lastAnswerAt: timestamp,
      },
    ],
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: '开始练习' }).click();
  await page.getByRole('radio', { name: 'A 填补缺失值' }).check();
  await page.clock.fastForward(5100);
  await page.getByRole('radio', { name: 'B 部署模型' }).check();
  await page.getByRole('button', { name: '提交练习' }).click();
  await page.getByRole('button', { name: '确认提交' }).click();
  await expect(page.getByText('练习完成', { exact: true })).toBeVisible();
  const saved = await readTauriInvocations(page, 'practice_save_attempt');
  expect(saved).toMatchObject([
    {
      args: {
        attempt: {
          status: 'submitted',
          mode: 'ordered',
          durationMs: expect.any(Number),
          questions: [
            {
              answer: 'B',
              snapshot: { answer: 'A' },
              outcome: 'incorrect',
              firstAnswerAt: expect.any(String),
              lastAnswerAt: expect.any(String),
            },
            { answer: null, outcome: 'unanswered' },
          ],
        },
      },
    },
  ]);
  const attempt = saved[0].args.attempt as {
    durationMs: number;
    questions: { firstAnswerAt: string; lastAnswerAt: string }[];
  };
  expect(attempt.durationMs).toBeGreaterThanOrEqual(5000);
  expect(
    Date.parse(attempt.questions[0].lastAnswerAt) - Date.parse(attempt.questions[0].firstAnswerAt),
  ).toBeGreaterThanOrEqual(5000);

  await page.getByRole('button', { name: '再练一次' }).click();
  await page.getByRole('radio', { name: 'A 填补缺失值' }).check();
  await page.getByRole('button', { name: '提交练习', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '放弃本次练习' }).click();
  await expect
    .poll(async () => (await readTauriInvocations(page, 'practice_save_attempt')).length)
    .toBe(2);
  expect((await readTauriInvocations(page, 'practice_save_attempt'))[1]).toMatchObject({
    args: { attempt: { status: 'abandoned' } },
  });

  await page.goto('/#/question-preview?bankId=1');
  await page.getByRole('link', { name: '答题日志' }).click();
  await expect(page.getByRole('heading', { name: '按题型统计' })).toBeVisible();
  await page.getByRole('button', { name: '查看明细' }).click();
  await page.getByText('第 1 题', { exact: true }).click();
  await expect(page.getByText('当时的作答', { exact: true })).toBeVisible();
  await expect(page.getByText(/^首次作答/)).toBeVisible();
});
