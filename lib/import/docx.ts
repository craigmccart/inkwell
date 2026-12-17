// Extracts readable text from a .docx. A docx is a ZIP whose main body lives
// in word/document.xml as WordprocessingML, so this walks paragraphs rather
// than stripping tags with a regex (which would glue words together).
import { readZipEntry, ZipError } from './zip';
import type { JSONContent } from '@tiptap/core';
import { safeLink, validateEditorDocument } from '../editor/document';

export class DocxError extends Error {}

const UNSUPPORTED_XML_DECLARATION = /<!\s*(?:DOCTYPE|ENTITY)\b/iu;

const HYPERLINK_TYPES = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/hyperlink',
]);

/** Shared by the main document, relationships and numbering parts. */
function parseXml(xml: string): XMLDocument {
  if (xml.length > 16 * 1024 * 1024) throw new DocxError('The document XML is too large.');
  if (UNSUPPORTED_XML_DECLARATION.test(xml)) {
    throw new DocxError('The document contains unsupported XML declarations.');
  }

  // Detached XML only. No parsed nodes enter the page. Runs become text and
  // supported attributes go through validateEditorDocument before rendering.
  // codeql[js/xss-through-dom]
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (!doc.documentElement || doc.getElementsByTagName('parsererror').length) {
    throw new DocxError('The document contents could not be read.');
  }
  let count = 0;
  function checkDepth(node: Element, depth: number): void {
    if (depth > 64 || ++count > 500_000) throw new DocxError('The document XML is too complex.');
    for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
      checkDepth(child, depth + 1);
    }
  }
  checkDepth(doc.documentElement, 0);
  return doc;
}

const SKIP_ELEMENTS = new Set([
  'instrText', // field codes, e.g. page numbers
  'delText', // tracked deletions — not part of the current text
  'proofErr',
]);

/** Depth-first walk collecting the visible run text of one paragraph. */
function paragraphText(paragraph: Element): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === 3) return; // handled via the w:t branch below
    const el = node as Element;
    if (el.nodeType !== 1) return;
    const name = el.localName;
    if (SKIP_ELEMENTS.has(name)) return;
    if (name === 't') {
      out += el.textContent ?? '';
      return;
    }
    if (name === 'tab') {
      out += '\t';
      return;
    }
    if (name === 'br' || name === 'cr') {
      out += '\n';
      return;
    }
    for (const child of Array.from(el.childNodes)) walk(child);
  };
  for (const child of Array.from(paragraph.childNodes)) walk(child);
  return out;
}

/** Converts WordprocessingML to plain text, one line per paragraph. */
export function documentXmlToText(xml: string): string {
  const doc = parseXml(xml);

  const paragraphs: string[] = [];
  const all = doc.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i]!;
    if (el.localName === 'p') paragraphs.push(paragraphText(el));
  }

  return paragraphs
    .join('\n')
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  let xml: string | null;
  try {
    xml = await readZipEntry(buffer, 'word/document.xml');
  } catch (err) {
    if (err instanceof ZipError) throw new DocxError(err.message);
    throw err;
  }
  if (xml === null) {
    throw new DocxError(
      'That doesn’t look like a Word document. If it’s an older .doc file, open it in Word and save as .docx first.',
    );
  }
  return documentXmlToText(xml);
}

/** Detached XML only: no external relationships are fetched or executed. */
export async function extractDocxDocument(buffer:ArrayBuffer):Promise<JSONContent>{
  const xml=await readZipEntry(buffer,'word/document.xml');
  if(!xml)throw new DocxError('That file has no Word document content.');
  const parsed=parseXml(xml);
  const relationships=await readZipEntry(buffer,'word/_rels/document.xml.rels');
  const links=new Map<string,string>();
  if (relationships) {
    const rels = parseXml(relationships);
    for (const node of Array.from(rels.getElementsByTagName('*'))) {
      if (node.localName !== 'Relationship' || node.getAttribute('TargetMode') !== 'External') continue;
      if (!HYPERLINK_TYPES.has(node.getAttribute('Type') ?? '')) continue;
      const id = node.getAttribute('Id');
      const target = node.getAttribute('Target');
      if (id && target && safeLink(target)) links.set(id, target);
    }
  }
  const numbering=await readZipEntry(buffer,'word/numbering.xml');
  const listKinds=new Map<string,string>();
  const listStarts=new Map<string,number>();
  const attr=(node:Element,name:string)=>node.getAttribute('w:'+name)??node.getAttribute(name);
  if(numbering){
    const nums=parseXml(numbering);
    const abstract=new Map<string,Map<number,{kind:string;start:number}>>();
    for(const node of Array.from(nums.getElementsByTagName('*')))if(node.localName==='abstractNum'){
      const levels=new Map<number,{kind:string;start:number}>();
      for(const level of Array.from(node.getElementsByTagName('w:lvl')))levels.set(Number(attr(level,'ilvl')??0),{kind:level.getElementsByTagName('w:numFmt')[0]?.getAttribute('w:val')??'decimal',start:Number(level.getElementsByTagName('w:start')[0]?.getAttribute('w:val')??1)});
      abstract.set(attr(node,'abstractNumId')!,levels);
    }
    for(const node of Array.from(nums.getElementsByTagName('*')))if(node.localName==='num'){
      const id=attr(node,'numId')!;
      const levels=abstract.get(node.getElementsByTagName('w:abstractNumId')[0]?.getAttribute('w:val')??'');
      for(const [level,definition] of levels??[]) { listKinds.set(`${id}:${level}`,definition.kind);listStarts.set(`${id}:${level}`,definition.start); }
      for(const override of Array.from(node.getElementsByTagName('w:lvlOverride'))){
        const level=Number(attr(override,'ilvl')??0);const start=override.getElementsByTagName('w:startOverride')[0]?.getAttribute('w:val');
        if(start)listStarts.set(`${id}:${level}`,Number(start));
      }
    }
  }
  const blocks:JSONContent[]=[];let listStack:Array<{level:number;id:string;list:JSONContent}>=[];
  for(const paragraph of Array.from(parsed.getElementsByTagName('*')).filter(n=>n.localName==='p')){
    const inline:JSONContent[]=[];
    for(const run of Array.from(paragraph.getElementsByTagName('*')).filter(n=>n.localName==='r')){
      const marks:NonNullable<JSONContent['marks']>=[];
      for(const [word,type] of [['b','bold'],['i','italic'],['u','underline'],['strike','strike']]){
        const mark=run.getElementsByTagName('w:'+word)[0];if(mark && !['0','false','none'].includes(attr(mark,'val')??''))marks.push({type:type!});
      }
      const parent=run.parentElement;if(parent?.localName==='hyperlink'){const href=links.get(parent.getAttribute('r:id')??'');if(href)marks.push({type:'link',attrs:{href}});}
      for(const node of Array.from(run.getElementsByTagName('*'))){if(node.localName==='t' && node.textContent)inline.push({type:'text',text:node.textContent,...(marks.length?{marks}:{})});else if(node.localName==='tab')inline.push({type:'text',text:'\t',marks});else if(node.localName==='br'||node.localName==='cr')inline.push({type:'hardBreak'});}
    }
    const style=paragraph.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val')??'';
    const heading=/^Heading([1-3])$/i.exec(style);
    let block:JSONContent={type:heading?'heading':'paragraph',...(heading?{attrs:{level:Number(heading[1])}}:{}),content:inline};
    if(style==='Quote')block={type:'blockquote',content:[block]};
    const num=paragraph.getElementsByTagName('w:numId')[0]?.getAttribute('w:val');
    if(num){
      const level=Number(paragraph.getElementsByTagName('w:ilvl')[0]?.getAttribute('w:val')??0);
      while(listStack.length && (listStack.at(-1)!.level>level || (listStack.at(-1)!.level===level && listStack.at(-1)!.id!==num)))listStack.pop();
      if(!listStack.length || listStack.at(-1)!.level<level){
        const list:JSONContent={type:listKinds.get(`${num}:${level}`)==='bullet'?'bulletList':'orderedList',...(listKinds.get(`${num}:${level}`)==='bullet'?{}:{attrs:{start:listStarts.get(`${num}:${level}`)??1}}),content:[]};
        const parent=listStack.at(-1)?.list.content?.at(-1);if(parent)(parent.content??=[]).push(list);else blocks.push(list);
        listStack.push({level,id:num,list});
      }
      listStack.at(-1)!.list.content!.push({type:'listItem',content:[{type:'paragraph',content:inline}]});
    }else{
      const left=Number(paragraph.getElementsByTagName('w:ind')[0]?.getAttribute('w:left')??0);
      while(listStack.length && (listStack.at(-1)!.level+1)*720>left)listStack.pop();
      const parent=listStack.at(-1);
      if(parent && left===(parent.level+1)*720 && paragraph.getElementsByTagName('w:ind')[0]?.getAttribute('w:hanging')==='0')parent.list.content!.at(-1)!.content!.push(block);
      else{listStack=[];blocks.push(block);}
    }
  }
  return validateEditorDocument({type:'doc',content:blocks.length?blocks:[{type:'paragraph'}]});
}
