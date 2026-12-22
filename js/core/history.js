import { snapshot } from './doc.js';

export class History {
  constructor(limit = 100) {
    this.limit = limit;
    this.clear();
  }

  clear() {
    this.past = [];
    this.future = [];
  }

  // Call before mutating the document.
  record(doc) {
    this.past.push(snapshot(doc));
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  // Both return the document to switch to, or null.
  undo(doc) {
    if (!this.past.length) return null;
    this.future.push(snapshot(doc));
    return this.past.pop();
  }

  redo(doc) {
    if (!this.future.length) return null;
    this.past.push(snapshot(doc));
    return this.future.pop();
  }
}
