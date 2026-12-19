import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const timestamp = '2026-12-12T00:00:00Z';
const bank = {
  id: 1,
  name: '练习一',
  subject: '数据科学',
  createdAt: timestamp,
  updatedAt: timestamp,
};
const question = {
  id: 11,
  bankId: 1,
  type: 'single',
  content: '缺失值的处理',
  options: [
    { id: 'A', text: '按列检查' },
    { id: 'B', text: '全部删除' },
  ],
  answer: 'A',
  analysis: '首先核对缺失比例。',
  createdAt: timestamp,
  updatedAt: timestamp,
};
const row = {
  questionId: 11,
  bankId: bank.id,
  subject: bank.subject,
  bankName: bank.name,
  questionType: 'single',
  content: question.content,
  submitted: 2,
  drafts: 0,
  lastSubmission: timestamp,
};
const marks = [
  row,
  { ...row, questionId: 12, submitted: 1, content: '异常值的检测' },
  {
    ...row,
    subject: '数学',
    bankId: 2,
    questionId: 22,
    content: '矩阵转置',
    submitted: 0,
    drafts: 1,
    lastSubmission: null,
  },
];

test.use({ deviceScaleFactor: 1.75, viewport: { width: 1040, height: 660 } });

test('marked notebook separates subjects and starts only the filtered questions', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    stats_get_marked_questions: marks,
    question_get_by_id: question,
    question_get_review_questions: [question],
  });
  await page.goto('/#/dashboard');
  await page.getByRole('link', { name: '标记本' }).click();
  await page.getByRole('button', { name: /数学 1/ }).click();
  await expect(page.getByText('未交卷 1 次')).toBeVisible();
  await expect(page.getByText(question.content)).toHaveCount(0);
  await page.getByRole('button', { name: /数据科学 2/ }).click();
  const search = page.getByRole('searchbox');
  await search.fill('异常');
  await expect(page.getByText('异常值的检测')).toBeVisible();
  await expect(page.getByText(question.content)).toHaveCount(0);
  await search.fill('');
  await page.getByRole('checkbox', { name: /只看反复标记/ }).check();
  await expect(page.getByText('异常值的检测')).toHaveCount(0);
  await page.getByRole('button', { name: /查看题目 11/ }).click();
  await expect(page.getByRole('dialog')).toContainText(question.analysis);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /专项练习（1 题）/ }).click();
  await expect(page.locator('article[data-question-id]')).toHaveCount(1);
  expect((await readTauriInvocations(page, 'question_get_review_questions'))[0].args).toEqual({
    subject: bank.subject,
    ids: [11],
  });
});

test('active and parked drafts are included but cannot replace an active practice', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, { stats_get_marked_questions: [{ ...row, drafts: 2 }] });
  await page.addInitScript((q) => {
    const draft = {
      questions: [q],
      flagged: [11, 11, 99],
      clock: { attemptKey: 'fresh', startedAt: Date.now() },
    };
    localStorage.setItem(
      'questpilot.practice-drafts',
      JSON.stringify({
        active: draft,
        parked: [
          { ...draft, pausedAt: Date.now(), clock: { ...draft.clock, attemptKey: 'paused' } },
        ],
      }),
    );
  }, question);
  await page.goto('/#/marked');
  await expect(page.getByText('标记 4 次')).toBeVisible();
  expect((await readTauriInvocations(page, 'stats_get_marked_questions'))[0].args).toEqual({
    drafts: [
      ['fresh', 11],
      ['paused', 11],
    ],
  });
  await expect(page.getByRole('link', { name: '返回练习' })).toBeVisible();
  await expect(page.getByRole('button', { name: '练这题' })).toHaveCount(0);
});

test('an active mock exam blocks marked answer lookups', async ({ page }) => {
  await injectTauriSmokeHarness(page, { stats_get_marked_questions: marks });
  await page.addInitScript((q) => {
    const active = {
      questions: [q],
      flagged: [11],
      config: { minutes: 30, bankIds: [1] },
      deadline: Date.now() + 120000,
    };
    localStorage.setItem('questpilot.practice-drafts', JSON.stringify({ active }));
  }, question);
  await page.goto('/#/marked');
  await expect(page.getByText(/模拟机考进行中/)).toBeVisible();
  expect(await readTauriInvocations(page, 'stats_get_marked_questions')).toHaveLength(0);
  await expect(page.getByText(question.content)).toHaveCount(0);
});
