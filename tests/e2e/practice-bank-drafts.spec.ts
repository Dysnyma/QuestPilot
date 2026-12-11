import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const date = '2026-11-30T09:00:00Z';
test.use({ timezoneId: 'Asia/Shanghai' });
const first = {
  id: 1,
  name: '作业一',
  description: null,
  subject: '数据科学',
  createdAt: date,
  updatedAt: date,
};
const second = { ...first, id: 2, name: '作业二' };
const rows = (bankId: number) =>
  [1, 2, 3].map((number) => ({
    id: bankId * 10 + number,
    bankId,
    type: 'boolean',
    content: '题库 ' + bankId + ' · 题目 ' + number,
    options: null,
    answer: '正确',
    analysis: '题目解析',
    createdAt: date,
    updatedAt: date,
  }));
const paged = (bankId: number) => ({
  data: rows(bankId),
  total: 3,
  page: 1,
  pageSize: 100,
  totalPages: 1,
});

test('parked banks restore independent answers and positions without counting paused time', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 850 });
  await page.clock.install({ time: new Date(date) });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [first, second],
    question_get_by_bank_id: paged(1),
  });
  await page.goto('/#/practice');
  await page.getByRole('heading', { name: second.name }).waitFor();
  await page.evaluate((alternate) => {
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
      return command === 'question_get_by_bank_id' && args?.bankId === 2 ? alternate : result;
    };
  }, paged(2));
  const card = (name: string) =>
    page.getByRole('article').filter({
      has: page.getByRole('heading', { name, exact: true }),
    });
  const bank1 = card(first.name);
  const bank2 = card(second.name);
  const paper = page.getByRole('region', { name: '整卷题目' });
  const question = (number: number) =>
    paper.getByRole('article', { name: '第 ' + number + ' 题', exact: true });
  const pause = page.getByRole('button', { name: '暂存换题库' });

  await bank1.getByRole('button', { name: '开始练习' }).click();
  await page.getByRole('button', { name: /^跳到第 2 题/ }).click();
  await question(2).getByRole('radio', { name: '正确', exact: true }).check();
  await pause.click();
  await expect(bank1.getByText('已答 1 / 3 · 停在第 2 题')).toBeVisible();
  await bank2.getByRole('button', { name: '开始练习' }).click();
  await page.getByRole('button', { name: /^跳到第 3 题/ }).click();
  await question(3).getByRole('radio', { name: '错误', exact: true }).check();
  await pause.click();
  await expect(bank2.getByText('已答 1 / 3 · 停在第 3 题')).toBeVisible();
  expect(await readTauriInvocations(page, 'practice_save_attempt')).toHaveLength(0);

  await page.clock.fastForward(3_600_000);
  await page.goto('/#/dashboard');
  await page.reload();
  await page.getByRole('link', { name: '继续上次练习' }).click();
  await expect(question(3)).toBeFocused();
  await expect(question(3)).toContainText('题库 2 · 题目 3');
  await expect(question(3).getByRole('radio', { name: '错误', exact: true })).toBeChecked();
  await pause.click();
  await bank1.getByRole('button', { name: '继续练习' }).click();
  await expect(question(2)).toBeFocused();
  await expect(question(2)).toContainText('题库 1 · 题目 2');
  await expect(question(2).getByRole('radio', { name: '正确', exact: true })).toBeChecked();
  await page.getByRole('button', { name: '提交练习', exact: true }).click();
  await page.getByRole('button', { name: '确认提交', exact: true }).click();
  await expect(page.getByText('练习完成', { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await readTauriInvocations(page, 'practice_save_attempt')).length)
    .toBe(1);
  const [saved] = await readTauriInvocations(page, 'practice_save_attempt');
  const attempt = saved.args.attempt as { durationMs: number };
  expect(attempt.durationMs).toBeLessThan(300_000);
  await page.getByRole('button', { name: '重新选择' }).click();
  await expect(bank1.getByRole('button', { name: '开始练习' })).toBeVisible();
  await expect(bank2.getByRole('button', { name: '继续练习' })).toBeVisible();
});

test('legacy practice drafts keep their last question when first parked', async ({ page }) => {
  await injectTauriSmokeHarness(page, { question_bank_get_all: [first] });
  await page.addInitScript(
    ({ questions, timestamp }) => {
      if (localStorage.getItem('questpilot.practice-drafts')) return;
      localStorage.setItem(
        'questpilot.exam-draft',
        JSON.stringify({
          config: null,
          deadline: null,
          mode: 'ordered',
          answerMode: 'paper',
          bankId: 1,
          questions,
          userAnswers: { 13: '正确' },
          flagged: [],
          clock: { attemptKey: 'legacy-practice', startedAt: Date.parse(timestamp) },
          answerTimes: {},
        }),
      );
      localStorage.setItem(
        'questpilot.practice-position',
        JSON.stringify({
          attemptKey: 'legacy-practice',
          questionId: 13,
        }),
      );
    },
    { questions: rows(1), timestamp: date },
  );
  await page.goto('/#/practice');
  const question = page.getByRole('article', { name: '第 3 题', exact: true });
  await expect(question).toBeFocused();
  await expect(question.getByRole('radio', { name: '正确', exact: true })).toBeChecked();
  await page.getByRole('button', { name: '暂存换题库' }).click();
  await page.reload();
  await expect(page.getByText('已答 1 / 3 · 停在第 3 题')).toBeVisible();
  await page.getByRole('button', { name: '继续练习', exact: true }).click();
  await expect(question).toBeFocused();
  await expect(question.getByRole('radio', { name: '正确', exact: true })).toBeChecked();
});

test('parked attempts show their exact save times and delete only the selected draft', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, { question_bank_get_all: [first, second] });
  await page.addInitScript(
    ({ questions }) => {
      if (localStorage.getItem('questpilot.practice-drafts')) return;
      const timestamp = Date.parse('2026-12-01T08:01:01Z');
      const parked = ['bank-draft', 'merged-first', 'merged-second'].map((key, index) => ({
        config: null,
        deadline: null,
        mode: 'ordered',
        bankId: index ? null : 1,
        scope: index ? { merge: { subject: '数据科学', bankIds: [1, 2] } } : undefined,
        questions,
        userAnswers: { 11: '正确' },
        clock: { attemptKey: key, startedAt: timestamp - 60_000 },
        pausedAt: timestamp - index * 1000,
      }));
      localStorage.setItem('questpilot.practice-drafts', JSON.stringify({ active: null, parked }));
      localStorage.setItem(
        'questpilot.practice-positions',
        JSON.stringify({ 'bank-draft': 12, 'merged-first': 13, 'merged-second': 11 }),
      );
    },
    { questions: rows(1) },
  );
  await page.goto('/#/practice');
  const card = page.getByRole('article').filter({ hasText: '作业一' });
  const list = page.getByRole('listitem').filter({ hasText: '数据科学合练' });
  const selected = list.filter({ hasText: '2026-12-01 16:01:00' });
  const survivor = list.filter({ hasText: '2026-12-01 16:00:59' });
  const dialog = page.getByRole('alertdialog', { name: '删除这次暂存练习？' });
  const remove = (entry: typeof card) => entry.getByRole('button', { name: '删除暂存' });
  await expect(card.getByText('2026-12-01 16:01:01')).toBeVisible();
  await expect(survivor).toBeVisible();
  await remove(selected).click();
  await expect(dialog.getByText('2026-12-01 16:01:00')).toBeVisible();
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(remove(selected)).toBeFocused();

  await remove(selected).click();
  await dialog.getByRole('button', { name: '确认删除' }).click();
  await expect(list).toHaveCount(1);
  await expect(survivor.getByRole('button', { name: '继续练习' })).toBeVisible();
  await remove(card).click();
  await dialog.getByRole('button', { name: '确认删除' }).click();
  await expect(card.getByRole('button', { name: '开始练习' })).toBeVisible();
  expect(await readTauriInvocations(page, 'practice_save_attempt')).toHaveLength(0);
  await page.reload();
  await expect(card.getByRole('button', { name: '开始练习' })).toBeVisible();
  await expect(list).toHaveCount(1);
  await expect(survivor).toContainText('已答 1 / 3 · 停在第 1 题');
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('questpilot.practice-positions')!)),
  ).toEqual({ 'merged-second': 11 });
});
