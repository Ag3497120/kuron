// The world a kuron system lives in (lib/world-core.js), kept in a file: read when it is opened, written a moment after
// each change.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { WorldCore, emptyWorld } from "./world-core.js";

export class World extends WorldCore {
  constructor(file = null, data = null) {
    super(data ? data : file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
    this.file = file; this.saveTimer = null;
    if (file) this.persist = () => {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => { mkdirSync(dirname(this.file), { recursive: true }); writeFileSync(this.file, JSON.stringify(this.data, null, 1)) }, 200);
    };
  }
  copy() { return new World(null, this.data) }
}
export { WorldCore, emptyWorld };
