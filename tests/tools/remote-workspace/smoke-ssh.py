#!/usr/bin/env python3
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[3]
CLI = ROOT / "src/remote-workspace"


def smoke(host, remote_node, offset):
    broker_port, fixture_port, forwarded = (40671 + offset, 40672 + offset, 40673 + offset)

    def remote(*argv):
        return subprocess.check_output(
            ["ssh", "-o", "BatchMode=yes", "-o", "ControlPath=none", host, shlex.join(argv)],
            text=True,
        ).strip()

    with tempfile.TemporaryDirectory(prefix="remote-workspace-smoke.") as temp:
        root = Path(temp)
        remote_root = remote("mktemp", "-d", "/tmp/remote-workspace-smoke.XXXXXXXX")
        tunnel = ["ssh", "-S", str(root / "ssh"), "-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes"]
        tmux = ["tmux", "-S", remote_root + "/tmux"]
        processes = []

        def start_tunnel():
            subprocess.run(
                tunnel + ["-fNM", "-R", f"127.0.0.1:{forwarded}:127.0.0.1:{broker_port}", host],
                check=True,
            )

        def stop_tunnel():
            subprocess.run(tunnel + ["-O", "exit", host], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        def send(lane, value):
            remote(*tmux, "send-keys", "-t", lane, value, "Enter")

        def wait(lane, marker):
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline:
                pane = remote(*tmux, "capture-pane", "-p", "-t", lane)
                if marker in pane:
                    return pane
                time.sleep(0.25)
            raise RuntimeError(f"Timed out waiting for {marker} in {lane}: {pane}")

        try:
            connection = root / "connection.json"
            digest = subprocess.check_output(["node", CLI / "remote-workspace.mjs", "token", connection], text=True).strip()
            api = "openai-completions"
            model = "remote-fixture"
            connection.write_text(json.dumps({
                **json.loads(connection.read_text()),
                "port": forwarded,
            }))
            miniconfig = root / "mini.json"
            miniconfig.write_text(json.dumps({
                "port": broker_port,
                "grants": [{
                    "tokenSha256": digest,
                    "expires": "2099-01-01T00:00:00Z",
                    "provider": {"model": model, "api": api, "envKey": "FIXTURE_KEY",
                                 "baseUrl": f"http://127.0.0.1:{fixture_port}/v1"},
                    "mcp": {"fixture": {"url": f"http://127.0.0.1:{fixture_port}/mcp", "envKey": "FIXTURE_KEY"}},
                }],
            }))
            subprocess.run(
                ["scp", "-qp", "-o", "ControlPath=none", *CLI.glob("*.mjs"), connection,
                 Path(__file__).with_name("interactive-cli.mjs"), f"{host}:{remote_root}/"],
                check=True,
            )
            with (root / "fixture.log").open("w") as fixture_log:
                processes.append(subprocess.Popen(
                    ["node", Path(__file__).with_name("model-and-mcp.mjs"), str(fixture_port)],
                    stdout=fixture_log, stderr=fixture_log,
                ))
            with (root / "broker.log").open("w") as broker_log:
                processes.append(subprocess.Popen(
                    ["node", CLI / "remote-workspace.mjs", "serve", miniconfig],
                    stdout=broker_log, stderr=broker_log,
                    env={**os.environ, "FIXTURE_KEY": "mini-fixture-secret"},
                ))
            start_tunnel()
            remote("bash", "-c", """
                set -eu
                cd "$1"
                git init -q repo
                echo base > repo/tracked.txt
                git -C repo add tracked.txt
                git -C repo -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm base
                git -C repo worktree add -b lane-a "$1/lane-a"
                git -C repo worktree add -b lane-b "$1/lane-b"
            """, "fixture", remote_root)
            for lane in ("lane-a", "lane-b"):
                command = shlex.join([remote_node, remote_root + "/remote-workspace.mjs", "run",
                                     remote_root + "/connection.json", "--", remote_node,
                                     remote_root + "/interactive-cli.mjs"])
                remote(*tmux, "new-session", "-d", "-s", lane, "-c", f"{remote_root}/{lane}", command)
                wait(lane, "remote fixture ready")
                send(lane, "fixture-turn")
            first = wait("lane-a", "fixture-turn-ok 1")
            wait("lane-b", "fixture-turn-ok 1")
            stop_tunnel()
            send("lane-a", "fixture-turn")
            wait("lane-a", "fixture-turn-unavailable")
            start_tunnel()
            send("lane-a", "fixture-turn")
            resumed = wait("lane-a", "fixture-turn-ok 2")
            pid = re.search(r"fixture-turn-ok 1 (\d+)", first)[1]
            assert f"fixture-turn-ok 2 {pid} {remote_root}/lane-a" in resumed

            for lane, expected_lines in (("lane-a", 2), ("lane-b", 1)):
                assert remote("git", "-C", f"{remote_root}/{lane}", "diff", "--numstat") == f"{expected_lines}\t0\ttracked.txt"
                print(remote("git", "-C", f"{remote_root}/{lane}", "diff", "--", "tracked.txt"))
                send(lane, "fixture-commit")
                print(re.search(r"fixture-commit-ok [0-9a-f]+", wait(lane, "fixture-commit-ok"))[0])
            assert remote("git", "-C", remote_root + "/repo", "status", "--porcelain") == ""
            fixture_output = (root / "fixture.log").read_text()
            assert fixture_output.count("model /v1/chat/completions remote-fixture") == 3
            assert fixture_output.count("mcp tools/call") == 3
            print(f"PASS: remote PID {pid} survived SSH loss, both Git worktrees used the Mini model and MCP.")
        finally:
            stop_tunnel()
            remote("sh", "-c", 'tmux -S "$1/tmux" kill-server 2>/dev/null || true; rm -rf "$1"', "fixture", remote_root)
            for process in processes:
                process.terminate()
                process.wait(timeout=5)


if __name__ == "__main__":
    smoke(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 0)
