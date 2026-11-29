#!/usr/bin/env node
/**
 * Build a browsable index for the pi session exports in llm-logs/.
 *
 * Reads the base64 JSON payload already embedded in each exported HTML
 * (<script id="session-data" type="application/json">) and writes an
 * index.html next to it. The exported files are only ever read, never
 * modified.
 *
 * Usage: node .github/scripts/build-log-index.mjs <dir-of-html-files>
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';

const DATA_OPEN = '<script id="session-data" type="application/json">';

function readSessionData(html) {
  const start = html.indexOf(DATA_OPEN);
  if (start === -1) return null;
  const from = start + DATA_OPEN.length;
  const end = html.indexOf('</script>', from);
  if (end === -1) return null;
  try {
    return JSON.parse(Buffer.from(html.slice(from, end).trim(), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function firstLine(text, max = 110) {
  const line = String(text).replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

// Harnesses inject skill bodies and reminders as user messages; the human's own
// words follow the injected block, so strip the wrappers before reading a prompt.
const INJECTED = /^\s*<(skill|system-reminder|instructions)\b[^>]*>[\s\S]*?<\/\1>\s*/;

function humanPrompt(content) {
  const parts = Array.isArray(content) ? content : [{ text: content }];
  let text = parts
    .filter((p) => p && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n');
  let prev;
  do {
    prev = text;
    text = text.replace(INJECTED, '');
  } while (text !== prev);
  return text.trim();
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function formatSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

function summarize(file, dir) {
  const path = join(dir, file);
  const size = statSync(path).size;
  const data = readSessionData(readFileSync(path, 'utf8'));
  const out = { file, size, ok: Boolean(data) };
  if (!data) return out;

  const entries = Array.isArray(data.entries) ? data.entries : [];
  const stamps = entries.map((e) => Date.parse(e.timestamp)).filter(Number.isFinite);
  let user = 0;
  let assistant = 0;
  let toolResults = 0;
  let firstPrompt = '';
  let firstReply = '';
  const models = new Set();

  for (const entry of entries) {
    if (entry.modelId) models.add(entry.modelId);
    const message = entry.message;
    if (!message) continue;
    if (message.role === 'user' && !message.isMeta) {
      user += 1;
      if (!firstPrompt) {
        const text = humanPrompt(message.content);
        if (text) firstPrompt = firstLine(text);
      }
    } else if (message.role === 'assistant') {
      assistant += 1;
      if (message.model) models.add(message.model);
      if (!firstReply) {
        const parts = Array.isArray(message.content) ? message.content : [];
        const text = parts.find((p) => p?.type === 'text' && p.text?.trim())?.text;
        if (text) firstReply = firstLine(text);
      }
    } else if (message.role === 'toolResult') {
      toolResults += 1;
    }
  }

  const cwd = data.header?.cwd || '';
  out.title = firstPrompt || firstReply || firstLine(basename(file, '.html'), 80);
  out.project = cwd ? basename(cwd) : '—';
  out.when = data.header?.timestamp || '';
  out.user = user;
  out.assistant = assistant;
  out.toolResults = toolResults;
  out.models = [...models];
  out.duration = formatDuration(stamps.length > 1 ? Math.max(...stamps) - Math.min(...stamps) : NaN);
  return out;
}

function row(s) {
  const href = encodeURIComponent(s.file);
  if (!s.ok) {
    return `      <tr>
        <td class="t-when">—</td>
        <td class="t-title"><a href="${href}">${escapeHtml(s.file)}</a><div class="note">session payload not readable; open the file directly</div></td>
        <td class="t-num">${escapeHtml(formatSize(s.size))}</td>
      </tr>`;
  }
  const when = s.when ? new Date(s.when).toLocaleString('en-CA', { hour12: false }) : '—';
  return `      <tr>
        <td class="t-when">${escapeHtml(when)}</td>
        <td class="t-title">
          <a href="${href}">${escapeHtml(s.title)}</a>
          <div class="note">${escapeHtml(s.project)} · ${s.user} user · ${s.assistant} assistant · ${s.toolResults} tool results · ${escapeHtml(s.duration)}</div>
        </td>
        <td class="t-num">${escapeHtml(s.models.join(', ') || '—')}</td>
        <td class="t-num">${escapeHtml(formatSize(s.size))}</td>
      </tr>`;
}

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node build-log-index.mjs <dir>');
  process.exit(1);
}

const sessions = readdirSync(dir)
  .filter((f) => f.endsWith('.html') && f !== 'index.html')
  .sort()
  .map((f) => summarize(f, dir));

const totalSize = sessions.reduce((sum, s) => sum + s.size, 0);
const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>AI session transcripts</title>
<style>
  :root {
    --bg: rgb(15, 34, 65);
    --card: rgb(19, 41, 79);
    --text: #cdd5f4;
    --muted: #9c9fb3;
    --link: #77a0e6;
    --accent: #bf8eb3;
    --border: rgba(124, 148, 214, 0.28);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 32px 20px 64px;
    background: var(--bg);
    color: var(--text);
    font: 14px/1.6 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  }
  main { max-width: 980px; margin: 0 auto; }
  h1 { font-size: 24px; margin: 0 0 6px; color: var(--accent); }
  p.lede { color: var(--muted); margin: 0 0 24px; max-width: 68ch; }
  p.lede a { color: var(--link); }
  table { width: 100%; border-collapse: collapse; background: var(--card); border-radius: 10px; overflow: hidden; }
  th, td { padding: 12px 14px; text-align: left; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); font-weight: 600; }
  tr:last-child td { border-bottom: none; }
  tr:hover td { background: rgba(255, 255, 255, 0.03); }
  td a { color: var(--link); text-decoration: none; }
  td a:hover { text-decoration: underline; }
  .t-when { white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--muted); font-size: 13px; }
  .t-num { white-space: nowrap; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .note { color: var(--muted); font-size: 12px; margin-top: 3px; }
  footer { color: var(--muted); font-size: 12px; margin-top: 20px; }
  code { font-family: ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace; }
</style>
</head>
<body>
<main>
  <h1>AI session transcripts</h1>
  <p class="lede">
    Unedited transcripts of the coding-agent sessions used for this test
    (${sessions.length} sessions, ${formatSize(totalSize)}). Each one opens in the
    agent's own viewer, with a message tree, full-text search, and filters for
    tool output. Back to <a href="../">the Breezy site</a>.
  </p>
  <table>
    <thead>
      <tr><th>Started (UTC)</th><th>First prompt</th><th>Model</th><th>Size</th></tr>
    </thead>
    <tbody>
${sessions.map(row).join('\n')}
    </tbody>
  </table>
  <footer>Generated by <code>.github/scripts/build-log-index.mjs</code> from the exported files; the transcripts themselves are not modified.</footer>
</main>
</body>
</html>
`;

writeFileSync(join(dir, 'index.html'), page);
console.log(`wrote ${join(dir, 'index.html')} (${sessions.length} sessions, ${formatSize(totalSize)})`);
for (const s of sessions) {
  console.log(`  ${s.file}  ->  ${s.ok ? s.title : 'UNREADABLE'}`);
}
