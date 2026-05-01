import { test, expect } from './fixtures/test';

test.describe('ControlPanel 整体结构', () => {
  test('.control-panel 存在', async ({ page }) => {
    await expect(page.locator('.control-panel')).toBeAttached();
  });

  test('ControlPanel 宽度为 380px', async ({ page }) => {
    const width = await page.locator('.control-panel').evaluate(
      (el) => getComputedStyle(el).width,
    );
    expect(width).toBe('380px');
  });

  test('ControlPanel 为 flex 列布局', async ({ page }) => {
    const display = await page.locator('.control-panel').evaluate(
      (el) => getComputedStyle(el).display,
    );
    const direction = await page.locator('.control-panel').evaluate(
      (el) => getComputedStyle(el).flexDirection,
    );
    expect(display).toBe('flex');
    expect(direction).toBe('column');
  });

  test('ControlPanel 背景色为 #22252C', async ({ page }) => {
    const bg = await page.locator('.control-panel').evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(bg).toBe('rgb(34, 37, 44)');
  });

  test('ControlPanel 右侧有边框', async ({ page }) => {
    const borderRight = await page.locator('.control-panel').evaluate(
      (el) => getComputedStyle(el).borderRightWidth,
    );
    expect(borderRight).not.toBe('0px');
  });

  test('ControlPanel 包含分区 A', async ({ page }) => {
    await expect(page.locator('.cp-section-a')).toBeAttached();
  });

  test('ControlPanel 包含分隔线', async ({ page }) => {
    const dividers = page.locator('.cp-divider');
    const count = await dividers.count();
    expect(count).toBeGreaterThanOrEqual(1);
  });

  test('.cp-divider 高度为 1px', async ({ page }) => {
    const height = await page.locator('.cp-divider').first().evaluate(
      (el) => getComputedStyle(el).height,
    );
    expect(height).toBe('1px');
  });

  test('.cp-divider 背景色为边框色', async ({ page }) => {
    const bg = await page.locator('.cp-divider').first().evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(bg).toBe('rgb(47, 53, 66)');
  });
});

test.describe('ControlPanel 会话信息区 (A区)', () => {
  test('.cp-session-info 存在', async ({ page }) => {
    await expect(page.locator('.cp-session-info')).toBeAttached();
  });

  test('.cp-session-label 存在', async ({ page }) => {
    await expect(page.locator('.cp-session-label')).toBeAttached();
  });

  test('无活跃会话时显示"无活跃会话"', async ({ page }) => {
    const label = page.locator('.cp-session-label');
    await expect(label).toHaveText('无活跃会话');
  });

  test('.cp-session-label 字重为 600', async ({ page }) => {
    const fontWeight = await page.locator('.cp-session-label').evaluate(
      (el) => getComputedStyle(el).fontWeight,
    );
    expect(fontWeight).toBe('600');
  });

  test('.cp-session-info 为 flex 行布局', async ({ page }) => {
    const display = await page.locator('.cp-session-info').evaluate(
      (el) => getComputedStyle(el).display,
    );
    expect(display).toBe('flex');
  });

  test('无活跃会话时不显示状态标签', async ({ page }) => {
    const stateSpan = page.locator('.cp-session-state');
    const count = await stateSpan.count();
    expect(count).toBe(0);
  });
});

test.describe('AI 模式开关', () => {
  test('.ai-mode-switch 存在', async ({ page }) => {
    await expect(page.locator('.ai-mode-switch')).toBeAttached();
  });

  test('AI 模式包含 3 个按钮', async ({ page }) => {
    const btns = page.locator('.ai-mode-btn');
    await expect(btns).toHaveCount(3);
  });

  test('第 1 个按钮为"关闭"模式', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').first();
    const label = btn.locator('.ai-mode-label');
    await expect(label).toHaveText('关闭');
  });

  test('第 2 个按钮为"半自动"模式', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').nth(1);
    const label = btn.locator('.ai-mode-label');
    await expect(label).toHaveText('半自动');
  });

  test('第 3 个按钮为"全自动"模式', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').nth(2);
    const label = btn.locator('.ai-mode-label');
    await expect(label).toHaveText('全自动');
  });

  test('默认选中"半自动"模式', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').nth(1);
    await expect(btn).toHaveClass(/active/);
  });

  test('"关闭"按钮包含 ⚪ 图标', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').first();
    const text = await btn.textContent();
    expect(text).toContain('⚪');
  });

  test('"半自动"按钮包含 🔘 图标', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').nth(1);
    const text = await btn.textContent();
    expect(text).toContain('🔘');
  });

  test('"全自动"按钮包含 ⚫ 图标', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').nth(2);
    const text = await btn.textContent();
    expect(text).toContain('⚫');
  });

  test('点击"关闭"按钮切换模式', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').first();
    await btn.click();
    await expect(btn).toHaveClass(/active/);
  });

  test('切换到"关闭"后"半自动"不再激活', async ({ page }) => {
    const offBtn = page.locator('.ai-mode-btn').first();
    const semiBtn = page.locator('.ai-mode-btn').nth(1);
    await offBtn.click();
    await expect(semiBtn).not.toHaveClass(/active/);
  });

  test('点击"全自动"按钮切换模式', async ({ page }) => {
    const btn = page.locator('.ai-mode-btn').nth(2);
    await btn.click();
    await expect(btn).toHaveClass(/active/);
  });

  test('切换到"全自动"后其他按钮不再激活', async ({ page }) => {
    const fullBtn = page.locator('.ai-mode-btn').nth(2);
    await fullBtn.click();
    const offBtn = page.locator('.ai-mode-btn').first();
    const semiBtn = page.locator('.ai-mode-btn').nth(1);
    await expect(offBtn).not.toHaveClass(/active/);
    await expect(semiBtn).not.toHaveClass(/active/);
  });

  test('只有 1 个按钮同时处于 active 状态', async ({ page }) => {
    // 点击每个按钮，验证始终只有 1 个 active
    for (let i = 0; i < 3; i++) {
      await page.locator('.ai-mode-btn').nth(i).click();
      const activeCount = await page.locator('.ai-mode-btn.active').count();
      expect(activeCount).toBe(1);
    }
  });

  test('"关闭"按钮 title 描述为"AI 关闭"', async ({ page }) => {
    const title = await page.locator('.ai-mode-btn').first().getAttribute('title');
    expect(title).toContain('AI 关闭');
  });

  test('"半自动"按钮 title 描述为"人工确认"', async ({ page }) => {
    const title = await page.locator('.ai-mode-btn').nth(1).getAttribute('title');
    expect(title).toContain('人工确认');
  });

  test('"全自动"按钮 title 描述为"自动发送"', async ({ page }) => {
    const title = await page.locator('.ai-mode-btn').nth(2).getAttribute('title');
    expect(title).toContain('自动发送');
  });

  test('.ai-mode-switch 为 flex 行布局', async ({ page }) => {
    const display = await page.locator('.ai-mode-switch').evaluate(
      (el) => getComputedStyle(el).display,
    );
    expect(display).toBe('flex');
  });

  test('按钮之间有间距', async ({ page }) => {
    const gap = await page.locator('.ai-mode-switch').evaluate(
      (el) => getComputedStyle(el).gap,
    );
    expect(gap).not.toBe('0px');
  });

  test('激活按钮有主题色边框', async ({ page }) => {
    const activeBtn = page.locator('.ai-mode-btn.active');
    const borderColor = await activeBtn.evaluate(
      (el) => getComputedStyle(el).borderColor,
    );
    expect(borderColor).toContain('99, 102, 241');
  });

  test('激活按钮有主题色背景', async ({ page }) => {
    const activeBtn = page.locator('.ai-mode-btn.active');
    const bgColor = await activeBtn.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(bgColor).not.toBe('rgb(26, 29, 36)');
  });
});

test.describe('待回复 & AI 推荐区 (B区)', () => {
  test('B区存在', async ({ page }) => {
    await expect(page.locator('.cp-section-b')).toBeAttached();
  });

  test('B区标题显示"待回复 & AI 推荐"', async ({ page }) => {
    const title = page.locator('.cp-section-b .cp-section-title');
    await expect(title).toHaveText('待回复 & AI 推荐');
  });

  test('无会话时显示空提示"选择一个会话查看待回复消息"', async ({ page }) => {
    const hint = page.locator('.cp-empty-hint');
    await expect(hint).toHaveText('选择一个会话查看待回复消息');
  });

  test('B区有滚动条空间', async ({ page }) => {
    const overflow = await page.locator('.cp-section-b').evaluate(
      (el) => getComputedStyle(el).overflowY,
    );
    expect(overflow).toBe('auto');
  });

  test('.cp-section-title 字号为 11px', async ({ page }) => {
    const fontSize = await page.locator('.cp-section-title').first().evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('11px');
  });

  test('.cp-section-title 颜色为辅助色', async ({ page }) => {
    const color = await page.locator('.cp-section-title').first().evaluate(
      (el) => getComputedStyle(el).color,
    );
    expect(color).toBe('rgb(92, 100, 120)');
  });

  test('.cp-section-title 有大写转换', async ({ page }) => {
    const transform = await page.locator('.cp-section-title').first().evaluate(
      (el) => getComputedStyle(el).textTransform,
    );
    expect(transform).toBe('uppercase');
  });
});

test.describe('重点客户区 (C区)', () => {
  test('C区存在', async ({ page }) => {
    await expect(page.locator('.cp-section-c')).toBeAttached();
  });

  test('C区标题显示"重点客户"', async ({ page }) => {
    const title = page.locator('.cp-section-c .cp-section-title');
    await expect(title).toHaveText('重点客户');
  });

  test('.ranking-container 存在', async ({ page }) => {
    await expect(page.locator('.ranking-container')).toBeAttached();
  });

  test('包含"商机 Top3"排名', async ({ page }) => {
    const title = page.locator('.rank-list-title').first();
    await expect(title).toHaveText('🟢 商机 Top3');
  });

  test('包含"风险 Top3"排名', async ({ page }) => {
    const title = page.locator('.rank-list-title').nth(1);
    await expect(title).toHaveText('🔴 风险 Top3');
  });

  test('商机排名包含 3 个条目', async ({ page }) => {
    const firstList = page.locator('.rank-list').first();
    const rows = firstList.locator('.rank-row');
    await expect(rows).toHaveCount(3);
  });

  test('风险排名包含 3 个条目', async ({ page }) => {
    const lists = page.locator('.rank-list');
    const secondList = lists.nth(1);
    const rows = secondList.locator('.rank-row');
    await expect(rows).toHaveCount(3);
  });

  test('商机第 1 名为"张小明"', async ({ page }) => {
    const name = page.locator('.rank-row').first().locator('.rank-name');
    await expect(name).toHaveText('张小明');
  });

  test('商机第 2 名为"李华"', async ({ page }) => {
    const name = page.locator('.rank-row').nth(1).locator('.rank-name');
    await expect(name).toHaveText('李华');
  });

  test('商机第 3 名为"王芳"', async ({ page }) => {
    const name = page.locator('.rank-row').nth(2).locator('.rank-name');
    await expect(name).toHaveText('王芳');
  });

  test('张小明指标为"意向度 92%"', async ({ page }) => {
    const metric = page.locator('.rank-row').first().locator('.rank-metric');
    await expect(metric).toHaveText('意向度 92%');
  });

  test('李华指标为"复购概率 87%"', async ({ page }) => {
    const metric = page.locator('.rank-row').nth(1).locator('.rank-metric');
    await expect(metric).toHaveText('复购概率 87%');
  });

  test('王芳指标为"商机 ¥4,200"', async ({ page }) => {
    const metric = page.locator('.rank-row').nth(2).locator('.rank-metric');
    await expect(metric).toHaveText('商机 ¥4,200');
  });

  test('每个排名条目包含头像', async ({ page }) => {
    const avatars = page.locator('.rank-avatar');
    const count = await avatars.count();
    expect(count).toBe(6);
  });

  test('头像显示姓名首字', async ({ page }) => {
    const firstAvatar = page.locator('.rank-avatar').first();
    await expect(firstAvatar).toHaveText('张');
  });

  test('每个条目有操作按钮', async ({ page }) => {
    const rows = page.locator('.rank-row');
    const count = await rows.count();
    for (let i = 0; i < count; i++) {
      const actions = rows.nth(i).locator('.rank-action-btn');
      const actionCount = await actions.count();
      expect(actionCount).toBe(2);
    }
  });

  test('操作按钮包含复制图标', async ({ page }) => {
    const firstCopy = page.locator('.rank-row').first().locator('.anticon-copy');
    await expect(firstCopy).toBeAttached();
  });

  test('操作按钮包含搜索图标', async ({ page }) => {
    const firstSearch = page.locator('.rank-row').first().locator('.anticon-search');
    await expect(firstSearch).toBeAttached();
  });

  test('风险第 1 名为"陈大海"', async ({ page }) => {
    // 风险列表是第二个 rank-list 里的
    const riskRows = page.locator('.rank-list').nth(1).locator('.rank-row');
    const name = riskRows.first().locator('.rank-name');
    await expect(name).toHaveText('陈大海');
  });

  test('风险"陈大海"指标为"7日未回复"', async ({ page }) => {
    const riskRows = page.locator('.rank-list').nth(1).locator('.rank-row');
    const metric = riskRows.first().locator('.rank-metric');
    await expect(metric).toHaveText('7日未回复');
  });

  test('风险第 2 名指标为"投诉风险"', async ({ page }) => {
    const riskRows = page.locator('.rank-list').nth(1).locator('.rank-row');
    const metric = riskRows.nth(1).locator('.rank-metric');
    await expect(metric).toHaveText('投诉风险');
  });

  test('风险第 3 名指标为"流失预警"', async ({ page }) => {
    const riskRows = page.locator('.rank-list').nth(1).locator('.rank-row');
    const metric = riskRows.nth(2).locator('.rank-metric');
    await expect(metric).toHaveText('流失预警');
  });
});

test.describe('今日统计区 (D区)', () => {
  test('D区存在', async ({ page }) => {
    await expect(page.locator('.cp-section-d')).toBeAttached();
  });

  test('.today-stats 存在', async ({ page }) => {
    await expect(page.locator('.today-stats')).toBeAttached();
  });

  test('今日统计为 4 列 grid', async ({ page }) => {
    const cols = await page.locator('.today-stats').evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns,
    );
    expect(cols.split(' ').length).toBe(4);
  });

  test('包含 4 个统计项', async ({ page }) => {
    const items = page.locator('.stat-item');
    await expect(items).toHaveCount(4);
  });

  test('第 1 项为"活跃会话"', async ({ page }) => {
    const label = page.locator('.stat-item').first().locator('.stat-label');
    await expect(label).toHaveText('活跃会话');
  });

  test('第 2 项为"待处理"', async ({ page }) => {
    const label = page.locator('.stat-item').nth(1).locator('.stat-label');
    await expect(label).toHaveText('待处理');
  });

  test('第 3 项为"今日消息"', async ({ page }) => {
    const label = page.locator('.stat-item').nth(2).locator('.stat-label');
    await expect(label).toHaveText('今日消息');
  });

  test('第 4 项为"AI 执行"', async ({ page }) => {
    const label = page.locator('.stat-item').nth(3).locator('.stat-label');
    await expect(label).toHaveText('AI 执行');
  });

  test('活跃会话值为 0（无会话）', async ({ page }) => {
    const value = page.locator('.stat-item').first().locator('.stat-value');
    await expect(value).toHaveText('0');
  });

  test('待处理值为 0', async ({ page }) => {
    const value = page.locator('.stat-item').nth(1).locator('.stat-value');
    await expect(value).toHaveText('0');
  });

  test('今日消息值为占位符', async ({ page }) => {
    const value = page.locator('.stat-item').nth(2).locator('.stat-value');
    await expect(value).toHaveText('—');
  });

  test('AI 执行值为占位符', async ({ page }) => {
    const value = page.locator('.stat-item').nth(3).locator('.stat-value');
    await expect(value).toHaveText('—');
  });

  test('统计值字号为 16px', async ({ page }) => {
    const fontSize = await page.locator('.stat-value').first().evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('16px');
  });

  test('统计值字重为 600', async ({ page }) => {
    const fontWeight = await page.locator('.stat-value').first().evaluate(
      (el) => getComputedStyle(el).fontWeight,
    );
    expect(fontWeight).toBe('600');
  });

  test('统计标签字号为 10px', async ({ page }) => {
    const fontSize = await page.locator('.stat-label').first().evaluate(
      (el) => getComputedStyle(el).fontSize,
    );
    expect(fontSize).toBe('10px');
  });
});

test.describe('会话操作区 (E区)', () => {
  test('无活跃会话时不显示 E区', async ({ page }) => {
    const section = page.locator('.cp-section-e');
    const count = await section.count();
    expect(count).toBe(0);
  });
});

test.describe('ControlPanel 布局尺寸', () => {
  test('A区高度自适应', async ({ page }) => {
    const section = page.locator('.cp-section-a');
    const height = await section.evaluate((el) => getComputedStyle(el).height);
    expect(parseInt(height)).toBeGreaterThan(0);
  });

  test('B区固定高度约 300px', async ({ page }) => {
    const flex = await page.locator('.cp-section-b').evaluate(
      (el) => getComputedStyle(el).flex,
    );
    expect(flex).toContain('300px');
  });

  test('C区固定高度约 200px', async ({ page }) => {
    const flex = await page.locator('.cp-section-c').evaluate(
      (el) => getComputedStyle(el).flex,
    );
    expect(flex).toContain('200px');
  });

  test('D区固定高度约 80px', async ({ page }) => {
    const flex = await page.locator('.cp-section-d').evaluate(
      (el) => getComputedStyle(el).flex,
    );
    expect(flex).toContain('80px');
  });

  test('ControlPanel 整体无水平溢出', async ({ page }) => {
    const overflow = await page.locator('.control-panel').evaluate(
      (el) => getComputedStyle(el).overflowX,
    );
    expect(overflow).toBe('hidden');
  });
});
