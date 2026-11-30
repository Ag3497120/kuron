// The factory hands its authors the same guide the design model gets, plus the command that checks a file.
import { fileURLToPath } from "node:url";
import { familyGuide } from "../../lib/modules/guide.js";

const kuron = fileURLToPath(new URL("../../bin/kuron.js", import.meta.url));
export const guide = ({ limits, recipes = false } = {}) => familyGuide({ limits, recipes, check: "node " + kuron + " modules check families.json --packet packet.json" });
