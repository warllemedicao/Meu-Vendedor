"""Strict Products Flow credit policy. No approval of an unknown price."""
import re
import unicodedata

def norm(value):
    return " ".join("".join(c for c in unicodedata.normalize("NFD", value.lower())
                            if unicodedata.category(c) != "Mn").split())

ECONOMY = re.compile(r"^(?:use|usar|utilizar|utilize)\s+(?:gemini\s+)?omni\s+(?:1\.2\s+flash|flash\s+1\.2)\s+(?:at|em|a)\s+360p\s*\(\s*10\s+credit(?:s|os?)\s*\)\s*[↪→]?$", re.I)
APPROVAL = re.compile(r"^(?:approve|aprovar)$", re.I)
COST = re.compile(r"\b(?:costs?|custa|custara|custam|consome|consumira|will use|will cost|requires?|requer)\s+(\d{1,5})\s+credit(?:s|os?)\b")
BALANCE = re.compile(r"\b(?:you have|voce tem|voce possui|restam|saldo(?: de)?)\s+(\d{1,5})\s+credit(?:s|os?)\s*(?:remaining|left|restantes|disponiveis)?\b")

def decision(messages, buttons, economy_sent=False, approval_sent=False):
    if approval_sent:
        return "wait"
    quotes = []
    for message in messages:
        plain = norm(message)
        cost, balance = COST.search(plain), BALANCE.search(plain)
        if cost and balance:
            quotes.append((int(cost.group(1)), int(balance.group(1)), plain))
    if not quotes or economy_sent:
        # An explicit 10-credit approval can omit the balance. It is safe
        # only if exact Omni/360p terms were shown or the economic choice
        # was already uniquely dispatched, and no other cost is quoted.
        for message in reversed(messages):
            plain = norm(message)
            costs = [int(x) for x in COST.findall(plain)]
            if not costs:
                continue
            if set(costs) == {10} and (economy_sent or ("360p" in plain and re.search(r"\bomni\s+(?:1\.2\s+flash|flash\s+1\.2)\b", plain))) and sum(bool(APPROVAL.fullmatch(norm(x))) for x in buttons) == 1:
                return "approve"
            break
        if not quotes:
            return "wait"
    cost, balance, plain = quotes[-1]
    if balance < 10 and cost > balance and not economy_sent:
        return "rotate"
    if cost == 10 and balance >= 10 and (economy_sent or ("360p" in plain and re.search(r"\bomni\s+(?:1\.2\s+flash|flash\s+1\.2)\b", plain))):
        if sum(bool(APPROVAL.fullmatch(norm(x))) for x in buttons) == 1:
            return "approve"
    if not economy_sent and cost > 10 and balance >= 10:
        if sum(bool(ECONOMY.fullmatch(norm(x))) for x in buttons) == 1:
            return "economy"
    return "wait"

SCAN = r"""() => {
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&s.visibility!=='hidden'&&s.display!=='none'};
  const excluded=e=>e.closest('textarea,input,[contenteditable=true],[role=textbox],pre,code,[data-message-author-role=user],[data-testid*="user-message"]');
  const text=e=>(e.innerText||e.getAttribute('aria-label')||'').trim();
  const messages=[...document.querySelectorAll('p,div,span')].filter(e=>visible(e)&&!excluded(e)&&!e.closest('button,[role=button]')&&!e.querySelector('[contenteditable=true],[role=textbox]')&&e.children.length<=3)
    .map(text).filter(t=>t.length>=15&&t.length<=850&&/credits?|créditos?/i.test(t));
  const buttons=[...document.querySelectorAll('button,[role=button]')].filter(e=>visible(e)&&!excluded(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true').map(text);
  return {messages:messages.slice(-50),buttons:buttons.slice(-150)};
}"""

async def snapshot(page):
    messages = []
    for frame in page.frames[:8]:
        try:
            state = await frame.evaluate(SCAN)
            messages.extend(state["messages"])
        except Exception:
            continue
    return {norm(m) for m in messages}

async def inspect(page, economy_sent=False, approval_sent=False, baseline=()):
    messages, buttons, frames = [], [], []
    for frame in page.frames[:8]:
        try:
            state = await frame.evaluate(SCAN)
            messages.extend(state["messages"])
            buttons.extend(state["buttons"])
            frames.append(frame)
        except Exception:
            continue
    action = decision([m for m in messages if norm(m) not in baseline], buttons, economy_sent, approval_sent)
    if action not in ("economy", "approve"):
        return action, None
    pattern = ECONOMY if action == "economy" else APPROVAL
    candidates = []
    for frame in frames:
        controls = frame.locator("button,[role=button]")
        for idx in range(min(await controls.count(), 500)):
            control = controls.nth(idx)
            try:
                if not await control.is_visible() or not await control.is_enabled():
                    continue
                label = await control.evaluate("e=>(e.innerText||e.getAttribute('aria-label')||'').trim()")
                if pattern.fullmatch(norm(label)):
                    candidates.append(control)
            except Exception:
                continue
    return (action, candidates[0]) if len(candidates)==1 else ("wait", None)

def next_account(config, attempted, limit=6):
    """Use only existing registered profiles, each at most once."""
    if len(attempted) >= limit:
        return None
    return next((item["id"] for item in config["accounts"] if item["id"] not in attempted), None)
