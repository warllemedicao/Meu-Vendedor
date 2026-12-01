import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../src/components/stories/StoriesStudio.tsx", import.meta.url), "utf8");
const bridge = readFileSync(new URL("../supabase/functions/youtube-create-remote/index.ts", import.meta.url), "utf8");

test("Histórias envia a geração YouTube Create pela cena, sem controles antigos do emulador", () => {
  assert.ok(ui.includes("<YouTubeCreateScenePanel"));
  assert.ok(ui.includes("imagePaths={s.characters.map"));
  assert.ok(ui.includes("prompt={scenePromptText}"));
  assert.ok(!ui.includes('onClick={() => void requestYouTubeRemote("start"'));
  assert.ok(!ui.includes('onClick={() => void requestYouTubeRemote("status"'));
  assert.ok(bridge.includes("youtube_create_not_ready"));
});

test("Somente o novo Android-Create-Lab recebe dispatch limitado a 30 minutos", () => {
  assert.ok(bridge.includes("warllemleitorvoz/Android-Create-Lab"));
  assert.ok(bridge.includes("android-interactive-playstore.yml"));
  assert.ok(bridge.includes('JSON.stringify({ ref: "main", inputs: { session_minutes: "30" } })'));
  assert.ok(bridge.includes("YT_CREATE_GITHUB_DISPATCH_TOKEN"));
  assert.ok(bridge.includes('status: "android_session_active"'));
  assert.ok(!bridge.includes("warllemedicao/Android-Create-Lab"));
  assert.ok(!bridge.includes('JSON.stringify({ ref: "main", prompt'));
});

test("Controle de custo e segurança não disponibiliza credenciais do Android", () => {
  assert.ok(bridge.includes('action === "status"'));
  assert.ok(bridge.includes("github_status_failed"));
  assert.ok(bridge.includes("ready: false"));
  assert.ok(!ui.includes('>Consultar sessão</button>'));
  assert.ok(!ui.includes('>Abrir Android</a>'));
  assert.ok(!bridge.includes("LAB_TOKEN="));
});
