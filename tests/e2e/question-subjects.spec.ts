import { expect, test } from '@playwright/test';
import { injectTauriMock } from './helpers/tauri-mock';

test('subject dropdown keeps one compact bank list and stays selected after returning', async ({
  page,
}) => {
  const date = '2026-12-01T00:00:00Z';
  const highPerformance = '高性能框架';
  const dataScience = '数据科学导论';
  const base = { createdAt: date, updatedAt: date, questionCount: 12 };
  const banks = [
    {
      ...base,
      id: 1,
      name: '作业一',
      subject: dataScience,
      chapter: '数据预处理',
      description: null,
    },
    {
      ...base,
      id: 2,
      name: 'Spring Boot',
      subject: highPerformance,
      chapter: 'Spring Boot',
      description: '来自选择题题库',
    },
    {
      ...base,
      id: 3,
      name: 'Spring AOP',
      subject: highPerformance,
      chapter: 'Spring AOP',
      description: '来自选择题题库',
    },
    { ...base, id: 4, name: '旧题库', subject: null, chapter: null, description: null },
  ];
  await page.setViewportSize({ width: 900, height: 680 });
  await injectTauriMock(page, { question_bank_get_all: banks });
  await page.goto('/#/question-preview');
  const subject = page.getByRole('combobox', { name: '筛选科目', exact: true });
  await subject.selectOption(highPerformance);
  const region = page.getByRole('region', { name: highPerformance, exact: true });
  await expect(region.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('button', { name: '作业一', exact: true })).toHaveCount(0);
  await expect(
    region.getByText('Spring Boot', { exact: true }).filter({ visible: true }),
  ).toHaveCount(1);
  expect(
    await region
      .getByRole('article')
      .first()
      .evaluate((card) => card.getBoundingClientRect().height),
  ).toBeLessThan(110);
  expect(await region.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    1,
  );

  await region.getByRole('button', { name: 'Spring Boot', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '返回题库列表' }).click();
  await expect(subject).toHaveValue(highPerformance);
  await page.reload();
  await expect(subject).toHaveValue(highPerformance);
  await expect(region.getByRole('article')).toHaveCount(2);

  await page.goto('/#/question-preview?bankId=4');
  await page.getByRole('button', { name: '返回题库列表' }).click();
  await expect(subject).toHaveValue('');
  await expect(page.getByRole('button', { name: '旧题库', exact: true })).toBeVisible();
  await expect(region).toHaveCount(0);
});

test('creates an empty subject, prefills its bank form, and renames subjects with existing banks', async ({
  page,
}) => {
  const bank = {
    id: 8,
    name: '作业二',
    subject: '数据科学',
    chapter: '数据预处理',
    description: null,
    questionCount: 2,
    createdAt: '2026-11-20T00:00:00Z',
    updatedAt: '2026-11-20T00:00:00Z',
  };
  await injectTauriMock(page, {
    question_bank_get_all: [bank],
    question_bank_get_subjects: [bank.subject],
  });
  await page.goto('/#/question-preview');
  await expect(page.getByRole('heading', { name: '数据科学', exact: true })).toBeVisible();
  await page.evaluate((originalBank) => {
    const runtime = (
      window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    const invoke = runtime.invoke;
    const subjects = [originalBank.subject];
    runtime.invoke = async (command, args = {}) => {
      if (command === 'question_bank_get_subjects') return [...subjects];
      if (command === 'question_bank_get_all') return [{ ...originalBank }];
      if (command === 'question_bank_create_subject') {
        const name = String(args.name);
        if (subjects.includes(name)) throw new Error('这个科目名称已存在');
        subjects.push(name);
        return null;
      }
      if (command === 'question_bank_rename_subject') {
        const name = String(args.name);
        const current = String(args.currentName);
        if (subjects.includes(name)) throw new Error('这个科目名称已存在');
        const index = subjects.indexOf(current);
        if (index === -1) throw new Error('原科目不存在');
        subjects[index] = name;
        if (originalBank.subject === current) originalBank.subject = name;
        return null;
      }
      return invoke(command, args);
    };
  }, bank);

  await page.getByRole('button', { name: '新建科目', exact: true }).click();
  const creation = page.getByRole('dialog', { name: '新建科目' });
  await expect(creation.getByRole('textbox', { name: '科目名称' })).toBeFocused();
  await creation.getByRole('textbox', { name: '科目名称' }).fill('高等数学');
  await creation.getByRole('button', { name: '创建科目' }).click();
  await expect(page.getByRole('heading', { name: '高等数学', exact: true })).toBeVisible();
  await expect(page.getByText('该科目还没有题库。')).toBeVisible();

  await page.getByRole('button', { name: '在 高等数学 建题库' }).click();
  const newBank = page.getByRole('dialog', { name: '新建题库' });
  await expect(newBank.getByRole('combobox', { name: '科目', exact: true })).toHaveValue(
    '高等数学',
  );
  await expect(newBank.locator('datalist option[value="高等数学"]')).toHaveCount(1);
  await newBank.getByRole('button', { name: '取消' }).click();

  const subjectFilter = page.getByRole('combobox', { name: '筛选科目' });
  await expect(subjectFilter).toHaveValue('高等数学');
  await subjectFilter.selectOption('数据科学');
  await page.getByRole('button', { name: '修改科目 数据科学', exact: true }).click();
  const rename = page.getByRole('dialog', { name: '修改科目' });
  await expect(rename.getByText('1 个题库', { exact: false })).toBeVisible();
  const name = rename.getByRole('textbox', { name: '科目名称' });
  await name.fill('高等数学');
  await rename.getByRole('button', { name: '保存名称' }).click();
  await expect(rename.getByText('这个科目名称已存在')).toBeVisible();
  await name.fill('数据科学导论');
  await rename.getByRole('button', { name: '保存名称' }).click();
  const updated = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: '数据科学导论', exact: true }) })
    .first();
  await expect(subjectFilter).toHaveValue('数据科学导论');
  await expect(updated.getByRole('heading', { name: '数据预处理' })).toBeVisible();
  await expect(updated.getByText('作业二')).toBeVisible();
  await expect(page.getByRole('heading', { name: '数据科学', exact: true })).toHaveCount(0);
});
