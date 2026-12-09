import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

import { sanitizeTrim, type ClipTrim } from "./trim";

import { readTimeline, type Timeline } from "./timeline";

type Montage = { order: number[]; excludedPaths: string[]; trims: Record<string, ClipTrim>; timeline?: Timeline };
type History = { past: Montage[]; current: Montage; future: Montage[] };
type SaveStatus = "loading" | "load-error" | "saved" | "saving" | "save-error";

const emptyMontage: Montage = { order: [], excludedPaths: [], trims: {} };
const writes = new Map<string, Promise<void>>();

function parseMontage(value: Partial<Montage> | null): Montage {
  const trims = Object.entries(value?.trims ?? {}).flatMap(([path, input]) => {
    const trim = sanitizeTrim(input);
    return trim ? [[path, trim] as const] : [];
  });
  return {
    trims: Object.fromEntries(trims),
    timeline: readTimeline(value?.timeline),
    order: Array.isArray(value?.order) ? [...new Set(value.order.filter(n => Number.isInteger(n) && n > 0))] : [],
    excludedPaths: Array.isArray(value?.excludedPaths) ? value.excludedPaths.filter(path => typeof path === "string") : [],
  };
}

export function useMontage(ownerId: string, projectId: string) {
  const [history, setHistory] = useState<History>({ past: [], current: emptyMontage, future: [] });
  const [status, setStatus] = useState<SaveStatus>("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const request = useRef(0);
  const key = ownerId + "/" + projectId;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await writes.get(key)?.catch(() => undefined);
        const client = getSupabase();
        if (!client) throw new Error("Supabase indisponível");
        const { data, error } = await client.from("mv_story_video_edits")
          .select("edit").eq("project_id", projectId).eq("user_id", ownerId).maybeSingle();
        if (error) throw error;
        if (active) {
          setHistory({ past: [], current: parseMontage(data?.edit ?? null), future: [] });
          setStatus("saved");
        }
      } catch {
        if (active) setStatus("load-error");
      }
    }
    void load();
    return () => { active = false; };
  }, [key, ownerId, projectId, loadAttempt]);

  function save(montage: Montage) {
    const version = ++request.current;
    setStatus("saving");
    const previous = writes.get(key);
    const pending = (async () => {
      await previous?.catch(() => undefined);
      const client = getSupabase();
      if (!client) throw new Error("Supabase indisponível");
      const { error } = await client.from("mv_story_video_edits")
        .upsert({ project_id: projectId, user_id: ownerId, edit: montage });
      if (error) throw error;
    })();
    writes.set(key, pending);
    function finish(result: SaveStatus) {
      if (writes.get(key) === pending) writes.delete(key);
      if (request.current === version) setStatus(result);
    }
    void pending.then(() => finish("saved"), () => finish("save-error"));
  }

  function apply(next: History) {
    setHistory(next);
    save(next.current);
  }

  return {
    ...history.current,
    status,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    edit(current: Montage) {
      apply({ past: [...history.past.slice(-49), history.current], current: { ...history.current, ...current }, future: [] });
    },
    editTimeline(timeline: Timeline) {
      apply({ past: [...history.past.slice(-49), history.current], current: { ...history.current, timeline }, future: [] });
    },
    undo() {
      const current = history.past.at(-1);
      if (current) apply({ past: history.past.slice(0, -1), current, future: [history.current, ...history.future] });
    },
    redo() {
      const [current, ...future] = history.future;
      if (current) apply({ past: [...history.past, history.current], current, future });
    },
    retry() {
      if (status === "load-error") {
        setStatus("loading");
        setLoadAttempt(attempt => attempt + 1);
      } else {
        save(history.current);
      }
    },
  };
}
