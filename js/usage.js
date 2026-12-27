// A compact record of how the app is used, to guide redesigns. It holds screen names, button codes
// and timings only: never note text, cat names, ACR numbers, search text or visitor details.
// It stays on the phone until the person shares it from Settings.
const KEY = 'catnotes-usage';
export const LIMIT = 60_000; // characters (a few thousand events)

// Only these fixed labels are recorded by name. Anything else is logged as just "button", "card" etc.
const CODES = {
  '‹ Back': 'back', '📷 Scan': 'scan', '+ Note': 'note', '+ Visit': 'visit', 'Start today’s shift': 'start',
  '✍️ Notes': 'notesphoto', '＋ Quick phrases': 'phrases', '☆': 'priority', '★': 'unpriority', 'Transcribe now': 'transcribe', '📷 Take photo': 'photo', 'From library': 'library',
  'Copy shift report': 'copy', 'Copy adoption report': 'copyadopt', 'Flesh out my notes': 'flesh', 'Flesh out again': 'flesh', 'Use my own words instead': 'unflesh',
  'Back up notes': 'backup', 'Export backup': 'backup', 'Restore backup': 'restore', 'Clear sent photos': 'clear',
  '▲': 'up', '▼': 'down', Close: 'close', Delete: 'delete', 'Delete visit': 'delete', 'Use as cat’s picture': 'setpicture',
  'Test key': 'testkey', '📷 Take photo of sheet': 'sheetphoto', 'Type it instead': 'typesheet', 'Use this cat': 'usecat',
  History: 'history', 'Not here today': 'nothere', '☆ Mark as priority cat': 'priority', '★ Priority cat (tap to remove)': 'unpriority',
  'Mark gone': 'gone', 'Mark active': 'active', 'Add to this shift': 'addshift', Remove: 'remove',
};
const PREFIXES = [['Send ', 'send'], ['⚐ Flag', 'flag'], ['⚑ Flagged', 'unflag'], ['+ Add new cat', 'addnew'], ['Show ', 'older']];

let last = 0;
export function log(event, now = Date.now()) {
  try {
    let text = localStorage.getItem(KEY) || '';
    // Each line is "seconds since the previous one" + event; a gap over 30 minutes starts a new "@time".
    const gap = Math.round((now - last) / 1000);
    const stamp = !last || gap > 1800 ? `@${new Date(now).toISOString().slice(0, 16)}\n` : '';
    text += `${stamp}${stamp ? 0 : gap} ${event}\n`;
    last = now;
    if (text.length > LIMIT) text = text.slice(text.indexOf('\n', text.length - LIMIT * 0.8) + 1);
    localStorage.setItem(KEY, text);
  } catch { /* never let logging break the app */ }
}

export const usageText = () => localStorage.getItem(KEY) || '';

function describe(el) {
  if (el.matches('.tabbar a')) return `tab ${el.getAttribute('href').slice(2) || 'shift'}`;
  if (el.matches('.card.tap')) return el.closest('.results') ? 'card search' : 'card list';
  if (el.matches('img')) return 'picture';
  if (el.matches('.chip')) return 'chip';
  const label = el.textContent.trim();
  return `tap ${CODES[label] || PREFIXES.find(([p]) => label.startsWith(p))?.[1] || 'other'}`;
}

export function watchUsage() {
  log('open');
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('img, button, a, summary, .card.tap');
    if (el) log(describe(el));
  }, true);
  document.addEventListener('focusin', (e) => {
    if (e.target.matches('textarea, input[type=text], input[type=search]')) {
      log(`type ${e.target.type === 'search' ? 'search' : e.target.dataset.field || 'field'}`);
    }
  });
  document.addEventListener('visibilitychange', () => log(document.hidden ? 'hide' : 'show'));
  window.addEventListener('error', (e) => log(`error ${e.error?.name || ''}`.trim()));
}
