// Devin CLI adapter (docs.devin.ai/cli/extensibility/hooks; payloads captured live on devin 3000.16.16, #1502).
// Devin uses the Claude hook shape: hook_event_name, session_id, tool_name, tool_input, tool_use_id and
// hookSpecificOutput {hookEventName, additionalContext | permissionDecision | updatedToolOutput} on stdout. Live on 3000.16.16:
// PreToolUse permissionDecision "deny" blocks with "Tool rejected: <reason>", additionalContext reaches the model on
// SessionStart, UserPromptSubmit and PostToolUse, and PostToolUse updatedToolOutput (a string) replaces the tool output
// (not in the Devin docs; D-DEVIN-REPLACE-1). The payload carries no cwd: Devin runs the hook in the project root and sets
// DEVIN_PROJECT_DIR. Native tool names are lower case (exec, read, grep, glob, webfetch, edit, write, apply_patch) and their
// tool_input uses the Claude field names (command, file_path, pattern, path, old_string, new_string, content), so each maps
// to its Claude canonical name. tool_response is {success, output, error}. SessionStart sends only startup and resume;
// PreCompact sets the pending flag (ADR-0009 §6), as on gemini and vscode.
import type { AuxEventName, CanonicalEventName, CanonicalHookEvent, Decision, HookOutput, ToolResultInfo } from "../core/contracts/types.ts";
import { encodeClaudeShape } from "./claude-code.ts";

// Devin names MCP tools mcp__<server>__<tool> in hook payloads (live: mcp__context-mode__ctx_execute).
export const TOOL_NAME_PREFIX = "mcp__context-mode__";
export const SHELL_TOOL_NAMES: readonly string[] = Object.freeze(["exec"]);
export const READ_TOOL_NAMES: readonly string[] = Object.freeze(["read"]);
export const GREP_TOOL_NAMES: readonly string[] = Object.freeze(["grep"]);
export const WEBFETCH_TOOL_NAMES: readonly string[] = Object.freeze(["webfetch"]);
export const EDIT_TOOL_NAMES: readonly string[] = Object.freeze(["edit", "write", "apply_patch"]);
export const PROJECT_DIR_ENV = "DEVIN_PROJECT_DIR";

const EVENTS: readonly (CanonicalEventName | AuxEventName)[] = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PreCompact"];
type Source = NonNullable<CanonicalHookEvent["source"]>;
const SOURCES: Readonly<Record<string, Source>> = { startup: "startup", resume: "resume" };

// Devin native name -> canonical name. glob has no canonical policy row and stays as it is.
const NATIVE_TO_CANONICAL: Readonly<Record<string, string>> = {
  exec: "Bash", read: "Read", grep: "Grep", webfetch: "WebFetch", edit: "Edit", write: "Write", apply_patch: "Edit",
};
const MCP_PREFIX = "mcp__";
const MCP_SEP = "__";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Own tool -> bare ctx_* name; another mcp__<server>__<tool> -> "mcp:<server>:<tool>"; native names by the table.
function canonicalName(name: string): string {
  if (name.startsWith(TOOL_NAME_PREFIX)) return name.slice(TOOL_NAME_PREFIX.length);
  if (Object.hasOwn(NATIVE_TO_CANONICAL, name)) return NATIVE_TO_CANONICAL[name];
  if (!name.startsWith(MCP_PREFIX)) return name;
  const rest = name.slice(MCP_PREFIX.length);
  const sep = rest.indexOf(MCP_SEP);
  return sep < 0 ? name : "mcp:" + rest.slice(0, sep) + ":" + rest.slice(sep + MCP_SEP.length);
}

// {success, output, error}: the model sees output, or the error text when the call failed.
function readResult(resp: unknown): ToolResultInfo {
  if (typeof resp === "string") return { isError: false, bytes: Buffer.byteLength(resp), text: resp };
  const r = isRecord(resp) ? resp : {};
  const isError = r.success === false;
  const out = typeof r.output === "string" ? r.output : r.output === undefined || r.output === null ? "" : JSON.stringify(r.output);
  const err = typeof r.error === "string" ? r.error : "";
  const text = isError && out === "" ? err : out;
  return { isError, bytes: Buffer.byteLength(text), text };
}

export function decode(raw: unknown): CanonicalHookEvent {
  if (!isRecord(raw)) throw new Error("devin: hook payload is not a JSON object");
  const p = raw;
  if (p.hook_event_name === undefined) throw new Error("devin: missing required field hook_event_name");
  const event = EVENTS.find((e) => e === p.hook_event_name);
  if (event === undefined) throw new Error("devin: unknown hook event " + String(p.hook_event_name));
  if ((event === "PreToolUse" || event === "PostToolUse") && p.tool_name === undefined) throw new Error("devin: missing required field tool_name");
  const cwd = typeof p.cwd === "string" && p.cwd !== "" ? p.cwd : process.env[PROJECT_DIR_ENV] || process.cwd();
  const ev: CanonicalHookEvent = { event, agent: "devin", sessionId: String(p.session_id ?? ""), cwd };
  if (event === "SessionStart" && typeof p.source === "string" && SOURCES[p.source] !== undefined) ev.source = SOURCES[p.source];
  if (event === "UserPromptSubmit" && typeof p.prompt === "string") ev.prompt = p.prompt;
  if (event === "PreToolUse" || event === "PostToolUse") {
    const name = String(p.tool_name);
    ev.tool = { name, canonicalName: canonicalName(name), input: isRecord(p.tool_input) ? p.tool_input : {} };
    if (typeof p.tool_use_id === "string" && p.tool_use_id !== "") ev.tool.callId = p.tool_use_id;
  }
  if (event === "PostToolUse") ev.result = readResult(p.tool_response);
  return ev;
}

// hint, deny and ask as Claude Code (Devin reads the same hookSpecificOutput fields). replace: Devin takes a plain
// string as updatedToolOutput for its native tools (D-DEVIN-REPLACE-1), so no host object is rebuilt.
export function encode(ev: CanonicalHookEvent, d: Decision, _extra?: string): HookOutput {
  if (d.kind === "replace") {
    if (ev.event !== "PostToolUse") return { stdout: "", exitCode: 0 };
    return { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: ev.event, updatedToolOutput: d.output } }), exitCode: 0 };
  }
  return encodeClaudeShape(ev, d, false);
}
