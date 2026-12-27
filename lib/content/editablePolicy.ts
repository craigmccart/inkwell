import type { FieldTarget } from './types';

const SENSITIVE_AUTOCOMPLETE = new Set([
  'name',
  'honorific-prefix',
  'given-name',
  'additional-name',
  'family-name',
  'honorific-suffix',
  'nickname',
  'username',
  'current-password',
  'new-password',
  'one-time-code',
  'organization-title',
  'organization',
  'street-address',
  'address-line1',
  'address-line2',
  'address-line3',
  'address-level1',
  'address-level2',
  'address-level3',
  'address-level4',
  'country',
  'country-name',
  'postal-code',
  'email',
  'impp',
  'tel',
  'url',
  'transaction-currency',
  'transaction-amount',
  'bday',
  'bday-day',
  'bday-month',
  'bday-year',
  'sex',
]);

const CODE_EDITOR_CLASSES = new Set([
  'monaco-editor',
  'CodeMirror',
  'cm-editor',
  'cm-content',
  'ace_editor',
  'ace_text-input',
  'prism-code-editor',
]);

const SENSITIVE_HINT =
  /(?:^|[\s_.:-])(?:user(?:name)?(?:[\s_-]*(?:input|field))?|login|account|full[\s_-]*name|first[\s_-]*name|last[\s_-]*name|given[\s_-]*name|family[\s_-]*name|address(?:[\s_-]*line\d*)?|street|post(?:al)?[\s_-]*code|zip(?:[\s_-]*code)?|password|passphrase|secret|token|api[\s_-]*key|private[\s_-]*key|pin|otp|cvv|cvc|ssn|national[\s_-]*insurance)(?:$|[\s_.:-])/i;

const PAYMENT_OR_LOGIN_HINT = /\b(?:passcode|pass code|security code|(?:one time|verification|authentication|backup|recovery|two factor|2fa|mfa) (?:password|code)|verificationcode|(?:credit |debit )?card (?:no|number|expiry|expiration|holder|security)|cardnumber|cc (?:num|number|exp|cvc|cvv|name)|sort code|iban|bic|routing number|bank details|security answer|seed phrase|recovery phrase|access key|client secret)\b/i;

function excludedHint(value: string): boolean {
  const words = value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[\s_:.–-]+/g, ' ');
  return SENSITIVE_HINT.test(value) || SENSITIVE_HINT.test(words) || PAYMENT_OR_LOGIN_HINT.test(words)
    || /^(?:search|find)(?:$|\s|…)/i.test(words.trim());
}

function* composedAncestors(element: Element): Generator<Element> {
  let current: Element | null = element;
  while (current) {
    yield current;
    if (current.parentElement) {
      current = current.parentElement;
      continue;
    }
    const root = current.getRootNode();
    current = root instanceof ShadowRoot ? root.host : null;
  }
}

function hasSensitiveAutocomplete(element: HTMLInputElement | HTMLTextAreaElement): boolean {
  const tokens = (element.autocomplete || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return tokens.some(
    (token) =>
      SENSITIVE_AUTOCOMPLETE.has(token) ||
      token.startsWith('cc-') ||
      token.startsWith('tel-'),
  );
}

function hasSensitiveHint(element: Element): boolean {
  for (const attribute of ['name', 'id', 'aria-label', 'placeholder', 'data-testid']) {
    const value = element.getAttribute(attribute);
    if (value && excludedHint(value)) return true;
  }

  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const root = element.getRootNode();
    for (const id of labelledBy.trim().split(/\s+/)) {
      const text = (root instanceof ShadowRoot ? root : element.ownerDocument).getElementById(id)?.textContent;
      if (text && excludedHint(text)) return true;
    }
  }

  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    for (const label of Array.from(element.labels ?? [])) {
      if (label.textContent && excludedHint(label.textContent)) return true;
    }
  }
  return false;
}

function isExcludedByAncestor(element: Element): boolean {
  let spellcheckResolved = false;
  for (const ancestor of composedAncestors(element)) {
    if (ancestor.matches('search, [role=search], [role=searchbox], [aria-disabled=true], [aria-readonly=true], [inert]')) return true;
    if (ancestor.hasAttribute('data-inkwell-disable')) return true;
    if (!spellcheckResolved) {
      const spellcheck = ancestor.getAttribute('spellcheck')?.toLowerCase();
      if (spellcheck === 'false') {
        // Lexical prose editors (including Facebook) disable the browser's
        // native spellchecker. Their editable textbox still supports Inkwell.
        // Keep this exception on the host itself, never on arbitrary fields.
        const lexicalTextbox = ancestor.matches(
          '[data-lexical-editor="true"][role="textbox"][contenteditable="true"]',
        );
        // Gmail turns off native spellchecking on its rich message body.
        // Never generalise this exception to a recipient, search box or
        // arbitrary site that happens to use the same editor attributes.
        const gmailBody = ancestor.ownerDocument.location?.origin === 'https://mail.google.com'
          && ancestor.matches('div[g_editable="true"][role="textbox"][aria-multiline="true"][contenteditable="true"]');
        if (!lexicalTextbox && !gmailBody) return true;
        spellcheckResolved = true;
      }
      if (spellcheck === 'true' || spellcheck === '') spellcheckResolved = true;
    }
    if (ancestor.tagName === 'CODE' || ancestor.tagName === 'PRE') return true;
    if (ancestor.getAttribute('role')?.toLowerCase() === 'code') return true;
    for (const className of ancestor.classList) {
      if (CODE_EDITOR_CLASSES.has(className)) return true;
    }
  }
  return false;
}

/** Whether an event target belongs to Inkwell's in-page overlay shadow tree. */
export function isInkwellOverlayTarget(raw: EventTarget | null): boolean {
  if (!(raw instanceof Node)) return false;
  let current: Node | null = raw;
  while (current) {
    if (current instanceof Element && current.localName === 'inkwell-overlay') return true;
    if (current instanceof ShadowRoot) {
      current = current.host;
      continue;
    }
    if (current.parentNode) {
      current = current.parentNode;
      continue;
    }
    const root = current.getRootNode();
    current = root instanceof ShadowRoot ? root : null;
  }
  return false;
}

/** Resolve a focused node to a field that is safe and useful to proofread. */
export function resolveEditable(raw: EventTarget | null): FieldTarget | null {
  if (!(raw instanceof Element) || !raw.isConnected || raw.matches(':disabled')) return null;
  if (isExcludedByAncestor(raw) || hasSensitiveHint(raw)) return null;

  if (raw instanceof HTMLTextAreaElement) {
    if (raw.readOnly || raw.disabled || hasSensitiveAutocomplete(raw)) return null;
    return { kind: 'textarea', el: raw };
  }

  if (raw instanceof HTMLInputElement) {
    // Only plain text-ish inputs, never password, email, number, or similar.
    if (raw.type !== 'text') return null;
    if (raw.readOnly || raw.disabled || hasSensitiveAutocomplete(raw)) return null;
    return { kind: 'input', el: raw };
  }

  if (raw instanceof HTMLElement && raw.isContentEditable) {
    // Climb to the editing host (the outermost editable element).
    let host: HTMLElement = raw;
    while (host.parentElement?.isContentEditable) host = host.parentElement;
    if (isExcludedByAncestor(host) || hasSensitiveHint(host)) return null;
    return { kind: 'contenteditable', el: host };
  }

  return null;
}
