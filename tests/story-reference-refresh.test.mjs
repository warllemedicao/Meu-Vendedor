import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const ui=readFileSync(new URL("../src/components/stories/StoriesStudio.tsx",import.meta.url),"utf8");
test("scene image refresh renews project references as well as library",()=>{
assert.match(ui,/referencePathsKey = JSON.stringify/);
assert.match(ui,/Promise.all\(\[loadCharacterLibrary\(\),refreshReferenceImages\(\)\]\)/);
assert.match(ui,/setCharacterImageUrls\(prev=>\(\{\.\.\.prev,\[path\]:url\}\)\)/);
assert.match(ui,/void refreshCharacterImages\(\)/);
});
test("reference images renew before expiry and recover with bounded error retries",()=>{
assert.match(ui,/createSignedUrl\(path,600\)/);
assert.match(ui,/setInterval\(renew,480000\)/);
assert.match(ui,/visibilitychange/);
assert.match(ui,/referenceRefreshInFlight.current.get\(path\)/);
assert.match(ui,/referenceRefreshAttempts.current.get\(path\)\|\|0\)<30000/);
assert.match(ui,/if\(path\)recoverReferenceImage\(path\)/);
assert.match(ui,/if\(imagePath\)recoverReferenceImage\(imagePath\)/);
});
