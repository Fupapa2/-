# Playwright Agent POC

Claude AI + Playwright でブラウザを自然言語で操作するエージェントのPOCです。

## 概要

```
タスク（自然言語）
      ↓
 Claude AI (claude-sonnet-4-6)
      ↓ tool_use
 Playwright ツール群
  ├── navigate  - URL移動
  ├── screenshot - 画面キャプチャ
  ├── click      - 要素クリック
  ├── type       - テキスト入力
  ├── select     - ドロップダウン選択
  └── ...
      ↓
 ブラウザ操作 → スクリーンショット → Claudeにフィードバック
      ↓
 タスク完了
```

## セットアップ

### 1. 依存関係のインストール

```bash
cd playwright-agent
npm install
npx playwright install chromium
```

### 2. APIキーの設定

```bash
cp ../.env.example .env
# .env を編集して ANTHROPIC_API_KEY を設定
export ANTHROPIC_API_KEY=your_key_here
```

### 3. デモサイトの起動

```bash
npm run serve
# http://localhost:3000 でデモサイトが起動
```

## 使い方

### インタラクティブモード（REPL）

```bash
npm run agent
```

起動後、プロンプトにタスクを日本語で入力します：

```
タスク> ログインページにアクセスして admin@example.com でログインしてください
タスク> 新しいタスク「会議の準備」を優先度高で追加してください
タスク> exit
```

### デモモード（3つのタスクを自動実行）

```bash
npm run agent:demo
```

### ヘッドフルモード（ブラウザを表示して実行）

```bash
npm run agent:headed
```

### コマンドライン引数でタスク指定

```bash
npm run agent -- "タスク一覧を開いて完了済みタスクを確認してください"
```

## デモサイト

`demo-site/` にあるタスク管理Webアプリです。

| ページ | URL | 説明 |
|--------|-----|------|
| ホーム | `/index.html` | トップページ |
| ログイン | `/login.html` | 認証フォーム |
| タスク一覧 | `/tasks.html` | タスク管理メイン |
| タスク追加 | `/add-task.html` | 新規タスクフォーム |

**デモ用ログイン情報**
- Email: `admin@example.com`
- Password: `password123`

## ファイル構成

```
.
├── demo-site/          # デモ用Webサイト
│   ├── index.html
│   ├── login.html
│   ├── tasks.html
│   ├── add-task.html
│   ├── style.css
│   └── app.js
├── playwright-agent/   # エージェント本体
│   ├── agent.ts        # メインエージェント
│   ├── package.json
│   ├── tsconfig.json
│   └── screenshots/    # スクリーンショット保存先
└── .env.example
```

## 動作の仕組み

1. ユーザーがタスクを自然言語で入力
2. Claudeがタスクを分析し、適切なPlaywrightツールを選択
3. Playwrightがブラウザを操作し、スクリーンショットで結果を確認
4. Claudeがスクリーンショットを見て次のアクションを決定
5. タスク完了まで繰り返す（最大20ステップ）

スクリーンショットは `playwright-agent/screenshots/` に自動保存されます。
