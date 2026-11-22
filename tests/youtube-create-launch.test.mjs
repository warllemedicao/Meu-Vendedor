import test from "node:test";
import assert from "node:assert/strict";
import { youtubeCreateLaunch, YOUTUBE_CREATE_ANDROID_PACKAGE } from "../src/lib/stories/youtube-create-launch.ts";
test("Android usa intent com pacote e fallback", () => {
 const x=youtubeCreateLaunch("Android 14 Chrome");
 assert.equal(x.kind,"android"); assert.ok(x.href.includes("package="+YOUTUBE_CREATE_ANDROID_PACKAGE));
 assert.ok(!x.href.includes("S.browser_fallback_url=")); assert.ok(x.href.endsWith(";end"));
});
test("iOS aponta para App Store",()=>assert.equal(youtubeCreateLaunch("iPhone").href,"https://apps.apple.com/app/id6476327393"));
test("Desktop aponta para loja",()=>assert.match(youtubeCreateLaunch("Windows").href,/^https:\/\/play.google.com/));
