#!/usr/bin/env python3
"""sunrise-rebase-manifest.py 的離線測試：用完即丟的 git 庫、本機 origin、假的線上版本。"""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('rebase_manifest', HERE / 'sunrise-rebase-manifest.py')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
ENV = {'PATH': os.environ['PATH'], 'LC_ALL': 'C', 'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_GLOBAL': os.devnull,
       'GIT_TERMINAL_PROMPT': '0', 'GIT_AUTHOR_NAME': 'T', 'GIT_AUTHOR_EMAIL': 't@example.invalid',
       'GIT_COMMITTER_NAME': 'T', 'GIT_COMMITTER_EMAIL': 't@example.invalid'}


class Tests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patch = mock.patch.dict(os.environ, ENV, clear=True)
        patch.start(); self.addCleanup(patch.stop)
        self.repo = Path(folder.name) / 'repo'
        origin = Path(folder.name) / 'origin.git'
        subprocess.run(['git', 'init', '-q', '--bare', '-b', 'main', str(origin)], check=True)
        subprocess.run(['git', 'init', '-q', '-b', 'main', str(self.repo)], check=True)
        self.git('remote', 'add', 'origin', str(origin))
        for name in ('code-only-release.py', 'code-only-source.py', 'code-only-manifest.json'):
            self.write('scripts/' + name, (HERE / name).read_text(encoding='utf-8'))
        self.write(m.TESTS, 'print("synthetic test file")\n')
        self.write('src/keep.ts', 'same\n'); self.write('src/old.ts', 'old\n')
        self.commit('base'); self.git('push', '-q', 'origin', 'main')
        self.git('switch', '-qc', 'fix/x')
        self.write('src/a.ts', 'mine\n'); self.write('docs/說明 1.md', '內容\n')
        self.commit('mine')

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.repo), *args], capture_output=True, text=True, check=True).stdout.strip()

    def write(self, path, text):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding='utf-8')

    def commit(self, message):
        self.git('add', '-A'); self.git('commit', '-qm', message)

    def main(self):
        return self.git('rev-parse', 'origin/main')

    def advance_main(self, path='src/theirs.ts', text='theirs\n'):
        self.git('switch', '-q', 'main'); self.write(path, text); self.commit('theirs')
        self.git('push', '-q', 'origin', 'main'); self.git('switch', '-q', 'fix/x')

    def rebuild(self, live=None):
        return '\n'.join(m.rebuild(self.repo, 'fix/x', lambda: live or self.main()))

    def refuses(self, reason, live=None):
        before = {p: (self.repo / p).read_bytes() for p in (m.RELEASE, m.MANIFEST)}
        with self.assertRaisesRegex(m.Refused, reason):
            m.rebuild(self.repo, 'fix/x', live or self.main)
        self.assertEqual(before, {p: (self.repo / p).read_bytes() for p in before})

    def approved(self):
        data = json.loads((self.repo / m.MANIFEST).read_text(encoding='utf-8'))
        self.assertEqual(set(data), {'baseline', 'approved_files'})
        self.assertEqual(data['baseline'], self.main())
        self.assertIn(f'\nAPPROVED_BASELINE = "{self.main()}"\n', (self.repo / m.RELEASE).read_text(encoding='utf-8'))
        return data['approved_files']

    def test_lists_only_the_branch_files_after_merging_main(self):
        self.advance_main()
        self.git('merge', '-q', '--no-edit', 'main')
        head = self.git('rev-parse', 'HEAD')
        self.rebuild()
        self.assertEqual(self.approved(), {p: self.git('rev-parse', 'HEAD:' + p) for p in ('src/a.ts', 'docs/說明 1.md')})
        # 只動本機兩個檔：沒有新提交，遠端沒有這個分支。
        self.assertEqual(self.git('rev-parse', 'HEAD'), head)
        self.assertEqual(self.git('diff', '--name-only').split(), [m.MANIFEST, m.RELEASE])
        self.assertEqual(self.git('ls-remote', '--heads', 'origin').count('refs/heads/'), 1)
        # 提交後，跟 CI 同一支檢查仍然通過；再跑一次結果不變。
        self.commit('manifest')
        subprocess.run(['python3', '-B', '-I', m.RELEASE, 'check-pr', self.main()], cwd=self.repo, check=True, capture_output=True)
        self.rebuild()
        self.assertEqual(self.git('status', '--porcelain'), '')

    def test_refuses_when_main_is_not_merged_even_if_the_local_ref_is_old(self):
        self.advance_main()
        self.git('update-ref', 'refs/remotes/origin/main', self.git('rev-parse', 'main~1'))
        self.refuses('還沒併入最新的主線')

    def test_refuses_unreleased_main_or_unknown_live(self):
        first = self.main()
        self.advance_main()
        self.git('merge', '-q', '--no-edit', 'main')
        self.refuses('主線有未上線的變更', lambda: first)
        for answer in (None, '', 'abc', 7, self.main() + '\n'):
            self.refuses('讀不到線上版本', lambda answer=answer: answer)

    def test_refuses_dirty_tree_conflicts_and_wrong_branch(self):
        self.write('new.txt', 'x'); self.refuses('工作區不乾淨')
        (self.repo / 'new.txt').unlink()
        self.write('src/keep.ts', 'changed\n'); self.refuses('工作區不乾淨')
        self.git('checkout', '-q', '--', 'src/keep.ts')
        for branch in ('main', 'HEAD', 'fix/y'):
            with self.assertRaisesRegex(m.Refused, '目前不在分支'):
                m.rebuild(self.repo, branch, self.main)
        self.advance_main('src/a.ts', 'conflict\n')
        with self.assertRaises(subprocess.CalledProcessError):
            self.git('merge', '-q', '--no-edit', 'main')
        self.refuses('合併還沒做完')
        self.write('src/a.ts', 'solved\n'); self.git('add', '-A')  # 解完但沒提交也不行
        self.refuses('合併還沒做完')

    def test_refuses_what_the_release_path_cannot_carry(self):
        self.git('rm', '-q', 'src/old.ts'); self.git('commit', '-qm', 'delete')
        self.refuses('不收刪除的檔案：src/old.ts')
        self.git('revert', '--no-edit', 'HEAD')
        (self.repo / 'run.sh').write_text('x'); (self.repo / 'run.sh').chmod(0o755); self.commit('mode')
        self.refuses('只收一般檔案')
        self.git('rm', '-q', 'run.sh'); (self.repo / 'link').symlink_to('src/a.ts'); self.commit('link')
        self.refuses('只收一般檔案')
        self.git('rm', '-q', 'link'); self.write('src/x.pyc', 'x'); self.commit('pyc')
        self.refuses('不收編譯檔')

    def test_refuses_an_empty_list_and_a_broken_constant(self):
        self.git('rm', '-qr', 'src/a.ts', 'docs'); self.git('commit', '-qm', 'nothing left')
        self.refuses('沒有要列進清單的檔案')
        text = (self.repo / m.RELEASE).read_text(encoding='utf-8')
        self.write(m.RELEASE, m.BASELINE.sub(lambda hit: f'<<<<<<< HEAD\n{hit[0]}\n=======\n{hit[0]}\n>>>>>>> x', text)); self.commit('markers')
        self.refuses('不是剛好一行')

    def test_restores_both_files_when_a_check_fails(self):
        self.write(m.TESTS, 'raise SystemExit(1)\n'); self.commit('failing test')
        self.refuses('沒過，兩個檔已還原')
        self.assertEqual(self.git('status', '--porcelain'), '')

    def test_points_out_control_and_database_files(self):
        self.write('supabase/migration-x.sql', '-- synthetic\n')
        self.write('scripts/production-identity.sh', 'x\n')
        text = (self.repo / m.RELEASE).read_text(encoding='utf-8')
        # 分支自己把檔案加進免列名單：清單仍然要列，也要提醒。
        self.write(m.RELEASE, text.replace("CONTROL_FILES = frozenset({\n", "CONTROL_FILES = frozenset({\n    'src/a.ts',\n"))
        self.commit('more')
        out = self.rebuild()
        self.assertIn('資料庫檔案 supabase/migration-x.sql', out)
        self.assertIn('scripts/production-identity.sh 是發版控制檔', out)
        self.assertIn(f'分支另外改了 {m.RELEASE}', out)
        self.assertEqual(set(self.approved()), {'src/a.ts', 'docs/說明 1.md', 'supabase/migration-x.sql'})


if __name__ == '__main__': unittest.main()
