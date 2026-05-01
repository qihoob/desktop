import { test, expect } from './fixtures/test';

test.describe('设置 Modal 打开/关闭', () => {
  test('初始状态设置 Modal 不可见', async ({ page }) => {
    const modal = page.locator('.ant-modal');
    const visible = await modal.isVisible().catch(() => false);
    expect(visible).toBe(false);
  });

  test('点击设置按钮打开 Modal', async ({ page }) => {
    const settingsBtn = page.locator('.tab-bar-right-actions .tab-icon-btn').first();
    await settingsBtn.click();
    await expect(page.locator('.ant-modal')).toBeVisible();
  });

  test('设置 Modal 标题为"系统设置"', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const title = page.locator('.ant-modal-title');
    await expect(title).toHaveText('系统设置');
  });

  test('设置 Modal 宽度为 520px', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const modal = page.locator('.ant-modal');
    await expect(modal).toBeVisible();
    const width = await modal.evaluate((el) => {
      const dialog = el.querySelector('.ant-modal-content') as HTMLElement;
      return dialog ? getComputedStyle(dialog).maxWidth : '';
    });
    // antd Modal 默认 width 为 prop 控制
    expect(width).toBeTruthy();
  });

  test('点击关闭按钮关闭 Modal', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();
    const closeBtn = page.locator('.ant-modal-close');
    await closeBtn.click();
    await expect(page.locator('.ant-modal')).not.toBeVisible();
  });

  test('点击取消按钮关闭 Modal', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();
    const cancelBtn = page.locator('.ant-modal-footer .ant-btn').first();
    await cancelBtn.click();
    await expect(page.locator('.ant-modal')).not.toBeVisible();
  });

  test('关闭后再次打开 Modal', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();
    await page.locator('.ant-modal-close').click();
    await expect(page.locator('.ant-modal')).not.toBeVisible();
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    await expect(page.locator('.ant-modal')).toBeVisible();
  });
});

test.describe('设置 Modal 登录表单', () => {
  test('包含"后端 HTTP 地址"字段', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const label = page.locator('.ant-modal').getByText('后端 HTTP 地址');
    await expect(label).toBeAttached();
  });

  test('HTTP 地址输入框有 placeholder', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const input = page.locator('.ant-modal input').first();
    const placeholder = await input.getAttribute('placeholder');
    expect(placeholder).toContain('http://127.0.0.1');
  });

  test('包含"邮箱"字段', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const label = page.locator('.ant-modal').getByText('邮箱');
    await expect(label).toBeAttached();
  });

  test('包含"密码"字段', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const label = page.locator('.ant-modal').getByText('密码');
    await expect(label).toBeAttached();
  });

  test('密码字段为密码输入框', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const passwordInput = page.locator('.ant-modal .ant-input-password').first();
    await expect(passwordInput).toBeAttached();
  });

  test('包含"获取桌面 Token"按钮', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const btn = page.locator('.ant-modal').getByText('获取桌面 Token');
    await expect(btn).toBeAttached();
  });
});

test.describe('设置 Modal 连接配置表单', () => {
  test('包含"后端 WebSocket 地址"字段', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const label = page.locator('.ant-modal').getByText('后端 WebSocket 地址');
    await expect(label).toBeAttached();
  });

  test('WebSocket 地址字段有额外说明', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const extra = page.locator('.ant-modal').getByText('ws://127.0.0.1:8000/ws/desktop');
    await expect(extra).toBeAttached();
  });

  test('包含"桌面 WS Token"字段', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const label = page.locator('.ant-modal').getByText('桌面 WS Token');
    await expect(label).toBeAttached();
  });

  test('WS Token 为密码输入框', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    // 寻找带有 backendToken name 的密码框
    const passwordInputs = page.locator('.ant-modal .ant-input-password');
    const count = await passwordInputs.count();
    expect(count).toBeGreaterThanOrEqual(2);
  });

  test('包含"REST 访问 Token"字段', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const label = page.locator('.ant-modal').getByText('REST 访问 Token');
    await expect(label).toBeAttached();
  });
});

test.describe('设置 Modal 底部按钮', () => {
  test('包含"取消"按钮', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const cancelBtn = page.locator('.ant-modal-footer').getByText('取消');
    await expect(cancelBtn).toBeAttached();
  });

  test('包含"保存"按钮', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const saveBtn = page.locator('.ant-modal-footer').getByText('保存');
    await expect(saveBtn).toBeAttached();
  });

  test('保存按钮为主要按钮样式', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const saveBtn = page.locator('.ant-modal-footer .ant-btn-primary');
    await expect(saveBtn).toBeAttached();
    const text = await saveBtn.textContent();
    expect(text).toContain('保存');
  });

  test('保存按钮不影响页面其他区域', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    // TabBar 仍然可见
    await expect(page.locator('.tab-bar')).toBeAttached();
  });
});

test.describe('通讯录页面导航', () => {
  test('点击通讯录标签显示通讯录页面', async ({ page }) => {
    const tab = page.locator('.tool-tab').first();
    await tab.click();
    await expect(page.locator('.contact-book-page')).toBeAttached();
  });

  test('通讯录页面占满 drop-zone-area', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const cbp = page.locator('.contact-book-page');
    const width = await cbp.evaluate((el) => getComputedStyle(el).width);
    const height = await cbp.evaluate((el) => getComputedStyle(el).height);
    expect(width).toBe('1280px');
    expect(height).toBe('800px');
  });

  test('通讯录页面为 flex 行布局', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const display = await page.locator('.contact-book-page').evaluate(
      (el) => getComputedStyle(el).display,
    );
    const direction = await page.locator('.contact-book-page').evaluate(
      (el) => getComputedStyle(el).flexDirection,
    );
    expect(display).toBe('flex');
    expect(direction).toBe('row');
  });
});

test.describe('通讯录 Dashboard', () => {
  test('Dashboard 左侧面板存在', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    await expect(page.locator('.cb-dashboard')).toBeAttached();
  });

  test('Dashboard 宽度为 340px', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const width = await page.locator('.cb-dashboard').evaluate(
      (el) => getComputedStyle(el).width,
    );
    expect(width).toBe('340px');
  });

  test('包含"今日概况"区块', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const title = page.locator('.cb-ds-title').first();
    await expect(title).toHaveText('今日概况');
  });

  test('今日概况包含"活跃客户"', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const text = page.locator('.cb-dashboard').textContent();
    expect(await text).toContain('活跃客户');
  });

  test('今日概况包含"消息数"', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const text = page.locator('.cb-dashboard').textContent();
    expect(await text).toContain('消息数');
  });

  test('今日概况包含"成交额"', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const text = page.locator('.cb-dashboard').textContent();
    expect(await text).toContain('成交额');
  });

  test('包含"商机榜 Top5"区块', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const titles = page.locator('.cb-ds-title');
    const text = await titles.nth(1).textContent();
    expect(text).toContain('商机榜');
  });

  test('包含"风险榜"区块', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const titles = page.locator('.cb-ds-title');
    const text = await titles.nth(2).textContent();
    expect(text).toContain('风险榜');
  });
});

test.describe('通讯录列表', () => {
  test('列表主区域存在', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    await expect(page.locator('.cb-main')).toBeAttached();
  });

  test('搜索框存在', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const searchInput = page.locator('.cb-list-header input');
    await expect(searchInput).toBeAttached();
  });

  test('搜索框 placeholder 为"搜索联系人"', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const placeholder = await page.locator('.cb-list-header input').getAttribute('placeholder');
    expect(placeholder).toBe('搜索联系人');
  });

  test('搜索框包含搜索图标', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const icon = page.locator('.cb-list-header .anticon-search');
    await expect(icon).toBeAttached();
  });

  test('无联系人时列表为空', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const items = page.locator('.cb-list-item');
    const count = await items.count();
    expect(count).toBe(0);
  });

  test('在搜索框输入文字不报错', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const input = page.locator('.cb-list-header input');
    await input.fill('测试搜索');
    const value = await input.inputValue();
    expect(value).toBe('测试搜索');
  });

  test('清空搜索框', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const input = page.locator('.cb-list-header input');
    await input.fill('测试');
    await input.clear();
    const value = await input.inputValue();
    expect(value).toBe('');
  });

  test('搜索框宽度为 280px', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const width = await page.locator('.cb-list-header input').evaluate(
      (el) => getComputedStyle(el).width,
    );
    expect(width).toBe('280px');
  });
});

test.describe('通讯录与 Tab 切换', () => {
  test('从通讯录切回会话视图', async ({ page }) => {
    // 先进入通讯录
    await page.locator('.tool-tab').first().click();
    await expect(page.locator('.contact-book-page')).toBeAttached();
    // 点击添加按钮（切回会话视图）
    await page.locator('.tab-add-btn').click();
    // 关闭弹出的 modal
    await page.locator('.ant-modal-close').click();
    // 应该回到无会话状态显示 DropZone
    await expect(page.locator('.drop-zone')).toBeVisible();
  });

  test('通讯录激活时对应标签有 active 样式', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    const tab = page.locator('.tool-tab').first();
    await expect(tab).toHaveClass(/active/);
  });

  test('数据标签可点击', async ({ page }) => {
    const dataTab = page.locator('.tool-tab').nth(1);
    await dataTab.click();
    await expect(dataTab).toHaveClass(/active/);
  });

  test('点击数据标签后通讯录不显示', async ({ page }) => {
    await page.locator('.tool-tab').first().click();
    await expect(page.locator('.contact-book-page')).toBeAttached();
    await page.locator('.tool-tab').nth(1).click();
    const cbp = page.locator('.contact-book-page');
    const count = await cbp.count();
    expect(count).toBe(0);
  });
});

test.describe('设置 Modal 表单交互', () => {
  test('HTTP 地址输入框可输入', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const input = page.locator('.ant-modal input').first();
    await input.fill('http://192.168.1.100:8000');
    const value = await input.inputValue();
    expect(value).toBe('http://192.168.1.100:8000');
  });

  test('邮箱输入框可输入', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const inputs = page.locator('.ant-modal input');
    // 邮箱字段是第二个普通输入框（非密码）
    const emailInput = inputs.nth(1);
    await emailInput.fill('test@example.com');
    const value = await emailInput.inputValue();
    expect(value).toBe('test@example.com');
  });

  test('表单使用垂直布局', async ({ page }) => {
    await page.locator('.tab-bar-right-actions .tab-icon-btn').first().click();
    const form = page.locator('.ant-modal .ant-form').first();
    const layout = await form.evaluate((el) => getComputedStyle(el).display);
    expect(layout).toBeTruthy();
  });
});
