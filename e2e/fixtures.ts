// Shared harness for the browser tests (ARCHITECTURE AD-11).
// `game` opens a display (single-device host) and any number of phones against the real
// server, and fails the test if any page logs a console error.
import { type Browser, type Locator, type Page, test as base, expect } from '@playwright/test';

export { expect };

const TV = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

export class Table {
  readonly phones: Record<string, Page> = {};
  code = '';

  constructor(
    private readonly open: (
      name: string,
      viewport: { width: number; height: number },
    ) => Promise<Page>,
    readonly display: Page,
  ) {}

  /** Single-device host controls, shown beside the board (SPEC R-5). */
  get panel(): Locator {
    return this.display.locator('.display-controls');
  }

  /** Creates a game from the landing page; the display becomes the host. */
  async create(): Promise<void> {
    await this.display.goto('/');
    await this.display.getByText('Hosting a game? Start here').click();
    await this.display.getByRole('button', { name: 'Create game' }).click();
    await expect(this.display.locator('.join-code')).toHaveText(/^\d{4}$/);
    this.code = (await this.display.locator('.join-code').textContent())!.trim();
  }

  /**
   * A phone opens the QR link (code pre-filled) and joins by name (SPEC R-9); `at` is the
   * join address in the QR, if not the test server's own.
   */
  async join(
    name: string,
    opts: { before?: (phone: Page) => Promise<void>; at?: string } = {},
  ): Promise<Page> {
    const phone = await this.open(name, PHONE);
    await opts.before?.(phone);
    await phone.goto(`${opts.at ?? ''}/?code=${this.code}`);
    await expect(phone.getByPlaceholder('1234')).toHaveValue(this.code);
    await phone.getByPlaceholder('Name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.locator('.player-name')).toHaveText(name); // in the lobby or joining late
    this.phones[name] = phone;
    return phone;
  }

  /**
   * Setup checkboxes reflect the server's state, so click and wait for it to agree. `within`
   * narrows the search, e.g. to one question set, since sets can share category names.
   */
  async setChecked(label: RegExp, checked: boolean, within: Locator = this.panel): Promise<void> {
    const box = within.getByLabel(label);
    if ((await box.isChecked()) !== checked) await box.click();
    await expect(box).toBeChecked({ checked });
  }

  /**
   * Unticks the default board (the built-in Starter Set's six categories). Scoped to that
   * set, because copies of it made by other tests have the same category names.
   */
  async clearDefaultBoard(): Promise<void> {
    const starter = this.panel.locator('details', { hasText: 'Starter Set' }).first();
    for (const name of [
      'Science',
      'Geography',
      'History',
      'Movies & TV',
      'Food & Drink',
      'Sports',
    ]) {
      const label = new RegExp('^' + name.replace('&', '[&]') + ' [(]');
      await this.setChecked(label, false, starter);
    }
  }

  /** New games get one random bonus by default (C-6); turn it off where scores are exact. */
  async noBonus(): Promise<void> {
    const count = this.panel.locator('.stepper-value');
    while ((await count.textContent())?.trim() !== '0') {
      const before = (await count.textContent())!.trim();
      await this.panel.getByRole('button', { name: 'Fewer bonus questions' }).click();
      await expect(count).not.toHaveText(before);
    }
  }

  async start(): Promise<void> {
    await this.panel.getByRole('button', { name: 'Start game' }).click();
    await expect(this.display.locator('.board-head').first()).toBeVisible();
  }

  /**
   * A player earns points the only way there is (G-12 is withdrawn): by answering `cell`
   * right. Anyone offered a bet on it passes, so the answer is judged as soon as it can be.
   */
  async earn(name: string, cell: number): Promise<void> {
    await this.pick(cell);
    await this.show();
    await this.buzz(name);
    const right = this.panel.getByRole('button', { name: 'Right' });
    await expect(async () => {
      for (const [other, phone] of Object.entries(this.phones)) {
        if (other === name) continue;
        const pass = phone.getByRole('button', { name: 'Pass' });
        if (await pass.isVisible()) await pass.click();
      }
      await expect(right).toBeVisible({ timeout: 250 });
    }).toPass({ timeout: 20_000 });
    await this.judge(true);
    await expect(this.display.locator('.board-head').first()).toBeVisible();
  }

  /**
   * Unused board cells in reading order: row 1 holds the 200s, row 2 the 400s, and so on. A
   * used cell drops out, so the cells after it move up one.
   */
  async pick(cell: number): Promise<void> {
    await this.display.locator('button.board-cell').nth(cell).click();
    await expect(this.panel.getByRole('button', { name: 'Show question' })).toBeVisible();
  }

  async show(): Promise<void> {
    await this.panel.getByRole('button', { name: 'Show question' }).click();
    await expect(this.display.locator('.question-prompt')).toBeVisible();
  }

  async buzz(name: string): Promise<void> {
    const buzzer = this.phones[name]!.locator('.buzzer-live');
    await expect(buzzer).toBeVisible();
    await buzzer.dispatchEvent('pointerdown');
  }

  async judge(correct: boolean): Promise<void> {
    await this.panel.getByRole('button', { name: correct ? 'Right' : 'Wrong' }).click();
  }

  async scores(): Promise<Record<string, number>> {
    const chips = await this.display.locator('.score-chip').all();
    const out: Record<string, number> = {};
    for (const chip of chips) {
      const name = (await chip.locator('.score-name').textContent())!.trim();
      out[name] = Number((await chip.locator('.score-value').textContent())!.replace(/\D/g, ''));
    }
    return out;
  }

  async expectScores(expected: Record<string, number>): Promise<void> {
    await expect.poll(() => this.scores()).toEqual(expected);
  }
}

export const test = base.extend<{ game: Table }>({
  game: async ({ browser }: { browser: Browser }, use) => {
    const errors: string[] = [];
    const contexts: Awaited<ReturnType<Browser['newContext']>>[] = [];
    const open = async (name: string, viewport: { width: number; height: number }) => {
      const context = await browser.newContext({
        viewport,
        hasTouch: viewport.width < 600,
        acceptDownloads: true,
      });
      contexts.push(context);
      const page = await context.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(`${name}: ${m.text()}`);
      });
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      page.on('dialog', (d) => void d.accept());
      return page;
    };
    const table = new Table(open, await open('display', TV));
    await table.create();
    await use(table);
    for (const context of contexts) await context.close();
    expect(errors, 'console errors').toEqual([]);
  },
});

// ---- Hand-overs (SPEC R-13) ----

/** The holder reveals the host code (R-13: this no longer opens a window by itself). */
export async function showHostCode(holder: Page, label: string): Promise<string> {
  await holder.getByRole('button', { name: label }).click();
  await expect(holder.getByText('then approve here')).toBeVisible();
  return (await holder.getByText(/Host code: /).textContent())!.replace('Host code: ', '').trim();
}

/** The holder answers the request on its screen (R-13). */
export async function approve(
  holder: Page,
  asking: RegExp,
  answer: 'Approve' | 'Decline' = 'Approve',
) {
  const prompt = holder.getByRole('alertdialog');
  await expect(prompt).toContainText(asking);
  await prompt.getByRole('button', { name: answer }).click();
  await expect(prompt).toHaveCount(0);
}

/** Opens a fresh device and tries to join with the host code. */
export async function tryHostCode(browser: Browser, hostCode: string) {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage();
  await page.goto('/');
  await page.getByText('Hosting a game? Start here').click();
  await page.getByPlaceholder('ABCD2345').fill(hostCode);
  await page.getByRole('button', { name: 'Join as controller' }).click();
  return page;
}
