"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { planYoutubeSlots, validYoutubeCount, YOUTUBE_BLOCK_SIZE } from "../../../supabase/functions/story-studio/youtube_create/yt_dinamico.ts";
import { CharacterProfileEditor } from "./CharacterProfileEditor";
import { normalizeCharacterProfile, profileVoice, type CharacterProfile } from "../../../supabase/functions/story-studio/shared/character-profile";
import { flowSpeechBudget } from "../../../supabase/functions/story-studio/google_flow/flow_regras";
import { auditFlowMaterial, orderedFlowCast } from "../../../supabase/functions/story-studio/google_flow/flow_auditor";
import { useAuth } from "@/components/auth/AuthProvider";
import { HistoryFlowChromeFrame } from "@/components/auth/HistoryFlowChromeFrame";
import { getSupabase } from "@/lib/supabase/client";
import { youtubeCreateLaunch } from "@/lib/stories/youtube-create-launch";
import { YouTubeCreateScenePanel } from "@/components/stories/YouTubeCreateScenePanel";
import { prepareFlowReferenceImages, flowCharacterMapping, flowEstimatedPercent, flowErrorMessage, FLOW_JOB_ACTIVE, type FlowSceneJob, type FlowReference } from "@/lib/stories/flow-video";
import { useStoryClipUrls } from "@/lib/stories/video_editor/use-clip-urls";
import { StoryVideoEditor } from "@/components/stories/StoryVideoEditor";
import { STORY_STAGES, PLATFORM_GUIDES, makeEmptyStoryScenes, makeLocalPromptDrafts, makeLocalYouTubeClipDrafts, storyReferenceFileName, makeStoryFlowAgentInstructions, countStoryPromptCharacters, countStoryWords, parseStoryDialogueDraft, replaceStoryCharacterGlobally, STORY_CHARACTER_STYLES, type StoryCharacterStyle, type StoryStage } from "@/lib/stories/workflow";

type Genre = "geral" | "comedia" | "suspense" | "educativo" | "aventura" | "drama";
type Platform = "youtube-create" | "google-flow" | "dreamina";
type Topic = { id: string; user_id: string; subject: string; title: string; synopsis: string; genre: string; character_style: StoryCharacterStyle; saved: boolean };
type TopicDraft = Pick<Topic, "subject" | "title" | "synopsis" | "genre" | "character_style"> & { localId: string };
type Character = { name: string; role: string; visual: string; voice: string; profile?: CharacterProfile; referenceImagePath?: string; referenceImagePrompt?: string };
type Dialogue = { speaker: string; text: string };
type Scene = { number: number; durationSeconds: 10; title: string; setting: string; action: string; characters: string[]; dialogue: Dialogue[]; transition: string };
type Project = { id: string; user_id: string; title: string; status: string; genre?: string; topic_id?: string | null; character_style: StoryCharacterStyle; characters: Character[]; scenes: Scene[]; narrative_plan?: NarrativePlan | null; director_verified_snapshot?: { scenes: Scene[]; characters: Character[] } | null };
type StorySourceMode = "theme" | "description" | "import";
type NarrativePlan = { youtubeDynamic?: boolean; literaryTargetScenes?: number; youtubeCoverage?: {dialogueTotal:number;dialogueCovered:number;actionTotal:number;actionAssigned:number;complete:boolean}; flowDurationSeconds?: number; sceneWarnings?: Record<string,string[]>; missingCharacters?: string[]; productionPlatform?: Platform; sourceMode?: StorySourceMode; source?: string; literaryStory?: string; conflict: string; cause: string; objective: string; setting: string; resolution: string; beats: string[]; continuityRules: string[] };
type DirectorReview = { approved: boolean; scenes: Scene[]; issues: { scene: number; severity: string; description: string }[] };
function storyDirectorSignature(scenes: Scene[], characters: Character[]): string {
  // Compare content rather than JSONB key order, which Postgres normalizes.
  return JSON.stringify({
    characters: characters.map(ch => [ch.name, ch.role, ch.visual, ch.voice,
      ch.referenceImagePath || "", ch.referenceImagePrompt || "", normalizeCharacterProfile(ch.profile)]),
    scenes: scenes.map(scene => [scene.number, scene.durationSeconds, scene.title,
      scene.setting, scene.action, scene.characters,
      scene.dialogue.map(d => [d.speaker, d.text]), scene.transition]),
  });
}
type Prompt = { scene: number; text: string; platform: Platform };
type StoryClip = { scene_number: number; storage_path: string; approved: boolean };
type LibraryCharacter = { profile?: CharacterProfile; id: string; user_id: string; name: string; description: string; voice: string; image_prompt: string; storage_path: string };

const genres: { value: Genre; label: string }[] = [
  { value: "geral", label: "Todos os gêneros" }, { value: "comedia", label: "Comédia" },
  { value: "suspense", label: "Suspense" }, { value: "educativo", label: "Educativo" },
  { value: "aventura", label: "Aventura" }, { value: "drama", label: "Drama" },
];
const platformOptions: { value: Platform; label: string; maximum: number | null }[] = [
  { value: "youtube-create", label: "YouTube Create", maximum: 900 },
  { value: "google-flow", label: "Google Flow", maximum: 1600 },
  { value: "dreamina", label: "Dreamina", maximum: 1200 },
];
const starterCharacterPresets = [
  { name: "Limão Eletricista", prompt: "Personagem original de limão verde-claro antropomórfico, óculos redondos pretos, capacete branco, camisa verde-clara, calça azul e botas de segurança. Animação 3D estilizada, corpo inteiro, mesma roupa e traços em todas as cenas." },
  { name: "Maçã Mecânica", prompt: "Personagem original de maçã vermelha antropomórfica, sobrancelhas expressivas, capacete branco, macacão industrial azul com faixas refletivas e botas pretas. Animação 3D estilizada, corpo inteiro, identidade consistente." },
  { name: "Banana Aventureira", prompt: "Personagem original de banana amarela antropomórfica, óculos pequenos escuros e colete jeans azul, expressão confiante e divertida. Animação 3D estilizada, corpo inteiro, roupas e cores consistentes." },
  { name: "Beterraba Inventora", prompt: "Personagem original de beterraba vermelha antropomórfica, faixa branca na cabeça, uniforme de trabalho cinza e luvas azuis, expressão curiosa. Animação 3D estilizada, corpo inteiro, identidade visual fixa." },
] as const;
const button = "rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold disabled:opacity-40";
const field = "w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm";
const panel = "rounded-2xl border border-border bg-surface p-4 space-y-4";
const plainError = (error: unknown): string => error instanceof Error ? error.message : "Não foi possível concluir a operação.";
const modelCooldowns = new Map<"topics" | "script", number>();
function generationScope(action: string): "topics" | "script" | null {
  if (action === "topics") return "topics";
  if (action === "literary_story" || action === "adapt_story" || action === "script_block" || action === "director_plan" || action === "director_review" || action === "prompts" || action === "prompt_scene") return "script";
  return null;
}


async function invokeStory(action: string, payload: Record<string, unknown>) {
  const scope = generationScope(action);
  if (scope) {
    const remaining = (modelCooldowns.get(scope) || 0) - Date.now();
    if (remaining > 0) throw new Error("Gemini" + " apresentou instabilidade nesta ferramenta. Aguarde " +
      Math.ceil(remaining / 1000) + " segundos antes de uma nova solicitação; a tentativa não foi enviada.");
  }
  const client = getSupabase();
  if (!client) throw new Error("O Supabase não está configurado neste navegador.");
  const { data: { session } } = await client.auth.getSession();
  if (!session) throw new Error("Faça login em Conta e conexões antes de continuar.");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const res = await fetch(url + "/functions/v1/story-studio", {
    method: "POST",
    headers: { Authorization: "Bearer " + session.access_token, apikey: key || "", "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = typeof data === "object" && data && "error" in data ? String(data.error) : String(res.status);
    if (scope && (code === "gemini_service_unavailable" || code === "gemini_timeout" || code === "gemini_service_unavailable" || code === "gemini_timeout")) {
      modelCooldowns.set(scope, Date.now() + (code.endsWith("_timeout") ? 120_000 : 90_000));
    }
    if (code === "gemini_not_configured") throw new Error("Cadastre HIST_ROTEIRO_GEMINI_API_KEY para roteiros e HIST_TEMA_GEMINI_API_KEY para temas no Supabase.");
    if (code === "gemini_invalid_key") throw new Error("A chave Gemini foi rejeitada. Confira a chave exclusiva da função no Supabase.");
    if (code === "gemini_quota_exceeded") throw new Error("Cota gratuita do Gemini atingida. Blocos anteriores permanecem salvos; confira os limites no Google AI Studio.");
    if (code === "gemini_billing_required") throw new Error("O Gemini exigiu cobrança. Nenhuma repetição foi feita.");
    if (code === "gemini_service_unavailable" || code === "gemini_timeout" || code === "gemini_network_error")
      throw new Error("Gemini indisponível. Blocos anteriores continuam salvos; não repita sem verificar os registros.");
    if (code === "gemini_output_truncated") throw new Error("Gemini atingiu o limite de saída antes de concluir o bloco. As cenas anteriores permanecem salvas.");
    if (code === "gemini_invalid_json") throw new Error("Gemini retornou JSON inválido. O bloco não foi salvo; confira o diagnóstico.");
    if (code === "story_providers_exhausted") throw new Error("Provedores de roteiro indisponíveis ou sem cota (Groq e OpenRouter). Blocos anteriores permanecem salvos; confira as cotas antes de continuar.");
    if (code === "story_provider_request_failed" || code === "story_provider_invalid_response" || code === "story_provider_output_truncated") throw new Error("A IA não concluiu uma resposta válida. Nenhuma repetição automática foi feita; o trabalho anterior está salvo.");
    if (code === "character_visual_unverified") throw new Error("A ficha visual de um personagem ainda não foi validada. Reanalise a imagem antes de gerar o roteiro.");
    if (code === "prompt_dialogue_mismatch") throw new Error("A IA alterou ou omitiu uma fala aprovada. O prompt não foi salvo; revise a cena ou use o gerador local sem IA.");
    if (code === "scene_incomplete" || code === "scene_dialogue_too_long") throw new Error("Não foi possível ajustar todas as cenas. Sua história original está salva; continue o roteiro para retomar.");
    if (code === "director_review_failed") throw new Error("Não foi possível concluir a revisão. O trabalho salvo pode ser retomado.");
    if (code === "image_paid_api_not_authorized") throw new Error("Geração de imagem bloqueada: a API do Nano Banana pode cobrar. É necessária autorização explícita da geração paga no backend.");
    if (code === "image_api_not_configured") throw new Error("A chave exclusiva do Nano Banana ainda não foi configurada no Supabase. Use o envio manual por enquanto.");
    if (code === "image_generation_failed") throw new Error("Nano Banana não retornou uma imagem válida; não repita sem consultar a cota.");
    if (code === "gemini_quota_exceeded") {
      throw new Error("O limite de requisições da API Gemini foi atingido. Verifique as cotas no Google AI Studio antes de tentar novamente.");
    }
    throw new Error("Serviço de Histórias: " + code);
  }
  if (scope) modelCooldowns.delete(scope);
  return data;
}
export function StoriesStudio() {
  const { user } = useAuth();
  const [stage, setStage] = useState<StoryStage>("temas");
  const [subject, setSubject] = useState("");
  const [genre, setGenre] = useState<Genre>("geral");
  const [characterStyle, setCharacterStyle] = useState<Exclude<StoryCharacterStyle, "nao_definido"> | null>(null);
  const [requested, setRequested] = useState(5);
  const [sceneCount, setSceneCount] = useState<6 | 8 | 12>(8);
  const [storyMode, setStoryMode] = useState<StorySourceMode>("theme");
  const [flowDurationSeconds,setFlowDurationSeconds] = useState<number | undefined>();
  const [productionPlatform,setProductionPlatform]=useState<Platform | null>(null);
  const flowTiming = productionPlatform === "google-flow" && flowDurationSeconds ? {flowDurationSeconds} : {};
  const [storyTitle, setStoryTitle] = useState("");
  const [storySource, setStorySource] = useState("");
  const [query, setQuery] = useState("");
  const [onlySaved, setOnlySaved] = useState(false);
  const [subjectFilter, setSubjectFilter] = useState("");
  const [genreFilter, setGenreFilter] = useState<Genre>("geral");
  const [characterStyleFilter, setCharacterStyleFilter] = useState<StoryCharacterStyle | "todos">("todos");
  const [draftTopics, setDraftTopics] = useState<TopicDraft[]>([]);
  const [savingTopic, setSavingTopic] = useState<string | null>(null);
  const [publishDescription, setPublishDescription] = useState("");
  const [topics, setTopics] = useState<Topic[]>([]);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [newScriptTopicId, setNewScriptTopicId] = useState("");
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [deletingProjects, setDeletingProjects] = useState(false);
  const [pendingProjectDeletion, setPendingProjectDeletion] = useState<string[]>([]);
  const [projectDeletionNotice, setProjectDeletionNotice] = useState("");
  const [projectDeletionError, setProjectDeletionError] = useState("");
  const [deletingTopics, setDeletingTopics] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeTopic, setActiveTopic] = useState<Topic | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [platform, setPlatform] = useState<Platform>("youtube-create");
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [storyClips, setStoryClips] = useState<Record<number, StoryClip>>({});
  const storyClipUrls = useStoryClipUrls(user?.id, storyClips);
  const [videoEditorOpen, setVideoEditorOpen] = useState(false);
  const [flowReady, setFlowReady] = useState(false);
  const [flowOpening, setFlowOpening] = useState(false);
  const [flowSubmitting, setFlowSubmitting] = useState(false);
  const [flowJob, setFlowJob] = useState<FlowSceneJob | null>(null);
  const [flowStatusError, setFlowStatusError] = useState("");
  const [flowDebugOpen, setFlowDebugOpen] = useState(false);
  const [flowViewerUrl, setFlowViewerUrl] = useState("");
  const [flowViewerBusy, setFlowViewerBusy] = useState(false);
  const [flowDebugError, setFlowDebugError] = useState("");
  const [flowDebugLog, setFlowDebugLog] = useState<string[]>([]);
  const flowStartedThisVisitRef = useRef(false);
  const flowLastReportedStatusRef = useRef("");
  const addFlowLog = useCallback((event: string) => {
    const at = new Date().toLocaleTimeString("pt-BR", { hour12: false });
    setFlowDebugLog(previous => [...previous.slice(-79), at + " · " + event]);
  }, []);
  const [flowClosing, setFlowClosing] = useState(false);
  const flowDismissedJobIdRef = useRef<string | null>(null);
  const [viewingFlowScene, setViewingFlowScene] = useState<number | null>(null);
  const flowSaveRef = useRef<string | null>(null);
  const flowSubmitRef = useRef(false);
  const flowCurrentProjectRef = useRef<string | null>(null);
  const flowRefreshRef = useRef<(id: string) => Promise<void>>(async () => {});
  const clipSavedRef = useRef<(id: string, sceneNumber: number) => Promise<void>>(async () => {});
  const visibleSceneRef = useRef(1);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sceneProgress, setSceneProgress] = useState("");
  const [characterLibrary, setCharacterLibrary] = useState<LibraryCharacter[]>([]);
  const [selectedCastIds, setSelectedCastIds] = useState<string[]>([]);
  const [castUploadQueue, setCastUploadQueue] = useState<{id: string; file: File; name: string}[]>([]);
  const [libraryImageUrls, setLibraryImageUrls] = useState<Record<string,string>>({});
  const [characterImageUrls, setCharacterImageUrls] = useState<Record<string,string>>({});
  const [imageNames, setImageNames] = useState<Record<number,string>>({});
  const [characterNameDrafts, setCharacterNameDrafts] = useState<Record<string,string>>({});
  const [editingLibraryId, setEditingLibraryId] = useState<string | null>(null);
  const [imagePrompts, setImagePrompts] = useState<Record<number,string>>({});
  const [imageConfigured, setImageConfigured] = useState(false);
  const [editingCharacterIndex, setEditingCharacterIndex] = useState<number | null>(null);
  const [addingCharacterImageIndex, setAddingCharacterImageIndex] = useState<number | null>(null);
  const [selectedPlatformByScene, setSelectedPlatformByScene] = useState<Record<number,Platform>>({});
  const [youtubeVoiceoverByScene, setYoutubeVoiceoverByScene] = useState<Record<number,boolean>>({});
  const [scenePromptDrafts, setScenePromptDrafts] = useState<Record<string,string>>({});
  const [sceneDialogueDrafts, setSceneDialogueDrafts] = useState<Record<string,string>>({});
  const [sceneCharacterDrafts, setSceneCharacterDrafts] = useState<Record<string,string>>({});
  const [globalCharacterBefore, setGlobalCharacterBefore] = useState("");
  const [globalCharacterAfter, setGlobalCharacterAfter] = useState("");
  const [expandedScene, setExpandedScene] = useState(1);
  const [sceneWorkbenchStep, setSceneWorkbenchStep] = useState<"roteiro"|"personagens"|"prompt">("roteiro");
  const [copiedScenePrompt, setCopiedScenePrompt] = useState<string | null>(null);
  const [youtubeReadyScene, setYoutubeReadyScene] = useState<number | null>(null);
  // Remote YouTube Create: never infer readiness from an Android boot alone.
  const [youtubeRemoteStarting, setYoutubeRemoteStarting] = useState(false);
  const [youtubeRemoteSubmitting, setYoutubeRemoteSubmitting] = useState(false);
  const [youtubeRemoteReady, setYoutubeRemoteReady] = useState(false);
  const [youtubeRemoteStatus, setYoutubeRemoteStatus] = useState("");
  const [youtubeRemoteSession, setYoutubeRemoteSession] = useState<string | null>(null);
  const [youtubeRemoteRunUrl, setYoutubeRemoteRunUrl] = useState<string | null>(null);
  const [youtubeRemoteWorkflowUrl, setYoutubeRemoteWorkflowUrl] = useState<string | null>(null);

  const stopSceneQueue = useRef(false);
  const startingScriptRef = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const loadTopics = useCallback(async () => {
    if (!user) { setTopics([]); return; }
    const client = getSupabase();
    if (!client) return;
    const { data, error: dbError } = await client.from("mv_story_topics").select("*")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(1500);
    if (dbError) { setError("Não foi possível carregar os temas. Verifique a migração do Histórias."); return; }
    setTopics((data || []) as Topic[]);
  }, [user]);
  const loadProjects = useCallback(async () => {
    if (!user) { setProjects([]); return; }
    const client = getSupabase(); if (!client) return;
    const { data } = await client.from("mv_story_projects").select("id,user_id,topic_id,genre,character_style,title,status,characters,scenes,narrative_plan,director_verified_snapshot")
      .eq("user_id", user.id).order("updated_at", { ascending: false }).limit(100);
    setProjects((data || []) as Project[]);
  }, [user]);

  const loadCharacterLibrary = useCallback(async () => {
    if (!user) { setCharacterLibrary([]); setLibraryImageUrls({}); return; }
    const client = getSupabase(); if (!client) return;
    const { data, error: dbError } = await client.from("mv_story_characters").select("*")
      .eq("user_id", user.id).order("updated_at", { ascending: false }).limit(100);
    if (dbError) { setError("Não foi possível carregar a biblioteca de personagens."); return; }
    const entries = (data || []) as LibraryCharacter[];
    setCharacterLibrary(entries);
    const signed = await Promise.all(entries.map(async entry => {
      const { data: signedImage } = await client.storage.from("mv-story-images")
        .createSignedUrl(entry.storage_path, 600);
      return [entry.storage_path, signedImage?.signedUrl || ""] as const;
    }));
    setLibraryImageUrls(Object.fromEntries(signed.filter(([,url])=>url)));
  }, [user]);
  useEffect(() => { void Promise.resolve().then(() => Promise.all([loadTopics(), loadProjects(), loadCharacterLibrary()])); }, [loadTopics, loadProjects, loadCharacterLibrary]);
  useEffect(() => {
    if (!user) return;
    void invokeStory("image_config", {}).then(result => {
      const config = result as { configured?: boolean };
      setImageConfigured(Boolean(config.configured));
    }).catch(() => setImageConfigured(false));
  }, [user]);
  // Renew the actual project references, including paths not present in the library.
  const referencePathsKey = JSON.stringify([...new Set((project?.characters || []).map(ch=>ch.referenceImagePath).filter((p): p is string=>Boolean(p)))].sort());
  const referenceRefreshInFlight = useRef(new Map<string,Promise<void>>());
  const referenceRefreshAttempts = useRef(new Map<string,number>());
  const refreshReferenceImages = useCallback(async (onlyPath?: string) => {
    const client = getSupabase(); if (!client || !user) return;
    const paths: string[] = onlyPath ? [onlyPath] : JSON.parse(referencePathsKey);
    await Promise.all(paths.map(path => {
      const existing = referenceRefreshInFlight.current.get(path);
      if (existing) return existing;
      const task = (async () => {
        try {
          const {data,error:signError}=await client.storage.from("mv-story-images").createSignedUrl(path,600);
          if (!signError && data?.signedUrl) {
            const url=data.signedUrl;
            setCharacterImageUrls(prev=>({...prev,[path]:url}));
            setLibraryImageUrls(prev=>path in prev?{...prev,[path]:url}:prev);
          } else {
            setCharacterImageUrls(prev=>{const next={...prev};delete next[path];return next;});
          }
        } finally {referenceRefreshInFlight.current.delete(path);}
      })();
      referenceRefreshInFlight.current.set(path,task);
      return task;
    }));
  },[user,referencePathsKey]);
  const recoverReferenceImage = (path: string) => {
    const now=Date.now();
    if(now-(referenceRefreshAttempts.current.get(path)||0)<30000)return;
    referenceRefreshAttempts.current.set(path,now);
    void refreshReferenceImages(path).catch(()=>{});
  };
  useEffect(()=>{
    if(!project?.id || !user)return;
    const renew=()=>{if(document.visibilityState==="visible")void refreshReferenceImages().catch(()=>{});};
    renew();
    const timer=window.setInterval(renew,480000);
    document.addEventListener("visibilitychange",renew);
    return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",renew);};
  },[project?.id,user,refreshReferenceImages]);
  async function refreshCharacterImages(){
    await Promise.all([loadCharacterLibrary(),refreshReferenceImages()]);
  }
  const promptKey = (sceneNumber: number, provider: Platform) => provider + ":" + sceneNumber;
  async function downloadReference(storagePath: string, name: string) {
    const client = getSupabase(); if (!client) return;
    const { data, error: fetchError } = await client.storage.from("mv-story-images").download(storagePath);
    if (fetchError || !data) return setError("Não foi possível baixar a referência privada.");
    const filename = storyReferenceFileName(name, storagePath);
    const url = URL.createObjectURL(data);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename;
    anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  async function persistCharacterImage(characterIndex: number, storagePath: string, prompt: string, libraryName?: string) {
    if (!project || !user) throw new Error("Selecione um projeto antes de associar a imagem.");
    const client = getSupabase(); if (!client) throw new Error("Supabase indisponível.");
    const character = project.characters[characterIndex];
    if (!character) throw new Error("Personagem não encontrado.");
    let visualIdentity:string|undefined;
    try{visualIdentity=await analyzeLibraryVisual({id:"",user_id:user.id,name:libraryName||character.name,description:"",voice:"",image_prompt:"",storage_path:storagePath});}catch(e){console.warn("story_visual_identity_pending",e);}
    const characters = project.characters.map((entry, i) =>
      i === characterIndex ? { ...entry, profile:normalizeCharacterProfile({...entry.profile,visualIdentity}), referenceImagePath: storagePath, referenceImagePrompt: prompt.trim().slice(0,1200) } : entry);
    const name = (libraryName || character.name).trim();
    if (!name || name.length > 100) throw new Error("Informe um nome de até 100 caracteres para a imagem.");
    // New image uploads must not overwrite an existing library record with the same name.
    const { error: libraryError } = await client.from("mv_story_characters").insert({
      user_id: user.id, name, description: character.visual, voice: character.voice,
      image_prompt: prompt.trim().slice(0,1600), storage_path: storagePath, profile:normalizeCharacterProfile({...character.profile,visualIdentity}),
      updated_at: new Date().toISOString(),
    });
    if (libraryError) throw new Error("Não foi possível salvar o nome da imagem. Verifique se outra imagem já utiliza esse nome.");
    const { error: saveError } = await client.from("mv_story_projects")
      .update({ characters, updated_at: new Date().toISOString() })
      .eq("id", project.id).eq("user_id", user.id);
    if (saveError) throw new Error("Imagem salva na biblioteca, mas não foi possível vinculá-la ao roteiro.");
    const { data: imageData } = await client.storage.from("mv-story-images").createSignedUrl(storagePath, 600);
    if (imageData?.signedUrl) setCharacterImageUrls(prev => ({ ...prev, [storagePath]: imageData.signedUrl }));
    setProject({ ...project, characters });
    await loadCharacterLibrary();
    setImageNames(old => { const next = { ...old }; delete next[characterIndex]; return next; });
    setMessage("Imagem associada e salva na biblioteca: " + name);
  }
  async function chooseLibraryImage(characterIndex: number, entry: LibraryCharacter) {
    if (!project || !user || project.status !== "draft") return;
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError("");
    try {
      const characters = project.characters.map((ch, i) => i === characterIndex
        ? { ...ch, referenceImagePath: entry.storage_path, referenceImagePrompt: entry.image_prompt,profile:normalizeCharacterProfile({...ch.profile,visualIdentity:entry.profile?.visualIdentity}) } : ch);
      const { error: saveError } = await client.from("mv_story_projects")
        .update({ characters, updated_at: new Date().toISOString() })
        .eq("id", project.id).eq("user_id", user.id);
      if (saveError) throw new Error("Não foi possível vincular a imagem selecionada.");
      setProject({ ...project, characters });
      if (libraryImageUrls[entry.storage_path])
        setCharacterImageUrls(prev => ({ ...prev, [entry.storage_path]: libraryImageUrls[entry.storage_path] }));
      setMessage("Imagem de " + entry.name + " associada ao personagem " + project.characters[characterIndex].name + ".");
    } catch(e) { setError(plainError(e)); } finally { setBusy(false); }
  }
  async function analyzeLibraryVisual(entry:LibraryCharacter):Promise<string>{
    const client=getSupabase();if(!client||!user)return "";
    const {data,error}=await client.storage.from("mv-story-images").download(entry.storage_path);
    if(error||!data)throw new Error("Imagem indisponível: "+entry.name);
    const result=await recognizeUploadedCharacter(new File([data],entry.name+".jpg",{type:data.type||"image/jpeg"}),entry.name);
    const identity=normalizeCharacterProfile({visualIdentity:result.visualIdentity}).visualIdentity;
    if(!identity)throw new Error("Identidade visual não identificada: "+entry.name);
    return identity;
  }
  async function updateLibraryVisuals(){
    const client=getSupabase();if(!client||!user||busy)return;
    setBusy(true);setError("");let done=0;const failed:string[]=[];
    try{const pending=characterLibrary.filter(e=>!normalizeCharacterProfile(e.profile).visualIdentity);
      for(const entry of pending){try{setSceneProgress("Analisando "+entry.name+" · "+(done+failed.length+1)+"/"+pending.length);
        const visualIdentity=await analyzeLibraryVisual(entry);
        const {data:current,error:readError}=await client.from("mv_story_characters").select("profile,storage_path").eq("id",entry.id).eq("user_id",user.id).single();
        if(readError||!current||current.storage_path!==entry.storage_path)throw new Error("Cadastro alterado");
        if(normalizeCharacterProfile(current.profile).visualIdentity){done++;continue;}
        const {data,error}=await client.from("mv_story_characters").update({profile:{...current.profile,visualIdentity},updated_at:new Date().toISOString()}).eq("id",entry.id).eq("user_id",user.id).eq("storage_path",entry.storage_path).select("id").maybeSingle();
        if(error||!data)throw new Error("Falha ao salvar");done++;
      }catch{failed.push(entry.name);}}
      await loadCharacterLibrary();setMessage(done+" identidades visuais atualizadas."+(failed.length?" Pendentes: "+failed.join(", "):""));
    }finally{setBusy(false);setSceneProgress("");}
  }
  async function saveLibraryProfile(entry: LibraryCharacter, name: string, profile: CharacterProfile) {
    if (!user || busy) return;
    const nextName=name.trim(); if(!nextName||nextName.length>100)return setError("Informe um nome de até 100 caracteres.");
    const client=getSupabase(); if(!client)return;
    setBusy(true);setError("");
    try{
      const {data,error:dbError}=await client.from("mv_story_characters").update({name:nextName,profile:normalizeCharacterProfile(profile),updated_at:new Date().toISOString()}).eq("id",entry.id).eq("user_id",user.id).select("id").maybeSingle();
      if(dbError||!data)throw new Error("Não foi possível salvar o perfil. Confira o nome e tente novamente.");
      await loadCharacterLibrary();setEditingLibraryId(null);setMessage("Perfil salvo: "+nextName);
    }catch(e){setError(plainError(e));}finally{setBusy(false);}
  }
  async function checkImageNameAvailable(name: string) {
    if (!user) throw new Error("Faça login para salvar uma imagem.");
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 100) throw new Error("Informe um nome de até 100 caracteres para a imagem.");
    const client = getSupabase(); if (!client) throw new Error("Supabase indisponível.");
    const { data, error } = await client.from("mv_story_characters")
      .select("id").eq("user_id", user.id).eq("name", trimmed).limit(1).maybeSingle();
    if (error) throw new Error("Não foi possível consultar os nomes salvos. Tente novamente antes de enviar.");
    if (data) throw new Error("Já existe uma imagem com esse nome. Escolha outro nome antes de enviar.");
  }
  async function generateCharacterReference(characterIndex: number) {
    if (!project || !user || busy) return;
    const character = project.characters[characterIndex];
    if (!character || !imageConfigured) return setError("Configure HIST_IMAGEM_GEMINI_API_KEY antes de gerar imagens. O envio manual já está disponível.");
    // Every generated image is a new library entry; no extra name field is required.
    const name = (character.name.slice(0, 87) + " " + crypto.randomUUID().slice(0, 8)).slice(0, 100);
    const prompt = imagePrompts[characterIndex]?.trim() || character.visual;
    if (prompt.length < 15) return setError("Descreva o personagem com pelo menos 15 caracteres.");
    setBusy(true); setError(""); setSceneProgress("Solicitando uma imagem ao Nano Banana...");
    try {
      await checkImageNameAvailable(name);
      const result = await invokeStory("image_character", { name, prompt }) as { data: string; mimeType: string };
      if (!result.data || !["image/png","image/jpeg","image/webp"].includes(result.mimeType))
        throw new Error("O gerador não retornou uma imagem válida.");
      const raw = atob(result.data);
      const imageBuffer = new ArrayBuffer(raw.length);
      const bytes = new Uint8Array(imageBuffer);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const extension = result.mimeType === "image/png" ? "png" : result.mimeType === "image/webp" ? "webp" : "jpg";
      const file = new File([imageBuffer], name + "." + extension, { type: result.mimeType });
      if (file.size > 10 * 1024 * 1024) throw new Error("A imagem excedeu 10 MB.");
      const client = getSupabase(); if (!client) throw new Error("Supabase indisponível.");
      const path = user.id + "/library/" + (project.character_style || "nao_definido") + "/" + crypto.randomUUID() + "." + extension;
      const { error: uploadError } = await client.storage.from("mv-story-images")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw new Error("A imagem foi gerada, mas falhou o armazenamento privado.");
      await persistCharacterImage(characterIndex, path, prompt, name);
    } catch(e) { setError(plainError(e)); }
    finally { setBusy(false); setSceneProgress(""); }
  }
  function invalidDialogueMessage(sceneNumber: number): string | null {
    if (!project) return null;
    const draft = sceneDialogueDrafts[project.id + ":" + sceneNumber];
    if (draft === undefined) return null;
    const invalid = parseStoryDialogueDraft(draft).invalidLines;
    return invalid.length
      ? "Corrija a(s) linha(s) " + invalid.join(", ") + " das falas da cena " + sceneNumber + ". Use Nome: texto antes de continuar."
      : null;
  }
  async function prepareScenePrompt(sceneNumber: number, useGemini: boolean) {
    if (!project || !user || busy) return;
    const dialogueIssue = invalidDialogueMessage(sceneNumber);
    if (dialogueIssue) return setError(dialogueIssue);
    const scene = project.scenes.find(s => s.number === sceneNumber);
    if (!scene?.setting.trim() || !scene.action.trim())
      return setError("Gere ou preencha esta cena antes de preparar o prompt.");
    const provider = selectedPlatformByScene[sceneNumber] || platform;
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError(""); setCopiedScenePrompt(null); setSceneProgress(useGemini ? "Gerando prompt da cena " + sceneNumber : "");
    try {
      const key = promptKey(sceneNumber, provider);
      const { data: existing, error: readError } = await client.from("mv_story_prompts").select("prompt")
        .eq("project_id", project.id).eq("user_id", user.id)
        .eq("scene_number", sceneNumber).eq("platform", provider).maybeSingle();
      if (readError) throw new Error("Falha ao consultar prompt anterior. Nenhum crédito de IA foi utilizado.");
      if (existing?.prompt && useGemini) {
        setScenePromptDrafts(old => ({ ...old, [key]: existing.prompt }));
        setSceneWorkbenchStep("prompt");
        if (!window.confirm("Já existe um prompt salvo nesta cena. Gerar uma nova versão com IA? Isso pode consumir créditos. O anterior continuará salvo até você aprovar e salvar o novo.")) {
          setMessage("Prompt salvo recuperado sem gastar créditos de IA.");
          return;
        }
      }
      const youtubeClips = !useGemini && provider === "youtube-create"
        ? makeLocalYouTubeClipDrafts(project.characters, scene, project.character_style || "nao_definido",
          { youtubeAudio: youtubeVoiceoverByScene[sceneNumber] ? "voiceover" : "dialogue" })
        : null;
      const draft = useGemini
        ? (await invokeStory("prompt_scene", {
          platform: provider, sceneNumber, scene, characterStyle: project.character_style || "nao_definido", characters: project.characters,
          continuity: { previousEnd: project.scenes.find(s=>s.number===sceneNumber-1)?.transition || "", nextStart: project.scenes.find(s=>s.number===sceneNumber+1)?.setting || "" },
        }) as { prompt: Prompt }).prompt?.text
        : youtubeClips ? youtubeClips[0]?.text
        : makeLocalPromptDrafts(provider, project.characters, [scene], project.character_style || "nao_definido")[0]?.text;
      if (!draft) throw new Error("O prompt não foi preparado.");
      const limit = PLATFORM_GUIDES[provider].absoluteChars;
      if (countStoryPromptCharacters(draft) > limit) throw new Error("A resposta excede " + limit +
        " caracteres de " + PLATFORM_GUIDES[provider].name + ". Revise o prompt antes de usar.");
      setScenePromptDrafts(old => ({ ...old, [key]: draft }));
      await autoSaveScenePrompt(sceneNumber, provider, draft);
      setSceneWorkbenchStep("prompt");
      const localNotice = !useGemini ? youtubeClips?.map(c => c.notice).filter(Boolean).join(" ") ||
        makeLocalPromptDrafts(provider, project.characters, [scene], project.character_style || "nao_definido")[0]?.notice : undefined;
      setMessage((useGemini ? "Prompt gerado e salvo automaticamente; revise e copie." : "Prompt criado e salvo automaticamente; revise e copie.") +
        (localNotice ? " " + localNotice : ""));
    } catch(e) { setError(plainError(e)); }
    finally { setBusy(false); setSceneProgress(""); }
  }
  async function autoSaveScenePrompt(sceneNumber: number, provider: Platform, text: string) {
    if (!project || !user || !text.trim()) return;
    if (countStoryPromptCharacters(text) > PLATFORM_GUIDES[provider].absoluteChars) return;
    const client = getSupabase();
    if (!client) return;
    const { error: saveError } = await client.from("mv_story_prompts").upsert({
      user_id: user.id, project_id: project.id, scene_number: sceneNumber,
      platform: provider, prompt: text.trim(),
    }, { onConflict: "project_id,scene_number,platform" });
    if (saveError) setError("Não foi possível salvar automaticamente a última edição do prompt.");
  }
  async function advanceToNextScene(sceneNumber: number) {
    if (!project || !user || busy || sceneNumber >= project.scenes.length) return;
    const next = project.scenes.find(scene => scene.number === sceneNumber + 1);
    if (!next) return setError("A próxima cena não foi encontrada no roteiro.");
    // The script was created before scene-by-scene review. Never trigger Gemini from navigation.
    const provider = selectedPlatformByScene[sceneNumber] || platform;
    const promptText = scenePromptDrafts[promptKey(sceneNumber, provider)]?.trim() || "";
    if (promptText && countStoryPromptCharacters(promptText) <= PLATFORM_GUIDES[provider].absoluteChars) {
      const client = getSupabase();
      if (!client) return;
      setBusy(true); setError("");
      try {
        const { error: promptSaveError } = await client.from("mv_story_prompts").upsert({
          user_id: user.id, project_id: project.id, scene_number: sceneNumber,
          platform: provider, prompt: promptText,
        }, { onConflict: "project_id,scene_number,platform" });
        if (promptSaveError) throw new Error("Não foi possível salvar o prompt antes de abrir a próxima cena.");
        if (project.status === "draft") {
          const { error: saveError } = await client.from("mv_story_projects")
            .update({ scenes: project.scenes, characters: project.characters, updated_at: new Date().toISOString() })
            .eq("id", project.id).eq("user_id", user.id).eq("status", "draft");
          if (saveError) throw new Error("Não foi possível salvar a revisão da cena atual.");
        }
      } catch (e) { setError(plainError(e)); return; }
      finally { setBusy(false); }
    }
    selectWorkbenchScene(next.number);
    setMessage("Cena " + next.number + " aberta para revisão.");
  }
  async function copyScenePrompt(sceneNumber: number, provider: Platform, prompt: string) {
    if (countStoryPromptCharacters(prompt) > PLATFORM_GUIDES[provider].absoluteChars) {
      setError("O prompt excede o limite de " + PLATFORM_GUIDES[provider].absoluteChars +
        " caracteres. Refaça a versão compacta antes de copiar."); return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedScenePrompt(promptKey(sceneNumber, provider));
      setMessage("Prompt da cena " + sceneNumber + " copiado. Use Cena " + (sceneNumber + 1) + " para continuar.");
    } catch { setError("O navegador não conseguiu copiar o prompt. Confira a permissão da área de transferência."); }
  }
  async function prepareYouTubeCreate(sceneNumber: number, prompt: string, images: { path: string; name: string }[]) {
    if (countStoryPromptCharacters(prompt) > PLATFORM_GUIDES["youtube-create"].absoluteChars) {
      setError("O prompt excede o limite de " + PLATFORM_GUIDES["youtube-create"].absoluteChars + " caracteres."); return;
    }
    setYoutubeReadyScene(null); setError("");
    try { await navigator.clipboard.writeText(prompt); }
    catch { setError("Não foi possível copiar o prompt."); return; }
    for (const image of images.slice(0, 3)) {
      await downloadReference(image.path, image.name);
      await new Promise(resolve => window.setTimeout(resolve, 400));
    }
    setCopiedScenePrompt(promptKey(sceneNumber, "youtube-create"));
    setYoutubeReadyScene(sceneNumber);
    setMessage("Cena " + sceneNumber + " preparada. Anexe as imagens no YouTube Create e cole o prompt.");
  }
  async function requestYouTubeRemote(action: "start" | "generate" | "status", sceneNumber: number, prompt: string, images: string[]) {
    if (action === "start" || action === "status") {
      setYoutubeRemoteStarting(true);
      setYoutubeRemoteReady(false);
      setYoutubeRemoteSession(null);
      setYoutubeRemoteStatus(action === "start" ? "Solicitando sessão Android de até 30 minutos..." : "Consultando execução Android sem iniciar uma nova...");
    } else {
      setYoutubeRemoteSubmitting(true);
      setYoutubeRemoteStatus("Solicitando geração ao executor remoto...");
    }
    try {
      if (action === "generate" && (!youtubeRemoteReady || !youtubeRemoteSession))
        throw new Error("O YouTube Create remoto ainda não confirmou que está pronto.");
      if (action === "generate" && (!prompt.trim() || countStoryPromptCharacters(prompt) > 900))
        throw new Error("Prepare um prompt válido de até 900 caracteres.");
      if (images.length > 3) throw new Error("Envie no máximo três imagens.");
      const client = getSupabase();
      if (!client) throw new Error("A conexão com o Supabase está indisponível.");
      const { data: { session } } = await client.auth.getSession();
      if (!session) throw new Error("Faça login antes de iniciar o YouTube Create.");
      const { data, error: invokeError } = await client.functions.invoke("youtube-create-remote", {
        body: { action, projectId: project?.id, sceneNumber,
          ...(action === "generate" ? { prompt, images, sessionId: youtubeRemoteSession } : {}) },
      });
      if (invokeError) {
        const response = (invokeError as { context?: Response }).context;
        const payload = response && typeof response.json === "function" ?
          await response.json().catch(() => null) : null;
        if (typeof payload?.workflowUrl === "string" && payload.workflowUrl === "https://github.com/warllemleitorvoz/Android-Create-Lab/actions/workflows/android-interactive-playstore.yml") setYoutubeRemoteWorkflowUrl(payload.workflowUrl);
        throw new Error(payload?.message || payload?.error || invokeError.message);
      }
      setYoutubeRemoteStatus(data?.message || "O executor ainda não confirmou disponibilidade.");
      if (typeof data?.runUrl === "string" && data.runUrl.startsWith("https://github.com/warllemleitorvoz/Android-Create-Lab/actions/runs/")) setYoutubeRemoteRunUrl(data.runUrl);
      if (typeof data?.workflowUrl === "string" && data.workflowUrl === "https://github.com/warllemleitorvoz/Android-Create-Lab/actions/workflows/android-interactive-playstore.yml") setYoutubeRemoteWorkflowUrl(data.workflowUrl);
      if (action === "start") {
        // A valid session is issued only after a backend readiness check.
        const ready = data?.ready === true && typeof data?.sessionId === "string";
        setYoutubeRemoteReady(ready);
        setYoutubeRemoteSession(ready ? data.sessionId : null);
      }
    } catch (cause) {
      setYoutubeRemoteReady(false);
      setYoutubeRemoteSession(null);
      setYoutubeRemoteStatus(plainError(cause));
    } finally {
      setYoutubeRemoteStarting(false);
      setYoutubeRemoteSubmitting(false);
    }
  }

  function selectWorkbenchScene(sceneNumber: number) {
    visibleSceneRef.current = sceneNumber;
    setExpandedScene(sceneNumber);
    setGlobalCharacterBefore(""); setGlobalCharacterAfter("");
    setSceneWorkbenchStep("roteiro");
    setEditingCharacterIndex(null);
    setAddingCharacterImageIndex(null);
    setCopiedScenePrompt(null); setYoutubeReadyScene(null);
    setError("");
  }
  async function refreshStoryClips(projectId: string) {
    if (!user) return;
    const client = getSupabase(); if (!client) return;
    const openSequence = projectOpenSequence.current;
    const { data, error } = await client.from("mv_story_clips")
      .select("scene_number,storage_path,approved").eq("user_id", user.id).eq("project_id", projectId);
    if (openSequence !== projectOpenSequence.current) return;
    if (error) { setError("Não foi possível consultar os vídeos das cenas."); return; }
    const clips = (data || []) as StoryClip[];
    setStoryClips(current => {
      if (Object.keys(current).length === clips.length && clips.every(clip =>
        current[clip.scene_number]?.storage_path === clip.storage_path &&
        current[clip.scene_number]?.approved === clip.approved)) return current;
      return Object.fromEntries(clips.map(clip => [clip.scene_number, clip]));
    });
  }
  flowCurrentProjectRef.current = project?.id || null;
  visibleSceneRef.current = expandedScene;
  flowRefreshRef.current = refreshStoryClips;
  clipSavedRef.current = async (projectId: string, sceneNumber: number) => {
    // Advance only after the completed MP4 is linked to this project and scene.
    await refreshStoryClips(projectId);
    if (flowCurrentProjectRef.current !== projectId || visibleSceneRef.current !== sceneNumber) return;
    if (sceneNumber < (project?.scenes.length || 0)) {
      selectWorkbenchScene(sceneNumber + 1);
      setMessage("Vídeo da cena " + sceneNumber + " salvo. Cena " + (sceneNumber + 1) + " aberta para revisão e geração.");
    } else {
      setVideoEditorOpen(true);
      setMessage("Última cena concluída. Abra a montagem e exporte o vídeo completo.");
    }
  };

  async function openFlowViewer() {
    if (flowViewerBusy) return;
    setFlowViewerBusy(true);
    setFlowDebugError("");
    try {
      const client = getSupabase();
      if (!client) throw new Error("Supabase indisponível.");
      // Verify that the same Chrome is already running. Viewing must …45537 tokens truncated…n                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
                    <div className="w-full max-w-lg space-y-3 rounded-xl bg-surface p-4 shadow-xl">
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold">Cena {s.number}</h3>
                        <button type="button" className={button} onClick={() => setViewingFlowScene(null)}>Fechar</button>
                      </div>
                      <video autoPlay controls playsInline preload="auto"
                        src={storyClipUrls[s.number]} className="mx-auto max-h-[65vh] w-full rounded-lg bg-black"/>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={button}
                          onClick={() => void downloadStoryClip(s.number)}>Baixar MP4</button>
                        <button type="button" className={button + " !text-red-600"}
                          onClick={() => {setViewingFlowScene(null);void deleteStoryClip(s.number);}}>Excluir vídeo</button>
                      </div>
                    </div>
                  </div>}
                </div>}
                {chosenPlatform === "youtube-create" &&
                  <YouTubeCreateScenePanel key={project.id + ":" + s.number}
                    ownerId={user?.id || ""}
                    projectId={project.id}
                    sceneNumber={s.number}
                    prompt={scenePromptText}
                    imagePaths={s.characters.map(name => project.characters.find(char => char.name === name)?.referenceImagePath)
                      .filter((path): path is string => Boolean(path)).slice(0, 3)}
                    clipUrl={storyClipUrls[s.number]}
                    onSaved={() => clipSavedRef.current(project.id, s.number)}
                    onDownload={() => downloadStoryClip(s.number)}
                    onDelete={() => deleteStoryClip(s.number)}
                  />}
                {copiedScenePrompt === promptKey(s.number, chosenPlatform) && <p role="status" className="text-xs font-semibold text-green-700">Prompt copiado. Continue para a próxima cena abaixo.</p>}
                {s.number === project.scenes.length && <p className="text-xs text-muted">Última cena. Revise todas as cenas e conclua a aprovação do roteiro quando estiver pronto.</p>}
                </>}
                <details className="rounded-lg border border-border p-3" aria-label="Orientações da plataforma">
                  <summary className="cursor-pointer text-xs font-semibold">Dicas da plataforma</summary>
                  <div className="space-y-2 pt-2">
                  {chosenPlatform === "youtube-create" && <p className="text-xs text-muted">
                    YouTube Create: o botão GERAR envia automaticamente o prompt e até três imagens já escolhidas para esta cena ao Android Automate. O MP4 recebido será exibido nesta cena.
                  </p>}
                  {chosenPlatform === "google-flow" && <div className="space-y-2">
                    <p className="text-xs text-muted">Flow: crie Elementos/Ingredientes com os mesmos nomes das menções @.</p>
                    <label className="block text-xs font-semibold">Instruções visuais do agente
                      <textarea className={field + " mt-1 text-xs"} readOnly rows={3}
                        value={makeStoryFlowAgentInstructions(project.characters, project.character_style || "nao_definido")}/>
                    </label>
                    <button type="button" className={button + " !text-xs"}
                      onClick={() => void navigator.clipboard.writeText(makeStoryFlowAgentInstructions(project.characters,
                        project.character_style || "nao_definido")).then(() => setMessage("Instruções do agente copiadas."))
                        .catch(() => setError("Não foi possível copiar as instruções do agente."))}>
                      Copiar instruções do agente
                    </button>
                  </div>}
                  {chosenPlatform === "dreamina" && <p className="text-xs text-muted">
                    Dreamina: associe @Imagem 1, @Imagem 2 etc. aos arquivos anexados. Use Sujeito 1, Sujeito 2 sem trocar os rótulos.
                  </p>}
                  <p className="text-xs text-muted">{PLATFORM_GUIDES[chosenPlatform].workflow} Até {PLATFORM_GUIDES[chosenPlatform].absoluteChars} caracteres.</p>
                  </div>
                </details>
                <div className="flex flex-wrap gap-2 border-t border-border pt-3" aria-label="Voltar às etapas anteriores">
                  <button type="button" className={button + " !text-xs"} onClick={() => setSceneWorkbenchStep("personagens")}>
                    Voltar às imagens
                  </button>
                  <button type="button" className={button + " !text-xs"} onClick={() => setSceneWorkbenchStep("roteiro")}>
                    Voltar para roteiro
                  </button>
                </div>
                {s.number < project.scenes.length && (
                  <div className="space-y-2 border-t border-border pt-4" aria-label="Avançar para a próxima cena">
                    <button type="button" className={button + " w-full !bg-primary !text-primary-foreground !border-primary"}
                      disabled={busy || (!storyClips[s.number] && copiedScenePrompt !== promptKey(s.number, chosenPlatform))}
                      onClick={() => void advanceToNextScene(s.number)}>
                      Próxima cena — Cena {s.number + 1}
                    </button>
                    {!storyClips[s.number] && copiedScenePrompt !== promptKey(s.number, chosenPlatform) && (
                      <p className="text-center text-xs text-muted" role="status">
                        Gere e copie o prompt da cena {s.number}, ou aguarde o vídeo ficar pronto, para avançar.
                      </p>
                    )}
                  </div>
                )}

              </div>}
            </div>}
          </div>;
        })}
      </div>}
      {project.status === "draft" ? <details className="rounded-xl border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">Opções de roteiro completo</summary><div className="flex flex-wrap gap-2 pt-3">
        <button className={button} disabled={busy} onClick={() => void saveScript(false)}>Salvar alterações</button>
        <button className={button} disabled={busy} onClick={() => void saveScript(true)}>Aprovar roteiro e liberar prompts</button>
      </div></details> : null}
    </section>}

    {stage === "roteiro" && project && user && project.user_id === user.id && (
      <section className={panel}>
        <button type="button" className="flex w-full items-center justify-between gap-2 text-left"
          aria-expanded={videoEditorOpen}
          onClick={() => { setVideoEditorOpen(open => !open); void refreshStoryClips(project.id); }}>
          <span className="font-semibold">Editor de vídeo · Montar cenas</span>
          <span className="text-xs text-muted">{Object.keys(storyClips).length}/{project.scenes.length} vídeos · {videoEditorOpen ? "Recolher" : "Abrir"}</span>
        </button>
        {videoEditorOpen && <StoryVideoEditor
          key={project.id}
          ownerId={user.id}
          projectId={project.id}
          sceneCount={project.scenes.length}
          clips={Object.values(storyClips).map(clip => ({
            sceneNumber: clip.scene_number, storagePath: clip.storage_path,
            previewUrl: storyClipUrls[clip.scene_number],
          }))}
          onOpenScene={scene => { selectWorkbenchScene(scene); setVideoEditorOpen(false); }}
          deletingDisabled={busy}
        />}
      </section>
    )}

    {stage === "gerador" && <section className={panel}>
      <h2 className="text-lg font-semibold">3. Escolha a ferramenta geradora de vídeo</h2>
      <p className="text-sm text-muted">Escolha onde usar seus prompts.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {platformOptions.map(option => { const guide = PLATFORM_GUIDES[option.value]; return <button key={option.value}
          type="button" aria-pressed={platform === option.value}
          className={"rounded-xl border p-4 text-left space-y-2 " + (platform === option.value ? "border-primary bg-primary/10" : "border-border bg-surface")}
          onClick={() => { setPlatform(option.value); setPrompts([]); if (project?.status !== "draft") void loadPlatformPrompts(option.value); }}>
          <span className="block font-bold">{guide.name}</span>
          <span className="block text-xs text-muted">{guide.duration}</span>
          <span className="block text-xs">{guide.reminder}</span>
          <span className="block text-xs font-semibold">{platform === option.value ? "Selecionado ✓" : "Escolher ferramenta"}</span>
        </button>; })}
      </div>

      {project?.status === "draft" ? <p className="text-sm text-muted">Gere os prompts diretamente em cada cena do roteiro.</p> :
        !project ? <p className="text-sm text-muted">Crie um roteiro antes de continuar.</p> :
        <button className={button} onClick={() => setStage("prompts")}>Continuar para prompts</button>}
    </section>}
    {stage === "prompts" && (!project || project.status === "draft") && <section className={panel}>
      <h2 className="font-semibold">4. Prompts por cena</h2>
      <p className="text-sm text-muted">Abra a cena no roteiro para gerar e copiar o prompt.</p>
      <button className={button} onClick={() => setStage(project ? "roteiro" : "temas")}>Ir para o roteiro</button>
    </section>}
    {stage === "prompts" && project && user && project.user_id === user.id && project.status !== "draft" && <section className={panel}>
      <h2 className="text-lg font-semibold">4. Agente de prompts — {PLATFORM_GUIDES[platform].name}</h2>
      <label className="block text-sm font-semibold">Plataforma de geração
        <select className={field + " mt-1"} value={platform} onChange={e => { const next = e.target.value as Platform; setPlatform(next); setPrompts([]); void loadPlatformPrompts(next); }}>
          {platformOptions.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={button + " !bg-primary !text-primary-foreground !border-primary"} disabled={busy} onClick={() => void previewLocalPrompts()}>Gerar e salvar {project?.scenes.length || sceneCount} prompts sem IA</button>
        <button className={button} disabled={busy} onClick={() => void loadPlatformPrompts(platform)}>Reabrir prompts salvos</button>
      </div>
      <details className="rounded-xl border border-border p-2">
        <summary className="cursor-pointer text-xs font-semibold">Opção avançada: gerar prompts com IA</summary>
        <button className={button + " mt-2"} disabled={busy} onClick={() => void generatePrompts()}>{busy && sceneProgress ? sceneProgress : "Gerar prompts com IA (1 chamada)"}</button>
      </details>
      {!prompts.length && <p className="rounded-xl border border-border p-3 text-sm text-muted">Nenhum prompt gerado nesta ferramenta.</p>}
      {prompts.map(p => <div className="rounded-xl border border-border p-3 space-y-2" key={p.scene}>
        <h3 className="font-semibold">Prompt da cena {p.scene}</h3>
        <textarea aria-label={"Prompt da cena " + p.scene} className={field} rows={5} value={p.text}
          onChange={e => setPrompts(previous => previous.map(x => x.scene === p.scene && x.platform === p.platform ?
            { ...x, text: e.target.value } : x))}/>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={"text-xs " + (maxPrompt && Array.from(p.text).length > maxPrompt ? "text-red-600" : "text-muted")}>
            {Array.from(p.text).length} caracteres / {maxPrompt}
          </p>
          <div className="flex gap-2">
            <button className={button} disabled={busy || !p.text.trim() || !!(maxPrompt && Array.from(p.text).length > maxPrompt)}
              onClick={() => void saveEditedPrompt(p.scene)}>Salvar edição</button>
            <button className={button} disabled={!p.text.trim() || !!(maxPrompt && Array.from(p.text).length > maxPrompt)} onClick={() => void navigator.clipboard.writeText(p.text)}>Copiar prompt</button>
          </div>
        </div>
      </div>)}
    </section>}

    {editingLibraryId && characterLibrary.filter(entry=>entry.id===editingLibraryId).map(entry=><CharacterProfileEditor key={entry.id} entry={entry} thumb={libraryImageUrls[entry.storage_path]} busy={busy} onClose={()=>setEditingLibraryId(null)} onSave={(name,profile)=>saveLibraryProfile(entry,name,profile)} onDelete={()=>deleteLibraryCharacter(entry)} onAnalyze={async()=>{setBusy(true);setError("");try{return await analyzeLibraryVisual(entry);}catch(e){setError(plainError(e));return "";}finally{setBusy(false);}}}/>)}
    {stage !== "roteiro" && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
      <button className={button} disabled={currentStage === 0}
        onClick={() => setStage(STORY_STAGES[Math.max(0, currentStage - 1)].key)}>Etapa anterior</button>
      <span className="text-sm text-muted">Etapa {currentStage + 1} de {STORY_STAGES.length} — {STORY_STAGES[currentStage].title}</span>
      <button className={button} disabled={currentStage === STORY_STAGES.length - 1}
        onClick={() => setStage(STORY_STAGES[Math.min(STORY_STAGES.length - 1, currentStage + 1)].key)}>Próxima etapa</button>
    </footer>}
    {stage !== "roteiro" && error && <p role="alert" className="rounded-xl border border-red-500 p-3 text-sm text-red-600">{error}</p>}
    {stage !== "roteiro" && message && <p role="status" className="rounded-xl border border-border p-3 text-sm">{message}</p>}
  </div>;
}
