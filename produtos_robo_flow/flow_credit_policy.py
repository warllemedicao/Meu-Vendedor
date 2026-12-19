"""Strict Products Flow credit policy. No approval of an unknown price."""
import re
import unicodedata

def norm(value):
    return " ".join("".join(c for c in unicodedata.normalize("NFD", value.lower())
                            if unicodedata.category(c) != "Mn").split())

ECONOMY = re.compile(r"^(?:use|usar|utilizar|utilize)\s+(?:gemini\s+)?omni\s+(?:1\.2\s+flash|flash\s+1\.2)\s+(?:at|in|em|a)\s+360p\s*\(\s*10\s+credit(?:s|os?)\s*\)\s*[↪→]?$", re.I)
APPROVAL = re.compile(r"^(?:approve|aprovar)$", re.I)
COST = re.compile(r"\b(?:costs?|custa|custara|custam|consome|consumira|will use|will cost|requires?|requer|necessari[oa]s?|necessita(?: de)?|precisa(?: de)?)\s+(\d{1,5})\s+credit(?:s|os?)\b")
COST_REVERSED = re.compile(r"\b(\d{1,5})\s+credit(?:s|os?)\s+(?:required|necessari[oa]s?)\b")
BALANCE = re.compile(r"\b(?:you have|voce tem|voce possui|restam|saldo(?: de)?)\s+(\d{1,5})\s+credit(?:s|os?)\s*(?:remaining|left|restantes|disponiveis)?\b")

def quoted_costs(plain):
    return {int(value) for pattern in (COST, COST_REVERSED) for value in pattern.findall(plain)}


def decision(messages, buttons, economy_sent=False, approval_sent=False):
    if approval_sent:
        return "wait"
    # Use the newest recognized quote, never an older cheaper price after a
    # conflicting quote. Ignore messages without an explicit required cost.
    for index in range(len(messages) - 1, -1, -1):
        plain = norm(messages[index])
        costs = quoted_costs(plain)
        if not costs:
            continue
        if len(costs) != 1:
            return "wait"
        cost = next(iter(costs))
        balance_match = BALANCE.search(plain)
        balance = int(balance_match.group(1)) if balance_match else None
        # DOM text can be repeated in a parent and a child. If the child
        # omitted balance, only use an enclosing fragment with the same quote.
        if balance is None:
            for earlier in reversed(messages[:index]):
                enclosing = norm(earlier)
                if plain not in enclosing or quoted_costs(enclosing) != {cost}:
                    continue
                match = BALANCE.search(enclosing)
                if match:
                    balance = int(match.group(1))
                    plain = enclosing
                    break
        if balance is not None and balance < 10 and cost > balance and not economy_sent:
            return "rotate"
        if balance is not None and balance < 10:
            return "wait"
        if cost == 10 and (economy_sent or ("360p" in plain and re.search(r"\bomni\s+(?:1\.2\s+flash|flash\s+1\.2)\b", plain))):
            if sum(bool(APPROVAL.fullmatch(norm(x))) for x in buttons) == 1:
                return "approve"
        if not economy_sent and cost > 10 and balance is not None and balance >= 10:
            if sum(bool(ECONOMY.fullmatch(norm(x))) for x in buttons) == 1:
                return "economy"
        return "wait"
    return "wait"

SCAN = r"""() => {
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&s.visibility!=='hidden'&&s.display!=='none'};
  const excluded=e=>e.closest('textarea,input,[contenteditable=true],[role=textbox],pre,code,[data-message-author-role=user],[data-testid*="user-message"]');
  const text=e=>(e.innerText||e.getAttribute('aria-label')||'').trim();
  const messages=[...document.querySelectorAll('p,div,span')].filter(e=>visible(e)&&!excluded(e)&&!e.closest('button,[role=button]')&&!e.querySelector('[contenteditable=true],[role=textbox]')&&e.children.length<=3)
    .map(text).filter(t=>t.length>=15&&t.length<=850&&/credits?|créditos?/i.test(t));
  const buttons=[...document.querySelectorAll('button,[role=button]')].map((e,index)=>({e,index}))
    .filter(({e})=>visible(e)&&!excluded(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true')
    .map(({e,index})=>({label:text(e),index}));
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

async def inspect(page, economy_sent=False, approval_sent=False, baseline=(), diagnostic=None):
    messages, buttons, controls = [], [], []
    for frame in page.frames[:8]:
        try:
            state = await frame.evaluate(SCAN)
            messages.extend(state["messages"])
            for item in state["buttons"]:
                buttons.append(item["label"])
                controls.append((frame, item))
        except Exception:
            continue
    fresh = [m for m in messages if norm(m) not in baseline]
    action = decision(fresh, buttons, economy_sent, approval_sent)
    if diagnostic is not None:
        # Fixed booleans/counts only. Never log the chat, prices, URLs or prompt.
        diagnostic.update({"freshCreditMessages": len(fresh),
                           "economyControls": sum(bool(ECONOMY.fullmatch(norm(x))) for x in buttons),
                           "approvalControls": sum(bool(APPROVAL.fullmatch(norm(x))) for x in buttons),
                           "recognizedQuotes": sum(bool(quoted_costs(norm(m))) for m in fresh),
                           "action": action})
    if action not in ("economy", "approve"):
        return action, None
    pattern = ECONOMY if action == "economy" else APPROVAL
    candidates = [(frame, item) for frame, item in controls if pattern.fullmatch(norm(item["label"]))]
    if len(candidates) != 1:
        return "wait", None
    frame, item = candidates[0]
    control = frame.locator("button,[role=button]").nth(item["index"])
    try:
        # Revalidate the live label after the snapshot; an index alone is not authority to click.
        if not await control.is_visible() or not await control.is_enabled():
            return "wait", None
        label = await control.evaluate("e=>(e.innerText||e.getAttribute('aria-label')||'').trim()")
        if pattern.fullmatch(norm(label)):
            return action, control
    except Exception:
        pass
    return "wait", None

def next_account(config, attempted, limit=6):
    """Use only existing registered profiles, each at most once."""
    if len(attempted) >= limit:
        return None
    return next((item["id"] for item in config["accounts"] if item["id"] not in attempted), None)

