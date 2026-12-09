import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { STORY_CLIP_URL_RENEW_MS, STORY_CLIP_URL_TTL_SECONDS, temporaryStoryVideoStorage } from "./storage";

type SceneVideo = { scene_number: number; storage_path: string };
type Link = { url: string; issuedAt: number };

export function useStoryClipUrls(ownerId: string | undefined, clips: Record<number, SceneVideo>) {
  const [links, setLinks] = useState<Record<string, Link>>({});

  useEffect(() => {
    const client = getSupabase();
    if (!client || !ownerId || !Object.keys(clips).length) return;
    const storage = temporaryStoryVideoStorage(client.storage.from("mv-story-clips"), ownerId);
    const cache: Record<string, Link> = {};
    let disposed = false;
    let pending = false;

    async function renew() {
      if (disposed || pending || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const changes = await Promise.all(Object.values(clips).map(async ({ storage_path: path }) => {
          const issuedAt = Date.now();
          if (cache[path] && issuedAt - cache[path].issuedAt < STORY_CLIP_URL_RENEW_MS) return;
          const url = await storage.preview(path).catch(() => null);
          if (url) {
            cache[path] = { url, issuedAt };
            return true;
          }
          if (cache[path] && Date.now() - cache[path].issuedAt >= STORY_CLIP_URL_TTL_SECONDS * 1000) {
            delete cache[path];
            return true;
          }
        }));
        if (!disposed && changes.some(Boolean)) setLinks({ ...cache });
      } finally {
        pending = false;
      }
    }

    void renew();
    const timer = window.setInterval(() => void renew(), 30_000);
    document.addEventListener("visibilitychange", renew);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", renew);
    };
  }, [ownerId, clips]);

  return Object.fromEntries(Object.values(clips).flatMap(({ scene_number, storage_path }) => {
    const link = links[storage_path];
    return ownerId && storage_path.startsWith(ownerId + "/") && link ? [[scene_number, link.url]] : [];
  })) as Record<number, string>;
}
