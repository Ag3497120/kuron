// The world a kuron system lives in (lib/world-core.js), kept in a file: read when it is opened, written a moment after
// each change.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { WorldCore, emptyWorld, keepTrack } from "./world-core.js";

// file → the write that is still to come. A file opened again in that moment is written first, or the change would be
// missing from what is read, and lost with the next one.
const unsaved = new Map();
export class World extends WorldCore {
  constructor(file = null, data = null) {
    unsaved.get(file)?.();
    super(data ? data : file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
    this.file = file; this.saveTimer = null;
    const write = () => { clearTimeout(this.saveTimer); unsaved.delete(file); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(this.data, null, 1)) };
    if (file) this.persist = () => {
      clearTimeout(this.saveTimer);
      unsaved.set(file, write);
      this.saveTimer = setTimeout(write, 200);
    };
  }
  copy() { return new World(null, this.data) }
}
export { WorldCore, emptyWorld, keepTrack };
