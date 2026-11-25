"""Read-only, bounded monitoring of visible Google Flow notices for Products.

Never clicks, fills, navigates, reads editable prompt fields, or logs page text.
Only an explicitly authorized Products user can receive one sanitized message.
"""
import re
import unicodedata

_NOTICE_DOM_JS = r"""body => {
  const visible = element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 5 && rect.height > 5 &&
      rect.bottom > 0 && rect.top < innerHeight &&
      rect.right > 0 && rect.left < innerWidth &&
      style.display !== 'none' && style.visibility !== 'hidden';
  };
  const editors = Array.from(body.querySelectorAll(
    '[contenteditable="true"],[role="textbox"],textarea'
  )).filter(visible);
  const editor = editors.sort((a,b) =>
    b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
  const anchor = editor?.getBoundingClientRect();
  const candidates = Array.from(body.querySelectorAll(
    '[role="alert"],[role="status"],[role="alertdialog"],[aria-live],p,div,span'
  )).slice(-1600);
  const output = [];
  const seen = new Set();
  for (const element of candidates) {
    if (output.length >= 24) break;
    if (!visible(element)) continue;
    if (element.closest('textarea,input,[contenteditable="true"],[role="textbox"],button,[role="button"],pre,code')) continue;
    if (editor && element.contains(editor)) continue;
    const rect = element.getBoundingClientRect();
    const isNoticeRegion = !!anchor &&
      rect.bottom <= anchor.top + 24 &&
      rect.bottom >= anchor.top - 850 &&
      rect.right >= anchor.left - 80 &&
      rect.left <= anchor.right + 80;
    const hasStatusRole = element.matches(
      '[role="alert"],[role="status"],[role="alertdialog"],[aria-live]'
    );
    if (!isNoticeRegion && !hasStatusRole) continue;
    // Ignore broad layout wrappers; the content must be a short, visible message.
    const text = (element.innerText || element.textContent || '')
      .replace(/\s+/g,' ').trim();
    if (text.length < 12 || text.length > 440 || seen.has(text)) continue;
    if (element.children.length > 5 && !hasStatusRole) continue;
    seen.add(text);
    output.push({ text, live: hasStatusRole });
  }
  return output;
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
    """Select one visible notice, prioritizing exhausted credits.

    Do not return ordinary chat or prompt text just because it contains words.
    """
    general = None
    for item in candidates[:24]:
        if not isinstance(item, dict):
            continue
        message = _clean_message(item.get("text"))
        if len(message) < 12:
            continue
        plain = _normalized(message)
        credits = (
            re.search(r"\b0\s+creditos?\s+restantes\b", plain)
            or re.search(r"\b(?:sem|nenhum|zero)\s+creditos?\b", plain)
            or re.search(r"\bcreditos?\s+insuficientes?\b", plain)
            or re.search(r"\bsaldo\s+insuficiente\b", plain)
            or re.search(r"\b(?:insufficient|not enough|no)\s+credits?\b", plain)
            or re.search(r"\b(?:you have|remaining)\s+0\s+credits?\b", plain)
        )
        if credits:
            return {"kind": "credits_exhausted", "text": message}
        problem = re.search(
            r"\b(?:nao foi possivel|ocorreu um erro|falha ao|tente novamente|"
            r"try again|generation failed|failed to generate|unable to generate|"
            r"something went wrong|limite atingido|limit reached)\b", plain)
        if problem and general is None:
            general = {"kind": "flow_error", "text": message}
        elif item.get("live") is True and general is None:
            # Native alert/status messages only, not arbitrary assistant chat.
            general = {"kind": "flow_notice", "text": message}
    return general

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
