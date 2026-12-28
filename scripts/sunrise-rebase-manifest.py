#!/usr/bin/env python3
"""分支併完主線後，重做發版基準與清單。只改本機兩個檔，不提交、不推送。

用法：python3 -B scripts/sunrise-rebase-manifest.py 分支名稱

基準 = origin/main 目前的提交，而且必須就是線上版本。清單 = 這個分支相對主線自己改的檔案，一個不多。
主線有還沒上線的 PR 時會停下來：那時的清單得核准別人的檔案，要照 docs/plans/2026-11-code-only-release.md 手動做。
寫完跑 code-only-release.py check-pr 與 test_code_only_release.py，任何一步沒過就把兩個檔還原。
"""
import ast
import json
from pathlib import Path
import re
import subprocess
import sys

RELEASE, MANIFEST = 'scripts/code-only-release.py', 'scripts/code-only-manifest.json'
TESTS = 'scripts/test_code_only_release.py'
LIVE = 'https://sunrise-cafe-six.vercel.app/api/version'
SHA = re.compile(r'[a-f0-9]{40}\Z')
BASELINE = re.compile(r'^APPROVED_BASELINE = "[a-f0-9]{40}"$', re.M)
BUSY = ('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply')


class Refused(Exception):
    pass


def fetch_live():
    result = subprocess.run(['curl', '-fsS', '--proto', '=https', '-m', '15', '--max-filesize', '65536', LIVE],
                            capture_output=True, text=True, check=False)
    try:
        commit = json.loads(result.stdout)['commit'] if result.returncode == 0 else None
    except (ValueError, KeyError, TypeError):
        commit = None
    return commit


def rebuild(root, branch, live=fetch_live):
    """回傳要顯示的文字行；不能安全進行時丟 Refused，檔案保持原樣。"""
    root = Path(root)

    def run(*args):
        return subprocess.run(['git', '-C', str(root), *args], capture_output=True, check=False)

    def git(*args):
        result = run(*args)
        if result.returncode:
            raise Refused(f'git {args[0]} 失敗')
        return result.stdout.decode('utf-8')

    if branch in ('main', 'HEAD') or git('branch', '--show-current').strip() != branch:
        raise Refused(f'目前不在分支 {branch}（也不能是 main）')
    if any((root / git('rev-parse', '--git-path', name).strip()).exists() for name in BUSY):
        raise Refused('合併還沒做完，先解完衝突並提交')
    if git('status', '--porcelain', '--untracked-files=all'):
        raise Refused('工作區不乾淨（含未追蹤的檔案），先提交或移走')
    git('fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main')
    main, head = (git('rev-parse', '--verify', name + '^{commit}').strip() for name in ('refs/remotes/origin/main', 'HEAD'))
    if run('merge-base', '--is-ancestor', main, head).returncode:
        raise Refused('還沒併入最新的主線，先執行 git merge origin/main')
    commit = live()
    if not isinstance(commit, str) or not SHA.fullmatch(commit):
        raise Refused('讀不到線上版本，不猜')
    if commit != main:
        raise Refused(f'線上版本 {commit[:9]} 不是主線 {main[:9]}：主線有未上線的變更，或線上不是主線')

    release, manifest = root / RELEASE, root / MANIFEST
    before = release.read_bytes(), manifest.read_bytes()
    text = before[0].decode('utf-8')
    if len(BASELINE.findall(text)) != 1:
        raise Refused(f'{RELEASE} 的 APPROVED_BASELINE 不是剛好一行')
    theirs = git('show', f'{main}:{RELEASE}')
    # 免列的檔案以主線的名單為準；分支自己加進名單的，照樣列出來給人看。
    exempt = control_files(theirs)

    # 兩點比較：主線已是祖先，所以差異就是這個分支自己的改動。
    raw = git('diff', '--raw', '--no-abbrev', '--no-renames', '-z', main, head).split('\0')[:-1]
    approved, notes = {}, []
    for info, path in zip(raw[::2], raw[1::2], strict=True):
        _, mode, _, blob, status = info.split(' ')
        if '__pycache__' in path or path.endswith('.pyc'):
            raise Refused(f'不收編譯檔：{path}')
        if path in exempt:
            if path not in (RELEASE, MANIFEST):
                notes.append(f'注意：{path} 是發版控制檔，不列清單也會放行，請人看過')
            continue
        if status == 'D':
            raise Refused(f'這條發版路徑不收刪除的檔案：{path}')
        if mode != '100644':
            raise Refused(f'這條發版路徑只收一般檔案（100644）：{path} 是 {mode}')
        if path.endswith('.sql') or path == 'scripts/production-migration-plan.json':
            notes.append(f'注意：資料庫檔案 {path}。發版不會執行 SQL，先確認已照正式流程套用')
        approved[path] = blob
    if not approved:
        raise Refused('這個分支沒有要列進清單的檔案')
    if BASELINE.sub('', text) != BASELINE.sub('', theirs):
        notes.append(f'注意：分支另外改了 {RELEASE}，請人看過')

    try:
        release.write_bytes(BASELINE.sub(f'APPROVED_BASELINE = "{main}"', text).encode('utf-8'))
        manifest.write_text(json.dumps({'baseline': main, 'approved_files': dict(sorted(approved.items()))},
                                       ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        for name, args in (('發版清單檢查', ['-I', RELEASE, 'check-pr', main]), (TESTS, [TESTS])):
            result = subprocess.run([sys.executable, '-B', *args], cwd=root, capture_output=True, check=False)
            if result.returncode:
                raise Refused(f'{name}沒過，兩個檔已還原')
    except BaseException:
        release.write_bytes(before[0])
        manifest.write_bytes(before[1])
        raise
    return [f'基準：{main}', f'清單 {len(approved)} 個檔案：', *('  ' + path for path in sorted(approved)), *notes,
            '清單檢查與測試都過了。只改了本機兩個檔，沒有提交也沒有推送；看過 git diff 再自己提交。']


def control_files(text):
    """只讀名單的字面值，不執行程式。"""
    found = re.search(r'^CONTROL_FILES = frozenset\((\{\n.*?^\})\)$', text, re.M | re.S)
    if not found:
        raise Refused('主線的 CONTROL_FILES 讀不出來')
    return ast.literal_eval(found[1])


def main():
    if len(sys.argv) != 2 or sys.argv[1].startswith('-'):
        raise SystemExit(__doc__)
    root = subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.strip()
    try:
        print('\n'.join(rebuild(root, sys.argv[1])))
    except Refused as error:
        raise SystemExit(f'停下來：{error}') from None


if __name__ == '__main__':
    main()
