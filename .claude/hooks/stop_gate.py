#!/usr/bin/env python3
"""Claude Code Stop hook: before an agent says "done", run scripts/agent-prepush.sh on the committed work.

Exit 2 (Claude keeps working, stderr is the reason) only when the checks ran and failed. Everything else exits 0;
a check that could not run says why. It blocks once: when Claude is already continuing because of this hook, exit 0.

Like prepush_guard.py, this runs without anyone approving it, so it never runs scripts nobody reviewed: when code
under scripts/ (or node_modules) differs from main, committed or not, it steps aside. code-only-manifest.json is
the exception: it is data, and almost every PR has to edit it.
The checks compare commits, so uncommitted work is not judged: with no commit yet there is nothing to run.
Not a security boundary; CI is the real gate.
"""
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
TIMEOUT = 70  # seconds for the list; .claude/settings.json gives the hook 90
CODE = ("scripts/", ":(exclude)scripts/code-only-manifest.json", ":(glob)**/node_modules/**", ":(glob)**/node_modules")


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, timeout=10)


def note(why):
    print(json.dumps({"systemMessage": f"收工檢查沒有跑：{why}。CI 仍會檢查。"}, ensure_ascii=False))
    return 0


def gate():
    base = git("merge-base", "origin/main", "HEAD").stdout.strip()
    if not base:
        return note("找不到 origin/main（先 git fetch origin main）")
    dirty = git("status", "--porcelain", "--untracked-files=all").stdout.strip()
    if not git("diff", "--name-only", base, "HEAD").stdout.strip():
        return note("改動還沒 commit") if dirty else 0
    if (git("diff", "--quiet", base, "HEAD", "--", *CODE).returncode
            or git("status", "--porcelain", "--untracked-files=all", "--", *CODE).stdout.strip()):
        return note("這個分支改了 scripts/ 的程式，沒人看過的檢查不自動執行")
    body = git("show", "HEAD:scripts/agent-prepush.sh").stdout
    if not body:
        return note("沒有 scripts/agent-prepush.sh")
    missing = [t for t in ("bash", "node", "python3") if not shutil.which(t)]  # else the list reports them as failures
    if missing:
        return note(f"缺少工具 {'、'.join(missing)}")
    r = subprocess.run(["bash", "-s"], input=body, cwd=ROOT, capture_output=True, text=True, timeout=TIMEOUT)
    if r.returncode != 1:  # 1 = a check failed; anything else (127 = missing tool...) = the list itself did not run
        return 0 if r.returncode == 0 else note(f"檢查程式異常結束（{r.returncode}）")
    print("stop_gate: blocked")  # with an empty stdout, Claude Code ignores exit 2 when stderr says "No such file"
    print("收工檢查沒過（scripts/agent-prepush.sh）。修好並 commit 再收工；如果不是你的改動造成、或需要負責人決定"
          "（例如發版基準），不要硬改，在回報裡寫清楚哪一項沒過。\n"
          + ("注意：還有沒 commit 的改動，上面的檢查沒有算進去。\n" if dirty else "")
          + (r.stdout + r.stderr)[-1500:], file=sys.stderr)
    return 2


def main():
    try:
        if json.load(sys.stdin).get("stop_hook_active"):
            return 0
        return gate()
    except (OSError, ValueError, AttributeError, subprocess.SubprocessError) as e:
        return note(type(e).__name__)


if __name__ == "__main__":
    sys.exit(main())
