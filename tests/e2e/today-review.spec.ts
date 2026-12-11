import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const timestamp = '2026-11-29T00:00:00Z';
const science = {
  id: 1,
  name: '作业一',
  subject: '数据科学导论',
  createdAt: timestamp,
  updatedAt: timestamp,
};
const math = {
  id: 2,
  name: '练习一',
  subject: '线性代数',
  createdAt: timestamp,
  updatedAt: timestamp,
};
const today = [
  {
    questionId: 11,
    subject: science.subject,
    bankName: science.name,
    content: '缺失值的处理方式。',
    wrongSinceCorrect: 2,
    unanswered: false,
    flagged: false,
  },
  {
    questionId: 12,
    subject: science.subject,
    bankName: science.name,
    content: '如何识别异常点？',
    wrongSinceCorrect: 0,
    unanswered: true,
    flagged: false,
  },
  {
    questionId: 13,
    subject: science.subject,
    bankName: science.name,
    content: '如何比较相对离散程度？',
    wrongSinceCorrect: 0,
    unanswered: false,
    flagged: true,
  },
  {
    questionId: 21,
    subject: math.subject,
    bankName: math.name,
    content: '零向量是否线性无关？',
    wrongSinceCorrect: 0,
    unanswered: false,
    flagged: true,
  },
];
const questions = today.map((row) => ({
  id: row.questionId,
  bankId: row.subject === science.subject ? science.id : math.id,
  type: 'boolean',
  content: row.content,
  options: null,
  answer: '正确',
  analysis: null,
  createdAt: timestamp,
  updatedAt: timestamp,
}));
const bankQuestions = {
  data: questions.filter((question) => question.bankId === science.id),
  total: 3,
  page: 1,
  pageSize: 100,
  totalPages: 1,
};

test.use({ deviceScaleFactor: 1.75, viewport: { width: 1463, height: 867 } });

test('today review lists reasons by subject and refreshes the queue after a saved attempt', async ({
  page,
}, testInfo) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [science, math],
    stats_get_today_review: today,
  });
  await page.goto('/#/dashboard');
  expect(await page.evaluate(() => devicePixelRatio)).toBe(1.75);
  const panel = page.getByRole('region', { name: '今日待复习' });
  const scienceGroup = panel.getByRole('region', { name: science.subject });
  await expect(scienceGroup.getByText('反复答错 2 次')).toBeVisible();
  await expect(scienceGroup.getByText('上次漏答')).toBeVisible();
  await expect(scienceGroup.getByText('待回看', { exact: true })).toBeVisible();
  await expect(panel.getByRole('region', { name: math.subject })).toBeVisible();
  await expect
    .poll(() => panel.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1);
  await page.screenshot({
    path: testInfo.outputPath('today-review-175.png'),
    animations: 'disabled',
  });

  await page.evaluate(
    ({ today, questions }) => {
      type Attempt = {
        questions: { questionId: number; isCorrect: boolean; snapshot: { flagged: boolean } }[];
      };
      const internal = (
        window as unknown as {
          __TAURI_INTERNALS__: {
            invoke: (cmd: string, args?: { id?: number; attempt?: Attempt }) => Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__;
      const original = internal.invoke;
      const completed = new Set<number>();
      internal.invoke = async (cmd, args) => {
        const result = await original(cmd, args);
        if (cmd === 'question_get_by_id')
          return questions.find((entry) => entry.id === args?.id) ?? null;
        if (cmd === 'practice_save_attempt') {
          for (const row of args?.attempt?.questions ?? []) {
            if (row.isCorrect && !row.snapshot.flagged) completed.add(row.questionId);
          }
        }
        if (cmd === 'stats_get_today_review')
          return today.filter((row) => !completed.has(row.questionId));
        return result;
      };
    },
    { today, questions },
  );

  await scienceGroup.getByRole('link', { name: /开始复习/ }).click();
  await expect(page.getByRole('heading', { name: '复习卷' })).toBeVisible();
  const paper = page.getByRole('region', { name: '整卷题目' });
  const articles = paper.getByRole('article');
  await expect(articles).toHaveCount(3);
  await expect(articles.first()).toContainText(today[0].content);
  for (const article of await articles.all())
    await article.getByRole('radio', { name: '正确' }).check();
  await page.getByRole('button', { name: '提交练习', exact: true }).click();
  await page.getByRole('button', { name: '确认提交' }).click();
  await expect
    .poll(() => readTauriInvocations(page, 'practice_save_attempt'))
    .toMatchObject([
      {
        args: {
          attempt: {
            mode: 'review',
            status: 'submitted',
            questions: [
              { questionId: 11, isCorrect: true },
              { questionId: 12, isCorrect: true },
              { questionId: 13, isCorrect: true },
            ],
          },
        },
      },
    ]);
  await page.getByRole('link', { name: '返回今日复习' }).click();
  await expect(scienceGroup).toHaveCount(0);
  await expect(panel.getByRole('region', { name: math.subject })).toBeVisible();
  await expect
    .poll(async () => (await readTauriInvocations(page, 'stats_get_today_review')).length)
    .toBeGreaterThan(1);
});

test('today review preserves the existing unanswered practice draft', async ({ page }) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [science],
    question_get_by_bank_id: bankQuestions,
    stats_get_today_review: today,
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: '开始练习' }).click();
  await page
    .getByRole('region', { name: '整卷题目' })
    .getByRole('radio', { name: '正确' })
    .first()
    .check();
  await page.getByRole('link', { name: '首页', exact: true }).click();
  const panel = page.getByRole('region', { name: '今日待复习' });
  await expect(panel.getByText('先暂存或结束当前练习，再开始今日复习。')).toBeVisible();
  await expect(panel.getByRole('link', { name: /开始复习/ })).toHaveCount(0);
  await page.getByRole('link', { name: '继续上次练习' }).click();
  await expect(
    page.getByRole('region', { name: '整卷题目' }).getByRole('radio', { name: '正确' }).first(),
  ).toBeChecked();
});
