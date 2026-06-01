import { AzureOpenAI } from 'openai';
import type OpenAI from 'openai';
import { chromium, Browser, Page } from 'playwright';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';

// ---- Config ----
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
    .map(([k, v]) => `${c.dim}${k}${c.reset}=${c.cyan}${JSON.stringify(v)}${c.reset}`)
    .join(' ');
  log('TOOL', c.magenta, `${c.bold}${name}${c.reset} ${argStr}`);
}

// ---- Tool definitions (OpenAI function calling format) ----
const TOOLS: OpenAI.Chat.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'navigate',
      description: '指定したURLにページを移動します',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '移動先のURL' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'screenshot',
      description: '現在のページのスクリーンショットを撮ります。画面の現在の状態を確認するために使用してください。',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'click',
      description: 'CSSセレクターまたはテキストで要素をクリックします',
      parameters: {
        type: 'object',
        properties: {
          selector: {
            type: 'string',
            description: 'CSSセレクター（例: "#submit-btn"）またはテキスト（例: "text=ログイン"）',
          },
        },
        required: ['selector'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'type',
      description: '入力フィールドにテキストを入力します（既存のテキストをクリアしてから入力）',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: '入力フィールドのCSSセレクター' },
          text: { type: 'string', description: '入力するテキスト' },
        },
        required: ['selector', 'text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'press_key',
      description: 'キーボードのキーを押します',
      parameters: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            description: 'キー名（例: "Enter", "Tab", "Escape"）',
          },
        },
        required: ['key'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'select',
      description: 'セレクト要素（ドロップダウン）で値を選択します',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'セレクト要素のCSSセレクター' },
          value: { type: 'string', description: '選択するoption要素のvalue値' },
        },
        required: ['selector', 'value'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_page_content',
      description: '現在のページのURL、タイトル、テキストコンテンツ、インタラクティブ要素を取得します',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'scroll',
      description: 'ページをスクロールします',
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['up', 'down'], description: 'スクロール方向' },
          pixels: { type: 'number', description: 'スクロールするピクセル数（デフォルト: 300）' },
        },
        required: ['direction'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'wait',
      description: '指定ミリ秒待機します',
      parameters: {
        type: 'object',
        properties: {
          ms: { type: 'number', description: '待機するミリ秒数（最大5000）' },
        },
        required: ['ms'],
      },
    },
  },
];

// ---- Tool executor ----
type ToolResult =
  | { type: 'text'; text: string }
  | { type: 'image'; base64: string };

async function executeTool(
  page: Page,
  name: string,
  args: Record<string, unknown>,
  screenshotDir: string,
): Promise<ToolResult> {
  switch (name) {
    case 'navigate': {
      const url = String(args.url);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(500);
      return { type: 'text', text: `ナビゲーション完了: ${url}` };
    }

    case 'screenshot': {
      const timestamp = Date.now();
      const filepath = path.join(screenshotDir, `screenshot-${timestamp}.png`);
      const buffer = await page.screenshot({ path: filepath, type: 'png' });
      const base64 = buffer.toString('base64');
      log('SCREENSHOT', c.blue, `保存: ${filepath}`);
      return { type: 'image', base64 };
    }

    case 'click': {
      const selector = String(args.selector);
      try {
        await page.click(selector, { timeout: 5000 });
      } catch {
        await page.getByText(selector.replace(/^text=/, '')).first().click({ timeout: 5000 });
      }
      await page.waitForTimeout(300);
      return { type: 'text', text: `クリック完了: ${selector}` };
    }

    case 'type': {
      const selector = String(args.selector);
      const text = String(args.text);
      await page.fill(selector, text, { timeout: 5000 });
      return { type: 'text', text: `入力完了: "${text}" → ${selector}` };
    }

    case 'press_key': {
      await page.keyboard.press(String(args.key));
      await page.waitForTimeout(200);
      return { type: 'text', text: `キー押下: ${args.key}` };
    }

    case 'select': {
      await page.selectOption(String(args.selector), String(args.value), { timeout: 5000 });
      return { type: 'text', text: `選択完了: ${args.value} in ${args.selector}` };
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
          const text = (el as HTMLElement).innerText?.trim().slice(0, 40) || (el as HTMLInputElement).placeholder || '';
          const type = (el as HTMLInputElement).type || '';
          els.push(`<${tag}${id}${type ? ` type="${type}"` : ''}>${text}</${tag}>`);
        });
        return els.slice(0, 50).join('\n');
      });
      return {
        type: 'text',
        text: `URL: ${url}\nタイトル: ${title}\n\nインタラクティブ要素:\n${interactiveEls}\n\nページテキスト:\n${text}`,
      };
    }

    case 'scroll': {
      const pixels = Number(args.pixels) || 300;
      const dir = args.direction === 'up' ? -pixels : pixels;
      await page.mouse.wheel(0, dir);
      await page.waitForTimeout(200);
      return { type: 'text', text: `スクロール: ${args.direction} ${pixels}px` };
    }

    case 'wait': {
      const ms = Math.min(Number(args.ms) || 1000, 5000);
      await page.waitForTimeout(ms);
      return { type: 'text', text: `待機完了: ${ms}ms` };
    }

    default:
      return { type: 'text', text: `不明なツール: ${name}` };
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

// ---- Demo tasks ----
const DEMO_TASKS = [
  'ログインページにアクセスして、admin@example.com とpassword123でログインしてください。ログイン後、タスク一覧ページに移動して現在のタスク一覧を確認してください。',
  '新しいタスク「AIエージェントのテスト」を優先度「高」で追加してください。説明には「Playwright Agentによる自動操作テスト」と入力してください。',
  'タスク一覧を開いて、完了済みのタスクをフィルタリングして確認してください。',
];

// ---- Browser path resolver ----
function resolveBrowserPath(headed: boolean): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    ...(!headed ? ['/opt/pw-browsers/chromium_headless_shell-1194/chrome-linux/headless_shell'] : []),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

// ---- Main agent loop ----
async function runAgent(task: string, headed: boolean): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  log('AGENT', c.green, `タスク開始: ${c.cyan}${task}`);
  console.log();

  const apiKey = process.env.AZURE_OPENAI_API_KEY;
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT;
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT;
  const apiVersion = process.env.AZURE_OPENAI_API_VERSION ?? '2024-08-01-preview';

  if (!apiKey || !endpoint || !deployment) {
    console.error(`${c.red}エラー: 以下の環境変数を設定してください${c.reset}`);
    console.error(`  AZURE_OPENAI_API_KEY      : Azure OpenAI のAPIキー`);
    console.error(`  AZURE_OPENAI_ENDPOINT     : 例) https://<リソース名>.openai.azure.com/`);
    console.error(`  AZURE_OPENAI_DEPLOYMENT   : デプロイ名（例: gpt-4o）`);
    console.error(`  AZURE_OPENAI_API_VERSION  : デフォルト 2024-08-01-preview`);
    process.exit(1);
  }

  log('CONFIG', c.dim, `endpoint=${endpoint} deployment=${deployment} api-version=${apiVersion}`);

  const client = new AzureOpenAI({ apiKey, endpoint, deployment, apiVersion });

  const executablePath = resolveBrowserPath(headed);
  const browser: Browser = await chromium.launch({ headless: !headed, executablePath });
  const page: Page = await browser.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });

  // OpenAI message history (system + user/assistant/tool)
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: task },
  ];

  let iteration = 0;
  let done = false;

  try {
    while (!done && iteration < MAX_ITERATIONS) {
      iteration++;
      log('ITER', c.yellow, `ステップ ${iteration}/${MAX_ITERATIONS}`);

      const response = await client.chat.completions.create({
        model: deployment, // Azure ignores this but SDK requires it
        messages,
        tools: TOOLS,
        tool_choice: 'auto',
        max_tokens: 4096,
      });

      const choice = response.choices[0];
      const assistantMsg = choice.message;

      // Add assistant message to history
      messages.push(assistantMsg);

      // No tool calls → done
      if (choice.finish_reason === 'stop' || !assistantMsg.tool_calls?.length) {
        if (assistantMsg.content) {
          console.log();
          log('DONE', c.green, assistantMsg.content);
        }
        done = true;
        break;
      }

      // Execute tool calls
      const pendingScreenshots: string[] = [];

      for (const toolCall of assistantMsg.tool_calls) {
        if (toolCall.type !== 'function') continue;
        const name = toolCall.function.name;
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(toolCall.function.arguments);
        } catch {
          // ignore parse error
        }

        logTool(name, args);

        let resultText = '';
        try {
          const result = await executeTool(page, name, args, SCREENSHOT_DIR);

          if (result.type === 'image') {
            resultText = 'スクリーンショットを撮影しました（次のメッセージに画像を添付します）';
            pendingScreenshots.push(result.base64);
          } else {
            resultText = result.text;
            log('RESULT', c.gray, resultText);
          }
        } catch (err) {
          resultText = `エラー: ${err instanceof Error ? err.message : String(err)}`;
          log('ERROR', c.red, resultText);
        }

        // Add tool result message
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: resultText,
        });
      }

      // Add screenshots as a user message (GPT-4o vision)
      if (pendingScreenshots.length > 0) {
        const content: OpenAI.Chat.ChatCompletionContentPart[] = [
          { type: 'text', text: 'スクリーンショット画像:' },
          ...pendingScreenshots.map(base64 => ({
            type: 'image_url' as const,
            image_url: {
              url: `data:image/png;base64,${base64}`,
              detail: 'high' as const,
            },
          })),
        ];
        messages.push({ role: 'user', content });
        log('SCREENSHOT', c.blue, `${pendingScreenshots.length}枚の画像をモデルに送信`);
      }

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

  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT ?? 'gpt-4o';

  console.log(`
${c.bold}${c.cyan}╔══════════════════════════════════════════╗
║  Playwright Agent (Azure OpenAI版)      ║
╚══════════════════════════════════════════╝${c.reset}
モデル: ${deployment} (Azure OpenAI)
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
