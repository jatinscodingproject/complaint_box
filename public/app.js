const form = document.getElementById('checkForm');
const input = document.getElementById('msisdn');
const hint = document.getElementById('hint');
const result = document.getElementById('result');
const $ = (id) => document.getElementById(id);
const OPS = { 70: 'Mobitel', 71: 'Mobitel', 72: 'Hutch', 74: 'Dialog', 75: 'Airtel', 76: 'Dialog', 77: 'Dialog', 78: 'Hutch' };
const defaultHint = hint.textContent;

// Show the operator while typing
input.addEventListener('input', () => {
  const core = input.value.replace(/\D/g, '').replace(/^(0094|94|0)/, '');
  const op = OPS[core.slice(0, 2)];
  hint.className = 'muted';
  hint.textContent = op ? `${op} prefix, ${Math.min(core.length, 9)} of 9 digits` : defaultHint;
  result.hidden = true;
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  button.textContent = 'Checking…';
  try {
    const res = await fetch('/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': form.dataset.csrf },
      body: JSON.stringify({ msisdn: input.value })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    show(data);
  } catch (err) {
    result.hidden = true;
    hint.className = 'error-text';
    hint.textContent = err instanceof SyntaxError ? 'Session expired. Reload the page.' : err.message;
  } finally {
    button.disabled = false;
    button.textContent = 'Check';
  }
});

function show(d) {
  result.className = 'result ' + d.status;
  result.hidden = false;
  $('r-icon').textContent = { GOOD: '✓', BAD: '!', VERY_BAD: '✕' }[d.status];
  $('r-msg').textContent = d.message;
  $('r-info').textContent = `${d.msisdn} · ${d.operator} · ${d.status.replace('_', ' ')}` +
    (d.complaints ? ` · ${d.complaints} complaint(s): ${d.reason || 'no reason given'}` : '');
  $('reportNumber').value = d.msisdn;
  for (const k of ['total', 'good', 'bad', 'very_bad']) $('s-' + k).textContent = d.stats[k];

  const tr = document.createElement('tr');
  [d.msisdn, d.status.replace('_', ' '), 'web', 'just now'].forEach((text, i) => {
    const td = tr.insertCell();
    td.dataset.label = ['Number', 'Result', 'Source', 'Date and time'][i];
    if (i === 1) {
      const tag = document.createElement('span');
      tag.className = 'tag ' + d.status;
      tag.textContent = text;
      td.append(tag);
    } else td.textContent = text;
  });
  $('recent').prepend(tr);
  if ($('recent').rows.length > 8) $('recent').lastElementChild.remove();
  $('empty')?.remove();
}

$('report').addEventListener('click', () => {
  if (confirm(`Add a complaint against ${$('reportNumber').value}?`)) $('reportForm').submit();
});
