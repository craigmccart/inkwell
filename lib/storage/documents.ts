import { z } from 'zod';
import { validateEditorDocument, documentText, plainDocument } from '../editor/document';
import type { JSONContent } from '@tiptap/core';
import { loadSettings } from '../settings/store';
import { CURRENT_DATA_CONSENT_VERSION } from '../settings/schema';

// Constant storage keys
export const METADATA_KEY = 'inkwell_documents_metadata';
export const CONTENT_KEY_PREFIX = 'doc_content_';

// Zod validation schemas
export const documentMetadataSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  snippet: z.string(),
  updatedAt: z.number(),
  createdAt: z.number(),
  inTrash: z.boolean(),
});

const documentDataBaseSchema = z.object({
  schemaVersion: z.literal(2).optional(),
  revision: z.number().int().nonnegative().optional(),
  editorJson: z.unknown().transform((v, ctx): JSONContent => { try { return validateEditorDocument(v); } catch { ctx.addIssue({code:'custom',message:'Invalid formatted document'}); return z.NEVER; } }).optional(),
  goals: z.object({audience:z.enum(['general','knowledgeable','expert']),purpose:z.enum(['inform','persuade','describe']),formality:z.enum(['neutral','formal','casual'])}).optional(),
  id: z.string().uuid(),
  title: z.string(),
  content: z.string(),
  updatedAt: z.number(),
  createdAt: z.number(),
  inTrash: z.boolean(),
});

export const documentDataSchema = documentDataBaseSchema.superRefine((doc, ctx) => {
  if (doc.editorJson && documentText(doc.editorJson) !== doc.content) ctx.addIssue({code:'custom', message:'The formatted draft and its text do not match.'});
});

export class DocumentConflictError extends Error {
  constructor(public readonly recoveryId: string, public readonly revision: number) {
    super('This draft changed in another tab. Your edit is safe in a recovered copy in Documents.');
    this.name = 'DocumentConflictError';
  }
}

export const documentMetadataListSchema = z.array(documentMetadataSchema);

/** How much room the documents are taking, for the settings screen. */
export async function getStorageUsage(): Promise<{ bytes: number; quota: number | null }> {
  try {
    const bytes = await chrome.storage.local.getBytesInUse(null);
    // With unlimitedStorage the reported QUOTA_BYTES no longer binds, so it is
    // shown as informational rather than as a limit.
    const quota = (chrome.storage.local as { QUOTA_BYTES?: number }).QUOTA_BYTES ?? null;
    return { bytes, quota };
  } catch {
    return { bytes: 0, quota: null };
  }
}

// TypeScript Types
export type DocumentMetadata = z.infer<typeof documentMetadataSchema>;
export type DocumentData = z.infer<typeof documentDataSchema>;

/**
 * Generate a clean text preview snippet from document content.
 * Collapses whitespace, removes line breaks, and caps length at 120 chars.
 */
export function generateSnippet(content: string): string {
  const clean = content
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= 120) return clean;
  return clean.slice(0, 117) + '...';
}

/**
 * List document metadata, sorted by `updatedAt` descending.
 * Prevents UI crashes by catching and filtering out corrupted records.
 */
export async function listDocuments(filter: 'active' | 'trash' | 'all' = 'active'): Promise<DocumentMetadata[]> {
  const data = await chrome.storage.local.get(METADATA_KEY);
  const raw = data[METADATA_KEY];
  const list: DocumentMetadata[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      const parsed = documentMetadataSchema.safeParse(item);
      if (parsed.success) {
        list.push(parsed.data);
      }
    }
  }

  // Sort descending by last modified time
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt);

  if (filter === 'active') {
    return sorted.filter(doc => !doc.inTrash);
  }
  if (filter === 'trash') {
    return sorted.filter(doc => doc.inTrash);
  }
  return sorted;
}

/**
 * Fetch a single document's full data (including content) by ID.
 * Returns null if the document does not exist or fails validation.
 */
export async function getDocument(id: string): Promise<DocumentData | null> {
  const key = `${CONTENT_KEY_PREFIX}${id}`;
  const data = await chrome.storage.local.get(key);
  const raw = data[key];
  if (!raw) return null;

  const parsed = documentDataSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Helper sequence for atomic metadata index writes to prevent race conditions.
 */
let metadataWriteQueue: Promise<any> = Promise.resolve();

async function enqueueMetadataUpdate<T>(updateFn: () => Promise<T>): Promise<T> {
  const nextPromise = metadataWriteQueue.then(updateFn);
  metadataWriteQueue = nextPromise.catch((err) => {
    console.error('Error during queued metadata update:', err);
  });
  return nextPromise;
}

/**
 * Create a new document with an optional title and content.
 * Generates UUID, timestamps, saves content key, and inserts metadata index record.
 */
export async function createDocument(title: string, content: string): Promise<DocumentData> {
  if (remoteWriter) return writeRemote('create', {title, content});
  return enqueueMetadataUpdate(async () => {
    const id = crypto.randomUUID();
    const now = Date.now();
    const cleanTitle = title.trim() || 'Untitled Document';
    const snippet = generateSnippet(content);

    const docData: DocumentData = {
      id,
      title: cleanTitle,
      content,
      createdAt: now,
      updatedAt: now,
      inTrash: false,
    };

    const metadata: DocumentMetadata = {
      id,
      title: cleanTitle,
      snippet,
      createdAt: now,
      updatedAt: now,
      inTrash: false,
    };

    docData.schemaVersion = 2;
    docData.revision = 0;
    if(content.length<=400_000)docData.editorJson = plainDocument(content);

    // 2. Safely update metadata list
    const index = await listDocuments('all');
    index.push(metadata);
    await chrome.storage.local.set({ [METADATA_KEY]: index, [`${CONTENT_KEY_PREFIX}${id}`]: docData });

    return docData;
  });
}

/** Restore a validated backup as a new copy. Large historical records stay plain;
 * editor create/update operations keep their normal limit. */
export async function restoreDocumentCopy(value: DocumentData): Promise<DocumentData> {
  const source = restoreCopySchema.parse(value);
  if (remoteWriter) return writeRemote('restoreCopy', {document:source});
  return enqueueMetadataUpdate(async () => {
    const now = Date.now();
    const copy = documentDataSchema.parse({...source,id:crypto.randomUUID(),schemaVersion:2,revision:0,createdAt:now,updatedAt:now});
    const index = await listDocuments('all');
    index.push(documentMetadataSchema.parse({...copy,snippet:generateSnippet(copy.content)}));
    await chrome.storage.local.set({[CONTENT_KEY_PREFIX+copy.id]:copy,[METADATA_KEY]:index});
    return copy;
  });
}

/**
 * Update an existing document's title, content, and/or trash state.
 * Throws an error if the document is not found.
 */
export async function updateDocument(
  id: string,
  updates: DocumentUpdates
): Promise<DocumentData> {
  if (remoteWriter) return writeRemote('update', {id, updates});
  return enqueueMetadataUpdate(async () => {
    const current = await getDocument(id);
    if (!current) {
      throw new Error(`Document with ID ${id} not found.`);
    }

    const now = Date.now();
    const updatedTitle = updates.title !== undefined ? (updates.title.trim() || 'Untitled Document') : current.title;
    const updatedContent = updates.content !== undefined ? updates.content : current.content;
    const updatedInTrash = updates.inTrash !== undefined ? updates.inTrash : current.inTrash;
    const updatedSnippet = generateSnippet(updatedContent);

    const updatedDocData: DocumentData = {
      ...current,
      schemaVersion:2, revision:(current.revision ?? 0) + 1,
      editorJson: updates.editorJson ?? (updates.content !== undefined ? (updates.content.length <= 400_000 ? plainDocument(updates.content) : undefined) : current.editorJson),
      goals: updates.goals ?? current.goals,
      title: updatedTitle,
      content: updatedContent,
      inTrash: updatedInTrash,
      updatedAt: now,
    };

    const validated = documentDataSchema.parse(updatedDocData);
    if (validated.editorJson && documentText(validated.editorJson) !== updatedContent) throw new Error('The formatted draft and its text do not match.');

    if (updates.expectedRevision !== undefined && updates.expectedRevision !== (current.revision ?? 0)) {
      const recoveryId = crypto.randomUUID();
      const recovery = documentDataSchema.parse({...validated, id: recoveryId, title: `${validated.title} (recovered edit)`, inTrash:false, revision:0, createdAt:now});
      const index = await listDocuments('all');
      index.push(documentMetadataSchema.parse({...recovery, snippet:generateSnippet(recovery.content)}));
      await chrome.storage.local.set({[CONTENT_KEY_PREFIX + recoveryId]:recovery, [METADATA_KEY]:index});
      throw new DocumentConflictError(recoveryId, 0);
    }

    // 2. Safely update metadata record
    const index = await listDocuments('all');
    const metaIndex = index.findIndex(doc => doc.id === id);

    const updatedMetadata: DocumentMetadata = {
      id,
      title: updatedTitle,
      snippet: updatedSnippet,
      createdAt: current.createdAt,
      updatedAt: now,
      inTrash: updatedInTrash,
    };

    if (metaIndex !== -1) {
      index[metaIndex] = updatedMetadata;
    } else {
      index.push(updatedMetadata);
    }
    const originalKey = 'inkwell_original_' + id;
    const existingOriginal = current.schemaVersion !== 2 ? await chrome.storage.local.get(originalKey) : {};
    const migrationBackup = current.schemaVersion !== 2 ? {[existingOriginal[originalKey] ? originalKey + '_' + crypto.randomUUID() : originalKey]:current} : {};
    await chrome.storage.local.set({ ...migrationBackup, [METADATA_KEY]: index, [CONTENT_KEY_PREFIX + id]: validated });

    return validated;
  });
}

/**
 * Move document to trash.
 */
export async function moveDocumentToTrash(id: string): Promise<DocumentData> {
  return updateDocument(id, { inTrash: true });
}

/**
 * Restore document from trash.
 */
export async function restoreDocumentFromTrash(id: string): Promise<DocumentData> {
  return updateDocument(id, { inTrash: false });
}

/**
 * Permanently delete a document's content key and metadata.
 */
export async function deleteDocumentPermanently(id: string): Promise<void> {
  if (remoteWriter) return writeRemote('delete', {id});
  return enqueueMetadataUpdate(async () => {
    // 1. Safely remove from metadata
    const index = await listDocuments('all');
    const filteredIndex = index.filter(doc => doc.id !== id);
    await chrome.storage.local.set({ [METADATA_KEY]: filteredIndex });

    // 2. Remove document content key
    await chrome.storage.local.remove(`${CONTENT_KEY_PREFIX}${id}`);
  });
}

/**
 * Permanently delete all documents marked as inTrash.
 */
export async function emptyTrash(): Promise<void> {
  if (remoteWriter) return writeRemote('emptyTrash', {});
  return enqueueMetadataUpdate(async () => {
    const index = await listDocuments('all');
    const trashDocs = index.filter(doc => doc.inTrash);
    const trashIds = trashDocs.map(doc => doc.id);

    if (trashIds.length === 0) return;

    const activeDocs = index.filter(doc => !doc.inTrash);
    await chrome.storage.local.set({ [METADATA_KEY]: activeDocs });

    const keysToRemove = trashIds.map(id => `${CONTENT_KEY_PREFIX}${id}`);
    await chrome.storage.local.remove(keysToRemove);
  });
}

/**
 * Compatibility wrappers for existing dashboard endpoints.
 */
export async function moveToTrash(id: string): Promise<DocumentData> {
  return moveDocumentToTrash(id);
}

export async function restoreFromTrash(id: string): Promise<DocumentData> {
  return restoreDocumentFromTrash(id);
}

export async function getDocumentsMetadata(): Promise<DocumentMetadata[]> {
  return listDocuments('all');
}

export async function deleteDocument(id: string): Promise<void> {
  return deleteDocumentPermanently(id);
}


export type DocumentUpdates = Partial<Pick<DocumentData, 'title' | 'content' | 'inTrash' | 'editorJson' | 'goals'>> & { expectedRevision?: number };
let remoteWriter = false;
/** Only the workspace opts into RPC. The worker owns every mutation queue. */
export function useDocumentWriter(): void { remoteWriter = true; }
async function writeRemote<T>(op: string, args: unknown): Promise<T> {
  const result = await chrome.runtime.sendMessage({t:'documentWrite', op, args});
  if (!result?.ok && result?.recoveryId && Number.isInteger(result?.revision)) throw new DocumentConflictError(result.recoveryId, result.revision);
  if (!result?.ok) throw new Error(result?.error ?? 'Could not save. Keep this tab open and try again.');
  return result.value as T;
}
const updateSchema = documentDataBaseSchema.pick({title:true,content:true,inTrash:true,editorJson:true,goals:true}).partial().extend({expectedRevision:z.number().int().nonnegative().optional(),title:z.string().max(1000).optional(),content:z.string().max(400_000).optional()}).strict();
const restoreCopySchema = documentDataSchema.refine(doc => doc.content.length <= 50*1024*1024 && doc.title.length <= 1_000_000, 'The backup document is too large.');
const requestSchema = z.discriminatedUnion('op', [
  z.object({op:z.literal('restoreCopy'),args:z.object({document:restoreCopySchema}).strict()}),
  z.object({op:z.literal('create'),args:z.object({title:z.string().max(1000),content:z.string().max(400_000)}).strict()}),
  z.object({op:z.literal('update'),args:z.object({id:z.string().uuid(),updates:updateSchema}).strict()}),
  z.object({op:z.literal('delete'),args:z.object({id:z.string().uuid()}).strict()}),
  z.object({op:z.literal('emptyTrash'),args:z.object({}).strict()}),
]);
export function registerDocumentWriter(): void {
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg?.t !== 'documentWrite') return;
    const dashboard = chrome.runtime.getURL('dashboard.html');
    if (sender.id !== chrome.runtime.id || sender.url?.split(/[?#]/)[0] !== dashboard) { respond({ok:false,error:'Document access denied.'}); return; }
    const parsed = requestSchema.safeParse(msg);
    if (!parsed.success) { respond({ok:false,error:'Invalid document request.'}); return; }
    const req = parsed.data;
    const work = loadSettings().then(async settings=>{
      if(settings.dataConsentVersion<CURRENT_DATA_CONSENT_VERSION)throw new Error('Accept the privacy disclosure before changing documents.');
      return await (req.op === 'restoreCopy' ? restoreDocumentCopy(req.args.document) : req.op === 'create' ? createDocument(req.args.title, req.args.content)
      : req.op === 'update' ? updateDocument(req.args.id, req.args.updates)
      : req.op === 'delete' ? deleteDocumentPermanently(req.args.id) : emptyTrash());
    });
    work.then(value => respond({ok:true,value}), error => respond({ok:false,error:error instanceof Error ? error.message : 'Could not save.', ...(error instanceof DocumentConflictError ? {recoveryId:error.recoveryId,revision:error.revision} : {})}));
    return true;
  });
}
