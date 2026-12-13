# Install context-mode v2 on Devin CLI

## Install

```sh
npm i -g context-mode
context-mode setup --agents devin
```

Update:

```sh
context-mode upgrade
```

Check: `context-mode doctor`

Devin CLI has no install command of its own that takes the package, so setup is the install path here. `npm i -g context-mode` also gives the `context-mode` command for doctor.

With no terminal (a script or CI), add `--yes`: `context-mode setup --yes --agents devin`. Without it, setup stops with exit 2.

Restart Devin after setup.

To do the setup step by hand, run `context-mode setup --print devin` and follow what it prints.

## What setup changes

- Adds the `context-mode` entry to `~/.config/devin/mcp_config.json` (`%APPDATA%\devin\mcp_config.json` on Windows). Other servers stay.
- Adds the hooks to the `hooks` key of `~/.config/devin/config.json` (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PreCompact). PreToolUse and PostToolUse match the native tools (`exec`, `read`, `grep`, `webfetch`, `edit`, `write`, `apply_patch`) and the context-mode tools. Your own hooks and the other keys of the file stay.
- Adds `mcp__context-mode__*` to `permissions.allow` in the same file, so Devin runs the context-mode tools without asking each time. Your own rules stay.
- Writes the skills `/ctx-doctor`, `/ctx-stats` and `/ctx-upgrade` to `~/.config/devin/skills/<name>/SKILL.md`.
- Effect: a large shell, read or fetch output is replaced after the tool runs: the hook answers with `updatedToolOutput`, and the model gets the indexed summary and a `ctx_search` pointer in place of the raw output (run, then replace).
- Backs up each file first. A failed step is rolled back byte for byte.
- Never edits `CLAUDE.md`, `AGENTS.md` or other instruction files.

## Verify

```sh
context-mode doctor --agents devin
```

Run `/ctx-doctor` in Devin. Run `/hooks` in a Devin session to see the loaded hooks, and `devin mcp list` to see the server.

## Remove

```sh
context-mode setup --remove --agents devin
```

It puts each touched file back. To remove the package too, see [Uninstall](./README.md#uninstall).

## Known limits

- Checked live on Devin CLI 3000.16.16 (macOS arm64): the hooks fire, a PreToolUse deny reaches the model as `Tool rejected: <reason>`, `additionalContext` reaches it on SessionStart, UserPromptSubmit and PostToolUse, and PostToolUse `updatedToolOutput` replaces the output. The output replace is not in Devin's docs.
- Devin sends no `compact` source on SessionStart. After a compaction, the PreCompact hook sets a flag and the summary comes with the next prompt.
- Devin imports Claude Code settings (`read_config_from.claude`, on by default), but not Claude Code plugins, so a Claude Code install of context-mode does not run twice in Devin.
- In `devin -p` (no terminal) the context-mode tools run only with the `permissions.allow` rule setup adds.

## Report a problem

Run `context-mode doctor --agents devin`. A failed check prints a `gh issue create` command and a report file under `~/.context-mode/reports/`. Open the [v2 bug form](https://github.com/mksglu/context-mode/issues/new?template=bug.yml) and paste the report.
