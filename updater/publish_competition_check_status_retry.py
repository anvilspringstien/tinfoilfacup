#!/usr/bin/env python3
"""Publish a freshly generated status from a clean, disposable Actions checkout."""

import os
import subprocess
import sys
from pathlib import Path


STATUS = "beta/competition-check-status.json"
MAX_ATTEMPTS = 3
MAIN = "refs/heads/main"
CONTENTION = {
    "[rejected] (fetch first)",
    "[rejected] (non-fast-forward)",
    "[remote rejected] (failed to update ref)",
    "[remote rejected] (incorrect old value provided)",
}


def git(*args, check=True):
    return subprocess.run(
        ["git", *args], check=check, text=True, capture_output=True,
        env={**os.environ, "LC_ALL": "C"},
    )


def fetched_main():
    git("fetch", "--no-tags", "origin", MAIN)
    return git("rev-parse", "FETCH_HEAD").stdout.strip()


def confirmed_rejection(push):
    for line in push.stdout.splitlines():
        fields = line.split("\t", 2)
        if (len(fields) == 3 and fields[0] == "!"
                and fields[1].rpartition(":")[2] == MAIN and fields[2] in CONTENTION):
            return True
    return False


def generate_status():
    subprocess.run(
        [sys.executable, "-B", "updater/publish_competition_check_status.py"],
        check=True,
    )


def publish(generate=generate_status):
    if git("status", "--porcelain", "--untracked-files=all").stdout:
        raise RuntimeError("Status publisher requires a clean checkout")

    base = fetched_main()
    for attempt in range(1, MAX_ATTEMPTS + 1):
        print(f"Status publication attempt {attempt}/{MAX_ATTEMPTS} at {base}", flush=True)
        git("checkout", "--detach", base)
        generate()

        changed = git("status", "--porcelain", "--untracked-files=all").stdout.splitlines()
        if not changed:
            print("Competition Status is unchanged")
            return
        if changed not in ([f" M {STATUS}"], [f"?? {STATUS}"]):
            raise RuntimeError("Generator changed files outside the authorised status update")
        status_file = Path(STATUS)
        if status_file.is_symlink() or not status_file.is_file():
            raise RuntimeError("Competition Status must be a regular JSON file")

        git("add", "--", STATUS)
        if git("diff", "--cached", "--name-only").stdout.splitlines() != [STATUS]:
            raise RuntimeError("Only Competition Status may be staged")
        git("commit", "-m", "Record verified competition scan status", "--only", "--", STATUS)
        if git("diff", "--name-only", base, "HEAD").stdout.splitlines() != [STATUS]:
            raise RuntimeError("Publication commit contains an unauthorised change")

        push = git("push", "--porcelain", "origin", f"HEAD:{MAIN}", check=False)
        if push.returncode == 0:
            print("Published verified Competition Status")
            return
        if not confirmed_rejection(push):
            raise RuntimeError(f"Status push failed without a contention rejection:\n{push.stdout}{push.stderr}")
        if attempt == MAX_ATTEMPTS:
            raise RuntimeError("Status publication stopped after three contention rejections")

        latest = fetched_main()
        if latest == base or git("merge-base", "--is-ancestor", base, latest, check=False).returncode:
            raise RuntimeError("Push rejection did not confirm a forward change to main")
        print(f"Main advanced to {latest}; regenerating Competition Status", flush=True)
        base = latest


if __name__ == "__main__":
    try:
        publish()
    except (RuntimeError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        if isinstance(error, subprocess.CalledProcessError) and error.stderr:
            print(error.stderr, file=sys.stderr)
        sys.exit(1)
