/**
 * Produtos > divulgador automático.
 * Pure orchestration. All operations are server ports, never browser UI events.
 * The store must implement a durable exclusive lease, atomic compare-and-swap
 * and unique product reservations. No call to Gerar may be automatically repeated.
 */
export type Phase = "selecting" | "linking" | "analyzing" | "starting" |
  "ready_to_send" | "sending" | "monitoring" | "downloading" | "finalizing" | "completed" | "failed" | "needs_review";
export type Candidate = {
  platform: "shopee"; externalId: string; productId: string; title: string;
  active: boolean; available: boolean; imageValid: boolean;
};
export type Job = {
  id: string; userId: string; phase: Phase; version: number;
  candidate?: Candidate; affiliateUrl?: string; prompt?: string;
  referenceIds?: string[]; outputId?: string; failure?: string;
  nextRunAt: number; generationRequestedAt?: number; recoveryPending?: boolean; finalizeRetries?: number; preflightAttempts?: number; observation?: string;
};
export type Selection = { candidate: Candidate; referenceIds: string[] } | { continue: true } | null;
export type Generation = "started" | "unknown" | "rejected" | { beforeDispatchFailure: string };
export type Observation = "pending" | "ready" | "failed" | "unknown" | { state: "pending" | "failed"; reason: string };
export interface Store {
  // Compare version AND exclusive lease, updating durable state atomically.
  save(previous: Job, change: Partial<Job>): Promise<Job>;
}
export interface Services {
  // Atomically reserves a unique product for the owner, including manual history.
  // May scan across pages, but it must persist a cursor and exclude already reserved IDs.
  select(job: Job): Promise<Selection>;
  link(job: Job): Promise<string>;
  analyze(job: Job): Promise<{ prompt: string }>;
  // Reserve the exclusive Products Flow browser against other manual/automatic runs.
  start(job: Job): Promise<"ready" | "busy" | "not_ready" | "login_required" | "product_already_divulged">;
  // Only invoked when changing starting -> sending in THIS execution.
  generate(job: Job): Promise<Generation>;
  // Can only observe or reconcile the same run, never send another prompt.
  observe(job: Job): Promise<Observation>;
  // Idempotent, verifies attribution to the current job, persists private MP4.
  download(job: Job): Promise<string>;
  // Idempotent release + mark product as completed only once validated output exists.
  finalize(job: Job): Promise<void>;
}
export function eligible(candidate: Candidate): boolean {
  return candidate.platform === "shopee" && /^\d{1,20}:\d{1,20}$/.test(candidate.externalId) &&
    candidate.active === true && candidate.available === true && candidate.imageValid === true;
}
// Failed process deletion is metadata-only. Never touch a confirmed video,
// a pending recovery, an active lease or an in-progress generation.
export function canHideFailedProcess(job: Pick<Job,"phase"|"outputId"|"recoveryPending">, activeLease: boolean): boolean {
  return job.phase === "failed" && !job.outputId && !job.recoveryPending && !activeLease;
}
export function terminal(job: Job): boolean {
  return ["completed", "failed", "needs_review"].includes(job.phase);
}
export function validAffiliateUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password &&
      ["shopee.com.br","shope.ee","shp.ee"].some(domain=>u.hostname===domain||u.hostname.endsWith("."+domain));
  } catch { return false; }
}
const MAX_MONITOR_MS = 840_000; // leave a final reconciliation before the 1080s executor watch expires
export async function advance(job: Job, store: Store, service: Services, now = Date.now()): Promise<Job> {
  const save = (patch: Partial<Job>) => store.save(job, { nextRunAt: now, ...patch });
  const fail = (failure: string) => save({ phase: "failed", failure });
  const uncertain = (failure: string) => save({ phase: "needs_review", failure });
  if (terminal(job) || job.nextRunAt > now) return job;
  switch (job.phase) {
    case "selecting": {
      const selected = await service.select(job);
      if (!selected) return fail("no_eligible_product");
      // A bounded scan can need multiple invocations. The adapter persists its cursor.
      if ("continue" in selected) return save({ nextRunAt: now + 1000 });
      if (!eligible(selected.candidate) || !selected.referenceIds.length || selected.referenceIds.length > 3)
        return fail("invalid_selected_product");
      return save({ phase: "linking", candidate: selected.candidate, referenceIds: selected.referenceIds });
    }
    case "linking": {
      const affiliateUrl = await service.link(job);
      if (!validAffiliateUrl(affiliateUrl)) return fail("affiliate_link_invalid");
      return save({ phase: "analyzing", affiliateUrl });
    }
    case "analyzing": {
      const { prompt } = await service.analyze(job);
      if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12_000) return fail("prompt_invalid");
      return save({ phase: "starting", prompt: prompt.trim() });
    }
    case "starting": {
      if (!job.prompt || !job.affiliateUrl || !job.candidate || !job.referenceIds?.length) return fail("generation_inputs_missing");
      const readiness = await service.start(job);
      if (readiness === "busy") return save({ nextRunAt: now + 30_000 });
      if (readiness === "login_required") return fail("flow_login_required");
      if (readiness === "not_ready") {
        const preflightAttempts = (job.preflightAttempts ?? 0) + 1;
        if (preflightAttempts >= 3) return fail("flow_editor_not_ready");
        return save({ preflightAttempts, nextRunAt: now + 30_000 });
      }
      if (readiness === "product_already_divulged") return save({ phase: "selecting", candidate: undefined, affiliateUrl: undefined, prompt: undefined, referenceIds: undefined });
      return save({ phase: "ready_to_send", preflightAttempts: 0 });
    }
    case "ready_to_send": {
      // Persist intent BEFORE the irreversible operation. A crashed or timed-out
      // worker can only reconcile the same generation; it cannot issue another.
      const sending = await save({ phase: "sending", generationRequestedAt: now });
      const result = await service.generate(sending).catch((): Generation => "unknown");
      if (typeof result === "object") {
        // The executor explicitly proved it never reached the click. Release
        // the reservation via the same recovery path, without a 14-minute wait.
        return store.save(sending, { phase: "needs_review", failure: result.beforeDispatchFailure });
      }
      if (result === "rejected") return store.save(sending, { phase: "needs_review", failure: "flow_generation_not_confirmed" });
      return store.save(sending, { phase: "monitoring", nextRunAt: now + 90_000 });
    }
    case "sending":
    case "monitoring": {
      if (job.generationRequestedAt === undefined) return uncertain("generation_reconciliation_expired");
      const state = await service.observe(job);
      const observation = typeof state === "object" ? state.reason : undefined;
      if (state === "failed" || typeof state === "object" && state.state === "failed")
        return save({ phase: "needs_review", failure: observation || "flow_generation_failed", observation });
      if (state === "ready") return save({ phase: "downloading", observation: "editor_confirmed" });
      if (now - job.generationRequestedAt > MAX_MONITOR_MS) {
        const failure = observation && ["credit_approval_pending", "credit_approval_unverified", "credit_inspection_unavailable", "credit_recovery_unverified", "credit_economy_dispatch_unconfirmed", "credit_approval_dispatch_unconfirmed", "generation_acceptance_unverified", "generation_dispatch_unconfirmed", "generation_not_registered"].includes(observation)
          ? observation : "generation_reconciliation_expired";
        return save({ phase: "needs_review", failure, observation });
      }
      return save({ phase: "monitoring", observation, nextRunAt: now + 15_000 });
    }
    case "downloading": {
      const outputId = await service.download(job);
      if (!outputId) return uncertain("mp4_not_confirmed");
      return save({ phase: "finalizing", outputId });
    }
    case "finalizing": {
      if (!job.outputId) return uncertain("mp4_not_confirmed");
      await service.finalize(job);
      return save({ phase: "completed" });
    }
  }
  return job;
}


