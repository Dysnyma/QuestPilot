import { expect, test } from '@playwright/test';
import { injectTauriSmokeHarness, readTauriInvocations } from './helpers/tauri-mock';

const now = '2026-11-28T00:00:00Z';
const banks = [
  {
    id: 1,
    name: '作业一',
    subject: '数据科学导论',
    chapter: '第 1 章',
    description: null,
    createdAt: now,
    updatedAt: now,
  },
  { id: 2, name: '旧题库', description: null, createdAt: now, updatedAt: now },
];

test('dashboard cards align by row and fit large metrics at every desktop width', async ({
  page,
}, testInfo) => {
  await injectTauriSmokeHarness(page, {
    stats_get_dashboard: {
      totalQuestions: 123456789,
      todayQuestions: 9988,
      weekQuestions: 54321,
      completedAttempts: 156,
      typeDistribution: [],
    },
  });
  for (const width of [900, 1280, 1600]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto('/#/dashboard');
    const cards = page.locator('.dashboard-metric');
    await expect(cards).toHaveCount(4);
    await expect(cards.first().locator('dd')).toHaveText('123,456,789');
    const geometry = await cards.evaluateAll((items) =>
      items.map((item) => {
        const card = item.getBoundingClientRect();
        const title = item.querySelector('dt')!.getBoundingClientRect();
        const metric = item.querySelector('dd')!;
        const value = metric.getBoundingClientRect();
        return {
          y: card.y,
          titleOffset: title.y - card.y,
          valueOffset: value.y - card.y,
          height: card.height,
          fits:
            value.bottom <= card.bottom &&
            metric.scrollWidth <= metric.clientWidth + 1 &&
            title.right <= card.right,
          shadow: getComputedStyle(item).boxShadow,
        };
      }),
    );
    expect(new Set(geometry.map((card) => card.y)).size).toBe(width === 900 ? 2 : 1);
    for (const card of geometry) {
      expect(card.fits).toBe(true);
      expect(card.shadow).toBe('none');
      expect(card.titleOffset).toBeCloseTo(geometry[0].titleOffset, 0);
      expect(card.valueOffset).toBeCloseTo(geometry[0].valueOffset, 0);
      expect(card.height).toBeCloseTo(geometry[0].height, 0);
    }
    if (width === 1280)
      await page.screenshot({
        path: testInfo.outputPath('dashboard-1280.png'),
        animations: 'disabled',
      });
  }
});

test.describe('dashboard at 175% device scaling', () => {
  test.use({ deviceScaleFactor: 1.75, viewport: { width: 1463, height: 867 } });

  for (const theme of ['light', 'dark'] as const) {
    test('shows readable metrics and both charts in ' + theme, async ({ page }, testInfo) => {
      await injectTauriSmokeHarness(page, {
        settings_get_theme: theme,
        question_bank_get_all: banks,
        stats_get_dashboard: {
          totalQuestions: 79,
          todayQuestions: 12,
          weekQuestions: 35,
          completedAttempts: 8,
          typeDistribution: [],
        },
        stats_get_type_distribution: [
          { type: 'single', count: 42 },
          { type: 'multiple', count: 25 },
          { type: 'coding', count: 12 },
        ],
        practice_get_records: [
          { accuracy: 88, total: 25, correct: 22, createdAt: '2026-11-27T00:00:00Z' },
          { accuracy: 72, total: 25, correct: 18, createdAt: '2026-11-26T00:00:00Z' },
          { accuracy: 60, total: 20, correct: 12, createdAt: '2026-11-25T00:00:00Z' },
        ],
      });
      await page.goto('/#/dashboard');
      expect(await page.evaluate(() => devicePixelRatio)).toBe(1.75);
      const trend = page.getByRole('group', { name: '练习正确率折线图' });
      const distribution = page.getByRole('group', { name: '题型分布环形图' });
      await expect(trend.locator('.recharts-line-curve')).toBeVisible();
      await expect(trend.getByText('100%', { exact: true })).toBeVisible();
      await expect(trend.getByText('0%', { exact: true })).toBeVisible();
      await expect(trend.locator('linearGradient')).toHaveCount(0);
      await expect(distribution.locator('.recharts-sector')).toHaveCount(3);
      await expect(
        page.getByRole('list', { name: '题型数量和占比' }).getByText('53.2%'),
      ).toBeVisible();
      const [first, second] = await page.locator('.dashboard-chart').all();
      expect((await first.boundingBox())!.y).toBeCloseTo((await second.boundingBox())!.y, 0);
      await expect
        .poll(() =>
          page.locator('.dashboard-page').evaluate((node) => node.scrollWidth - node.clientWidth),
        )
        .toBeLessThanOrEqual(1);
      await page.screenshot({
        path: testInfo.outputPath('dashboard-175.png'),
        animations: 'disabled',
      });
    });
  }
});

test('banks are grouped by subject and chapter and all import methods share a route', async ({
  page,
}) => {
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: banks,
    question_bank_create: banks[0],
  });
  await page.goto('/#/question-preview');
  await expect(page.getByRole('heading', { name: '数据科学导论' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '第 1 章' })).toBeVisible();
  const subjectFilter = page.getByRole('combobox', { name: '筛选科目' });
  await expect(page.getByRole('button', { name: '旧题库', exact: true })).toHaveCount(0);
  await subjectFilter.selectOption({ label: '未分类题库' });
  await expect(page.getByRole('button', { name: '旧题库', exact: true })).toBeVisible();
  await subjectFilter.selectOption('数据科学导论');
  await page.getByRole('button', { name: '新建题库' }).click();
  await page.getByPlaceholder('请输入题库名称').fill('新的习题');
  await page.getByLabel('科目', { exact: true }).fill('数据科学导论');
  await page.getByLabel('章节', { exact: true }).fill('第 2 章');
  await page.getByRole('button', { name: '创建', exact: true }).click();
  await expect
    .poll(() => readTauriInvocations(page, 'question_bank_create'))
    .toMatchObject([
      { args: { data: { name: '新的习题', subject: '数据科学导论', chapter: '第 2 章' } } },
    ]);

  await page.goto('/#/csv-import?bankId=1');
  const methods = page.getByRole('navigation', { name: '导入方式' });
  await expect(methods).toBeVisible();
  await expect(page).toHaveURL(/\/import\/csv\?bankId=1$/);
  await expect(page.getByLabel('目标题库')).toHaveValue('1');
  await methods.getByRole('link', { name: '学习通' }).click();
  await expect(page.getByRole('heading', { name: '学习通导入' })).toBeVisible();
  await methods.getByRole('link', { name: 'AI / JSON / TOML' }).click();
  await expect(page).toHaveURL(/\/import\/structured\?bankId=1$/);
  await methods.getByRole('link', { name: '手动录入' }).click();
  await expect(page).toHaveURL(/\/import\/manual\?bankId=1$/);
});

test('ordered practice and study display the entire 192-question bank', async ({ page }) => {
  const data = Array.from({ length: 192 }, (_, index) => ({
    id: 192 - index,
    bankId: 1,
    type: 'short',
    content: '习题内容 ' + (192 - index),
    options: null,
    answer: '参考答案 ' + (192 - index),
    analysis: null,
    createdAt: now,
    updatedAt: now,
  }));
  await injectTauriSmokeHarness(page, {
    question_bank_get_all: banks,
    question_get_by_bank_id: { data, total: 192, page: 1, pageSize: 1000, totalPages: 1 },
    wrong_book_get_items: {
      data: data.slice(0, 2).map((question) => ({ question })),
      total: 2,
      page: 1,
      pageSize: 1000,
      totalPages: 1,
    },
  });
  await page.goto('/#/practice');
  await page.getByLabel('筛选科目').selectOption('数据科学导论');
  await page.getByLabel('筛选章节').selectOption('第 1 章');
  await expect(page.getByRole('heading', { name: '旧题库' })).toHaveCount(0);
  await page.getByRole('button', { name: /开始练习/ }).click();
  await expect(page.getByRole('article')).toHaveCount(192);
  await expect(page.getByRole('article').first()).toContainText('习题内容 1');
  await expect(page.getByRole('article').last()).toContainText('习题内容 192');
  await expect(page.getByText('参考答案 1', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '暂存换题库' }).click();
  await page.getByRole('button', { name: '背题模式' }).click();
  await page
    .getByRole('button', { name: /开始练习/ })
    .first()
    .click();
  await expect(page.getByRole('article')).toHaveCount(192);
  await expect(page.getByText('参考答案 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '返回题库选择' }).click();
  await page.getByRole('button', { name: '错题重练' }).click();
  await page
    .getByRole('button', { name: /开始练习/ })
    .first()
    .click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: '错题重练' })).toBeVisible();
});

test('practice and exam group bank selection by subject', async ({ page }) => {
  const catalog = [
    ...banks,
    { ...banks[0], id: 3, name: '作业二', chapter: '第 2 章' },
    { ...banks[0], id: 4, name: '概率练习', subject: '高等数学', chapter: null },
  ];
  await injectTauriSmokeHarness(page, { question_bank_get_all: catalog });
  await page.goto('/#/practice');
  const science = page.getByRole('region', { name: '数据科学导论', exact: true });
  const math = page.getByRole('region', { name: '高等数学', exact: true });
  const uncategorized = page.getByRole('region', { name: '未分类', exact: true });
  const scope = page.getByRole('region', { name: '题库范围', exact: true });
  const filter = scope.getByRole('combobox', { name: '筛选科目' });
  await expect(filter).toHaveValue(/^subject:/);
  await expect(uncategorized).toHaveCount(0);
  expect((await scope.boundingBox())!.y).toBeLessThan(
    (await page.getByRole('group', { name: '练习方式' }).boundingBox())!.y,
  );
  await filter.selectOption({ label: '数据科学导论' });
  await expect(science.getByRole('article').filter({ hasText: '作业一' })).toContainText('第 1 章');
  await expect(science.getByRole('article').filter({ hasText: '作业二' })).toContainText('第 2 章');
  await expect(science.getByRole('button', { name: '开始练习' })).toHaveCount(2);
  await expect(math).toHaveCount(0);
  const chapter = scope.getByRole('combobox', { name: '筛选章节' });
  await chapter.selectOption('第 2 章');
  await expect(science.getByRole('heading', { name: '作业二' })).toBeVisible();
  await expect(science.getByRole('heading', { name: '作业一' })).toHaveCount(0);
  await expect(math).toHaveCount(0);
  await filter.selectOption({ label: '高等数学' });
  await expect(chapter).toHaveValue('');
  await expect(math.getByRole('heading', { name: '概率练习' })).toBeVisible();
  await expect(science).toHaveCount(0);
  await filter.selectOption({ label: '数据科学导论' });
  await page.getByRole('button', { name: '模拟机考', exact: true }).click();
  await expect(filter).toHaveValue('subject:数据科学导论');
  await page
    .getByRole('group', { name: '数据科学导论' })
    .getByRole('checkbox', { name: '作业二' })
    .check();
  await expect(page.getByRole('group', { name: '高等数学' })).toHaveCount(0);
  await page.getByRole('combobox', { name: '筛选科目' }).selectOption({ label: '全部科目' });
  await page
    .getByRole('group', { name: '高等数学' })
    .getByRole('checkbox', { name: '概率练习' })
    .check();
  await expect(
    page.getByRole('group', { name: '未分类' }).getByRole('checkbox', { name: '旧题库' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: '开始机考' })).toBeEnabled();
  await page.reload();
  await expect(filter).toHaveValue('all');
  await expect(uncategorized.getByRole('heading', { name: '旧题库' })).toBeVisible();
  await filter.selectOption({ label: '未归类的题库' });
  await expect(science).toHaveCount(0);
  await expect(math).toHaveCount(0);
});

test('practice uses the same responsive grid for banks with and without chapters', async ({
  page,
}) => {
  const titles = [
    'Spring AOP',
    'Spring Boot',
    'Spring Cloud',
    'Spring Data JPA',
    'Spring MVC',
    'Spring 容器',
    'Spring 事务',
  ];
  const catalog = [
    ...titles.map((name, index) => ({
      ...banks[0],
      id: index + 10,
      subject: '高性能框架',
      name,
      chapter: name,
    })),
    ...titles.map((_, index) => ({
      ...banks[0],
      id: index + 20,
      subject: '计算机接口技术',
      name: '自测' + (index + 2),
      chapter: null,
    })),
  ];
  await page.setViewportSize({ width: 1500, height: 900 });
  await injectTauriSmokeHarness(page, { question_bank_get_all: catalog });
  await page.goto('/#/practice?allSubjects=1');

  const hpf = page.getByRole('region', { name: '高性能框架', exact: true });
  const hardware = page.getByRole('region', { name: '计算机接口技术', exact: true });
  const columns = (region: typeof hpf) =>
    region
      .getByRole('article')
      .evaluateAll(
        (articles) =>
          new Set(
            articles.slice(0, 3).map((article) => Math.round(article.getBoundingClientRect().x)),
          ).size,
      );
  for (const region of [hpf, hardware]) {
    await expect(region.getByRole('article')).toHaveCount(7);
    await expect.poll(() => columns(region)).toBe(3);
  }
  await expect(hpf.getByText('Spring Boot', { exact: true }).filter({ visible: true })).toHaveCount(
    1,
  );

  await page.setViewportSize({ width: 1100, height: 850 });
  await expect.poll(() => columns(hpf)).toBe(2);
  await expect.poll(() => columns(hardware)).toBe(2);
  await page.setViewportSize({ width: 575, height: 850 });
  await expect.poll(() => columns(hpf)).toBe(1);
  await expect.poll(() => columns(hardware)).toBe(1);

  await page.getByRole('combobox', { name: '筛选科目' }).selectOption({ label: '高性能框架' });
  await page.getByRole('combobox', { name: '筛选章节' }).selectOption('Spring Boot');
  await expect(hpf.getByRole('article')).toHaveCount(1);
  await expect(hpf.getByRole('article').first()).toContainText('Spring Boot');
  await expect(hardware).toHaveCount(0);
});
