import { z } from 'zod';
import { documentDataSchema, getDocument, listDocuments, restoreDocumentCopy } from './documents';
import { loadSettings, saveSettings } from '../settings/store';
import { validateEditorDocument, documentText } from '../editor/document';
import type { JSONContent } from '@tiptap/core';
import { settingsSchema } from '../settings/schema';

const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
export class BackupSizeError extends Error {}

const draftSchema = z.object({title:z.string().max(1000),content:z.string().max(400_000),editorJson:z.unknown().transform((value,ctx):JSONContent=>{try{return validateEditorDocument(value);}catch{ctx.addIssue({code:'custom',message:'Invalid formatted draft'});return z.NEVER;}}).optional(),goals:settingsSchema.shape.writingGoals.optional(),expectedRevision:z.number().int().nonnegative().optional()}).superRefine((draft,ctx)=>{if(draft.editorJson && documentText(draft.editorJson)!==draft.content)ctx.addIssue({code:'custom',message:'Draft text mismatch'});});
const backupSchema=z.object({format:z.literal('inkwell-backup'),version:z.literal(1),documents:z.array(documentDataSchema).max(10_000),preferences:z.preprocess(raw => raw && typeof raw === "object" ? {...raw, provider:undefined} : raw,settingsSchema),originals:z.array(z.object({key:z.string().max(200),document:documentDataSchema})).max(10_000).default([]),drafts:z.array(z.object({key:z.string().max(200),draft:draftSchema})).max(10_000).default([])});
/** Only known document and journal payloads are exported; credentials never enter this object. */
export async function collectBackup(){
  const documents=await Promise.all((await listDocuments('all')).map(async meta=>{const doc=await getDocument(meta.id);if(!doc)throw new Error('A saved document could not be read. Backup stopped so it is not silently omitted.');return doc;}));
  const preferences=settingsSchema.parse(await loadSettings());
  const stored=await chrome.storage.local.get(null);
  const originals=[];
  for(const [key,value] of Object.entries(stored))if(key.startsWith('inkwell_original_'))originals.push({key,document:documentDataSchema.parse(value)});
  const drafts=[];
  if(typeof localStorage!=='undefined')for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i)!;
    if(key.startsWith('inkwell_draft_'))drafts.push({key,draft:draftSchema.parse(JSON.parse(localStorage.getItem(key)!))});
  }
  return backupSchema.parse({format:'inkwell-backup',version:1,documents,preferences,originals,drafts});
}
export async function downloadBackup():Promise<void>{
  const backup=await collectBackup();
  const blob=new Blob([JSON.stringify(backup)],{type:'application/json'});
  // Restore limits the UTF-8 file size, which can exceed the JSON string length.
  if (blob.size > MAX_BACKUP_BYTES) {
    throw new BackupSizeError('Backup exceeds the 50 MiB restore limit. No file was downloaded. Keep this installation and export your documents individually before moving.');
  }
  const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`inkwell-backup-${new Date().toISOString().slice(0,10)}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),10_000);
}
export async function restoreBackup(file:File):Promise<number>{
  if (file.size > MAX_BACKUP_BYTES) {
    throw new BackupSizeError('Choose a backup of 50 MiB or less. Nothing was restored. Keep the original file.');
  }
  let parsed:z.infer<typeof backupSchema>;
  try{parsed=backupSchema.parse(JSON.parse(await file.text()));}catch{throw new Error('That file is not a valid Inkwell backup. Nothing was restored.');}
  let restored=0;
  try{
    for(const doc of parsed.documents){
      await restoreDocumentCopy(doc);restored++;
    }
    for(const item of [...parsed.originals.map(({document:doc})=>({...doc,title:`${doc.title} (recovered original)`})),...parsed.drafts.map(({draft})=>({...draft,title:`${draft.title} (recovered draft)`}))]){
      const now=Date.now();
      await restoreDocumentCopy({...item,id:crypto.randomUUID(),createdAt:now,updatedAt:now,inTrash:false});restored++;
    }
    const current=await loadSettings();
    // Restoring writing preferences never grants permissions or silently changes data routing.
    await saveSettings({...parsed.preferences,provider:current.provider,enabled:current.enabled,checkingMode:current.checkingMode,dataConsentVersion:current.dataConsentVersion,pauseUntil:current.pauseUntil,disabledSites:[...new Set([...current.disabledSites,...parsed.preferences.disabledSites])]});
  }catch{throw new Error(`Restore stopped after ${restored} documents. Existing documents are safe. Check storage space before trying again.`);}
  return restored;
}
