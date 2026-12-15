// The DrawTools members the scene API removed (CHANGELOG 0.2.0). They are not
// in the `DrawTools` type; the recorder answers them so an old compiled figure
// fails with what to use instead, not with `d.cache is not a function`.
import { RemovedCallError, REPLACEMENTS } from "../errors.js";

// MIGRATION-HINT
function removed(call: keyof typeof REPLACEMENTS): never {
  throw new RemovedCallError({ call, replacement: REPLACEMENTS[call] });
}

/** The removed members, each throwing `RemovedCallError`. */
// MIGRATION-HINT
export class RemovedCalls {
  // MIGRATION-HINT
  picture(): never {
    return removed("d.picture");
  }
  // MIGRATION-HINT
  place(): never {
    return removed("d.place");
  }
  // MIGRATION-HINT
  get ctx(): never {
    return removed("d.ctx");
  }
  // MIGRATION-HINT
  cache(): never {
    return removed("d.cache");
  }
  // MIGRATION-HINT
  sprite(): never {
    return removed("d.sprite");
  }
  // MIGRATION-HINT
  paperTexture(): never {
    return removed("d.paperTexture");
  }
}
