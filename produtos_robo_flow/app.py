"""Private browser control prototype. Never expose raw VNC or CDP to the Internet."""
import asyncio
import base64
import re
import subprocess
import hmac
import os
from pathlib import Path
import secrets
import shutil
import time
from urllib.parse import urlsplit
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from playwright.async_api import async_playwright

SECRET = os.getenv("MV_BROWSER_CONTROL_SECRET", "")
PROFILE = os.getenv("MV_BROWSER_PROFILE_DIR", "/data/browser/chrome-official")
lock = asyncio.Lock()
view_tickets = {}
active_viewers = 0
chrome_process = None
active_chrome_profile = None
context = None
browser_monitor_task = None
credit_recovery_task = None
video_download_tickets = {}
# Only the most recent explicitly authorized generation may trigger automatic download.
generation_watch = {"active": False, "baseline": [], "projectUrl": "", "startedAt": 0.0, "ready": False, "newFirstObserved": False,
                    "failed": False, "networkFailures": 0, "lastNetworkCategory": None, "cacheCleared": False}
# Persistent Google Flow account profiles. The original Chrome directory is
# always the default profile and is never copied, renamed or cleared.
PROFILE_ROOT = Path(PROFILE).parent
ACCOUNT_INDEX = PROFILE_ROOT / "flow-account-profiles.json"
MAX_FLOW_ACCOUNTS = 6


def _chrome_inner_profiles():
    """Read Chrome's profile picker metadata, never authentication data."""
    import hashlib
    import json

    profiles = {}
    root = PROFILE_ROOT / "flow-accounts"
    try:
        containers = list(root.iterdir())
    except (OSError, ValueError):
        return profiles
    for container in containers:
        account_id = container.name
        if (not re.fullmatch(r"account-[a-f0-9]{16}", account_id)
                or container.is_symlink() or not container.is_dir()):
            continue
        local_state = container / "Local State"
        try:
            if local_state.is_symlink() or not local_state.is_file():
                continue
            # Local State includes private Chrome state. Read only to extract the
            # profile.info_cache names, never return or log its other fields.
            if local_state.stat().st_size > 4 * 1024 * 1024:
                continue
            with local_state.open(encoding="utf-8") as source:
                cache = json.load(source).get("profile", {}).get("info_cache", {})
            if not isinstance(cache, dict):
                continue
        except (OSError, UnicodeError, ValueError, TypeError, AttributeError):
            continue
        for directory, entry in cache.items():
            if (not isinstance(directory, str)
                    or not re.fullmatch(r"(?:Default|Profile [1-9][0-9]*)", directory)
                    or not isinstance(entry, dict)):
                continue
            folder = container / directory
            if folder.is_symlink() or not folder.is_dir():
                continue
            raw_name = entry.get("name")
            label = raw_name.strip() if isinstance(raw_name, str) else ""
            if not label:
                label = directory
            # Existing bridge accepts account-{16 hex}; hash maps it back
            # server-side without exposing any storage paths to the frontend.
            identifier = "account-" + hashlib.sha256(
                (account_id + "\\0" + directory).encode("utf-8")
            ).hexdigest()[:16]
            profiles[identifier] = {
                "root": str(container),
                "directory": directory,
                "label": (label[:56] + " (" + directory + ")")[:80],
            }
    return profiles


def read_flow_accounts():
    """List outer account containers and all Chrome picker profiles inside them."""
    import json
    default = {"accounts": [{"id": "primary", "label": "Conta principal"}], "selected": "primary"}
    registered = default
    if ACCOUNT_INDEX.exists():
        try:
            data = json.loads(ACCOUNT_INDEX.read_text(encoding="utf-8"))
            accounts = data.get("accounts", [])
            if isinstance(accounts, list) and 1 <= len(accounts) <= 128:
                valid = [item for item in accounts
                         if isinstance(item, dict) and isinstance(item.get("id"), str)
                         and (item["id"] == "primary" or re.fullmatch(r"account-[a-f0-9]{16}", item["id"]))
                         and isinstance(item.get("label"), str) and 1 <= len(item["label"]) <= 80]
                if len(valid) == len(accounts) and valid[0]["id"] == "primary":
                    registered = {"accounts": valid, "selected": data.get("selected", "primary")}
        except (OSError, ValueError, TypeError, AttributeError):
            pass

    discovered = {item["id"]: item for item in registered["accounts"]}
    root = PROFILE_ROOT / "flow-accounts"
    try:
        for directory in sorted(root.iterdir(), key=lambda item: item.name):
            identifier = directory.name
            if (not re.fullmatch(r"account-[a-f0-9]{16}", identifier)
                    or directory.is_symlink() or not directory.is_dir()):
                continue
            state = directory / "Local State"
            if state.is_symlink() or not state.is_file():
                continue
            if identifier not in discovered:
                discovered[identifier] = {
                    "id": identifier, "label": "Conta " + identifier.removeprefix("account-")
                }
    except (OSError, ValueError):
        pass

    inner = _chrome_inner_profiles()
    for identifier, details in inner.items():
        discovered[identifier] = {"id": identifier, "label": details["label"]}
    selected = registered["selected"]
    return {"accounts": list(discovered.values()),
            "selected": selected if selected in discovered else "primary"}


def selected_chrome_directory():
    """The directory shown by Chrome's picker; None for a legacy outer account."""
    selected = read_flow_accounts()["selected"]
    record = _chrome_inner_profiles().get(selected)
    return record["directory"] if record else None



def save_flow_accounts(data):
    import json
    PROFILE_ROOT.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = ACCOUNT_INDEX.with_suffix(".tmp")
    with temporary.open("w", encoding="utf-8") as output:
        os.chmod(temporary, 0o600)
        json.dump(data, output, ensure_ascii=False)
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary, ACCOUNT_INDEX)


def selected_chrome_profile():
    selected = read_flow_accounts()["selected"]
    if selected == "primary":
        return PROFILE
    inner = _chrome_inner_profiles().get(selected)
    if inner:
        return inner["root"]
    return str(PROFILE_ROOT / "flow-accounts" / selected)


# Read-only enrollment monitor. No credentials, cookies, emails or tokens read.
account_login_state = {"active": False, "profile": None, "confirmations": 0, "flowOpened": False}
MAX_MANUAL_VIDEO_BYTES = 100 * 1024 * 1024


# Browser diagnostics never collect URLs, messages, page contents, headers or payloads.
def log_flow_browser_issue(kind, *, status=None, resource=None, category=None, host=None):
    import json
    payload = {"kind": kind, "at": int(time.time())}
    if status is not None:
        payload["status"] = int(status)
    if resource in {"document", "script", "xhr", "fetch", "image", "stylesheet", "other"}:
        payload["resource"] = resource
    if category:
        payload["category"] = category
    if host:
        payload["host"] = host
    # Link the independent browser diagnostics to the generation currently
    # being observed. Network failures are clues, not proof of a failed job.
    watch = globals().get("generation_watch")
    if isinstance(watch, dict) and watch.get("active") and kind in ("request_failed", "http_error"):
        if resource in ("xhr", "fetch") and host == "google":
            watch["networkFailures"] = min(99, watch.get("networkFailures", 0) + 1)
            watch["lastNetworkCategory"] = category if category in (
                "network", "rate_or_quota", "timeout", "auth", "server", "unknown") else "network"
            print("mv_generation_signal " + json.dumps({
                "source": "chrome_network", "type": kind,
                "count": watch["networkFailures"],
                "status": status if status in (401,403,408,409,429,500,502,503,504) else None
            }), flush=True)
    print("mv_chrome_diagnostic " + json.dumps(payload), flush=True)


def classify_browser_error(value):
    # Match a small predefined vocabulary; never print the original error text.
    raw = str(value or "").lower()
    if any(word in raw for word in ("429", "rate limit", "too many requests", "quota", "resource exhausted")):
        return "rate_or_quota"
    if any(word in raw for word in ("403", "forbidden", "permission", "access denied", "blocked")):
        return "access_denied"
    if any(word in raw for word in ("401", "unauthorized", "authentication")):
        return "authentication"
    if any(word in raw for word in ("timeout", "timed out")):
        return "timeout"
    if any(word in raw for word in ("failed to fetch", "network", "net::", "connection", "dns", "cors")):
        return "network"
    if any(word in raw for word in ("500", "502", "503", "504", "internal server")):
        return "server"
    return "unclassified"


def classify_network_failure(value):
    """Allowlisted Chromium failure classes; never log the raw failure string."""
    raw = str(value or "").upper()
    patterns = (
        ("ERR_ABORTED", "request_cancelled"),
        ("ERR_TIMED_OUT", "connection_timeout"),
        ("ERR_CONNECTION_RESET", "connection_reset"),
        ("ERR_CONNECTION_CLOSED", "connection_closed"),
        ("ERR_CONNECTION_REFUSED", "connection_refused"),
        ("ERR_CONNECTION_FAILED", "connection_failed"),
        ("ERR_NAME_NOT_RESOLVED", "dns_failure"),
        ("ERR_DNS", "dns_failure"),
        ("ERR_INTERNET_DISCONNECTED", "offline"),
        ("ERR_NETWORK_CHANGED", "network_changed"),
        ("ERR_SSL", "tls_error"),
        ("ERR_CERT", "certificate_error"),
        ("ERR_HTTP2_PROTOCOL_ERROR", "http2_protocol_error"),
        ("ERR_QUIC_PROTOCOL_ERROR", "quic_protocol_error"),
        ("ERR_BLOCKED_BY_CLIENT", "client_blocked"),
        ("ERR_BLOCKED_BY_RESPONSE", "response_blocked"),
        ("ERR_FAILED", "generic_network_failed"),
    )
    return next((category for pattern, category in patterns if pattern in raw),
                "other_network_error")


def flow_host_group(raw_url):
    host = (urlsplit(raw_url).hostname or "").lower()
    if host == "flow.google.com":
        return "flow"
    if host == "google.com" or host.endswith(".google.com"):
        return "google"
    if host == "googleapis.com" or host.endswith(".googleapis.com"):
        return "googleapis"
    return None


async def observe_chrome_errors():
    # Independent read-only CDP monitor for both robot and manual Flow actions.
    # Only fixed diagnostic categories are emitted: no URLs, messages or payloads.
    phase = "starting"
    attempt = 0
    try:
        async with async_playwright() as pw:
            browser = None
            for attempt in range(1, 6):
                if not chrome_running():
                    return
                phase = "cdp_connect"
                try:
                    browser = await pw.chromium.connect_over_cdp(
                        "http://127.0.0.1:9222", timeout=5000)
                    break
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    log_flow_browser_issue("observer_connect_retry",
                        category=type(exc).__name__)
                    if attempt == 5:
                        raise
                    await asyncio.sleep(1)
            phase = "restore_native_downloads"
            await restore_native_download_behavior(browser, stage="observer_attach")
            phase = "attach_existing_pages"
            seen_pages = set()
            def attach_page(page):
                if page in seen_pages:
                    return
                seen_pages.add(page)

                def on_console(message):
                    if message.type == "error":
                        log_flow_browser_issue("console_error",
                            category=classify_browser_error(message.text))

                def on_pageerror(error):
                    log_flow_browser_issue("javascript_error",
                        category=classify_browser_error(error))

                def on_response(response):
                    if response.status < 400:
                        return
                    host = flow_host_group(response.url)
                    if host:
                        log_flow_browser_issue("http_error", status=response.status,
                            resource=response.request.resource_type, host=host)
                        watch = generation_watch
                        if watch.get("active") and response.request.resource_type in ("xhr", "fetch"):
                            print("mv_generation_network_probe " + __import__("json").dumps({
                                "signal": "http_error", "status": response.status,
                                "method": response.request.method if response.request.method in ("GET", "POST", "PUT", "PATCH", "DELETE") else "other",
                                "host": host,
                                "msSinceGenerate": max(0, int((time.monotonic() - watch["startedAt"]) * 1000))
                            }), flush=True)

                def on_requestfailed(request):
                    host = flow_host_group(request.url)
                    if host:
                        failure_code = classify_network_failure(request.failure)
                        log_flow_browser_issue("request_failed",
                            category=classify_browser_error(request.failure),
                            resource=request.resource_type, host=host)
                        watch = generation_watch
                        if watch.get("active") and request.resource_type in ("xhr", "fetch"):
                            # Safe correlation only: no URL, query, cookies, body,
                            # headers, request text or raw failure strings.
                            print("mv_generation_network_probe " + __import__("json").dumps({
                                "signal": "request_failed",
                                "reason": failure_code,
                                "method": request.method if request.method in ("GET", "POST", "PUT", "PATCH", "DELETE") else "other",
                                "host": host,
                                "msSinceGenerate": max(0, int((time.monotonic() - watch["startedAt"]) * 1000)),
                                "retryScreenConfirmed": watch.get("failed") is True
                            }), flush=True)

                page.on("console", on_console)
                page.on("pageerror", on_pageerror)
                page.on("response", on_response)
                page.on("requestfailed", on_requestfailed)

            for ctx in browser.contexts:
                ctx.on("page", attach_page)
                for page in ctx.pages:
                    attach_page(page)
            phase = "monitoring"
            log_flow_browser_issue("observer_attached")
            while chrome_running():
                await asyncio.sleep(1)
            # CDP client disconnect only; don't close the user's Chrome session.
            phase = "disconnect"
            await browser.close()
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        import json
        # Fixed phase and exception class only; never print exception messages.
        print("mv_chrome_observer_failure " + json.dumps({
            "phase": phase, "attempt": attempt,
            "errorType": type(exc).__name__,
        }), flush=True)
        log_flow_browser_issue("observer_failed", category=type(exc).__name__)


# Fixed-code diagnostic ring. No prompts, URLs, cookies, secrets or exception text.
DIAGNOSTIC_CODES = frozenset(("chrome_started", "chrome_already_running", "chrome_stopped",
    "chrome_exited", "chrome_start_failed", "chrome_not_running", "viewer_ticket_issued",
    "viewer_rejected", "viewer_connected", "viewer_disconnected", "viewer_proxy_failed",
    "stage_started", "stage_completed", "stage_failed", "stage_prompt_filled", "stage_upload_failed",
    "flow_project_opened", "flow_project_navigation_pending", "flow_project_list_opened",
    "flow_project_navigation_started", "flow_project_navigation_failed", "flow_project_composer_ready",
    "flow_agent_sidebar_click_attempted", "flow_agent_sidebar_click_dispatched",
    "flow_agent_sidebar_opened", "flow_agent_sidebar_unverified",
    "flow_navigation_menu_opened", "flow_generation_dispatch_uncertain",
    "click_new_project", "click_prompt", "click_add_elements", "click_upload", "click_settings", "click_generate", "click_rights", "click_reference", "click_include",
    "add_elements_not_found", "upload_not_found", "upload_incomplete", "reference_wait_started",
    "reference_click_confirmed", "reference_selection_finished", "include_button_ready",
    "click_video_menu", "click_video_download_menu", "click_video_720p", "click_video_360p", "video_download_detected", "video_menu_not_unique", "click_video_preview",
    "settings_video_duration_10s_verified", "settings_video_duration_prompt_fallback",
    "flow_credit_economy_selected", "flow_credit_approved", "flow_credit_account_rotated",
    "flow_credit_project_approval_dispatched", "flow_credit_confirmation_timed_out",
    "flow_credit_all_accounts_exhausted", "flow_credit_approval_unverified", "flow_credit_recovery_failed", "settings_always_verified",
    "chrome_profile_cleanup_completed", "chrome_profile_cleanup_partial",
    "service_started", "service_stopped"))
diagnostic_events = []

def record_event(code):
    if code not in DIAGNOSTIC_CODES:
        return
    event = {"code": code, "at": int(time.time())}
    diagnostic_events.append(event)
    del diagnostic_events[:-40]
    if learning_state["active"]:
        learning_state["events"].append({"kind": "robot-action", "code": code, "at": event["at"]})
        del learning_state["events"][:-200]
    print("mv_browser_event " + __import__("json").dumps(event), flush=True)

def diagnostic_snapshot():
    return {"running": chrome_running(),
            "processExited": chrome_process is not None and chrome_process.poll() is not None,
            "events": list(diagnostic_events[-20:])}

def authorize(request: Request):
    if len(SECRET) < 32 or not hmac.compare_digest(
        request.headers.get("authorization", ""), "Bearer " + SECRET
    ):
        raise HTTPException(401, "unauthorized")

@asynccontextmanager
async def lifespan(app: FastAPI):
    if len(SECRET) < 32:
        raise RuntimeError("MV_BROWSER_CONTROL_SECRET must contain at least 32 characters")
    origin = os.getenv("MV_BROWSER_PUBLIC_ORIGIN", "")
    parsed = urlsplit(origin)
    if parsed.scheme != "https" or not parsed.hostname or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise RuntimeError("MV_BROWSER_PUBLIC_ORIGIN must be an exact HTTPS origin")
    record_event("service_started")
    yield
    record_event("service_stopped")
    await stop_browser()

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.mount('/novnc', StaticFiles(directory='/usr/share/novnc', check_dir=False), name='novnc')

async def flow_visible_account_email(page):
    """Read only the Google account widget label on the Flow tab."""
    try:
        result = await page.locator("body").evaluate(r"""body => {
          const found=[];
          for(const el of body.querySelectorAll('button,[role="button"]')){
            const label=[el.getAttribute('aria-label'),el.getAttribute('title')].filter(Boolean).join(' ');
            if(!/google account|conta do google|google konto/i.test(label))continue;
            const addresses=label.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig)||[];
            found.push(...addresses);
          }
          return [...new Set(found)].slice(0,2);
        }""", timeout=2000)
        if len(result) == 1 and re.fullmatch(
            r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", result[0]
        ):
            return result[0][:80]
    except Exception:
        pass
    return None


@app.get("/session/accounts")
async def list_flow_accounts(request: Request):
    authorize(request)
    # Read persistent Chrome metadata, not the currently logged-in Flow tab.
    return {**read_flow_accounts(), "browserRunning": chrome_running()}

@app.post("/session/accounts/create")
async def create_flow_account(request: Request):
    authorize(request)
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(400, "invalid_account")
    if not isinstance(data, dict):
        raise HTTPException(400, "invalid_account")
    async with lock:
        if chrome_running():
            raise HTTPException(409, "browser_must_be_stopped")
        config = read_flow_accounts()
        if len([account for account in config["accounts"]
                if account["id"] not in _chrome_inner_profiles()]) >= MAX_FLOW_ACCOUNTS:
            raise HTTPException(409, "account_limit_reached")
        identifier = "account-" + secrets.token_hex(8)
        label = f"Conta Google {len(config['accounts']) + 1}"
        profile = PROFILE_ROOT / "flow-accounts" / identifier
        profile.mkdir(mode=0o700, parents=True, exist_ok=False)
        config["accounts"].append({"id": identifier, "label": label})
        config["selected"] = identifier
        save_flow_accounts(config)
        return {**config, "browserRunning": False}


@app.get("/session/accounts/login-status")
async def flow_account_login_status(request: Request):
    """Read-only enrollment: login -> Flow -> user accepts Flow terms -> ready."""
    authorize(request)
    if not account_login_state["active"]:
        return {"confirmed": False, "reason": "not_enrolling"}
    if not chrome_running():
        account_login_state["confirmations"] = 0
        return {"confirmed": False, "reason": "browser_not_running"}
    async with lock:
        if account_login_state["profile"] != read_flow_accounts()["selected"]:
            return {"confirmed": False, "reason": "profile_changed"}
        try:
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp(
                    "http://127.0.0.1:9222", timeout=8000)
                try:
                    pages = [p for context in browser.contexts for p in context.pages if not p.is_closed()]
                    google_authenticated = any(
                        urlsplit(p.url).hostname == "myaccount.google.com"
                        and urlsplit(p.url).path not in ("/signin", "/ServiceLogin")
                        for p in pages)
                    flow_pages = [p for p in pages if urlsplit(p.url).hostname == "flow.google.com"]
                    if google_authenticated and not account_login_state.get("flowOpened"):
                        # Navigation only after the official Google login finishes.
                        # User must manually accept any Flow terms shown.
                        await pages[0].goto("https://flow.google.com/", wait_until="domcontentloaded", timeout=20000)
                        account_login_state["flowOpened"] = True
                        flow_pages = [pages[0]]
                    ready = False
                    identity = None
                    for page in flow_pages:
                        data = await page.locator("body").evaluate(r"""body => {
                            const isVisible=e=>{
                              const r=e.getBoundingClientRect(),s=getComputedStyle(e);
                              return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'
                                &&r.top<innerHeight&&r.bottom>0;
                            };
                            const boxes=[...body.querySelectorAll('[role="textbox"],[contenteditable="true"]')];
                            const prompt=boxes.some(e=>isVisible(e)&&/o que você quer criar|what do you want to create/i.test(
                              [e.getAttribute('aria-label'),e.getAttribute('placeholder'),
                               e.getAttribute('data-placeholder')].join(' ')));
                            const newProject=[...body.querySelectorAll('button,[role="button"],a')].some(e=>
                              isVisible(e)&&/^(novo projeto|new project)$/i.test(
                               [e.getAttribute('aria-label'),e.getAttribute('title'),e.innerText].filter(Boolean).join(' ').trim()));
                            // Only an account-control label may identify the active account.
                            // Do not scrape arbitrary page emails, text, inputs or history.
                            const controls=[...body.querySelectorAll('button,[role="button"]')].filter(isVisible);
                            const emails=[];
                            for(const e of controls){
                              const label=[e.getAttribute('aria-label'),e.getAttribute('title')].filter(Boolean).join(' ');
                              if(!/google account|conta do google|google konto/i.test(label))continue;
                              const match=label.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig);
                              if(match)emails.push(...match);
                            }
                            const blockingTerms=[...body.querySelectorAll('[role="dialog"],[role="alertdialog"]')]
                              .some(e=>isVisible(e)&&/termos|terms|aceitar|accept|agree|concordo|consent/i.test(
                                (e.innerText||'').slice(0,1200)));
                            return {ready:(prompt||newProject)&&!blockingTerms,
                              emails:[...new Set(emails)].slice(0,2)};
                        }""", timeout=3500)
                        ready = ready or bool(data.get("ready"))
                        found = data.get("emails", [])
                        if len(found) == 1 and re.fullmatch(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", found[0]):
                            identity = found[0][:80]
                    # Browser UI access alone is not a reliable terms acceptance proof.
                    # Require two consecutive ready checks, after reaching Flow.
                    if ready:
                        account_login_state["confirmations"] += 1
                    else:
                        account_login_state["confirmations"] = 0
                    if identity and ready:
                        config = read_flow_accounts()
                        for account in config["accounts"]:
                            if account["id"] == config["selected"]:
                                account["label"] = identity
                        save_flow_accounts(config)
                    confirmed = ready and account_login_state["confirmations"] >= 2
                    if confirmed:
                        print("mv_account_login_verified " + __import__("json").dumps({
                            "flowReady": True, "profile": "isolated", "emailVerified": bool(identity)
                        }), flush=True)
                    return {"confirmed": bool(confirmed),
                            "reason": "flow_ready" if confirmed else (
                                "accept_flow_terms" if flow_pages else "awaiting_google_login")}
                finally:
                    await browser.close()
        except Exception as exc:
            account_login_state["confirmations"] = 0
            print("mv_account_login_check " + __import__("json").dumps({
                "status": "retry", "errorType": type(exc).__name__
            }), flush=True)
            return {"confirmed": False, "reason": "checking"}


@app.post("/session/accounts/delete")
async def delete_flow_account(request: Request):
    """Delete only a non-primary account's isolated profile while Chrome is off."""
    authorize(request)
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(400, "invalid_account")
    identifier = data.get("accountId") if isinstance(data, dict) else None
    async with lock:
        if chrome_running():
            raise HTTPException(409, "browser_must_be_stopped")
        config = read_flow_accounts()
        if not isinstance(identifier, str) or not re.fullmatch(r"account-[a-f0-9]{16}", identifier):
            raise HTTPException(400, "invalid_account")
        if identifier not in {a["id"] for a in config["accounts"]}:
            raise HTTPException(400, "invalid_account")
        if identifier in _chrome_inner_profiles():
            # Never delete an entire Chrome user-data directory when the
            # selected ID represents one nested profile within that directory.
            raise HTTPException(409, "profile_path_invalid")
        directory = PROFILE_ROOT / "flow-accounts" / identifier
        # Directory is built from a strictly validated ID, never from user input paths.
        if directory.is_symlink():
            raise HTTPException(409, "profile_path_invalid")
        if directory.exists():
            try:
                await asyncio.to_thread(shutil.rmtree, directory)
            except OSError:
                raise HTTPException(503, "profile_delete_failed")
        config["accounts"] = [a for a in config["accounts"] if a["id"] != identifier]
        if config["selected"] == identifier:
            config["selected"] = "primary"
        save_flow_accounts(config)
        return {**config, "browserRunning": False}


@app.post("/session/accounts/select")
async def select_flow_account(request: Request):
    authorize(request)
    try:
        data = await request.json()
    except Exception:
        raise HTTPException(400, "invalid_account")
    identifier = data.get("accountId") if isinstance(data, dict) else None
    async with lock:
        if chrome_running():
            raise HTTPException(409, "browser_must_be_stopped")
        config = read_flow_accounts()
        if not isinstance(identifier, str) or identifier not in {
            item["id"] for item in config["accounts"]
        }:
            raise HTTPException(400, "invalid_account")
        config["selected"] = identifier
        save_flow_accounts(config)
        return {**config, "browserRunning": False}




def chrome_running():
    return chrome_process is not None and chrome_process.poll() is None

async def stop_browser():
    global chrome_process, browser_monitor_task, active_chrome_profile, credit_recovery_task
    if credit_recovery_task is not None and credit_recovery_task is not asyncio.current_task():
        credit_recovery_task.cancel()
        await asyncio.gather(credit_recovery_task, return_exceptions=True)
        credit_recovery_task = None
    account_login_state.update({"active": False, "profile": None, "confirmations": 0, "flowOpened": False})
    view_tickets.clear()
    for ticket_info in video_download_tickets.values():
        try:
            os.unlink(ticket_info["path"])
        except FileNotFoundError:
            pass
    video_download_tickets.clear()
    if browser_monitor_task is not None:
        browser_monitor_task.cancel()
        try:
            await browser_monitor_task
        except asyncio.CancelledError:
            pass
        browser_monitor_task = None
    if chrome_process is not None:
        if chrome_running():
            chrome_process.terminate()
            try:
                await asyncio.wait_for(asyncio.to_thread(chrome_process.wait), timeout=12)
            except asyncio.TimeoutError:
                chrome_process.kill()
                await asyncio.to_thread(chrome_process.wait)
        chrome_process = None
    if active_chrome_profile is not None:
        from profile_cleanup import clean_profile
        root, directory = active_chrome_profile
        try:
            cleaned = await asyncio.to_thread(clean_profile, root, directory)
            record_event("chrome_profile_cleanup_completed" if cleaned else "chrome_profile_cleanup_partial")
        except Exception:
            record_event("chrome_profile_cleanup_partial")
        finally:
            active_chrome_profile = None
    generation_watch.update({"active": False, "ready": False, "failed": False,
                             "baseline": [], "projectUrl": "", "newFirstObserved": False,
                             "creditBaseline": (), "creditStatus": None, "failureReason": None})

@app.get("/health")
async def health(request: Request):
    authorize(request)
    return {"service": "chrome", "ready": chrome_running(), "configured": len(SECRET) >= 32}

@app.post("/session/start")
async def start(request: Request):
    global chrome_process, browser_monitor_task, active_chrome_profile
    authorize(request)
    try:
        payload = await request.json()
    except Exception:
        payload = {}
    if not isinstance(payload, dict) or payload.get("purpose", "flow") not in ("flow", "account_login"):
        raise HTTPException(400, "invalid_browser_purpose")
    login_only = payload.get("purpose") == "account_login"
    if login_only and read_flow_accounts()["selected"] == "primary":
        raise HTTPException(409, "account_setup_required")
    async with lock:
        return await start_browser_locked(login_only)


async def start_browser_locked(login_only=False):
    global chrome_process, browser_monitor_task, active_chrome_profile
    if chrome_running():
        record_event("chrome_already_running")
        # A running process is not a ready Flow editor. Repair navigation on
        # an explicit start, but never disturb an active generation or login.
        readiness = await prepare_flow_project_locked() if not login_only else {}
        return {"status": "already_running", **readiness}
    if chrome_process is not None:
        await stop_browser()
    try:
        account_login_state.update({
            "active": login_only,
            "profile": read_flow_accounts()["selected"] if login_only else None,
            "confirmations": 0, "flowOpened": False
        })
        os.makedirs(selected_chrome_profile(), mode=0o700, exist_ok=True)
        os.makedirs(DOWNLOAD_DIR, mode=0o700, exist_ok=True)
        # Open a regular Chrome GUI independently of Playwright.
        # Never enable an unauthenticated remote-debugging port.
        inner_directory = selected_chrome_directory()
        chrome_args = [
            "/opt/google/chrome/chrome", "--no-sandbox",
            "--user-data-dir=" + selected_chrome_profile(),
            "--no-first-run", "--no-default-browser-check",
            "--window-size=1280,800",
            "--download-default-directory=" + DOWNLOAD_DIR,
            "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=9222",
        ]
        if inner_directory:
            chrome_args.append("--profile-directory=" + inner_directory)
        chrome_args.append(
            "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F" if login_only else "https://flow.google.com/"
        )
        active_chrome_profile = (selected_chrome_profile(), inner_directory)
        chrome_process = subprocess.Popen(
            chrome_args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        await asyncio.sleep(2)
        if chrome_running():
            # Chrome's first Ctrl+Plus step changes 100% to 110%.
            # Apply once to the initial Flow tab, not on every automation run.
            try:
                async with async_playwright() as pw:
                    browser = await pw.chromium.connect_over_cdp(
                        "http://127.0.0.1:9222", timeout=10000)
                    # Configure Chrome's own Downloads destination. No profile
                    # cookies, auth storage, or automation selectors are touched.
                    try:
                        cdp = await browser.new_browser_cdp_session()
                        await cdp.send("Browser.setDownloadBehavior", {
                            "behavior": "allow", "downloadPath": DOWNLOAD_DIR,
                            "eventsEnabled": True,
                        })
                        await cdp.detach()
                        record_event("chrome_download_directory_ready")
                    except Exception:
                        record_event("chrome_download_directory_unverified")
                    flow_pages = [p for ctx in browser.contexts for p in ctx.pages
                                  if not p.is_closed() and p.url.startswith("https://flow.google.com/")]
                    if flow_pages:
                        await flow_pages[0].bring_to_front()
                        await flow_pages[0].keyboard.press("Control+0")
                        record_event("flow_zoom_100_requested")
            except Exception:
                record_event("flow_zoom_100_unverified")
        if not chrome_running():
            record_event("chrome_exited")
            raise RuntimeError("chrome_exited")
    except Exception:
        record_event("chrome_start_failed")
        await stop_browser()
        raise HTTPException(503, "browser_start_failed")
    if browser_monitor_task is None or browser_monitor_task.done():
        browser_monitor_task = asyncio.create_task(observe_chrome_errors())
    record_event("chrome_started")
    readiness = await prepare_flow_project_locked() if not login_only else {}
    return {"status": "running", **readiness}


async def prepare_flow_project_locked():
    """Pre-generation navigation shared by fresh and already-running Chrome.
    Never type a prompt, dispatch Generate, restart Chrome or change account.
    The caller owns the same exclusive lock as staging.
    """
    if generation_watch.get("active") or (credit_recovery_task and not credit_recovery_task.done()):
        return {"ready": False, "stage": "flow_generation_already_active"}
    if account_login_state.get("active") and account_login_state.get("confirmations", 0) < 2:
        return {"ready": False, "stage": "flow_login_required"}
    record_event("flow_project_navigation_started")
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.connect_over_cdp(
                "http://127.0.0.1:9222", timeout=8000)
            page = await ensure_flow_project(browser, locate_seconds=12, navigation_seconds=15)
            # An earlier completed MP4's editor is not the next generation's composer.
            # This is an explicit Start with no active generation.
            if "/edit/" in urlsplit(page.url).path:
                project_url = page.url.split("/edit/", 1)[0]
                await page.goto(project_url, wait_until="domcontentloaded", timeout=12000)
            control, readiness_stage = await ensure_flow_composer(page)
            if control is not None:
                record_event("flow_project_composer_ready")
                return {"ready": True, "stage": "flow_control_ready"}
            record_event("flow_project_navigation_pending")
            return {"ready": False, "stage": readiness_stage}
    except Exception as exc:
        code = str(exc) if str(exc) in ("flow_project_not_active", "flow_page_not_active") else "browser_control_unavailable"
        record_event("flow_project_navigation_failed")
        print("mv_flow_project_preflight " + __import__("json").dumps({
            "code": code, "errorType": type(exc).__name__
        }), flush=True)
        return {"ready": False, "stage": code}


@app.post("/session/stop")
async def stop(request: Request):
    authorize(request)
    async with lock:
        await stop_browser()
    return {"status": "stopped"}

# Keep downloaded files outside the Chrome profile. Modal mounts /data/browser as
# a persistent Volume, so a stopped browser does not destroy finished MP4 files.
DOWNLOAD_DIR = os.getenv("MV_BROWSER_DOWNLOAD_DIR", "/data/browser/downloads")
DOWNLOAD_SEARCH_DIRS = [Path(DOWNLOAD_DIR), Path.home() / "Downloads"]


async def restore_native_download_behavior(browser, *, stage="unspecified"):
    """Override Playwright's allowAndName and its temporary downloads directory.

    Chromium CDP attachment may set Browser.setDownloadBehavior globally.
    This browser is user-owned, and downloads must retain their native names
    in the persistent Chrome Downloads folder.
    """
    session = None
    try:
        os.makedirs(DOWNLOAD_DIR, mode=0o700, exist_ok=True)
        session = await browser.new_browser_cdp_session()
        await session.send("Browser.setDownloadBehavior", {
            "behavior": "allow", "downloadPath": DOWNLOAD_DIR, "eventsEnabled": True
        })
        print("mv_download_behavior " + __import__("json").dumps({
            "stage": stage, "mode": "allow", "destination": "persistent_downloads",
            "restored": True
        }), flush=True)
    except Exception as exc:
        print("mv_download_behavior " + __import__("json").dumps({
            "stage": stage, "restored": False, "errorType": type(exc).__name__
        }), flush=True)
        raise RuntimeError("flow_native_download_behavior_unverified") from None
    finally:
        if session is not None:
            await session.detach()


def diagnostic_download_files():
    """Safe file-type inventory: no filenames, content, URLs or credentials."""
    import stat as statlib
    rows = []
    now = time.time()
    for folder in DOWNLOAD_SEARCH_DIRS:
        if not folder.is_dir() or folder.is_symlink():
            continue
        try:
            entries = list(folder.iterdir())[-120:]
        except OSError:
            continue
        for entry in entries:
            try:
                info = entry.lstat()
                if not statlib.S_ISREG(info.st_mode) or now - info.st_mtime > 240:
                    continue
                with entry.open("rb") as handle:
                    head = handle.read(64)
                if len(head) >= 12 and head[4:8] == b"ftyp":
                    kind = "iso_bmff_ftyp"
                elif head.startswith(b"\x1aE\xdf\xa3"):
                    kind = "matroska_webm"
                elif head.startswith(b"RIFF") and head[8:12] == b"AVI ":
                    kind = "avi"
                elif head.startswith(b"PK\x03\x04"):
                    kind = "zip"
                elif head.lstrip().startswith((b"{", b"[")):
                    kind = "json_like"
                elif head.lstrip().startswith((b"<", b"<!")):
                    kind = "html_xml_like"
                elif not head:
                    kind = "empty"
                else:
                    kind = "unknown_binary"
                suffix = entry.suffix.lower()
                ext_class = ("mp4" if suffix == ".mp4" else
                             "partial" if suffix in (".crdownload", ".tmp") else
                             "none" if not suffix else "other")
                rows.append({"type": kind, "extension": ext_class,
                             "bytes": info.st_size,
                             "ageSeconds": round(max(0, now - info.st_mtime))})
            except OSError:
                continue
    rows.sort(key=lambda row: row["ageSeconds"])
    return rows[:25]


def finished_mp4_files():
    """Find completed MP4 payloads, even when Chrome saved a UUID without .mp4.

    Google Flow can return a video with an extensionless Content-Disposition
    filename. Never trust the filename alone: verify ISO BMFF ftyp and a known
    video brand. Do not rename Chrome's download (its history tracks that path).
    """
    import stat as statlib
    result = []
    seen = set()
    video_brands = {b"isom", b"iso2", b"iso5", b"iso6", b"mp41", b"mp42",
                    b"avc1", b"dash", b"cmfc", b"cmfs", b"M4V ", b"MSNV"}
    for folder in DOWNLOAD_SEARCH_DIRS:
        if not folder.is_dir() or folder.is_symlink():
            continue
        for entry in folder.iterdir():
            try:
                info = entry.lstat()
                extensionless = (not entry.suffix and bool(re.fullmatch(
                    r"[0-9a-fA-F-]{32,64}", entry.name)))
                if (not statlib.S_ISREG(info.st_mode)
                        or (entry.suffix.lower() != ".mp4" and not extensionless)
                        or info.st_size < 16 or info.st_size > MAX_MANUAL_VIDEO_BYTES
                        or time.time() - info.st_mtime < 3):
                    continue
                resolved = str(entry.resolve(strict=True))
                if resolved in seen:
                    continue
                with entry.open("rb") as handle:
                    header = handle.read(64)
                if (len(header) < 16 or header[4:8] != b"ftyp"
                        or int.from_bytes(header[:4], "big") < 16
                        or header[8:12] not in video_brands
                        and not any(header[pos:pos + 4] in video_brands
                                    for pos in range(16, min(len(header) - 3, 64), 4))):
                    continue
                seen.add(resolved)
                identity = (resolved + ":" + str(info.st_size) + ":" +
                            str(info.st_mtime_ns)).encode()
                download_id = hmac.new(SECRET.encode(), identity, "sha256").hexdigest()
                name = entry.name + ".mp4" if extensionless else entry.name
                result.append({"id": download_id, "path": entry,
                    "name": name[:120], "bytes": info.st_size,
                    "modifiedAt": int(info.st_mtime)})
            except (OSError, ValueError):
                continue
    result.sort(key=lambda item: item["modifiedAt"], reverse=True)
    return result[:20]

@app.post("/session/video/train-download")
async def train_flow_download(request: Request):
    """Download exactly one previously completed Flow video; never generate."""
    authorize(request)
    diagnostic = {"stage": "initializing", "reason": "not_started"}
    async with lock:
        if not chrome_running():
            diagnostic.update({"stage": "browser_check", "reason": "chrome_not_running"})
            print("mv_video_download_failure " + __import__("json").dumps(diagnostic), flush=True)
            raise HTTPException(409, detail={"code": "browser_not_running", "diagnostic": diagnostic})
        try:
            from flow_video_download import download_existing_video
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
                try:
                    await restore_native_download_behavior(browser, stage="train_download")
                    pages = [p for ctx in browser.contexts for p in ctx.pages
                             if not p.is_closed() and p.url.startswith("https://flow.google.com/project/")]
                    diagnostic.update({"stage": "project_check", "flowProjectTabs": len(pages),
                                       "reason": "project_tab_count_not_one" if len(pages) != 1 else "verified"})
                    if len(pages) != 1:
                        raise RuntimeError("flow_video_project_not_unique")
                    # The training UI was retired: automatic download now needs
                    # a confirmed newly generated editor, never an old video.
                    if not generation_watch["active"] or not generation_watch["ready"]:
                        raise RuntimeError("flow_generated_video_not_ready")
                    if not pages[0].url.startswith(generation_watch["projectUrl"] + "/edit/"):
                        raise RuntimeError("flow_generated_video_not_ready")
                    before = {item["id"] for item in finished_mp4_files()}
                    print("mv_download_file_types " + __import__("json").dumps({
                        "phase": "before_automated_clicks",
                        "files": diagnostic_download_files()
                    }), flush=True)
                    video = await download_existing_video(
                        pages[0], before, finished_mp4_files, record_event, show_red_click, diagnostic)
                    generation_watch["active"] = False
                    return {"status": "download_completed", "video": video}
                finally:
                    # Disconnect only. Never close the user's Chromium process.
                    await browser.close()
        except Exception as exc:
            allowed = {"flow_video_project_not_unique", "flow_video_download_control_not_unique",
                       "flow_video_download_not_started", "flow_video_not_unique",
                       "flow_video_editor_not_open", "flow_native_download_behavior_unverified",
                       "flow_generated_video_not_ready"}
            code = str(exc) if str(exc) in allowed else "flow_video_download_failed"
            diagnostic.update({"errorCode": code, "exceptionType": type(exc).__name__})
            if diagnostic.get("stage") == "wait_for_mp4":
                print("mv_download_file_types " + __import__("json").dumps({
                    "phase": "failed_after_720p",
                    "files": diagnostic_download_files()
                }), flush=True)
            print("mv_video_download_failure " + __import__("json").dumps(diagnostic), flush=True)
            if learning_state["active"]:
                learning_state["events"].append({
                    "kind": "robot-diagnostic",
                    "stage": diagnostic.get("stage", "initializing"),
                    "reason": diagnostic.get("reason", "not_started"),
                    "code": code,
                    "videoCandidates": diagnostic.get("videoCandidates", 0),
                    "toolbarCandidates": diagnostic.get("toolbarCandidates", 0),
                    "resolutionCandidates": diagnostic.get("resolutionCandidates", 0),
                    "frames": diagnostic.get("frames", []),
                    "at": int(time.time())
                })
                del learning_state["events"][:-200]
            # Fixed fields only: no page text, prompts, URLs, cookies or secrets.
            raise HTTPException(409, detail={"code": code, "diagnostic": diagnostic}) from None


async def flow_retry_message_visible(page):
    """Detect an actual visible Flow retry action, not arbitrary network noise.

    Read only accessible labels of small on-screen controls. Never log page
    content, prompt, images or URLs. Retrying requires a fresh user action.
    """
    for frame in page.frames[:8]:
        try:
            found = await frame.locator("body").evaluate(r"""root => {
                const candidates = root.querySelectorAll(
                    'button,[role="button"],[role="alert"],[role="status"]');
                for (const e of Array.from(candidates).slice(0,350)) {
                    const r=e.getBoundingClientRect(), style=getComputedStyle(e);
                    if (r.width<8||r.height<8||r.top>=innerHeight||r.bottom<=0||
                        style.display==='none'||style.visibility==='hidden') continue;
                    const label=[e.getAttribute('aria-label'),e.getAttribute('title'),
                        e.innerText||''].filter(Boolean).join(' ').trim();
                    // Do not match the application's own UI: this runs in Flow.
                    const retry= /^(tentar de novo|tente novamente|try again|retry)[.!\s]*$/i;
                    if (retry.test(label)) return true;
                }
                return false;
            }""", timeout=2500)
            if found:
                return True
        except Exception:
            continue
    return False


async def abort_failed_generation(page, stage):
    """End this attempt and clear only HTTP cache, preserving Google login.

    Never clear cookies, localStorage, IndexedDB, permissions, service workers,
    or the persistent Chrome profile. No automatic retry or browser shutdown.
    """
    if generation_watch["failed"]:
        return
    generation_watch["failed"] = True
    generation_watch["active"] = False
    generation_watch["ready"] = False
    cache_cleared = False
    session = None
    try:
        session = await page.context.new_cdp_session(page)
        await session.send("Network.enable")
        await session.send("Network.clearBrowserCache")
        cache_cleared = True
    except Exception as exc:
        print("mv_generation_cache_cleanup " + __import__("json").dumps({
            "result": "failed", "errorType": type(exc).__name__
        }), flush=True)
    finally:
        if session is not None:
            try:
                await session.detach()
            except Exception:
                pass
    generation_watch["cacheCleared"] = cache_cleared
    print("mv_generation_aborted " + __import__("json").dumps({
        "reason": "flow_try_again", "stage": stage,
        "networkFailures": generation_watch["networkFailures"],
        "httpCacheCleared": cache_cleared, "loginPreserved": True
    }), flush=True)


@app.get("/session/flow-notice")
async def flow_notice(request: Request):
    """Read only visible notifications; never modify the Flow or generation."""
    authorize(request)
    if credit_recovery_task and not credit_recovery_task.done() and lock.locked():
        return {"notice": None}
    if not chrome_running():
        return {"notice": None}
    async with lock:
        try:
            from flow_notifications import read_flow_notice
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp(
                    "http://127.0.0.1:9222", timeout=8000)
                try:
                    expected_project = generation_watch.get("projectUrl", "")
                    pages = [p for context in browser.contexts for p in context.pages
                             if not p.is_closed() and
                             p.url.startswith(expected_project or "https://flow.google.com/project/")]
                    if not pages:
                        return {"notice": None}
                    notice = await read_flow_notice(pages[0])
                    if notice and notice.get("kind") == "credits_exhausted" and credit_recovery_task and not credit_recovery_task.done():
                        # UI must not close Chrome while a verified account switch is pending.
                        notice["terminal"] = False
                    return {"notice": notice}
                finally:
                    await browser.close()
        except Exception:
            # Monitoring must never block or alter an in-progress generation.
            return {"notice": None}


@app.get("/session/video/generation-error")
async def generation_error_status(request: Request):
    """Read-only failure probe during the initial 110-second generation wait."""
    authorize(request)
    if credit_recovery_task and not credit_recovery_task.done() and lock.locked():
        return {"failed": False, "reason": "credit_recovery_in_progress"}
    if generation_watch["failed"]:
        return {"failed": True, "reason": generation_watch.get("failureReason") or "flow_try_again"}
    if not generation_watch["active"]:
        return {"failed": False, "reason": "generation_not_registered"}
    if not chrome_running():
        return {"failed": True, "reason": "browser_not_running"}
    async with lock:
        async with async_playwright() as pw:
            browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
            try:
                await restore_native_download_behavior(browser, stage="generation_error_probe")
                project_url = generation_watch["projectUrl"]
                pages = [p for ctx in browser.contexts for p in ctx.pages
                         if not p.is_closed() and p.url.startswith(project_url)]
                if len(pages) != 1:
                    return {"failed": False, "reason": "project_not_visible"}
                from flow_credit_policy import fresh_confirmation_timeout
                if not generation_watch.get("ready") and await fresh_confirmation_timeout(pages[0], generation_watch.get("creditBaseline", ())):
                    generation_watch.update({"active": False, "ready": False, "failed": True,
                        "failureReason": "credit_confirmation_timed_out", "creditStatus": "credit_confirmation_timed_out"})
                    record_event("flow_credit_confirmation_timed_out")
                    return {"failed": True, "reason": "credit_confirmation_timed_out"}
                if await flow_retry_message_visible(pages[0]):
                    await abort_failed_generation(pages[0], "initial_wait")
                    return {"failed": True, "reason": "flow_try_again"}
                return {"failed": False, "reason": "no_retry_message",
                        "networkFailures": generation_watch["networkFailures"]}
            finally:
                await browser.close()


@app.get("/session/video/generated-ready")
async def generated_video_ready(request: Request):
    """Poll whether a new gallery thumbnail appeared after the authorized Generate."""
    authorize(request)
    if credit_recovery_task and not credit_recovery_task.done() and lock.locked():
        return {"ready": False, "reason": "credit_recovery_in_progress"}
    if not chrome_running():
        raise HTTPException(409, "browser_not_running")
    if generation_watch["failed"]:
        return {"ready": False, "failed": True, "reason": generation_watch.get("failureReason") or "flow_try_again"}
    if not generation_watch["active"]:
        return {"ready": False, "reason": "generation_not_registered"}
    # The persistent automatic orchestrator owns the deadline. Allow its last
    # reconciliation to see a completed editor instead of discarding it.
    if time.monotonic() - generation_watch["startedAt"] > 1080:
        generation_watch["active"] = False
        return {"ready": False, "reason": "generation_expired"}
    async with lock:
        from flow_video_download import gallery_thumbnail_fingerprints
        async with async_playwright() as pw:
            browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
            try:
                await restore_native_download_behavior(browser, stage="generated_ready")
                project_url = generation_watch["projectUrl"]
                pages = [p for ctx in browser.contexts for p in ctx.pages
                         if not p.is_closed() and p.url.startswith(project_url)]
                if len(pages) != 1:
                    return {"ready": False, "reason": "project_not_visible"}
                page = pages[0]
                from flow_credit_policy import fresh_confirmation_timeout
                if not generation_watch.get("ready") and await fresh_confirmation_timeout(page, generation_watch.get("creditBaseline", ())):
                    generation_watch.update({"active": False, "ready": False, "failed": True,
                        "failureReason": "credit_confirmation_timed_out", "creditStatus": "credit_confirmation_timed_out"})
                    record_event("flow_credit_confirmation_timed_out")
                    return {"ready": False, "failed": True, "reason": "credit_confirmation_timed_out"}
                if await flow_retry_message_visible(page):
                    await abort_failed_generation(page, "monitoring")
                    return {"ready": False, "failed": True, "reason": "flow_try_again"}
                if "/edit/" in page.url:
                    if generation_watch["ready"]:
                        return {"ready": True, "reason": "editor_confirmed"}
                    if generation_watch["newFirstObserved"]:
                        from flow_video_download import _locate_editor_download
                        try:
                            await _locate_editor_download(page, {})
                            generation_watch["ready"] = True
                            return {"ready": True, "reason": "editor_confirmed"}
                        except Exception:
                            return {"ready": False, "reason": "editor_not_ready"}
                    return {"ready": False, "reason": "gallery_not_visible"}
                current = await gallery_thumbnail_fingerprints(page)
                baseline = set(generation_watch["baseline"])
                novel = set(current) - baseline
                if not novel:
                    # An unchanged gallery does NOT prove generation was accepted.
                    # Preserve the last known credit / dispatch state for the worker.
                    credit_status = generation_watch.get("creditStatus")
                    return {"ready": False, "reason": credit_status or ("still_processing" if current else "gallery_not_visible")}
                if len(novel) != 1:
                    return {"ready": False, "reason": "gallery_candidate_ambiguous"}
                new_fingerprint = next(iter(novel))
                # Opening the generated card must navigate to a real /edit/
                # page with the known download toolbar. If Flow is still
                # processing, it will fail safely and the UI retries in 10s.
                from flow_video_download import _open_completed_video, _locate_editor_download
                evidence = {}
                try:
                    await _open_completed_video(page, record_event, show_red_click, evidence,
                                                expected_fingerprint=new_fingerprint)
                    generation_watch["newFirstObserved"] = True
                    await _locate_editor_download(page, evidence)
                except Exception as exc:
                    if evidence.get("previewClicked"):
                        generation_watch["newFirstObserved"] = True
                    print("mv_generation_ready " + __import__("json").dumps({
                        "ready": False, "reason": "preview_not_openable",
                        "errorType": type(exc).__name__
                    }), flush=True)
                    return {"ready": False, "reason": "preview_not_openable"}
                generation_watch["ready"] = True
                print("mv_generation_ready " + __import__("json").dumps({
                    "ready": True, "visible": len(current),
                    "elapsedSeconds": round(time.monotonic() - generation_watch["startedAt"])
                }), flush=True)
                return {"ready": True, "reason": "editor_confirmed"}
            finally:
                await browser.close()


@app.get("/session/video/downloads")
async def list_manual_flow_downloads(request: Request):
    """List finished MP4 downloads from the isolated Chromium, not any account data."""
    authorize(request)
    return {"videos": [{key: item[key] for key in
             ("id", "name", "bytes", "modifiedAt")} for item in finished_mp4_files()]}


@app.post("/session/video/prepare")
async def prepare_manual_flow_video(request: Request):
    """Prepare an explicitly selected finished MP4; never click the Flow UI."""
    authorize(request)
    try:
        data = await request.json()
        app_origin = data.get("appOrigin")
        download_id = data.get("downloadId")
        parsed = urlsplit(app_origin)
        if (parsed.scheme != "https" or not parsed.hostname or parsed.username or
                parsed.password or parsed.path not in ("", "/") or parsed.query or
                parsed.fragment or parsed.port not in (None, 443) or
                not isinstance(download_id, str) or
                not re.fullmatch(r"[0-9a-f]{64}", download_id)):
            raise ValueError()
        app_origin = f"https://{parsed.hostname}"
        if app_origin != os.getenv("MV_APP_ORIGIN", app_origin):
            # Explicit MV_APP_ORIGIN is optional: the authorized bridge already
            # constructs appOrigin from its trusted environment.
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(400, "invalid_download_selection")

    async with lock:
        import tempfile
        import shutil
        import json
        choices = [item for item in finished_mp4_files()
                   if hmac.compare_digest(item["id"], download_id)]
        if len(choices) != 1:
            raise HTTPException(409, "flow_download_file_not_found")
        selected = choices[0]
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(
                    prefix="mv-flow-", suffix=".mp4", delete=False) as handle:
                tmp_path = handle.name
                with selected["path"].open("rb") as original:
                    shutil.copyfileobj(original, handle)
            size = os.path.getsize(tmp_path)
            with open(tmp_path, "rb") as handle:
                signature = handle.read(12)
            if (size != selected["bytes"] or size < 12 or
                    size > MAX_MANUAL_VIDEO_BYTES or signature[4:8] != b"ftyp"):
                raise HTTPException(409, "flow_video_invalid_mp4")
            now = time.time()
            for old_token, info in list(video_download_tickets.items()):
                if info["expires"] < now:
                    video_download_tickets.pop(old_token, None)
                    try:
                        os.unlink(info["path"])
                    except FileNotFoundError:
                        pass
            token = secrets.token_urlsafe(32)
            video_download_tickets[token] = {
                "path": tmp_path, "origin": app_origin, "expires": now + 180}
            tmp_path = None
            print("mv_manual_download " + json.dumps({
                "result": "ready_from_downloads", "bytes": size}), flush=True)
            return {"ticket": token, "bytes": size}
        except HTTPException:
            raise
        except (OSError, ValueError) as exc:
            print("mv_manual_download " + json.dumps({
                "result": "file_read_failed", "errorType": type(exc).__name__
            }), flush=True)
            raise HTTPException(409, "flow_download_file_not_found")
        finally:
            if tmp_path:
                try:
                    os.unlink(tmp_path)
                except FileNotFoundError:
                    pass


@app.get("/session/video/file")
async def retrieve_manual_flow_video(request: Request, ticket: str = ""):
    """Single-use, origin-bound stream; no browser control bearer exposed."""
    from fastapi.responses import FileResponse
    from starlette.background import BackgroundTask
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", ticket):
        raise HTTPException(403, "invalid_video_ticket")
    info = video_download_tickets.get(ticket)
    if (info is None or info["expires"] < time.time() or
            request.headers.get("origin") != info["origin"]):
        raise HTTPException(403, "invalid_video_ticket")
    info = video_download_tickets.pop(ticket)
    return FileResponse(info["path"], media_type="video/mp4",
        filename="google-flow-video.mp4",
        headers={"Access-Control-Allow-Origin": info["origin"],
                 "Cache-Control": "no-store", "Vary": "Origin"},
        background=BackgroundTask(os.unlink, info["path"]))


@app.get("/session/status")
async def status(request: Request):
    authorize(request)
    return {"running": chrome_running(), "pages": None, "diagnostics": diagnostic_snapshot()}

@app.get("/session/ready")
async def flow_ready(request: Request):
    """Read-only readiness; does not click, upload or generate."""
    authorize(request)
    if not chrome_running():
        return {"ready": False, "stage": "chrome_not_running"}
    async with lock:
        try:
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp(
                    "http://127.0.0.1:9222", timeout=8000)
                pages = [page for ctx in browser.contexts for page in ctx.pages
                         if not page.is_closed() and page.url.startswith("https://flow.google.com/")]
                if not pages:
                    return {"ready": False, "stage": "flow_page_not_active"}
                page = next((p for p in pages if is_flow_project_editor(p)), pages[0])
                if not is_flow_project_editor(page):
                    return {"ready": False, "stage": "flow_project_not_active"}
                try:
                    control, _ = await resolve_flow_control(page, "prompt")
                except Exception:
                    return {"ready": False, "stage": "flow_control_not_ready"}
                if control is not None:
                    return {"ready": True, "stage": "flow_control_ready"}
                closed = await find_closed_flow_agent_panel(page)
                return {"ready": False, "stage": "flow_agent_panel_closed" if closed is not None else "flow_control_not_ready"}
        except Exception:
            return {"ready": False, "stage": "browser_control_unavailable"}


@app.get("/session/inspect")
async def inspect(request: Request):
    """Inspect Flow controls, not page contents or account information."""
    authorize(request)
    if not chrome_running():
        record_event("chrome_not_running")
        raise HTTPException(409, "browser_not_running")
    async with lock:
        try:
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
                pages = [p for ctx in browser.contexts for p in ctx.pages
                         if not p.is_closed() and p.url.startswith("https://flow.google.com/")]
                if not pages:
                    raise HTTPException(409, "flow_page_not_active")
                page = next((p for p in pages if is_flow_project_editor(p)), pages[0])
                # Structural inspection only: never collect field values, user text or URLs.
                report = []
                issues = []
                for frame_index, frame in enumerate(page.frames[:8]):
                    try:
                        items = await frame.locator('button,a[href],[role="button"],[role="menuitem"],[role="tab"],[role="textbox"],textarea,[contenteditable="true"],input[type="file"],[role="combobox"]').evaluate_all(r"""elements => {
                          const known = /^(novo projeto|new project|criar projeto|create project|projetos|projects|meus projetos|my projects|todos os projetos|all projects|criar v[ií]deo|create (?:a )?video|gerar v[ií]deo|generate (?:a )?video|a[cç][oõ]es r[aá]pidas|quick actions|o que você quer criar[?]?|what do you want to create[?]?|adicionar imagens|add images|adicionar elementos|add elements|fazer upload|upload|configurações|settings|gerar|generate|criar|create|vídeo|video|imagem|image|plus|add|add_2|arrow_forward|send|tune|attach_file|image_add|add_photo_alternate|9:16|16:9)$/i;
                          // Material icon ligatures can be part of an accessible name. Strip only
                          // explicitly known navigation icons, never return arbitrary page text.
                          const navIcon = /^(?:\+|add|add_2|add_circle|folder|folder_open|folder_special|inventory_2|workspaces|video_library|dashboard|grid_view|collections)\s+/i;
                          const knownNavigation = /^(?:(?:novo|criar|criar novo|adicionar) projeto|new project|create (?:a |new |a new )?project|projetos|projects|meus projetos|my projects|todos os projetos|all projects)$/i;
                          const safe = s => {
                            s=(s||'').trim().replace(/\s+/g,' ');
                            if(known.test(s))return s;
                            const clean=s.replace(navIcon,'');
                            return knownNavigation.test(clean)?clean:'';
                          };
                          const navKind=el=>{
                            const link=el.closest('a[href]');
                            if(!link)return '';
                            try{
                              const u=new URL(link.getAttribute('href'),document.baseURI);
                              if(u.origin!=='https://flow.google.com')return 'external';
                              const p=u.pathname.replace(/\/$/,'');
                              if(/^\/(?:projects|project)$/.test(p))return 'project_list';
                              if(/^\/(?:projects?|project)\/(?:new|create)$/.test(p))return 'create_project';
                              if(/^\/project\//.test(p))return 'existing_project';
                              return p?'other_flow_page':'home';
                            }catch{return '';}
                          };
                          return elements.filter(el=>{
                            const r=el.getBoundingClientRect(),s=getComputedStyle(el);
                            return el.matches('input[type="file"]') || (r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none');
                          }).slice(0,70).map(el=>{
                            const r=el.getBoundingClientRect(),parent=el.parentElement;
                            const editable=el.matches('textarea,[contenteditable="true"],[role="textbox"]');
                            const file=el.matches('input[type="file"]');
                            const icon=el.querySelector('i,span.material-symbols-outlined,span.material-icons');
                            return {tag:el.tagName.toLowerCase(),role:el.getAttribute('role')||'',
                              label:safe(el.getAttribute('aria-label')),title:safe(el.getAttribute('title')),
                              placeholder:safe(el.getAttribute('placeholder')||el.getAttribute('data-placeholder')),
                              text:editable||file?'':safe(el.textContent),icon:icon?safe(icon.textContent):'',
                              navigation:navKind(el),
                              quickAction:parent&&parent.tagName.toLowerCase()==='flow-quick-action-card'?
                                safe(parent.querySelector('h2,h3,h4,[role="heading"]')?.textContent||parent.getAttribute('aria-label')):'',
                              svg:!!el.querySelector('svg'),editable,file,enabled:!el.disabled&&el.getAttribute('aria-disabled')!=='true',
                              parent:parent?parent.tagName.toLowerCase():'',
                              x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};
                          });
                        }""")
                        report.extend({"frame": frame_index, **item} for item in items)
                    except Exception as exc:
                        issues.append({"frame": frame_index, "step": "dom_scan", "category": type(exc).__name__})
                report = report[:100]
                project_open = is_flow_project_editor(page)
                prompt_target = None
                target = None
                try:
                    prompt_target, _ = await resolve_flow_control(page, "prompt")
                    target = prompt_target if project_open else (await resolve_flow_control(page, "new_project"))[0]
                except Exception as exc:
                    issues.append({"step": "legacy_locator", "category": type(exc).__name__})
                diagnostic = {"pageState": "project" if project_open else "home",
                              "promptRecognized": prompt_target is not None,
                              "controls": report, "issues": issues,
                              "frameCount": min(len(page.frames), 8)}
                print("mv_flow_inspection " + __import__("json").dumps(diagnostic, ensure_ascii=False), flush=True)
                controls = [{"key": i, "role": item["role"] or item["tag"],
                             "type": "file" if item["file"] else "",
                             "visible": item["w"] > 0 and item["h"] > 0,
                             "enabled": item["enabled"]} for i, item in enumerate(report)]
                return {"running": True, "inspectionAvailable": bool(report),
                        "automationReady": project_open and prompt_target is not None,
                        "readinessStage": "editor_ready" if target is not None and project_open else
                                          "home_ready" if target is not None else "control_not_ready",
                        "flowProjectOpen": project_open,
                        "frameCount": min(len(page.frames), 8), "controls": controls,
                        "inspection": diagnostic}
        except HTTPException:
            raise
        except Exception as exc:
            print("mv_flow_inspection_failure " + type(exc).__name__, flush=True)
            return {"running": chrome_running(), "inspectionAvailable": False, "automationReady": False,
                    "inspection": {"pageState": "unknown", "promptRecognized": False, "controls": [],
                                   "issues": [{"step": "browser_connection", "category": type(exc).__name__}]}}


# Per-process semantic locator cache. Never persist page text or coordinates.
# Revalidate on every use; discard stale locators and rescan when UI changes.
# Keep patterns anchored: a project named “New project tutorial” must never
# be mistaken for the actual creation control. Icon ligatures are part of
# accessible names on the redesigned home page.
PROJECT_CREATE_NAME = r"^\s*(?:(?:\+|add|add_2|add_circle)\s*)?(?:(?:novo|criar|criar novo|adicionar) projeto|new project|create (?:a |new |a new )?project)\s*$"
PROJECT_LIST_NAME = r"^\s*(?:(?:folder|folder_open|folder_special|inventory_2|workspaces|video_library|dashboard|grid_view|collections)\s+)?(?:meus projetos|my projects|todos os projetos|all projects|projetos|projects)\s*$"
FLOW_LOCATORS = {
    "new_project": [
        ("role", "button", PROJECT_CREATE_NAME),
        ("role", "link", PROJECT_CREATE_NAME),
    ],
    "projects_tab": [
        ("role", "tab", PROJECT_LIST_NAME),
        ("role", "link", PROJECT_LIST_NAME),
        ("role", "button", PROJECT_LIST_NAME),
        ("role", "menuitem", PROJECT_LIST_NAME),
    ],
    "navigation_menu": [
        ("role", "button", r"^\s*(?:open navigation menu|show navigation|abrir menu de navegação|menu de navegação|navigation menu)\s*$"),
    ],
    "prompt": [
        ("css", '[role="textbox"][data-placeholder], [role="textbox"][aria-label], [contenteditable="true"][data-placeholder], [contenteditable="true"][aria-label], [contenteditable="true"][placeholder]', r"o que você quer criar|what do you want to create"),
        ("css", 'textarea[placeholder], textarea[aria-label]', r"o que você quer criar|what do you want to create"),
    ],
    "upload": [
        ("css", 'input[type="file"]', None),
        ("role", "button", r"fazer upload|upload|adicionar m[ií]dia|add media|carregar m[ií]dia|load media"),
    ],
}
locator_cache = {}

async def resolve_flow_control(page, purpose):
    """Prefer cached semantic strategy; rediscover visible, unique controls if stale."""
    strategies = FLOW_LOCATORS[purpose]
    preferred = locator_cache.get(purpose)
    order = ([preferred] if preferred in strategies else []) + [s for s in strategies if s != preferred]
    for strategy in order:
        kind, selector, pattern = strategy
        found = []
        for frame in page.frames[:8]:
            if kind == "role":
                locator = frame.get_by_role(selector, name=re.compile(pattern, re.I))
            elif kind == "text":
                locator = frame.get_by_text(re.compile(pattern, re.I), exact=True)
            else:
                locator = frame.locator(selector)
            for idx in range(min(await locator.count(), 35)):
                item = locator.nth(idx)
                try:
                    # File inputs are commonly hidden; Playwright can still set files.
                    if purpose != "upload" or kind != "css":
                        if not await item.is_visible() or not await item.is_enabled():
                            continue
                    if purpose in ("new_project", "projects_tab"):
                        # A gallery entry can be titled exactly like a command.
                        # A link to a concrete project is not navigation or creation.
                        existing_project = await item.evaluate(r"""el => {
                          const link=el.closest('a[href]');
                          if(!link)return false;
                          const url=new URL(link.getAttribute('href'),document.baseURI);
                          return url.origin === 'https://flow.google.com' &&
                            /^\/project\/(?!new(?:\/|$)|create(?:\/|$))[^/]+/.test(url.pathname);
                        }""")
                        if existing_project:
                            continue
                    if purpose == "prompt":
                        if not await item.is_editable():
                            continue
                        label = await item.evaluate("""el => [el.getAttribute('aria-label'), el.getAttribute('data-placeholder'), el.getAttribute('placeholder')].filter(Boolean).join(' ')""")
                        if not re.search(pattern, label or "", re.I):
                            continue
                    found.append(item)
                except Exception:
                    continue
        if len(found) == 1:
            locator_cache[purpose] = strategy
            return found[0], kind
    locator_cache.pop(purpose, None)
    return None, None


def is_flow_project_editor(page):
    u = urlsplit(page.url)
    parts = u.path.strip("/").split("/")
    return (u.scheme == "https" and u.hostname == "flow.google.com" and
            len(parts) >= 2 and parts[0] == "project" and
            parts[1] not in ("new", "create", "projects"))



# Observed Flow alternate layout: the user can close its agent sidebar and
# the preference persists into new projects and browser restarts. The floating
# "Descreva seu objetivo" editor is NOT interchangeable with the trained panel.
# Restore the panel using its explicit UI toggle before touching the prompt.
FLOATING_GOAL_NAME = re.compile(r"^(?:Descreva seu objetivo|Describe your goal)[?.]?$", re.I)
OPEN_AGENT_PANEL_NAME = re.compile(r"^(?:Usar o painel lateral|Use (?:the )?side panel)$", re.I)

async def find_closed_flow_agent_panel(page):
    """Read only. Require one real floating agent editor and its own toggle."""
    if not is_flow_project_editor(page) or "/edit/" in urlsplit(page.url).path:
        return None
    matches = []
    for frame in page.frames[:8]:
        try:
            cards = frame.locator("flow-creative-agent-prompt-box")
            for idx in range(min(await cards.count(), 12)):
                card = cards.nth(idx)
                if not await card.is_visible():
                    continue
                fields = card.locator('[role="textbox"][contenteditable="true"][aria-label]')
                editable = []
                for i in range(min(await fields.count(), 12)):
                    field = fields.nth(i)
                    if (await field.is_visible() and await field.is_editable()
                            and FLOATING_GOAL_NAME.fullmatch(await field.get_attribute("aria-label") or "")):
                        editable.append(field)
                if len(editable) != 1:
                    continue
                controls = card.locator('flow-agent-response-header button[aria-label]')
                for i in range(min(await controls.count(), 12)):
                    control = controls.nth(i)
                    if (await control.is_visible() and await control.is_enabled()
                            and OPEN_AGENT_PANEL_NAME.fullmatch(await control.get_attribute("aria-label") or "")
                            and "right_panel_open" in (await control.inner_text()).split()):
                        matches.append(control)
        except Exception:
            continue
    return matches[0] if len(matches) == 1 else None


async def sidebar_toggle_still_verified(control):
    """Revalidate the same pinned element, not a replacement at its index."""
    try:
        if not await control.is_visible() or not await control.is_enabled():
            return False
        label = await control.get_attribute("aria-label")
        return bool(OPEN_AGENT_PANEL_NAME.fullmatch(label or "") and
            "right_panel_open" in (await control.inner_text()).split() and
            await control.evaluate("""e => {
              if(!e.isConnected || !e.closest('flow-agent-response-header')) return false;
              const card=e.closest('flow-creative-agent-prompt-box');
              if(!card)return false;
              const fields=[...card.querySelectorAll('[role="textbox"][contenteditable="true"][aria-label]')]
                .filter(f=>{const r=f.getBoundingClientRect(),s=getComputedStyle(f);
                  return f.isContentEditable&&r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&
                    /^(?:Descreva seu objetivo|Describe your goal)[?.]?$/i.test(f.getAttribute('aria-label')||'')});
              return fields.length===1;
            }"""))
    except Exception:
        return False


async def ensure_flow_composer(page, *, timeout_seconds=18):
    """Bounded project hydration + one authorized sidebar visibility repair.

    Called only by explicit Start/stage under the existing Products lock.
    Never fills a field, opens a second project, changes account or generates.
    The read-only /session/ready probe never calls this mutating helper.
    """
    deadline = time.monotonic() + timeout_seconds
    attempted = False
    while time.monotonic() < deadline:
        if not is_flow_project_editor(page) or "/edit/" in urlsplit(page.url).path:
            return None, "flow_project_not_active"
        prompt, _ = await resolve_flow_control(page, "prompt")
        if prompt is not None:
            if not attempted or await prompt.evaluate("e=>!!e.closest('flow-agent-panel')"):
                if attempted:
                    record_event("flow_agent_sidebar_opened")
                return prompt, "flow_control_ready"
        if not attempted:
            toggle = await find_closed_flow_agent_panel(page)
            if toggle is not None:
                try:
                    control = await toggle.element_handle(timeout=1500)
                    if control is None or not await sidebar_toggle_still_verified(control):
                        await asyncio.sleep(0.25)
                        continue
                    await control.click(trial=True, timeout=1800)
                    if not await sidebar_toggle_still_verified(control):
                        await asyncio.sleep(0.25)
                        continue
                    attempted = True  # Never replay a possibly dispatched toggle.
                    record_event("flow_agent_sidebar_click_attempted")
                    await control.click(timeout=2500)
                    record_event("flow_agent_sidebar_click_dispatched")
                except Exception:
                    # An uncertain actual click may already have opened it.
                    # Observe until the bounded deadline; do not toggle again.
                    pass
        await asyncio.sleep(0.35)
    if attempted:
        record_event("flow_agent_sidebar_unverified")
        return None, "flow_agent_panel_unverified"
    closed = await find_closed_flow_agent_panel(page)
    return None, "flow_agent_panel_closed" if closed is not None else "flow_control_not_ready"

async def resolve_project_navigation(page):
    """Follow only visible, explicit Flow navigation links; never invent a URL."""
    # The home layout contains unnamed anchors. Inspect their real destinations
    # instead of assuming that a button called New project must exist.
    candidates = {"create_project": [], "project_list": []}
    for frame in page.frames[:8]:
        links = frame.locator("a[href]")
        for i in range(min(await links.count(), 100)):
            item = links.nth(i)
            try:
                kind = await item.evaluate(r"""el => {
                  const u = new URL(el.getAttribute('href'), document.baseURI);
                  if (u.origin !== 'https://flow.google.com') return '';
                  const p = u.pathname.replace(/\/$/, '');
                  if (/^\/projects?\/(new|create)$/.test(p)) return 'create_project';
                  if (/^\/projects?$/.test(p)) return 'project_list';
                  return '';
                }""")
                if kind in candidates and await item.is_visible() and await item.is_enabled():
                    candidates[kind].append(item)
            except Exception:
                continue
    for kind in ("create_project", "project_list"):
        if len(candidates[kind]) == 1:
            return candidates[kind][0], kind
        if len(candidates[kind]) > 1:
            return None, None
    return None, None


async def ensure_flow_project(browser, *, locate_seconds=12, navigation_seconds=25):
    """Open a real project editor via discovered navigation, without generating."""
    deadline = time.monotonic() + locate_seconds
    hard_deadline = time.monotonic() + max(locate_seconds, navigation_seconds) + 10
    list_opened = False
    project_tab_clicked = False
    tutorial_dismissed = False
    creation_clicked = False
    navigation_menu_clicked = False
    while time.monotonic() < min(deadline, hard_deadline):
        pages = [p for ctx in browser.contexts for p in ctx.pages if not p.is_closed()]
        project = next((p for p in pages if is_flow_project_editor(p)), None)
        if project is not None:
            await project.bring_to_front()
            if creation_clicked:
                record_event("flow_project_opened")
            return project
        flow_pages = [p for p in pages if p.url.startswith("https://flow.google.com/")]
        # Prefer an explicitly opened project list (including a new tab).
        home = next((p for p in flow_pages if urlsplit(p.url).path.rstrip("/") in ("/projects", "/project")), None)
        if home is None:
            home = flow_pages[0] if flow_pages else None
        if home is not None and not creation_clicked:
            # The redesigned homepage opens Quick Flows by default. The
            # observed Projects tab leads to the project's own creation UI.
            # Never confuse the Quick Flow project-choice chip with a create action.
            if not tutorial_dismissed:
                welcome = home.get_by_text(re.compile(
                    r"welcome to the new flow homepage|boas-vindas à nova página inicial do flow", re.I))
                skips = home.get_by_role("button", name=re.compile(r"^\s*(skip|pular)\s*$", re.I))
                if await welcome.count() and await skips.count() == 1 and await skips.is_visible() and await skips.is_enabled():
                    try:
                        await skips.click(trial=True, timeout=1000)
                        await skips.click(timeout=2500)
                        tutorial_dismissed = True
                        deadline = time.monotonic() + locate_seconds
                        continue
                    except Exception:
                        pass
            tabs, _ = await resolve_flow_control(home, "projects_tab")
            if tabs is not None and not project_tab_clicked:
                selected = await tabs.get_attribute("aria-selected")
                if selected != "true":
                    await tabs.click(trial=True, timeout=3000)
                    await tabs.click(timeout=4000)
                    project_tab_clicked = True
                    record_event("flow_project_list_opened")
                    deadline = time.monotonic() + navigation_seconds
                    continue
                project_tab_clicked = True
            candidate, _ = await resolve_flow_control(home, "new_project")
            if candidate is not None and await candidate.evaluate(
                    "el => !!el.closest('flow-prompt-box-chip')"):
                candidate = None
            kind = "create_project" if candidate is not None else None
            if candidate is None:
                candidate, kind = await resolve_project_navigation(home)
            if candidate is not None and (kind == "create_project" or not list_opened):
                await candidate.click(trial=True, timeout=3000)
                if kind == "create_project":
                    creation_clicked = True
                    await show_red_click(home, candidate, "click_new_project")
                else:
                    list_opened = True
                await candidate.click(timeout=4000)
                if kind == "project_list":
                    record_event("flow_project_list_opened")
                # Wait for SPA navigation or another tab, without repeat clicks.
                deadline = time.monotonic() + navigation_seconds
            elif not navigation_menu_clicked and not project_tab_clicked and not list_opened:
                menu, _ = await resolve_flow_control(home, "navigation_menu")
                if menu is not None:
                    await menu.click(trial=True, timeout=2000)
                    navigation_menu_clicked = True
                    await menu.click(timeout=3000)
                    record_event("flow_navigation_menu_opened")
                    deadline = time.monotonic() + locate_seconds
        await asyncio.sleep(0.4)
    if not creation_clicked:
        print("mv_flow_editor_navigation_unresolved", flush=True)
    raise RuntimeError("flow_project_not_active")


# Manual teaching mode: metadata only, bounded in memory, no page text or inputs.
LEARNING_DIR = Path.home() / "Imagens-Treinamento"
learning_state = {"active": False, "events": []}

def clear_learning_images():
    if LEARNING_DIR.exists():
        for file in LEARNING_DIR.iterdir():
            if file.is_file() and re.fullmatch(r"imagem-[1-3]\\.(png|jpg|webp)", file.name):
                file.unlink()

LEARNING_SCRIPT = r"""(() => {
  if (window.__mvLearningCleanup) return;
  const events = window.__mvLearningEvents = [];
  const MAX = 160;
  const emit = item => {
    events.push({...item, timeMs: Math.round(performance.now())});
    if (events.length > MAX) events.shift();
  };
  const sensitive = el => !!el.closest('input,textarea,[contenteditable],form,[type="password"]');
  const safe = el => {
    if (!(el instanceof Element) || sensitive(el)) return null;
    const target = el.closest('button,[role="button"],[role="checkbox"],[aria-selected],[aria-pressed],[data-state],img,li') || el;
    const state = {};
    for (const key of ['aria-selected','aria-pressed','aria-checked','aria-expanded','data-state']) {
      const v = target.getAttribute(key);
      if (v !== null && /^(true|false|open|closed|checked|unchecked|on|off|active|inactive)$/.test(v)) state[key] = v;
    }
    return {role:(target.getAttribute('role') || target.tagName.toLowerCase()).slice(0,24),
      state, disabled:target.matches(':disabled,[aria-disabled="true"]'),
      visible:!!target.getClientRects().length};
  };
  const snapshot = () => {
    const scope = document.querySelector('[role="dialog"]') || document;
    const nodes = [...scope.querySelectorAll('[aria-selected],[aria-pressed],[aria-checked],[data-state],[aria-expanded]')]
      .filter(el => !sensitive(el) && el.getClientRects().length).slice(0,120);
    const count = (key,val) => nodes.filter(el=>el.getAttribute(key)===val).length;
    return {selectedTrue:count('aria-selected','true'),selectedFalse:count('aria-selected','false'),
      pressedTrue:count('aria-pressed','true'),pressedFalse:count('aria-pressed','false'),
      checkedTrue:count('aria-checked','true'),expandedTrue:count('aria-expanded','true'),
      dialogs:document.querySelectorAll('[role="dialog"]').length,
      disabledButtons:[...scope.querySelectorAll('button:disabled,[role="button"][aria-disabled="true"]')].length,
      visibleImages:[...scope.querySelectorAll('img')].filter(el=>el.getClientRects().length).length};
  };
  let active = null, timer = null, last = snapshot(), pending = [];
  const flush = () => {
    if (!active) return;
    const after = snapshot();
    const delta = {};
    for (const k of Object.keys(after)) if (after[k] !== active.before[k]) delta[k] = {before:active.before[k],after:after[k]};
    const observed = Object.keys(delta).length>0 || pending.length>0;
    emit({kind:'browser-response',target:active.target,elapsedMs:Math.round(performance.now()-active.at),
      changes:pending.splice(0,24),delta,observed});
    last=after;
  };
  const click = e => {
    const target=safe(e.target);
    if (!target) return;
    if (timer) clearTimeout(timer);
    if (active) flush();
    // Coordinates and element role only; no texts, values, URLs or credentials.
    const pointer={...target,
      x:Math.round(e.clientX),y:Math.round(e.clientY),
      viewportWidth:Math.round(innerWidth),viewportHeight:Math.round(innerHeight)};
    active={target:pointer,before:snapshot(),at:performance.now()};
    pending=[];
    timer=setTimeout(()=>{flush();active=null;},1200);
  };
  const observer = new MutationObserver(changes => {
    if (!active) return;
    for (const m of changes) {
      if (pending.length>=24) break;
      if (!(m.target instanceof Element) || sensitive(m.target)) continue;
      if (m.type==='attributes' && m.attributeName==='class') continue;
      const element=safe(m.target);
      if (!element) continue;
      pending.push({type:m.type,attribute:m.attributeName || 'structure',
        role:element.role,state:element.state,disabled:element.disabled});
    }
  });
  document.addEventListener('click',click,true);
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,
    attributeFilter:['aria-selected','aria-pressed','aria-checked','aria-expanded','data-state','disabled']});
  window.__mvLearningCleanup=()=>{
    if(timer) clearTimeout(timer);
    if(active) flush();
    document.removeEventListener('click',click,true);
    observer.disconnect();
    delete window.__mvLearningCleanup;
  };
})()"""
async def learning_browser_page(pw):
    browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
    await restore_native_download_behavior(browser, stage="learning_start")
    pages = [p for ctx in browser.contexts for p in ctx.pages
             if not p.is_closed() and p.url.startswith("https://flow.google.com/")]
    if not pages:
        raise HTTPException(409, "flow_page_not_active")
    return pages[0]

@app.post("/session/learning/start")
async def learning_start(request: Request):
    authorize(request)
    if not chrome_running():
        raise HTTPException(409, "browser_not_running")
    raw = await request.body()
    if len(raw) > 3_800_000:
        raise HTTPException(413, "payload_too_large")
    try:
        import json
        payload = json.loads(raw or b"{}")
        supplied = payload.get("images", [])
        if not isinstance(supplied, list) or len(supplied) > 3 or (supplied and payload.get("imageRightsConfirmed") is not True):
            raise ValueError("invalid_images")
        prepared = []
        for idx, item in enumerate(supplied):
            mime, encoded = item.get("mime"), item.get("data")
            extensions = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}
            if mime not in extensions or not isinstance(encoded, str):
                raise ValueError("invalid_image")
            data = base64.b64decode(encoded, validate=True)
            valid = (mime == "image/png" and data.startswith(bytes.fromhex("89504e470d0a1a0a"))) or (mime == "image/jpeg" and data.startswith(bytes.fromhex("ffd8ff"))) or (mime == "image/webp" and data.startswith(b"RIFF") and data[8:12] == b"WEBP")
            if not valid:
                raise ValueError("invalid_image")
            prepared.append((f"imagem-{idx+1}.{extensions[mime]}", data))
        if sum(len(data) for _, data in prepared) > 2_500_000:
            raise ValueError("images_too_large")
    except (ValueError, TypeError, AttributeError, KeyError):
        raise HTTPException(400, "invalid_draft")
    async with lock:
        async with async_playwright() as pw:
            page = await learning_browser_page(pw)
            clear_learning_images()
            LEARNING_DIR.mkdir(parents=True, exist_ok=True)
            for filename, data in prepared:
                (LEARNING_DIR / filename).write_bytes(data)
            learning_state["events"] = []
            learning_state["active"] = True
            for frame in page.frames[:8]:
                try:
                    await frame.evaluate("if(window.__mvLearningCleanup) window.__mvLearningCleanup(); delete window.__mvLearningEvents")
                    await frame.evaluate(LEARNING_SCRIPT)
                except Exception:
                    continue
    return {"active": True, "recorded": 0, "imageDirectory": str(LEARNING_DIR), "imagesAvailable": len(prepared)}

@app.get("/session/learning/status")
async def learning_status(request: Request):
    authorize(request)
    return {"active": learning_state["active"], "recorded": len(learning_state["events"])}

@app.post("/session/learning/stop")
async def learning_stop(request: Request):
    authorize(request)
    async with lock:
        if learning_state["active"] and chrome_running():
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
                pages = [p for ctx in browser.contexts for p in ctx.pages
                         if not p.is_closed() and p.url.startswith("https://flow.google.com/")]
                for frame in [f for page in pages for f in page.frames[:8]][:24]:
                    try:
                        events = await frame.evaluate("""() => {
                          if(window.__mvLearningCleanup) window.__mvLearningCleanup();
                          const events = window.__mvLearningEvents || [];
                          delete window.__mvLearningEvents;
                          return events;
                        }""")
                        for event in events[:200]:
                            if len(learning_state["events"]) >= 200:
                                break
                            element = event.get("element") or {}
                            state = element.get("state") or {}
                            delta = event.get("delta") if isinstance(event.get("delta"), dict) else {}
                            changes = event.get("changes") if isinstance(event.get("changes"), list) else []
                            learning_state["events"].append({
                                "kind": "browser-response",
                                "target": {
                                    "role": str((event.get("target") or {}).get("role", ""))[:24],
                                    "x": min(max((event.get("target") or {}).get("x", 0), 0), 10000) if isinstance((event.get("target") or {}).get("x"), int) else None,
                                    "y": min(max((event.get("target") or {}).get("y", 0), 0), 10000) if isinstance((event.get("target") or {}).get("y"), int) else None,
                                    "viewportWidth": min(max((event.get("target") or {}).get("viewportWidth", 0), 0), 10000) if isinstance((event.get("target") or {}).get("viewportWidth"), int) else None,
                                    "viewportHeight": min(max((event.get("target") or {}).get("viewportHeight", 0), 0), 10000) if isinstance((event.get("target") or {}).get("viewportHeight"), int) else None,
                                    "state": {k: v for k, v in ((event.get("target") or {}).get("state") or {}).items()
                                              if k in ("aria-selected", "aria-pressed", "aria-checked", "aria-expanded", "data-state")
                                              and v in ("true", "false", "open", "closed", "checked", "unchecked", "on", "off", "active", "inactive")},
                                },
                                "elapsedMs": min(max(event.get("elapsedMs", 0), 0), 30000) if isinstance(event.get("elapsedMs"), int) else None,
                                "timeMs": event.get("timeMs") if isinstance(event.get("timeMs"), int) else None,
                                "observed": event.get("observed") is True,
                                "delta": {k: {"before": v.get("before"), "after": v.get("after")}
                                          for k, v in delta.items() if k in
                                          ("selectedTrue", "selectedFalse", "pressedTrue", "pressedFalse",
                                           "checkedTrue", "expandedTrue", "dialogs", "disabledButtons", "visibleImages")
                                          and isinstance(v, dict)},
                                "changes": [
                                    {"type": str(c.get("type", ""))[:12],
                                     "attribute": str(c.get("attribute", ""))[:24],
                                     "role": str(c.get("role", ""))[:24],
                                     "state": {k: v for k, v in (c.get("state") or {}).items()
                                               if k in ("aria-selected", "aria-pressed", "aria-checked", "aria-expanded", "data-state")
                                               and v in ("true", "false", "open", "closed", "checked", "unchecked", "on", "off", "active", "inactive")},
                                     "disabled": c.get("disabled") is True}
                                    for c in changes[:24] if isinstance(c, dict)
                                ],
                            })
                    except Exception:
                        continue
        # Log only click geometry/roles and event counts for user debugging.
        manual_clicks = [
            {"role": e.get("target", {}).get("role"),
             "x": e.get("target", {}).get("x"),
             "y": e.get("target", {}).get("y")}
            for e in learning_state["events"]
            if e.get("kind") == "browser-response"
        ]
        print("mv_manual_click_diagnostic " + __import__("json").dumps({
            "eventCount": len(learning_state["events"]),
            "clicks": manual_clicks[:25]
        }), flush=True)
        learning_state["active"] = False
        clear_learning_images()
    return {"active": False, "recorded": len(learning_state["events"]),
            "events": learning_state["events"][-200:]}


@app.get("/session/diagnose")
async def diagnose_flow(request: Request):
    """Read-only inspection of Flow controls; never return text, URLs or credentials."""
    authorize(request)
    if not chrome_running():
        raise HTTPException(409, "browser_not_running")
    async with lock:
        try:
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
                pages = [p for ctx in browser.contexts for p in ctx.pages if not p.is_closed()]
                page = next((p for p in pages if p.url.startswith("https://flow.google.com/")), None)
                if page is None:
                    return {"status": "flow_not_open", "projectOpen": False, "promptCandidates": 0, "fileInputs": 0, "uploadControls": 0}
                prompts = 0
                inputs = 0
                upload_controls = 0
                for frame in page.frames[:8]:
                    try:
                        prompts += await frame.locator('[role="textbox"][data-placeholder], [role="textbox"][aria-label], [contenteditable="true"][data-placeholder], [contenteditable="true"][aria-label], [contenteditable="true"][placeholder]').count()
                        inputs += await frame.locator('input[type="file"]').count()
                        upload_controls += await frame.get_by_role("button", name=re.compile("upload|add image|reference|enviar|imagem|adicionar", re.I)).count()
                    except Exception:
                        continue
                return {"status": "inspected", "projectOpen": page.url.startswith("https://flow.google.com/project/"),
                        "promptCandidates": min(prompts, 100), "fileInputs": min(inputs, 100),
                        "uploadControls": min(upload_controls, 100), "generationStarted": False}
        except Exception:
            raise HTTPException(409, "flow_interaction_failed") from None

async def show_red_click(page, locator, code, position=None):
    """Show a temporary red click target in the private browser viewer."""
    record_event(code)
    try:
        # Overlay is fixed in the element's frame, with pointer-events disabled.
        await locator.evaluate("""(el, position) => {
            const rect=el.getBoundingClientRect();
            const x=rect.left+(position ? position.x : rect.width/2);
            const y=rect.top+(position ? position.y : rect.height/2);
            const dot=document.createElement('div');
            dot.setAttribute('data-mv-click-indicator','true');
            dot.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;'+
                'left:'+x+'px;top:'+y+'px;transform:translate(-50%,-50%);'+
                'width:42px;height:42px;border:4px solid #ff0000;border-radius:50%;'+
                'background:rgba(255,0,0,.22);box-shadow:0 0 0 5px rgba(255,0,0,.15)';
            const cross=document.createElement('div');
            cross.style.cssText='position:absolute;left:50%;top:50%;width:12px;height:12px;'+
                'transform:translate(-50%,-50%);background:#ff0000;border-radius:50%';
            dot.appendChild(cross);
            document.documentElement.appendChild(dot);
            setTimeout(()=>dot.remove(),2500);
        }""", position, timeout=1500)
        await page.wait_for_timeout(120)
    except Exception:
        pass  # The click must still work if Flow rejects the visual overlay.


async def click_add_elements_once(page, control):
    """Allow the trained control to settle; never repeat an actual click."""
    phase = "actionability"
    try:
        await control.click(trial=True, timeout=8000)
        phase = "click"
        await show_red_click(page, control, "click_add_elements")
        await control.click(timeout=8000)
        print("mv_add_elements_click_confirmed", flush=True)
    except Exception as exc:
        print("mv_add_elements_failure " + __import__("json").dumps({
            "phase": phase, "errorType": type(exc).__name__
        }), flush=True)
        raise RuntimeError("flow_add_elements_not_found") from exc


async def flow_upload_references(page, images, prompt_control):
    """Adapt the proven Flow library workflow to the private local Chromium CDP."""
    async def click_upload():
        for frame in page.frames[:8]:
            for locator in (
                frame.get_by_text(re.compile(
                    r"^\s*(?:Fazer upload|Carregar m[ií]dia|Adicionar m[ií]dia|Upload(?: media)?|Load media|Add media)\s*(?:\.\.\.|…)?\s*$",
                    re.I)),
                frame.get_by_role("button", name=re.compile(
                    r"fazer upload|upload|carregar m[ií]dia|load media|adicionar m[ií]dia|add media", re.I)),
                frame.get_by_role("menuitem", name=re.compile(
                    r"fazer upload|upload|carregar m[ií]dia|load media|adicionar m[ií]dia|add media", re.I)),
            ):
                for index in range(min(await locator.count(), 12)):
                    control = locator.nth(index)
                    if not await control.is_visible():
                        continue
                    try:
                        async with page.expect_file_chooser(timeout=3500) as event:
                            await show_red_click(page, control, "click_upload")
                            await control.click(timeout=3500)
                        await (await event.value).set_files(images, timeout=12000)
                        return True
                    except Exception:
                        for subframe in page.frames[:8]:
                            inputs = subframe.locator('input[type="file"]')
                            if await inputs.count() == 1:
                                await inputs.set_input_files(images, timeout=12000)
                                return True
        return False

    # Flow exposes "Fazer upload" only after opening "Adicionar elementos"
    # next to the composer. Resolve by accessible name, tooltip/title and
    # spatial proximity to the prompt; never click an unrelated Add control.
    async def open_add_elements():
        # Read one DOM snapshot per frame to avoid duplicate role/CSS locators.
        # Prioritize the Add elements button in the prompt's own composer.
        prompt_handle = await prompt_control.element_handle()
        candidates = []
        # Nov 2026 Flow: compact '+' tooltip is "Add ingredients", not
        # "Add elements". Query accessible buttons by the real name FIRST,
        # without a 120-button scan limit. Keep the original selectors below.
        add_name = re.compile(
            r"add ingredients|adicionar ingredientes|adicionar elementos|add elements",
            re.I,
        )
        prompt_frame = await prompt_handle.owner_frame()
        if prompt_frame is not None:
            named = prompt_frame.get_by_role("button", name=add_name)
            for index in range(min(await named.count(), 20)):
                button = named.nth(index)
                if not await button.is_visible() or not await button.is_enabled():
                    continue
                try:
                    nearby = await button.evaluate("""(el,prompt) => {
                        if (!prompt) return false;
                        const p=prompt.getBoundingClientRect(), b=el.getBoundingClientRect();
                        const x=(b.left+b.right)/2, y=(b.top+b.bottom)/2;
                        return b.width>0 && b.height>0 && b.width<=75 && b.height<=75 &&
                          x>=p.left-90 && x<=p.right+45 &&
                          y>=p.top-30 && y<=p.bottom+130;
                    }""", prompt_handle, timeout=1200)
                    if nearby:
                        candidates.append((0, button))
                except Exception:
                    continue
            if candidates:
                record_event("add_ingredients_named_resolved")
        for frame in page.frames[:8]:
            if candidates:
                break
            try:
                controls = frame.locator('button,[role="button"]')
                for index in range(min(await controls.count(), 120)):
                    button = controls.nth(index)
                    if not await button.is_visible() or not await button.is_enabled():
                        continue
                    labels = await button.evaluate("""el => [
                        el.getAttribute('aria-label'),el.getAttribute('title'),
                        el.getAttribute('data-tooltip'),el.textContent
                    ].filter(Boolean).join(' ')""", timeout=1000)
                    if not add_name.search(labels or ""):
                        continue
                    # In same frame, score by distance to the prompt.
                    try:
                        distance = await button.evaluate("""(el,prompt) => {
                            const a=el.getBoundingClientRect(),b=prompt.getBoundingClientRect();
                            return Math.hypot((a.left+a.right-b.left-b.right)/2,
                                              (a.top+a.bottom-b.top-b.bottom)/2);
                        }""", prompt_handle, timeout=1000)
                    except Exception:
                        distance = 100000
                    candidates.append((distance, button))
            except Exception:
                continue
        if not candidates:
            # Flow now shows a compact '+' below the input. Some builds paint
            # that '+' using a CSS icon or font instead of an SVG or text node.
            # Restrict fallback to the prompt's own COMPOSER container and
            # require exactly one enabled, compact control in its lower-left.
            try:
                frame = await prompt_handle.owner_frame()
                if frame is not None:
                    probe = await prompt_handle.evaluate("""prompt => {
                        const p = prompt.getBoundingClientRect();
                        const visible = el => {
                            const b = el.getBoundingClientRect(), css = getComputedStyle(el);
                            return b.width >= 15 && b.height >= 15 &&
                                b.width <= 60 && b.height <= 60 &&
                                css.visibility !== 'hidden' && css.display !== 'none' &&
                                css.pointerEvents !== 'none' &&
                                !el.disabled && el.getAttribute('aria-disabled') !== 'true';
                        };
                        const nodes = Array.from(document.querySelectorAll('button,[role="button"]'));
                        const ancestors = [];
                        for (let parent = prompt.parentElement; parent && ancestors.length < 10;
                            parent = parent.parentElement) {
                            const b = parent.getBoundingClientRect();
                            if (b.width >= 170 && b.width <= 650 &&
                                b.height >= 65 && b.height <= 600) ancestors.push(parent);
                        }
                        // Check small composer panels before outer page controls.
                        for (const panel of ancestors) {
                            const matches = nodes.flatMap((el, index) => {
                                if (!panel.contains(el) || !visible(el)) return [];
                                const b = el.getBoundingClientRect();
                                const x = (b.left + b.right) / 2;
                                const y = (b.top + b.bottom) / 2;
                                if (x < p.left - 45 || x > p.left + 100 ||
                                    y < p.bottom - 28 || y > p.bottom + 125) return [];
                                const label = [el.getAttribute('aria-label'),
                                    el.getAttribute('title'), el.getAttribute('data-tooltip'),
                                    el.textContent].filter(Boolean).join(' ').trim().toLowerCase();
                                // Exclude known unrelated controls; the intended
                                // compact '+' may have NO label or SVG at all.
                                if (/close|fechar|delete|excluir|send|enviar|submit|gerar|generate|arrow|seta|remove/i.test(label)) return [];
                                return [{index, distance: Math.hypot(x-p.left, y-p.bottom)}];
                            });
                            if (matches.length) return {matches, panelCount: ancestors.length};
                        }
                        return {matches: [], panelCount: ancestors.length};
                    }""", timeout=2500)
                    matches = probe.get("matches", [])
                    record_event("add_elements_compact_candidates_" + str(min(len(matches), 9)))
                    if len(matches) == 1:
                        button = frame.locator('button,[role="button"]').nth(matches[0]["index"])
                        candidates.append((matches[0]["distance"], button))
                        record_event("add_elements_icon_resolved")
                    elif len(matches) > 1:
                        record_event("add_elements_icon_ambiguous")
                        raise RuntimeError("flow_add_elements_ambiguous")
            except RuntimeError:
                raise
            except Exception:
                record_event("add_elements_icon_inspection_failed")
        if not candidates:
            # Read actual Flow screenshot pixels, not a fixed X/Y target.
            # Only probe the lower-left 90x35px of the prompt's own panel,
            # then map any detected '+' back to a unique DOM button.
            try:
                frame = await prompt_handle.owner_frame()
                if frame == page.main_frame:
                    bounds = await prompt_handle.evaluate("""prompt => {
                        let panel = prompt.parentElement;
                        while (panel) {
                            const b = panel.getBoundingClientRect();
                            if (b.width >= 170 && b.width <= 650 &&
                                b.height >= 65 && b.height <= 350 &&
                                b.bottom <= innerHeight &&
                                b.left >= 0) {
                                return {left:b.left, bottom:b.bottom};
                            }
                            panel = panel.parentElement;
                        }
                        return null;
                    }""", timeout=2500)
                    if bounds:
                        from visual_plus import find_plus_centers
                        screenshot = await page.screenshot(full_page=False, scale="css")
                        left = bounds["left"]
                        bottom = bounds["bottom"]
                        region = (left + 7, bottom - 39,
                                  left + 100, bottom - 3)
                        centers = find_plus_centers(screenshot, region)
                        record_event("add_elements_visual_candidates_" + str(min(len(centers), 9)))
                        verified = []
                        for x, y in centers:
                            target = await prompt_handle.evaluate("""(prompt, pos) => {
                                const node = document.elementFromPoint(pos.x, pos.y);
                                const button = node && node.closest('button,[role="button"]');
                                if (!button || button.disabled ||
                                    button.getAttribute('aria-disabled') === 'true')
                                    return null;
                                const r = button.getBoundingClientRect();
                                if (r.width > 65 || r.height > 65) return null;
                                let panel = prompt.parentElement, local = false;
                                for (let i=0; panel && i<10; i++, panel=panel.parentElement) {
                                    const b = panel.getBoundingClientRect();
                                    if (b.width>=170 && b.width<=650 &&
                                        b.height>=65 && b.height<=350 &&
                                        panel.contains(button)) { local=true; break; }
                                }
                                if (!local) return null;
                                const label = [button.getAttribute('aria-label'),
                                    button.getAttribute('title'), button.textContent]
                                    .filter(Boolean).join(' ').trim().toLowerCase();
                                if (/send|enviar|submit|gerar|generate|close|fechar|delete|excluir/.test(label))
                                    return null;
                                const nodes = Array.from(document.querySelectorAll('button,[role="button"]'));
                                const index = nodes.indexOf(button);
                                return index < 0 ? null : index;
                            }""", {"x": x, "y": y}, timeout=2500)
                            if isinstance(target, int) and target not in verified:
                                verified.append(target)
                        record_event("add_elements_visual_verified_" + str(min(len(verified), 9)))
                        if len(verified) == 1:
                            button = frame.locator('button,[role="button"]').nth(verified[0])
                            candidates.append((0, button))
                            record_event("add_elements_visual_resolved")
                        elif len(verified) > 1:
                            raise RuntimeError("flow_add_elements_ambiguous")
            except RuntimeError:
                raise
            except Exception:
                record_event("add_elements_visual_probe_failed")
        if not candidates:
            record_event("add_elements_not_found")
            return False
        candidates.sort(key=lambda item: item[0])
        if len(candidates)>1 and candidates[1][0]-candidates[0][0]<40:
            raise RuntimeError("flow_add_elements_ambiguous")
        await click_add_elements_once(page, candidates[0][1])
        return True

    # Open the composer menu first, as observed in the live Flow interface.
    if not await open_add_elements():
        raise RuntimeError("flow_add_elements_not_found")
    # Flow renders the add-elements popup asynchronously. The preceding click
    # can succeed while the nested "Fazer upload" action is still hydrating.
    # Wait for the existing, approved upload control; do NOT alter the image
    # 1/2/3 selection modules or any later settings/generation logic.
    upload_found = False
    upload_deadline = time.monotonic() + 8
    while time.monotonic() < upload_deadline:
        try:
            if await click_upload():
                upload_found = True
                break
        except Exception as exc:
            print("mv_upload_control_failure " + __import__("json").dumps({
                "errorType": type(exc).__name__
            }), flush=True)
            raise RuntimeError("flow_upload_action_not_found") from exc
        await page.wait_for_timeout(400)
    if not upload_found:
        record_event("upload_not_found")
        raise RuntimeError("flow_upload_action_not_found")

    # A file chooser accepting N files does NOT mean Flow finished uploading N.
    # Wait for each expected image in the asset library before selecting anything.
    names = [item["name"] for item in images]
    deadline = time.monotonic() + 75
    last_seen = set()
    stable = 0
    while time.monotonic() < deadline:
        # Rights confirmation can appear asynchronously, once per image.
        for frame in page.frames[:8]:
            try:
                agree = frame.get_by_role("button", name=re.compile(
                    r"^\s*(?:Concordo|I agree|Agree)\s*$", re.I))
                dialog = frame.get_by_text(re.compile(
                    r"Direitos de uso desta imagem|Rights to use this image|Image usage rights|Image use rights",
                    re.I))
                if await dialog.count() and await dialog.first.is_visible():
                    if await agree.count() != 1 or not await agree.is_enabled():
                        raise RuntimeError("flow_image_rights_unresolved")
                    await show_red_click(page, agree, "click_rights")
                    await agree.click(timeout=6000)
            except RuntimeError:
                raise
            except Exception:
                continue
        seen = set()
        for frame in page.frames[:8]:
            try:
                options = frame.locator('[role="option"]')
                # Require evidence of each named image, not just a finished
                # browser file chooser or one thumbnail.
                for name in names:
                    if await options.filter(has_text=name).count() or await frame.locator(
                        '[role="option"] [title], [role="option"] [alt]').evaluate_all(
                        "(els,name)=>els.some(el=>el.getAttribute('title')===name||el.getAttribute('alt')===name)", name):
                        seen.add(name)
            except Exception:
                continue
        if seen == set(names):
            stable += 1
            if stable >= 3:
                break
        else:
            stable = 0
        last_seen = seen
        await page.wait_for_timeout(700)
    if stable < 3:
        record_event("upload_incomplete")
        raise RuntimeError("flow_upload_incomplete")

    libraries = []
    for frame in page.frames[:8]:
        control = frame.get_by_role("listbox", name=re.compile(r"^(lista de recursos|asset list|assets)$", re.I))
        for i in range(min(await control.count(), 3)):
            if await control.nth(i).is_visible():
                libraries.append(control.nth(i))
    if len(libraries) != 1:
        raise RuntimeError("flow_reference_selection_unavailable")
    library = libraries[0]
    record_event("reference_wait_started")
    await page.wait_for_timeout(10000)
    image_count = len(names)
    if image_count not in (1, 2, 3):
        raise RuntimeError("flow_reference_count_unsupported")
    record_event("reference_mode_" + str(image_count))
    async def ingredient_count():
        counts = []
        for frame in page.frames[:8]:
            counts.append(await frame.locator("flow-ingredient-chip").count())
        return sum(counts)
    baseline_chips = await ingredient_count()
    import json

    def selection_log(event, **fields):
        # Structural metadata only; do not expose names, prompts or page contents.
        print("mv_reference_diagnostic " + json.dumps(
            {"event": event, "expected": image_count, **fields},
            ensure_ascii=False), flush=True)

    async def observe(ordinal, item=None):
        try:
            opened = await library.is_visible()
        except Exception:
            opened = False
        try:
            chips = await ingredient_count() - baseline_chips
        except Exception:
            chips = -1
        selected = None
        if item is not None and opened:
            try:
                selected = await item.get_attribute("aria-selected", timeout=1000)
            except Exception:
                pass
        selection_log("observed", ordinal=ordinal, library_open=opened,
                      chips_added=chips, selected=selected)
        return opened, chips, selected

    # Only the library selection is dispatched by image count.
    # Upload, Include, settings and Generate remain in the shared controller.
    if image_count == 1:
        from flow_references.single_image import select
    elif image_count == 2:
        from flow_references.two_images import select
    else:
        from flow_references.three_images import select
    selection_result = await select(
        page, names, library, observe, selection_log, ingredient_count,
        baseline_chips, record_event, show_red_click)
    if selection_result is not None:
        return selection_result

    # Flow may render the include action only after the gallery selection settles.
    # Poll the actual enabled control instead of clicking while the UI is loading.
    include_button = None
    include_deadline = time.monotonic() + 45
    while time.monotonic() < include_deadline:
        candidates = []
        for frame in page.frames[:8]:
            controls = frame.get_by_role("button", name=re.compile(
                r"(?:incluir|adicionar|enviar|add|include|send).*?(?:comando|prompt)", re.I))
            for i in range(min(await controls.count(), 12)):
                control = controls.nth(i)
                try:
                    if not await control.is_visible() or not await control.is_enabled():
                        continue
                    label = ((await control.get_attribute("aria-label")) or
                             (await control.inner_text(timeout=1000))).strip()
                    quantity = re.search(r"\b(\d+)\s+(?:itens?|items?|arquivos?|files?)\b", label, re.I)
                    if quantity and int(quantity.group(1)) == (
                            len(names)):
                        candidates.append(control)
                    elif (len(names) in (1, 2) and re.fullmatch(
                        r"\s*(?:incluir no comando|adicionar ao comando|add to prompt|include in prompt)\s*", label, re.I)):
                        # Two-image mode only reaches this point after confirming
                        # both library options are selected.
                        candidates.append(control)
                except Exception:
                    continue
        if len(candidates) == 1:
            try:
                await candidates[0].click(trial=True, timeout=1200)
                include_button = candidates[0]
                record_event("include_button_ready")
                break
            except Exception:
                pass
        await page.wait_for_timeout(750)
    if include_button is None:
        raise RuntimeError("flow_reference_include_unavailable")
    await show_red_click(page, include_button, "click_include")
    await include_button.click(timeout=5000)
    if image_count == 2:
        for attempt in range(8):
            chips = await ingredient_count() - baseline_chips
            selection_log("two_post_include_check", attempt=attempt + 1,
                          chips_added=chips)
            if chips == 2:
                return {"imagesSubmitted": 2, "referencesIncluded": True,
                        "referencesVerified": True}
            await page.wait_for_timeout(500)
        raise RuntimeError("flow_two_reference_count_unverified")
    return {"imagesSubmitted": len(names), "referencesIncluded": True,
            "referencesVerified": False}


async def configure_flow_agent(page, prompt_control):
    """Follow the Flow sidebar: Agent settings → Always → Video defaults → 9:16 → duration if available → Back → Back.

    This deliberately does not look for the old Save dialog: the current
    Google Flow UI has nested settings pages with back arrows instead.
    """
    def locators(frame, pattern):
        return (
            frame.get_by_role("button", name=re.compile(pattern, re.I)),
            frame.get_by_role("radio", name=re.compile(pattern, re.I)),
            frame.get_by_role("option", name=re.compile(pattern, re.I)),
            frame.get_by_text(re.compile(pattern, re.I), exact=True),
        )

    async def unique_visible(frame, pattern):
        found = []
        seen = set()
        for locator in locators(frame, pattern):
            for i in range(min(await locator.count(), 24)):
                control = locator.nth(i)
                try:
                    if not await control.is_visible():
                        continue
                    handle = await control.element_handle()
                    if handle is None:
                        continue
                    # A text node inside a button resolves to the same button.
                    button = await control.evaluate_handle(
                        "el => el.closest('button,[role=button],[role=radio],[role=option],[role=tab],label') || el")
                    target = button.as_element() or handle
                    identity = await target.evaluate(
                        "el => {if(!el.dataset.mvSettingsProbe) el.dataset.mvSettingsProbe="
                        "String(Math.random()).slice(2);return el.dataset.mvSettingsProbe}")
                    if identity not in seen:
                        found.append(frame.locator('[data-mv-settings-probe="' + identity + '"]'))
                        seen.add(identity)
                except Exception:
                    continue
        return found

    async def visible_title(frame, pattern):
        items = frame.get_by_text(re.compile(pattern, re.I), exact=True)
        for i in range(min(await items.count(), 16)):
            if await items.nth(i).is_visible():
                return items.nth(i)
        return None

    async def back_from(frame, title, expected_title):
        # Choose a back button adjacent to the CURRENT settings heading,
        # never a global browser-back coordinate.
        index = await title.evaluate("""heading => {
            const h=heading.getBoundingClientRect(), buttons=[
                ...document.querySelectorAll('button,[role="button"]')];
            const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);
                return r.width>=16&&r.height>=16&&s.visibility!=='hidden'&&s.display!=='none'&&
                    !e.disabled&&e.getAttribute('aria-disabled')!=='true'};
            const options=buttons.map((el,i)=>({el,i,r:el.getBoundingClientRect()}))
                .filter(x=>visible(x.el)&&x.r.right<=h.left+45&&
                    Math.abs((x.r.top+x.r.bottom-h.top-h.bottom)/2)<48&&
                    x.r.width<=70&&x.r.height<=70);
            const score=x=>{
                const label=[x.el.getAttribute('aria-label'),x.el.getAttribute('title'),
                    x.el.textContent,x.el.querySelector('mat-icon')?.textContent]
                    .filter(Boolean).join(' ').toLowerCase();
                return /back|voltar|arrow_back|chevron_left|navigate_before/.test(label)?0:1;
            };
            options.sort((a,b)=>score(a)-score(b)||
                Math.abs(h.left-a.r.right)-Math.abs(h.left-b.r.right));
            if(!options.length) return -1;
            if(options.length>1&&score(options[0])===score(options[1])&&
                Math.abs(h.left-options[0].r.right-h.left+options[1].r.right)<14)
                return -2;
            return options[0].i;
        }""", timeout=2500)
        if index < 0:
            raise RuntimeError("flow_settings_back_ambiguous" if index == -2
                               else "flow_settings_back_not_found")
        button = frame.locator('button,[role="button"]').nth(index)
        await show_red_click(page, button, "click_settings_back")
        await button.click(timeout=4000)
        for _ in range(16):
            if await visible_title(frame, expected_title):
                record_event("settings_back_verified")
                return
            await page.wait_for_timeout(250)
        raise RuntimeError("flow_settings_back_unverified")

    # Keep the previously proven settings entry control and geometric ranking.
    buttons = []
    for frame in page.frames[:8]:
        controls = frame.get_by_role("button", name=re.compile(
            r"configurações do agente|agent settings|configurações|settings", re.I))
        for i in range(min(await controls.count(), 12)):
            control = controls.nth(i)
            if await control.is_visible() and await control.is_enabled():
                buttons.append(control)
    if not buttons:
        raise RuntimeError("flow_settings_button_not_found")
    prompt_handle = await prompt_control.element_handle()
    ranked = []
    for control in buttons:
        try:
            distance = await control.evaluate("""(el,prompt) => {
                const a=el.getBoundingClientRect(),b=prompt.getBoundingClientRect();
                return Math.hypot(a.right-b.right,a.bottom-b.bottom);
            }""", prompt_handle, timeout=1200)
            ranked.append((distance,control))
        except Exception:
            continue
    if not ranked:
        raise RuntimeError("flow_settings_button_not_found")
    ranked.sort(key=lambda x:x[0])
    if len(ranked)>1 and ranked[1][0]-ranked[0][0]<40:
        raise RuntimeError("flow_settings_button_ambiguous")
    await show_red_click(page, ranked[0][1], "click_settings")
    await ranked[0][1].click(timeout=4000)

    agent_title = r"^(?:Agent settings|Configurações do agente)$"
    video_title = r"^(?:Video defaults|Video generation defaults|Padrões de vídeo|Padrão para geração de vídeo)$"
    settings_frame = None
    for _ in range(20):
        frames = [f for f in page.frames[:8] if await visible_title(f, agent_title)]
        if len(frames) == 1:
            settings_frame = frames[0]
            break
        if len(frames)>1:
            raise RuntimeError("flow_settings_panel_ambiguous")
        await page.wait_for_timeout(300)
    if settings_frame is None:
        raise RuntimeError("flow_settings_panel_not_found")
    record_event("settings_agent_page_verified")

    # 1. Always: select exactly one radio/label in the settings frame.
    always_radio = settings_frame.get_by_role("radio", name=re.compile(
        r"^(?:Sempre|Always)\b", re.I))
    if await always_radio.count() != 1:
        # The label can be adjacent to an unnamed radio.
        found = await settings_frame.evaluate("""() => {
            const leaves=[...document.querySelectorAll('*')].filter(el=>
                el.children.length===0 && ['sempre','always'].includes(
                    (el.textContent||'').trim().toLowerCase()) &&
                el.getBoundingClientRect().width>0);
            const radios=new Set();
            for(const leaf of leaves){
                for(let row=leaf,i=0;row&&i<5;row=row.parentElement,i++){
                    const items=row.querySelectorAll('[role="radio"],input[type="radio"]');
                    if(items.length===1){radios.add(items[0]);break;}
                }
            }
            if(radios.size!==1)return radios.size;
            const el=[...radios][0];
            el.setAttribute('data-mv-always-radio','yes');
            return 1;
        }""")
        if found != 1:
            raise RuntimeError("flow_settings_always_not_found")
        always_radio = settings_frame.locator('[data-mv-always-radio="yes"]')
    if await always_radio.count()!=1 or not await always_radio.first.is_visible():
        raise RuntimeError("flow_settings_always_not_found")
    radio = always_radio.first
    async def checked():
        return await radio.evaluate("""el=>el.getAttribute('aria-checked')==='true'||
            el.checked===true||el.getAttribute('data-state')==='checked'""")
    if not await checked():
        await show_red_click(page, radio, "click_settings_always")
        await radio.click(timeout=4000)
    if not await checked():
        raise RuntimeError("flow_settings_always_unverified")
    record_event("settings_always_verified")

    # 2. Open the nested Video defaults page.
    videos = await unique_visible(settings_frame, video_title)
    if len(videos) != 1:
        raise RuntimeError("flow_video_defaults_not_found" if not videos
                           else "flow_video_defaults_ambiguous")
    await show_red_click(page, videos[0], "click_video_defaults")
    await videos[0].click(timeout=4000)
    video_heading = None
    for _ in range(16):
        video_heading = await visible_title(settings_frame, video_title)
        if video_heading:
            break
        await page.wait_for_timeout(300)
    if video_heading is None:
        raise RuntimeError("flow_video_defaults_page_not_found")
    record_event("settings_video_defaults_opened")

    # 3. Aspect ratio 9:16, scoped to the Video defaults page.
    ratio_candidates = await unique_visible(settings_frame, r"^\s*9:16\s*$")
    if len(ratio_candidates)!=1:
        raise RuntimeError("flow_settings_video_ratio_not_found" if not ratio_candidates
                           else "flow_settings_video_ratio_ambiguous")
    ratio = ratio_candidates[0]
    is_active = await ratio.evaluate("""el=>el.getAttribute('aria-checked')==='true'||
        el.getAttribute('aria-pressed')==='true'||
        el.getAttribute('data-state')==='checked'||
        el.getAttribute('data-state')==='active'||
        el.getAttribute('aria-selected')==='true'""")
    if not is_active:
        await show_red_click(page, ratio, "click_video_ratio")
        await ratio.click(timeout=4000)
    record_event("settings_video_ratio_9_16_applied")

    # Select the ten-second control in this confirmed Video defaults panel.
    # A missing control is supported in the current Agent defaults panel.
    # Ambiguous or unverified existing controls still fail closed.
    from flow_duration import duration_mode
    duration_pattern = r"^\s*10\s*(?:s|sec\.?|seg\.?|seconds?|segundos?)\s*$"
    duration_value_pattern = r"(?:^|\b)10\s*(?:s|sec\.?|seg\.?|seconds?|segundos?)\b"
    async def duration_options():
        return await unique_visible(settings_frame, duration_pattern)
    async def duration_confirmed(control):
        return await control.evaluate("""el=>{
            const selected=n=>n&&(n.checked===true||
              n.getAttribute('aria-checked')==='true'||n.getAttribute('aria-pressed')==='true'||
              n.getAttribute('aria-selected')==='true'||['checked','active','selected','on'].includes(n.getAttribute('data-state')));
            return selected(el)||selected(el.closest('[role=radio],[role=option],[role=tab]'))||
              !!el.querySelector('input:checked,[aria-checked=true],[aria-selected=true]');
        }""")
    duration_menu = None
    current_text = ""
    menu_pattern = r"^\s*(?:(?:video )?duration|dura[cç][aã]o(?: do v[ií]deo)?)(?:\s*[:–-]?\s*\d+\s*(?:s|sec|seg|seconds?|segundos?))?\s*$"
    menus = []
    for _ in range(5):
        duration = await duration_options()
        menus = [] if duration else await unique_visible(settings_frame, menu_pattern)
        if duration or menus:
            break
        await page.wait_for_timeout(300)
    mode = duration_mode(len(duration), len(menus))
    if mode == "prompt":
        # The new Agent panel has no generation-length preference. Only use
        # the prompt fallback with the compatible Omni model confirmed.
        if not await visible_title(settings_frame, video_title):
            raise RuntimeError("flow_video_defaults_page_not_found")
        omni = await unique_visible(settings_frame, r"^\s*(?:Gemini\s+)?Omni\s+(?:1\.2\s+Flash|Flash\s+1\.2)\s*$")
        if len(omni) != 1 or not await omni[0].is_enabled():
            raise RuntimeError("flow_settings_model_unverified")
        if not await duration_confirmed(omni[0]):
            await show_red_click(page, omni[0], "click_video_model_omni")
            await omni[0].click(timeout=4000)
        if not await duration_confirmed(omni[0]):
            raise RuntimeError("flow_settings_model_unverified")
        record_event("settings_video_duration_prompt_fallback")
    elif mode == "menu":
        if not await menus[0].is_enabled():
            raise RuntimeError("flow_settings_duration_not_found")
        duration_menu = menus[0]
        current_text = await duration_menu.evaluate("""el=>[el.getAttribute('aria-label'),el.innerText].filter(Boolean).join(' ')""")
        if not re.search(duration_value_pattern, current_text, re.I):
            await show_red_click(page, duration_menu, "click_video_duration_menu")
            await duration_menu.click(timeout=4000)
            for _ in range(12):
                duration = await duration_options()
                if duration:
                    break
                await page.wait_for_timeout(300)
    if duration:
        if len(duration) != 1 or not await duration[0].is_enabled():
            raise RuntimeError("flow_settings_duration_ambiguous")
        if not await duration_confirmed(duration[0]):
            await show_red_click(page, duration[0], "click_video_duration_10s")
            await duration[0].click(timeout=4000)
        duration_verified = False
        for _ in range(12):
            options = await duration_options()
            if len(options)==1 and await duration_confirmed(options[0]):
                duration_verified = True
                break
            if duration_menu is not None:
                try:
                    label = await duration_menu.evaluate("""el=>[el.getAttribute('aria-label'),el.innerText].filter(Boolean).join(' ')""", timeout=600)
                    if re.search(duration_value_pattern, label, re.I):
                        duration_verified = True
                        break
                except Exception:
                    pass
            await page.wait_for_timeout(250)
        if not duration_verified:
            raise RuntimeError("flow_settings_duration_unverified")
    elif mode != "prompt" and (duration_menu is None or not re.search(duration_value_pattern, current_text, re.I)):
        raise RuntimeError("flow_settings_duration_not_found")
    if mode != "prompt":
        record_event("settings_video_duration_10s_verified")

    # 4. Back to Agent settings, 5. Back to the composer.
    video_heading = await visible_title(settings_frame, video_title)
    if not video_heading:
        raise RuntimeError("flow_video_defaults_page_not_found")
    await back_from(settings_frame, video_heading, agent_title)
    agent_heading = await visible_title(settings_frame, agent_title)
    if agent_heading is None:
        raise RuntimeError("flow_settings_panel_not_found")
    # The second Back closes the sidebar; confirm the composer is visible.
    index = await agent_heading.evaluate("""heading=>{
        const h=heading.getBoundingClientRect();
        const buttons=[...document.querySelectorAll('button,[role="button"]')];
        const options=buttons.map((el,i)=>({el,i,r:el.getBoundingClientRect()}))
            .filter(x=>x.r.width>=16&&x.r.width<=70&&x.r.height>=16&&x.r.height<=70&&
                x.r.right<=h.left+45&&
                Math.abs((x.r.top+x.r.bottom-h.top-h.bottom)/2)<48 &&
                !x.el.disabled);
        const scored=options.map(x=>({...x,label:[
            x.el.getAttribute('aria-label'),x.el.getAttribute('title'),
            x.el.querySelector('mat-icon')?.textContent].filter(Boolean).join(' ').toLowerCase()}));
        const back=scored.filter(x=>/back|voltar|arrow_back|chevron_left|navigate_before/.test(x.label));
        if(back.length===1)return back[0].i;
        if(back.length>1)return -2;
        return options.length===1?options[0].i:-1;
    }""", timeout=2500)
    if index<0:
        raise RuntimeError("flow_settings_back_ambiguous" if index==-2
                           else "flow_settings_back_not_found")
    back = settings_frame.locator('button,[role="button"]').nth(index)
    await show_red_click(page, back, "click_settings_back")
    await back.click(timeout=4000)
    for _ in range(16):
        if await prompt_control.is_visible() and not await visible_title(settings_frame, agent_title):
            record_event("settings_returned_to_composer")
            return True
        await page.wait_for_timeout(250)
    raise RuntimeError("flow_settings_return_to_composer_unverified")


async def click_flow_generate(page, prompt_control, reference_count=0, before_dispatch=None):
    """Find the Flow composer send arrow using prompt geometry and icon metadata."""
    import json

    def generate_log(code, **details):
        # Never log page text, prompts, HTML, credentials or session URLs.
        record_event(code)
        print("mv_generate_diagnostic " + json.dumps(
            {"code": code, **details}, ensure_ascii=False), flush=True)

    candidates = []
    for frame_index, frame in enumerate(page.frames[:8]):
        try:
            controls = frame.locator("button, [role='button']")
            evidence = await frame.locator("body").evaluate(r"""body => {
                const visible=e=>{
                    const r=e.getBoundingClientRect(),s=getComputedStyle(e);
                    return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';
                };
                const buttons=Array.from(body.querySelectorAll('button,[role="button"]'));
                const prompts=Array.from(body.querySelectorAll('[role="textbox"],[contenteditable="true"]'))
                    .filter(visible).filter(e=>/o que você quer criar|what do you want to create/i.test(
                        [e.getAttribute('aria-label'),e.getAttribute('placeholder'),
                         e.getAttribute('data-placeholder')].join(' ')));
                if(prompts.length!==1)return {indices:[],prompts:prompts.length,gears:0,reason:'prompt_not_unique'};
                const p=prompts[0].getBoundingClientRect();
                const label=e=>[e.getAttribute('aria-label'),e.getAttribute('title'),e.textContent]
                    .filter(Boolean).join(' ').trim();
                const gears=buttons.filter(e=>visible(e)&&
                    /^(configurações(?: do (?:agente|vídeo|video))?|(?:agent |video )?settings)$/i.test(label(e)));
                const nearby=gears.map(e=>({e,d:Math.hypot(
                    e.getBoundingClientRect().right-p.right,
                    e.getBoundingClientRect().bottom-p.bottom)})).sort((a,b)=>a.d-b.d);
                const gear=nearby[0]?.e, g=gear?.getBoundingClientRect();
                const indices=buttons.map((e,i)=>({e,i})).filter(({e})=>{
                    if(e===gear||!visible(e)||e.disabled||e.getAttribute('aria-disabled')==='true')return false;
                    const r=e.getBoundingClientRect();
                    const hint=[label(e),e.getAttribute('data-testid'),
                        e.querySelector('mat-icon')?.textContent,
                        e.querySelector('svg')?.getAttribute('data-testid'),
                        e.querySelector('svg')?.getAttribute('class')].filter(Boolean).join(' ');
                    const named=/send|submit|generate|gerar|enviar|arrow_forward|north|upward/i.test(hint);
                    const nearPrompt=Math.abs(r.bottom-p.bottom)<180&&Math.abs(r.right-p.right)<280;
                    const besideGear=!!g&&Math.abs((r.top+r.height/2)-(g.top+g.height/2))<=22
                        &&r.left>=g.right-3&&r.left-g.right<=115;
                    const compact=r.width>=20&&r.width<=76&&r.height>=20&&r.height<=76;
                    // An unnamed control must be uniquely adjacent to the settings icon.
                    return compact&&((named&&nearPrompt)||(besideGear&&(!label(e)||named)));
                }).map(({i})=>i);
                return {indices,prompts:prompts.length,gears:gears.length,reason:'ok'};
            }""", timeout=4500)
            generate_log("generate_discovery", frame=frame_index,
                         prompt_candidates=evidence["prompts"],
                         settings_candidates=evidence["gears"],
                         arrow_candidates=len(evidence["indices"]),
                         reason=evidence["reason"])
            for index in evidence["indices"]:
                candidates.append((frame_index, controls.nth(index)))
        except Exception as exc:
            generate_log("generate_discovery_error", frame=frame_index,
                         error_type=type(exc).__name__)

    if len(candidates) != 1:
        # Reacquire the LIVE composer after leaving Agent settings. The
        # contenteditable may be taller than the entire visible pane when
        # prompts are long; never derive the send-arrow Y from its bottom.
        generate_log("generate_composer_fallback_started",
                     original_candidates=len(candidates))
        owner = await (await prompt_control.element_handle()).owner_frame()
        if owner is None:
            raise RuntimeError("flow_generate_button_unverified")
        for attempt in range(4):
            try:
                evidence = await prompt_control.evaluate(r"""prompt => {
                    const all = [...document.querySelectorAll('button,[role="button"]')];
                    const p=prompt.getBoundingClientRect(),W=innerWidth,H=innerHeight;
                    const visible=el=>{
                        const r=el.getBoundingClientRect(),st=getComputedStyle(el);
                        return r.width>=15&&r.width<=72&&r.height>=15&&r.height<=72&&
                            r.left>=0&&r.right<=W+2&&r.top>=0&&r.bottom<=H+2&&
                            st.display!=='none'&&st.visibility!=='hidden'&&
                            st.pointerEvents!=='none'&&!el.disabled&&
                            el.getAttribute('aria-disabled')!=='true';
                    };
                    const label=el=>[el.getAttribute('aria-label'),el.getAttribute('title'),
                        el.getAttribute('data-tooltip'),el.getAttribute('data-testid'),
                        el.querySelector('mat-icon')?.textContent,
                        el.querySelector('svg')?.getAttribute('data-testid')]
                        .filter(Boolean).join(' ').toLowerCase();
                    const blocked=/close|fechar|cancel|cancelar|remove|delete|excluir|settings|configura|download|baixar/;
                    const center=r=>({x:(r.left+r.right)/2,y:(r.top+r.bottom)/2});
                    const controls=all.map((el,index)=>({
                        el,index,r:el.getBoundingClientRect(),hint:label(el)
                    })).filter(x=>visible(x.el)&&!blocked.test(x.hint));
                    // The editor is the right rail: its send action is near
                    // the visible viewport bottom, even when prompt overflows.
                    const bottom=controls.filter(x=>{
                        const c=center(x.r);
                        return c.y>Math.max(p.top+8,H-180) && c.x>Math.max(W*.52,p.left+30);
                    });
                    const luminance=el=>{
                        for(let n=el,depth=0;n&&depth<3;n=n.firstElementChild,depth++){
                            const color=getComputedStyle(n).backgroundColor;
                            const match=color.match(/^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/);
                            if(match){
                                const rgb=match.slice(1,4).map(Number);
                                if(Math.min(...rgb)>=195)return true;
                            }
                        }
                        return false;
                    };
                    const sendPattern=/send|submit|generate|gerar|enviar|arrow_forward|arrow_right|east|navigate_next/;
                    const round=x=>{
                        const st=getComputedStyle(x.el);
                        const radius=parseFloat(st.borderTopLeftRadius)||0;
                        return Math.abs(x.r.width-x.r.height)<=14 &&
                            (radius>=x.r.width*.30 || x.el.querySelector('svg')!==null);
                    };
                    const candidates=bottom.filter(x=>round(x)&&
                        (sendPattern.test(x.hint)||luminance(x.el)));
                    // A real add-media control is normally opposite the arrow.
                    // Use as supporting geometry, not a hard dependency:
                    // some Flow builds render the '+' as a non-button wrapper.
                    const withPeer=candidates.map(send=>{
                        const c=center(send.r);
                        const peers=controls.filter(other=>{
                            const q=center(other.r);
                            return other.index!==send.index &&
                                q.x<c.x-55&&q.x>p.left-75 &&
                                Math.abs(q.y-c.y)<=34 && q.y>H-180;
                        });
                        return {...send,peers:peers.length,
                            named:sendPattern.test(send.hint),
                            white:luminance(send.el),cx:c.x,cy:c.y};
                    });
                    // Prefer one white circle, then one named send arrow.
                    // Never choose between multiple equally plausible icons.
                    let finalists=withPeer.filter(x=>x.white);
                    if(finalists.length!==1)
                        finalists=withPeer.filter(x=>x.named);
                    if(finalists.length!==1)
                        return {indices:[],reason:'footer_not_unique',
                            controls:bottom.length,arrowCandidates:withPeer.length,
                            whiteCandidates:withPeer.filter(x=>x.white).length};
                    const chosen=finalists[0];
                    // Reject an isolated white button when no arrow semantics
                    // or opposite footer control supports its identity.
                    if(!chosen.named && chosen.peers===0)
                        return {indices:[],reason:'footer_not_verified',
                            controls:bottom.length,arrowCandidates:withPeer.length};
                    const hit=document.elementFromPoint(chosen.cx,chosen.cy);
                    if(!hit || !(chosen.el===hit||chosen.el.contains(hit)))
                        return {indices:[],reason:'footer_obstructed',
                            controls:bottom.length,arrowCandidates:withPeer.length};
                    return {indices:[chosen.index],reason:'composer_white_arrow',
                        controls:bottom.length,arrowCandidates:withPeer.length,
                        usedWhite:chosen.white,footerPeers:chosen.peers};
                }""", timeout=4500)
                generate_log("generate_composer_fallback_result",
                             attempt=attempt + 1,
                             reason=evidence["reason"],
                             arrow_candidates=evidence.get("arrowCandidates", 0),
                             white=evidence.get("usedWhite", False),
                             footer_peers=evidence.get("footerPeers", 0))
                if len(evidence["indices"]) == 1:
                    frame_index = page.frames.index(owner)
                    target = owner.locator("button,[role='button']").nth(
                        evidence["indices"][0])
                    candidates = [(frame_index, target)]
                    break
            except Exception as exc:
                generate_log("generate_composer_fallback_error",
                             attempt=attempt + 1,
                             error_type=type(exc).__name__)
            await page.wait_for_timeout(350)
    if len(candidates) != 1:
        generate_log("generate_target_not_verified",
                     arrow_candidates=len(candidates))
        raise RuntimeError("flow_generate_button_unverified")

    frame_index, target = candidates[0]
    try:
        # Trial validates that the intended DOM control is clickable without activating it.
        await target.click(trial=True, timeout=2500)
        generate_log("generate_target_verified", frame=frame_index,
                     method="prompt_geometry_and_icon_metadata")
        await show_red_click(page, target, "click_generate")
        if before_dispatch is not None:
            before_dispatch()
        await target.click(timeout=3500)
        generate_log("generate_click_dispatched", frame=frame_index)
    except Exception as exc:
        generate_log("generate_click_failed", frame=frame_index,
                     error_type=type(exc).__name__)
        raise

    return True


@app.post("/session/stage")
async def stage_flow(request: Request):
    """Attach locally to the running Chrome; stage draft without generating video."""
    authorize(request)
    raw = await request.body()
    if len(raw) > 3_800_000:
        raise HTTPException(413, "payload_too_large")
    try:
        import json
        data = json.loads(raw)
        prompt = data.get("prompt", "")
        supplied = data.get("images", [])
        if not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 12000:
            raise ValueError("invalid_prompt")
        if data.get("configureAndGenerate") is True:
            from flow_duration import generation_prompt
            prompt = generation_prompt(prompt)
        if not isinstance(supplied, list) or len(supplied) > 3:
            raise ValueError("invalid_images")
        if supplied and data.get("imageRightsConfirmed") is not True:
            raise ValueError("image_rights_confirmation_required")
        images = []
        for index, item in enumerate(supplied):
            mime = item.get("mime")
            encoded = item.get("data")
            if mime not in ("image/png", "image/jpeg", "image/webp") or not isinstance(encoded, str):
                raise ValueError("invalid_image")
            content = base64.b64decode(encoded, validate=True)
            signatures = {
                "image/png": content.startswith(bytes.fromhex("89504e470d0a1a0a")),
                "image/jpeg": content.startswith(bytes.fromhex("ffd8ff")),
                "image/webp": content.startswith(b"RIFF") and content[8:12] == b"WEBP",
            }
            if not content or not signatures[mime]:
                raise ValueError("invalid_image")
            extension = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[mime]
            images.append({"name": f"produto-{index+1}.{extension}", "mimeType": mime, "buffer": content})
        if sum(len(item["buffer"]) for item in images) > 2_500_000:
            raise ValueError("images_too_large")
    except (ValueError, TypeError, AttributeError, KeyError):
        raise HTTPException(400, "invalid_draft")

    global credit_recovery_task
    async with lock:
        if generation_watch.get("active") or (credit_recovery_task and not credit_recovery_task.done()):
            raise HTTPException(409, "flow_generation_already_active")
        result = await stage_flow_locked(data, prompt, images)
        if result.get("generationStarted") or result.get("generationUncertain"):
            credit_recovery_task = asyncio.create_task(recover_credit_options(data, prompt, images))
        return result


async def stage_flow_locked(data, prompt, images):
    dispatch_attempted = False
    record_event("stage_started")
    if not chrome_running():
        record_event("chrome_not_running")
        raise HTTPException(409, "browser_not_running")
    try:
        async with async_playwright() as pw:
            # CDP is loopback-only, never sent to the client or Supabase.
            browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=10000)
            if not browser.contexts:
                raise RuntimeError("no_context")
            pages = [p for p in browser.contexts[0].pages if not p.is_closed()]
            page = next((p for p in pages if p.url.startswith("https://flow.google.com/")), None)
            if page is None:
                raise RuntimeError("flow_page_not_active")
            # Keep the observer active across project navigation and robot clicks.
            if learning_state["active"]:
                for frame in page.frames[:8]:
                    try:
                        await frame.evaluate(LEARNING_SCRIPT)
                    except Exception:
                        pass
            page = await ensure_flow_project(browser)
            # Only a new, user-triggered generation attempt may leave the
            # previous video's /edit/ view and return to the same project's
            # composer. Keep Chrome, its profile and downloaded MP4 intact.
            if re.search(r"^https://flow\.google\.com/project/[^/]+/edit/", page.url):
                project_url = page.url.split("/edit/", 1)[0]
                await page.goto(project_url, wait_until="domcontentloaded", timeout=20000)
                await page.wait_for_url(project_url, timeout=10000)
                record_event("stage_returned_from_video_editor")
            # Project navigation replaces the DOM; reattach before upload.
            if learning_state["active"]:
                for frame in page.frames[:8]:
                    try:
                        await frame.evaluate(LEARNING_SCRIPT)
                    except Exception:
                        pass
            # Use the same verified composer as Start. The sidebar can have
            # been closed in the meantime, or the client may have rehydrated.
            prompt_control, composer_stage = await ensure_flow_composer(page)
            if prompt_control is None:
                raise RuntimeError(composer_stage if composer_stage != "flow_control_not_ready"
                                   else "prompt_field_not_unique")
            await show_red_click(page, prompt_control, "click_prompt")
            await prompt_control.click(timeout=4000)
            await prompt_control.fill(prompt.strip(), timeout=8000)
            record_event("stage_prompt_filled")
            uploaded = 0
            references_included = False
            if images:
                result = await flow_upload_references(page, images, prompt_control)
                uploaded = result["imagesSubmitted"]
                references_included = result["referencesIncluded"]
            settings_applied = False
            generation_clicked = False
            # All supported reference counts use the same verified composer
            # Generate locator; never generate if references were not included.
            references_ready = bool(images) and uploaded == len(images) and references_included
            generate_authorized = references_ready and data.get("configureAndGenerate") is True
            if data.get("configureSettings") is True or data.get("configureAndGenerate") is True or references_ready:
                settings_applied = await configure_flow_agent(page, prompt_control)
            if generate_authorized and settings_applied:
                from flow_video_download import gallery_thumbnail_fingerprints
                from flow_credit_policy import snapshot
                credit_baseline = await snapshot(page)
                before_generation = await gallery_thumbnail_fingerprints(page)
                record_event("generate_authorized")
                def mark_dispatch():
                    nonlocal dispatch_attempted
                    dispatch_attempted = True
                    generation_watch.update({
                        "active": True, "baseline": before_generation,
                        "projectUrl": page.url.split("/edit/")[0],
                        "startedAt": time.monotonic(), "ready": False,
                        "newFirstObserved": False, "failed": False,
                        "networkFailures": 0, "lastNetworkCategory": None,
                        "cacheCleared": False, "failureReason": None, "creditBaseline": credit_baseline,
                        "creditStatus": "generation_dispatch_unconfirmed",
                    })
                try:
                    generation_clicked = await click_flow_generate(page, prompt_control, uploaded, mark_dispatch)
                except Exception:
                    if not dispatch_attempted:
                        raise
                    # A click may have reached Flow. Preserve the watch; the
                    # caller can reconcile it, but cannot send a second video.
                    record_event("flow_generation_dispatch_uncertain")
                    return {"status": "generation_uncertain", "promptStaged": True,
                            "imagesSubmitted": uploaded, "referencesIncluded": references_included,
                            "settingsApplied": settings_applied, "generationStarted": False,
                            "generationUncertain": True}
                if generation_clicked:
                    generation_watch["creditStatus"] = "generation_click_dispatched"
                    if await flow_retry_message_visible(page):
                        await abort_failed_generation(page, "after_generate_click")
                    print("mv_generation_watch " + __import__("json").dumps({
                        "started": True, "baselineCount": len(before_generation),
                        "failed": generation_watch["failed"]
                    }), flush=True)
            record_event("stage_completed")
            return {"status": "draft_staged", "promptStaged": True, "imagesSubmitted": uploaded, "referencesIncluded": references_included,
                    "referencesVerified": False, "settingsApplied": settings_applied,
                    "generationStarted": generation_clicked, "generationNotDispatched": not dispatch_attempted}
    except Exception as exc:
        record_event("stage_failed")
        # Only return fixed diagnostic codes, never browser content or credentials.
        allowed = {"no_context", "flow_page_not_active", "new_project_button_not_found",
                   "flow_project_not_active", "prompt_field_not_unique",
                   "flow_agent_panel_closed", "flow_agent_panel_unverified",
                   "flow_upload_action_not_found", "flow_upload_incomplete", "flow_add_elements_not_found",
                   "flow_add_elements_ambiguous", "flow_image_rights_unresolved",
                   "flow_reference_selection_unavailable", "flow_reference_include_unavailable",
                   "flow_reference_library_closed_before_second", "flow_reference_count_unsupported",
                   "flow_settings_button_not_found", "flow_settings_button_ambiguous",
                   "flow_settings_panel_not_found", "flow_settings_option_not_found",
                   "flow_settings_model_unverified", "flow_settings_save_not_found",
                   "flow_settings_save_unverified", "flow_settings_never_not_found",
                   "flow_settings_never_unverified",
                   "flow_settings_always_not_found", "flow_settings_always_unverified",
                   "flow_settings_missing_confirmation", "flow_settings_missing_image_ratio",
                   "flow_settings_missing_image_count", "flow_settings_missing_video_ratio",
                   "flow_settings_missing_video_count", "flow_settings_missing_image_model",
                   "flow_settings_duration_not_found", "flow_settings_duration_ambiguous",
                   "flow_settings_duration_unverified", "flow_generate_button_unverified",
                   "flow_video_defaults_page_not_found"}
        code = str(exc) if str(exc) in allowed else "flow_interaction_failed"
        # Sanitized failure code and exception class only; never log browser text.
        print("mv_stage_failure_diagnostic " + __import__("json").dumps({
            "code": code, "errorType": type(exc).__name__,
        }), flush=True)
        raise HTTPException(409, {"code": code, "beforeDispatch": not dispatch_attempted}) from None


async def recover_credit_options(data, prompt, images):
    """One in-memory task per authorized attempt. Rotate only on an explicit
    pre-approval rejection; never replay an ambiguous payment or generation.
    """
    from flow_credit_policy import inspect, next_account, approval_still_verified
    tried = {read_flow_accounts()["selected"]}
    economy_sent = False
    approval_sent = False
    deadline = time.monotonic() + 420
    account_deadline = time.monotonic() + 240
    last_probe = None
    scan_errors = 0
    saw_credit_prompt = False
    def fail(reason, event):
        generation_watch.update({"active": False, "ready": False, "failed": True,
                                 "failureReason": reason, "creditStatus": reason})
        record_event(event)
    try:
        while time.monotonic() < min(deadline, account_deadline):
            async with lock:
                if not generation_watch.get("active") or generation_watch.get("ready") or not chrome_running():
                    return
                action = "wait"
                probe = {}
                # Recovery of a read-only CDP inspection is safe; payment clicks
                # are not retried if dispatch becomes uncertain.
                try:
                    async with async_playwright() as pw:
                        browser = await pw.chromium.connect_over_cdp("http://127.0.0.1:9222", timeout=8000)
                        try:
                            pages = [p for ctx in browser.contexts for p in ctx.pages
                                     if not p.is_closed() and p.url.startswith(generation_watch["projectUrl"])]
                            if len(pages) != 1:
                                raise RuntimeError("credit_project_not_visible")
                            page = pages[0]
                            action, control = await inspect(page, economy_sent, approval_sent,
                                baseline=generation_watch.get("creditBaseline", ()), diagnostic=probe)
                            scan_errors = 0
                            if probe != last_probe:
                                print("mv_credit_probe " + __import__("json").dumps(probe), flush=True)
                                last_probe = probe.copy()
                            if probe.get("freshPermissionCards") or (probe.get("freshCreditMessages") and (probe.get("recognizedQuotes") or probe.get("projectApprovalControls") or probe.get("economyControls"))):
                                saw_credit_prompt = True
                                generation_watch["creditStatus"] = "credit_approval_pending"
                            if action == "cancelled":
                                fail("credit_confirmation_timed_out", "flow_credit_confirmation_timed_out")
                                return
                            if action in ("economy", "approve"):
                                await control.click(trial=True, timeout=2500)
                                if action == "approve" and not await approval_still_verified(control):
                                    # The quote or control changed during the trial. Re-inspect,
                                    # without dispatching any approval.
                                    continue
                                # Set intent BEFORE dispatch. Never click the same
                                # option twice after a timeout or disconnect.
                                if action == "economy":
                                    economy_sent = True
                                    generation_watch["creditStatus"] = "credit_economy_dispatch_unconfirmed"
                                    record_event("flow_credit_economy_selected")
                                else:
                                    approval_sent = True
                                    generation_watch["creditStatus"] = "credit_approval_dispatch_unconfirmed"
                                    record_event("flow_credit_approved")
                                await control.click(timeout=4000)
                                if action == "approve":
                                    generation_watch["creditStatus"] = "credit_approval_dispatched"
                                    record_event("flow_credit_project_approval_dispatched")
                                    return
                                generation_watch["creditStatus"] = "credit_economy_selected"
                        finally:
                            await browser.close()
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    if approval_sent or generation_watch.get("creditStatus") == "credit_economy_dispatch_unconfirmed":
                        # The click may have reached Flow. Only monitor; do not replay.
                        record_event("flow_credit_recovery_failed")
                        return
                    scan_errors += 1
                    print("mv_credit_probe_error " + __import__("json").dumps({"attempt": scan_errors, "errorType": type(exc).__name__}), flush=True)
                    if scan_errors >= 3:
                        generation_watch["creditStatus"] = "credit_inspection_unavailable"
                        record_event("flow_credit_recovery_failed")
                        return
                    action = "wait"
                if action == "rotate" and not economy_sent:
                    config = read_flow_accounts()
                    chosen = next_account(config, tried)
                    if not chosen:
                        fail("flow_credits_exhausted", "flow_credit_all_accounts_exhausted")
                        return
                    tried.add(chosen)
                    await stop_browser()
                    config["selected"] = chosen
                    save_flow_accounts(config)
                    persist = globals().get("persist_automatic_volume")
                    if persist is not None:
                        await persist()
                    record_event("flow_credit_account_rotated")
                    await start_browser_locked(False)
                    # Explicit rejection before approval; preserve authorized prompt/references.
                    result = await stage_flow_locked(data, prompt, images)
                    if not result.get("generationStarted") and not result.get("generationUncertain"):
                        fail("flow_credit_recovery_failed", "flow_credit_recovery_failed")
                        return
                    economy_sent = False
                    approval_sent = False
                    scan_errors = 0
                    last_probe = None
                    saw_credit_prompt = False
                    account_deadline = time.monotonic() + 240
            await asyncio.sleep(2)
        # The absence of a new video is not proof of processing. Keep watching
        # in case Flow already accepted the generation, but expose the uncertainty.
        if generation_watch.get("active"):
            generation_watch["creditStatus"] = "credit_approval_unverified" if saw_credit_prompt or economy_sent else "generation_acceptance_unverified"
        record_event("flow_credit_approval_unverified")
    except asyncio.CancelledError:
        raise
    except Exception:
        record_event("flow_credit_recovery_failed")
        if not generation_watch.get("active"):
            fail("flow_credit_recovery_failed", "flow_credit_recovery_failed")
        else:
            generation_watch["creditStatus"] = "credit_recovery_unverified"



@app.post("/session/view-ticket")
async def view_ticket(request: Request):
    """Issue a short-lived, single-use credential for a protected visual proxy."""
    authorize(request)
    if not chrome_running():
        raise HTTPException(409, "browser_not_running")
    now = time.monotonic()
    for key, expiry in list(view_tickets.items()):
        if expiry <= now:
            del view_tickets[key]
    ticket = secrets.token_urlsafe(32)
    view_tickets[ticket] = now + 60
    record_event("viewer_ticket_issued")
    return {"ticket": ticket, "expiresInSeconds": 60}

def consume_view_ticket(ticket: str) -> bool:
    """Atomic in-process validation; callers must not log ticket values."""
    expiry = view_tickets.pop(ticket, 0)
    return bool(expiry > time.monotonic())

@app.get("/viewer", response_class=HTMLResponse)
async def viewer():
    """Public shell only. The actual screen requires a one-time private ticket."""
    return """<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google Chrome privado</title></head><body style="margin:0;font-family:system-ui,sans-serif">
    <p id="status" role="status" style="padding:12px">Conectando à tela privada do Google Chrome...</p>
    <div id="screen" style="width:100%;height:90vh"></div>
    <script type="module">
    const status=document.getElementById("status");
    const ticket=new URLSearchParams(location.search).get("ticket");
    history.replaceState(null,"",location.pathname);
    if(!ticket){status.textContent="Acesso não autorizado. Volte à Loja e clique em Abrir tela para gerar um novo acesso temporário.";}else{
      try{
        const {default:RFB}=await import("/novnc/core/rfb.js");
        const protocol=location.protocol==="https:"?"wss:":"ws:";
        const ws=protocol+"//"+location.host+"/viewer/ws?ticket="+encodeURIComponent(ticket);
        const rfb=new RFB(document.getElementById("screen"),ws);
        rfb.scaleViewport=true;rfb.resizeSession=false;
        rfb.addEventListener("connect",()=>{status.textContent="Chrome conectado.";});
        rfb.addEventListener("securityfailure",()=>{status.textContent="Acesso recusado. Volte à Loja e solicite uma nova visualização.";});
        rfb.addEventListener("disconnect",event=>{status.textContent=event.detail?.clean?"Visualização encerrada.":"Não foi possível conectar à tela. Volte à Loja e clique em Abrir tela novamente.";});
      }catch(error){status.textContent="Não foi possível carregar o visualizador. Tente novamente pela Loja.";}
    }
    </script></body></html>"""

@app.websocket("/viewer/ws")
async def viewer_socket(socket: WebSocket):
    """Private noVNC bridge. Confirm the local VNC service before accepting.

    The user's Chrome is never restarted or closed by a viewer failure.
    """
    import websockets
    ticket = socket.query_params.get("ticket", "")
    origin = socket.headers.get("origin", "")
    expected_origin = os.getenv("MV_BROWSER_PUBLIC_ORIGIN", "")
    global active_viewers

    # Keep the existing strict origin check and one-use credential policy.
    if not expected_origin.startswith("https://") or origin != expected_origin:
        record_event("viewer_rejected")
        print("mv_viewer_failure " + __import__("json").dumps({
            "phase": "origin", "reason": "origin_mismatch"
        }), flush=True)
        await socket.close(code=1008)
        return

    reserved = False
    async with lock:
        if automatic_owner() or not chrome_running() or active_viewers or not consume_view_ticket(ticket):
            record_event("viewer_rejected")
            print("mv_viewer_failure " + __import__("json").dumps({
                "phase": "admission", "reason": (
                    "chrome_not_running" if not chrome_running() else
                    "viewer_already_active" if active_viewers else "invalid_ticket")
            }), flush=True)
            await socket.close(code=1008)
            return
        active_viewers += 1
        reserved = True

    phase = "upstream_connect"
    try:
        # websockify can be listening while x11vnc is still bringing up the
        # display. Establish the actual upstream connection before telling
        # noVNC that the screen is ready. Retry only this LOCAL transport.
        upstream = None
        for attempt in range(1, 5):
            try:
                upstream = await websockets.connect(
                    "ws://127.0.0.1:6080/",
                    subprotocols=["binary"],
                    open_timeout=4,
                    max_size=16 * 1024 * 1024,
                )
                break
            except (OSError, TimeoutError, websockets.exceptions.WebSocketException) as exc:
                print("mv_viewer_upstream_retry " + __import__("json").dumps({
                    "attempt": attempt, "errorType": type(exc).__name__
                }), flush=True)
                if attempt == 4:
                    raise
                await asyncio.sleep(0.65)
        if upstream is None:
            raise RuntimeError("viewer_upstream_unavailable")

        async with upstream:
            phase = "client_accept"
            await socket.accept(subprotocol=(
                "binary" if "binary" in socket.scope.get("subprotocols", []) else None
            ))
            record_event("viewer_connected")
            phase = "streaming"

            async def to_browser():
                while True:
                    message = await socket.receive()
                    if message["type"] == "websocket.disconnect":
                        break
                    if message.get("bytes") is not None:
                        await upstream.send(message["bytes"])
                    elif message.get("text") is not None:
                        await upstream.send(message["text"])

            async def to_viewer():
                async for message in upstream:
                    if isinstance(message, bytes):
                        await socket.send_bytes(message)
                    else:
                        await socket.send_text(message)

            tasks = [
                asyncio.create_task(to_browser()),
                asyncio.create_task(to_viewer()),
            ]
            done, pending = await asyncio.wait(
                tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            for task in done:
                try:
                    task.result()
                except (OSError, RuntimeError, WebSocketDisconnect,
                        websockets.exceptions.WebSocketException) as exc:
                    print("mv_viewer_failure " + __import__("json").dumps({
                        "phase": phase, "reason": "stream_ended",
                        "errorType": type(exc).__name__
                    }), flush=True)
    except (OSError, TimeoutError, RuntimeError, WebSocketDisconnect,
            websockets.exceptions.WebSocketException) as exc:
        record_event("viewer_proxy_failed")
        print("mv_viewer_failure " + __import__("json").dumps({
            "phase": phase, "reason": "transport_failed",
            "errorType": type(exc).__name__
        }), flush=True)
        if phase == "upstream_connect":
            try:
                await socket.close(code=1013)
            except RuntimeError:
                pass
    finally:
        if reserved:
            active_viewers = max(0, active_viewers - 1)
        record_event("viewer_disconnected")
        try:
            await socket.close()
        except RuntimeError:
            pass


# Install automatic Products admission after all original routes are declared.
import sys
from auto_products import install as install_automatic_products
automatic_owner = install_automatic_products(app, sys.modules[__name__])

