import { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { validateEditorDocument, safeLink } from './document';

const manager=new MarkdownManager({extensions:[StarterKit.configure({trailingNode:false,heading:{levels:[1,2,3]},code:false,codeBlock:false,horizontalRule:false,link:{isAllowedUri:url=>safeLink(url)}})]});
export function parseMarkdown(text:string){return validateEditorDocument(manager.parse(text));}
