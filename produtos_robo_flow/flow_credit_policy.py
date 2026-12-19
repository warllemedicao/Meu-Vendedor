"""Strict Products Flow credit policy. No approval of an unknown price."""
import re
import unicodedata

def norm(value):
    return " ".join("".join(c for c in unicodedata.normalize("NFD", value.lower())
                            if unicodedata.category(c) != "Mn").split())

ECONOMY = re.compile(r"^(?:use|usar|utilizar|utilize)\s+(?:gemini\s+)?omni\s+(?:1\.2\s+flash|flash\s+1\.2)\s+(?:at|in|em|a)\s+360p\s*\(\s*10\s+credit(?:s|os?)\s*\)\s*[↪→]?$", re.I)
APPROVAL = re.compile(r"^(?:approve|aprovar)$", re.I)
PROJECT_APPROVAL = re.compile(r"^(?:sempre aprovar no projeto|always approve in (?:this|the) project)$", re.I)
MODEL = re.compile(r"\bomni\s+(?:1\.2\s+flash|flash\s+1\.2)\b")
# Explicit cancellation, not a zero-balance notice.
TIMEOUT = re.compile(
    r"\bgeneration (?:was |has been )?cancell?ed because (?:the )?confirmation timed out\b"
    r"|\bgeracao (?:foi )?cancelada (?:porque .*?confirmacao .*?(?:expirou|tempo limite)|por (?:falta de confirmacao|tempo limite de confirmacao))\b"
)
NO_SPEND = re.compile(r"\b(?:no credits were spent|nenhum credito (?:foi )?(?:gasto|cobrado|consumido))\b")

def confirmation_timed_out(value):
    plain = norm(value)
    return bool(TIMEOUT.search(plain) and NO_SPEND.search(plain))

def verified_project_quote(quote, context):
    plain = norm(context)
    balance = BALANCE.search(plain)
    return (
        quoted_costs(norm(quote)) == {10}
        and quoted_costs(plain) == {10}
        and MODEL.search(plain) is not None
        and set(re.findall(r"\b\d{3,4}p\b", plain)) == {"360p"}
        and not re.search(r"\b(?:veo|1080p|720p|4k)\b", plain)
        and (balance is None or int(balance.group(1)) >= 10)
    )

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
        if cost == 10 and verified_project_quote(plain, plain):
            if sum(bool(PROJECT_APPROVAL.fullmatch(norm(x))) for x in buttons) == 1:
                return "approve"
        if not economy_sent and cost > 10 and balance is not None and balance >= 10:
            if sum(bool(ECONOMY.fullmatch(norm(x))) for x in buttons) == 1:
                return "economy"
        return "wait"
    return "wait"

# The current Flow uses custom elements, with the quote and its settings
# in one chat bubble and permission choices exposed as ARIA radios.
DOM_HELPERS = r"""
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth&&s.visibility!=='hidden'&&s.display!=='none'};
  const excluded=e=>e.closest('textarea,input,[contenteditable=true],[role=textbox],pre,code,[data-message-author-role=user],[data-testid*="user-message"]');
  const enabled=e=>!e.closest('[disabled],[aria-disabled="true"],[inert]')&&!e.disabled;
  const text=e=>(e.innerText||e.getAttribute('aria-label')||'').trim();
  const evidence=root=>{
    if(!root||!visible(root)||excluded(root))return null;
    const bubble=root.closest('flow-chat-bubble');
    if(!bubble||excluded(bubble)||bubble.querySelectorAll('flow-permission-message').length!==1)return null;
    const quotes=[...root.querySelectorAll('p')].filter(e=>visible(e)&&/credits?|créditos?/i.test(text(e)));
    const groups=root.querySelectorAll('[role="radiogroup"]');
    const radios=[...root.querySelectorAll('[role="radiogroup"] [role="radio"]')]
      .map((e,index)=>({index,label:e.getAttribute('aria-label')||'',active:visible(e)&&!excluded(e)&&enabled(e)}));
    return {quote:quotes.length===1?text(quotes[0]):'',context:text(bubble).slice(0,4000),
      radios,valid:groups.length===1&&quotes.length===1};
  };
"""
SCAN = "() => {" + DOM_HELPERS + r"""
  const messages=[...document.querySelectorAll('p,div,span')].filter(e=>visible(e)&&!excluded(e)&&!e.closest('button,[role=button]')&&!e.querySelector('[contenteditable=true],[role=textbox]')&&e.children.length<=3)
    .map(text).filter(t=>t.length>=15&&t.length<=850&&/credits?|créditos?/i.test(t));
  const buttons=[...document.querySelectorAll('button,[role=button]')].map((e,index)=>({e,index}))
    .filter(({e})=>visible(e)&&!excluded(e)&&enabled(e))
    .map(({e,index})=>({label:text(e),index}));
  const permissions=[...document.querySelectorAll('flow-permission-message')]
    .map((e,index)=>({index,card:evidence(e)})).filter(x=>x.card);
  const notices=[...document.querySelectorAll('flow-chat-bubble')]
    .filter(e=>visible(e)&&!excluded(e)).map(text).filter(t=>t.length<=4000);
  return {messages:messages.slice(-50),buttons:buttons.slice(-150),permissions,notices:notices.slice(-50)};
}"""
RADIO_EVIDENCE = "e => {" + DOM_HELPERS + r"""
  return {label:e.getAttribute('aria-label')||'',active:e.isConnected&&visible(e)&&enabled(e),
    card:evidence(e.closest('flow-permission-message'))};
}"""

def permission_key(card):
    return "permission:" + norm(card["quote"]) + "|" + norm(card["context"])

def active_permissions(state):
    return [item for item in state["permissions"] if any(r["active"] for r in item["card"]["radios"])]

async def snapshot(page):
    keys = set()
    for frame in page.frames[:8]:
        try:
            state = await frame.evaluate(SCAN)
            keys.update(norm(m) for m in state["messages"] + state["notices"])
            keys.update(permission_key(item["card"]) for item in active_permissions(state))
        except Exception:
            continue
    return keys

async def fresh_confirmation_timeout(page, baseline=()):
    for frame in page.frames[:8]:
        try:
            state = await frame.evaluate(SCAN)
            if any(norm(n) not in baseline and confirmation_timed_out(n) for n in state["notices"]):
                return True
        except Exception:
            continue
    return False

async def inspect(page, economy_sent=False, approval_sent=False, baseline=(), diagnostic=None):
    messages, buttons, controls, permissions, notices = [], [], [], [], []
    for frame in page.frames[:8]:
        try:
            state = await frame.evaluate(SCAN)
            messages.extend(state["messages"])
            notices.extend(state["notices"])
            permissions.extend((frame, item) for item in active_permissions(state))
            for item in state["buttons"]:
                buttons.append(item["label"])
                controls.append((frame, item))
        except Exception:
            continue
    fresh = [m for m in messages if norm(m) not in baseline]
    fresh_permissions = [(f, i) for f, i in permissions if permission_key(i["card"]) not in baseline]
    candidates = []
    if any(norm(n) not in baseline and confirmation_timed_out(n) for n in notices):
        action = "cancelled"
    elif permissions:
        # Never fall back to unrelated buttons when a real permission card is
        # visible. Ambiguous, stale or unverified cards are not authorizations.
        action = "wait"
        if not approval_sent and len(permissions) == len(fresh_permissions) == 1:
            frame, item = fresh_permissions[0]
            card = item["card"]
            options = [r for r in card["radios"] if r["active"] and PROJECT_APPROVAL.fullmatch(norm(r["label"]))]
            if card["valid"] and len(options) == 1 and verified_project_quote(card["quote"], card["context"]):
                candidates = [(frame, item, options[0])]
                action = "approve"
    else:
        action = decision(fresh, buttons, economy_sent, approval_sent)
        # Persistent authorization requires a scoped quote, not a price
        # somewhere else on the page plus an unrelated generic control.
        if action == "approve":
            action = "wait"
    if diagnostic is not None:
        diagnostic.update({"freshCreditMessages": len(fresh),
                           "economyControls": sum(bool(ECONOMY.fullmatch(norm(x))) for x in buttons),
                           "approvalControls": sum(bool(APPROVAL.fullmatch(norm(x))) for x in buttons),
                           "projectApprovalControls": sum(bool(PROJECT_APPROVAL.fullmatch(norm(r["label"]))) and r["active"]
                               for _, i in permissions for r in i["card"]["radios"]) + sum(bool(PROJECT_APPROVAL.fullmatch(norm(x))) for x in buttons),
                           "freshPermissionCards": len(fresh_permissions),
                           "recognizedQuotes": sum(bool(quoted_costs(norm(m))) for m in fresh),
                           "action": action})
    if action not in ("economy", "approve"):
        return action, None
    if candidates:
        frame, item, radio = candidates[0]
        try:
            locator = frame.locator("flow-permission-message").nth(item["index"]).locator('[role="radiogroup"] [role="radio"]').nth(radio["index"])
            control = await locator.element_handle(timeout=1500)
            live = await control.evaluate(RADIO_EVIDENCE)
            card = live["card"]
            if (live["active"] and PROJECT_APPROVAL.fullmatch(norm(live["label"])) and card and card["valid"]
                    and permission_key(card) == permission_key(item["card"])
                    and verified_project_quote(card["quote"], card["context"])
                    and sum(r["active"] and bool(PROJECT_APPROVAL.fullmatch(norm(r["label"]))) for r in card["radios"]) == 1):
                return action, control
        except Exception:
            pass
        return "wait", None
    pattern = ECONOMY
    matching = [(frame, item) for frame, item in controls if pattern.fullmatch(norm(item["label"]))]
    if len(matching) != 1:
        return "wait", None
    frame, item = matching[0]
    try:
        control = await frame.locator("button,[role=button]").nth(item["index"]).element_handle(timeout=1500)
        if not await control.is_visible() or not await control.is_enabled():
            return "wait", None
        label = await control.evaluate("e=>(e.innerText||e.getAttribute('aria-label')||'').trim()")
        if pattern.fullmatch(norm(label)):
            return action, control
    except Exception:
        pass
    return "wait", None

async def approval_still_verified(control):
    """Recheck the same pinned node immediately before irreversible dispatch."""
    try:
        live = await control.evaluate(RADIO_EVIDENCE)
        card = live["card"]
        return bool(live["active"] and PROJECT_APPROVAL.fullmatch(norm(live["label"]))
            and card and card["valid"] and verified_project_quote(card["quote"], card["context"])
            and sum(r["active"] and bool(PROJECT_APPROVAL.fullmatch(norm(r["label"]))) for r in card["radios"]) == 1)
    except Exception:
        return False

def next_account(config, attempted, limit=6):
    """Use only existing registered profiles, each at most once."""
    if len(attempted) >= limit:
        return None
    return next((item["id"] for item in config["accounts"] if item["id"] not in attempted), None)

