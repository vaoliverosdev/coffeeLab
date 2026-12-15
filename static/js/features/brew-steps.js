// Keep the wire format readable by older clients and shared recipe links.
export function parseStep(raw) {
  const text = String(raw || '');
  const match = text.match(/^(.*?) · \[(?:(\+|até )(\d+(?:\.\d+)?) g)?(?: · )?(?:(\d+) s)?\]$/su);
  if (!match || (!match[3] && !match[4])) return { text };
  return { text: match[1], mode: match[2] === 'até ' ? 'target' : 'add',
    grams: match[3] == null ? null : Number(match[3]), seconds: Number(match[4] || 0) };
}

export function encodeStep({text, mode, grams, seconds}) {
  const parts = [];
  if (grams != null) parts.push((mode === 'target' ? 'até ' : '+') + grams + ' g');
  if (seconds) parts.push(seconds + ' s');
  return parts.length ? text + ' · [' + parts.join(' · ') + ']' : text;
}
