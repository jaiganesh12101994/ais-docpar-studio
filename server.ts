import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query as runClaudeAgentQuery } from '@anthropic-ai/claude-agent-sdk';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AIAssistAction,
  AIAuthMode,
  AIProviderId,
  ProviderStatus,
} from './src/types/document';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_PROVIDERS: ReadonlySet<AIProviderId> = new Set(['gemini', 'claude', 'chatgpt']);
const ALLOWED_AUTH_MODES: ReadonlySet<AIAuthMode> = new Set(['api_key', 'subscription_cli']);
const ALLOWED_ACTIONS: ReadonlySet<AIAssistAction> = new Set([
  'qa_check',
  'translate_ta_to_en',
  'translate_en_to_ta',
  'polish_both',
  'terminology_audit',
  'custom_chat',
]);

interface ResolvedCommand {
  command: string;
  prefixArgs: string[];
  bundled: boolean;
  displayPath: string;
}

interface ExecCapturedResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  spawnError?: string;
}

function execCaptured(
  command: string,
  args: string[],
  options: { timeoutMs?: number; stdinText?: string; env?: NodeJS.ProcessEnv } = {}
): Promise<ExecCapturedResult> {
  const { timeoutMs = 4000, stdinText, env } = options;
  return new Promise((resolve) => {
    const useShell =
      process.platform === 'win32' && /\.(cmd|bat)$/i.test(command);
    const child = execFile(
      command,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        shell: useShell,
        env: env ?? process.env,
      },
      (error, stdout, stderr) => {
        if (error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
          resolve({
            exitCode: null,
            stdout: stdout ?? '',
            stderr: stderr ?? '',
            spawnError: error.message,
          });
          return;
        }
        const exitCode =
          error && typeof (error as { code?: unknown }).code === 'number'
            ? ((error as { code: number }).code)
            : error
              ? 1
              : 0;
        resolve({
          exitCode,
          stdout: (stdout ?? '').trim(),
          stderr: (stderr ?? '').trim(),
          spawnError: error && exitCode === null ? error.message : undefined,
        });
      }
    );

    if (stdinText !== undefined && child.stdin) {
      child.stdin.write(stdinText);
      child.stdin.end();
    }
  });
}

function resolveBundledClaudeBinary(): ResolvedCommand | null {
  const exeName = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const candidatePkgs = [
    `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`,
    ...(process.platform === 'linux'
      ? [`@anthropic-ai/claude-agent-sdk-linux-${process.arch}-musl`]
      : []),
  ];

  for (const pkg of candidatePkgs) {
    try {
      const pkgJson = require.resolve(`${pkg}/package.json`);
      const exePath = path.join(path.dirname(pkgJson), exeName);
      if (fs.existsSync(exePath)) {
        return {
          command: exePath,
          prefixArgs: [],
          bundled: true,
          displayPath: 'Bundled @anthropic-ai/claude-agent-sdk',
        };
      }
    } catch {
      // platform package not installed for this target
    }
  }

  const globalCandidates =
    process.platform === 'win32'
      ? [path.join(os.homedir(), '.local', 'bin', 'claude.exe'), 'claude']
      : [
          path.join(os.homedir(), '.local', 'bin', 'claude'),
          '/usr/local/bin/claude',
          'claude',
        ];

  for (const candidate of globalCandidates) {
    if (candidate === 'claude' || fs.existsSync(candidate)) {
      return {
        command: candidate,
        prefixArgs: [],
        bundled: false,
        displayPath: candidate,
      };
    }
  }
  return null;
}

function resolveBundledCodexCommand(): ResolvedCommand | null {
  try {
    const pkgJson = require.resolve('@openai/codex/package.json');
    const codexScript = path.join(path.dirname(pkgJson), 'bin', 'codex.js');
    if (fs.existsSync(codexScript)) {
      return {
        command: process.execPath,
        prefixArgs: [codexScript],
        bundled: true,
        displayPath: 'Bundled @openai/codex',
      };
    }
  } catch {
    // fall back to PATH
  }

  if (process.platform === 'win32') {
    const npmGlobalCodex = path.join(
      process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
      'npm',
      'codex.cmd'
    );
    if (fs.existsSync(npmGlobalCodex)) {
      return {
        command: npmGlobalCodex,
        prefixArgs: [],
        bundled: false,
        displayPath: npmGlobalCodex,
      };
    }
    // npm's global folder can be anywhere on PATH. Run the script itself: a bare "codex" does not start on Windows.
    for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
      const script = path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (dir && fs.existsSync(script)) {
        return { command: 'node', prefixArgs: [script], bundled: false, displayPath: script };
      }
    }
  }

  return {
    command: 'codex',
    prefixArgs: [],
    bundled: false,
    displayPath: 'codex',
  };
}

function resolveAntigravityCandidates(): ResolvedCommand[] {
  const paths: string[] = [];
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    paths.push(
      path.join(localAppData, 'agy', 'bin', 'agy.exe'),
      path.join(os.homedir(), '.local', 'bin', 'agy.exe')
    );
  } else {
    paths.push(
      path.join(os.homedir(), '.local', 'bin', 'agy'),
      '/usr/local/bin/agy',
      '/opt/homebrew/bin/agy'
    );
  }

  const resolved: ResolvedCommand[] = [];
  for (const p of paths) {
    if (fs.existsSync(p)) {
      resolved.push({ command: p, prefixArgs: [], bundled: false, displayPath: p });
    }
  }
  resolved.push(
    { command: 'agy', prefixArgs: [], bundled: false, displayPath: 'agy' },
    { command: 'antigravity', prefixArgs: [], bundled: false, displayPath: 'antigravity' }
  );
  return resolved;
}

interface CliProbeInfo {
  installed: boolean;
  bundled: boolean;
  authenticated: boolean;
  accountLabel?: string;
  version?: string;
  resolved?: ResolvedCommand;
}

let cachedAgyAuth: { checkedAt: number; authenticated: boolean; label?: string } | null = null;

async function probeCliProvider(
  provider: AIProviderId,
  forceRefresh = false
): Promise<CliProbeInfo> {
  if (provider === 'claude') {
    const sdkInstalled = (() => {
      try {
        require.resolve('@anthropic-ai/claude-agent-sdk/package.json');
        return true;
      } catch {
        return false;
      }
    })();

    const bin = resolveBundledClaudeBinary();
    if (!bin) {
      return {
        installed: sdkInstalled,
        bundled: sdkInstalled,
        authenticated: false,
        version: sdkInstalled ? 'SDK bundled' : undefined,
      };
    }

    const verRes = await execCaptured(bin.command, [...bin.prefixArgs, '--version'], {
      timeoutMs: 4000,
    });
    const installed = verRes.exitCode === 0 || sdkInstalled;
    const version = verRes.stdout.split('\n')[0]?.slice(0, 64) || (sdkInstalled ? 'SDK bundled' : undefined);

    let authenticated = false;
    let accountLabel: string | undefined;
    if (verRes.exitCode === 0) {
      const authRes = await execCaptured(bin.command, [...bin.prefixArgs, 'auth', 'status'], {
        timeoutMs: 4000,
      });
      try {
        const parsed = JSON.parse(authRes.stdout) as {
          loggedIn?: boolean;
          email?: string;
          subscriptionType?: string;
          authMethod?: string;
        };
        authenticated = Boolean(parsed.loggedIn);
        if (authenticated) {
          accountLabel =
            parsed.email ||
            parsed.subscriptionType ||
            parsed.authMethod ||
            'Claude Subscription';
        }
      } catch {
        authenticated = false;
      }
    }

    return {
      installed,
      bundled: bin.bundled || sdkInstalled,
      authenticated,
      accountLabel,
      version,
      resolved: bin,
    };
  }

  if (provider === 'chatgpt') {
    const cmd = resolveBundledCodexCommand();
    if (!cmd) {
      return { installed: false, bundled: false, authenticated: false };
    }

    const verRes = await execCaptured(cmd.command, [...cmd.prefixArgs, '--version'], {
      timeoutMs: 4000,
    });
    if (verRes.spawnError || verRes.exitCode !== 0) {
      return { installed: false, bundled: cmd.bundled, authenticated: false };
    }

    const version = verRes.stdout.split('\n').pop()?.trim().slice(0, 64) || 'installed';
    const authRes = await execCaptured(cmd.command, [...cmd.prefixArgs, 'login', 'status'], {
      timeoutMs: 4000,
    });
    const authText = `${authRes.stdout}\n${authRes.stderr}`.trim();
    const authenticated = authRes.exitCode === 0 && /logged in/i.test(authText);
    const accountLabel = authenticated
      ? authRes.stdout.split('\n').find((l) => /logged in/i.test(l))?.trim() ||
        'ChatGPT Subscription'
      : undefined;

    return {
      installed: true,
      bundled: cmd.bundled,
      authenticated,
      accountLabel,
      version,
      resolved: cmd,
    };
  }

  // Gemini -> Antigravity CLI (agy)
  for (const candidate of resolveAntigravityCandidates()) {
    const verRes = await execCaptured(candidate.command, [...candidate.prefixArgs, '--version'], {
      timeoutMs: 3500,
    });
    if (verRes.spawnError || verRes.exitCode !== 0) {
      continue;
    }

    const version = verRes.stdout.split('\n')[0]?.trim().slice(0, 64) || 'installed';

    let authenticated = false;
    let accountLabel: string | undefined;
    const now = Date.now();
    if (!forceRefresh && cachedAgyAuth && now - cachedAgyAuth.checkedAt < 5 * 60 * 1000) {
      authenticated = cachedAgyAuth.authenticated;
      accountLabel = cachedAgyAuth.label;
    } else {
      const modelsRes = await execCaptured(candidate.command, [...candidate.prefixArgs, 'models'], {
        timeoutMs: 9000,
      });
      authenticated =
        modelsRes.exitCode === 0 && /gemini-/i.test(modelsRes.stdout);
      accountLabel = authenticated ? 'Google Antigravity' : undefined;
      cachedAgyAuth = { checkedAt: now, authenticated, label: accountLabel };
    }

    return {
      installed: true,
      bundled: false,
      authenticated,
      accountLabel,
      version,
      resolved: candidate,
    };
  }

  return { installed: false, bundled: false, authenticated: false };
}

async function runClaudeSubscriptionSdk(prompt: string, model?: string): Promise<string> {
  const cleanEnv: Record<string, string | undefined> = { ...process.env };
  // Ensure subscription OAuth credentials are used rather than an unrelated/empty API key
  delete cleanEnv.ANTHROPIC_API_KEY;

  // The packaged app comes without the SDK's own copy of Claude Code, so it uses the installed one.
  const claude = resolveBundledClaudeBinary();
  const installedClaude = claude && !claude.bundled && path.isAbsolute(claude.command) ? claude.command : undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);

  try {
    const q = runClaudeAgentQuery({
      prompt,
      options: {
        abortController: controller,
        model: model || undefined,
        systemPrompt: `${SYSTEM_INSTRUCTION}\n\n${JSON_CONTRACT_HINT}`,
        tools: [],
        maxTurns: 1,
        persistSession: false,
        permissionMode: 'dontAsk',
        env: cleanEnv,
        ...(installedClaude && { pathToClaudeCodeExecutable: installedClaude }),
      },
    });

    for await (const msg of q) {
      if (msg.type === 'result') {
        if (msg.subtype === 'success' && !msg.is_error) {
          return (msg.result ?? '').trim();
        }
        const errDetail =
          'errors' in msg && Array.isArray(msg.errors) && msg.errors.length > 0
            ? msg.errors.join('; ')
            : 'result' in msg && typeof msg.result === 'string' && msg.result
              ? msg.result
              : `Claude SDK failed (${msg.subtype}).`;
        throw new Error(errDetail);
      }
    }

    throw new Error('Claude SDK completed without returning a result message.');
  } finally {
    clearTimeout(timer);
  }
}

async function runCodexSubscriptionCli(
  resolved: ResolvedCommand,
  prompt: string,
  model?: string
): Promise<string> {
  const outFile = path.join(os.tmpdir(), `docpar-codex-${crypto.randomUUID()}.txt`);
  const safeModel =
    model &&
    model !== 'codex-default' &&
    model !== 'gpt-4o' &&
    model !== 'gpt-4.1' &&
    /^[a-z0-9._-]+$/i.test(model)
      ? model
      : undefined;

  const args = [
    ...resolved.prefixArgs,
    'exec',
    '-c',
    'approval_policy="never"',
    '--skip-git-repo-check',
    '--ephemeral',
    '-s',
    'read-only',
    ...(safeModel ? ['-m', safeModel] : []),
    '--output-last-message',
    outFile,
    '-',
  ];

  try {
    const res = await execCaptured(resolved.command, args, {
      timeoutMs: 90000,
      stdinText: prompt,
    });
    const lastMessage = fs.existsSync(outFile)
      ? fs.readFileSync(outFile, 'utf8').trim()
      : '';

    if (res.exitCode !== 0 && !lastMessage) {
      const detail = res.stderr || res.stdout || res.spawnError || 'Codex CLI execution failed.';
      throw new Error(`Codex CLI execution failed: ${detail.slice(0, 300)}`);
    }

    return lastMessage || res.stdout;
  } finally {
    try {
      if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

async function runAntigravityCli(
  resolved: ResolvedCommand,
  prompt: string,
  model?: string
): Promise<string> {
  const safeModel =
    model && model !== 'gemini-4-hydrogen' && /^gemini-[a-z0-9._-]+$/i.test(model)
      ? model
      : undefined;

  const args = [
    ...resolved.prefixArgs,
    '--output-format',
    'json',
    ...(safeModel ? ['--model', safeModel] : []),
    '--print',
    prompt,
  ];

  const res = await execCaptured(resolved.command, args, { timeoutMs: 90000 });
  if (res.exitCode !== 0) {
    const detail = res.stderr || res.stdout || res.spawnError || 'Antigravity CLI failed.';
    throw new Error(`Antigravity CLI (agy) failed: ${detail.slice(0, 300)}`);
  }

  try {
    const envelope = JSON.parse(res.stdout) as { status?: string; response?: string };
    if (typeof envelope.response === 'string' && envelope.response.trim()) {
      return envelope.response.trim();
    }
  } catch {
    // fall back to raw stdout if non-JSON
  }
  return res.stdout;
}

async function runCliBridge(
  provider: AIProviderId,
  prompt: string,
  fullPromptWithInstructions: string,
  model?: string
): Promise<string> {
  if (provider === 'claude') {
    return runClaudeSubscriptionSdk(prompt, model);
  }

  const probe = await probeCliProvider(provider);
  if (!probe.installed || !probe.resolved) {
    throw new Error(`${provider} CLI is not installed on this host.`);
  }

  if (provider === 'chatgpt') {
    return runCodexSubscriptionCli(probe.resolved, fullPromptWithInstructions, model);
  }

  return runAntigravityCli(probe.resolved, fullPromptWithInstructions, model);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildBilingualPrompt(params: {
  action: AIAssistAction;
  tamilText: string;
  englishText: string;
  userPrompt?: string;
  documentExcerpt?: string;
  blockType?: string;
}): string {
  const { action, tamilText, englishText, userPrompt, documentExcerpt, blockType } = params;

  const taskInstruction: Record<AIAssistAction, string> = {
    qa_check:
      'Perform a thorough bilingual translation QA review comparing the Tamil source and English translation. Check semantic accuracy, omissions, numbers, legal/formal tone, and structural parity. Provide concise issues and improved suggestions if needed.',
    translate_ta_to_en:
      'Translate the Tamil source segment into crisp, natural, formal English suitable for an official .docx document, preserving structure and meaning. Put the translation in suggestedEnglish.',
    translate_en_to_ta:
      'Translate the English segment into natural, idiomatic, grammatically accurate formal Tamil Unicode suitable for an official .docx document. Put the translation in suggestedTamil.',
    polish_both:
      'Refine and polish BOTH the Tamil and English versions so they read cleanly, match in formal register, and mirror each other structurally for side-by-side document formatting.',
    terminology_audit:
      'Analyze the provided bilingual document excerpt to extract key domain terms (Tamil <-> English) and flag any inconsistent translations or terminology mismatches.',
    custom_chat:
      'Answer the reviewer question about this Tamil/English bilingual document accurately and concisely. Include suggestedTamil or suggestedEnglish if an edit is requested.',
  };

  const parts = [
    `TASK: ${taskInstruction[action]}`,
    `BLOCK TYPE: ${blockType || 'paragraph'}`,
    `TAMIL SEGMENT:\n${tamilText || '(empty)'}`,
    `ENGLISH SEGMENT:\n${englishText || '(empty)'}`,
  ];

  if (documentExcerpt) {
    parts.push(`FULL DOCUMENT CONTEXT (excerpt):\n${documentExcerpt.slice(0, 6000)}`);
  }
  if (userPrompt) {
    parts.push(`REVIEWER INSTRUCTION:\n${userPrompt.slice(0, 1500)}`);
  }

  return parts.join('\n\n');
}

const SYSTEM_INSTRUCTION =
  'You are an expert Tamil-English bilingual document editor and localization specialist. Always preserve authentic Tamil Unicode spelling and formal phrasing, maintain exact structural alignment with the English counterpart, and respond ONLY with valid JSON matching the requested schema.';

const JSON_CONTRACT_HINT = `Return strictly valid JSON with keys:
{
  "summary": "2-3 sentence concise review summary",
  "suggestedTamil": "optional improved Tamil text (omit or empty string if unchanged)",
  "suggestedEnglish": "optional improved English text (omit or empty string if unchanged)",
  "issues": [{ "severity": "info|warning|critical", "category": "Accuracy|Terminology|Formatting|Tone|Omission", "detail": "specific observation" }],
  "glossary": [{ "tamil": "தமிழ் சொல்", "english": "English term", "note": "usage note" }]
}`;

async function callGeminiApi(prompt: string, modelId: string) {
  const ai = getGeminiClient();
  const safeModel =
    modelId === 'gemini-4-hydrogen' || modelId === 'gemini-3.1-flash-lite'
      ? modelId
      : 'gemini-4-hydrogen';

  const response = await ai.models.generateContent({
    model: safeModel,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          suggestedTamil: { type: Type.STRING },
          suggestedEnglish: { type: Type.STRING },
          issues: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                severity: { type: Type.STRING },
                category: { type: Type.STRING },
                detail: { type: Type.STRING },
              },
            },
          },
          glossary: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                tamil: { type: Type.STRING },
                english: { type: Type.STRING },
                note: { type: Type.STRING },
              },
            },
          },
        },
        required: ['summary'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  return parseStructuredJson(rawText);
}

async function callAnthropicApi(prompt: string, modelId: string) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      'ANTHROPIC_API_KEY is not configured on the server. Set ANTHROPIC_API_KEY in server secrets, or switch to Claude Subscription CLI (claude login) or Gemini.'
    );
  }
  const safeModel = /^claude-[a-z0-9.-]+$/i.test(modelId)
    ? modelId
    : 'claude-sonnet-4-20250514';

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: safeModel,
      max_tokens: 1800,
      system: `${SYSTEM_INSTRUCTION}\n\n${JSON_CONTRACT_HINT}`,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Anthropic API returned ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  const text = data.content?.find((c) => c.type === 'text')?.text ?? '';
  return parseStructuredJson(text);
}

async function callOpenAiApi(prompt: string, modelId: string) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'OPENAI_API_KEY is not configured on the server. Set OPENAI_API_KEY in server secrets, or switch to ChatGPT Codex CLI (codex login) or Gemini.'
    );
  }
  const safeModel = /^(gpt-|o[1-9]|codex)[a-z0-9.-]*$/i.test(modelId) ? modelId : 'gpt-4o';

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: safeModel,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: `${SYSTEM_INSTRUCTION}\n\n${JSON_CONTRACT_HINT}` },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI API returned ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content ?? '';
  return parseStructuredJson(text);
}

function parseStructuredJson(raw: string): {
  summary: string;
  suggestedTamil?: string;
  suggestedEnglish?: string;
  issues?: Array<{ severity: 'info' | 'warning' | 'critical'; category: string; detail: string }>;
  glossary?: Array<{ tamil: string; english: string; note?: string }>;
} {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : 'Review completed.';

    const suggestedTamil =
      typeof parsed.suggestedTamil === 'string' && parsed.suggestedTamil.trim()
        ? parsed.suggestedTamil.trim()
        : undefined;

    const suggestedEnglish =
      typeof parsed.suggestedEnglish === 'string' && parsed.suggestedEnglish.trim()
        ? parsed.suggestedEnglish.trim()
        : undefined;

    const issues = Array.isArray(parsed.issues)
      ? parsed.issues
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => {
            const sev = String(item.severity ?? 'info').toLowerCase();
            return {
              severity: (sev === 'critical' || sev === 'warning' ? sev : 'info') as
                | 'info'
                | 'warning'
                | 'critical',
              category: String(item.category ?? 'Review').slice(0, 40),
              detail: String(item.detail ?? '').slice(0, 500),
            };
          })
          .filter((i) => i.detail.length > 0)
      : undefined;

    const glossary = Array.isArray(parsed.glossary)
      ? parsed.glossary
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => ({
            tamil: String(item.tamil ?? '').slice(0, 120),
            english: String(item.english ?? '').slice(0, 120),
            note: item.note ? String(item.note).slice(0, 200) : undefined,
          }))
          .filter((g) => g.tamil && g.english)
      : undefined;

    return { summary, suggestedTamil, suggestedEnglish, issues, glossary };
  } catch {
    return { summary: raw || 'Completed review.' };
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/ai/providers', async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [geminiCli, claudeCli, codexCli] = await Promise.all([
      probeCliProvider('gemini', forceRefresh),
      probeCliProvider('claude', forceRefresh),
      probeCliProvider('chatgpt', forceRefresh),
    ]);

    const geminiKeyReady = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    const anthropicKeyReady = Boolean(process.env.ANTHROPIC_API_KEY);
    const openaiKeyReady = Boolean(process.env.OPENAI_API_KEY);

    const providers: ProviderStatus[] = [
      {
        id: 'gemini',
        name: 'Google Gemini',
        subtitle: 'Server-Side API Key & Antigravity CLI (agy) Subscription Bridge',
        cliToolName: 'Antigravity CLI (agy)',
        cliBinary: 'agy',
        cliLoginCommand: 'agy',
        envVarName: 'GEMINI_API_KEY',
        apiKeyConfigured: geminiKeyReady,
        cliInstalled: geminiCli.installed,
        cliBundled: geminiCli.bundled,
        cliAuthenticated: geminiCli.authenticated,
        cliAccountLabel: geminiCli.accountLabel,
        cliVersion: geminiCli.version,
        loginSupported: geminiCli.installed,
        defaultModel: geminiKeyReady ? 'gemini-4-hydrogen' : 'gemini-4-hydrogen-high',
        models: [
          { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (API Key)', authMode: 'api_key' },
          { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (API Key)', authMode: 'api_key' },
          { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen High (Antigravity CLI)', authMode: 'subscription_cli' },
          { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen Medium (Antigravity CLI)', authMode: 'subscription_cli' },
          { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen Low (Antigravity CLI)', authMode: 'subscription_cli' },
          { id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen XHigh (Antigravity CLI)', authMode: 'subscription_cli' },
        ],
      },
      {
        id: 'claude',
        name: 'Anthropic Claude',
        subtitle: 'Server-Side API Key & Bundled Claude Agent SDK',
        cliToolName: 'Bundled Claude SDK / CLI',
        cliBinary: 'claude',
        cliLoginCommand: 'claude auth login',
        envVarName: 'ANTHROPIC_API_KEY',
        apiKeyConfigured: anthropicKeyReady,
        cliInstalled: claudeCli.installed,
        cliBundled: claudeCli.bundled,
        cliAuthenticated: claudeCli.authenticated,
        cliAccountLabel: claudeCli.accountLabel,
        cliVersion: claudeCli.version,
        loginSupported: true,
        defaultModel: 'claude-sonnet-4-20250514',
        models: [
          { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', authMode: 'both' },
          { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', authMode: 'both' },
          { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', authMode: 'both' },
          { id: 'sonnet', label: 'Claude Sonnet (SDK Default)', authMode: 'subscription_cli' },
          { id: 'opus', label: 'Claude Opus (SDK)', authMode: 'subscription_cli' },
        ],
      },
      {
        id: 'chatgpt',
        name: 'OpenAI ChatGPT',
        subtitle: 'Server-Side API Key & Bundled OpenAI Codex CLI',
        cliToolName: 'Bundled Codex CLI',
        cliBinary: 'codex',
        cliLoginCommand: 'codex login',
        envVarName: 'OPENAI_API_KEY',
        apiKeyConfigured: openaiKeyReady,
        cliInstalled: codexCli.installed,
        cliBundled: codexCli.bundled,
        cliAuthenticated: codexCli.authenticated,
        cliAccountLabel: codexCli.accountLabel,
        cliVersion: codexCli.version,
        loginSupported: true,
        defaultModel: openaiKeyReady ? 'gpt-4o' : 'codex-default',
        models: [
          { id: 'gpt-4o', label: 'GPT-4o (API Key)', authMode: 'api_key' },
          { id: 'gpt-4.1', label: 'GPT-4.1 (API Key)', authMode: 'api_key' },
          { id: 'codex-default', label: 'Codex Default (ChatGPT Subscription)', authMode: 'subscription_cli' },
          { id: 'gpt-5.4', label: 'GPT-5.4 (Codex CLI)', authMode: 'subscription_cli' },
          { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex (Codex CLI)', authMode: 'subscription_cli' },
        ],
      },
    ];

    res.json({ providers });
  });

  app.post('/api/ai/providers/login', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const provider = body.provider as AIProviderId;
    const method = body.method === 'device_auth' ? 'device_auth' : 'browser';

    if (!ALLOWED_PROVIDERS.has(provider)) {
      res.status(400).json({ error: 'Invalid AI provider specified.' });
      return;
    }

    const probe = await probeCliProvider(provider, true);
    if (!probe.installed || !probe.resolved) {
      const installHint =
        provider === 'gemini'
          ? process.platform === 'win32'
            ? 'irm https://antigravity.google/cli/install.ps1 | iex'
            : 'curl -fsSL https://antigravity.google/cli/install.sh | bash'
          : 'Re-run npm install to restore bundled packages.';
      res.status(404).json({
        error: `${provider} CLI is not available on this host. Install via: ${installHint}`,
      });
      return;
    }

    if (provider === 'gemini') {
      res.json({
        started: false,
        alreadyAuthenticated: probe.authenticated,
        message: probe.authenticated
          ? 'Antigravity CLI (agy) is already signed in and ready.'
          : 'Run "agy" in a terminal to complete interactive Google Antigravity sign-in, then click Re-scan CLIs.',
      });
      return;
    }

    const resolved = probe.resolved;
    const args =
      provider === 'claude'
        ? [...resolved.prefixArgs, 'auth', 'login', '--claudeai']
        : [
            ...resolved.prefixArgs,
            'login',
            ...(method === 'device_auth' ? ['--device-auth'] : []),
          ];

    const child = spawn(resolved.command, args, {
      detached: true,
      windowsHide: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolved.command),
    });

    let output = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });

    await new Promise((resolve) => setTimeout(resolve, 2200));
    child.unref();

    const urlMatch = output.match(/https:\/\/[^\s\r\n]+/i);
    const codeMatch = output.match(/\b[A-Z0-9]{4,5}-[A-Z0-9]{4,5}\b/);

    res.json({
      started: true,
      authUrl: urlMatch?.[0],
      deviceCode: codeMatch?.[0],
      message:
        provider === 'claude'
          ? 'Launched Claude subscription sign-in (claude auth login). Complete authentication in your browser, then click Re-scan CLIs.'
          : method === 'device_auth'
            ? 'Started Codex device sign-in. Open the verification URL, enter the code, and click Re-scan CLIs.'
            : 'Launched ChatGPT Codex browser sign-in. Complete login in your browser, then click Re-scan CLIs.',
    });
  });

  app.post('/api/ai/assist', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const provider = body.provider as AIProviderId;
      const authMode = body.authMode as AIAuthMode;
      const action = body.action as AIAssistAction;
      const model = typeof body.model === 'string' ? body.model.trim().slice(0, 64) : '';
      const tamilText = typeof body.tamilText === 'string' ? body.tamilText.slice(0, 8000) : '';
      const englishText =
        typeof body.englishText === 'string' ? body.englishText.slice(0, 8000) : '';
      const userPrompt =
        typeof body.userPrompt === 'string' ? body.userPrompt.slice(0, 1500) : undefined;
      const documentExcerpt =
        typeof body.documentExcerpt === 'string'
          ? body.documentExcerpt.slice(0, 8000)
          : undefined;
      const blockType =
        typeof body.blockType === 'string' ? body.blockType.slice(0, 32) : 'paragraph';

      if (!ALLOWED_PROVIDERS.has(provider)) {
        res.status(400).json({ error: 'Invalid AI provider specified.' });
        return;
      }
      if (!ALLOWED_AUTH_MODES.has(authMode)) {
        res.status(400).json({ error: 'Invalid authentication mode specified.' });
        return;
      }
      if (!ALLOWED_ACTIONS.has(action)) {
        res.status(400).json({ error: 'Invalid AI assistant action specified.' });
        return;
      }

      const prompt = buildBilingualPrompt({
        action,
        tamilText,
        englishText,
        userPrompt,
        documentExcerpt,
        blockType,
      });

      let parsed: {
        summary: string;
        suggestedTamil?: string;
        suggestedEnglish?: string;
        issues?: Array<{ severity: 'info' | 'warning' | 'critical'; category: string; detail: string }>;
        glossary?: Array<{ tamil: string; english: string; note?: string }>;
      };

      if (authMode === 'subscription_cli') {
        const probe = await probeCliProvider(provider);
        if (!probe.installed) {
          const hint =
            provider === 'claude'
              ? 'claude auth login (Bundled Claude SDK)'
              : provider === 'chatgpt'
                ? 'codex login (Bundled Codex CLI)'
                : 'agy (Antigravity CLI)';
          res.status(503).json({
            error: `${provider} subscription CLI/SDK is not available on this host. Set up "${hint}", or switch to Server API Key mode.`,
            code: 'CLI_NOT_AVAILABLE',
            fallbackAvailable: Boolean(
              process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
            ),
          });
          return;
        }
        const cliOutput = await runCliBridge(
          provider,
          prompt,
          `${SYSTEM_INSTRUCTION}\n\n${JSON_CONTRACT_HINT}\n\n${prompt}`,
          model || undefined
        );
        parsed = parseStructuredJson(cliOutput);
      } else {
        if (provider === 'gemini') {
          parsed = await callGeminiApi(prompt, model || 'gemini-4-hydrogen');
        } else if (provider === 'claude') {
          parsed = await callAnthropicApi(prompt, model || 'claude-sonnet-4-20250514');
        } else {
          parsed = await callOpenAiApi(prompt, model || 'gpt-4o');
        }
      }

      res.json({
        provider,
        authMode,
        model: model || (provider === 'gemini' ? 'gemini-4-hydrogen' : provider === 'claude' ? 'claude-sonnet-4-20250514' : 'gpt-4o'),
        action,
        ...parsed,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected AI service error.';
      res.status(500).json({
        error: message,
        fallbackAvailable: Boolean(
          process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
        ),
      });
    }
  });

  if (IS_PROD && fs.existsSync(path.resolve(__dirname, 'dist'))) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`AIS-DocPar Studio running on http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
