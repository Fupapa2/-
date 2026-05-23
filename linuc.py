#!/usr/bin/env python3
"""LinuC Level 1 学習CLIツール"""

import sys
import json
import random
import argparse
from pathlib import Path
from textwrap import wrap

try:
    import yaml
except ImportError:
    print("PyYAML が必要です: pip install pyyaml")
    sys.exit(1)

SCRIPT_DIR = Path(__file__).parent
DEFAULT_QUESTIONS = SCRIPT_DIR / "questions.yaml"
DEFAULT_STATS = SCRIPT_DIR / "stats.json"
WEAK_THRESHOLD = 0.60


# ── ANSI colors ────────────────────────────────────────────────────────────────

class C:
    RESET  = "\033[0m"
    BOLD   = "\033[1m"
    DIM    = "\033[2m"
    GREEN  = "\033[32m"
    RED    = "\033[31m"
    YELLOW = "\033[33m"
    CYAN   = "\033[36m"
    WHITE  = "\033[37m"
    BG_GREEN = "\033[42m"
    BG_RED   = "\033[41m"

_use_color = sys.stdout.isatty()

def col(code: str, text: str) -> str:
    return f"{code}{text}{C.RESET}" if _use_color else text

def bold(t):   return col(C.BOLD,   t)
def dim(t):    return col(C.DIM,    t)
def green(t):  return col(C.GREEN,  t)
def red(t):    return col(C.RED,    t)
def yellow(t): return col(C.YELLOW, t)
def cyan(t):   return col(C.CYAN,   t)


# ── I/O helpers ────────────────────────────────────────────────────────────────

def sep(char="─", width=52, color=C.DIM):
    print(col(color, char * width))

def header(title: str):
    sep("━", color=C.CYAN)
    print(bold(f"  {title}"))
    sep("━", color=C.CYAN)


# ── Data layer ─────────────────────────────────────────────────────────────────

def load_questions(path: Path) -> list:
    if not path.exists():
        print(red(f"問題ファイルが見つかりません: {path}"))
        sys.exit(1)
    with open(path, encoding="utf-8") as f:
        data = yaml.safe_load(f)
    return data.get("questions", [])


def load_stats(path: Path) -> dict:
    if path.exists():
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return {}


def save_stats(path: Path, stats: dict) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(stats, f, ensure_ascii=False, indent=2)


def correct_rate(stat: dict) -> float:
    attempts = stat.get("attempts", 0)
    return stat.get("correct", 0) / attempts if attempts else 1.0


def stat_label(stat: dict) -> str:
    attempts = stat.get("attempts", 0)
    if attempts == 0:
        return dim("未挑戦")
    rate = correct_rate(stat)
    pct = f"{rate:.0%}"
    if rate <= WEAK_THRESHOLD:
        return yellow(f"正答率 {pct} ⚠")
    return green(f"正答率 {pct}")


# ── Quiz runner ────────────────────────────────────────────────────────────────

def ask_question(q: dict, idx: int, total: int, stat: dict) -> bool | None:
    """Return True=correct, False=wrong, None=quit."""
    qid     = q["id"]
    cat     = q.get("category", "一般")
    choices = q["choices"]
    answer  = q["answer"]  # 0-based

    print()
    sep("━", color=C.CYAN)
    label = stat_label(stat.get(qid, {}))
    print(f"  {cyan(cat)}  問題 {bold(str(idx))}/{total}  {label}")
    sep("━", color=C.CYAN)
    print()

    # Wrap long question text
    for line in wrap(q["question"], width=60):
        print(f"  {bold(line)}")
    print()

    for i, choice in enumerate(choices, 1):
        print(f"  {cyan(str(i)+')'):>8}  {choice}")
    print()

    while True:
        try:
            raw = input(dim("  回答 (1–{n}, q=終了): ").replace("{n}", str(len(choices)))).strip()
        except (KeyboardInterrupt, EOFError):
            return None

        if raw.lower() == "q":
            return None
        if raw.isdigit() and 1 <= int(raw) <= len(choices):
            user = int(raw) - 1  # 0-based
            break
        print(f"  {yellow('1〜'+str(len(choices))+'の数字を入力してください。')}")

    print()
    if user == answer:
        print(f"  {green(bold('✓  正解！'))}")
        result = True
    else:
        print(f"  {red(bold('✗  不正解'))}  (正解: {answer+1}. {bold(choices[answer])})")
        result = False

    print()
    sep()
    explanation = q.get("explanation", "").strip().replace("\n", " ")
    print(f"  {dim('解説')}")
    for line in wrap(explanation, width=56):
        print(f"  {line}")
    sep()

    return result


def run_quiz(questions: list, stats: dict, stats_path: Path) -> None:
    if not questions:
        print(yellow("出題する問題がありません。"))
        return

    total           = len(questions)
    session_correct = 0
    session_total   = 0

    print()
    header(f" LinuC クイズ  全 {total} 問")
    print(dim("  q を入力するといつでも終了できます"))

    for idx, q in enumerate(questions, 1):
        qid = q["id"]

        result = ask_question(q, idx, total, stats)

        if result is None:  # quit
            print()
            print(dim("  中断しました。"))
            break

        session_total += 1
        if qid not in stats:
            stats[qid] = {"attempts": 0, "correct": 0}
        stats[qid]["attempts"] += 1

        if result:
            session_correct += 1
            stats[qid]["correct"] += 1

        if idx < total and result is not None:
            try:
                input(dim("\n  [Enter] で次の問題へ..."))
            except (KeyboardInterrupt, EOFError):
                break

    save_stats(stats_path, stats)

    if session_total:
        rate = session_correct / session_total
        color = green if rate >= 0.8 else (yellow if rate >= 0.6 else red)
        print()
        sep("═", color=C.CYAN)
        print(f"  {bold('結果')}  {color(str(session_correct))}/{session_total} 正解"
              f"  ({color(f'{rate:.0%}')})")
        sep("═", color=C.CYAN)
        print()


# ── Commands ───────────────────────────────────────────────────────────────────

def cmd_quiz(args, questions_path: Path, stats_path: Path) -> None:
    all_q  = load_questions(questions_path)
    stats  = load_stats(stats_path)

    if args.category:
        questions = [q for q in all_q if q.get("category") == args.category]
        if not questions:
            cats = sorted({q.get("category", "一般") for q in all_q})
            print(red(f"カテゴリ '{args.category}' が見つかりません。"))
            print(f"利用可能なカテゴリ: {', '.join(cats)}")
            return
    elif args.weak:
        questions = [
            q for q in all_q
            if stats.get(q["id"], {}).get("attempts", 0) > 0
            and correct_rate(stats[q["id"]]) <= WEAK_THRESHOLD
        ]
        if not questions:
            print(green("苦手問題はありません！全問正答率60%超えています。"))
            return
        print(yellow(f"苦手問題 {len(questions)} 問を出題します（正答率60%以下）"))
    else:
        questions = list(all_q)

    if not args.no_shuffle:
        random.shuffle(questions)

    if args.count and 0 < args.count < len(questions):
        questions = questions[: args.count]

    run_quiz(questions, stats, stats_path)


def cmd_stats(args, questions_path: Path, stats_path: Path) -> None:
    all_q = load_questions(questions_path)
    stats = load_stats(stats_path)

    if not stats:
        print()
        print(yellow("  まだ学習記録がありません。"))
        print(f"  {bold('linuc quiz')} でクイズを開始しましょう！")
        print()
        return

    q_map = {q["id"]: q for q in all_q}

    total_attempts = sum(s["attempts"] for s in stats.values())
    total_correct  = sum(s["correct"]  for s in stats.values())
    overall_rate   = total_correct / total_attempts if total_attempts else 0

    print()
    header(" LinuC 学習統計")
    print()
    rate_color = green if overall_rate >= 0.8 else (yellow if overall_rate >= 0.6 else red)
    print(f"  総回答数  {bold(str(total_attempts))}  "
          f"正解  {bold(str(total_correct))}  "
          f"正答率  {rate_color(bold(f'{overall_rate:.1%}'))}")
    print()

    # Category breakdown
    cat_stats: dict[str, dict] = {}
    for qid, s in stats.items():
        cat = q_map.get(qid, {}).get("category", "一般")
        cs  = cat_stats.setdefault(cat, {"attempts": 0, "correct": 0})
        cs["attempts"] += s["attempts"]
        cs["correct"]  += s["correct"]

    if cat_stats:
        print(f"  {bold('カテゴリ別正答率')}")
        sep()
        for cat, cs in sorted(cat_stats.items()):
            rate    = cs["correct"] / cs["attempts"] if cs["attempts"] else 0
            filled  = int(rate * 20)
            bar     = "█" * filled + "░" * (20 - filled)
            c_bar   = green(bar) if rate >= 0.8 else (yellow(bar) if rate >= 0.6 else red(bar))
            mark    = f"  {yellow('⚠ 苦手')}" if rate <= WEAK_THRESHOLD else ""
            print(f"  {cat:<18} {c_bar}  {rate:>4.0%}{mark}")
        print()

    # Per-question detail
    attempted = [(qid, s) for qid, s in stats.items() if s.get("attempts", 0) > 0]
    attempted.sort(key=lambda x: correct_rate(x[1]))

    weak = [(qid, s) for qid, s in attempted if correct_rate(s) <= WEAK_THRESHOLD]
    if weak:
        print(f"  {bold(red('苦手問題'))}  (正答率60%以下)")
        sep()
        for qid, s in weak:
            rate = correct_rate(s)
            q    = q_map.get(qid, {})
            text = q.get("question", qid)
            if len(text) > 44:
                text = text[:43] + "…"
            print(f"  {red(f'{rate:.0%}'):>8}  {text}")
        print()
        print(f"  {dim('→')} {bold('linuc quiz --weak')} で苦手問題だけ練習できます")
        print()
    else:
        print(f"  {green(bold('苦手問題はありません！'))} よくできています。")
        print()


# ── Entry point ────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(
        prog="linuc",
        description="LinuC Level 1 学習CLIツール",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="例:\n"
               "  linuc quiz                  # ランダム全問\n"
               "  linuc quiz -c ファイルシステム  # カテゴリ指定\n"
               "  linuc quiz --weak           # 苦手問題のみ\n"
               "  linuc quiz -n 5             # 5問だけ\n"
               "  linuc stats                 # 統計表示",
    )
    parser.add_argument(
        "--questions", type=Path, default=DEFAULT_QUESTIONS,
        metavar="FILE", help=f"問題YAMLファイルのパス (デフォルト: {DEFAULT_QUESTIONS.name})",
    )
    parser.add_argument(
        "--stats-file", type=Path, default=DEFAULT_STATS,
        metavar="FILE", help=f"統計JSONファイルのパス (デフォルト: {DEFAULT_STATS.name})",
    )

    sub = parser.add_subparsers(dest="command")

    qp = sub.add_parser("quiz", help="クイズを開始する")
    qp.add_argument("--category", "-c", metavar="CAT",
                    help="カテゴリを指定して出題")
    qp.add_argument("--weak", "-w", action="store_true",
                    help="苦手問題（正答率60%%以下）のみ出題")
    qp.add_argument("--count", "-n", type=int, metavar="N",
                    help="出題数を指定")
    qp.add_argument("--no-shuffle", action="store_true",
                    help="問題順をシャッフルしない")

    sub.add_parser("stats", help="学習統計を表示する")

    args = parser.parse_args()

    if args.command == "quiz":
        cmd_quiz(args, args.questions, args.stats_file)
    elif args.command == "stats":
        cmd_stats(args, args.questions, args.stats_file)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
