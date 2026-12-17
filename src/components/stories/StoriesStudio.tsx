"use client";

import { compileTechnicalPrompt } from "../../../supabase/functions/story-studio/technical/prompt.ts";
import { type Continuity } from "../../../supabase/functions/story-studio/shared/continuidade/estado";
import { useCallback, useEffect, useRef, useState } from "react";
import { CharacterProfileEditor } from "./CharacterProfileEditor";
import { normalizeCharacterProfile, profileVoice, type CharacterProfile } from "../../../supabase/functions/story-studio/shared/character-profile";
import { flowSpeechBudget } from "../../../supabase/functions/story-studio/google_flow/flow_regras";
import { auditFlowMaterial, orderedFlowCast } from "../../../supabase/functions/story-studio/google_flow/flow_auditor";
import { estimateStoryDuration, missingExplicitSpeakers } from "@/lib/stories/scene-diagnostics";
import { replaceYoutubeScene, shiftSceneMap } from "@/lib/stories/youtube-scene-repair";
import { useAuth } from "@/components/auth/AuthProvider";
import { HistoryFlowChromeFrame } from "@/components/auth/HistoryFlowChromeFrame";
import { getSupabase } from "@/lib/supabase/client";
import { youtubeCreateLaunch } from "@/lib/stories/youtube-create-launch";
import { YouTubeCreateScenePanel } from "@/components/stories/YouTubeCreateScenePanel";
import { prepareFlowReferenceImages, flowCharacterMapping, flowEstimatedPercent, flowErrorMessage, FLOW_JOB_ACTIVE, type FlowSceneJob, type FlowReference } from "@/lib/stories/flow-video";
import { useStoryClipUrls } from "@/lib/stories/video_editor/use-clip-urls";
import { StoryTimelineEditor } from "@/components/stories/StoryTimelineEditor";
import { callEditor, exportStoryClip } from "@/lib/stories/video_editor/drive-library";
import { runYoutubeAuto, type AutoCheckpoint } from "@/lib/stories/youtube-auto-production";
import { STORY_STAGES, PLATFORM_GUIDES, makeEmptyStoryScenes, storyReferenceFileName, makeStoryFlowAgentInstructions, countStoryPromptCharacters, countStoryWords, parseStoryDialogueDraft, replaceStoryCharacterGlobally, STORY_CHARACTER_STYLES, type StoryCharacterStyle, type StoryStage } from "@/lib/stories/workflow";

type Genre = "geral" | "comedia" | "suspense" | "educativo" | "aventura" | "drama";
type Platform = "youtube-create" | "google-flow" | "dreamina";
type Topic = { id: string; user_id: string; subject: string; title: string; synopsis: string; genre: string; character_style: StoryCharacterStyle; saved: boolean };
type TopicDraft = Pick<Topic, "subject" | "title" | "synopsis" | "genre" | "character_style"> & { localId: string };
type Character = { name: string; role: string; visual: string; voice: string; profile?: CharacterProfile; referenceImagePath?: string; referenceImagePrompt?: string };
type Dialogue = { speaker: string; text: string };
type Scene = { number: number; durationSeconds: 10; title: string; setting: string; action: string; characters: string[]; dialogue: Dialogue[]; transition: string; continuity?: Continuity };
type Project = { id: string; user_id: string; title: string; status: string; genre?: string; topic_id?: string | null; character_style: StoryCharacterStyle; characters: Character[]; scenes: Scene[]; narrative_plan?: NarrativePlan | null; director_verified_snapshot?: { scenes: Scene[]; characters: Character[] } | null };
type StorySourceMode = "theme" | "description" | "import" | "continuation";
type SceneReview = {kind:"editorial"|"technical";message:string;source:string;original?:string;adapted?:string};
type NarrativePlan = { autoProduction?: AutoCheckpoint; sceneReviews?: Record<string,SceneReview>; acceptedSceneReviews?: Record<string,SceneReview>; sceneSources?: Record<string,string>; creativeVersion?: 1; durationSeconds?: number; parentEpisodeId?: string; episodeFacts?: string[]; youtubeDynamic?: boolean; literaryTargetScenes?: number; youtubeCoverage?: {dialogueTotal:number;dialogueCovered:number;actionTotal:number;actionAssigned:number;complete:boolean}; flowDurationSeconds?: number; sceneWarnings?: Record<string,string[]>; missingCharacters?: string[]; productionPlatform?: Platform; sourceMode?: StorySourceMode; source?: string; literaryStory?: string; conflict: string; cause: string; objective: string; setting: string; resolution: string; beats: string[]; continuityRules: string[] };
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
  if (action === "episode_facts" || action === "literary_story" || action === "adapt_story" || action === "prompts" || action === "prompt_scene") return "script";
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
    if (code === "story_provider_rate_limit") throw new Error("Limite temporário de tokens da Groq. Sua história anterior está salva; tente novamente depois que a cota for renovada.");
    if (code.startsWith("story_memory_")) throw new Error("Não foi possível recuperar a continuidade desta história. Confira se os episódios de origem ainda estão salvos e aprovados.");
    if (code === "story_provider_not_configured") throw new Error("A chave Groq de Histórias não está configurada.");
    if (code === "story_providers_exhausted") throw new Error("Provedores de roteiro indisponíveis ou sem cota (Groq e OpenRouter). Blocos anteriores permanecem salvos; confira as cotas antes de continuar.");
    if (code === "story_provider_request_failed" || code === "story_provider_invalid_response" || code === "story_provider_output_truncated") throw new Error("A IA não concluiu uma resposta válida. Nenhuma repetição automática foi feita; o trabalho anterior está salvo.");
    if (code === "character_visual_unverified") throw new Error("A ficha visual de um personagem ainda não foi validada. Reanalise a imagem antes de gerar o roteiro.");
    if (code === "prompt_dialogue_mismatch") throw new Error("A IA alterou ou omitiu uma fala aprovada. O prompt não foi salvo; revise a cena ou use o gerador local sem IA.");
    const detail = typeof data === "object" && data && "scene" in data && Number.isInteger(data.scene) ? "Cena "+String(data.scene)+": " : "";
    const sceneErrors: Record<string,string> = {
      scene_incomplete:"A IA retornou uma cena sem ação, cenário, elenco válido ou dados obrigatórios. Confira os personagens e tente novamente.",
      scene_dialogue_too_long:"A fala excedeu o tempo disponível do clipe. Divida a fala em mais cenas, sem cortar o diálogo.",
      story_source_coverage_incomplete:"A adaptação não preservou todo o texto original. É necessário dividir a história em blocos menores ou tentar novamente.",
      scene_cast_limit:"A cena contém mais de três personagens. Divida a ação em cenas menores.",
      scene_cast_unknown:"A cena contém um personagem que não está no elenco cadastrado. Confira todos os personagens da história.",
      scene_count_exceeded:"A adaptação excedeu o limite da plataforma em uma solicitação. Divida o texto em partes sem omitir falas.",
      import_setting_missing:"O roteiro numerado não informa o cenário. Inclua uma linha Cenário: seguida do local.",
      import_scene_sequence_invalid:"A numeração das cenas importadas está incorreta ou excede o limite.",
      import_dialogue_missing:"Uma fala importada está vazia.",
      import_speaker_unrecognized:"Não foi possível identificar um falante no elenco. Confira os nomes e selecione todos os personagens.",
      prompt_limit_or_sequence_invalid:"O prompt excede o limite de caracteres da plataforma. Divida a ação ou os diálogos em mais cenas."
    };
    if (code === "story_source_coverage_incomplete" && typeof data === "object" && data && "coverage" in data && typeof data.coverage === "object" && data.coverage) {
      const c=data.coverage as Record<string,unknown>;
      const original=typeof c.original==="string"?c.original:"";
      const adapted=typeof c.adapted==="string"?c.adapted:"";
      const kind=c.kind==="omission"?"Trecho possivelmente omitido":c.kind==="addition"?"Trecho adicional":"Diferença de texto";
      throw new Error(kind+" na adaptação.\nOriginal: "+(original||"(vazio)")+"\nRetornado pela IA: "+(adapted||"(vazio)")+"\nA história original está salva. Use Continuar roteiro para tentar novamente sem reescrever a história, ou revise o texto se desejar. A divergência pode ser apenas de pontuação.");
    }
    if (sceneErrors[code]) throw new Error(detail+sceneErrors[code]+" A história original está preservada.");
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
  const sceneCount = 6; // Legacy manual draft placeholder; new episodes use dynamic adaptation.
  const [storyMode, setStoryMode] = useState<StorySourceMode>("theme");
  const [storyDuration,setStoryDuration]=useState(40);
  const [parentEpisodeId,setParentEpisodeId]=useState<string|null>(null);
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
  const [editorImports, setEditorImports] = useState<{ projectId: string; id: string; stamp: number }[]>([]);
  const [editorExporting, setEditorExporting] = useState<number | null>(null);
  const [editorScrollRequest, setEditorScrollRequest] = useState(0);
  const editorSectionRef = useRef<HTMLElement>(null);
  const editorTransfers = useRef(new Set<string>());
  const editorRequestSequence = useRef(0);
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
  const clipSavedRef = useRef<(id: string, sceneNumber: number) => Promise<void>>(async () => {});

  const [busy, setBusy] = useState(false);
  const [autoRunning,setAutoRunning]=useState(false);
  const [autoProgress,setAutoProgress]=useState("");
  const autoStop=useRef(false);
  const autoLock=useRef(false);
  useEffect(()=>()=>{autoStop.current=true;},[]);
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
      const draft=compileTechnicalPrompt(provider,scene,project.characters,provider==="youtube-create"&&Boolean(youtubeVoiceoverByScene[sceneNumber]));
      if (!draft) throw new Error("O prompt não foi preparado.");
      const limit = PLATFORM_GUIDES[provider].absoluteChars;
      if (countStoryPromptCharacters(draft) > limit) throw new Error("A resposta excede " + limit +
        " caracteres de " + PLATFORM_GUIDES[provider].name + ". Revise o prompt antes de usar.");
      setScenePromptDrafts(old => ({ ...old, [key]: draft }));
      await autoSaveScenePrompt(sceneNumber, provider, draft);
      setSceneWorkbenchStep("prompt");
      setMessage("Prompt técnico criado e salvo automaticamente; revise e copie.");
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
    return clips;
  }
  flowCurrentProjectRef.current = project?.id || null;
  clipSavedRef.current = async (projectId: string, sceneNumber: number) => {
    if (flowCurrentProjectRef.current !== projectId) return;
    const clips = await refreshStoryClips(projectId);
    const clip = clips?.find(item => item.scene_number === sceneNumber);
    if (clip) await transferSceneToEditor(projectId, clip);
  };

  useEffect(() => {
    if (!editorScrollRequest || !videoEditorOpen || stage !== "roteiro") return;
    editorSectionRef.current?.scrollIntoView({ block: "start" });
  }, [editorScrollRequest, videoEditorOpen, stage]);

  async function openFlowViewer() {
    if (flowViewerBusy) return;
    setFlowViewerBusy(true);
    setFlowDebugError("");
    try {
      const client = getSupabase();
      if (!client) throw new Error("Supabase indisponível.");
      // Verify that the same Chrome is already running. Viewing must never
      // silently start an additional browser or generation.
      const status = await client.functions.invoke<{ active?: boolean }>(
        "hist-flow-browser", { body: { action: "status" } });
      if (status.error || status.data?.active !== true)
        throw new Error("Inicie o navegador de Histórias antes de abrir a tela.");
      const { data, error } = await client.functions.invoke<{
        active?: boolean; viewUrl?: string
      }>("hist-flow-browser", { body: { action: "start" } });
      if (error || !data?.active || !data.viewUrl)
        throw new Error("O Modal não entregou a visualização do Chrome.");
      const url = new URL(data.viewUrl);
      if (url.protocol !== "https:" ||
          !/^([a-z0-9-]+\.)+(modal\.run|modal\.host)$/.test(url.hostname) ||
          url.pathname !== "/view" || !url.hash)
        throw new Error("Endereço privado de visualização inválido.");
      setFlowViewerUrl(url.toString());
      addFlowLog("Tela privada do mesmo Chrome de Redes conectada.");
    } catch (cause) {
      setFlowDebugError(cause instanceof Error ? cause.message : "Falha na visualização.");
      addFlowLog("Não foi possível abrir a tela do navegador.");
    } finally {
      setFlowViewerBusy(false);
    }
  }

  // Status requests keep the scale-to-zero container warm only while this workbench is active.
  useEffect(() => {
    if (!user?.id || !project?.id || !flowReady || flowSubmitting || flowClosing || (flowJob && FLOW_JOB_ACTIVE.has(flowJob.status))) return;
    let disposed = false;
    let pending = false;
    async function heartbeat() {
      if (disposed || pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const client = getSupabase(); if (!client) return;
        const {data,error} = await client.functions.invoke<{active?:boolean}>("hist-flow-browser",{body:{action:"status"}});
        if (!disposed && !error && data?.active === false) {
          setFlowReady(false); setFlowViewerUrl("");
          addFlowLog("Sessão do Chrome expirou; será recuperada ao gerar.");
        }
      } finally { pending = false; }
    }
    const timer = window.setInterval(() => { void heartbeat().catch(() => undefined); },30000);
    return () => { disposed = true; window.clearInterval(timer); };
  },[user?.id,project?.id,flowReady,flowSubmitting,flowClosing,flowJob?.status,addFlowLog]);

  async function startFlowHidden() {
    const client = getSupabase();
    if (!client || !user || flowOpening) return;
    // Starting an existing private Chrome does not authorize a video job.
    // Job locking remains enforced by generateFlowScene and the server.
    setFlowOpening(true);
    setFlowStatusError("");
    try {
      const { data, error: startError } = await client.functions.invoke<{
        active?: boolean; error?: string
      }>("story-flow-scene", { body: { action: "start-hidden" } });
      if (startError || !data?.active) throw new Error(data?.error || "browser_start_failed");
      setFlowReady(true);
      addFlowLog("Chrome de Histórias confirmado pelo serviço Modal.");
      setMessage("Navegador do Flow iniciado em segundo plano.");
    } catch (cause) {
      setFlowReady(false);
      addFlowLog("Falha ao iniciar o navegador: " + (cause instanceof Error ? cause.message : "browser_start_failed"));
      setFlowStatusError(flowErrorMessage(cause instanceof Error ? cause.message : "browser_start_failed"));
    } finally { setFlowOpening(false); }
  }

  async function closeFlowAfterError() {
    if (!user || !flowJob || flowClosing ||
        !["failed", "closing_failed"].includes(flowJob.status)) return;
    const jobId = flowJob.jobId;
    const client = getSupabase();
    if (!client) return;
    setFlowClosing(true);
    try {
      const { data, error } = await client.functions.invoke<{
        closed?: boolean; jobId?: string; error?: string
      }>("story-flow-scene", { body: { action: "close-after-error", jobId } });
      if (error || data?.closed !== true || data.jobId !== jobId)
        throw new Error(data?.error || "browser_close_failed");
      // The database retains the original failure reason. Remember only the
      // acknowledged job ID so returning to Histórias does not show it again.
      flowDismissedJobIdRef.current = jobId;
      try { window.localStorage.setItem("mv-story-flow-dismissed-" + user.id, jobId); }
      catch { /* Private browsing may disable local storage. */ }
      setFlowReady(false);
      setFlowJob(null);
      setFlowViewerUrl("");
      addFlowLog("Chrome encerrado e tarefa liberada após confirmação do servidor.");
      setFlowStatusError("");
      setSceneWorkbenchStep("personagens");
      setMessage("Navegador encerrado. Inicie o Flow novamente para gerar a cena.");
    } catch {
      setFlowStatusError("Não foi possível confirmar o encerramento do Chrome. Tente ENCERRAR novamente.");
    } finally {
      setFlowClosing(false);
    }
  }

  async function generateFlowScene(sceneNumber: number) {
    if (!user || !project || flowSubmitRef.current || busy) return;
    if (flowJob && FLOW_JOB_ACTIVE.has(flowJob.status)) {
      setFlowStatusError("Outra cena está sendo gerada. Aguarde a finalização.");
      return;
    }
    if (flowOpening) { setFlowStatusError("O navegador ainda está iniciando."); return; }
    if (storyClips[sceneNumber]) {
      setFlowStatusError("Esta cena já tem um vídeo. Exclua-o antes de gerar novamente.");
      return;
    }
    const prompt = scenePromptDrafts[promptKey(sceneNumber, "google-flow")]?.trim() || "";
    if (!prompt || countStoryPromptCharacters(prompt) > 1600) {
      setFlowStatusError("Gere e revise um prompt de até 1600 caracteres para o Flow.");
      return;
    }
    const scene = project.scenes.find(entry => entry.number === sceneNumber);
    if (!scene) { setFlowStatusError("Cena não encontrada."); return; }
    let orderedReferences: FlowReference[];
    try {
      orderedReferences = orderedFlowCast(scene.characters,project.characters,true).map(ch => ({
        character: ch.name, storagePath: ch.referenceImagePath!,
      }));
    } catch (error) { setFlowStatusError(plainError(error)); return; }
    const mapping = flowCharacterMapping(orderedReferences);
    let materialPrompt: string;
    try { materialPrompt = auditFlowMaterial(prompt,scene.characters,project.characters,scene.dialogue); }
    catch (error) { setFlowStatusError(plainError(error)); return; }
    if (!materialPrompt.startsWith(mapping + "\n")) { setFlowStatusError("Associação de referências inconsistente."); return; }
    if (countStoryPromptCharacters(materialPrompt) > 1600) {
      setFlowStatusError("Prompt e referências excedem 1600 caracteres. Reduza o texto antes de gerar.");
      return;
    }
    flowSubmitRef.current = true;
    flowStartedThisVisitRef.current = true;
    setFlowSubmitting(true);
    setFlowJob({ jobId: "pending", projectId: project.id, sceneNumber,
      status: "starting", progress: 3, startedAt: new Date().toISOString() });
    addFlowLog("Cena " + sceneNumber + ": preparando " + orderedReferences.length + " imagem(ns) privadas e prompt.");
    setFlowStatusError("");
    try {
      const client = getSupabase();
      if (!client) throw new Error("flow_not_configured");
      // Never rely on a stale React flag or require a viewer socket. Start is idempotent.
      const status = await client.functions.invoke<{active?:boolean}>("hist-flow-browser",{body:{action:"status"}});
      if (status.error || status.data?.active !== true) {
        const started = await client.functions.invoke<{active?:boolean;error?:string}>("story-flow-scene",{body:{action:"start-hidden"}});
        if (started.error || started.data?.active !== true) throw new Error(started.data?.error || "browser_start_failed");
      }
      setFlowReady(true);
      const images = await prepareFlowReferenceImages(orderedReferences, async storagePath => {
        if (!storagePath.startsWith(user.id + "/"))
          throw new Error("A imagem não pertence à sua biblioteca privada.");
        const { data, error } = await client.storage.from("mv-story-images").download(storagePath);
        if (error || !data) throw new Error("Falha ao recuperar uma imagem privada.");
        return data;
      });
      setFlowJob(previous => previous?.jobId === "pending" ? { ...previous, progress: 12 } : previous);
      addFlowLog("Imagem(ns) convertida(s) para JPEG; prompt e imagens prontos para envio.");
      setFlowJob(previous => previous?.jobId === "pending" ? { ...previous, progress: 18 } : previous);
      addFlowLog("Enviando comando ao Supabase → Modal → Treinamento A.");
      const { data, error } = await client.functions.invoke<{
        jobId?: string; status?: string; error?: string
      }>("story-flow-scene", { body: {
        action: "generate-scene", projectId: project.id, sceneNumber,
        prompt: materialPrompt, images, imageRightsConfirmed: true,
      } });
      if (error || !data?.jobId || data.status !== "running") {
        let reason = data?.error || "flow_interaction_failed";
        if (error && "context" in error && error.context instanceof Response) {
          try {
            const response = await error.context.clone().json() as { error?: unknown };
            if (typeof response.error === "string" &&
                /^[a-z][a-z0-9_]{2,64}$/.test(response.error)) reason = response.error;
          } catch { /* Keep fixed error code only. */ }
        }
        throw new Error(reason);
      }
      setFlowJob({ jobId: data.jobId, projectId: project.id, sceneNumber,
        status: "running", startedAt: new Date().toISOString() });
      addFlowLog("Treinamento A confirmou a geração. Aguardando vídeo novo no Flow.");
      setMessage("Geração da cena " + sceneNumber + " iniciada.");
    } catch (cause) {
      setFlowReady(false);
      setFlowJob(null);
      setFlowViewerUrl(""); // Remove stale/black remote window after failure.
      addFlowLog("Falha na solicitação de geração: " + (cause instanceof Error ? cause.message : "unknown"));
      setFlowStatusError(flowErrorMessage(cause instanceof Error ? cause.message : "unknown"));
    } finally {
      flowSubmitRef.current = false;
      setFlowSubmitting(false);
    }
  }

  // Polling is independent of which scene is being edited.
  // The MP4 is retained privately in Supabase before the Chrome is stopped.
  useEffect(() => {
    if (!user?.id) return;
    let disposed = false;
    let checking = false;
    const owner = user.id;
    try { flowDismissedJobIdRef.current = window.localStorage.getItem("mv-story-flow-dismissed-" + owner); }
    catch { flowDismissedJobIdRef.current = null; }
    async function check() {
      if (disposed || checking || flowSubmitRef.current) return;
      checking = true;
      try {
        const client = getSupabase();
        if (!client) return;
        const { data, error } = await client.functions.invoke<FlowSceneJob & { error?: string }>(
          "story-flow-scene", { body: { action: "scene-status" } });
        if (disposed || error || !data || data.error) return;
        if (!data.jobId) { setFlowJob(null); return; }
        // A terminal failure from a previous visit is historical. Do not
        // show it again on page reload or when revisiting Histórias.
        if (data.status === "failed") {
          // The server uses 'failed' only after it has confirmed Chrome
          // shutdown. Keep the failure in logs, not as a stale ENCERRAR button.
          if (flowLastReportedStatusRef.current !== data.jobId + ":failed") {
            flowLastReportedStatusRef.current = data.jobId + ":failed";
            if (flowStartedThisVisitRef.current)
              addFlowLog("Treinamento interrompido e Chrome encerrado: " +
                (data.reason || "unknown"));
          }
          flowDismissedJobIdRef.current = data.jobId;
          try { window.localStorage.setItem("mv-story-flow-dismissed-" + owner, data.jobId); }
          catch { /* Private browsing may disable local storage. */ }
          // Historical failed jobs must not hide a freshly opened Chrome.
          // They describe past video work, not the current browser state.
          setFlowJob(null);
          setFlowStatusError("");
          return;
        }
        if (FLOW_JOB_ACTIVE.has(data.status) && data.status !== "closing_failed")
          flowStartedThisVisitRef.current = true;
        const reportKey = data.jobId + ":" + data.status + ":" +
          String(data.attempt || 0) + ":" + (data.reason || "");
        if (flowLastReportedStatusRef.current !== reportKey) {
          flowLastReportedStatusRef.current = reportKey;
          const labels: Record<string,string> = {
            starting: "Treinamento A: preparação no navegador em andamento.",
            running: "Geração confirmada; monitor aguardando o novo vídeo" +
              (data.attempt ? " (checagem " + data.attempt + ")." : "."),
            downloading: "Treinamento B: download do vídeo em andamento.",
            saving: "MP4 recebido; salvando arquivo privado no Meu Vendedor.",
            completed: "MP4 salvo e navegador encerrado.",
            closing_failed: "O Chrome não confirmou o encerramento.",
            failed: "Falha na tarefa: " + (data.reason || "unknown"),
          };
          addFlowLog(labels[data.status] || "Estado: " + data.status);
        }
        setFlowJob(data);
        if (data.status === "saving" && flowSaveRef.current !== data.jobId) {
          const saveIfClaimed = async () => {
            if (flowSaveRef.current === data.jobId) return;
            flowSaveRef.current = data.jobId;
          let storagePath = "";
          let uploaded = false;
          try {
            const { data: video, error: transferError } = await client.functions.invoke<Blob>(
              "story-flow-scene", { body: { action: "video-file", jobId: data.jobId } });
            if (transferError || !(video instanceof Blob) || video.size < 16 ||
                video.size > 100_000_000 ||
                video.type.split(";")[0] !== "application/octet-stream")
              throw new Error("video_transfer_failed");
            const { data: already, error: checkError } = await client.from("mv_story_clips")
              .select("storage_path").eq("user_id", owner).eq("project_id", data.projectId)
              .eq("scene_number", data.sceneNumber).maybeSingle();
            if (checkError || already) throw new Error("scene_video_already_exists");
            storagePath = owner + "/" + data.projectId + "/scene-" +
              data.sceneNumber + "/" + data.jobId + ".mp4";
            const { error: uploadError } = await client.storage.from("mv-story-clips")
              .upload(storagePath, new Blob([video], { type: "video/mp4" }), {
                contentType: "video/mp4", upsert: false, cacheControl: "3600",
              });
            if (uploadError) throw new Error("video_transfer_failed");
            uploaded = true;
            const { error: rowError } = await client.from("mv_story_clips").insert({
              user_id: owner, project_id: data.projectId,
              scene_number: data.sceneNumber, storage_path: storagePath, approved: false,
            });
            if (rowError) throw new Error("scene_video_not_saved");
            uploaded = false; // Permanent video now referenced by its DB row.
            const { data: done, error: finishError } = await client.functions.invoke<{
              status?: string; closed?: boolean; error?: string
            }>("story-flow-scene", { body: { action: "finish-scene", jobId: data.jobId } });
            if (finishError || !done?.closed) throw new Error(done?.error || "browser_close_failed");
            if (!disposed) {
              setFlowReady(false);
              setFlowViewerUrl("");
              setFlowStatusError("");
              if (flowCurrentProjectRef.current === data.projectId)
                void clipSavedRef.current(data.projectId, data.sceneNumber);
              setFlowJob({ ...data, status: "completed" });
              addFlowLog("MP4 persistido na cena e Chrome encerrado com confirmação.");
              if (flowCurrentProjectRef.current !== data.projectId)
                setMessage("Vídeo da cena " + data.sceneNumber + " salvo no Meu Vendedor.");
            }
          } catch (cause) {
            if (uploaded && storagePath)
              await client.storage.from("mv-story-clips").remove([storagePath]);
            await client.functions.invoke("story-flow-scene", {
              body: { action: "abort-scene", jobId: data.jobId },
            }).catch(() => undefined);
            if (!disposed) {
              setFlowReady(false);
              setFlowViewerUrl("");
              addFlowLog("Erro na transferência do MP4: " + (cause instanceof Error ? cause.message : "video_transfer_failed"));
              setFlowStatusError(flowErrorMessage(
                cause instanceof Error ? cause.message : "video_transfer_failed"));
            }
          }
          };
          // Browser Web Locks keep two open tabs from attempting the same
          // private MP4 transfer at once. The DB still enforces one generation.
          if (navigator.locks) {
            await navigator.locks.request("mv-story-flow-save-" + data.jobId,
              { ifAvailable: true }, async lock => {
                if (lock) await saveIfClaimed();
              });
          } else {
            await saveIfClaimed();
          }
        } else if (data.status === "failed" || data.status === "closing_failed") {
          setFlowReady(false);
          setFlowViewerUrl("");
          setFlowStatusError(flowErrorMessage(data.reason));
        }
      } finally { checking = false; }
    }
    void check();
    const handle = window.setInterval(() => { void check(); }, 4000);
    return () => { disposed = true; window.clearInterval(handle); };
  }, [user?.id, addFlowLog]);

  async function sendSceneToEditor(sceneNumber: number) {
    const clip = storyClips[sceneNumber];
    if (project && clip) await transferSceneToEditor(project.id, clip);
  }

  async function transferSceneToEditor(projectId: string, clip: StoryClip) {
    if (!user || flowCurrentProjectRef.current !== projectId || editorTransfers.current.has(clip.storage_path)) return;
    const stamp = ++editorRequestSequence.current;
    const openSequence = projectOpenSequence.current;
    const isCurrentProject = () => openSequence === projectOpenSequence.current
      && flowCurrentProjectRef.current === projectId;
    editorTransfers.current.add(clip.storage_path);
    setEditorExporting(clip.scene_number);
    setVideoEditorOpen(true);
    setStage("roteiro");
    setViewingFlowScene(null);
    setEditorScrollRequest(stamp);
    setError("");
    setMessage("Enviando a cena " + clip.scene_number + " ao editor…");
    try {
      const id = await exportStoryClip(projectId, user.id, clip.storage_path, clip.scene_number);
      if (isCurrentProject()) {
        setEditorImports(current => current.some(item => item.id === id)
          ? current : [...current, { projectId, id, stamp }]);
        setMessage("Cena " + clip.scene_number + " salva no Drive.");
      }
    } catch (cause) {
      if (isCurrentProject()) {
        setMessage("");
        setError("A cena " + clip.scene_number + " está gravada. Para tentar enviar de novo, use Cenas gravadas no editor. " + plainError(cause));
      }
    } finally {
      editorTransfers.current.delete(clip.storage_path);
      if (isCurrentProject()) setEditorExporting(current => current === clip.scene_number ? null : current);
    }
  }

  async function downloadStoryClip(sceneNumber: number) {
    if (!project || !user) return;
    const clip = storyClips[sceneNumber];
    if (!clip) return;
    const client = getSupabase(); if (!client) return;
    const { data, error } = await client.storage.from("mv-story-clips").download(clip.storage_path);
    if (error || !data) { setError("Não foi possível baixar o vídeo da cena " + sceneNumber + "."); return; }
    const url = URL.createObjectURL(data);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "historia-cena-" + sceneNumber + ".mp4";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function deleteStoryClip(sceneNumber: number) {
    if (!project || !user || busy) return;
    const clip = storyClips[sceneNumber];
    if (!clip || !clip.storage_path.startsWith(user.id + "/")) return;
    if (!window.confirm("Excluir definitivamente o vídeo da cena " + sceneNumber + "? Faça o download antes, se quiser guardar uma cópia.")) return;
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError("");
    try {
      const { error: removeError } = await client.storage.from("mv-story-clips").remove([clip.storage_path]);
      if (removeError) throw new Error("Falha ao excluir o arquivo MP4.");
      const { error: rowError } = await client.from("mv_story_clips").delete()
        .eq("user_id", user.id).eq("project_id", project.id)
        .eq("scene_number", sceneNumber).eq("storage_path", clip.storage_path);
      if (rowError) throw new Error("Arquivo excluído, mas o registro não foi removido. Atualize a página e tente novamente.");
      setStoryClips(current => { const next = {...current}; delete next[sceneNumber]; return next; });
      setMessage("Vídeo da cena " + sceneNumber + " excluído.");
    } catch (error) { setError(plainError(error)); }
    finally { setBusy(false); }
  }
  const projectOpenSequence = useRef(0);
  async function openProject(selected: Project, startAtFirstScene = false) {
    if (!user) return;
    const openSequence = ++projectOpenSequence.current;
    const savedPlatform = selected.narrative_plan?.productionPlatform;
    const promptPlatform = savedPlatform ?? "youtube-create";
    setPlatform(promptPlatform);
    setSelectedPlatformByScene({});
    setScenePromptDrafts({});
    setPrompts([]);
    setCharacterImageUrls({});
    setStoryClips({});
    setSceneDialogueDrafts({}); setSceneCharacterDrafts({});
    setCharacterNameDrafts({}); setImageNames({}); setImagePrompts({});
    setVideoEditorOpen(false);
    setEditorImports([]);
    setEditorExporting(null);
    setEditorScrollRequest(0);
    setError(""); setProject(selected); setActiveTopic(null); setPublishDescription(""); setExpandedScene(startAtFirstScene ? 1 : Math.max(1, selected.scenes.reduce((last, s) => s.action?.trim() && s.setting?.trim() ? s.number : last, 1))); setSceneWorkbenchStep("roteiro"); setStage("roteiro");
    const client = getSupabase(); if (!client) return;
    void refreshStoryClips(selected.id);
    const promptResult = await client.from("mv_story_prompts").select("scene_number,prompt,platform")
      .eq("user_id", user.id).eq("project_id", selected.id).eq("platform", promptPlatform).order("scene_number");
    if (selected.topic_id) {
      const { data: sourceTopic } = await client.from("mv_story_topics")
        .select("id,user_id,subject,title,synopsis,genre,character_style,saved")
        .eq("id", selected.topic_id).eq("user_id", user.id).maybeSingle();
      if (openSequence !== projectOpenSequence.current) return;
      if (sourceTopic) { setActiveTopic(sourceTopic as Topic); setPublishDescription(sourceTopic.synopsis); }
    }
    if (selected.characters?.length) {
      const client2 = getSupabase();
      if (client2) {
        const signed = await Promise.all(selected.characters.filter(ch => ch.referenceImagePath).map(async ch => {
          const { data: image } = await client2.storage.from("mv-story-images").createSignedUrl(ch.referenceImagePath!, 600);
          return [ch.referenceImagePath!, image?.signedUrl || ""] as const;
        }));
        if (openSequence !== projectOpenSequence.current) return;
        setCharacterImageUrls(Object.fromEntries(signed.filter(([,url])=>url)));
      }
    }
    const { data: allPrompts } = await client.from("mv_story_prompts").select("scene_number,platform,prompt")
      .eq("project_id", selected.id).eq("user_id", user.id);
    if (openSequence !== projectOpenSequence.current) return;
    setScenePromptDrafts(Object.fromEntries((allPrompts || []).map(p => [promptKey(p.scene_number,p.platform as Platform),p.prompt])));
    setPrompts((promptResult.data || []).map(p => ({ scene: p.scene_number as number, text: p.prompt as string, platform: p.platform as Platform })));
  }
  async function uploadCharacterBatch(files: FileList | null) {
    if (!files?.length || !project || !user || busy || project.status !== "draft") return;
    const list = Array.from(files);
    if (list.length > 20) return setError("Envie no máximo 20 imagens por seleção.");
    if (list.some(file => !["image/png","image/jpeg","image/webp"].includes(file.type) ||
      file.size > 10 * 1024 * 1024))
      return setError("Cada imagem precisa ser PNG, JPG ou WebP com até 10 MB.");
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError(""); setMessage("");
    // Preserve previously linked images; associate new images with unassigned characters first.
    const characters = [...project.characters];
    let completed = 0;
    try {
      for (const file of list) {
        const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
        const path = user.id + "/library/" + (project.character_style || "nao_definido") + "/" + crypto.randomUUID() + "." + ext;
        const { error: upError } = await client.storage.from("mv-story-images")
          .upload(path, file, { contentType: file.type, upsert: false });
        if (upError) throw new Error("Falha ao enviar " + file.name + ".");
        const emptyIndex = characters.findIndex(ch => !ch.referenceImagePath);
        const basename = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 85);
        const title = emptyIndex >= 0 ? characters[emptyIndex].name : basename || "Personagem";
        const description = emptyIndex >= 0 ? characters[emptyIndex].visual : "";
        const voice = emptyIndex >= 0 ? characters[emptyIndex].voice : "";
        // A stable, unique library title avoids silently overwriting an existing image.
        const libraryName = (title.slice(0, 78) + " " + crypto.randomUUID().slice(0, 6)).slice(0, 100);
        let visualIdentity:string|undefined;try{visualIdentity=(await recognizeUploadedCharacter(file,libraryName)).visualIdentity;}catch(e){console.warn("story_visual_identity_pending",e);}
        const { error: libError } = await client.from("mv_story_characters").insert({
          user_id: user.id, name: libraryName, description, voice,
          image_prompt: description, storage_path: path,profile:normalizeCharacterProfile({visualIdentity}),
        });
        if (libError) throw new Error("Imagem enviada, mas falhou ao registrar " + file.name + " na biblioteca.");
        if (emptyIndex >= 0) {
          characters[emptyIndex] = { ...characters[emptyIndex], referenceImagePath: path,
            referenceImagePrompt: description,profile:normalizeCharacterProfile({...characters[emptyIndex].profile,visualIdentity}) };
          const { error: saveError } = await client.from("mv_story_projects")
            .update({ characters, updated_at: new Date().toISOString() })
            .eq("id", project.id).eq("user_id", user.id);
          if (saveError) throw new Error("Imagem salva, mas não foi possível vincular " + file.name + " ao roteiro.");
          setProject(prev => prev?.id === project.id ? { ...prev, characters: [...characters] } : prev);
        }
        completed++;
        setSceneProgress("Imagens salvas: " + completed + "/" + list.length);
      }
      setMessage(completed + " imagens enviadas. As primeiras foram vinculadas aos personagens sem referência; as demais estão na biblioteca.");
    } catch(e) { setError(plainError(e) + " " + completed + " imagem(ns) já salva(s)."); }
    finally { await loadCharacterLibrary(); setBusy(false); setSceneProgress(""); }
  }
  async function uploadReference(characterIndex: number, file?: File) {
    if (!file || !user || !project || project.status !== "draft") return;
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024)
      return setError("Use PNG, JPG ou WebP de até 10 MB.");
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError("");
    try {
      await checkImageNameAvailable(imageNames[characterIndex]?.trim() || project.characters[characterIndex].name);
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = user.id + "/library/" + (project.character_style || "nao_definido") + "/" + crypto.randomUUID() + "." + ext;
      const { error: uploadError } = await client.storage.from("mv-story-images")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw new Error("Falha ao enviar referência visual privada.");
      const name = imageNames[characterIndex]?.trim() || project.characters[characterIndex]?.name;
      await persistCharacterImage(characterIndex, path, imagePrompts[characterIndex] || project.characters[characterIndex].visual, name);
    } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  }

  async function generateTopics() {
    if (!user) return setError("Faça login em Conta e conexões antes de gerar temas.");
    if (subject.trim().length < 2) return setError("Informe um tema com pelo menos 2 caracteres antes de gerar.");
    if (!characterStyle) return setError("Escolha o tipo de personagem antes de gerar os temas.");
    setBusy(true); setError(""); setMessage(""); setProgress(0);
    const normalizedSubject = subject.trim();
    const known = new Set([...topics.filter(t => t.subject === normalizedSubject && t.character_style === characterStyle).map(t => t.title.toLowerCase()),
      ...draftTopics.filter(t => t.subject === normalizedSubject && t.character_style === characterStyle).map(t => t.title.toLowerCase())]);
    try {
      // One click = one Gemini topics request. Script generation uses Gemini separately.
      const result = await invokeStory("topics", {
        subject: normalizedSubject, genre, characterStyle, count: requested,
        excludedTitles: [...known].slice(-30),
      }) as { topics: { title: string; genre: string; synopsis: string }[] };
      if (!Array.isArray(result.topics)) throw new Error("A IA não retornou uma lista válida.");
      const fresh = result.topics.filter(t => t.title && !known.has(t.title.toLowerCase()));
      if (!fresh.length) throw new Error("O Gemini repetiu os temas. Tente outro assunto ou gênero.");
      const batch = fresh.map(t => ({
        localId: crypto.randomUUID(), subject: normalizedSubject, title: t.title,
        synopsis: t.synopsis, genre: t.genre, character_style: characterStyle,
      }));
      setDraftTopics(previous => [...previous, ...batch]);
      setProgress(batch.length);
      setMessage(batch.length + " temas na caixa de revisão. " +
        (batch.length < requested ? "Resposta parcial: não foram feitas solicitações adicionais. " : "") +
        "Salve os que desejar.");
    } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  }
  async function saveDraftTopics(items: TopicDraft[]) {
    if (!user || !items.length) return;
    const client = getSupabase(); if (!client) return;
    setSavingTopic(items.length === 1 ? items[0].localId : "all"); setError("");
    try {
      const rows = items.map(t => ({ user_id: user.id, subject: t.subject, title: t.title,
        synopsis: t.synopsis, genre: t.genre, character_style: t.character_style, saved: true }));
      // Divide também a gravação para evitar limites de tamanho de uma única requisição.
      for (let i = 0; i < rows.length; i += 50) {
        const { error: dbError } = await client.from("mv_story_topics").upsert(rows.slice(i, i + 50),
          { onConflict: "user_id,subject,title,character_style", ignoreDuplicates: true });
        if (dbError) throw new Error("Não foi possível salvar todos os temas; os lotes anteriores foram mantidos.");
      }
      const ids = new Set(items.map(t => t.localId));
      setDraftTopics(previous => previous.filter(t => !ids.has(t.localId)));
      await loadTopics();
      setMessage(items.length + " tema(s) enviado(s) à biblioteca.");
    } catch (e) { setError(plainError(e)); await loadTopics(); }
    finally { setSavingTopic(null); }
  }
  async function toggleSaved(topic: Topic) {
    const client = getSupabase(); if (!client || !user) return;
    const { error: dbError } = await client.from("mv_story_topics").update({ saved: !topic.saved }).eq("id", topic.id).eq("user_id", user.id);
    if (dbError) setError("Não foi possível alterar o favorito.");
    else setTopics(old => old.map(t => t.id === topic.id ? { ...t, saved: !t.saved } : t));
  }
  function toggleTopicSelection(topicId: string) {
    setSelectedTopicIds(current => current.includes(topicId)
      ? current.filter(id => id !== topicId) : [...current, topicId]);
  }
  async function deleteSelectedTopics() {
    if (!user || busy || deletingTopics) return;
    const visibleIds = new Set(visibleTopics.map(topic => topic.id));
    const ids = [...new Set(selectedTopicIds)].filter(id => visibleIds.has(id) &&
      topics.some(topic => topic.id === id && topic.user_id === user.id));
    if (!ids.length) return setError("Marque pelo menos um tema visível para excluir.");
    if (!window.confirm("Excluir definitivamente " + ids.length + " tema(s)? Roteiros já criados permanecerão salvos, sem o vínculo com o tema excluído.")) return;
    const client = getSupabase(); if (!client) return setError("Supabase indisponível.");
    setDeletingTopics(true); setError(""); setMessage("");
    let deletedCount = 0;
    try {
      for (let index = 0; index < ids.length; index += 50) {
        const batch = ids.slice(index, index + 50);
        const { data: deleted, error: deleteError } = await client.from("mv_story_topics")
          .delete().eq("user_id", user.id).in("id", batch).select("id");
        if (deleteError) throw new Error("Falha ao excluir o lote de temas.");
        const deletedIds = (deleted || []).map(row => row.id as string);
        if (deletedIds.length !== batch.length)
          throw new Error("Nem todos os temas do lote foram removidos.");
        deletedCount += deletedIds.length;
        setTopics(current => current.filter(topic => !deletedIds.includes(topic.id)));
        setSelectedTopicIds(current => current.filter(id => !deletedIds.includes(id)));
      }
      setMessage(deletedCount + " tema(s) excluído(s). Os roteiros existentes foram preservados.");
    } catch (e) {
      setError(plainError(e) + " " + deletedCount + " tema(s) removido(s) antes da falha.");
    } finally {
      await Promise.all([loadTopics(), loadProjects()]);
      setDeletingTopics(false);
    }
  }

  function prepareProjectDeletion() {
    setProjectDeletionError("");
    setProjectDeletionNotice("");
    if (deletingProjects) return;
    if (busy) {
      setProjectDeletionError("Há outra operação em andamento. Conclua ou encerre a geração atual antes de excluir roteiros.");
      return;
    }
    if (!user) {
      setProjectDeletionError("Faça login para excluir roteiros.");
      return;
    }
    const ids = [...new Set(selectedProjectIds)].filter(id =>
      projects.some(saved => saved.id === id && saved.user_id === user.id));
    if (!ids.length) {
      setProjectDeletionError("Marque pelo menos um roteiro salvo na lista.");
      return;
    }
    // Confirma diretamente no clique, sem depender de um segundo botão oculto na lista.
    if (!window.confirm("Excluir definitivamente " + ids.length + " roteiro(s) selecionado(s)? Esta ação não pode ser desfeita.")) return;
    void deleteSelectedProjects(ids);
  }

  async function deleteSelectedProjects(requestedIds: string[] = pendingProjectDeletion) {
    if (deletingProjects) return;
    if (!user) {
      setProjectDeletionError("Faça login para excluir roteiros.");
      return;
    }
    if (busy) {
      setProjectDeletionError("Existe outra operação em andamento. Tente novamente após concluí-la.");
      return;
    }
    const ids = requestedIds.filter(id =>
      projects.some(saved => saved.id === id && saved.user_id === user.id) &&
      selectedProjectIds.includes(id));
    if (!ids.length || ids.length !== requestedIds.length) {
      setPendingProjectDeletion([]);
      setProjectDeletionError("A seleção mudou. Marque os roteiros novamente e confirme a exclusão.");
      return;
    }
    const client = getSupabase();
    if (!client) {
      setProjectDeletionError("Não foi possível conectar ao Supabase.");
      return;
    }
    setDeletingProjects(true);
    setProjectDeletionError(""); setProjectDeletionNotice("");
    let removed = 0;
    try {
      // Postgres cascades prompt, clip and job records; this UI never deletes MP4 objects.
      for (let i = 0; i < ids.length; i += 30) {
        const batch = ids.slice(i, i + 30);
        const { data: deleted, error: deleteError } = await client.from("mv_story_projects")
          .delete().eq("user_id", user.id).in("id", batch).select("id");
        if (deleteError) throw new Error(deleteError.message || "O Supabase recusou a exclusão.");
        const removedIds = (deleted || []).map(row => row.id as string);
        removed += removedIds.length;
        setProjects(current => current.filter(saved => !removedIds.includes(saved.id)));
        setSelectedProjectIds(current => current.filter(id => !removedIds.includes(id)));
        if (project && removedIds.includes(project.id)) {
          setProject(null); setPrompts([]); setStoryClips({});
          setStage("temas");
        }
        if (removedIds.length !== batch.length)
          throw new Error("O Supabase não confirmou a exclusão de todos os roteiros. Verifique a lista atualizada.");
      }
      const note = removed + " roteiro(s) excluído(s) com sucesso. Os arquivos MP4 já baixados ou publicados não foram alterados.";
      setProjectDeletionNotice(note);
      setMessage(note);
    } catch (cause) {
      const reason = plainError(cause) +
        (removed ? " " + removed + " roteiro(s) já excluído(s)." : "");
      setProjectDeletionError(reason);
    } finally {
      setPendingProjectDeletion([]);
      try { await loadProjects(); }
      catch { setProjectDeletionError("Falha ao atualizar a lista de roteiros. Atualize a página para conferir os registros."); }
      setDeletingProjects(false);
    }
  }

  function queueCastImages(files: FileList | null) {
    if (!files) return;
    setCastUploadQueue(current => [...current, ...Array.from(files).map(file => ({
      id: crypto.randomUUID(), file,
      name: file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 100),
    }))]);
  }
  async function imagePreviewForAnalysis(file: File): Promise<{ mimeType: string; data: string }> {
    const bitmap = await createImageBitmap(file);
    try {
      const ratio = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Não foi possível preparar uma prévia da imagem.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.80);
      return { mimeType: "image/jpeg", data: jpeg.slice(jpeg.indexOf(",") + 1) };
    } finally { bitmap.close(); }
  }
  async function recognizeUploadedCharacter(file: File, name: string) {
    const preview = await imagePreviewForAnalysis(file);
    return await invokeStory("analyze_character", { name, ...preview }) as {
      visual: string; imagePrompt: string; role: string; visualIdentity?:string;
    };
  }
  async function savePreScriptCharacters() {
    if (!user || busy || !castUploadQueue.length) return;
    const uploadStyle = characterStyle || "nao_definido";
    const names = castUploadQueue.map(item => item.name.trim());
    if (names.some(name => !name || name.length > 100) ||
      new Set(names.map(name => name.toLocaleLowerCase("pt-BR"))).size !== names.length)
      return setError("Informe nomes diferentes para todas as imagens.");
    if (castUploadQueue.some(({file}) => !["image/jpeg","image/png","image/webp"].includes(file.type) ||
        file.size > 10 * 1024 * 1024))
      return setError("Use imagens PNG, JPG ou WebP de até 10 MB.");
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError(""); let saved = 0;
    try {
      for (const item of castUploadQueue) {
        await checkImageNameAvailable(item.name);
        const ext = item.file.type === "image/png" ? "png" : item.file.type === "image/webp" ? "webp" : "jpg";
        const path = user.id + "/library/" + uploadStyle + "/" + crypto.randomUUID() + "." + ext;
        const { error: uploadError } = await client.storage.from("mv-story-images")
          .upload(path, item.file, { contentType: item.file.type, upsert: false });
        if (uploadError) throw new Error("Falha ao enviar " + item.name + ".");
        // Visual analysis is best effort: an API quota/timeout must not lose an uploaded image.
        let recognition: { visual: string; imagePrompt: string; role: string; visualIdentity?:string } | null = null;
        try {
          setSceneProgress("Identificando " + item.name + " pela imagem...");
          recognition = await recognizeUploadedCharacter(item.file, item.name);
        } catch (analysisError) {
          console.warn("story_character_image_analysis_unavailable", analysisError instanceof Error ? analysisError.message : "unknown");
        }
        const fallback = "Personagem " + item.name + " conforme imagem de referência privada salva. Não inventar roupas, cores ou acessórios não verificados.";
        const { data, error: dbError } = await client.from("mv_story_characters").insert({
          user_id: user.id, name: item.name,
          description: (recognition?.visual || fallback).slice(0, 1200),
          voice: "", profile:normalizeCharacterProfile({visualIdentity:recognition?.visualIdentity}),
          image_prompt: (recognition?.imagePrompt || recognition?.visual || fallback).slice(0, 1600),
          storage_path: path,
        }).select("id").single();
        if (dbError || !data) {
          await client.storage.from("mv-story-images").remove([path]);
          throw new Error("A imagem de " + item.name + " foi enviada, mas o cadastro falhou.");
        }
        saved++;
        setCastUploadQueue(queue => queue.filter(p => p.id !== item.id));
        setSelectedCastIds(current => current.includes(data.id as string) ? current : [...current, data.id as string]);
      }
      await loadCharacterLibrary();
      setMessage(saved + " imagem(ns) salva(s) na biblioteca. As descrições identificadas serão usadas nos roteiros e prompts; se o Gemini não analisar alguma foto, será usada a imagem de referência.");
    } catch(e) {
      await loadCharacterLibrary();
      setError(plainError(e) + " " + saved + " imagem(ns) já salva(s).");
    } finally { setBusy(false); setSceneProgress(""); }
  }
  async function deleteLibraryCharacter(entry: LibraryCharacter) {
    if (!user || busy) return;
    if (!window.confirm("Excluir a imagem de " + entry.name + " da biblioteca?")) return;
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError("");
    try {
      const { data: projects, error: projectError } = await client.from("mv_story_projects")
        .select("id,characters").eq("user_id", user.id);
      if (projectError) throw new Error("Não foi possível verificar os roteiros existentes. Imagem preservada.");
      if ((projects || []).some(row => Array.isArray(row.characters) &&
          row.characters.some((ch: Character) => ch.referenceImagePath === entry.storage_path)))
        throw new Error("Imagem usada por um roteiro salvo. Troque a referência no roteiro antes de excluir.");
      if (!entry.storage_path.startsWith(user.id + "/library/"))
        throw new Error("Caminho privado inválido; imagem preservada.");
      const { data: removed, error: deleteError } = await client.from("mv_story_characters")
        .delete().eq("id", entry.id).eq("user_id", user.id).select("id");
      if (deleteError || !removed?.length) throw new Error("Não foi possível excluir a imagem.");
      setSelectedCastIds(current => current.filter(id => id !== entry.id));
      await loadCharacterLibrary();
      const { error: storageError } = await client.storage.from("mv-story-images").remove([entry.storage_path]);
      setMessage(storageError
        ? "Imagem removida da biblioteca, mas o arquivo privado ainda precisa ser limpo."
        : "Imagem excluída.");
    } catch(e) { setError(plainError(e)); }
    finally { setBusy(false); }
  }
  // Generated image variants carry an 8-character storage suffix, not part of the story character name.
  const castDisplayName = (name: string) => name.replace(/ [0-9a-f]{6,8}$/i, "").trim();
  function selectedCastForStyle(style: StoryCharacterStyle): Character[] {
    const chosen = selectedCastIds.map(id => characterLibrary.find(entry => entry.id === id)).filter(
      (entry): entry is LibraryCharacter => Boolean(entry));
    if (chosen.length < 1 || chosen.length !== selectedCastIds.length)
      throw new Error("Selecione personagens salvos antes de gerar o roteiro.");
    // Saved character identity is independent of the selected story genre or visual style.
    if (new Set(chosen.map(entry => castDisplayName(entry.name).toLocaleLowerCase("pt-BR"))).size !== chosen.length)
      throw new Error("Os personagens selecionados precisam ter nomes diferentes.");
    return chosen.map(entry => ({
      name: castDisplayName(entry.name), role: entry.description.trim() ? "Personagem visual da história" : "Personagem da história",
      visual: (entry.image_prompt.trim() || entry.description.trim() || ("Personagem " + castDisplayName(entry.name) + " conforme imagem de referência salva")).slice(0, 1100),
      voice: profileVoice(entry.profile) || entry.voice.trim() || "Voz expressiva em português brasileiro",
       profile: normalizeCharacterProfile(entry.profile),
      referenceImagePath: entry.storage_path,
      referenceImagePrompt: (entry.image_prompt.trim() || entry.description.trim()).slice(0, 1200),
    }));
  }
  async function resolveSelectedCast(style: StoryCharacterStyle): Promise<Character[]> {
    const cast = selectedCastForStyle(style);
    const client = getSupabase();
    if (!client || !user) return cast;
    // Repair legacy images whose database rows were created before image analysis existed.
    for (let index = 0; index < selectedCastIds.length; index++) {
      const entry = characterLibrary.find(ch => ch.id === selectedCastIds[index]);
      if (!entry || (entry.image_prompt.trim() && entry.description.trim() && !/conforme imagem de referência (?:privada )?salva/i.test(entry.image_prompt+" "+entry.description))) continue;
      try {
        const { data: imageBlob, error: downloadError } = await client.storage.from("mv-story-images").download(entry.storage_path);
        if (downloadError || !imageBlob) continue;
        const file = new File([imageBlob], entry.name + ".jpg", { type: imageBlob.type || "image/jpeg" });
        setSceneProgress("Identificando a imagem de " + cast[index].name + "...");
        const analysis = await recognizeUploadedCharacter(file, cast[index].name);
        if (!analysis.visual.trim() || !analysis.imagePrompt.trim()) continue;
        const { error: updateError } = await client.from("mv_story_characters")
          .update({ description: analysis.visual.slice(0, 1200),
            image_prompt: analysis.imagePrompt.slice(0, 1600), updated_at: new Date().toISOString() })
          .eq("id", entry.id).eq("user_id", user.id);
        if (updateError) continue;
        cast[index] = { ...cast[index],
          visual: analysis.imagePrompt.slice(0, 1100),
          referenceImagePrompt: analysis.imagePrompt.slice(0, 1200) };
        setCharacterLibrary(old => old.map(ch => ch.id === entry.id
          ? { ...ch, description: analysis.visual, image_prompt: analysis.imagePrompt } : ch));
      } catch (analysisError) {
        console.warn("story_legacy_character_analysis_unavailable",
          analysisError instanceof Error ? analysisError.message : "unknown");
      }
    }
    setSceneProgress("");
    const unresolved = cast.filter(ch => !ch.visual.trim() || /conforme imagem de referência (?:privada )?salva/i.test(ch.visual));
    if (unresolved.length) throw new Error("Análise visual ainda não validada: " + unresolved.map(ch=>ch.name).join(", ") + ". A história não será gerada sem a ficha. Confira a cota Gemini ou a imagem cadastrada.");
    return cast;
  }
  function toggleCastMember(id: string) {
    setSelectedCastIds(current => current.includes(id)
      ? current.filter(value => value !== id)
      : [...current, id]);
  }
  async function generateScript(topic: Topic, createNewVersion = false, sourceMode: StorySourceMode = "theme", sourceOverride?: string) {
    if (!productionPlatform) return setError("Escolha a plataforma de produção.");
    // Guard immediately: React state updates do not prevent very fast double clicks.
    if (!user || busy || startingScriptRef.current) return;
    const client = getSupabase(); if (!client) return setError("Supabase indisponível.");
    startingScriptRef.current = true;
    setBusy(true); setError(""); setMessage("");
    try {
      const selectedCharacters = await resolveSelectedCast(topic.character_style || "nao_definido");
      if (!createNewVersion) {
        // Always query Supabase, not the first 100 projects cached by the browser.
        // Fail closed on read errors: never spend Gemini tokens if the lookup failed.
        const { data: existing, error: lookupError } = await client.from("mv_story_projects")
          .select("id,user_id,topic_id,genre,character_style,title,status,characters,scenes,narrative_plan,director_verified_snapshot")
          .eq("user_id", user.id).eq("topic_id", topic.id)
          .order("updated_at", { ascending: false }).limit(1).maybeSingle();
        if (lookupError) throw new Error("Não foi possível verificar os roteiros salvos. Nenhum novo roteiro ou pedido de IA foi criado.");
        if (existing) {
          const previousCast = (existing as Project).characters || [];
          const castUnchanged = (existing as Project).narrative_plan?.productionPlatform === productionPlatform && ((existing as Project).narrative_plan?.youtubeDynamic ? (existing as Project).narrative_plan?.literaryTargetScenes===sceneCount : (existing as Project).scenes.length === sceneCount) && previousCast.length === selectedCharacters.length &&
            selectedCharacters.every((ch, i) => previousCast[i]?.name === ch.name &&
              previousCast[i]?.referenceImagePath === ch.referenceImagePath &&
              previousCast[i]?.visual === ch.visual && previousCast[i]?.voice===ch.voice && JSON.stringify(normalizeCharacterProfile(previousCast[i]?.profile))===JSON.stringify(normalizeCharacterProfile(ch.profile)));
          if (castUnchanged) {
            await openProject(existing as Project);
            setMessage("Roteiro com os mesmos personagens recuperado sem consumir tokens de IA.");
            return;
          }
          // New casting never silently reopens an old story with incompatible identities.
          setMessage("Elenco diferente identificado: será criada uma nova versão preservando o roteiro anterior.");
        }
      }
      // Persist the selected cast BEFORE inference so a provider failure keeps names and image references.
      const { data, error: dbError } = await client.from("mv_story_projects").insert({
        user_id: user.id, topic_id: topic.id, title: topic.title, genre: topic.genre,
        character_style: topic.character_style || "nao_definido",
        characters: selectedCharacters, scenes: makeEmptyStoryScenes(sceneCount), status: "draft",
        narrative_plan: { creativeVersion:1,durationSeconds:storyDuration,productionPlatform, sourceMode, ...(productionPlatform==="youtube-create"?{youtubeDynamic:true,literaryTargetScenes:sceneCount}:{}), ...flowTiming, source: sourceOverride || topic.synopsis || topic.title, conflict:"",cause:"",objective:"",setting:"",resolution:"",beats:[],continuityRules:[] },
      }).select("id,user_id,topic_id,genre,character_style,title,status,characters,scenes,narrative_plan,director_verified_snapshot").single();
      if (dbError || !data) throw new Error("Não foi possível iniciar o rascunho retomável.");
      setSceneDialogueDrafts({}); setSceneCharacterDrafts({}); setCharacterNameDrafts({}); setImageNames({}); setImagePrompts({});
      setActiveTopic(topic); projectOpenSequence.current++; setSelectedPlatformByScene({}); setPlatform(productionPlatform); setProject(data as Project); setPrompts([]); setExpandedScene(1); setSceneWorkbenchStep("roteiro"); setStage("roteiro");
      setPublishDescription(topic.synopsis);
      void loadProjects();
      setSceneProgress("Preparando história...");
      const finalScript = await generateFullScript(data as Project, topic.synopsis);
      setMessage(finalScript.status === "approved" ? "Roteiro pronto." : finalScript.scenes.every(s => s.action.trim() && s.setting.trim())
        ? finalScript.scenes.length + " cenas preparadas. Confira antes de aprovar."
        : "Blocos concluídos salvos. Continue os restantes quando desejar.");
    } catch (e) { setError(plainError(e)); }
    finally { startingScriptRef.current = false; setBusy(false); setSceneProgress(""); }
  }
  async function saveEpisodeFacts(saved:Project):Promise<void> {
    if(!user||saved.status!=="approved"||!saved.narrative_plan?.literaryStory||Array.isArray(saved.narrative_plan.episodeFacts))return;
    const client=getSupabase();if(!client)throw new Error("Supabase indisponível.");
    const result=await invokeStory("episode_facts",{projectId:saved.id}) as {facts:string[]};
    if(!Array.isArray(result.facts))throw new Error("Memória narrativa inválida.");
    // Re-read the owner row and preserve unrelated plan fields; no rewrite of the story.
    const {data:latest,error:readError}=await client.from("mv_story_projects").select("narrative_plan,updated_at,status").eq("id",saved.id).eq("user_id",user.id).single();
    if(readError||!latest||latest.status!=="approved"||latest.narrative_plan?.literaryStory!==saved.narrative_plan.literaryStory)throw new Error("História de origem alterada. Selecione-a novamente.");
    if(Array.isArray(latest.narrative_plan.episodeFacts))return;
    const plan={...latest.narrative_plan,episodeFacts:result.facts};
    const {data:updated,error:writeError}=await client.from("mv_story_projects").update({narrative_plan:plan,updated_at:new Date().toISOString()}).eq("id",saved.id).eq("user_id",user.id).eq("updated_at",latest.updated_at).eq("status","approved").select("id").maybeSingle();
    if(writeError||!updated)throw new Error("Não foi possível salvar a memória; selecione a história novamente.");
    setProjects(old=>old.map(p=>p.id===saved.id?{...p,narrative_plan:plan}:p));
    setProject(old=>old?.id===saved.id?{...old,narrative_plan:plan}:old);
  }

  async function beginContinuation(saved:Project){
    if(!user||busy||startingScriptRef.current||saved.status!=="approved"||!saved.narrative_plan?.literaryStory)return;
    const client=getSupabase();if(!client)return setError("Supabase indisponível.");
    startingScriptRef.current=true;setBusy(true);setError("");setMessage("");
    try{
      const {data:clips,error:clipError}=await client.from("mv_story_clips").select("scene_number,storage_path").eq("project_id",saved.id).eq("user_id",user.id);
      if(clipError||!saved.scenes.length||saved.scenes.some(scene=>!clips?.some(clip=>clip.scene_number===scene.number&&clip.storage_path)))throw new Error("Conclua e salve os vídeos deste episódio antes de criar a continuação.");
      setSceneProgress("Preparando memória da história...");
      await saveEpisodeFacts(saved);
      setParentEpisodeId(saved.id);setStoryMode("continuation");setStoryDuration(40);
      setStoryTitle(saved.title+" — Continuação");setStorySource("");
      setProductionPlatform(saved.narrative_plan.productionPlatform??"youtube-create");
      setFlowDurationSeconds(saved.narrative_plan.flowDurationSeconds);
      setCharacterStyle(saved.character_style==="nao_definido"?null:saved.character_style);
      setSelectedCastIds(characterLibrary.filter(entry=>saved.characters.some(c=>c.referenceImagePath===entry.storage_path)).map(entry=>entry.id));
      setStage("temas");setMessage("Contexto anterior carregado. Escolha o elenco e descreva o próximo acontecimento.");
    }catch(e){setError(plainError(e))}
    finally{startingScriptRef.current=false;setBusy(false);setSceneProgress("");}
  }

  async function createStoryFromText(automatic = false) {
    if (!productionPlatform) return setError("Escolha a plataforma de produção.");
    if (!user || busy || startingScriptRef.current || storyMode === "theme") return;
    const title = storyTitle.trim(), source = storySource.trim();
    if (title.length < 3 || source.length < 15) return setError("Informe título e texto da história.");
    const mode = storyMode;
    if(automatic && (productionPlatform!=="youtube-create" || mode!=="description"))return setError("Escolha YouTube Create e Minha história.");
    if(mode==="continuation"&&!parentEpisodeId)return setError("Escolha a história de origem.");
    const client = getSupabase(); if (!client) return setError("Supabase indisponível.");
    // Create a private project directly, without generating or duplicating topics.
    startingScriptRef.current = true;
    setBusy(true); setError(""); setMessage("");
    try {
      const style = characterStyle || "nao_definido";
      const characters = await resolveSelectedCast(style);
      if(mode==="import"){const missing=missingExplicitSpeakers(source,characters);if(missing.length)throw new Error("Personagens ausentes do elenco: "+missing.join(", ")+". Selecione todos antes de gerar.");}
      const {data,error:dbError} = await client.from("mv_story_projects").insert({
        user_id:user.id,title,genre,character_style:style,characters,
        scenes:makeEmptyStoryScenes(sceneCount),status:"draft",
        narrative_plan:{creativeVersion:1,durationSeconds:storyDuration,...(automatic?{autoProduction:{}}:{}),...(mode==="continuation"&&parentEpisodeId?{parentEpisodeId}:{}),productionPlatform,sourceMode:mode,source,...(productionPlatform==="youtube-create"?{youtubeDynamic:true,literaryTargetScenes:sceneCount}:{}),...flowTiming,conflict:"",cause:"",objective:"",setting:"",resolution:"",beats:[],continuityRules:[]},
      }).select("id,user_id,topic_id,genre,character_style,title,status,characters,scenes,narrative_plan,director_verified_snapshot").single();
      if(dbError || !data) throw new Error("Não foi possível salvar o projeto.");
      setActiveTopic(null); setPublishDescription(""); projectOpenSequence.current++; setSelectedPlatformByScene({}); setPlatform(productionPlatform); setProject(data as Project); setPrompts([]);
      setSceneDialogueDrafts({}); setSceneCharacterDrafts({}); setCharacterNameDrafts({});
      setImageNames({}); setImagePrompts({}); setExpandedScene(1); setSceneWorkbenchStep("roteiro"); setStage("roteiro");
      const working=await generateFullScript(data as Project);
      if(automatic){ if(autoStop.current)throw new Error("Produção pausada."); await continueAutoProduction(working); }
      void loadProjects();
    } catch(e) { setError(plainError(e)); void loadProjects(); }
    finally { startingScriptRef.current=false; setBusy(false); setSceneProgress(""); }
  }

  async function withAutoProduction(task:()=>Promise<void>) {
    if(!user||busy||autoLock.current)return;
    if(!navigator.locks){setError("Use um navegador atualizado para bloquear produção simultânea.");return;}
    autoLock.current=true;autoStop.current=false;setAutoRunning(true);setAutoProgress("Preparando produção automática");setError("");
    try{
      await navigator.locks.request("mv-hist-yt-"+user.id,{ifAvailable:true},async lock=>{
        if(!lock)throw new Error("Produção automática já ativa em outra aba.");
        await task();
      });
    }catch(e){setError(plainError(e));setAutoProgress("Pausada · progresso salvo");}
    finally{autoLock.current=false;setAutoRunning(false);setBusy(false);setSceneProgress("");}
  }

  async function continueAutoProduction(initial:Project) {
    if(!user||initial.narrative_plan?.productionPlatform!=="youtube-create"||!initial.narrative_plan.autoProduction)
      throw new Error("Produção automática indisponível.");
    const client=getSupabase();if(!client)throw new Error("Supabase indisponível.");
    setBusy(true);
    let working=initial;
    const guard=()=>{if(autoStop.current)throw new Error("Produção pausada. Retome a mesma história.");};
    if(working.status==="draft"){
      guard();setAutoProgress("Analisando roteiro");
      working=await generateFullScript(working);
      const attempts:Record<string,number>={};
      while(working.status==="draft"&&Object.keys(working.narrative_plan?.sceneReviews||{}).length){
        guard();
        const plan=working.narrative_plan!;
        const [key,issue]=Object.entries(plan.sceneReviews||{}).sort((a,b)=>Number(a[0])-Number(b[0]))[0];
        const number=Number(key);
        if(!Number.isInteger(number)||number<1||!issue.source)throw new Error("Revisão sem trecho isolado. Revise manualmente.");
        if((attempts[issue.source]||0)>=2)throw new Error("Cena "+number+" precisa de revisão manual; o texto está salvo.");
        attempts[issue.source]=(attempts[issue.source]||0)+1;
        const [current,promptsSaved,clipsSaved,flowSaved]=await Promise.all([
          client.from("mv_story_projects").select("updated_at,scenes,characters").eq("id",working.id).eq("user_id",user.id).eq("status","draft").single(),
          client.from("mv_story_prompts").select("scene_number").eq("project_id",working.id).eq("user_id",user.id).gte("scene_number",number),
          client.from("mv_story_clips").select("scene_number").eq("project_id",working.id).eq("user_id",user.id).gte("scene_number",number),
          client.from("mv_story_flow_jobs").select("scene_number").eq("project_id",working.id).eq("user_id",user.id).gte("scene_number",number),
        ]);
        if(current.error||promptsSaved.error||clipsSaved.error||flowSaved.error)throw new Error("Não foi possível verificar a revisão.");
        if(storyDirectorSignature(current.data.scenes,current.data.characters)!==storyDirectorSignature(working.scenes,working.characters))throw new Error("O roteiro foi alterado em outra aba.");
        const protectedScenes=[...(promptsSaved.data||[]),...(clipsSaved.data||[]),...(flowSaved.data||[])].map(row=>row.scene_number);
        if(protectedScenes.includes(number))throw new Error("Cena possui material salvo; revise manualmente.");
        setAutoProgress("Corrigindo cena "+number);
        const result=await invokeStory("adapt_story",{source:issue.source,sourceMode:"description",productionPlatform:"youtube-create",repairScene:true,allowSceneSplit:true,characters:working.characters}) as {scenes:Scene[];validated:boolean;review?:{sources:Record<string,string>}};
        guard();
        if(!result.validated||!result.scenes.length)continue;
        const parts=result.scenes.map((_,i)=>result.review?.sources[String(i+1)]||"");
        if(parts.some(part=>!part)||parts.join(" ").replace(/\s+/g," ").trim()!==issue.source.replace(/\s+/g," ").trim())continue;
        for(const scene of result.scenes)compileTechnicalPrompt("youtube-create",scene,working.characters);
        const scenes=replaceYoutubeScene(working.scenes,number,result.scenes,protectedScenes);
        const count=result.scenes.length;
        const sceneSources=shiftSceneMap(plan.sceneSources,number,count);
        parts.forEach((part,i)=>{sceneSources[String(number+i)]=part;});
        const nextPlan={...plan,sceneSources,sceneWarnings:shiftSceneMap(plan.sceneWarnings,number,count),sceneReviews:shiftSceneMap(plan.sceneReviews,number,count),acceptedSceneReviews:{...shiftSceneMap(plan.acceptedSceneReviews,number,count),[key]:{...issue,message:issue.message+" | decisão: retry automático"}}};
        delete nextPlan.sceneReviews[key];
        const saved=await client.from("mv_story_projects").update({scenes,narrative_plan:nextPlan,director_verified_snapshot:null,updated_at:new Date().toISOString()})
          .eq("id",working.id).eq("user_id",user.id).eq("status","draft").eq("updated_at",current.data.updated_at).select("id").maybeSingle();
        if(saved.error||!saved.data)throw new Error("Revisão mudou durante a execução. Retome.");
        working={...working,scenes,narrative_plan:nextPlan,director_verified_snapshot:null};setProject(working);
      }
      guard();
      if(working.status==="draft")working=await approveLiteraryScript(working);
    }
    if(working.status!=="approved")throw new Error("Aprove o roteiro antes da produção.");
    const prepared=working.scenes.map(scene=>{
      const prompt=compileTechnicalPrompt("youtube-create",scene,working.characters);
      const imagePaths=scene.characters.map(name=>working.characters.find(ch=>ch.name===name)?.referenceImagePath);
      if(imagePaths.some(path=>!path)||imagePaths.length>3)throw new Error("Cena "+scene.number+" sem referências completas.");
      return {number:scene.number,prompt,imagePaths:imagePaths as string[]};
    });
    let checkpoint=working.narrative_plan!.autoProduction!;
    const signature=storyDirectorSignature(working.scenes,working.characters);
    const checkpointKey=(cp:AutoCheckpoint)=>JSON.stringify([cp.scene,cp.jobId,cp.attempts,cp.renderId,cp.done,cp.driveId]);
    await runYoutubeAuto({
      client,owner:user.id,projectId:working.id,scenes:prepared,checkpoint,editor:callEditor,cancelled:()=>autoStop.current,report:setAutoProgress,
      save:async next=>{
        const fresh=await client.from("mv_story_projects").select("updated_at,narrative_plan,scenes,characters").eq("id",working.id).eq("user_id",user.id).eq("status","approved").single();
        if(fresh.error||!fresh.data||storyDirectorSignature(fresh.data.scenes,fresh.data.characters)!==signature||
          checkpointKey(fresh.data.narrative_plan?.autoProduction||{})!==checkpointKey(checkpoint))throw new Error("O projeto foi alterado. Reabra para retomar.");
        const narrative_plan={...fresh.data.narrative_plan,autoProduction:next} as NarrativePlan;
        const saved=await client.from("mv_story_projects").update({narrative_plan,updated_at:new Date().toISOString()})
          .eq("id",working.id).eq("user_id",user.id).eq("status","approved").eq("updated_at",fresh.data.updated_at).select("id").maybeSingle();
        if(saved.error||!saved.data)throw new Error("Não foi possível salvar o progresso.");
        checkpoint=next;working={...working,narrative_plan};setProject(working);
      },
    });
    await refreshStoryClips(working.id);
    setVideoEditorOpen(true);setMessage("Vídeo final salvo no Google Drive.");void loadProjects();
  }

  async function generateLiteraryScenes(working: Project): Promise<Project> {
    if (!user || !working.narrative_plan?.sourceMode || !working.narrative_plan.source) throw new Error("História de origem indisponível.");
    const client = getSupabase(); if (!client) throw new Error("Supabase indisponível.");
    let plan = working.narrative_plan;
    if (!plan.literaryStory) {
      setSceneProgress("Escrevendo história...");
      const literaryStory = plan.sourceMode === "import" ? plan.source : (await invokeStory("literary_story",{
        title:working.title,source:plan.source,productionPlatform:plan.productionPlatform,durationSeconds:plan.durationSeconds??40,characters:working.characters.map(c=>({name:c.name,role:c.role,profile:c.profile})),...(plan.parentEpisodeId?{parentEpisodeId:plan.parentEpisodeId}:{}),
      }) as {story:string}).story;
      if (!literaryStory || literaryStory.length>12000) throw new Error("História literária inválida.");
      plan = {...plan,literaryStory};
      const {data,error} = await client.from("mv_story_projects").update({narrative_plan:plan,updated_at:new Date().toISOString()})
        .eq("id",working.id).eq("user_id",user.id).eq("status","draft").select("id").maybeSingle();
      if(error || !data) throw new Error("Não foi possível salvar a história original.");
      working = {...working,narrative_plan:plan}; setProject(working);
    }
    {
      if(!plan.productionPlatform)throw new Error("Escolha a plataforma de produção.");
      if(plan.creativeVersion!==1 && working.scenes.some(s=>s.action.trim()||s.setting.trim()) && working.scenes.some(s=>!s.action.trim()||!s.setting.trim()))throw new Error("Rascunho antigo com cenas parciais: preserve as cenas existentes e complete manualmente ou crie uma nova versão.");
      plan={...plan,creativeVersion:1};
      if(stopSceneQueue.current)return working;
      if(Object.keys(plan.sceneReviews||{}).length){setMessage("Cenas preservadas. Resolva as pendências destacadas individualmente.");return working;}
      if(!working.scenes.length||working.scenes.some(s=>!s.action.trim()||!s.setting.trim())){
        const missing=missingExplicitSpeakers(plan.literaryStory||"",working.characters);
        if(missing.length)throw new Error("Personagens ausentes do elenco: "+missing.join(", ")+". Inclua os personagens antes de adaptar. A história original está salva.");
        const estimate=estimateStoryDuration(plan.literaryStory||"",plan.productionPlatform==="google-flow"?plan.flowDurationSeconds||8:10);
        if(estimate!==null&&estimate>(plan.durationSeconds??40))setMessage("Atenção: a história precisa de pelo menos cerca de "+estimate+" segundos de cenas, acima dos "+(plan.durationSeconds??40)+" segundos escolhidos. A adaptação pode gerar mais cenas para preservar o texto.");
        setSceneProgress("Adaptando história para vídeo...");
        const result=await invokeStory("adapt_story",{creativeVersion:1,source:plan.literaryStory,sourceMode:plan.sourceMode,productionPlatform:plan.productionPlatform,flowDurationSeconds:plan.flowDurationSeconds,characters:working.characters,reviewScenes:true}) as {scenes:Scene[];validated:boolean;review?:{issues:Record<string,SceneReview>;sources:Record<string,string>}};
        if((!result.validated&&!Object.keys(result.review?.issues||{}).length)||!Array.isArray(result.scenes)||!result.scenes.length||result.scenes.length>120||result.scenes.some((s,i)=>s.number!==i+1||((!s.action||!s.setting)&&result.review?.issues[String(i+1)]?.kind!=="technical")))throw new Error("Adaptação incompleta. A história original continua salva.");
        const scenes=result.scenes;
        plan={...plan,sceneReviews:result.review?.issues||{},sceneSources:result.review?.sources||{}};
        const {data,error}=await client.from("mv_story_projects").update({scenes,narrative_plan:plan,director_verified_snapshot:null,updated_at:new Date().toISOString()}).eq("id",working.id).eq("user_id",user.id).eq("status","draft").select("id").maybeSingle();
        if(error||!data)throw new Error("Não foi possível salvar as cenas.");
        working={...working,scenes,narrative_plan:plan,director_verified_snapshot:null};setProject(working);
      }
      if(Object.keys(plan.sceneReviews||{}).length){setMessage("Cenas salvas. Revise as pendências destacadas antes da aprovação final.");return working;}
      return stopSceneQueue.current?working:approveLiteraryScript(working);
    }
  }

  async function approveLiteraryScript(working: Project): Promise<Project> {
    if(Object.keys(working.narrative_plan?.sceneReviews||{}).length)throw new Error("Resolva as pendências de revisão antes da aprovação final.");
    if(!user||!working.scenes.length||working.scenes.some((s,i)=>s.number!==i+1))throw new Error("Roteiro incompleto.");
    for(const scene of working.scenes)compileTechnicalPrompt(working.narrative_plan?.productionPlatform||platform,scene,working.characters);
    const snapshot = {scenes:working.scenes,characters:working.characters};
    const client = getSupabase(); if(!client) throw new Error("Supabase indisponível.");
    const {data,error} = await client.from("mv_story_projects").update({status:"approved",director_verified_snapshot:snapshot,approved_at:new Date().toISOString(),updated_at:new Date().toISOString()})
      .eq("id",working.id).eq("user_id",user.id).eq("status","draft").select("id").maybeSingle();
    if(error||!data) throw new Error("Não foi possível concluir a aprovação.");
    const approved = {...working,status:"approved",director_verified_snapshot:snapshot};
    setProject(approved); setMessage("Roteiro pronto.");
    return approved;
  }

  async function generateFullScript(working: Project, _synopsisOverride?: string): Promise<Project> {
    if(!user||working.status!=="draft")throw new Error("Roteiro indisponível para edição.");
    stopSceneQueue.current=false;
    if(!working.narrative_plan?.sourceMode)throw new Error("Rascunho manual: preencha as cenas ou crie uma nova história.");
    return generateLiteraryScenes(working);
  }
  async function resumeFullScript(useYoutubeCompiler = false) {
    if (!project || !user || busy || project.status !== "draft") return;
    setBusy(true); setError(""); setSceneProgress("");
    try {
      let working=project;
      if(useYoutubeCompiler){
        if(!working.narrative_plan?.sourceMode || working.narrative_plan.productionPlatform)throw new Error("Este roteiro já tem formato definido.");
        const client=getSupabase();if(!client)throw new Error("Supabase indisponível.");
        const [clips,prompts]=await Promise.all([
          client.from("mv_story_clips").select("scene_number").eq("project_id",working.id).eq("user_id",user.id).limit(1),
          client.from("mv_story_prompts").select("scene_number").eq("project_id",working.id).eq("user_id",user.id).limit(1),
        ]);
        if(clips.error||prompts.error||clips.data?.length||prompts.data?.length)throw new Error("Não é possível mudar o formato de uma produção com vídeos ou prompts salvos.");
        const plan:NarrativePlan={...working.narrative_plan,productionPlatform:"youtube-create"};
        const {data,error}=await client.from("mv_story_projects").update({narrative_plan:plan,updated_at:new Date().toISOString()}).eq("id",working.id).eq("user_id",user.id).eq("status","draft").select("id").maybeSingle();
        if(error||!data)throw new Error("Não foi possível salvar o formato da produção.");
        working={...working,narrative_plan:plan};setProject(working);
      }
      stopSceneQueue.current = false;
      const current = await generateFullScript(working);
      void loadProjects();
      if (current.status === "approved") setMessage("Roteiro pronto.");
      else if (current.scenes.every(s => s.action.trim() && s.setting.trim()))
        setMessage(current.scenes.length + " cenas preparadas. Confira antes de aprovar.");
      else setMessage("Cenas válidas salvas. Continue o roteiro para completar apenas as pendentes.");
    } catch (e) { setError(plainError(e)); void loadProjects(); }
    finally { setBusy(false); setSceneProgress(""); stopSceneQueue.current = false; }
  }
  async function resolveSceneReview(key:string,decision:"accept"|"manual"|"retry") {
    if(!project||!user||busy||project.status!=="draft")return;
    const plan=project.narrative_plan,issue=plan?.sceneReviews?.[key];
    if(!plan||!issue||!plan.productionPlatform)return;
    if(decision==="accept"&&issue.kind==="technical")return;
    const client=getSupabase();if(!client)return;
    setBusy(true);setError("");
    try{
      let scenes=project.scenes;
      const number=Number(key);
      let nextPlan={...plan,sceneReviews:{...plan.sceneReviews},acceptedSceneReviews:{...plan.acceptedSceneReviews,[key]:{...issue,message:issue.message+" | decisão: "+decision}}};
      delete nextPlan.sceneReviews[key];
      let splitCount=1;
      let revision:string|undefined;
      if(decision==="retry"){
        if(!number||!issue.source)throw new Error("Não há trecho isolado com segurança. Revise a história manualmente.");
        const isYt=plan.productionPlatform==="youtube-create";
        let protectedScenes:number[]=[];
        if(isYt){
          const [current,persistedPrompts,persistedClips,flowJobs]=await Promise.all([
            client.from("mv_story_projects").select("updated_at").eq("id",project.id).eq("user_id",user.id).eq("status","draft").single(),
            client.from("mv_story_prompts").select("scene_number").eq("project_id",project.id).eq("user_id",user.id).gte("scene_number",number),
            client.from("mv_story_clips").select("scene_number").eq("project_id",project.id).eq("user_id",user.id).gte("scene_number",number),
            client.from("mv_story_flow_jobs").select("scene_number").eq("project_id",project.id).eq("user_id",user.id).gte("scene_number",number),
          ]);
          if(current.error||persistedPrompts.error||persistedClips.error||flowJobs.error)throw new Error("Não foi possível verificar a segurança da correção.");
          revision=current.data.updated_at;
          protectedScenes=[...(persistedPrompts.data||[]),...(persistedClips.data||[]),...(flowJobs.data||[])].map(row=>row.scene_number);
          if(protectedScenes.includes(number))throw new Error("Esta cena já tem material salvo. Preserve ou revise esse material antes da correção.");
        }
        const result=await invokeStory("adapt_story",{source:issue.source,sourceMode:"description",productionPlatform:plan.productionPlatform,...(isYt?{repairScene:true,allowSceneSplit:true}:{}),flowDurationSeconds:plan.flowDurationSeconds,characters:project.characters}) as {scenes:Scene[];validated:boolean;review?:{sources:Record<string,string>}};
        if(!result.validated||!result.scenes.length||(!isYt&&result.scenes.length!==1))throw new Error("Não foi possível corrigir o trecho. As demais cenas foram preservadas.");
        for(const scene of result.scenes)compileTechnicalPrompt(plan.productionPlatform,scene,project.characters);
        if(isYt){
          splitCount=result.scenes.length;
          if(splitCount>1){
            const hasDraft=[...Object.keys(sceneDialogueDrafts),...Object.keys(sceneCharacterDrafts)].some(k=>k.startsWith(project.id+":")&&Number(k.split(":").at(-1))>=number)||Object.entries(scenePromptDrafts).some(([k,v])=>!!v.trim()&&Number(k.split(":").at(-1))>=number);
            if(hasDraft)throw new Error("Salve as edições pendentes antes de dividir a cena.");
          }
          const sourceParts=result.scenes.map((_,i)=>result.review?.sources[String(i+1)]||"");
          if(sourceParts.some(part=>!part)||sourceParts.join(" ").replace(/\s+/g," ").trim()!==issue.source.replace(/\s+/g," ").trim())throw new Error("A correção não preservou todo o trecho original.");
          scenes=replaceYoutubeScene(scenes,number,result.scenes,protectedScenes);
          const sceneSources=shiftSceneMap(plan.sceneSources,number,splitCount);
          sourceParts.forEach((part,i)=>{sceneSources[String(number+i)]=part;});
          nextPlan={...nextPlan,sceneSources,sceneWarnings:shiftSceneMap(plan.sceneWarnings,number,splitCount),sceneReviews:shiftSceneMap(plan.sceneReviews,number,splitCount),acceptedSceneReviews:{...shiftSceneMap(plan.acceptedSceneReviews,number,splitCount),[key]:{...issue,message:issue.message+" | decisão: retry"}}};
        }else{
          const revised={...result.scenes[0],number};
          scenes=scenes.map(s=>s.number===number?revised:s);
        }
      }else if(number){
        const scene=scenes.find(s=>s.number===number);
        if(!scene||!scene.action.trim()||!scene.setting.trim())throw new Error("Preencha a ação e o cenário.");
        compileTechnicalPrompt(plan.productionPlatform,scene,project.characters);
      }
      let update=client.from("mv_story_projects").update({scenes,narrative_plan:nextPlan,director_verified_snapshot:null,updated_at:new Date().toISOString()}).eq("id",project.id).eq("user_id",user.id).eq("status","draft");
      if(revision)update=update.eq("updated_at",revision);
      const {data,error}=await update.select("id").maybeSingle();
      if(error||!data)throw new Error("Não foi possível salvar a decisão; atualize o roteiro e tente novamente.");
      const next={...project,scenes,narrative_plan:nextPlan,director_verified_snapshot:null};
      setProject(next);
      if(splitCount>1){setSelectedPlatformByScene(old=>shiftSceneMap(old,number,splitCount));setExpandedScene(number);setCopiedScenePrompt(null);}
      if(!Object.keys(nextPlan.sceneReviews).length)await approveLiteraryScript(next);
      else setMessage(splitCount>1?"Trecho dividido sem alterar as falas; as demais cenas foram preservadas.":"Decisão salva. As demais cenas foram preservadas.");
      void loadProjects();
    }catch(e){setError(plainError(e));}finally{setBusy(false);}
  }
  async function generateNextScene() { await resumeFullScript(); }
  async function generateRemainingScenes() { await resumeFullScript(); }
  async function createManualScript(title: string, topic?: Topic) {
    if (!productionPlatform) return setError("Escolha a plataforma de produção.");
    if (!user || title.trim().length < 3) return setError("Digite um título com pelo menos 3 caracteres.");
    if (!topic && !characterStyle) return setError("Escolha o tipo de personagem antes de criar a história.");
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError("");
    try {
      const scenes = makeEmptyStoryScenes(sceneCount);
      const characters = await resolveSelectedCast(topic?.character_style || characterStyle || "nao_definido");
      const { data, error: dbError } = await client.from("mv_story_projects").insert({
        user_id: user.id, ...(topic ? { topic_id: topic.id } : {}), title: title.trim(),
        narrative_plan: { productionPlatform, ...flowTiming }, genre: topic?.genre || genre, character_style: topic?.character_style || characterStyle, characters, scenes, status: "draft",
      }).select("id,user_id,title,status,character_style,characters,scenes,narrative_plan,director_verified_snapshot").single();
      if (dbError || !data) throw new Error("Não foi possível criar o roteiro manual.");
      setSceneDialogueDrafts({}); setSceneCharacterDrafts({}); setCharacterNameDrafts({}); setImageNames({}); setImagePrompts({});
      setActiveTopic(topic || null); projectOpenSequence.current++; setSelectedPlatformByScene({}); setPlatform(productionPlatform); setProject(data as Project); setPrompts([]); setExpandedScene(1); setSceneWorkbenchStep("roteiro");
      setPublishDescription(topic?.synopsis || ""); setStage("roteiro");
      setMessage("Rascunho manual criado com " + sceneCount + " cenas vazias. Preencha e aprove antes de gerar prompts.");
      void loadProjects();
    } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  }
  async function previewLocalPrompts() {
    if (!project || !user || project.status === "draft" || busy) return;
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (!(project.scenes.length>=1&&project.scenes.length<=60) || project.scenes.some(scene => !scene.action.trim() || !scene.setting.trim()))
        throw new Error("Aprove primeiro o roteiro completo com as " + project.scenes.length + " cenas.");
      // Build and validate all prompts BEFORE inserting anything into the database.
      const drafts: {scene:number;platform:Platform;text:string;notice?:string}[]=project.scenes.map(scene=>({scene:scene.number,platform,text:compileTechnicalPrompt(platform,scene,project.characters)}));
      if (drafts.length !== project.scenes.length || drafts.some((p, i) => p.scene !== i + 1 || !p.text.trim() ||
          countStoryPromptCharacters(p.text) > PLATFORM_GUIDES[platform].absoluteChars)) {
        throw new Error("O motor interno não produziu " + project.scenes.length + " prompts válidos para esta plataforma.");
      }
      const { data: saved, error: readError } = await client.from("mv_story_prompts")
        .select("scene_number,prompt,platform").eq("project_id", project.id).eq("user_id", user.id).eq("platform", platform);
      if (readError) throw new Error("Falha ao consultar prompts anteriores. Nada foi sobrescrito.");
      const previous = new Set((saved || []).map(item => item.scene_number as number));
      const pending = drafts.filter(item => !previous.has(item.scene));
      if (pending.length) {
        const { error: saveError } = await client.from("mv_story_prompts").upsert(pending.map(item => ({
          user_id: user.id, project_id: project.id, scene_number: item.scene, platform, prompt: item.text,
        })), { onConflict: "project_id,scene_number,platform", ignoreDuplicates: true });
        if (saveError) throw new Error("Falha ao salvar os prompts locais. Verifique o banco antes de repetir.");
      }
      await loadPlatformPrompts(platform);
      setStage("prompts");
      const flagged = drafts.filter(item => item.notice?.includes("Explique se o personagem") ||
        item.notice?.includes("Confira a ordem das falas")).map(item => item.scene);
      setMessage(pending.length + " prompts novos criados sem IA. " +
        (previous.size ? "Prompts já salvos preservados. " : "") +
        (flagged.length ? "Revise movimento ou falas nas cenas " + flagged.join(", ") + "." : "Confira os prompts antes de produzir os vídeos."));
    } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  }
  function syncDialogueSpeakerDrafts(projectId: string, previousName: string, nextName: string) {
    if (previousName === nextName) return;
    setSceneDialogueDrafts(old => Object.fromEntries(Object.entries(old).map(([key, raw]) => {
      if (!key.startsWith(projectId + ":")) return [key, raw];
      return [key, raw.split("\n").map(line => {
        const colon = line.indexOf(":");
        if (colon < 0 || line.slice(0, colon).trim() !== previousName) return line;
        return nextName + line.slice(colon);
      }).join("\n")];
    })));
  }
  function updateCharacter(index: number, changes: Partial<Character>) {
    if (!project || project.status !== "draft") return;
    setProject(previous => previous && previous.status === "draft"
      ? { ...previous, characters: previous.characters.map((char, i) => i === index ? { ...char, ...changes } : char) }
      : previous);
  }
  function applyCharacterName(index: number) {
    if (!project || project.status !== "draft") return;
    const key = project.id + ":" + index;
    const draft = characterNameDrafts[key];
    if (draft === undefined) return;
    const nextName = draft.trim();
    if (!nextName || nextName.length > 100) return setError("O nome do personagem precisa ter de 1 a 100 caracteres.");
    if (project.characters.some((ch, i) => i !== index && ch.name.toLowerCase() === nextName.toLowerCase()))
      return setError("Já existe outro personagem com esse nome.");
    const previousName = project.characters[index].name;
    syncDialogueSpeakerDrafts(project.id, previousName, nextName);
    setProject(previous => previous && previous.status === "draft" ? {
      ...previous,
      characters: previous.characters.map((char, i) => i === index ? { ...char, name: nextName } : char),
      scenes: previous.scenes.map(scene => ({
        ...scene,
        characters: scene.characters.map(name => name === previousName ? nextName : name),
        dialogue: scene.dialogue.map(line => line.speaker === previousName ? { ...line, speaker: nextName } : line),
      })),
    } : previous);
    setCharacterNameDrafts(old => { const next = { ...old }; delete next[key]; return next; });
    setError("");
  }
  async function saveYoutubeSceneDialogue(sceneNumber: number) {
    if (!project || !user || busy || project.narrative_plan?.productionPlatform !== "youtube-create") return;
    const scene = project.scenes.find(s => s.number === sceneNumber);
    if (!scene) return;
    const issue = invalidDialogueMessage(sceneNumber);
    if (issue) return setError(issue);
    const draft = sceneDialogueDrafts[project.id + ":" + sceneNumber];
    const dialogue = draft === undefined ? scene.dialogue : parseStoryDialogueDraft(draft).dialogue;
    if (scene.characters.length > 3 || scene.characters.some(name => !project.characters.some(ch => ch.name === name))) return setError("Selecione até três personagens válidos.");
    const revised = { title: scene.title, setting: scene.setting, action: scene.action, characters: scene.characters, transition: scene.transition, dialogue };
    if (dialogue.length > 2 || dialogue.reduce((n,d)=>n+d.text.trim().split(/\s+/).filter(Boolean).length,0)>22)
      return setError("Use até duas falas completas e 22 palavras por cena.");
    if (dialogue.some(d=>d.speaker.toLowerCase()!=="narrador"&&!scene.characters.includes(d.speaker)))
      return setError("Use os nomes exatos dos personagens presentes nesta cena.");
    const client = getSupabase(); if (!client) return setError("Supabase indisponível.");
    setBusy(true); setError("");
    try {
      // Read current persisted scenes, preserving all unrelated scene edits.
      const {data: row,error: readError}=await client.from("mv_story_projects").select("scenes,updated_at")
        .eq("id",project.id).eq("user_id",user.id).single();
      if(readError || !row || !Array.isArray(row.scenes)) throw new Error("Não foi possível consultar o roteiro.");
      const scenes=(row.scenes as Scene[]).map(s=>s.number===sceneNumber?{...s,...revised}:s);
      const {data: saved,error: saveError}=await client.from("mv_story_projects")
        .update({scenes,director_verified_snapshot:null,updated_at:new Date().toISOString()})
        .eq("id",project.id).eq("user_id",user.id).eq("updated_at",row.updated_at).select("id").maybeSingle();
      if(saveError || !saved) throw new Error("Roteiro alterado ou não salvo. Reabra a cena e tente novamente.");
      const {error: promptError}=await client.from("mv_story_prompts").delete()
        .eq("project_id",project.id).eq("user_id",user.id).eq("scene_number",sceneNumber).eq("platform","youtube-create");
      setProject(previous=>previous?.id===project.id?{...previous,scenes:previous.scenes.map(s=>s.number===sceneNumber?{...s,...revised}:s),director_verified_snapshot:null}:previous);
      setScenePromptDrafts(old=>{const next={...old};delete next[promptKey(sceneNumber,"youtube-create")];return next;});
      setPrompts(old=>old.filter(p=>p.scene!==sceneNumber));
      setCopiedScenePrompt(null); setYoutubeReadyScene(null);
      setSceneDialogueDrafts(old=>{const next={...old};delete next[project.id+":"+sceneNumber];return next;});
      if(promptError) throw new Error("Roteiro salvo, mas não foi possível remover o prompt antigo. Gere um novo prompt antes de produzir.");
      setMessage("Roteiro da cena "+sceneNumber+" salvas. Gere novamente o prompt sem IA. Os vídeos existentes foram preservados.");
      void loadProjects();
    }catch(error){setError(plainError(error));}
    finally{setBusy(false);}
  }
  async function saveFlowSceneCorrection(sceneNumber: number) {
    if (!project || !user || busy || project.narrative_plan?.productionPlatform !== "google-flow") return;
    const scene = project.scenes.find(s => s.number === sceneNumber);
    if (!scene) return;
    if (flowSubmitting || (flowJob && FLOW_JOB_ACTIVE.has(flowJob.status))) return setError("Aguarde a geração em andamento.");
    if (!scene.title.trim() || !scene.setting.trim() || !scene.action.trim() || !scene.transition.trim()) return setError("Preencha título, cenário, ação e transição.");
    const issue = invalidDialogueMessage(sceneNumber);
    if (issue) return setError(issue);
    const draft = sceneDialogueDrafts[project.id + ":" + sceneNumber];
    const dialogue = draft === undefined ? scene.dialogue : parseStoryDialogueDraft(draft).dialogue;
    if (scene.characters.length < 1 || scene.characters.length > 3 || new Set(scene.characters).size !== scene.characters.length || scene.characters.some(name => !project.characters.some(ch => ch.name === name))) return setError("Selecione até três personagens válidos.");
    const revised = { flowDirection: undefined, title: scene.title, setting: scene.setting, action: scene.action, characters: scene.characters, transition: scene.transition, dialogue };
    if (dialogue.length > 2 || dialogue.reduce((n,d)=>n+d.text.trim().split(/\s+/).filter(Boolean).length,0)>flowSpeechBudget(project.narrative_plan?.flowDurationSeconds,dialogue.length))
      return setError("Use até duas falas completas e respeite a estimativa de duração do Flow.");
    if (dialogue.some(d=>d.speaker.toLowerCase()!=="narrador"&&!scene.characters.includes(d.speaker)))
      return setError("Use os nomes exatos dos personagens presentes nesta cena.");
    const client = getSupabase(); if (!client) return setError("Supabase indisponível.");
    setBusy(true); setError("");
    try {
      // Read current persisted scenes, preserving all unrelated scene edits.
      const {data: row,error: readError}=await client.from("mv_story_projects").select("scenes,updated_at")
        .eq("id",project.id).eq("user_id",user.id).single();
      if(readError || !row || !Array.isArray(row.scenes)) throw new Error("Não foi possível consultar o roteiro.");
      const scenes=(row.scenes as Scene[]).map(s=>s.number===sceneNumber?{...s,...revised}:s);
      const {data: saved,error: saveError}=await client.from("mv_story_projects")
        .update({scenes,director_verified_snapshot:null,updated_at:new Date().toISOString()})
        .eq("id",project.id).eq("user_id",user.id).eq("updated_at",row.updated_at).select("id").maybeSingle();
      if(saveError || !saved) throw new Error("Roteiro alterado ou não salvo. Reabra a cena e tente novamente.");
      const {error: promptError}=await client.from("mv_story_prompts").delete()
        .eq("project_id",project.id).eq("user_id",user.id).eq("scene_number",sceneNumber).eq("platform","google-flow");
      setProject(previous=>previous?.id===project.id?{...previous,scenes:previous.scenes.map(s=>s.number===sceneNumber?{...s,...revised}:s),director_verified_snapshot:null}:previous);
      setScenePromptDrafts(old=>{const next={...old};delete next[promptKey(sceneNumber,"google-flow")];return next;});
      setPrompts(old=>old.filter(p=>p.scene!==sceneNumber));
      setCopiedScenePrompt(null);
      setSceneDialogueDrafts(old=>{const next={...old};delete next[project.id+":"+sceneNumber];return next;});
      if(promptError) throw new Error("Roteiro salvo, mas não foi possível remover o prompt antigo. Gere um novo prompt antes de produzir.");
      setMessage("Cena "+sceneNumber+" corrigida e salva. Gere novamente o prompt. Os vídeos existentes foram preservados.");
      void loadProjects();
    }catch(error){setError(plainError(error));}
    finally{setBusy(false);}
  }
  function updateScene(index: number, changes: Partial<Scene>) {
    setProject(previous => previous && (previous.status === "draft" || previous.narrative_plan?.productionPlatform === "youtube-create" || previous.narrative_plan?.productionPlatform === "google-flow") ? {
      ...previous,
      scenes: previous.scenes.map((scene, sceneIndex) =>
        sceneIndex === index ? { ...scene, ...changes } : scene),
    } : previous);
  }
  async function changeCharacterInScene() {
    if (!project || !user || busy || project.status !== "draft") return;
    const scene = project.scenes.find(item => item.number === expandedScene);
    const outgoing = globalCharacterBefore;
    const incoming = globalCharacterAfter;
    if (!scene || !scene.characters.includes(outgoing) ||
        !project.characters.some(ch => ch.name === incoming) || scene.characters.includes(incoming)) {
      setError("Escolha um personagem da cena e outro do elenco que esteja fora dela.");
      return;
    }
    const pending = Object.keys(sceneCharacterDrafts).some(key => key.startsWith(project.id + ":")) ||
      Object.keys(sceneDialogueDrafts).some(key => key.startsWith(project.id + ":"));
    if (pending && !window.confirm("Existem edições não salvas. Continuar com a troca nesta cena?")) return;
    if (!window.confirm("Trocar " + outgoing + " por " + incoming + " somente na cena " + expandedScene + "?")) return;
    const replaceName = (text: string) => text.replace(
      new RegExp("(?<![\\p{L}\\p{N}_])" + outgoing.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}_])", "gu"), incoming);
    const revised = { ...scene,
      characters: scene.characters.map(name => name === outgoing ? incoming : name),
      action: replaceName(scene.action),
      dialogue: scene.dialogue.map(line => ({
        ...line, speaker: line.speaker === outgoing ? incoming : line.speaker,
      })),
    };
    const scenes = project.scenes.map(item => item.number === expandedScene ? revised : item);
    const client = getSupabase();
    if (!client) return setError("Supabase indisponível.");
    setBusy(true); setError(""); setMessage("");
    try {
      const { error: updateError } = await client.from("mv_story_projects")
        .update({ scenes, updated_at: new Date().toISOString() })
        .eq("id", project.id).eq("user_id", user.id).eq("status", "draft");
      if (updateError) throw new Error("Não foi possível salvar a troca nesta cena.");
      const { error: purgeError } = await client.from("mv_story_prompts").delete()
        .eq("project_id", project.id).eq("user_id", user.id).eq("scene_number", expandedScene);
      if (purgeError) {
        const { error: rollbackError } = await client.from("mv_story_projects")
          .update({ scenes: project.scenes, updated_at: new Date().toISOString() })
          .eq("id", project.id).eq("user_id", user.id).eq("status", "draft");
        if (rollbackError) throw new Error("Troca salva, mas falhou a limpeza do prompt e a reversão. Confira a cena.");
        throw new Error("Falhou a limpeza do prompt. A troca foi revertida.");
      }
      setProject(previous => previous?.id === project.id ? { ...previous, scenes } : previous);
      setScenePromptDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) =>
        !key.endsWith(":" + expandedScene))));
      setPrompts(previous => previous.filter(prompt => prompt.scene !== expandedScene));
      setSceneCharacterDrafts({});
      setSceneDialogueDrafts({});
      setGlobalCharacterBefore(""); setGlobalCharacterAfter("");
      setMessage("Cena " + expandedScene + " atualizada. As outras 11 cenas foram preservadas.");
    } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  }

  async function saveScript(approve: boolean) {
    if (!project || !user) return;
    let working = project;
    const draftKeys = Object.keys(characterNameDrafts).filter(key => key.startsWith(project.id + ":"));
    for (const key of draftKeys) {
      const index = Number(key.slice(project.id.length + 1));
      if (!Number.isInteger(index) || !working.characters[index]) continue;
      const nextName = characterNameDrafts[key].trim();
      if (!nextName || nextName.length > 100) return setError("O nome do personagem precisa ter de 1 a 100 caracteres.");
      if (working.characters.some((ch, i) => i !== index && ch.name.toLowerCase() === nextName.toLowerCase()))
        return setError("Já existe outro personagem com esse nome.");
      const previousName = working.characters[index].name;
      working = {
        ...working,
        characters: working.characters.map((ch, i) => i === index ? { ...ch, name: nextName } : ch),
        scenes: working.scenes.map(scene => ({
          ...scene,
          characters: scene.characters.map(name => name === previousName ? nextName : name),
          dialogue: scene.dialogue.map(line => line.speaker === previousName ? { ...line, speaker: nextName } : line),
        })),
      };
    }
    // Apply any uncommitted character-list drafts when saving by keyboard or navigation.
    working = { ...working, scenes: working.scenes.map(scene => {
      const raw = sceneCharacterDrafts[working.id + ":" + scene.number];
      return raw === undefined ? scene : {
        ...scene, characters: raw.split(",").map(name => name.trim()).filter(Boolean),
      };
    }) };
    for (const scene of working.scenes) {
      const dialogueIssue = invalidDialogueMessage(scene.number);
      if (dialogueIssue) return setError(dialogueIssue);
    }
    if (!(working.scenes.length>=1&&working.scenes.length<=60) || working.scenes.some((s, i) => s.number !== i + 1))
      return setError("A numeração das cenas precisa estar correta.");
    if (approve && Object.keys(working.narrative_plan?.sceneReviews||{}).length) return setError("Resolva as pendências de revisão antes de aprovar.");
    if (approve && working.scenes.some(s => !s.action.trim() || !s.setting.trim()))
      return setError("Para aprovar o roteiro completo, todas as cenas precisam de ação e cenário.");
    const characterNames = new Set(working.characters.map(ch => ch.name.toLowerCase()));
    if (working.characters.some(ch => !ch.name.trim() || !ch.role.trim() || !ch.visual.trim() || !ch.voice.trim()))
      return setError("Preencha nome, função, aparência e voz de todos os personagens.");
    // Empty future scenes are deliberately ignored while saving an incremental draft.
    if (working.scenes.filter(s => s.action.trim() || s.setting.trim()).some(s =>
      s.characters.some(ch => !characterNames.has(ch.toLowerCase())) ||
      s.dialogue.some(d => d.speaker.toLowerCase() !== "narrador" && !characterNames.has(d.speaker.toLowerCase()))))
      return setError("Um personagem mencionado em uma cena preenchida não existe na Bíblia de Personagens.");
    if (working.scenes.some(s => s.dialogue.reduce((n, d) => n + d.text.trim().split(/\s+/).filter(Boolean).length, 0) > 22))
      return setError("Uma das cenas ultrapassa 22 palavras de fala. Reduza a fala para caber nos 10 segundos.");
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError("");
    try {
      if(approve)for(const scene of working.scenes)compileTechnicalPrompt(working.narrative_plan?.productionPlatform||platform,scene,working.characters);
      const previousSnapshot = working.director_verified_snapshot;
      const snapshotStillValid = previousSnapshot &&
        storyDirectorSignature(previousSnapshot.scenes, previousSnapshot.characters) ===
        storyDirectorSignature(working.scenes, working.characters);
      const savedSnapshot = approve ? {scenes:working.scenes,characters:working.characters}
        : snapshotStillValid ? previousSnapshot : null;
      const { error: dbError } = await client.from("mv_story_projects")
        .update({ scenes: working.scenes, characters: working.characters, status: approve ? "approved" : "draft",
          director_verified_snapshot: savedSnapshot,
          approved_at: approve ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
        .eq("id", working.id).eq("user_id", user.id);
      if (dbError) throw new Error("Não foi possível salvar o roteiro.");
      setProject({ ...working, status: approve ? "approved" : "draft",
        director_verified_snapshot: savedSnapshot });
      if (draftKeys.length) {
        const before = project.characters;
        for (const [i, character] of before.entries()) {
          const changed = working.characters[i]?.name;
          if (changed && changed !== character.name) syncDialogueSpeakerDrafts(project.id, character.name, changed);
        }
        setCharacterNameDrafts(old => { const next = { ...old }; for (const key of draftKeys) delete next[key]; return next; });
      }
      if (approve) setStage("gerador");
      void loadProjects();
      setMessage(approve ? "Roteiro aprovado. Você já pode gerar os prompts." : "Rascunho salvo.");
      setPrompts([]);
    } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  }
  async function generatePrompts() {
    if (!project || project.status === "draft" || !user || busy) return;
    const client = getSupabase(); if (!client) return;
    setBusy(true); setError(""); setSceneProgress("Verificando os prompts já salvos...");
    try {
      const { data: saved, error: readError } = await client.from("mv_story_prompts")
        .select("scene_number,prompt,platform").eq("project_id", project.id).eq("user_id", user.id).eq("platform", platform);
      if (readError) throw new Error("Não foi possível consultar os prompts salvos.");
      const existing = new Set((saved || []).map(p => p.scene_number as number));
      if (existing.size === project.scenes.length) {
        setMessage("Os " + project.scenes.length + " prompts desta plataforma já estão salvos. Nenhum token foi consumido.");
        await loadPlatformPrompts(platform);
        return;
      }
      if (!(project.scenes.length>=1&&project.scenes.length<=60) || project.scenes.some(s => !s.action?.trim() || !s.setting?.trim())) {
        throw new Error("Aprove primeiro um roteiro completo de " + project.scenes.length + " cenas.");
      }
      setSceneProgress("Gerando " + project.scenes.length + " prompts de " + platform + " em uma solicitação...");
      const result = await invokeStory("prompts", {
        platform, creativeVersion:1,characterStyle: project.character_style || "nao_definido",
        script: { characters: project.characters, scenes: project.scenes },
      }) as { prompts: Prompt[] };
      if (!Array.isArray(result.prompts) || result.prompts.length !== project.scenes.length ||
          result.prompts.some((p,i) => p.scene !== i + 1 || p.platform !== platform || !p.text?.trim()))
        throw new Error("A IA não retornou os " + project.scenes.length + " prompts válidos.");
      const pending = result.prompts.filter(p => !existing.has(p.scene));
      if (!pending.length) return;
      const { error: dbError } = await client.from("mv_story_prompts").upsert(pending.map(p => ({
        user_id: user.id, project_id: project.id, scene_number: p.scene, platform, prompt: p.text,
      })), { onConflict: "project_id,scene_number,platform" });
      if (dbError) throw new Error("Os prompts foram gerados, mas não foram salvos. Confira o banco antes de repetir.");
      await loadPlatformPrompts(platform);
      setStage("prompts");
      setMessage(pending.length + " prompts novos salvos. Prompts anteriores foram preservados.");
    } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); setSceneProgress(""); }
  }
  async function loadPlatformPrompts(selected: Platform) {
    if (!user || !project) return;
    const client = getSupabase(); if (!client) return;
    const { data, error: dbError } = await client.from("mv_story_prompts")
      .select("scene_number,prompt,platform").eq("user_id", user.id).eq("project_id", project.id)
      .eq("platform", selected).order("scene_number");
    if (dbError) { setError("Não foi possível carregar os prompts salvos."); return; }
    setPrompts((data || []).map(p => ({ scene: p.scene_number as number, text: p.prompt as string, platform: p.platform as Platform })));
  }
  async function saveEditedPrompt(scene: number) {
    if (!user || !project) return;
    const current = prompts.find(p => p.scene === scene && p.platform === platform);
    if (!current || !current.text.trim()) return setError("O prompt não pode ficar vazio.");
    const maximum = platformOptions.find(p => p.value === platform)?.maximum;
    if (maximum && countStoryPromptCharacters(current.text) > maximum) return setError("O prompt excede o limite desta plataforma.");
    const client = getSupabase(); if (!client) return;
    const { error: dbError } = await client.from("mv_story_prompts").upsert({
      user_id: user.id, project_id: project.id, scene_number: scene, platform, prompt: current.text.trim(),
    }, { onConflict: "project_id,scene_number,platform" });
    if (dbError) return setError("Não foi possível salvar a versão editada.");
    setMessage("Prompt da cena " + scene + " salvo.");
  }
  const visibleTopics = topics.filter(t => user && t.user_id === user.id && (!onlySaved || t.saved) &&
    (!subjectFilter || t.subject === subjectFilter) && (genreFilter === "geral" || t.genre === genreFilter) &&
    (characterStyleFilter === "todos" || (t.character_style || "nao_definido") === characterStyleFilter) &&
    (!query || (t.title + " " + t.subject).toLowerCase().includes(query.toLowerCase())));
  const selectedVisibleCount = visibleTopics.filter(topic => selectedTopicIds.includes(topic.id)).length;
  const allVisibleSelected = visibleTopics.length > 0 && selectedVisibleCount === visibleTopics.length;
  const subjects = Array.from(new Set(topics.filter(t => user && t.user_id === user.id).map(t => t.subject))).sort();
  const maxPrompt = platformOptions.find(p => p.value === platform)?.maximum;

  function renderFlowDebugPanel() {
    return <div className="rounded-lg border border-border p-2" aria-label="Diagnóstico temporário do Flow">
      <button type="button" className="text-xs font-semibold underline"
        onClick={() => setFlowDebugOpen(previous => !previous)}>
        {flowDebugOpen ? "Ocultar navegador e logs" : "Mostrar navegador e logs (temporário)"}
      </button>
      {flowDebugOpen && <div className="mt-2 space-y-2">
        <button type="button" className={button + " !text-xs"} disabled={flowViewerBusy}
          onClick={() => void openFlowViewer()}>
          {flowViewerBusy ? "Conectando tela..." : "Visualizar o mesmo Chrome de Redes"}
        </button>
        {flowDebugError && <p role="alert" className="text-xs text-red-600">{flowDebugError}</p>}
        {flowViewerUrl && <HistoryFlowChromeFrame src={flowViewerUrl} />}
        <p className="text-xs text-muted">Registro das etapas confirmadas pela integração. Os detalhes internos de cliques permanecem nos logs do Modal. A porcentagem da miniatura é estimada por fase, não informada pelo Google Flow.</p>
        <div className="max-h-52 overflow-y-auto rounded-lg bg-surface-secondary p-2">
          {flowDebugLog.length === 0
            ? <p className="text-xs text-muted">Nenhum evento registrado nesta visita.</p>
            : <ol className="space-y-1 font-mono text-xs" aria-live="polite">
                {flowDebugLog.map((entry,index) => <li key={index}>{entry}</li>)}
              </ol>}
        </div>
        <button type="button" className={button + " !text-xs"}
          onClick={() => void navigator.clipboard.writeText(flowDebugLog.join("\\n"))}>
          Copiar logs da integração
        </button>
      </div>}
    </div>;
  }

  const currentStage = STORY_STAGES.findIndex(item => item.key === stage);
  return <div className="space-y-6">
    {(autoRunning || project?.narrative_plan?.autoProduction) && <section className="rounded-2xl border border-primary/40 bg-surface p-4 space-y-2">
      <h2 className="font-semibold">Produção automática · Robo_YT</h2>
      <p role="status" className="text-sm">{autoProgress || (project?.narrative_plan?.autoProduction?.done?"Vídeo final concluído":"Produção salva. Pronta para retomar.")}</p>
      {autoRunning ? <button className={button} onClick={()=>{autoStop.current=true;stopSceneQueue.current=true;setAutoProgress("Pausando após a operação atual…");}}>Pausar</button> :
       project?.narrative_plan?.autoProduction?.done ? <a className={button} href={"https://drive.google.com/open?id="+encodeURIComponent(project.narrative_plan.autoProduction.driveId||"")} target="_blank" rel="noopener noreferrer">Abrir vídeo final</a> :
       project && <button className={button} disabled={busy} onClick={()=>void withAutoProduction(()=>continueAutoProduction(project))}>Retomar produção</button>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <p className="text-xs text-muted">Mantenha esta aba aberta e o celular pareado. É possível pausar e retomar sem reenviar uma tarefa ativa.</p>
    </section>}
    <div className="space-y-6" inert={autoRunning}>
    {stage !== "temas" && stage !== "roteiro" && <details className="rounded-lg border border-border p-2">
      <summary className="cursor-pointer text-xs font-semibold">Etapas do projeto</summary>
      <nav aria-label="Etapas do gerador de histórias" className="mt-2 flex flex-wrap gap-2">
        {STORY_STAGES.map(item => <button type="button" key={item.key}
          aria-current={stage === item.key ? "step" : undefined}
          onClick={() => { setStage(item.key); setError(""); }}
          className={"rounded-lg border px-3 py-1.5 text-xs " +
            (stage === item.key ? "border-primary bg-primary/10 font-semibold" : "border-border bg-surface")}>
          {item.title}
        </button>)}
      </nav>
    </details>}
    <section className={panel} hidden={stage !== "temas"}>
      <h2 className="text-lg font-semibold">Criar história</h2>
      <fieldset disabled={busy}>
        <legend className="mb-2 text-sm font-medium">Plataforma de produção</legend>
        <div className="grid grid-cols-3 gap-2">
          {platformOptions.map(option => <button type="button" key={option.value}
            aria-pressed={productionPlatform === option.value}
            onClick={() => setProductionPlatform(option.value)}
            className={"rounded-xl border-2 p-2 " + (productionPlatform === option.value ? "border-primary bg-primary/10" : "border-border bg-surface")}>
            <img src={"/stories/tools/" + option.value + ".svg"} alt="" className="mx-auto h-12 w-full object-contain"/>
            <span className="text-xs font-semibold">{option.label}</span>
          </button>)}
        </div>
      </fieldset>
      {productionPlatform === "google-flow" && <label className="block text-sm font-medium">Duração selecionada no Flow
        <select className={field} disabled={busy} value={flowDurationSeconds ?? ""} onChange={e=>setFlowDurationSeconds(Number(e.target.value)||undefined)}>
          <option value="">Não informada · estimativa editorial de 8 s</option>
          {[4,6,8,10].map(seconds=><option key={seconds} value={seconds}>{seconds} s</option>)}
        </select>
      </label>}
      {productionPlatform==="youtube-create"&&<p className="text-xs text-muted">Formato curto · roteiro condensado · até 900 caracteres por prompt.</p>}
      <div className="grid grid-cols-3 gap-2" aria-label="Modo de criação">
        {([["theme","Tema"],["description","Minha história"],["import","Importar roteiro"]] as const).map(([mode,label])=><button key={mode} type="button" disabled={busy} aria-pressed={storyMode===mode} className={button+(storyMode===mode?" !border-primary !bg-primary/10":"")} onClick={()=>{setStoryMode(mode);setParentEpisodeId(null);}}>{label}</button>)}
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Tipo de personagem</legend>
        <div className="grid grid-cols-3 gap-2">
          {STORY_CHARACTER_STYLES.map(option => <button key={option.value} type="button"
            aria-pressed={characterStyle === option.value}
            aria-label={"Tipo de personagem: " + option.label}
            title={option.label}
            className={"overflow-hidden rounded-xl border text-center transition-colors " +
              (characterStyle === option.value ? "border-primary ring-2 ring-primary/40 bg-primary/10" : "border-border bg-surface")}
            onClick={() => setCharacterStyle(option.value)}>
            <img src={option.value === "frutinhas" ? "/stories/styles/frutinhas.svg" :
              option.value === "infantil" ? "/stories/styles/infantil.svg" :
              "/stories/styles/pessoas-cabeca-fruta.svg"} alt="" aria-hidden="true"
              className="aspect-[4/3] w-full object-cover"/>
          </button>)}
        </div>
      </fieldset>
      <div hidden={storyMode !== "theme"}>
      <label className="block text-sm font-medium">Tema
        <input className={field + " mt-1"} value={subject} maxLength={160} onChange={e => setSubject(e.target.value)}
          placeholder="Ex.: manutenção de fábrica" />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">Gênero
          <select className={field + " mt-1"} value={genre} onChange={e => setGenre(e.target.value as Genre)}>
            {genres.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Quantidade
          <select className={field + " mt-1"} value={requested} onChange={e => setRequested(Number(e.target.value))}>
            {[5, 10, 15, 20].map(n => <option key={n} value={n}>{n} temas</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className={button} disabled={busy} onClick={() => void generateTopics()}>
          {busy ? "Gerando..." : "Gerar temas com Gemini"}
        </button>
        {busy && <span className="text-sm" role="status">{progress}/{requested} temas novos</span>}
        {error && <p role="alert" className="w-full rounded-xl border border-red-500 p-3 text-sm text-red-600 whitespace-pre-wrap">{error}</p>}
        {message && <p role="status" className="w-full rounded-xl border border-border p-3 text-sm">{message}</p>}
      </div>
      </div>
      {storyMode==="continuation" && <div className="rounded-xl border border-primary p-3 text-sm">Continuando: {projects.find(p=>p.id===parentEpisodeId)?.title||"História selecionada"}. <button type="button" className={button+" !text-xs"} onClick={()=>{setStoryMode("description");setParentEpisodeId(null);}}>Cancelar continuação</button></div>}
      {storyMode !== "theme" && <div className="space-y-2">
        <input className={field} value={storyTitle} maxLength={220} onChange={e=>setStoryTitle(e.target.value)} placeholder="Título" aria-label="Título da história" disabled={busy}/>
        <textarea className={field+" resize-y"} rows={6} maxLength={12000} value={storySource} onChange={e=>setStorySource(e.target.value)} disabled={busy} aria-label="Texto da história" placeholder={storyMode==="import"?"Cole o roteiro completo":storyMode==="continuation"?"Descreva o que acontece no próximo episódio":"Descreva a história, as conversas e o estilo desejado"}/>
        <span className="text-xs text-muted">{storySource.length}/12000</span>
        <label className="block text-sm">Gênero<select className={field} value={genre} onChange={e=>setGenre(e.target.value as Genre)}>{genres.map(g=><option key={g.value} value={g.value}>{g.label}</option>)}</select></label>
      </div>}
      {!user && <p className="text-sm text-muted">Entre em Conta e conexões para salvar seu catálogo privado.</p>}
    </section>

    <section className={panel} hidden={stage !== "temas" || storyMode !== "theme" || draftTopics.length === 0}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">2. Temas gerados — revisão ({draftTopics.length})</h2>
        <button className={button} disabled={!draftTopics.length || !!savingTopic || busy}
          onClick={() => void saveDraftTopics(draftTopics)}>Salvar todos os temas</button>
      </div>
      <div className="max-h-80 space-y-2 overflow-y-auto" aria-live="polite">
        {draftTopics.map(t => <article key={t.localId} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold" title={t.title}>{t.title}</p>
          <button className={button + " !px-2 !py-1 !text-xs"} disabled={busy || !!savingTopic}
            onClick={() => void saveDraftTopics([t])}>Salvar</button>
          <button className={button + " !px-2 !py-1 !text-xs"} disabled={busy || !!savingTopic}
            onClick={() => setDraftTopics(previous => previous.filter(item => item.localId !== t.localId))}>Descartar</button>
        </article>)}
        {!draftTopics.length && <p className="text-sm text-muted">Os temas gerados aparecerão aqui antes de serem salvos.</p>}
      </div>
    </section>

    <section className={panel} hidden={stage !== "temas"}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">Personagens da história</h2><button type="button" className={button} disabled={busy} onClick={()=>void updateLibraryVisuals()}>Analisar identidades pendentes ({characterLibrary.filter(e=>!normalizeCharacterProfile(e.profile).visualIdentity).length})</button></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Escolher personagens salvos para o roteiro">
        {characterLibrary.map(entry => {
          const chosen = selectedCastIds.includes(entry.id);
          const thumb = libraryImageUrls[entry.storage_path];
          return <div key={entry.id} className={"w-[100px] rounded-lg border p-1.5 sm:w-28 " +
            (chosen ? "border-primary bg-primary/10" : "border-border")}>
            <button type="button" aria-pressed={chosen} disabled={busy}
              className="w-full text-left text-xs" onClick={() => toggleCastMember(entry.id)}>
              {thumb ? <img src={thumb} alt={entry.name} className="mx-auto h-16 w-16 rounded-md object-cover"/> :
                <div className="mx-auto h-16 w-16 rounded-md bg-surface-secondary"/>}
              <span className="mt-1 block truncate font-semibold" title={castDisplayName(entry.name)}>{castDisplayName(entry.name)}</span>
              <span className={chosen ? "font-semibold text-primary" : "text-muted"}>{chosen ? "✓ Selecionado" : "Selecionar"}</span>
            </button>
            {normalizeCharacterProfile(entry.profile).personality.length>0&&<p className="mt-1 truncate text-[10px] text-muted" title={normalizeCharacterProfile(entry.profile).personality.join(" · ")}>{normalizeCharacterProfile(entry.profile).personality.slice(0,2).join(" · ")}</p>}
            <button type="button" disabled={busy} className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-full border border-border px-2 py-1.5 text-[11px] font-semibold hover:border-primary hover:text-primary" onClick={()=>setEditingLibraryId(entry.id)}><span aria-hidden="true">✎</span> Editar perfil</button>
          </div>;
        })}
      </div>
      <p className="text-xs text-muted">{selectedCastIds.length} selecionados · até 3 por cena</p>
      <div className="space-y-3 rounded-xl border-2 border-primary/70 bg-primary/5 p-3" aria-label="Adicionar novos personagens">
        <label htmlFor="story-character-upload" className="block text-sm font-semibold">
          <span aria-hidden="true">＋ </span>Adicionar novos personagens
        </label>
        <input id="story-character-upload" type="file" multiple accept="image/png,image/jpeg,image/webp"
          className="block w-full cursor-pointer text-sm text-foreground file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-primary file:bg-primary file:px-3 file:py-2 file:font-semibold file:text-primary-foreground"
          disabled={busy} aria-label="Escolher arquivos de novos personagens"
          onChange={e => queueCastImages(e.currentTarget.files)}/>
        <p role="status" className="text-xs font-semibold">
          {castUploadQueue.length ? castUploadQueue.length + " imagem(ns) selecionada(s). Confira os nomes e envie abaixo." : "Nenhuma imagem selecionada."}
        </p>
        {castUploadQueue.map(item => <div key={item.id} className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2">
          <label className="min-w-0 flex-1 text-xs font-medium">
            <span className="block truncate" title={item.file.name}>{item.file.name}</span>
            <input className={field + " mt-1"} maxLength={100} aria-label={"Nome do personagem de " + item.file.name}
              value={item.name} disabled={busy}
              onChange={e => setCastUploadQueue(queue => queue.map(p => p.id === item.id ? {...p,name:e.target.value} : p))}/>
          </label>
          <button type="button" className={button + " !px-2 !py-1 !text-xs"} disabled={busy}
            onClick={() => setCastUploadQueue(queue => queue.filter(p => p.id !== item.id))}>Retirar</button>
        </div>)}
        <button type="button" className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40"
          disabled={busy || !user || castUploadQueue.length === 0}
          onClick={() => void savePreScriptCharacters()}>
          {busy ? "Enviando imagens..." : castUploadQueue.length ? "Enviar e salvar " + castUploadQueue.length + " imagem(ns)" : "Enviar e salvar imagens"}
        </button>
      </div>
    </section>
    <section hidden={stage !== "temas"}>
      <label className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium">Duração da história<select className={field+" !w-auto"} value={storyDuration} disabled={busy} onChange={e=>setStoryDuration(Number(e.target.value))}>{[20,40,60,80].map(n=><option key={n} value={n}>{n} segundos</option>)}</select></label>

      <div className={(storyMode === "theme" ? "flex" : "hidden")+" mb-3 flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-3"}>
        <label className="min-w-40 flex-1 text-sm font-medium">Tema do roteiro
          <select className={field + " mt-1"} value={newScriptTopicId} disabled={busy || deletingTopics}
            onChange={e => setNewScriptTopicId(e.target.value)} aria-label="Escolher tema para gerar roteiro">
            <option value="">Selecione um tema salvo</option>
            {topics.filter(t => t.user_id === user?.id).map(t => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>
        </label>
        <button type="button" className={button + " !bg-primary !text-primary-foreground !border-primary"}
          disabled={busy || deletingTopics || !topics.some(t => t.id === newScriptTopicId && t.user_id === user?.id)}
          onClick={() => {
            const chosen = topics.find(t => t.id === newScriptTopicId && t.user_id === user?.id);
            if (chosen) void generateScript(chosen);
          }}>Gerar roteiro</button>
      </div>
      {productionPlatform==="youtube-create" && storyMode==="description" && <button type="button" className={button+" !bg-primary !text-primary-foreground w-full mb-3"} disabled={busy||autoRunning||!user||storyTitle.trim().length<3||storySource.trim().length<15||!selectedCastIds.length} onClick={()=>void withAutoProduction(()=>createStoryFromText(true))}>Gerar vídeo automaticamente</button>}
      {storyMode !== "theme" && <button type="button" className={button+" !bg-primary !text-primary-foreground w-full mb-3"} disabled={busy||!user||storyTitle.trim().length<3||storySource.trim().length<15||!selectedCastIds.length} onClick={()=>void createStoryFromText()}>{busy?"Gerando...":"Gerar roteiro"}</button>}
      <details className="rounded-xl border border-border bg-surface p-3" hidden={storyMode !== "theme"}>
        <summary className="cursor-pointer text-sm font-semibold">Filtrar e ver temas salvos ({topics.length})</summary>
        <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted">{visibleTopics.length} exibidos</span>
          <button className={button + " !text-xs"} disabled={deletingTopics || busy || selectedVisibleCount === 0}
            onClick={() => void deleteSelectedTopics()}>Excluir selecionados ({selectedVisibleCount})</button>
        </div>
      <div className="flex flex-wrap gap-2">
        <input className={field + " min-w-36 flex-1"} value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Buscar tema" aria-label="Buscar temas por título ou assunto"/>
        <select className={field + " max-w-44"} value={subjectFilter} onChange={e => setSubjectFilter(e.target.value)} aria-label="Filtrar por assunto">
          <option value="">Todos os assuntos</option>{subjects.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <details className="rounded-lg border border-border px-2 py-2 text-xs">
          <summary className="cursor-pointer">Filtros</summary>
          <div className="space-y-2 pt-2">
            <select className={field} value={genreFilter} onChange={e => setGenreFilter(e.target.value as Genre)} aria-label="Filtrar por gênero">
              {genres.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
            <select className={field} value={characterStyleFilter}
              onChange={e => setCharacterStyleFilter(e.target.value as StoryCharacterStyle | "todos")}
              aria-label="Filtrar por tipo de personagem">
              <option value="todos">Todos os estilos</option>
              <option value="nao_definido">Sem estilo (antigos)</option>
              {STORY_CHARACTER_STYLES.map(style => <option key={style.value} value={style.value}>{style.label}</option>)}
            </select>
            <label className="flex items-center gap-2"><input type="checkbox" checked={onlySaved}
              onChange={e => setOnlySaved(e.target.checked)}/> Somente favoritos</label>
          </div>
        </details>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={allVisibleSelected} disabled={!visibleTopics.length || deletingTopics || busy}
          onChange={e => {
            const checked = e.target.checked;
            const visibleIds = new Set(visibleTopics.map(topic => topic.id));
            setSelectedTopicIds(current => checked
              ? [...new Set([...current, ...visibleIds])]
              : current.filter(id => !visibleIds.has(id)));
          }}/>
        Selecionar todos os temas exibidos ({visibleTopics.length})
      </label>
      <div className="max-h-96 space-y-1 overflow-y-auto">
        {visibleTopics.map(t => <div key={t.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
          <input type="checkbox" checked={selectedTopicIds.includes(t.id)} disabled={deletingTopics || busy}
            aria-label={"Selecionar " + t.title} onChange={() => toggleTopicSelection(t.id)}/>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold" title={t.title}>{t.title}</p>
          <button className={button + " !px-2 !py-1 !text-xs"} disabled={busy || deletingTopics}
            onClick={() => void generateScript(t)}>Roteiro</button>
          <details className="shrink-0 text-xs">
            <summary className="cursor-pointer px-1 py-1" aria-label={"Mais opções de " + t.title}>Mais</summary>
            <div className="space-y-2 pt-2">
              <p className="text-xs text-muted">{STORY_CHARACTER_STYLES.find(s => s.value === t.character_style)?.label || "Estilo não definido"}</p>
              <button className={button + " !px-2 !py-1 !text-xs"} disabled={busy || deletingTopics}
                onClick={() => void toggleSaved(t)}>{t.saved ? "Remover favorito" : "Favoritar"}</button>
              <button className={button + " !px-2 !py-1 !text-xs"} disabled={busy || deletingTopics}
                onClick={() => void createManualScript(t.title, t)}>Roteiro manual</button>
              <button className={button + " !px-2 !py-1 !text-xs"} disabled={busy || deletingTopics}
                onClick={() => {
                  if (window.confirm("Criar uma nova versão do roteiro? Isso gera uma nova história com IA. O roteiro anterior continuará salvo.")) {
                    void generateScript(t, true);
                  }
                }}>Nova versão (IA)</button>
            </div>
          </details>
        </div>)}
        {!visibleTopics.length && <p className="text-sm text-muted">Nenhum tema encontrado.</p>}
      </div>

        </div>
      </details>
    </section>

    <section hidden={stage !== "temas"}>
      <details className="rounded-xl border border-border bg-surface p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          Roteiros salvos ({projects.filter(p => p.user_id === user?.id).length})
        </summary>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" aria-label="Selecionar todos os roteiros salvos"
                checked={projects.length > 0 && projects.every(p => p.user_id !== user?.id || selectedProjectIds.includes(p.id))}
                disabled={deletingProjects || !projects.length}
                onChange={e => {
                  setPendingProjectDeletion([]); setProjectDeletionError(""); setProjectDeletionNotice("");
                  setSelectedProjectIds(e.target.checked
                    ? projects.filter(p => p.user_id === user?.id).map(p => p.id) : []);
                }}/>
              Selecionar todos ({projects.filter(p => p.user_id === user?.id).length})
            </label>
            <button type="button" className={button + " !text-xs"} disabled={deletingProjects}
              onClick={prepareProjectDeletion}>
              {deletingProjects ? "Excluindo..." : "Excluir selecionados (" + selectedProjectIds.length + ")"}
            </button>
          </div>
          {pendingProjectDeletion.length > 0 && <div role="group" aria-label="Confirmar exclusão de roteiros"
            className="space-y-2 rounded-xl border border-red-400 p-3">
            <p className="text-sm font-semibold text-red-600">Excluir definitivamente {pendingProjectDeletion.length} roteiro(s)?</p>
            <p className="text-xs text-muted">Os prompts, registros de vídeo e tarefas vinculadas serão removidos da lista do Meu Vendedor. Os MP4s já baixados ou publicados não serão alterados. Esta ação não pode ser desfeita.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button + " !border-red-500 !text-red-600"} disabled={deletingProjects}
                onClick={() => void deleteSelectedProjects()}>
                {deletingProjects ? "Excluindo..." : "Confirmar exclusão"}
              </button>
              <button type="button" className={button} disabled={deletingProjects}
                onClick={() => { setPendingProjectDeletion([]); setProjectDeletionError(""); }}>
                Cancelar
              </button>
            </div>
          </div>}
          {projectDeletionError && <p role="alert" className="rounded-lg border border-red-500 p-2 text-sm text-red-600">{projectDeletionError}</p>}
          {projectDeletionNotice && <p role="status" className="rounded-lg border border-border p-2 text-sm">{projectDeletionNotice}</p>}
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {projects.filter(p => p.user_id === user?.id).map(saved => (
              <div key={saved.id} className="flex items-center gap-3 rounded-lg border border-border p-3">
                {saved.narrative_plan?.productionPlatform && <img className="h-9 w-9 object-contain"
                  src={"/stories/tools/" + saved.narrative_plan.productionPlatform + ".svg"}
                  alt={PLATFORM_GUIDES[saved.narrative_plan.productionPlatform].name}/>}
                <input type="checkbox" checked={selectedProjectIds.includes(saved.id)}
                  aria-label={"Selecionar roteiro " + saved.title}
                  disabled={deletingProjects}
                  onChange={e => {
                    setPendingProjectDeletion([]); setProjectDeletionError(""); setProjectDeletionNotice("");
                    setSelectedProjectIds(current => e.target.checked
                      ? [...new Set([...current, saved.id])] : current.filter(id => id !== saved.id));
                  }}/>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" title={saved.title}>{saved.title}</p>
                  <p className="text-xs text-muted">{saved.scenes.length} cenas · {saved.status === "approved" ? "Aprovado" : "Rascunho salvo"}</p>
                </div>
                <button type="button" className={button + " shrink-0 !px-3 !py-2 !text-xs"} disabled={busy || deletingProjects}
                  onClick={() => void openProject(saved, true)}>Selecionar roteiro</button>
                {saved.status==="approved"&&saved.narrative_plan?.literaryStory&&<button type="button" className={button+" shrink-0 !px-2 !py-2 !text-xs"} disabled={busy||deletingProjects} onClick={()=>void beginContinuation(saved)}>Criar continuação</button>}
              </div>
            ))}
            {!projects.some(p => p.user_id === user?.id) && (
              <p className="text-sm text-muted">Nenhum roteiro salvo ainda.</p>
            )}
          </div>
        </div>
      </details>
    </section>

    {stage === "roteiro" && !project && <section className={panel}>
      <h2 className="font-semibold">Roteiro ainda não iniciado</h2>
      <p className="text-sm text-muted">Crie ou selecione uma história para começar.</p>
      <button className={button} onClick={() => setStage("temas")}>Voltar aos temas</button>
    </section>}
    {stage === "roteiro" && project && user && project.user_id === user.id && <section className={panel}>
      {sceneWorkbenchStep !== "prompt" && <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold truncate">{activeTopic?.title || project.title}</h2>
          <p className="text-xs text-muted">Cena {expandedScene}/{project.scenes.length} · 10s por cena · {project.scenes.filter(s => s.action.trim() && s.setting.trim()).length} prontas</p>
        </div>
        <button type="button" className={button + " shrink-0 !px-2 !py-1 !text-xs"} onClick={() => setStage("temas")}>Temas</button>
      </div>}
      {sceneWorkbenchStep !== "prompt" && project.narrative_plan?.sourceMode && <p className="text-xs text-muted">Produção: {project.narrative_plan.productionPlatform ? PLATFORM_GUIDES[project.narrative_plan.productionPlatform].name : "Roteiro anterior (formato original)"}</p>}
      {sceneWorkbenchStep !== "prompt" && project.status === "draft" && (project.narrative_plan?.sourceMode || project.scenes.some(s => !s.action.trim() || !s.setting.trim())) &&
        <div className="flex flex-wrap items-center gap-2">
          <button className={button + " !px-3 !py-1.5"} disabled={busy}
            onClick={() => {
              if (project.narrative_plan?.sourceMode || project.scenes.every(s => !s.action.trim() && !s.setting.trim())) {
                void resumeFullScript();
              } else if (window.confirm("Este rascunho antigo possui cenas parciais. Preserve as cenas já existentes e complete manualmente.")) {
                void generateRemainingScenes();
              }
            }}>{project.narrative_plan?.sourceMode ? "Continuar roteiro" : project.scenes.every(s => !s.action.trim() && !s.setting.trim()) ? "Gerar roteiro completo · IA" : "Continuar roteiro"}</button>
          {project.narrative_plan?.sourceMode && !project.narrative_plan.productionPlatform && !busy &&
             <button type="button" className={button+" !px-3 !py-1.5"} onClick={()=>void resumeFullScript(true)}>Continuar no formato YouTube Create</button>}
           {busy && sceneProgress && <button className={button + " !px-3 !py-1.5"}
            onClick={() => { stopSceneQueue.current = true; }}>Parar após esta cena</button>}
          
        </div>}
      {project.narrative_plan?.literaryStory && sceneWorkbenchStep === "roteiro" && <details className="rounded-xl border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">História original</summary><p className="mt-3 whitespace-pre-wrap text-sm">{project.narrative_plan.literaryStory}</p></details>}
      {error && <p role="alert" className="rounded-xl border border-red-500 p-3 text-sm text-red-600 whitespace-pre-wrap">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-border p-2 text-xs">{message}</p>}
      {sceneWorkbenchStep !== "prompt" && <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" aria-label="Progresso das cenas geradas">
        <div className="h-full rounded-full bg-primary" style={{ width: project.scenes.filter(s => s.action.trim() && s.setting.trim()).length / project.scenes.length * 100 + "%" }}/>
      </div>}
      {project.status !== "draft" && sceneWorkbenchStep !== "prompt" && <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs font-semibold">Produzir a partir da cena <select className={field+" !w-auto"} value={expandedScene} disabled={busy} onChange={e=>selectWorkbenchScene(Number(e.target.value))}>{project.scenes.map(scene=><option key={scene.number} value={scene.number}>{scene.number}{storyClips[scene.number]?" · vídeo salvo":""}</option>)}</select></label>
        <button type="button" className={button} disabled={busy} onClick={()=>setSceneWorkbenchStep("prompt")}>Preparar vídeo da cena {expandedScene}</button>
        {project.scenes.find(scene=>scene.number>=expandedScene&&!storyClips[scene.number]) && <button type="button" className={button} disabled={busy} onClick={()=>{const next=project.scenes.find(scene=>scene.number>=expandedScene&&!storyClips[scene.number]);if(next){selectWorkbenchScene(next.number);setSceneWorkbenchStep("prompt");}}}>Próximo vídeo pendente</button>}
      </div>}
      {project.narrative_plan?.sceneReviews?.["0"] && <div className="rounded-xl border border-amber-500 bg-amber-50 p-3 text-sm text-amber-950 space-y-2"><p className="font-semibold">Revisão geral da história</p><p>{project.narrative_plan.sceneReviews["0"].message}</p><p className="whitespace-pre-wrap">Original: {project.narrative_plan.sceneReviews["0"].original}</p><p className="whitespace-pre-wrap">IA: {project.narrative_plan.sceneReviews["0"].adapted}</p><button className={button} disabled={busy} onClick={()=>void resolveSceneReview("0","accept")}>Aceitar divergência</button> <button className={button} disabled={busy} onClick={()=>void resolveSceneReview("0","manual")}>Confirmar revisão manual</button></div>}
      {Object.keys(project.narrative_plan?.sceneWarnings||{}).length>0 && <p role="status" className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">Cenas amarelas: sugestões de revisão editorial. A produção não é bloqueada por esses alertas.</p>}
      {project.narrative_plan?.productionPlatform==="youtube-create" && !!project.narrative_plan.missingCharacters?.length && <p className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">Personagens selecionados não utilizados: {project.narrative_plan.missingCharacters.join(", ")}.</p>}
      {sceneWorkbenchStep !== "prompt" && <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Cenas prontas para produzir">
        {project.scenes.map(s =>
          <button key={s.number} type="button" aria-current={expandedScene === s.number ? "step" : undefined}
            className={"shrink-0 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors " +
              (project.narrative_plan?.sceneReviews?.[String(s.number)]?.kind==="technical" ? "border-red-500 bg-red-100 text-red-950" : project.narrative_plan?.sceneReviews?.[String(s.number)] || project.narrative_plan?.sceneWarnings?.[String(s.number)]?.length ? "border-amber-500 bg-amber-100 text-amber-950" : expandedScene === s.number ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:bg-surface-secondary")}
            onClick={() => selectWorkbenchScene(s.number)}>
            Cena {s.number} {project.narrative_plan?.sceneReviews?.[String(s.number)] ? "· revisar" : project.narrative_plan?.sceneWarnings?.[String(s.number)]?.length ? "· atenção" : storyClips[s.number] ? "· vídeo salvo" : s.action.trim() && s.setting.trim() ? "✓" : "· pendente"}
          </button>)}
      </nav>}
      {sceneWorkbenchStep !== "prompt" && <div className="rounded-2xl border border-border bg-surface-secondary/30 p-3 space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Etapas da cena selecionada">
          {([
            ["roteiro", "1 · Revisar roteiro"],
            ["personagens", "2 · Personagens e imagens"],
            ["prompt", "3 · Preparar e copiar prompt"],
          ] as const).map(([step,label]) =>
            <button key={step} type="button" aria-pressed={sceneWorkbenchStep === step}
              className={"rounded-xl px-3 py-2 text-sm font-semibold transition-colors " +
                (sceneWorkbenchStep === step ? "bg-primary text-primary-foreground" : "border border-border bg-surface hover:bg-surface-secondary")}
              onClick={() => setSceneWorkbenchStep(step)}>{label}</button>)}
        </div>
        {sceneWorkbenchStep === "roteiro" && project.status === "draft" && <details className="rounded-xl border border-border p-2">
          <summary className="cursor-pointer text-xs font-semibold">Opções avançadas de geração (manual, pode consumir cota)</summary>
          <div className="flex flex-wrap gap-2 pt-3">
            <span className="text-xs text-muted">A geração de cenas restantes está disponível no topo do quadro.</span>
          </div>
          <p className="text-xs text-muted pt-2">Quatro cenas por chamada, sem retentativa após erro. Se a IA falhar, você pode editar manualmente. Nenhuma chave de temas é reutilizada.</p>
        </details>}
        {busy && sceneProgress && <p role="status" className="rounded-xl border border-border p-2 text-sm">{sceneProgress}</p>}
      </div>}
      {sceneWorkbenchStep === "personagens" && <div className="rounded-xl border border-border p-3 space-y-3">
        <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Imagens dos personagens</h3>
          <button className={button + " !text-xs !px-2 !py-1"} disabled={busy} onClick={() => void refreshCharacterImages().catch(()=>setError("Não foi possível atualizar as imagens."))}>Atualizar</button></div>
        {project.scenes.filter(scene => scene.number === expandedScene).map(scene => {
          const present = project.characters.map((character,index) => ({character,index}))
            .filter(({character}) => scene.characters.includes(character.name));
          return <div key={scene.number} className="space-y-3">
            <p className="text-xs text-muted">Cena {scene.number}: escolha a imagem de cada personagem pelo retrato.</p>
            {present.length === 0 && <p className="text-xs text-muted">Nenhum personagem indicado nesta cena. Revise os personagens no roteiro.</p>}
            {present.map(({character:char,index:ci}) => {
              const path = char.referenceImagePath;
              const url = path && (characterImageUrls[path] || libraryImageUrls[path]);
              const editing = editingCharacterIndex === ci;
              const adding = addingCharacterImageIndex === ci;
              return <div key={ci} className="rounded-xl border border-border p-3 space-y-3">
                <div className="flex items-center gap-2">
                  {url ? <img src={url} alt={char.name} onError={()=>{if(path)recoverReferenceImage(path);}} className="h-12 w-12 rounded-lg object-cover"/> : <div className="h-12 w-12 rounded-lg bg-surface-secondary"/>}
                  <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{char.name}</p>
                    {path && <p className="text-xs text-muted">Imagem salva</p>}</div>
                </div>
                {project.status === "draft" && <details className="rounded-lg border border-border p-2">
                  <summary className="cursor-pointer text-xs font-semibold">Gerar nova imagem (opcional)</summary>
                  <div className="space-y-2 pt-2">
                  <label className="block text-xs font-semibold">Como você quer este personagem?
                    <textarea className={field + " mt-1 min-h-24 resize-y"} rows={3} maxLength={1200}
                      placeholder={char.visual || "Descreva aparência, roupas, expressão e estilo visual"}
                      value={imagePrompts[ci] ?? ""}
                      onChange={e => setImagePrompts(old => ({ ...old, [ci]: e.target.value }))}/>
                  </label>
                  <button type="button" className={button + " !bg-primary !text-primary-foreground !border-primary"}
                    disabled={busy || !imageConfigured || !(imagePrompts[ci]?.trim() || char.visual.trim())}
                    onClick={() => void generateCharacterReference(ci)}>
                    {busy ? "Gerando imagem..." : "Gerar e salvar imagem"}
                  </button>
                  {!imageConfigured && <p className="text-xs text-muted">Geração pela API desativada para evitar cobrança: o Nano Banana não tem faixa gratuita na API. Você ainda pode enviar uma imagem criada no Google AI Studio em Outras opções.</p>}
                  </div>
                </details>}
                <details className="rounded-lg border border-border p-2">
                  <summary className="cursor-pointer text-xs font-semibold">Outras opções: imagens salvas, edição e envio manual</summary>
                  <div className="space-y-3 pt-3">
                    <a className="text-xs underline" href="https://aistudio.google.com/prompts/new_chat?model=gemini-3.1-flash-lite-image"
                      target="_blank" rel="noopener noreferrer">Abrir Google AI Studio para criar imagem e importar depois</a>
                  {project.status === "draft" && <button type="button" className={button + " !px-2 !py-1 !text-xs"}
                    aria-expanded={editing} onClick={() => {setEditingCharacterIndex(editing ? null : ci);setAddingCharacterImageIndex(null);}}>
                    {editing ? "Fechar edição" : "Editar ficha"}
                  </button>}
                <div role="group" aria-label={"Escolher imagem para " + char.name} className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
                  {characterLibrary.filter(entry => entry.storage_path.includes("/library/" + project.character_style + "/") ||
                    entry.storage_path === path).map(entry => {
                    const thumb = libraryImageUrls[entry.storage_path];
                    return <button key={entry.id} type="button" title={entry.name} aria-label={"Selecionar " + entry.name + " para " + char.name}
                      aria-pressed={path === entry.storage_path} disabled={busy || !thumb || project.status !== "draft"}
                      onClick={() => void chooseLibraryImage(ci,entry)}
                      className={"overflow-hidden rounded-lg border-2 p-1 text-left " +
                        (path === entry.storage_path ? "border-primary bg-primary/10" : "border-border hover:border-primary/60")}>
                      {thumb ? <img src={thumb} alt="" className="aspect-square w-full rounded object-cover"/> : <div className="aspect-square bg-surface-secondary"/>}
                      <span className="block truncate pt-1 text-[11px]">{entry.name}</span>
                    </button>;
                  })}
                  {project.status === "draft" && <button type="button"
                    className="rounded-lg border border-dashed border-primary p-2 text-xs font-semibold"
                    aria-expanded={adding} onClick={() => {setAddingCharacterImageIndex(adding ? null : ci);setEditingCharacterIndex(null);}}>＋ Nova imagem</button>}
                </div>
                {characterLibrary.every(entry => !entry.storage_path.includes("/library/" + project.character_style + "/")) &&
                  <p className="text-xs text-muted">Ainda não há imagens cadastradas para este tipo de personagem.</p>}
                {characterLibrary.some(entry => !entry.storage_path.includes("/library/" + project.character_style + "/") && entry.storage_path !== path) &&
                  <details className="rounded-lg border border-border p-2">
                    <summary className="cursor-pointer text-xs font-semibold">Ver imagens antigas ou de outros tipos</summary>
                    <div className="grid grid-cols-3 gap-2 pt-2 sm:grid-cols-5 lg:grid-cols-7">
                      {characterLibrary.filter(entry => !entry.storage_path.includes("/library/" + project.character_style + "/") &&
                        entry.storage_path !== path).map(entry => {
                        const thumb=libraryImageUrls[entry.storage_path];
                        return <button key={entry.id} type="button" disabled={busy || !thumb || project.status !== "draft"}
                          aria-label={"Selecionar imagem antiga " + entry.name + " para " + char.name}
                          onClick={() => void chooseLibraryImage(ci,entry)}
                          className="overflow-hidden rounded-lg border border-border p-1 text-left">
                          {thumb ? <img src={thumb} alt="" className="aspect-square w-full rounded object-cover"/> :
                            <div className="aspect-square bg-surface-secondary"/>}
                          <span className="block truncate pt-1 text-[11px]">{entry.name}</span>
                        </button>;
                      })}
                    </div>
                  </details>}
                {editing && project.status === "draft" && <div className="space-y-2 rounded-lg bg-surface-secondary p-3">
                  <p className="text-sm font-semibold">Editar ficha de {char.name}</p>
                  <label className="block text-xs">Nome<input className={field + " mt-1"} maxLength={100} value={characterNameDrafts[project.id + ":" + ci] ?? char.name}
                    onChange={e => setCharacterNameDrafts(old => ({ ...old, [project.id + ":" + ci]: e.target.value }))}
                    onBlur={() => applyCharacterName(ci)}/></label>
                  <label className="block text-xs">Função<input className={field + " mt-1"} maxLength={180} value={char.role}
                    onChange={e => updateCharacter(ci,{role:e.target.value})}/></label>
                  <label className="block text-xs">Aparência e roupas<textarea className={field + " mt-1"} rows={2} maxLength={1100} value={char.visual}
                    onChange={e => updateCharacter(ci,{visual:e.target.value})}/></label>
                  <label className="block text-xs">Voz<textarea className={field + " mt-1"} rows={2} maxLength={450} value={char.voice}
                    onChange={e => updateCharacter(ci,{voice:e.target.value})}/></label>
                  {path && <button className={button + " !text-xs"} onClick={() => void downloadReference(path,char.name)}>Baixar imagem</button>}
                  <button className={button + " !text-xs"} disabled={busy} onClick={() => void saveScript(false)}>Salvar alterações</button>
                </div>}
                {adding && project.status === "draft" && <div className="space-y-2 rounded-lg bg-surface-secondary p-3">
                  <p className="text-xs font-semibold">Enviar imagem existente de {char.name}</p>
                  <label className="block text-xs">Nome da imagem
                    <input className={field + " mt-1"} maxLength={100}
                      value={imageNames[ci] ?? ""} placeholder={char.name}
                      onChange={e => setImageNames(old => ({...old,[ci]:e.target.value}))}/>
                  </label>
                  <label className="block text-xs">Enviar foto (PNG, JPG ou WebP, até 10 MB)
                    <input type="file" className="mt-1 block w-full text-xs" accept="image/png,image/jpeg,image/webp" disabled={busy}
                      onChange={e => {const file=e.currentTarget.files?.[0];void uploadReference(ci,file);e.currentTarget.value="";}}/>
                  </label>
                </div>}
                  </div>
                </details>
              </div>;
            })}
          </div>;
        })}
        <details className="rounded-lg border border-border p-2">
          <summary className="cursor-pointer text-xs font-semibold">Gerenciar biblioteca e envio em lote</summary>
          <div className="space-y-2 pt-2">
            {project.status === "draft" && <label className="block text-xs">Adicionar várias imagens
              <input type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={busy} className="block w-full"
                onChange={e => {const files=e.currentTarget.files;void uploadCharacterBatch(files);e.currentTarget.value="";}}/>
            </label>}
            <p className="text-xs text-muted">Imagens em lote serão associadas primeiro aos personagens sem referência.</p>
            {characterLibrary.map(entry=><div key={entry.id} className="flex items-center justify-between gap-2 border-b border-border py-2 text-xs"><span className="truncate">{entry.name}</span><button type="button" disabled={busy} className={button+" !text-xs !px-2 !py-1"} onClick={()=>setEditingLibraryId(entry.id)}>Editar perfil</button></div>)}
          </div>
        </details>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button + " inline-flex items-center gap-2"}
              disabled={flowOpening || flowSubmitting || Boolean(flowJob && FLOW_JOB_ACTIVE.has(flowJob.status))}
              onClick={() => void startFlowHidden()}>
              <img src="/stories/tools/google-flow.svg" alt="" className="h-5 w-5"/>
              {flowOpening ? "Iniciando..." : "Iniciar navegador do Flow"}
            </button>
            {flowReady && <span role="status" className="text-xs text-green-700">Flow conectado</span>}
          </div>
          <button className={button + " !bg-primary !text-primary-foreground !border-primary"}
            onClick={() => setSceneWorkbenchStep("prompt")}>Continuar: preparar prompt</button>
        </div>
        {flowStatusError && <p role="alert" className="text-xs text-red-600">{flowStatusError}</p>}
        {renderFlowDebugPanel()}
      </div>}
      {sceneWorkbenchStep === "roteiro" && project.status === "draft" && <div className="rounded-xl border border-border p-3 space-y-3" aria-label="Alterar personagem">
        <h3 className="font-semibold">Alterar personagem · Cena {expandedScene}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-semibold">Personagem que vai entrar
            <select className={field + " mt-1"} value={globalCharacterAfter} disabled={busy}
              onChange={e => setGlobalCharacterAfter(e.target.value)}>
              <option value="">Escolha quem vai entrar</option>
              {project.characters.filter(ch => !project.scenes.find(scene => scene.number === expandedScene)?.characters.includes(ch.name))
                .map(ch => <option key={ch.name} value={ch.name}>{ch.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold">Personagem que vai sair
            <select className={field + " mt-1"} value={globalCharacterBefore} disabled={busy}
              onChange={e => setGlobalCharacterBefore(e.target.value)}>
              <option value="">Escolha quem vai sair</option>
              {project.scenes.find(scene => scene.number === expandedScene)?.characters.map(name =>
                <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        </div>
        <button type="button" className={button + " !bg-primary !text-primary-foreground !border-primary"}
          disabled={busy || !globalCharacterBefore || !globalCharacterAfter}
          onClick={() => void changeCharacterInScene()}>Trocar nesta cena</button>
      </div>}
      {sceneWorkbenchStep !== "personagens" && <div className="space-y-2">
        {project.scenes.filter(s => s.number === expandedScene).map(s => {
          const i = s.number - 1;
          const filled = Boolean(s.setting.trim() && s.action.trim());
          const expanded = expandedScene === s.number;
          const warnings=project.narrative_plan?.sceneWarnings?.[String(s.number)]||[];
          const review=project.narrative_plan?.sceneReviews?.[String(s.number)];
          const chosenPlatform = selectedPlatformByScene[s.number] || platform;
          const scenePromptText = scenePromptDrafts[promptKey(s.number, chosenPlatform)] || "";
          return <div key={s.number} id={"story-scene-" + s.number}
            className={"rounded-xl border overflow-hidden "+(review?.kind==="technical"?"border-red-500":review||warnings.length?"border-amber-500 bg-amber-50":"border-border bg-surface")}>
            {review&&<div className="p-3 space-y-2 text-sm"><p className="font-semibold">{review.kind==="technical"?"Erro técnico — correção obrigatória":"Divergência — decisão do usuário"}</p><p>{review.message}</p>{review.original&&<p className="whitespace-pre-wrap">Original: {review.original}</p>}{review.adapted&&<p className="whitespace-pre-wrap">IA: {review.adapted}</p>}<div className="flex flex-wrap gap-2">{review.source&&<button className={button} disabled={busy} onClick={()=>void resolveSceneReview(String(s.number),"retry")}>Corrigir com IA</button>}{review.kind==="editorial"&&<button className={button} disabled={busy} onClick={()=>void resolveSceneReview(String(s.number),"accept")}>Aceitar adaptação</button>}<button className={button} disabled={busy} onClick={()=>void resolveSceneReview(String(s.number),"manual")}>Confirmar edição manual</button></div></div>}
            {warnings.length>0&&<div role="status" className="border-b border-amber-300 bg-amber-100 px-3 py-2 text-xs text-amber-950">{warnings.map((warning,index)=><p key={index}>{warning}</p>)}</div>}
            {sceneWorkbenchStep === "prompt" ? <h3 className="px-3 py-3 text-sm font-semibold">Cena {s.number} · {s.title}</h3> : <>
            <button type="button" className="w-full px-3 py-2 text-left flex items-center justify-between gap-3"
              aria-expanded={expanded} aria-controls={"story-fields-" + s.number}
              onClick={() => setSceneWorkbenchStep("roteiro")}>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Cena {s.number} · {s.title} · 10s</span>
                <span className="block truncate text-xs text-muted">
                  {filled ? s.action : "Cena ainda não gerada"}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted">{filled ? "Preenchida" : "Pendente"} · {expanded ? "Recolher" : "Abrir"}</span>
            </button>
            </>}
            {(expanded || sceneWorkbenchStep === "prompt") && <div id={"story-fields-" + s.number} className="border-t border-border px-3 py-3 grid gap-2 sm:grid-cols-2">
              {sceneWorkbenchStep === "roteiro" && <>
              <label className="text-xs font-semibold sm:col-span-2">Título
                <input className={field + " mt-1 py-1.5"} maxLength={160} value={s.title}
                  disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow")} onChange={e => updateScene(i, { title: e.target.value })}/>
              </label>
              <label className="text-xs font-semibold">Cenário
                <textarea className={field + " mt-1 min-h-12 resize-y py-1.5"} rows={2}
                  value={s.setting} disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow")}
                  onChange={e => updateScene(i, { setting: e.target.value })}/>
              </label>
              <label className="text-xs font-semibold">Ação
                <textarea className={field + " mt-1 min-h-12 resize-y py-1.5"} rows={2}
                  value={s.action} disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow")}
                  onChange={e => updateScene(i, { action: e.target.value })}/>
              </label>
              <label className="text-xs font-semibold sm:col-span-2">Falas (Nome: texto)
                <textarea className={field + " mt-1 min-h-10 resize-y py-1.5"} rows={2}
                  value={sceneDialogueDrafts[project.id + ":" + s.number] ?? s.dialogue.map(d => d.speaker + ": " + d.text).join("\n")}
                  disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow")}
                  onChange={e => {
                    const raw = e.target.value;
                    setSceneDialogueDrafts(old => ({ ...old, [project.id + ":" + s.number]: raw }));
                    // Keep the exact typed value in the textarea; update parsed scene data separately.
                    updateScene(i, { dialogue: parseStoryDialogueDraft(raw).dialogue });
                  }}/>
              </label>
              <div className="sm:col-span-2 space-y-2">
                <span className="block text-xs font-semibold">Personagens presentes nesta cena (até 3)</span>
                <div className="flex flex-wrap gap-3">
                  {project.characters.map(ch => {
                    const selected = s.characters.includes(ch.name);
                    return <label key={ch.name} className="flex items-center gap-1.5 text-xs">
                      <input type="checkbox" checked={selected} disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow") || (!selected && s.characters.length >= 3)}
                        onChange={e => {
                          const next = e.target.checked
                            ? [...s.characters, ch.name]
                            : s.characters.filter(name => name !== ch.name);
                          updateScene(i, { characters: next });
                          setSceneCharacterDrafts(old => {
                            const copy = { ...old }; delete copy[project.id + ":" + s.number]; return copy;
                          });
                        }}/>
                      {ch.name}
                    </label>;
                  })}
                </div>
                <label className="block text-xs font-semibold">Adicionar fala de um personagem
                  <select className={field + " mt-1 py-1.5"} value="" disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow")}
                    onChange={e => {
                      const name = e.target.value;
                      if (!name) return;
                      const key = project.id + ":" + s.number;
                      const current = sceneDialogueDrafts[key] ?? s.dialogue.map(d => d.speaker + ": " + d.text).join("\n");
                      const next = (current.trimEnd() ? current.trimEnd() + "\n" : "") + name + ": ";
                      setSceneDialogueDrafts(old => ({ ...old, [key]: next }));
                      updateScene(i, { characters: s.characters.includes(name) ? s.characters : [...s.characters, name] });
                    }}>
                    <option value="">Escolha o personagem para adicionar uma fala</option>
                    {project.characters.map(ch => <option key={ch.name} value={ch.name} disabled={!s.characters.includes(ch.name) && s.characters.length >= 3}>{ch.name}</option>)}
                  </select>
                </label>
              </div>
              <label className="text-xs font-semibold">Transição e ligação com a próxima cena
                <input className={field + " mt-1 py-1.5"} value={s.transition}
                  disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow")} onChange={e => updateScene(i, { transition: e.target.value })}/>
              </label>
              <p className="text-xs text-muted sm:col-span-2">Fala: {countStoryWords({...s,dialogue:sceneDialogueDrafts[project.id+":"+s.number]===undefined?s.dialogue:parseStoryDialogueDraft(sceneDialogueDrafts[project.id+":"+s.number]).dialogue})}/{project.narrative_plan?.productionPlatform==="google-flow" ? flowSpeechBudget(project.narrative_plan.flowDurationSeconds,s.dialogue.length) : 22} palavras · {project.narrative_plan?.productionPlatform==="google-flow" ? "estimativa editorial" : "10 segundos"}</p>
              {!filled && project.status === "draft" && <div className="flex flex-wrap items-center gap-2">
                <button className={button + " !bg-primary !text-primary-foreground !border-primary"} disabled={busy} onClick={() => void generateNextScene()}>Preparar roteiro a partir da cena {s.number} · IA</button>

                <span className="text-xs text-muted">Se houver erro 503, o Google está indisponível. A cena anterior continua salva. Nenhuma tentativa automática é feita.</span>
              </div>}
              <div className="flex flex-wrap gap-2">
                <button className={button} disabled={busy || (project.status !== "draft" && project.narrative_plan?.productionPlatform !== "youtube-create" && project.narrative_plan?.productionPlatform !== "google-flow")} onClick={() => void (project.status !== "draft" && project.narrative_plan?.productionPlatform === "google-flow" ? saveFlowSceneCorrection(s.number) : project.status !== "draft" && project.narrative_plan?.productionPlatform === "youtube-create" ? saveYoutubeSceneDialogue(s.number) : saveScript(false))}>Salvar roteiro desta cena</button>
                {filled && <button className={button + " !bg-primary !text-primary-foreground !border-primary"} onClick={() => setSceneWorkbenchStep("personagens")}>Continuar: personagens e imagens</button>}
              </div>
              </>}
              {sceneWorkbenchStep === "prompt" && !filled && <p className="sm:col-span-2 text-sm text-muted">Preencha e salve a cena antes de preparar o prompt.</p>}
              {sceneWorkbenchStep === "prompt" && !filled && <div className="sm:col-span-2">
                <button type="button" className={button} onClick={() => setSceneWorkbenchStep("roteiro")}>Voltar para roteiro</button>
              </div>}
              {filled && sceneWorkbenchStep === "prompt" && <div className="sm:col-span-2 rounded-xl border border-border p-3 space-y-3">
                <div className="flex flex-wrap gap-2" aria-label="Personagens desta cena">
                  {s.characters.map(name => project.characters.find(char => char.name === name)).filter((char): char is Character => Boolean(char)).map((char, imageIndex) => {
                    const imagePath=char.referenceImagePath;
                    const url=imagePath && (characterImageUrls[imagePath] || libraryImageUrls[imagePath]);
                    return <div key={char.name} className="w-20 space-y-1 text-center">
                      {url ? <img src={url} alt={"Imagem de " + char.name} onError={()=>{if(imagePath)recoverReferenceImage(imagePath);}} className="aspect-square w-full rounded-lg object-cover"/> :
                        <div className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted">Sem foto</div>}
                      <p className="truncate text-xs font-medium" title={char.name}>Imagem {imageIndex + 1} · {char.name}</p>
                    </div>;
                  })}
                </div>
                <div role="group" aria-label="Ferramenta para gerar o prompt" className="grid grid-cols-3 gap-2">
                  {platformOptions.map(item => <button type="button" key={item.value} disabled={busy}
                    aria-label={"Selecionar " + item.label} aria-pressed={chosenPlatform === item.value}
                    onClick={() => {setSelectedPlatformByScene(old => ({...old,[s.number]:item.value}));setCopiedScenePrompt(null);}}
                    className={"min-w-0 rounded-xl border-2 p-2 text-center " +
                      (chosenPlatform === item.value ? "border-primary bg-primary/10" : "border-border hover:border-primary/60")}>
                    <img src={"/stories/tools/" + item.value + ".svg"} alt="" className="mx-auto h-14 w-full rounded-lg object-contain"/>
                    <span className="block pt-1 text-xs font-semibold">{item.label}</span>
                  </button>)}
                </div>
                {chosenPlatform === "youtube-create" && <div className="space-y-2 rounded-lg border border-border p-3">
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <input type="checkbox" checked={Boolean(youtubeVoiceoverByScene[s.number])} disabled={busy}
                      onChange={e => setYoutubeVoiceoverByScene(old => ({ ...old, [s.number]: e.target.checked }))}/>
                    Vídeo sem falas geradas (fazer locução no editor)
                  </label>
                  <p className="text-xs text-muted">O modo normal reúne todas as falas da cena no mesmo prompt. A locução manual é opcional. O roteiro original permanece salvo.</p>
                  {youtubeVoiceoverByScene[s.number] && s.dialogue.length > 0 && <div className="text-xs">
                    <p className="font-semibold">Falas para gravar no editor:</p>
                    {s.dialogue.map((line,i) => <p key={i}>{line.speaker}: “{line.text}”</p>)}
                  </div>}
                </div>}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button type="button"
                    className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-5 py-3 text-sm font-bold text-sky-900 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-100 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300/70 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 dark:border-sky-400/40 dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
                    disabled={busy} onClick={() => void prepareScenePrompt(s.number,false)}>
                    <span aria-hidden="true" className="text-lg leading-none">✦</span>
                    Gerar prompt sem IA
                  </button>
                  <button type="button"
                    className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-violet-400/40 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg shadow-violet-700/20 transition-all duration-200 hover:-translate-y-0.5 hover:from-indigo-500 hover:via-violet-500 hover:to-fuchsia-500 hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-400/60 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
                    disabled={busy} onClick={() => void prepareScenePrompt(s.number,true)}>
                    <span aria-hidden="true" className="text-lg leading-none">✧</span>
                    Gerar prompt com IA
                  </button>
                </div>
                {scenePromptText.trim() && <>
                <label className="block text-xs font-semibold">Prompt completo — cena {s.number}
                  <textarea className={field + " mt-1 resize-y"} rows={4} value={scenePromptText}
                    onChange={e => {
                      setScenePromptDrafts(old => ({ ...old, [promptKey(s.number, chosenPlatform)]: e.target.value }));
                      setCopiedScenePrompt(null);
                    }} onBlur={e => void autoSaveScenePrompt(s.number, chosenPlatform, e.currentTarget.value)}
                    placeholder="O prompt desta cena aparecerá aqui para revisão e cópia."/>
                </label>
                <p className={"text-xs font-semibold " + (countStoryPromptCharacters(scenePromptText) > PLATFORM_GUIDES[chosenPlatform].absoluteChars ? "text-red-600" : "text-muted")}>
                  {countStoryPromptCharacters(scenePromptText)}/{PLATFORM_GUIDES[chosenPlatform].absoluteChars} caracteres
                  {countStoryPromptCharacters(scenePromptText) > PLATFORM_GUIDES[chosenPlatform].absoluteChars ? " — acima do limite; refaça a versão compacta antes de copiar." : " — dentro do limite."}
                </p>
                <div className="flex flex-wrap items-center gap-2" aria-label="Copiar prompt e baixar imagens dos personagens">
                  <button type="button" className={button + " !bg-primary !text-primary-foreground !border-primary"}
                    disabled={!scenePromptText.trim() || countStoryPromptCharacters(scenePromptText) > PLATFORM_GUIDES[chosenPlatform].absoluteChars}
                    onClick={() => void copyScenePrompt(s.number, chosenPlatform, scenePromptText)}>Copiar prompt</button>
                  {s.characters.map(name => project.characters.find(char => char.name === name)).filter((char): char is Character => Boolean(char?.referenceImagePath)).map((char, imageIndex) =>
                    <button key={char.name} type="button" className={button + " !text-xs"} disabled={busy}
                      onClick={() => void downloadReference(char.referenceImagePath!,char.name)}>
                      Baixar imagem {imageIndex + 1} · {char.name}
                    </button>)}
                </div>
                {chosenPlatform === "google-flow" && <div className="space-y-2 rounded-lg border border-border p-3" aria-label="Vídeo da cena no Meu Vendedor">
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button"
                      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-indigo-400/40 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-6 py-3 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-violet-700/20 transition-all duration-200 hover:-translate-y-0.5 hover:from-indigo-500 hover:via-violet-500 hover:to-fuchsia-500 hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-400/60 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0"
                      disabled={!scenePromptText.trim() || busy || flowSubmitting ||
                        Boolean(flowJob && FLOW_JOB_ACTIVE.has(flowJob.status)) ||
                        Boolean(storyClips[s.number]) ||
                        countStoryPromptCharacters(scenePromptText) > 1600}
                      onClick={() => void generateFlowScene(s.number)}>
                      <span aria-hidden="true" className="text-lg leading-none">▶</span>
                      GERAR
                    </button>
                    {flowJob && flowJob.projectId === project.id &&
                      flowJob.sceneNumber === s.number && FLOW_JOB_ACTIVE.has(flowJob.status) &&
                      <div className="relative flex h-44 w-[99px] shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-primary/60 bg-gradient-to-b from-sky-950 via-blue-900 to-slate-950 shadow-md"
                        role="progressbar" aria-label={"Geração da cena " + s.number}
                        aria-valuemin={0} aria-valuemax={100} aria-valuenow={flowEstimatedPercent(flowJob)}>
                        <div className="absolute inset-0 animate-pulse bg-gradient-to-tr from-blue-500/20 via-white/20 to-indigo-500/30"/>
                        <div className="absolute -left-8 top-8 h-28 w-28 animate-pulse rounded-full bg-blue-400/25 blur-2xl"/>
                        <span className="relative text-xl font-bold tabular-nums text-white drop-shadow-lg">
                          {flowEstimatedPercent(flowJob)}%
                        </span>
                        <span className="absolute bottom-3 text-[9px] text-white/80">estimado</span>
                        <div className="absolute bottom-0 left-0 h-1 bg-sky-300 transition-all duration-700"
                          style={{ width: flowEstimatedPercent(flowJob) + "%" }}/>
                      </div>}
                    {storyClipUrls[s.number] &&
                      <button type="button" onClick={() => { void refreshStoryClips(project.id); setViewingFlowScene(s.number); }}
                        aria-label={"Visualizar vídeo da cena " + s.number}
                        className="group relative h-44 w-[99px] shrink-0 overflow-hidden rounded-xl border-2 border-border bg-black hover:border-primary">
                        <video src={storyClipUrls[s.number]} muted playsInline preload="metadata"
                          className="pointer-events-none h-full w-full object-cover"/>
                        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center bg-black/20 text-3xl text-white transition group-hover:bg-black/40">▶</span>
                      </button>}
                  </div>
                  {flowStatusError && <p role="alert" className="text-xs text-red-600">{flowStatusError}</p>}
                  {renderFlowDebugPanel()}
                  {flowStatusError && flowJob && ["failed", "closing_failed"].includes(flowJob.status) &&
                    <button type="button" className={button + " !text-red-600 !border-red-500"}
                      disabled={flowClosing || flowSubmitting}
                      onClick={() => void closeFlowAfterError()}>
                      {flowClosing ? "Encerrando..." : "ENCERRAR"}
                    </button>}
                  {viewingFlowScene === s.number && storyClipUrls[s.number] && <div role="dialog"
                    aria-modal="true" aria-label={"Vídeo da cena " + s.number}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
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
                {storyClips[s.number] && <button type="button" className={button} disabled={editorExporting !== null}
                  onClick={() => void sendSceneToEditor(s.number)}>
                  {editorExporting === s.number ? "Enviando vídeo…" : "Exportar para o editor"}
                </button>}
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
      <section className={panel} ref={editorSectionRef}>
        <button type="button" className="flex w-full items-center justify-between gap-2 text-left"
          aria-expanded={videoEditorOpen}
          onClick={() => { setVideoEditorOpen(open => !open); void refreshStoryClips(project.id); }}>
          <span className="font-semibold">Editor de vídeo · Montar cenas</span>
          <span className="text-xs text-muted">{Object.keys(storyClips).length}/{project.scenes.length} vídeos · {videoEditorOpen ? "Recolher" : "Abrir"}</span>
        </button>
        {videoEditorOpen && <StoryTimelineEditor key={project.id} ownerId={user.id} autoSceneCount={project.status === "approved" && project.narrative_plan?.productionPlatform === "youtube-create" ? project.scenes.length : undefined}
          projectId={project.id} scenes={Object.values(storyClips).map(clip => ({
            sceneNumber: clip.scene_number, storagePath: clip.storage_path,
          }))} imported={editorImports.find(item => item.projectId === project.id)}
          onImported={stamp => setEditorImports(current => current.filter(item => item.stamp !== stamp))} />}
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
    {stage !== "roteiro" && error && <p role="alert" className="rounded-xl border border-red-500 p-3 text-sm text-red-600 whitespace-pre-wrap">{error}</p>}
    {stage !== "roteiro" && message && <p role="status" className="rounded-xl border border-border p-3 text-sm">{message}</p>}
    </div>
  </div>;
}
