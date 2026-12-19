"""Read-only, bounded monitoring of visible Google Flow notices for Products.

Never clicks, fills, navigates, reads editable prompt fields, or logs page text.
Only an explicitly authorized Products user can receive one sanitized message.
"""
import re
import unicodedata

_NOTICE_DOM_JS = r"""root => {
  // Observer stays inside the existing Google Flow tab. It never modifies
  // the interface; it watches for visible new text near the composer.
  const key = "__mvProductFlowNoticeObserverV2";
  const selector = '[role="alert"],[role="status"],[role="alertdialog"],[aria-live],p,div,span';
  const visible = el => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 5 && r.height > 5 && r.top < innerHeight &&
      r.bottom > 0 && r.left < innerWidth && r.right > 0 &&
      s.visibility !== "hidden" && s.display !== "none";
  };
  const scan = () => {
    const editors = Array.from(document.querySelectorAll(
      '[contenteditable="true"],[role="textbox"],textarea'
    )).filter(visible);
    const editor = editors.sort((a,b) =>
      b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
    const anchor = editor && editor.getBoundingClientRect();
    const candidates = Array.from(document.querySelectorAll(selector)).slice(-1200).reverse();
    const found = [];
    for (const el of candidates) {
      if (found.length >= 40) break;
      if (!visible(el) || el.matches('textarea,input,[contenteditable="true"],[role="textbox"]')) continue;
      if (el.closest('textarea,input,[contenteditable="true"],[role="textbox"],pre,code,[data-message-author-role="user"],[data-testid*="user-message"]')) continue;
      if (el.querySelector('[contenteditable="true"],textarea,[role="textbox"]')) continue;
      if (el.closest('button,[role="button"],nav,[role="navigation"]')) continue;
      const r = el.getBoundingClientRect();
      const live = el.matches('[role="alert"],[role="status"],[role="alertdialog"],[aria-live]');
      const nearComposer = anchor && r.bottom <= anchor.top + 25 &&
        r.bottom >= anchor.top - 950 &&
        r.right >= anchor.left - 100 && r.left <= anchor.right + 100;
      if (!live && !nearComposer) continue;
      if (!live && el.children.length > 3) continue;
      const value = (el.innerText || "").replace(/\s+/g, " ").trim();
      if (value.length < 12 || value.length > 1800) continue;
      found.push({el, text:value, live:!!live});
    }
    return found;
  };
  let state = window[key];
  if (!state || state.owner !== document.body) {
    state = {owner:document.body, known:new WeakMap(), pending:new Map(), timer:null};
    // Baseline the conversation, but expose only the latest visible response.
    // A very fast Flow rejection can appear before our first poll after
    // navigation; otherwise that response would be lost entirely.
    const initial = scan();
    for (const item of initial) state.known.set(item.el, item.text);
    const latest = initial.find(item => item.live || item.text.length >= 35);
    if (latest) state.pending.set(latest.el, {
      text:latest.text, observed:true, live:latest.live, fresh:false
    });
    const monitor = () => {
      state.timer = null;
      for (const item of scan()) {
        const before = state.known.get(item.el);
        if (before === item.text) continue;
        state.known.set(item.el, item.text);
        // Changed/new DOM text, not a phrase matched from an old message.
        // Keep only the latest revision of streamed text for each node.
        state.pending.set(item.el, {text:item.text, observed:true, live:item.live, fresh:true});
        if (state.pending.size > 12) state.pending.delete(state.pending.keys().next().value);
      }
    };
    state.observer = new MutationObserver(() => {
      if (state.timer) clearTimeout(state.timer);
      state.timer = setTimeout(monitor, 450);
    });
    state.observer.observe(document.body, {
      childList:true, subtree:true, characterData:true
    });
    window[key] = state;
  }
  // Drain one at a time so additional notices remain available at next poll.
  const first = state.pending.entries().next().value;
  if (!first) return [];
  state.pending.delete(first[0]);
  return [first[1]];
}"""

def _clean_message(text):
    if not isinstance(text, str):
        return ""
    safe = " ".join(text.split())[:420]
    safe = re.sub(r"https?://[^\s]+", "[link]", safe, flags=re.I)
    safe = re.sub(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "[contato]", safe)
    safe = re.sub(r"(?i)\b(?:bearer|token|api[_ -]?key)\s*[:=]\s*\S+", "[dado protegido]", safe)
    return safe

def _normalized(text):
    return "".join(c for c in unicodedata.normalize("NFD", text.lower())
                   if unicodedata.category(c) != "Mn")

def classify_flow_notice(candidates):
    """Forward newly observed notices even without a known error keyword.

    Old chat messages, prompt-editor values, buttons and account content
    are excluded by the observer. Strings are sanitized again on the server.
    """
    fallback = None
    for item in candidates[:24]:
        if not isinstance(item, dict):
            continue
        message = _clean_message(item.get("text"))
        if len(message) < 12:
            continue
        plain = _normalized(message)
        from flow_credit_policy import confirmation_timed_out
        if confirmation_timed_out(message):
            return {"kind": "flow_error", "text": message,
                    "fresh": item.get("fresh") is True, "terminal": item.get("fresh") is True}
        credits = (
            re.search(r"\b0\s+creditos?\s+restantes\b", plain)
            or re.search(r"\b(?:sem|nenhum|zero)\s+creditos?\b", plain)
            or re.search(r"\bcreditos?\s+insuficientes?\b", plain)
            or re.search(r"\bsaldo\s+insuficiente\b", plain)
            or re.search(r"\b(?:insufficient|not enough|no)\s+credits?\b", plain)
            or re.search(r"\b(?:you have|remaining)\s+0\s+credits?\b", plain)
        )
        if credits:
            return {"kind": "credits_exhausted", "text": message,
                    "fresh": item.get("fresh") is True, "terminal": True}
        problem = re.search(
            r"\b(?:nao foi possivel|ocorreu um erro|falha ao|tente novamente|"
            r"try again|generation failed|failed to generate|unable to generate|"
            r"something went wrong|limite atingido|limit reached)\b", plain)
        if problem:
            # Only explicit final-generation failures may end an active job.
            # Transient advice such as "try again" stays informational.
            final = bool(re.search(
                r"\b(?:nao foi possivel concluir|nao foi possivel gerar|"
                r"generation failed|failed to generate|unable to generate)\b", plain))
            return {"kind": "flow_error", "text": message,
                    "fresh": item.get("fresh") is True, "terminal": final}
        if item.get("observed") is True or item.get("live") is True:
            if fallback is None:
                fallback = {"kind": "flow_notice", "text": message,
                            "fresh": item.get("fresh") is True, "terminal": False}
    return fallback

async def read_flow_notice(page):
    """Inspect at most eight frames; failures never affect video generation."""
    findings = []
    for frame in page.frames[:8]:
        try:
            found = await frame.locator("body").evaluate(_NOTICE_DOM_JS, timeout=2000)
            if isinstance(found, list):
                findings.extend(found[:24])
        except Exception:
            continue
    return classify_flow_notice(findings)

