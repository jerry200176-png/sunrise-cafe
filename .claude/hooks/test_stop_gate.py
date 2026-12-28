#!/usr/bin/env python3
"""Self-check for stop_gate.py: python3 -B .claude/hooks/test_stop_gate.py (no dependencies; also run by test_prepush_guard.py)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    git_only = os.path.realpath(tempfile.mkdtemp(prefix="stop-gate-path-"))
    os.symlink(shutil.which("git"), os.path.join(git_only, "git"))
    tmp = os.path.realpath(tempfile.mkdtemp(prefix="stop-gate-test-"))
    fails = []
    ran = os.path.join(tmp, ".git", "ran")
    git = lambda *a: subprocess.run(["git", "-C", tmp, "-c", "user.email=t@e.com", "-c", "user.name=T", *a],
                                    check=True, capture_output=True)

    def write(path, body):
        os.makedirs(os.path.dirname(os.path.join(tmp, path)), exist_ok=True)
        with open(os.path.join(tmp, path), "w") as fh:
            fh.write(body)

    def commit(path, body, merged=False):
        write(path, body)
        git("add", "-A")
        git("commit", "-q", "-m", "x")
        if merged:
            git("update-ref", "refs/remotes/origin/main", "HEAD")

    def case(name, rc, executed, text="", stdin='{"stop_hook_active": false}', path=None):
        if os.path.exists(ran):
            os.remove(ran)
        r = subprocess.run([sys.executable, "-I", os.path.join(tmp, ".claude", "hooks", "stop_gate.py")],
                           input=stdin, capture_output=True, text=True, cwd=tmp, timeout=30,
                           env={**os.environ, "PATH": path or os.environ["PATH"]})
        got = (r.returncode, os.path.exists(ran))
        if got != (rc, executed) or text not in r.stdout + r.stderr or (not text and r.stdout + r.stderr):
            fails.append(f"{name}: expected {(rc, executed, text)}, got {got}: {(r.stdout + r.stderr)[:300]}")

    try:
        git("init", "-q", "-b", "feature/x")
        write(".git/info/exclude", ".claude/\n")
        shutil.copytree(HERE, os.path.join(tmp, ".claude", "hooks"), ignore=shutil.ignore_patterns("__pycache__"))
        script = "scripts/agent-prepush.sh"
        red = f"touch {ran}\necho 'FAIL  rulebook'\nexit 1\n"

        commit(script, red, merged=True)
        case("nothing changed", 0, False)
        write("a.txt", "1")
        case("only uncommitted work", 0, False, "還沒 commit")
        commit("a.txt", "1")
        case("failing check blocks with the reason", 2, True, "FAIL  rulebook")
        case("no node installed", 0, False, "缺少工具", path=git_only)
        case("already continuing", 0, False, stdin='{"stop_hook_active": true}')
        case("bad stdin", 0, False, "沒有跑", stdin="x")
        write("a.txt", "2")
        case("uncommitted work on top is pointed out", 2, True, "還有沒 commit")
        commit("scripts/code-only-manifest.json", "{}")
        case("editing the release list does not switch the check off", 2, True, "FAIL  rulebook")
        write("scripts/new.py", "")
        case("uncommitted code in scripts/ is never run", 0, False, "scripts/")
        commit("scripts/new.py", "")
        case("branch-only code in scripts/ is never run", 0, False, "scripts/")
        commit(script, f"touch {ran}\nexit 0\n", merged=True)
        commit("b.txt", "1")
        case("passing check is silent", 0, True)
        commit(script, f"touch {ran}\nno-such-tool-xyz\n", merged=True)
        commit("c.txt", "1")
        case("missing tool does not block", 0, True, "127")
        git("update-ref", "-d", "refs/remotes/origin/main")
        case("no origin/main", 0, False, "origin/main")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.rmtree(git_only, ignore_errors=True)
    print("\n".join(fails) or "OK: stop_gate")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
