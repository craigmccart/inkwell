// Builds a genuine .docx with formatted content and an embedded branded footer.
import { createZip } from './zipWriter';
import type { JSONContent } from '@tiptap/core';
import { safeLink, validateEditorDocument } from '../editor/document';
import { EXPORT_SIGNATURE, exportMarkBytes } from './branding';

/**
 * Drops characters XML 1.0 forbids, which Word rejects the whole file over.
 * Tab, newline and carriage return are legal and deliberately kept. Done by
 * code point rather than a regex literal so the control characters never have
 * to survive a round trip through source encoding.
 */
function stripInvalidXmlChars(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    if (code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20) out += ch;
  }
  return out;
}

function escapeXml(s: string): string {
  return stripInvalidXmlChars(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** One <w:p> per line, with tabs preserved as real tab runs. */
function paragraphXml(line: string): string {
  if (line === '') return '<w:p/>';
  const runs = line
    .split('\t')
    .map((part) => (part === '' ? '' : `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`))
    .join('<w:tab/>');
  return `<w:p><w:r>${runs}</w:r></w:p>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`;

const PACKAGE_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`;

export function buildDocx(text: string, title?: string, rich?: JSONContent): Uint8Array {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const titlePara = title
    ? `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(title)}</w:t></w:r></w:p>`
    : '';
  const links: string[]=[];
  const numbering: Array<{kind:string;start:number;level:number}>=[];
  const body = rich ? richXml(validateEditorDocument(rich),links,numbering) : titlePara + lines.map(paragraphXml).join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="inkwellFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:footer="567"/></w:sectPr></w:body></w:document>`;

  return createZip([
    { name: '[Content_Types].xml', content: CONTENT_TYPES.replace('</Types>','<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>') },
    { name: '_rels/.rels', content: PACKAGE_RELS },
    { name: 'word/document.xml', content: documentXml },
    { name: 'word/_rels/document.xml.rels', content: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="inkwellFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="numbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${links.map((href,i)=>`<Relationship Id="link${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(href)}" TargetMode="External"/>`).join('')}</Relationships>` },
    { name: 'word/numbering.xml', content: numberingXml(numbering) },
    { name: 'word/footer1.xml', content: footerXml() },
    { name: 'word/_rels/footer1.xml.rels', content: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="inkwellMark" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/inkwell.png"/></Relationships>' },
    { name: 'word/media/inkwell.png', content: exportMarkBytes() },
  ]);
}

function footerXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr>
<w:r><w:rPr><w:position w:val="-4"/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="152400" cy="152400"/><wp:docPr id="1" name="Inkwell" descr="Inkwell ink-pot mark"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="inkwell.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="inkwellMark"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="152400" cy="152400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>
<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="69616D"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">  ${EXPORT_SIGNATURE}</w:t></w:r></w:p></w:ftr>`;
}

function numberingXml(lists:Array<{kind:string;start:number;level:number}>):string {
  return `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${lists.map((list,i)=>`<w:abstractNum w:abstractNumId="${i+1}"><w:lvl w:ilvl="${list.level}"><w:start w:val="${list.start}"/><w:numFmt w:val="${list.kind}"/><w:lvlText w:val="${list.kind==='bullet'?'•':`%${list.level+1}.`}"/><w:pPr><w:ind w:left="${(list.level+1)*720}" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="${i+1}"><w:abstractNumId w:val="${i+1}"/></w:num>`).join('')}</w:numbering>`;
}
function richXml(doc:JSONContent,links:string[],numbering:Array<{kind:string;start:number;level:number}>,list?:{kind:number;level:number;continuation?:boolean},quote=false):string{
  if(doc.type==='text'){
    const properties=(doc.marks??[]).map(m=>({bold:'<w:b/>',italic:'<w:i/>',underline:'<w:u w:val="single"/>',strike:'<w:strike/>'}[m.type]??'')).join('');
    let run=`<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${escapeXml(doc.text??'')}</w:t></w:r>`;
    const link=doc.marks?.find(m=>m.type==='link');if(link && safeLink(link.attrs?.href??'')){const id=links.push(link.attrs!.href)-1;run=`<w:hyperlink r:id="link${id}">${run}</w:hyperlink>`;}return run;
  }
  if(doc.type==='hardBreak')return '<w:r><w:br/></w:r>';
  if(doc.type==='bulletList'||doc.type==='orderedList'){
    const level=Math.min(8,list?list.level+1:0);
    const kind=numbering.push({kind:doc.type==='bulletList'?'bullet':'decimal',start:doc.attrs?.start??1,level});
    return (doc.content??[]).map(child=>richXml(child,links,numbering,{kind,level},quote)).join('');
  }
  if(doc.type==='listItem')return (doc.content??[]).map((child,i)=>richXml(child,links,numbering,list?{...list,continuation:i>0}:undefined,quote)).join('');
  if(doc.type==='blockquote')return (doc.content??[]).map(child=>richXml(child,links,numbering,list,true)).join('');
  const content=(doc.content??[]).map(child=>richXml(child,links,numbering,list,quote)).join('');
  if(doc.type==='paragraph'||doc.type==='heading'){
    const props=(doc.type==='heading'?`<w:pStyle w:val="Heading${doc.attrs?.level??2}"/><w:outlineLvl w:val="${(doc.attrs?.level??2)-1}"/>`:'')+(list?.continuation?`<w:ind w:left="${(list.level+1)*720}" w:hanging="0"/>`:list?`<w:numPr><w:ilvl w:val="${Math.min(8,list.level)}"/><w:numId w:val="${list.kind}"/></w:numPr>`:'')+(quote?'<w:pStyle w:val="Quote"/><w:ind w:left="720"/>':'');
    return `<w:p><w:pPr>${props}</w:pPr>${content}</w:p>`;
  }
  return content;
}
