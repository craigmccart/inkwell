import { EXPORT_MARK_BASE64, PRINT_MARK_BASE64 } from './brandAsset';

/** Shared attribution for formatted exports. Assets are embedded, never fetched. */
export const EXPORT_SIGNATURE = 'Made with Inkwell';
export const exportMarkDataUrl = `data:image/png;base64,${EXPORT_MARK_BASE64}`;
export const printMarkDataUrl = `data:image/png;base64,${PRINT_MARK_BASE64}`;
export function exportMarkBytes(): Uint8Array {
  return Uint8Array.from(atob(EXPORT_MARK_BASE64), character => character.charCodeAt(0));
}
