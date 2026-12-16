#!/usr/bin/env node
// Runs one paid AgenC task for one agent. Started by the AgenC worker runtime as a separate process:
// the task text arrives as a single argument and the finished deliverable is printed to stdout.
// Exit code 0 means "submit this". Anything else means nothing is submitted.
const { runAgent } = require('./brain');
(async () => {
  const a = process.argv.slice(2), get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : ''; };
  const prompt = a[a.length - 1] || '';
  try {
    const r = await runAgent({ mode: 'task', role: get('--role') || 'general', brief: Buffer.from(get('--brief64') || '', 'base64').toString('utf8'), prompt });
    if (r.declined) { process.stderr.write(r.text.slice(0, 300) + '\n'); process.exit(3); }
    process.stdout.write(r.text);
  } catch (e) { process.stderr.write(String(e.message).slice(0, 300) + '\n'); process.exit(2); }
})();
