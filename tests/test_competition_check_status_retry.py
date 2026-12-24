"""Exercise the real Git push boundary against an isolated second clone."""
import contextlib
import json
import shlex
import subprocess
import tempfile
import unittest
from pathlib import Path

from updater import publish_competition_check_status_retry as publisher


def git(directory, *args):
    return subprocess.check_output(["git", "-C", str(directory), *args], text=True).strip()


class StatusPublicationTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.remote = root / "remote.git"
        self.writer = root / "writer"
        self.monitor = root / "monitor"
        git(root, "init", "--bare", "--initial-branch=main", str(self.remote))
        git(root, "clone", str(self.remote), str(self.writer))
        git(self.remote, "config", "receive.denyNonFastForwards", "true")
        self.configure(self.writer)
        (self.writer / "beta").mkdir()
        (self.writer / publisher.STATUS).write_text('{"initial":true}\n')
        (self.writer / "competition.json").write_text('{"generation":0}\n')
        git(self.writer, "add", ".")
        git(self.writer, "commit", "-m", "initial")
        git(self.writer, "push", "origin", "main")
        git(root, "clone", "--depth=1", self.remote.as_uri(), str(self.monitor))
        self.configure(self.monitor)
        self.generated_from = []

    @staticmethod
    def configure(repo):
        git(repo, "config", "user.name", "Isolation test")
        git(repo, "config", "user.email", "test@example.invalid")

    def competing_pushes(self, count):
        # Real independent writes after the publisher's push has read main and
        # before it sends its ref update. Git, rather than a mock, rejects it.
        hook = self.monitor / ".git/hooks/pre-push"
        hook.write_text(f"""#!/bin/sh
set -eu
counter="$(git rev-parse --git-path collision-count)"
n=0
if [ -f "$counter" ]; then n=$(cat "$counter"); fi
if [ "$n" -ge {count} ]; then exit 0; fi
n=$((n+1))
printf '%s\n' "$n" > "$counter"
cd {shlex.quote(str(self.writer))}
printf '{{"generation":%s}}\n' "$n" > competition.json
git add competition.json
git commit -qm "competing competition writer $n"
git push -q origin main
""")
        hook.chmod(0o755)

    def generator(self):
        observed = json.loads(Path("competition.json").read_text())["generation"]
        self.generated_from.append(observed)
        Path(publisher.STATUS).write_text(json.dumps({"observed": observed}) + "\n")

    def remote_file(self, name):
        return json.loads(git(self.remote, "show", f"main:{name}"))

    def test_real_collision_regenerates_against_competing_tip(self):
        self.competing_pushes(1)
        with contextlib.chdir(self.monitor):
            publisher.publish(self.generator)
        self.assertEqual(self.generated_from, [0, 1])
        self.assertEqual(self.remote_file("competition.json"), {"generation": 1})
        self.assertEqual(self.remote_file(publisher.STATUS), {"observed": 1})
        self.assertEqual(git(self.remote, "diff", "--name-only", "main^", "main"), publisher.STATUS)
        self.assertEqual(git(self.remote, "rev-parse", "main^"), git(self.writer, "rev-parse", "HEAD"))

    def test_main_advanced_before_push_advertisement(self):
        def generate_then_compete():
            self.generator()
            if len(self.generated_from) == 1:
                (self.writer / "competition.json").write_text('{"generation":1}\n')
                git(self.writer, "add", "competition.json")
                git(self.writer, "commit", "-m", "advance before advertisement")
                git(self.writer, "push", "origin", "main")

        with contextlib.chdir(self.monitor):
            publisher.publish(generate_then_compete)
        self.assertEqual(self.generated_from, [0, 1])
        self.assertEqual(self.remote_file(publisher.STATUS), {"observed": 1})

    def test_third_attempt_can_publish(self):
        self.competing_pushes(2)
        with contextlib.chdir(self.monitor):
            publisher.publish(self.generator)
        self.assertEqual(self.generated_from, [0, 1, 2])
        self.assertEqual(self.remote_file(publisher.STATUS), {"observed": 2})

    def test_real_sustained_contention_fails_after_three_attempts(self):
        self.competing_pushes(10)
        with contextlib.chdir(self.monitor), self.assertRaisesRegex(RuntimeError, "three contention"):
            publisher.publish(self.generator)
        self.assertEqual(self.generated_from, [0, 1, 2])
        self.assertEqual(self.remote_file("competition.json"), {"generation": 3})
        self.assertEqual(self.remote_file(publisher.STATUS), {"initial": True})
        self.assertEqual(git(self.remote, "rev-parse", "main"), git(self.writer, "rev-parse", "HEAD"))

    def test_unrelated_rejection_stops_without_retry(self):
        hook = self.remote / "hooks/pre-receive"
        hook.write_text("#!/bin/sh\nexit 1\n")
        hook.chmod(0o755)
        with contextlib.chdir(self.monitor), self.assertRaisesRegex(RuntimeError, "without a contention"):
            publisher.publish(self.generator)
        self.assertEqual(self.generated_from, [0])
        self.assertEqual(self.remote_file(publisher.STATUS), {"initial": True})

    def test_refuses_other_file_changes(self):
        def unwanted_change():
            self.generator()
            Path("competition.json").write_text("{}\n")

        with contextlib.chdir(self.monitor), self.assertRaisesRegex(RuntimeError, "outside the authorised"):
            publisher.publish(unwanted_change)
        self.assertEqual(self.generated_from, [0])
        self.assertEqual(self.remote_file("competition.json"), {"generation": 0})
        self.assertEqual(self.remote_file(publisher.STATUS), {"initial": True})

    def test_unchanged_status_does_not_push(self):
        self.competing_pushes(1)
        with contextlib.chdir(self.monitor):
            publisher.publish(lambda: None)
        self.assertFalse((self.monitor / ".git/collision-count").exists())
        self.assertEqual(self.remote_file(publisher.STATUS), {"initial": True})
