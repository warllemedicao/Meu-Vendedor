// Abre o app YouTube Create. O usuário ainda anexa imagens e inicia a geração no app.
export const YOUTUBE_CREATE_ANDROID_PACKAGE = "com.google.android.apps.youtube.producer";
export const YOUTUBE_CREATE_PLAY_URL = "https://play.google.com/store/apps/details?id=" + YOUTUBE_CREATE_ANDROID_PACKAGE;
export const YOUTUBE_CREATE_IOS_URL = "https://apps.apple.com/app/id6476327393";
export type YouTubeCreateLaunch = { kind: "android" | "ios" | "desktop"; href: string; label: string };
export function youtubeCreateLaunch(userAgent: string): YouTubeCreateLaunch {
  const ua = userAgent || "";
  if (/android/i.test(ua)) return { kind: "android", label: "Abrir YouTube Create",
    href: "intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=" + YOUTUBE_CREATE_ANDROID_PACKAGE + ";S.browser_fallback_url=" + encodeURIComponent(YOUTUBE_CREATE_PLAY_URL) + ";end" };
  if (/iphone|ipad|ipod/i.test(ua)) return { kind: "ios", label: "Abrir/instalar YouTube Create", href: YOUTUBE_CREATE_IOS_URL };
  return { kind: "desktop", label: "Ver YouTube Create na loja", href: YOUTUBE_CREATE_PLAY_URL };
}
