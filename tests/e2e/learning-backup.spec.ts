import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const date = '2026-12-01T08:00:00Z';
const bank = {
  id: 1,
  name: '备份示例题库',
  subject: '备份示例科目',
  createdAt: date,
  updatedAt: date,
};
const questions = [11, 12, 13].map((id) => ({
  id,
  bankId: 1,
  type: 'boolean',
  content: '备份题目 ' + id,
  answer: '正确',
  createdAt: date,
  updatedAt: date,
}));
const draft = {
  bankId: 1,
  mode: 'ordered',
  answerMode: 'paper',
  questions,
  config: null,
  deadline: null,
  flagged: [],
  checkedIds: [],
  selfAssessmentDrafts: {},
  answerTimes: {},
  clock: { attemptKey: 'backup-parked', startedAt: Date.parse(date) },
  pausedAt: Date.parse(date) + 20_000,
  userAnswers: { 11: '正确' },
};
const progress = { active: null, parked: [draft], positions: { 'backup-parked': 13 } };
const summary = {
  subjects: [bank.subject],
  banks: 1,
  questions: 3,
  attempts: 0,
  answers: 0,
  wrongQuestions: 0,
  selfAssessments: 0,
  examTemplates: 0,
  includesProgress: true,
  drafts: [
    {
      active: false,
      mode: 'ordered',
      answered: 1,
      questions: 3,
      resumeQuestion: 3,
      savedPosition: true,
    },
  ],
};
const preview = { previewId: 41, fileName: '进度.qpbackup', blockedReason: null, summary };

test('preview waits for confirmation and restored draft returns to its original question', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    preview_learning_backup: preview,
    restore_learning_data: summary,
  });
  await page.goto('/#/settings');
  await page.getByRole('button', { name: '从备份恢复' }).waitFor();
  await page.evaluate((restored) => {
    const windowWithBridge = window as unknown as {
      __TAURI_INTERNALS__: {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    };
    const bridge = windowWithBridge.__TAURI_INTERNALS__;
    const original = bridge.invoke;
    let pending = false;
    bridge.invoke = async (command, args) => {
      const result = await original(command, args);
      if (command === 'restore_learning_data') pending = true;
      if (command === 'acknowledge_practice_restore') pending = false;
      if (command === 'get_pending_practice_restore' && pending)
        return { receipt: 'import-1', progress: restored };
      return result;
    };
  }, progress);
  const open = page.getByRole('button', { name: '从备份恢复', exact: true });
  const dialog = page.getByRole('dialog', { name: '预览学习备份' });
  await open.click();
  await expect(dialog.getByText('上次停在第 3 题', { exact: false })).toBeVisible();
  await expect(dialog.getByText(bank.subject)).toBeVisible();
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toBeHidden();
  expect(await readTauriInvocations(page, 'restore_learning_data')).toHaveLength(0);
  await open.click();
  await dialog.getByRole('button', { name: '确认恢复' }).click();
  await expect(page.getByText(/恢复完成/)).toBeVisible();
  expect((await readTauriInvocations(page, 'restore_learning_data'))[0].args).toEqual({
    previewId: 41,
  });
  expect((await readTauriInvocations(page, 'acknowledge_practice_restore'))[0].args).toEqual({
    receipt: 'import-1',
  });
  await page.getByRole('link', { name: '继续恢复的练习' }).click();
  const third = page.getByRole('article', { name: '第 3 题', exact: true });
  await expect(third).toBeFocused();
  await expect(
    page
      .getByRole('article', { name: '第 1 题', exact: true })
      .getByRole('radio', { name: '正确' }),
  ).toBeChecked();
  await third.getByRole('radio', { name: '正确' }).check();
  await expect(third.getByRole('radio', { name: '正确' })).toBeChecked();
});

test('backup captures the old saved position and refuses to overwrite local drafts', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    backup_learning_data: summary,
    preview_learning_backup: preview,
  });
  await page.addInitScript((stored) => {
    localStorage.setItem(
      'questpilot.practice-drafts',
      JSON.stringify({ active: null, parked: stored.parked }),
    );
    localStorage.setItem(
      'questpilot.practice-positions',
      JSON.stringify({ ...stored.positions, stale: 99 }),
    );
  }, progress);
  await page.goto('/#/settings');
  await page.getByRole('button', { name: '备份学习数据', exact: true }).click();
  await expect(page.getByText(/备份完成/)).toBeVisible();
  const calls = await readTauriInvocations(page, 'backup_learning_data');
  expect(calls[0].args).toEqual({ progress });
  await page.getByRole('button', { name: '从备份恢复', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '预览学习备份' });
  await expect(dialog.getByRole('button', { name: '确认恢复' })).toBeDisabled();
  await expect(dialog.getByText(/当前设备已有未交卷、已暂存或待保存的练习/)).toBeVisible();
});

test('startup finishes a committed recovery without overwriting already recovered progress', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    get_pending_practice_restore: { receipt: 'import-1', progress },
  });
  await page.addInitScript((stored) => {
    localStorage.setItem(
      'questpilot.practice-drafts',
      JSON.stringify({
        ...stored,
        positions: { 'backup-parked': 12 },
        restoredReceipt: 'import-1',
      }),
    );
  }, progress);
  await page.goto('/#/dashboard');
  await expect(page.getByText('上次停在第 2 题')).toBeVisible();
  expect((await readTauriInvocations(page, 'acknowledge_practice_restore'))[0].args).toEqual({
    receipt: 'import-1',
  });
});
