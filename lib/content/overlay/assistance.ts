// These styles live in a closed shadow tree. No fonts, icons or other
// resources are requested from the host page or a third party.
const STYLES = `
:host { all:initial; color-scheme:light dark; }
section {
  --text:#132d3d; --quiet:#425b69; --paper:#fff; --tint:#eff8f6;
  --line:#c5d9db; --accent:#0d6260; --on-accent:#fff;
  position:fixed; z-index:2147483647; right:12px; bottom:12px;
  box-sizing:border-box; width:min(392px,calc(100vw - 24px));
  max-height:min(72vh,calc(100vh - 24px)); overflow:auto;
  overscroll-behavior:contain; overflow-wrap:anywhere;
  background:var(--paper); color:var(--text); border:1px solid var(--line);
  border-radius:16px; padding:16px; font:15px/1.5 'Segoe UI',system-ui,sans-serif;
  box-shadow:0 10px 32px #102d4330; text-align:left;
}
@media(prefers-color-scheme:dark) {
  section {
    --text:#f2f8fa; --quiet:#bcd1dc; --paper:#142736; --tint:#193e43;
    --line:#3e5d6b; --accent:#8ce4d0; --on-accent:#09252c;
  }
}
header, .row {display:flex; flex-wrap:wrap; gap:6px; align-items:center;}
header {justify-content:space-between; font-weight:700;}
p {margin:10px 0; white-space:pre-wrap;}
[role=status] {font-size:14px; color:var(--quiet);}
.original {border-top:1px solid var(--line); padding-top:10px; color:var(--quiet);}
.proposal {background:var(--tint); border-radius:9px; padding:10px; user-select:text;}
button {
  cursor:pointer; border:1px solid var(--line); background:var(--paper); color:var(--text);
  border-radius:8px; font:600 14px/1.4 'Segoe UI',system-ui,sans-serif; padding:7px 10px;
}
button.primary {background:var(--accent); color:var(--on-accent); border-color:var(--accent);}
button:focus-visible, [role=status]:focus-visible {outline:2px solid var(--accent); outline-offset:2px;}
button:hover {border-color:var(--accent); text-decoration:underline;}
button:disabled {cursor:progress; opacity:.65;}
`;

function row(parent: HTMLElement): HTMLElement {
  const div = document.createElement('div');
  div.className = 'row';
  parent.append(div);
  return div;
}

export function actionButton(parent: HTMLElement, label: string, action: () => void, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.className = 'ink-assist-' + label.toLowerCase().replace(/\s+/g, '-');
  if (primary) button.classList.add('primary');
  button.addEventListener('click', event => { if (event.isTrusted) action(); });
  parent.append(button);
  return button;
}

export function createAssistancePanel(field: HTMLElement, cancel: () => void) {
  const host = document.createElement('div');
  const shadow = host.attachShadow({mode: 'closed'});
  const style = document.createElement('style');
  style.textContent = STYLES;
  const box = document.createElement('section');
  box.setAttribute('aria-label', 'Inkwell selected text assistance');
  box.setAttribute('role', 'dialog');
  const header = document.createElement('header');
  header.append('Inkwell · Selected text');
  actionButton(header, 'Cancel', cancel);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.tabIndex = -1;
  status.textContent = 'Choose a change. Ollama will read the selection and nearby text on this device.';
  box.append(header, status);
  const actions = row(box);
  const results = document.createElement('div');
  box.append(results);
  shadow.append(style, box);
  document.documentElement.append(host);
  // Prefer the space just below or above the field. In a full-page editor,
  // keep the panel in the viewport and show the source in the review.
  const position = () => {
    const anchor = field.getBoundingClientRect();
    const panel = box.getBoundingClientRect();
    const available = window.innerHeight - panel.height - 12;
    const below = anchor.bottom + 8;
    const above = anchor.top - panel.height - 8;
    const top = below <= available ? below : above >= 12 ? above : available;
    box.style.inset = Math.max(12, Math.min(top, available)) + 'px auto auto ' +
      Math.max(12, Math.min(anchor.right - panel.width, window.innerWidth - panel.width - 12)) + 'px';
  };
  const observer = new ResizeObserver(position);
  observer.observe(box);
  observer.observe(field);
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);
  const dispose = () => {
    observer.disconnect();
    window.removeEventListener('scroll', position, true);
    window.removeEventListener('resize', position);
    host.remove();
  };

  const showProposal = (text: string, apply: () => void) => {
    const output = document.createElement('p');
    output.className = 'proposal';
    output.textContent = text;
    results.append(output);
    const controls = row(results);
    actionButton(controls, 'Apply', apply, true);
    actionButton(controls, 'Copy', async () => {
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = 'Copied.';
      } catch {
        status.textContent = 'Clipboard unavailable. Select and copy the suggestion.';
      }
      status.focus();
    });
  };
  return {host, actions, status, results, showProposal, dispose};
}
