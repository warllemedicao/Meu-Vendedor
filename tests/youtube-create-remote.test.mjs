import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../src/components/stories/StoriesStudio.tsx", import.meta.url), "utf8");
const bridge = readFileSync(new URL("../supabase/functions/youtube-create-remote/index.ts", import.meta.url), "utf8");

test("Histórias oferece dois botões para YouTube remoto", () => {
  assert.match(ui, /Iniciar interface/);
  assert.match(ui, /Gerar vídeo/);
  assert.match(ui, /requestYouTubeRemote\("start"/);
  assert.match(ui, /requestYouTubeRemote\("generate"/);
});
test("Gerar vídeo continua bloqueado até validação verdadeira do backend", () => {
  assert.match(ui, /!youtubeRemoteReady \|\| !youtubeRemoteSession/);
  assert.match(ui, /data\?\.ready === true/);
  assert.match(bridge, /youtube_create_not_ready/);
  assert.match(bridge, /ready: false/);
});
test("GitHub Actions não recebe imagens e prompts em inputs", () => {
  assert.match(bridge, /JSON\.stringify\(\{ ref: "main" \}\)/);
  assert.match(bridge, /YT_CREATE_GITHUB_DISPATCH_TOKEN/);
  assert.doesNotMatch(bridge, /JSON\.stringify\(\{ ref: "main",.*prompt/);
});
