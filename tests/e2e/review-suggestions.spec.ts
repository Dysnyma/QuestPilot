import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const timestamp = '2026-12-01T00:00:00Z';
const subject = '数据科学导论';
const bank = { id: 2, name: '作业二', subject, createdAt: timestamp, updatedAt: timestamp };
const questions = [
  { id: 73, bankId: 2, type: 'boolean', content: '合并清单第一题', answer: '正确' },
  { id: 18, bankId: 2, type: 'boolean', content: '合并清单第二题', answer: '错误' },
].map((question) => ({ ...question, createdAt: timestamp, updatedAt: timestamp }));

test('parses a fenced AI reply, previews scoped questions and starts only checked IDs', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, { question_bank_get_all: [bank] });
  await page.goto('/#/practice-stats');
  await page.evaluate((catalog) => {
    const bridge = (
      window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    const original = bridge.invoke;
    bridge.invoke = async (command, args) => {
      const result = await original(command, args);
      return command === 'question_get_review_questions'
        ? catalog.filter((question) => (args?.ids as number[]).includes(question.id))
        : result;
    };
  }, questions);
  await page.getByRole('button', { name: '导入 AI 复习建议' }).click();
  const input = page.getByRole('textbox', { name: 'AI 返回的复习清单' });
  const preview = page.getByRole('button', { name: '预览清单' });
  await input.fill(JSON.stringify({ subject, questions: [{ questionId: 'no', reason: '测试' }] }));
  await preview.click();
  await expect(page.getByRole('alert')).toContainText('第 1 条建议需要有效的题目 ID');
  expect(await readTauriInvocations(page, 'question_get_review_questions')).toHaveLength(0);

  const reply =
    '根据最近的记录，我建议：\r\n\r\n```json\r\n' +
    JSON.stringify({
      subject,
      questions: [
        { questionId: 73, reason: '再区分关键概念。' },
        { questionId: 18, reason: '漏答一次，先做这一题。' },
        { questionId: '73', reason: '重复项。' },
        { questionId: 999999, reason: '这个 ID 不可用。' },
      ],
    }) +
    '\r\n```\r\n\r\n练完再回头看看概念。';
  await input.fill(reply);
  await preview.click();
  const dialog = page.getByRole('dialog', { name: '预览 AI 复习建议' });
  await expect(dialog.getByRole('status')).toContainText('已合并 1 条重复建议');
  await expect(dialog.getByRole('status')).toContainText('1 道题不可用');
  await expect(dialog.getByText(/漏答一次，先做这一题。/)).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: '选择题目 999999' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: '选择题目 73' }).uncheck();
  await dialog.getByRole('button', { name: '生成专项练习（1 题）' }).click();
  await expect(page.getByText('复习卷', { exact: true })).toBeVisible();
  await expect(page.getByText('合并清单第二题')).toBeVisible();
  await expect(page.getByText('合并清单第一题')).toHaveCount(0);
  expect(
    (await readTauriInvocations(page, 'question_get_review_questions')).map(({ args }) => args),
  ).toEqual([
    { subject, ids: [73, 18, 999999] },
    { subject, ids: [18] },
  ]);
  expect(await readTauriInvocations(page, 'practice_save_attempt')).toHaveLength(0);
});

test('returns to the saved AI selection after parking an existing active practice', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_review_questions: questions,
  });
  await page.goto('/#/practice-stats?period=7');
  await page.evaluate(
    ({ entries, bankId }) => {
      localStorage.setItem(
        'questpilot.practice-drafts',
        JSON.stringify({
          active: {
            bankId,
            clock: { attemptKey: 'existing-paper', startedAt: Date.now() },
            questions: entries,
            userAnswers: {},
          },
          parked: [],
        }),
      );
    },
    { entries: questions, bankId: bank.id },
  );
  await page.getByRole('button', { name: '导入 AI 复习建议' }).click();
  await page.getByRole('textbox', { name: 'AI 返回的复习清单' }).fill(
    JSON.stringify({
      subject,
      questions: [
        { questionId: 73, reason: '对照概念。' },
        { questionId: 18, reason: '再练一次。' },
      ],
    }),
  );
  await page.getByRole('button', { name: '预览清单' }).click();
  const dialog = page.getByRole('dialog', { name: '预览 AI 复习建议' });
  await dialog.getByRole('checkbox', { name: '选择题目 73' }).uncheck();
  await expect(page.getByRole('button', { name: '生成专项练习（1 题）' })).toBeDisabled();
  await expect(page.getByRole('link', { name: '继续未交卷练习' })).toBeVisible();
  expect((await readTauriInvocations(page, 'question_get_review_questions')).length).toBe(1);
  const activeKey = await page.evaluate(
    () => JSON.parse(localStorage.getItem('questpilot.practice-drafts')!).active.clock.attemptKey,
  );
  expect(activeKey).toBe('existing-paper');

  await page.getByRole('link', { name: '继续未交卷练习' }).click();
  await page.getByRole('button', { name: '暂存换题库' }).click();
  await page.getByRole('link', { name: '返回 AI 复习清单' }).click();
  await expect(page).toHaveURL(/practice-stats\?period=7$/);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: '选择题目 73' })).not.toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: '选择题目 18' })).toBeChecked();
  await expect(dialog.getByText(/再练一次。/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '生成专项练习（1 题）' })).toBeEnabled();
  expect(await readTauriInvocations(page, 'question_get_review_questions')).toHaveLength(2);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('questpilot.practice-drafts')!).parked[0].clock.attemptKey,
    ),
  ).toBe('existing-paper');
});

test('reopening after reload keeps pasted text and a deliberately empty selection', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_review_questions: questions,
  });
  await page.goto('/#/practice-stats');
  const source = JSON.stringify({
    subject,
    questions: [
      { questionId: 73, reason: '第一条理由。' },
      { questionId: 18, reason: '第二条理由。' },
    ],
  });
  await page.getByRole('button', { name: '导入 AI 复习建议' }).click();
  await page.getByRole('textbox', { name: 'AI 返回的复习清单' }).fill(source);
  await page.getByRole('button', { name: '预览清单' }).click();
  const dialog = page.getByRole('dialog', { name: '预览 AI 复习建议' });
  await dialog.getByRole('button', { name: '清空选择' }).click();
  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.reload();
  await page.getByRole('button', { name: '继续 AI 复习建议' }).click();
  await expect(dialog.getByRole('status')).toContainText('已选 0 / 2 题');
  await expect(dialog.getByRole('button', { name: '生成专项练习（0 题）' })).toBeDisabled();
  await dialog.getByRole('button', { name: '返回修改' }).click();
  await expect(page.getByRole('textbox', { name: 'AI 返回的复习清单' })).toHaveValue(source);
  await page.getByRole('button', { name: '预览清单' }).click();
  await expect(dialog.getByRole('checkbox', { name: '选择题目 73' })).not.toBeChecked();
});
