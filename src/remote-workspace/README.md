# Remote workspaces over SSH

Use the same remote Git worktree from Orca, an SSH terminal, and an IDE. The workspace address is the SSH host and the remote absolute worktree path. Orca retains its repository, workspace, Dispatch, and PTY identities when it coordinates the work.

## Standalone setup

Install Node.js 24.10 or later on Mini and the remote POSIX host. Copy the three files in [src/remote-workspace](.) to both hosts. The runner uses `process.execve` to keep the executable on the original PTY or ACP stdio streams. Install the harness executable on the worktree host.

On Mini, generate one connection token per worker or trust boundary.

```sh
umask 077
node remote-workspace.mjs token connection.json > connection.sha256
```

Add the remote loopback port to `connection.json` alongside the generated `token`. Transfer the connection file over SSH into a directory owned by the remote account with mode 0600 on the file. It contains a short-lived capability for the selected Mini services.

Keep the broker configuration on Mini. Use the generated digest as `tokenSha256` and the desired expiry. Each grant exposes one model and the listed Streamable HTTP MCP services. `baseUrl`, `envKey`, and the selected model correspond to Orca's custom-provider fields. The independent broker reads this file directly.

```json
{
  "port": 40671,
  "grants": [
    {
      "tokenSha256": "<contents of connection.sha256>",
      "expires": "2027-01-01T00:00:00Z",
      "provider": {
        "api": "openai-completions",
        "baseUrl": "https://example.invalid/v1",
        "envKey": "MINI_MODEL_KEY",
        "model": "provider-model-id"
      },
      "mcp": {
        "openviking": {
          "url": "https://memory.example.invalid/mcp",
          "envKey": "MINI_OPENVIKING_KEY"
        }
      }
    }
  ]
}
```

Launch the broker with those variables set on Mini. `envKey` supplies the upstream Bearer credential and may be omitted for an unauthenticated service. Set the connection file's `port` to `40673` for the following forwarding command.

```sh
node remote-workspace.mjs serve mini.json
ssh -N -o ExitOnForwardFailure=yes -R 127.0.0.1:40673:127.0.0.1:40671 remote-host
```

Upstream credentials, URLs, and environment-variable names stay on Mini. The broker accepts requests for the grant's exact method, path and model until expiry. Its OpenAI protocols are `openai-completions` and `openai-responses`. Its MCP routes carry the configured server's existing tool permissions, so give each grant an upstream credential with the required privileges. To revoke a grant early or change its services, update the file and restart the broker. The existing harness retains its startup configuration until relaunched. A restored SSH forward must use the same loopback port as the original connection.

On the workspace host, create the worktree with Git and run the program in it. Use an independent tmux socket when the process should survive the SSH client.

```sh
git -C /srv/project worktree add -b lane-a /srv/worktrees/project-lane-a
cd /srv/worktrees/project-lane-a
tmux -L project-lane-a new-session -s lane-a \
  '/opt/node/bin/node /opt/remote-workspace/remote-workspace.mjs run /private/connection.json -- /opt/bin/agent'
```

Reconnect using `tmux -L project-lane-a attach -t lane-a`. Open the same absolute path in VS Code Remote SSH or Zed. For example, `code --remote ssh-remote+remote-host /srv/worktrees/project-lane-a`. Compare the IDE's source diff with `git -C /srv/worktrees/project-lane-a diff`. The VS Code remote server's libc requirement applies to the chosen version. [VS Code Remote FAQ](https://code.visualstudio.com/docs/remote/faq#_can-i-run-vs-code-server-on-older-linux-distributions)

## Connect a harness

`run <connection.json> -- <absolute executable> [args…]` preserves the current directory and replaces itself with the supplied command. It injects `ORCA_WORKER_OPENAI_BASE_URL`, `ORCA_WORKER_API_KEY`, `ORCA_WORKER_MODEL`, `ORCA_WORKER_MODEL_API` and `ORCA_WORKER_MCP_URLS`. The last value is a JSON object of service names to URLs. Authenticate both service types with the connection token. A launcher may map these variables to the harness's native environment or inline configuration. The [OpenCode launcher](opencode.mjs) accepts `v1` or `v2` followed by the absolute OpenCode executable and its arguments. It configures the selected API and remote MCP routes. Disable project overrides or enforce the selected provider in the launch mechanism when the harness permits it. The broker independently rejects model IDs outside the grant. A harness with its own stored configuration may still select a different connection.

For an ACP harness, run its ACP command through `ssh -T` with the same `run` prefix and the worktree as the working directory. An ACP client may restore its provider session if the harness supports it. A live stdio stream is tied to its SSH connection. A tmux session instead retains an interactive terminal process across client disconnects.

## Use the same launcher from a paired Orca

Save `worker-commands.json` in the paired worker host's Orca user data directory.

```json
{
  "example": {
    "argv": [
      "/opt/node/bin/node",
      "/opt/remote-workspace/remote-workspace.mjs",
      "run",
      "/private/connection.json",
      "--",
      "/opt/bin/agent"
    ],
    "ready": "the agent's input-ready marker"
  }
}
```

The host resolves the profile and invokes those arguments in the new terminal. Use a literal readiness marker printed once the process can accept the initial brief. The command must stay in the foreground and accept a bracketed paste plus Enter. The marker gates the initial paste. Task completion uses the existing `worker_done` protocol. Terminal follow-ups use the existing mail notification and `orca orchestration check` protocol.

From the Mini Bot, use `orca worktree create --environment <server> --repo id:<repo> --name <name> --setup skip --json`. Take the exact ID from the result and pass it to `orca orchestration worker-start --on <server> --worktree id:<worktree-id> --agent command:example --item <item> --spec <brief> --json`. The same pairing, Dispatch and worker commands handle follow-ups, stop, read and settlement. The configured command path supports an existing worktree on a paired POSIX host. The receiver selects executable arguments from its own profile file. `--workspace-on` remains the local Codex session with a remote exec-server.

## Use saved Mini settings from a Bot item

Both paired Orca runtimes must support Mini service connections. Save the OpenCode or Pi provider in Mini's Agents settings and make its credential environment variable available to the Mini Orca process. The profile names a model from that provider and the IDs of HTTP MCP servers from Mini's MCP list. Enable host MCP access for the Bot and enable each selected server for the harness and workspace.

Create `worker-mini-services.json` in Mini's Orca user data directory. This is a local operator configuration file. It contains only references and connection settings.

```json
{
  "port": 40671,
  "profiles": {
    "review": {
      "botId": "<Bot ID>",
      "environmentId": "<saved environment ID>",
      "peerFingerprint": "<base64url SHA-256 of the paired host public key bytes>",
      "remotePort": 40673,
      "command": "review",
      "harness": "opencode",
      "model": "<saved custom model ID from the structured model catalog>",
      "mcp": ["<MCP server ID>"],
      "ttlMinutes": 60
    }
  }
}
```

The operator can get the environment ID from `orca environment list --json`. The fingerprint is the SHA-256 of the base64-decoded `publicKeyB64` in the paired endpoint's connection offer. The model ID is the opaque ID from Orca's structured model catalog for the selected custom model. Provider names, URLs, API keys, and MCP credentials are read from Mini when Orca issues the connection. Set `mcp` to an empty array for model-only access. The MCP server's existing privileges apply to its route.

Put the following command in the worker host's `worker-commands.json`. Use the interactive program and a readiness marker emitted by your installed launcher. OpenCode is one example. The `run-env` launcher also supports any program that reads the connection environment described above.

```json
{
  "review": {
    "argv": [
      "/opt/node/bin/node",
      "/opt/remote-workspace/remote-workspace.mjs",
      "run-env",
      "--",
      "/opt/node/bin/node",
      "/opt/remote-workspace/opencode.mjs",
      "v1",
      "/opt/bin/opencode"
    ],
    "ready": "<input-ready marker>",
    "miniServices": true
  }
}
```

Open the same SSH reverse forward shown above. Mini Orca starts its loopback listener on the first eligible dispatch. The paired call carries the remote port and a short-lived token into the worker's environment. Keep the same two ports when restoring SSH forwarding. The original PTY and worktree continue until the Dispatch settles or the connection expires. A new start issues a fresh grant.

```sh
orca orchestration worker-start --on worker-host --worktree id:<worktree-id> \
  --agent command:review --mini-services review --item <number> --spec-file brief.md
```

## Reproduce the isolated checks

```sh
python3 tests/tools/remote-workspace/smoke-ssh.py 4gpu /absolute/path/to/node
```

The script starts loopback services on Mini, creates two new remote worktrees and exclusive tmux sessions, checks both diffs and commits, disconnects SSH forwarding, then verifies that the same remote process handles the next model and MCP calls. It removes the temporary files and sessions it created.

To verify a compatible ACP harness over SSH, use `node tests/tools/remote-workspace/smoke-acp.mjs <remote-worktree> ssh -T <host> <command>` with the fixture broker running and a launcher that reads its connection env. The probe sends two requests using the same ACP session ID and checks the fixture replies.

## Dependencies and compatibility

OpenSSH and Git preserve the common host and path identity. tmux retains standalone PTYs and Orca retains paired Dispatch and terminal state. Emdash's Workspace Server covers similar Git, ACP and PTY operations with its own protocol. Agent Deck and Agent of Empires manage sessions and worktrees around tmux. This command composes the existing Git, SSH and tmux interfaces directly. [Emdash Workspace Server](https://github.com/generalaction/emdash/blob/main/agents/architecture/workspace-server.md), [Agent Deck](https://github.com/mvanhorn/agent-deck), [Agent of Empires](https://github.com/agent-of-empires/agent-of-empires)

| Harness             | Entry and observed compatibility                                                                                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenCode 1.19.6     | Real ACP v1 over SSH on 4GPU returned two fixture model replies in one session. Mini also received MCP initialize and tools/list. The isolated musl loader supplies the runtime on this host.                          |
| Pi 1.7.0            | Local CLI exposes interactive mode and its JSON Lines `--mode rpc`. The test has no Pi installation in the 4GPU shell PATH. [Pi RPC](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md) |
| Antigravity 1.5.23  | Local `agy acp --help` exposes ACP stdio. Remote authentication and model routing still need verification. [Antigravity ACP](https://antigravity.google/docs/ide/extensions/acp/)                                      |
| Claude Code         | No executable in the 4GPU shell PATH. Claude's Anthropic model protocol is outside the current relay.                                                                                                                  |
| DeepSeek Harness    | No `deepseek` executable in the 4GPU shell PATH. Install and verify the intended CLI before selecting its protocol.                                                                                                    |
| Hermes Agent 0.23.4 | Version confirmed on Mini. Remote CLI and shared MCP operation still need verification.                                                                                                                                |
