import { expect, test, type Page } from '@playwright/test';
import { injectTauriSmokeHarness } from './helpers/tauri-mock';

const timestamp = '2026-11-28T12:00:00.000Z';
const bank = {
  id: 1,
  name: '作业二',
  description: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};

const judgement = {
  bankId: bank.id,
  type: 'boolean',
  options: null,
  answer: '正确',
  analysis: null,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const setup = async (page: Page, questions: unknown[]) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: [bank],
    question_get_by_bank_id: {
      data: questions,
      total: questions.length,
      page: 1,
      pageSize: 1000,
      totalPages: 1,
    },
  });
  await page.goto('/#/practice');
  await page.getByRole('button', { name: '开始练习' }).click();
};

test('home resumes question 18 and preserves answers when the app is reopened', async ({
  page,
}) => {
  const questions = Array.from({ length: 59 }, (_, index) => ({
    ...judgement,
    id: index + 1,
    content: '作业二练习题 ' + (index + 1),
  }));
  await setup(page, questions);
  const before = page.getByRole('article', { name: '第 18 题', exact: true });
  await page.getByRole('button', { name: /^跳到第 18 题/ }).click();
  await before.getByRole('radio', { name: '正确' }).check();

  await page.goto('/#/dashboard');
  await page.reload();
  const resume = page.getByRole('link', { name: '继续上次练习' });
  await expect(resume).toBeVisible();
  await expect(page.getByText('上次停在第 18 题')).toBeVisible();
  await expect(page.getByText('已答 1 / 59 题')).toBeVisible();
  await resume.click();
  await expect(before).toBeFocused();
  await expect(before.getByRole('radio', { name: '正确' })).toBeChecked();

  const pane = page.getByRole('region', { name: '整卷题目' });
  await pane.evaluate((element) => {
    const target = element.querySelector('#practice-question-28')!;
    element.scrollTop +=
      target.getBoundingClientRect().top - element.getBoundingClientRect().top - 8;
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Object.values(
            JSON.parse(localStorage.getItem('questpilot.practice-positions') ?? '{}'),
          )[0],
      ),
    )
    .toBe(28);
  await page.goto('/#/dashboard');
  await expect(page.getByText('上次停在第 28 题')).toBeVisible();
});

test('the result filters retain original question numbers and focus the selected paper question', async ({
  page,
}) => {
  const questions = [
    { ...judgement, id: 1, content: '答错的判断题' },
    { ...judgement, id: 2, content: '答对但待回看的判断题' },
    { ...judgement, id: 3, type: 'coding', content: '写出代码', answer: 'print(1)' },
    { ...judgement, id: 4, content: '未作答的判断题' },
  ];
  await setup(page, questions);
  const pane = page.getByRole('region', { name: '整卷题目' });
  await pane
    .getByRole('article', { name: '第 1 题', exact: true })
    .getByRole('radio', { name: '错误' })
    .check();
  await pane
    .getByRole('article', { name: '第 2 题', exact: true })
    .getByRole('radio', { name: '正确' })
    .check();
  await page.getByRole('button', { name: '标记第 2 题待回看' }).click();
  await page.getByRole('textbox', { name: '代码和手推输出' }).fill('print(2)');
  await page.getByRole('button', { name: '提交练习', exact: true }).click();
  await page.getByRole('button', { name: '确认提交' }).click();

  const filters = page.getByRole('group', { name: '筛选复盘题目' });
  const list = page.getByRole('list', { name: '复盘题目' });
  const checkFilter = async (name: string, number: number) => {
    await filters.getByRole('button', { name: name + ' 1', exact: true }).click();
    await expect(list.getByRole('button')).toHaveCount(1);
    return list.getByRole('button', { name: '查看第 ' + number + ' 题', exact: true });
  };
  await expect(await checkFilter('错题', 1)).toBeVisible();
  await expect(await checkFilter('待回看', 2)).toBeVisible();
  await expect(await checkFilter('漏答', 4)).toBeVisible();
  const selfReview = await checkFilter('待自评', 3);
  await selfReview.click();
  const coding = pane.getByRole('article', { name: '第 3 题', exact: true });
  await expect(coding).toBeFocused();
  await coding.getByRole('spinbutton', { name: /自评得分/ }).fill('0.5');
  await coding.getByRole('button', { name: '保存自评' }).click();
  await expect(coding.getByText('已保存', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回成绩' }).click();
  await expect(filters.getByRole('button', { name: '待自评 0', exact: true })).toBeFocused();
  await expect(page.getByText('当前没有符合这个筛选条件的题目。')).toBeVisible();

  await filters.getByRole('button', { name: '错题 2', exact: true }).click();
  await expect(list.getByRole('button')).toHaveCount(2);
  const first = list.getByRole('button', { name: '查看第 1 题', exact: true });
  await first.click();
  await expect(pane.getByRole('article', { name: '第 1 题', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '返回成绩' }).click();
  await expect(first).toBeFocused();
  await page.goto('/#/dashboard');
  await expect(page.getByRole('link', { name: '继续上次练习' })).toHaveCount(0);
});
