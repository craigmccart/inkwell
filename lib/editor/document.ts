import { z } from 'zod';
import type { JSONContent } from '@tiptap/core';

export function safeLink(value: string): boolean {
  try { return ['https:', 'http:', 'mailto:'].includes(new URL(value).protocol); } catch { return false; }
}

const types = ['doc', 'paragraph', 'text', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'hardBreak'] as const;
const markSchema = z.object({
  type: z.enum(['bold', 'italic', 'underline', 'strike', 'link']),
  attrs: z.object({ href: z.string().max(2048).refine(safeLink), title: z.string().max(2000).nullable().optional(), target: z.string().max(100).nullable().optional(), rel: z.string().max(200).nullable().optional(), class: z.string().max(200).nullable().optional() }).strict().optional(),
}).strict().superRefine((mark, ctx) => { if (mark.type === 'link' && !mark.attrs?.href) ctx.addIssue({ code: 'custom', message: 'A link requires a safe address.' }); });
const nodeSchema: z.ZodType<JSONContent> = z.lazy(() => z.object({
  type: z.enum(types), text: z.string().max(400_000).optional(),
  attrs: z.object({ level: z.number().int().min(1).max(3).optional(), start: z.number().int().min(1).max(1_000_000).optional(), type: z.null().optional() }).strict().optional(),
  marks: z.array(markSchema).max(5).optional(), content: z.array(nodeSchema).max(400_001).optional(),
}).strict());

export function validateEditorDocument(value: unknown): JSONContent {
  let count = 0; let characters = 0;
  function budget(node: unknown, depth: number): void {
    if (depth > 32 || ++count > 400_001) throw new Error('This document is too complex.');
    if (node && typeof node === 'object' && typeof (node as JSONContent).text === 'string') { characters += (node as JSONContent).text!.length; if (characters > 400_000) throw new Error('This document is too large.'); }
    if (node && typeof node === 'object' && Array.isArray((node as JSONContent).content)) {
      for (const child of (node as JSONContent).content!) budget(child, depth + 1);
    }
  }
  budget(value, 0);
  const parsed = nodeSchema.parse(value);
  if (parsed.type !== 'doc' || documentText(parsed).length > 400_000) throw new Error('Invalid document size or root.');
  function structure(n: JSONContent): void {
    const children = n.content ?? [];
    const allowed = n.type === 'doc' || n.type === 'blockquote' ? ['paragraph','heading','bulletList','orderedList','blockquote']
      : n.type === 'bulletList' || n.type === 'orderedList' ? ['listItem']
      : n.type === 'listItem' ? ['paragraph','heading','bulletList','orderedList','blockquote']
      : n.type === 'paragraph' || n.type === 'heading' ? ['text','hardBreak'] : [];
    if (['doc','blockquote','bulletList','orderedList','listItem'].includes(n.type!) && !children.length) throw new Error('Empty block container.');
    if (n.type === 'listItem' && children[0]?.type !== 'paragraph') throw new Error('A list item must begin with a paragraph.');
    if (n.type !== 'text' && n.text !== undefined) throw new Error('Only text nodes contain text.');
    if (['text','hardBreak'].includes(n.type!) && n.content !== undefined) throw new Error('Inline leaves cannot contain children.');
    if (!['text','hardBreak'].includes(n.type!) && n.marks?.length) throw new Error('Block marks are unsupported.');
    const attrs = Object.keys(n.attrs ?? {});
    if (attrs.some(key => !(n.type === 'heading' ? ['level'] : n.type === 'orderedList' ? ['start','type'] : []).includes(key))) throw new Error('Unsupported node attributes.');
    if (n.type === 'heading' && n.attrs?.level === undefined) throw new Error('A heading requires its level.');
    if (new Set((n.marks??[]).map(mark=>mark.type)).size !== (n.marks??[]).length || n.marks?.some(mark=>mark.type!=='link' && mark.attrs!==undefined)) throw new Error('Invalid marks.');
    if (children.some(c => !allowed.includes(c.type!)) || (n.type === 'text' && !n.text)) throw new Error('Unsupported document structure.');
    children.forEach(structure);
  }
  structure(parsed);
  return parsed;
}

export function plainDocument(text: string): JSONContent {
  return { type: 'doc', content: text.split('\n').map(line => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
}

export function documentText(doc: JSONContent): string {
  const blocks: string[] = [];
  function inline(node: JSONContent): string { return node.type === 'text' ? node.text ?? '' : node.type === 'hardBreak' ? '\n' : (node.content ?? []).map(inline).join(''); }
  function walk(node: JSONContent): void {
    if (node.type === 'paragraph' || node.type === 'heading') blocks.push(inline(node));
    else (node.content ?? []).forEach(walk);
  }
  walk(doc);
  return blocks.join('\n');
}

export function documentHtml(doc: JSONContent): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
  function render(n: JSONContent): string {
    if (n.type === 'text') {
      let value = esc(n.text ?? '');
      for (const m of n.marks ?? []) {
        const tag = { bold:'strong', italic:'em', underline:'u', strike:'s' }[m.type];
        if (tag) value = `<${tag}>${value}</${tag}>`;
        if (m.type === 'link' && safeLink(m.attrs?.href ?? '')) value = `<a href="${esc(m.attrs!.href)}" rel="noopener noreferrer">${value}</a>`;
      }
      return value;
    }
    if (n.type === 'hardBreak') return '<br>';
    const content = (n.content ?? []).map(render).join('');
    const tag = { doc:'', paragraph:'p', heading:`h${n.attrs?.level ?? 2}`, bulletList:'ul', orderedList:'ol', listItem:'li', blockquote:'blockquote' }[n.type ?? ''] ?? 'p';
    return tag ? `<${tag}${n.type === 'orderedList' ? ` start="${n.attrs?.start ?? 1}"` : ''}>${content}</${tag}>` : content;
  }
  return render(validateEditorDocument(doc));
}
