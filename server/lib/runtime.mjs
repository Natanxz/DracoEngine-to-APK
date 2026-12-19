// One service per server process, built from the environment on first use.
// (On serverless hosts each warm function instance keeps its own copy.)

import { loadConfig } from "./config.mjs";
import { createService } from "./service.mjs";

let shared = null;

export function getService() {
  if (!shared) {
    const config = loadConfig(process.env);
    if (!config.enabled) console.warn("[converter] build service disabled: " + config.problems.join("; "));
    shared = createService(config);
  }
  return shared;
}
