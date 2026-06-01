import Anthropic from '@anthropic-ai/sdk';
import { chromium, Browser, Page } from 'playwright';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';

// ---- Config ----
const MODEL = 'claude-sonnet-4-6';
const MAX_ITERATIONS = 20;
const SCREENSHOT_DIR = './screenshots';

// ---- ANSI colors ----
const c = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  blue: '\x1b[34m',
  gray: '\x1b[90m',
};

function log(prefix: string, color: string, msg: string) {
  console.log(`${color}${c.bold}[${prefix}]${c.reset} ${msg}`);
}

function logTool(name: string, args: Record<string, unknown>) {
  const argStr = Object.entries(args)
    .filter(([k]) => k !== 'screenshot') // don't print base64
    .map(([k, v]) => `${c.dim}${k}${c.reset}=${c.cyan}${JSON.stringify(v)}${c.reset}`)
    .join(' ');
  log('TOOL', c.magenta, `${c.bold}${name}${c.reset} ${argStr}`);
}

// ---- Tool definitions for Claude ----
const TOOLS: Anthropic.Tool[] = [
  {
    name: 'navigate',
    description: '指定したURLにページを移動します',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '移動先のURL' },
      },
      required: ['url'],
    },
  },
  {
    name: 'screenshot',
    description: '現在のページのスクリーンショットを撮ります。画面の現在の状態を確認するために使用してください。',
    input_schema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'click',
    description: 'CSSセレクターまたはテキストで要素をクリックします',
    input_schema: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'CSSセレクター（例: "#submit-btn", "button.primary"）またはテキスト（例: "text=ログイン"）',
        },
      },
      required: ['selector'],
    },
  },
  {
    name: 'type',
    description: '入力フィールドにテキストを入力します（既存のテキストをクリアしてから入力）',
    input_schema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: '入力フィールドのCSSセレクター' },
        text: { type: 'string', description: '入力するテキスト' },
      },
      required: ['selector', 'text'],
    },
  },
  {
    name: 'press_key',
    description: 'キーボードのキーを押します',
    input_schema: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'キー名（例: "Enter", "Tab", "Escape", "ArrowDown"）',
        },
      },
      required: ['key'],
    },
  },
  {
    name: 'select',
    description: 'セレクト要素（ドロップダウン）で値を選択します',
    input_schema: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'セレクト要素のCSSセレクター' },
        value: { type: 'string', description: '選択するoption要素のvalue値' },
      },
      required: ['selector', 'value'],
    },
  },
  {
    name: 'get_page_content',
    description: '現在のページのURL、タイトル、テキストコンテンツを取得します。ページの構造や内容を把握するために使用してください。',
    input_schema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'scroll',
    description: 'ページをスクロールします',
    input_schema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['up', 'down'], description: 'スクロール方向' },
        pixels: { type: 'number', description: 'スクロールするピクセル数（デフォルト: 300）' },
      },
      required: ['direction'],
    },
  },
  {
    name: 'wait',
    description: '指定ミリ秒待機します（アニメーションや非同期処理の完了を待つ場合）',
    input_schema: {
      type: 'object',
      properties: {
        ms: { type: 'number', description: '待機するミリ秒数（最大5000）' },
      },
      required: ['ms'],
    },
  },
];

// ---- Tool executor ----
async function executeTool(
  page: Page,
  name: string,
  args: Record<string, unknown>,
  screenshotDir: string,
): Promise<{ text?: string; image?: { type: 'base64'; media_type: 'image/png'; data: string } }> {
  switch (name) {
    case 'navigate': {
      const url = String(args.url);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(500);
      return { text: `ナビゲーション完了: ${url}` };
    }

    case 'screenshot': {
      const timestamp = Date.now();
      const filepath = path.join(screenshotDir, `screenshot-${timestamp}.png`);
      const buffer = await page.screenshot({ path: filepath, type: 'png' });
      const base64 = buffer.toString('base64');
      log('SCREENSHOT', c.blue, `保存: ${filepath}`);
      return {
        image: { type: 'base64' as const, media_type: 'image/png' as const, data: base64 },
      };
    }

    case 'click': {
      const selector = String(args.selector);
      try {
        await page.click(selector, { timeout: 5000 });
      } catch {
        // try locating by text if selector fails
        await page.getByText(selector.replace(/^text=/, '')).first().click({ timeout: 5000 });
      }
      await page.waitForTimeout(300);
      return { text: `クリック完了: ${selector}` };
    }

    case 'type': {
      const selector = String(args.selector);
      const text = String(args.text);
      await page.fill(selector, text, { timeout: 5000 });
      return { text: `入力完了: "${text}" → ${selector}` };
    }

    case 'press_key': {
      await page.keyboard.press(String(args.key));
      await page.waitForTimeout(200);
      return { text: `キー押下: ${args.key}` };
    }

    case 'select': {
      await page.selectOption(String(args.selector), String(args.value), { timeout: 5000 });
      return { text: `選択完了: ${args.value} in ${args.selector}` };
    }

    case 'get_page_content': {
      const url = page.url();
      const title = await page.title();
      const text = await page.evaluate(() => {
        const body = document.body.cloneNode(true) as HTMLElement;
        body.querySelectorAll('script, style, noscript').forEach(el => el.remove());
        return body.innerText.replace(/\s+/g, ' ').trim().slice(0, 3000);
      });
      const interactiveEls = await page.evaluate(() => {
        const els: string[] = [];
        document.querySelectorAll('a, button, input, select, textarea, [role="button"]').forEach(el => {
          const tag = el.tagName.toLowerCase();
          const id = el.id ? `#${el.id}` : '';
          const cls = el.className ? `.${String(el.className).split(' ').join('.')}` : '';
          const text = (el as HTMLElement).innerText?.trim().slice(0, 40) || (el as HTMLInputElement).placeholder || (el as HTMLInputElement).value?.slice(0, 40) || '';
          const type = (el as HTMLInputElement).type || '';
          els.push(`<${tag}${id}${cls}${type ? ` type="${type}"` : ''}>${text}</${tag}>`);
        });
        return els.slice(0, 50).join('\n');
      });
      return {
        text: `URL: ${url}\nタイトル: ${title}\n\nインタラクティブ要素:\n${interactiveEls}\n\nページテキスト:\n${text}`,
      };
    }

    case 'scroll': {
      const pixels = Number(args.pixels) || 300;
      const dir = args.direction === 'up' ? -pixels : pixels;
      await page.mouse.wheel(0, dir);
      await page.waitForTimeout(200);
      return { text: `スクロール: ${args.direction} ${pixels}px` };
    }

    case 'wait': {
      const ms = Math.min(Number(args.ms) || 1000, 5000);
      await page.waitForTimeout(ms);
      return { text: `待機完了: ${ms}ms` };
    }

    default:
      return { text: `不明なツール: ${name}` };
  }
}

// ---- System prompt ----
const SYSTEM_PROMPT = `あなたはPlaywrightを使ってブラウザを操作するAIエージェントです。
ユーザーから与えられたタスクを、提供されたツールを使って実行してください。

## 基本的な進め方
1. まずget_page_contentまたはscreenshotでページの現在の状態を確認する
2. タスクを達成するために必要な操作を計画する
3. ツールを使って順番に操作を実行する
4. 操作後はscreenshotで確認しながら進める
5. タスクが完了したら、何を達成したかを日本語で簡潔に報告する

## ツール使用の注意事項
- セレクターはCSSセレクター（#id, .class, tag）を優先的に使用する
- テキストでクリックする場合は "text=クリックしたいテキスト" 形式を使う
- フォーム送信後は少し待ってから確認する
- エラーが発生した場合はページの状態を確認して対処する
- ログイン情報: admin@example.com / password123

タスクを完了したら、最後に「タスク完了:」で始まる報告メッセージを出力してください。`;

// ---- Browser path resolver ----
function resolveBrowserPath(headed: boolean): string | undefined {
  // 1. Explicit env var (highest priority)
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }

  // 2. Common system Chrome/Edge paths (Windows / macOS / Linux)
  const candidates = [
    // Windows - Chrome
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    // Windows - Edge
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    // macOS - Chrome
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    // macOS - Edge
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    // Linux
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    // Cloud environment headless_shell (headless only)
    ...(!headed ? ['/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell'] : []),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  return undefined; // Let playwright use its own installed browser
}

// ---- Demo tasks ----
const DEMO_TASKS = [
  'ログインページにアクセスして、admin@example.com とpassword123でログインしてください。ログイン後、タスク一覧ページに移動して現在のタスク一覧を確認してください。',
  '新しいタスク「AIエージェントのテスト」を優先度「高」で追加してください。説明には「Playwright Agentによる自動操作テスト」と入力してください。',
  'タスク一覧を開いて、完了済みのタスクをフィルタリングして確認してください。',
];

// ---- Main agent loop ----
async function runAgent(task: string, headed: boolean): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  log('AGENT', c.green, `タスク開始: ${c.cyan}${task}`);
  console.log();

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error(`${c.red}エラー: ANTHROPIC_API_KEY 環境変数が設定されていません${c.reset}`);
    console.error(`${c.dim}.env ファイルに ANTHROPIC_API_KEY=your_key を設定してください${c.reset}`);
    process.exit(1);
  }

  const client = new Anthropic({ apiKey });

  // Resolve browser executable: env var → common system paths → cloud path → playwright default
  const executablePath = resolveBrowserPath(headed);

  const browser: Browser = await chromium.launch({ headless: !headed, executablePath });
  const page: Page = await browser.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });

  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: task },
  ];

  let iteration = 0;
  let done = false;

  try {
    while (!done && iteration < MAX_ITERATIONS) {
      iteration++;
      log('ITER', c.yellow, `ステップ ${iteration}/${MAX_ITERATIONS}`);

      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 4096,
        system: SYSTEM_PROMPT,
        tools: TOOLS,
        messages,
      });

      // Collect assistant message
      const assistantContent: Anthropic.ContentBlock[] = response.content;
      messages.push({ role: 'assistant', content: assistantContent });

      // Check stop reason
      if (response.stop_reason === 'end_turn') {
        const textBlocks = assistantContent.filter(b => b.type === 'text');
        if (textBlocks.length > 0) {
          const finalText = (textBlocks[textBlocks.length - 1] as Anthropic.TextBlock).text;
          console.log();
          log('DONE', c.green, finalText);
        }
        done = true;
        break;
      }

      // Execute tool calls
      const toolUseBlocks = assistantContent.filter(b => b.type === 'tool_use') as Anthropic.ToolUseBlock[];

      if (toolUseBlocks.length === 0) {
        done = true;
        break;
      }

      const toolResults: Anthropic.ToolResultBlockParam[] = [];

      for (const toolUse of toolUseBlocks) {
        logTool(toolUse.name, toolUse.input as Record<string, unknown>);

        try {
          const result = await executeTool(
            page,
            toolUse.name,
            toolUse.input as Record<string, unknown>,
            SCREENSHOT_DIR,
          );

          if (result.image) {
            log('RESULT', c.gray, 'スクリーンショット取得');
            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolUse.id,
              content: [{ type: 'image', source: result.image }],
            });
          } else {
            log('RESULT', c.gray, result.text ?? '完了');
            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolUse.id,
              content: result.text ?? '完了',
            });
          }
        } catch (err) {
          const errMsg = `エラー: ${err instanceof Error ? err.message : String(err)}`;
          log('ERROR', c.red, errMsg);
          toolResults.push({
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: errMsg,
            is_error: true,
          });
        }
      }

      messages.push({ role: 'user', content: toolResults });
      console.log();
    }

    if (iteration >= MAX_ITERATIONS) {
      log('WARN', c.yellow, `最大反復回数(${MAX_ITERATIONS})に達しました`);
    }
  } finally {
    await browser.close();
    log('AGENT', c.green, `ブラウザを閉じました。スクリーンショット: ${SCREENSHOT_DIR}/`);
  }
}

// ---- CLI entry ----
async function main() {
  const args = process.argv.slice(2);
  const headed = args.includes('--headed');
  const isDemo = args.includes('--demo');

  console.log(`
${c.bold}${c.cyan}╔══════════════════════════════════════╗
║   Playwright Agent (Claude-powered)  ║
╚══════════════════════════════════════╝${c.reset}
モデル: ${MODEL}
モード: ${headed ? 'ヘッドフル (ブラウザ表示)' : 'ヘッドレス'}
`);

  if (isDemo) {
    for (let i = 0; i < DEMO_TASKS.length; i++) {
      console.log(`${c.bold}${c.yellow}=== デモタスク ${i + 1}/${DEMO_TASKS.length} ===${c.reset}\n`);
      await runAgent(DEMO_TASKS[i], headed);
      console.log();
    }
    return;
  }

  // Interactive or single-arg mode
  const taskArg = args.filter(a => !a.startsWith('--')).join(' ');

  if (taskArg) {
    await runAgent(taskArg, headed);
    return;
  }

  // REPL mode
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log(`${c.dim}タスクを日本語で入力してください。終了するには "exit" または Ctrl+C${c.reset}\n`);

  const ask = () => {
    rl.question(`${c.bold}${c.cyan}タスク> ${c.reset}`, async (input) => {
      const task = input.trim();
      if (!task || task === 'exit' || task === 'quit') {
        rl.close();
        return;
      }
      await runAgent(task, headed);
      console.log();
      ask();
    });
  };

  ask();
}

main().catch(err => {
  console.error(`${c.red}Fatal: ${err.message}${c.reset}`);
  process.exit(1);
});
