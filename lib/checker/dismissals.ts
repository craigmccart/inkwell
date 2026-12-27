type Edit = { start: number; original: string; replacement: string };

/** Keep decisions for this field only. A replacement elsewhere can move a
 * dismissed word. Editing the word itself makes it eligible for review again. */
export class Dismissals {
  private text: string | null = '';
  private edits: Edit[] = [];

  update(text: string) {
    const old = this.text;
    this.text = text;
    if (!this.edits.length || text === old) return;
    if (old === null) {
      // The field lost focus. Only keep exact occurrences that are still
      // present when it becomes active again.
      this.edits = this.edits.filter(e => text.slice(e.start, e.start + e.original.length) === e.original);
      return;
    }
    let prefix = 0;
    while (prefix < old.length && old[prefix] === text[prefix]) prefix++;
    let end = old.length;
    const delta = text.length - old.length;
    while (end > prefix && end + delta > prefix && old[end - 1] === text[end + delta - 1]) end--;
    this.edits = this.edits.flatMap(edit => {
      if (edit.start + edit.original.length <= prefix) return [edit];
      if (edit.start >= end) return [{ ...edit, start: edit.start + delta }];
      return [];
    });
  }

  add({start, original, replacement}: Edit) {
    if (this.text?.slice(start, start + original.length) === original) {
      this.edits.push({ start, original, replacement });
    }
  }

  has({start, original, replacement}: Edit) {
    return this.edits.some(e => e.start === start && e.original === original && e.replacement === replacement);
  }

  clear() {
    this.text = '';
    this.edits = [];
  }

  releaseText() {
    this.text = null;
  }

  copy() {
    const copy = new Dismissals();
    copy.edits = this.edits.slice();
    copy.text = this.text;
    return copy;
  }
}
