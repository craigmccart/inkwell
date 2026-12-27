/** A missing bundled reader is an extension problem, not a damaged user file. */
export class ReaderUnavailableError extends Error {
  constructor() {
    super('Inkwell couldn’t load its file reader. This can happen when the extension updates while a tab is open. Save and reload My Inkwell, then choose the file again.');
  }
}

export function isReaderModuleError(error: unknown): boolean {
  return error instanceof Error && /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk .* failed|module script.*failed/i.test(error.message);
}
