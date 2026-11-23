"""Deploy with the official Modal SDK. Control endpoint is private; browsers scale to zero."""
import hmac
import hashlib
import os
import re
import secrets
import time
from pathlib import Path
import modal

app = modal.App('meu-vendedor-historia-flow')
image = (modal.Image.debian_slim(python_version='3.12')
         .apt_install('xvfb')
         .pip_install('playwright==1.56.0', 'fastapi==0.115.12', 'uvicorn==0.34.2', 'httpx==0.28.1', 'cryptography==46.0.3')
         .run_commands(
             'playwright install-deps chromium',
             'apt-get update && apt-get install -y wget gnupg ca-certificates',
             'wget -q -O /tmp/google-chrome-stable.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb',
             'apt-get install -y /tmp/google-chrome-stable.deb',
             'google-chrome-stable --version'
         )
         .add_local_dir(Path(__file__).parent, remote_path='/opt/flow', copy=True)
         .run_commands("test -x /usr/bin/google-chrome-stable && grep -Fq \"'/usr/bin/google-chrome-stable'\" /opt/flow/browser.py && grep -Fq 'connect_over_cdp' /opt/flow/browser.py"))
sessions = modal.Dict.from_name('mv-historia-flow-browser-sessions', create_if_missing=True)
login_vault = modal.Dict.from_name('mv-historia-flow-encrypted-google-sessions', create_if_missing=True)

@app.function(image=image, secrets=[modal.Secret.from_name('mv-historia-flow-control')], timeout=120,
              min_containers=0, max_containers=2, scaledown_window=30)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def gateway():
    # Configuration v2: the browser image is explicitly resolved before deployment.
    import asyncio
    import httpx
    import sys
    import base64
    import json
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from fastapi import FastAPI, Request, HTTPException
    # add_local_dir places helpers here in the Modal image.
    sys.path.insert(0, '/opt/flow')
    from flow_diagnostics import FlowDiagnostics, REASONS, wait_for_images, inspect_settings, include_references, editor_state, click_generate_arrow, observe_generation_confirmation
    executor_revision = hashlib.sha256(
        Path('/opt/flow/modal_app.py').read_bytes() + Path('/opt/flow/flow_diagnostics.py').read_bytes()
    ).hexdigest()[:12]
    build_file = Path('/opt/flow/build_revision.txt')
    git_commit = build_file.read_text().strip()[:40] if build_file.is_file() else 'unknown'
    container_tag = hashlib.sha256(os.uname().nodename.encode()).hexdigest()[:12]
    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @api.post('/hyperbrowser-navigate')
    async def hyperbrowser_navigate(request: Request):
        expected = os.environ.get('MV_FLOW_EXECUTOR_SECRET', '')
        if len(expected) < 32 or not hmac.compare_digest(request.headers.get('authorization', ''), 'Bearer ' + expected):
            raise HTTPException(401)
        raw = await request.body()
        if len(raw) > 4100000: raise HTTPException(413)
        import json
        from urllib.parse import urlsplit
        try:
            payload = json.loads(raw)
            endpoint = payload.get('wsEndpoint')
            inspect_only = payload.get('mode') in ('inspect', 'create-project', 'inspect-editor', 'stage-prompt', 'prepare-draft', 'prepare-image', 'inspect-settings', 'click-generate')
            create_project = payload.get('mode') == 'create-project'
            stage_prompt = payload.get('mode') in ('stage-prompt', 'prepare-draft', 'prepare-image')
            stage_image = payload.get('mode') == 'prepare-image' or bool(payload.get('images'))
            rights_confirmed = payload.get('imageRightsConfirmed') is True
            if stage_image and not rights_confirmed:
                raise ValueError('image_rights_confirmation_required')
            prompt = payload.get('prompt', '')
            if stage_prompt and (not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 4000):
                raise ValueError('invalid_prompt')
            image_files = []
            upload_tag = secrets.token_hex(4)
            if stage_image:
                import base64
                supplied = payload.get('images') if isinstance(payload.get('images'), list) else [{'mime':payload.get('imageMime'),'data':payload.get('imageBase64')}]
                if not 1 <= len(supplied) <= 3:
                    raise ValueError('invalid_image')
                for item in supplied:
                    mime = item.get('mime') if isinstance(item, dict) else None
                    image_data = item.get('data') if isinstance(item, dict) else None
                    if mime not in ('image/png', 'image/jpeg', 'image/webp') or not isinstance(image_data, str):
                        raise ValueError('invalid_image')
                    try:
                        image_bytes = base64.b64decode(image_data, validate=True)
                    except Exception:
                        raise ValueError('invalid_image')
                    signatures = {'image/png': image_bytes.startswith(bytes.fromhex('89504e470d0a1a0a')), 'image/jpeg': image_bytes.startswith(bytes.fromhex('ffd8ff')), 'image/webp': image_bytes.startswith(b'RIFF') and image_bytes[8:12] == b'WEBP'}
                    if not image_bytes or not signatures[mime]:
                        raise ValueError('invalid_image')
                    image_files.append({'name': 'produto-' + upload_tag + '-' + str(len(image_files)+1) + '.' + {'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime], 'mimeType': mime, 'buffer': image_bytes})
                if sum(len(item['buffer']) for item in image_files) > 2500000:
                    raise ValueError('invalid_image')
            if not isinstance(endpoint, str): raise ValueError('missing_endpoint')
            parsed = urlsplit(endpoint)
            host = (parsed.hostname or '').lower()
            if parsed.scheme != 'wss' or not (host.endswith('.hyperbrowser.ai') or host == 'hyperbrowser.ai' or host.endswith('.hxproxy.io')):
                raise ValueError('invalid_endpoint')
        except (ValueError, TypeError, AttributeError):
            raise HTTPException(400, 'invalid_endpoint')
        trace = FlowDiagnostics(payload.get("traceId"), payload.get("mode", "navigate"), executor_revision)
        trace.git_commit = git_commit
        trace.container_tag = container_tag
        trace.session_tag = hashlib.sha256(endpoint.encode()).hexdigest()[:12]
        # Best-effort progressive telemetry: failures never block the video workflow.
        telemetry_key = os.environ.get('MV_FLOW_TELEMETRY_SERVICE_ROLE_KEY', '')
        telemetry_url = 'https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/flow-telemetry'
        pending_telemetry = []
        def emit_telemetry(line, **kwargs):
            # FlowDiagnostics emits with flush=True; preserve its callback contract.
            print(line, flush=True)
            if not telemetry_key:
                return
            try:
                import json
                item = json.loads(line[len('flow_step '):])
                body = {
                    'traceId': trace.trace_id, 'executorRevision': trace.revision,
                    'gitCommit': trace.git_commit, 'containerTag': trace.container_tag,
                    'sessionTag': trace.session_tag, 'lastStage': item['stage'],
                    'event': {'source': 'hyperbrowser' if item['stage'] in ('browser_disconnected','browser_page_closed','browser_page_crashed') else ('playwright' if item['stage'].startswith('browser_') else 'modal'), 'stage': item['stage'], 'status': item['status'],
                              'atMs': item['atMs'], 'metrics': item['metrics']}
                }
                async def send_event():
                    try:
                        async with httpx.AsyncClient(timeout=5) as client:
                            response = await client.post(telemetry_url, json=body,
                                headers={'authorization':'Bearer '+telemetry_key})
                            if response.status_code != 200:
                                print('flow_telemetry_delivery_failed status='+str(response.status_code),flush=True)
                    except Exception as error:
                        print('flow_telemetry_delivery_failed type='+type(error).__name__,flush=True)
                task = asyncio.create_task(send_event())
                pending_telemetry.append(task)
            except Exception:
                print('flow_telemetry_event_invalid',flush=True)
        async def flush_telemetry(reason):
            if not telemetry_key:
                return
            try:
                import json
                body = {'traceId':trace.trace_id, 'executorRevision':trace.revision,
                        'gitCommit':trace.git_commit,'containerTag':trace.container_tag,
                        'sessionTag':trace.session_tag,'lastStage':trace.stage,
                        'stopReason':reason,'durationMs':int((time.monotonic()-trace.started)*1000),
                        'status':'completed' if reason in ('flow_generate_clicked','flow_credit_confirmation_pending','flow_draft_ready') else 'failed',
                        'finished':True}
                async with httpx.AsyncClient(timeout=5) as client:
                    await client.post(telemetry_url,json=body,
                        headers={'authorization':'Bearer '+telemetry_key})
                if pending_telemetry:
                    await asyncio.wait(pending_telemetry,timeout=6)
            except Exception as error:
                print('flow_telemetry_flush_failed type='+type(error).__name__,flush=True)
        trace.emit = emit_telemetry
        trace.event("request", expected=len(image_files))
        from playwright.async_api import async_playwright
        from urllib.parse import parse_qsl, urlencode, urlunsplit
        # Keep the provider-owned browser alive when this short-lived CDP
        # client disconnects; never log the signed endpoint or its query.
        query = dict(parse_qsl(parsed.query, keep_blank_values=True))
        query['keepAlive'] = 'true'
        persistent_endpoint = urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query), parsed.fragment))
        try:
            trace.event("connect", "started")
            async with async_playwright() as playwright:
                browser = await playwright.chromium.connect_over_cdp(persistent_endpoint, timeout=20000)
                # The Hyperbrowser session owns this Chromium process. Do not call
                # browser.close(): for a CDP-attached browser that can close the
                # remote browser and invalidate its live-view URL.
                # Exiting async_playwright() releases only this Playwright client.
                if not browser.contexts: raise RuntimeError('no_context')
                context = browser.contexts[0]
                pages = [p for p in context.pages if not p.is_closed()]
                page = next((p for p in pages if (p.url or '').startswith('https://flow.google.com/')), None)
                if page is None:
                    page = pages[0] if pages else await context.new_page()
                trace.event("connect", frames=len(page.frames), flowPage=(page.url or "").startswith("https://flow.google.com/"), projectPage=(page.url or "").startswith("https://flow.google.com/project/"))

                # Passive browser diagnostics, scoped to this CDP client. No URLs, response
                # bodies, headers, cookies, prompts, or personal data are collected.
                # These listeners never click controls or change the browser session.
                browser_event_counts = {}
                def browser_signal(stage, **metrics):
                    count = browser_event_counts.get(stage, 0)
                    browser_event_counts[stage] = count + 1
                    if count >= 12:
                        return
                    try:
                        trace.event(stage, "error" if stage in (
                            "browser_disconnected", "browser_page_crashed",
                            "browser_page_error", "browser_request_failed",
                            "browser_http_error") else "ok", **metrics)
                    except Exception:
                        pass
                browser.on("disconnected", lambda: browser_signal("browser_disconnected"))
                page.on("close", lambda: browser_signal("browser_page_closed"))
                page.on("crash", lambda: browser_signal("browser_page_crashed"))
                page.on("pageerror", lambda error: browser_signal("browser_page_error"))
                page.on("requestfailed", lambda request: browser_signal(
                    "browser_request_failed", isFlowRequest=(request.url or "").startswith("https://flow.google.com/")))
                page.on("response", lambda response: browser_signal(
                    "browser_http_error", httpStatus=response.status,
                    isFlowRequest=(response.url or "").startswith("https://flow.google.com/"))
                    if response.status >= 400 else None)
                browser_signal("browser_monitor_ready", frames=len(page.frames))

                if inspect_only:
                    # Inspect the already open page without resetting its navigation.
                    # Create only a blank project when explicitly requested; never generate media.
                    trace.event("project", "started")
                    project_clicked = False
                    if create_project or (stage_prompt and not (page.url or '').startswith('https://flow.google.com/project/')):
                        if not (page.url or '').startswith('https://flow.google.com/'):
                            raise RuntimeError('flow_page_not_active')
                        for project_frame in page.frames[:8]:
                            button = project_frame.get_by_role('button', name=re.compile(r'novo projeto|new project', re.I))
                            if await button.count() == 1 and await button.is_visible():
                                await button.click(timeout=8000)
                                project_clicked = True
                                break
                        if not project_clicked:
                            raise RuntimeError('new_project_button_not_found')
                        await page.wait_for_timeout(2200)
                    trace.event("project", projectPage=(page.url or "").startswith("https://flow.google.com/project/"))
                    prompt_staged = False
                    if stage_prompt:
                        trace.event("prompt", "started")
                        if not (page.url or '').startswith('https://flow.google.com/project/'):
                            raise RuntimeError('flow_project_not_active')
                        matches = []
                        for prompt_frame in page.frames[:8]:
                            locator = prompt_frame.locator('[contenteditable="true"], textarea, [role="textbox"]')
                            for index in range(min(await locator.count(), 40)):
                                field = locator.nth(index)
                                if not await field.is_visible() or not await field.is_enabled():
                                    continue
                                metadata = await field.evaluate("""el => [
                                  el.getAttribute('aria-label'), el.getAttribute('data-placeholder'),
                                  el.getAttribute('placeholder'), el.getAttribute('aria-placeholder'),
                                  el.getAttribute('data-testid')].filter(Boolean).join(' ')""")
                                if re.search(r'o que voc[eê] quer criar|what do you want to create|descreva (?:seu|o) objetivo|describe your goal', metadata or '', re.I):
                                    matches.append(field)
                        trace.event("prompt", "waiting", matches=len(matches))
                        if len(matches) != 1:
                            raise RuntimeError('prompt_field_ambiguous' if matches else 'prompt_field_not_found')
                        await matches[0].fill(prompt.strip(), timeout=8000)
                        prompt_staged = True
                        trace.event("prompt")
                    image_attached = False
                    image_count = 0
                    if stage_image:
                        trace.event("upload", "started", expected=len(image_files))
                        # The Flow editor may create a hidden file input only after opening
                        # the attachment menu. Never click Generate or submit the prompt.
                        # A Flow library menu can open without starting a file upload.
                        # Capture the native chooser while clicking the explicit upload action.
                        async def click_upload_action():
                            # The real upload control is at the lower-left of the
                            # Flow library drawer, not the library search/results.
                            for frame in page.frames[:8]:
                                for locator in (
                                    frame.get_by_text(re.compile(r'^\s*Fazer upload\s*(?:\.\.\.|…)?\s*$', re.I)),
                                    frame.get_by_role('button', name=re.compile(r'fazer upload|upload', re.I)),
                                    frame.get_by_text(re.compile(r'^\s*Upload\s*$', re.I)),
                                ):
                                    matches = await locator.count()
                                    for idx in range(min(matches, 12)):
                                        candidate = locator.nth(idx)
                                        if not await candidate.is_visible():
                                            continue
                                        # A file chooser is a browser event, not a
                                        # normal input shown in the library search.
                                        try:
                                            async with page.expect_file_chooser(timeout=3500) as chooser_info:
                                                await candidate.click(timeout=3500)
                                            chooser = await chooser_info.value
                                            await chooser.set_files(image_files, timeout=12000)
                                            trace.event("upload", expected=len(image_files), fileChooser=True)
                                            return True
                                        except Exception:
                                            for candidate_frame in page.frames[:8]:
                                                files = candidate_frame.locator('input[type="file"]')
                                                if await files.count() == 1:
                                                    await files.set_input_files(image_files, timeout=12000)
                                                    trace.event("upload", expected=len(image_files), fileInput=True)
                                                    return True
                                            raise RuntimeError('flow_file_chooser_unavailable','image_rights_dialog_unresolved',
                                      'flow_project_not_active',
                                      'browser_robot_step_failed')
                            return False
                        uploaded = await click_upload_action()
                        if not uploaded:
                            # Reveal the library from the attachment control, then retry.
                            for frame in page.frames[:8]:
                                for selector in ('button[aria-label*="Adicionar"]', 'button[aria-label*="Add"]', 'button[title*="Adicionar"]', 'button[title*="Add"]'):
                                    trigger = frame.locator(selector)
                                    if await trigger.count() == 1 and await trigger.is_visible():
                                        await trigger.click(timeout=4000)
                                        trace.event("upload", "waiting", libraryOpened=True)
                                        break
                            await page.wait_for_timeout(500)
                            uploaded = await click_upload_action()
                        if not uploaded:
                            raise RuntimeError('flow_upload_action_not_found')
                        image_attached = True
                        image_count = len(image_files)
                        trace.event("upload", expected=image_count)
                        trace.event("rights", "started")
                        rights_accepted = 0
                        # Accept rights only for this user-authorized upload batch.
                        # The consent modal may appear once per image.
                        for image_index in range(len(image_files)):
                            found = False
                            for attempt in range(12):
                                for frame in page.frames[:8]:
                                    dialog = frame.get_by_text('Direitos de uso desta imagem', exact=False)
                                    if await dialog.count() and await dialog.first.is_visible():
                                        trace.event("rights", "waiting", dialogVisible=True, accepted=rights_accepted)
                                        agree = frame.get_by_role('button', name=re.compile(r'^\s*Concordo\s*$', re.I))
                                        if await agree.count() == 1 and await agree.is_visible():
                                            await agree.click(timeout=5000)
                                            found = True
                                            rights_accepted += 1
                                            trace.event("rights", accepted=rights_accepted)
                                        else:
                                            raise RuntimeError('image_rights_dialog_unresolved')
                                        break
                                if found:
                                    break
                                await page.wait_for_timeout(350)
                            if not found:
                                break
                            await page.wait_for_timeout(350)
                        # Upload completion is asynchronous in Flow. Wait for each
                        # expected asset to become visible and for upload indicators
                        # to disappear. Stable consecutive frame reads prevent
                        # advancing on an intermediate render.
                        trace.event("rights", accepted=rights_accepted)
                        await wait_for_images(page, image_files, trace)
                    if not stage_image:
                        trace.event("upload", "skipped", expected=0)
                    reference_result = {'included': False, 'verified': False, 'errorCode': None}
                    if stage_prompt and image_files:
                        reference_result = await include_references(page, image_files, matches[0], trace)
                    else:
                        trace.event('references', 'skipped', expected=0)
                    settings_result = None
                    if payload.get('mode') in ('inspect-settings', 'prepare-draft'):
                        # Settings are independent of reference verification.
                        # Always inspect/save settings even when reference selection
                        # cannot be confirmed; prepare-draft may generate afterward.
                        settings_result = await inspect_settings(page, trace)
                        settings_result["referencesVerified"] = reference_result["verified"]
                    generation_result = None
                    if payload.get('mode') == 'prepare-draft':
                        # Reference inspection is diagnostic, not a generation gate.
                        # Proceed after prompt and settings are confirmed, as before.
                        # Never automatically repeat an uncertain generation click.
                        safe_to_generate = (
                            bool(stage_prompt) and bool(matches) and
                            bool(settings_result) and
                            settings_result.get('vertical916') is True and
                            settings_result.get('singleOutput') is True and
                            not settings_result.get('errorCode')
                        )
                        if safe_to_generate:
                            generation_result = await click_generate_arrow(page, trace)
                        else:
                            trace.event('generation', 'blocked',
                                referencesVerified=reference_result['verified'],
                                settingsVerified=bool(settings_result and settings_result.get('vertical916') and settings_result.get('singleOutput')))
                    elif payload.get('mode') == 'click-generate':
                        generation_result = await click_generate_arrow(page, trace)
                    await editor_state(page, trace)
                    if generation_result is not None:
                        reason = generation_result['errorCode'] or 'flow_generate_clicked'
                    elif reference_result['errorCode']:
                        reason = reference_result['errorCode']
                    elif (settings_result or {}).get('errorCode'):
                        reason = settings_result['errorCode']
                        trace.next_action = 'inspect_settings'
                    elif stage_prompt:
                        reason = 'flow_draft_ready'
                        trace.next_action = 'generate_video' if settings_result and settings_result['vertical916'] and settings_result['singleOutput'] else 'inspect_settings'
                    else:
                        reason = 'inspection_only'
                    # Once Generate was clicked, avoid a second expensive scan
                    # across all remote CDP frames. That scan can stall the RPC
                    # after the irreversible action and lose the entire report.
                    # The browser remains available for subsequent inspection.
                    if generation_result and generation_result.get('clicked'):
                        # Read-only confirmation observation after the irreversible Generate click.
                        # No clicks, cookies, credentials, screenshots or page text captured.
                        confirmation_state = await observe_generation_confirmation(page, trace)
                        trace.event("inspection", "skipped")
                        trace.event("finished")
                        await flush_telemetry(reason)
                        return {
                            'diagnostics': trace.report(reason),
                            'navigationReady': True, 'inspectionReady': True,
                            'controls': [], 'visibleCount': 0,
                            'frameCount': len(page.frames), 'inspectedFrames': 0,
                            'scanErrors': 0, 'flowPage': (page.url or '').startswith('https://flow.google.com/'),
                            'projectClicked': project_clicked, 'promptStaged': prompt_staged,
                            'imageAttached': image_attached, 'imageCount': image_count,
                            'settingsInspection': settings_result,
                            'referencesIncluded': reference_result['included'],
                            'referencesVerified': reference_result['verified'],
                            'generateClicked': True, 'confirmationInspection': confirmation_state,
                            'editorControls': [], 'editorFrames': 0, 'editorErrors': 0
                        }
                    trace.event("inspection", "started")
                    # Do not return arbitrary page text or account identifiers.
                    await page.wait_for_timeout(1800)
                    scan = r"""els => {
                        const visible = el => {
                            const r = el.getBoundingClientRect();
                            const st = getComputedStyle(el);
                            return r.width > 0 && r.height > 0 &&
                                st.visibility !== 'hidden' && st.display !== 'none';
                        };
                        const safeLabel = el => {
                            const value = (el.getAttribute('aria-label') ||
                                el.getAttribute('title') || el.innerText || '').trim();
                            const known = [
                                [/^(novo projeto|new project)$/i, 'Novo projeto'],
                                [/^(incluir no comando|add to prompt|include in prompt)$/i, 'Incluir no comando'],
                                [/^(enviar(?: comando)?|gerar(?: vídeo| video)?|send|submit|generate(?: video)?|arrow_forward)$/i, 'Enviar / Gerar vídeo'],
                                [/^(configurações(?: do (?:agente|vídeo|video))?|(?:agent |video )?settings)$/i, 'Configurações'],
                                [/^fazer upload(?:\.\.\.|…)?$/i, 'Fazer upload'],
                                [/^concordo$/i, 'Concordo'],
                                [/^(selecionar projeto|select project)$/i, 'Selecionar projeto']
                            ];
                            return known.find(([pattern]) => pattern.test(value))?.[1] || '';
                        };
                        const candidates = els.filter(visible);
                        return {
                            visibleCount: candidates.length,
                            controls: candidates.map(el => ({
                                role: el.getAttribute('role') || el.tagName.toLowerCase(),
                                label: safeLabel(el)
                            })).filter(item => item.label).slice(0,25)
                        };
                    }"""
                    # Read only metadata of editor inputs, never values or account data.
                    editor_items = []
                    editor_frames = 0
                    editor_errors = 0
                    if payload.get('mode') in ('inspect-editor', 'prepare-draft'):
                        editor_scan = r"""els => {
                            const safe = v => {
                                const t=(v||'').trim();
                                return t.length<=70 && !/@|https?:|token|password|senha/i.test(t) ? t : '';
                            };
                            return els.filter(el => {
                                const r=el.getBoundingClientRect(), st=getComputedStyle(el);
                                return el.type==='file' || (r.width>0 && r.height>0 && st.display!=='none' && st.visibility!=='hidden');
                            }).slice(0,60).map(el => ({
                                role:el.getAttribute('role')||el.tagName.toLowerCase(),
                                label:safe(el.getAttribute('aria-label'))||safe(el.getAttribute('placeholder'))||safe(el.getAttribute('title'))||'',
                                kind:el.type==='file'?'file':el.isContentEditable?'editable':el.tagName.toLowerCase(),
                                accept:el.type==='file'?safe(el.getAttribute('accept')):''
                            }));
                        }"""
                        for editor_frame in page.frames[:8]:
                            try:
                                found = await editor_frame.locator(
                                    'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="listbox"], [role="radio"], [role="switch"]'
                                ).evaluate_all(editor_scan)
                                editor_frames += 1
                                editor_items.extend(found)
                            except Exception:
                                editor_errors += 1
                    all_controls = []
                    total_visible = 0
                    inspected_frames = 0
                    scan_errors = 0
                    for frame in page.frames[:8]:
                        try:
                            found = await frame.locator(
                                'button, [role="button"], a, [tabindex="0"]'
                            ).evaluate_all(scan)
                            inspected_frames += 1
                            total_visible += found.get('visibleCount', 0)
                            all_controls.extend(found.get('controls', []))
                        except Exception:
                            scan_errors += 1
                            continue
                    trace.event("inspection", frames=inspected_frames, frameErrors=scan_errors)
                    trace.event("finished")
                    await flush_telemetry(reason)
                    return {
                        'diagnostics': trace.report(reason),
                        'navigationReady': True, 'inspectionReady': True,
                        'controls': all_controls[:30], 'visibleCount': total_visible,
                        'frameCount': len(page.frames), 'inspectedFrames': inspected_frames,
                        'scanErrors': scan_errors,
                        'flowPage': (page.url or '').startswith('https://flow.google.com/'),
                        'projectClicked': project_clicked, 'promptStaged': prompt_staged, 'imageAttached': image_attached, 'imageCount': image_count, 'settingsInspection': settings_result, 'referencesIncluded': reference_result['included'], 'referencesVerified': reference_result['verified'], 'generateClicked': bool(generation_result and generation_result['clicked']),
                        'editorControls': editor_items[:80],
                        'editorFrames': editor_frames, 'editorErrors': editor_errors
                    }
                await page.goto('https://flow.google.com/', wait_until='domcontentloaded', timeout=30000)
                return {'navigationReady': True}
        except Exception as exc:
            # A failure after clicking Generate is not a navigation failure.
            # Preserve the irreversible click evidence and classify the
            # observation failure without retrying the action.
            reason = str(exc) if str(exc) in REASONS else (
                'flow_generation_response_unconfirmed' if trace.generate_clicked
                else 'navigation_failed'
            )
            trace.event(trace.stage, "error")
            await flush_telemetry(reason)
            raise HTTPException(502, {'code': reason, 'diagnostics': trace.report(reason)})

    def vault_cipher(user_key):
        secret = os.environ.get('MV_FLOW_EXECUTOR_SECRET', '')
        return AESGCM(hashlib.sha256(('historias-google-vault-v1:' + user_key + ':' + secret).encode()).digest())

    async def store_google_cookies(user_key, cookies):
        if not isinstance(cookies, list) or len(cookies) > 500:
            raise HTTPException(400, 'invalid_google_session')
        filtered = [c for c in cookies if isinstance(c, dict) and (
            str(c.get('domain', '')).lstrip('.') == 'google.com' or
            str(c.get('domain', '')).lstrip('.').endswith('.google.com') or
            str(c.get('domain', '')).lstrip('.') == 'labs.google'
        )]
        # Do not overwrite a previously authenticated snapshot with a
        # signed-out or empty browser session.
        if not filtered:
            return 0
        payload = json.dumps(filtered, separators=(',', ':')).encode()
        if len(payload) > 100000:
            raise HTTPException(413, 'google_session_too_large')
        nonce = secrets.token_bytes(12)
        ciphertext = vault_cipher(user_key).encrypt(nonce, payload, user_key.encode())
        await login_vault.put.aio(user_key, base64.b64encode(nonce + ciphertext).decode())
        return len(filtered)

    async def load_google_cookies(user_key):
        stored = await login_vault.get.aio(user_key, None)
        if not stored:
            return []
        try:
            raw = base64.b64decode(stored, validate=True)
            return json.loads(vault_cipher(user_key).decrypt(raw[:12], raw[12:], user_key.encode()))
        except (ValueError, TypeError, KeyError, json.JSONDecodeError):
            raise HTTPException(503, 'google_session_restore_failed') from None

    @api.post('/control')
    async def control(request: Request):
        expected = os.environ.get('MV_FLOW_EXECUTOR_SECRET','')
        if len(expected)<32 or not hmac.compare_digest(request.headers.get('authorization',''), 'Bearer '+expected):
            raise HTTPException(401)
        raw=await request.body()
        if len(raw)>4100000: raise HTTPException(413)
        import json
        body=json.loads(raw)
        action=body.get('action')
        if action=='health': return {'ready':True,'executor':'modal','generationReady':False,'executorRevision':executor_revision,'gitCommit':git_commit,'containerTag':container_tag}
        if action not in ['start','status','verify','save','disconnect','run-test','download-completed']: raise HTTPException(400)
        user_key=body.get('userKey','')
        if not isinstance(user_key,str) or not re.fullmatch('[a-f0-9]{64}',user_key): raise HTTPException(400)
        # No Google identity, cookies or provider credentials enter this dictionary; only scoped session references.
        row=await sessions.get.aio(user_key, None)
        sandbox=None
        if row:
            try:
                sandbox=await modal.Sandbox.from_id.aio(row['id'])
                if row['expires']<=time.time() or await sandbox.poll.aio() is not None:
                    await sandbox.terminate.aio()
                    await sessions.pop.aio(user_key,None)
                    row=None; sandbox=None
            except Exception:
                # Preserve references on transient provider failure; do not launch duplicates.
                raise HTTPException(503,'executor_session_check_failed')
        # A Modal deploy updates the browser image but does not replace an
        # already-running per-user Sandbox. Refresh it before the next robot test.
        # Checkpoint the official Chrome profile first so Google login survives.
        current_image = os.environ.get('MV_FLOW_BROWSER_IMAGE', '')
        if row and action == 'run-test' and row.get('browserImage') != current_image:
            try:
                async with httpx.AsyncClient(timeout=48) as refresh_client:
                    saved = await refresh_client.post(
                        row['url'] + '/rpc',
                        headers={'Authorization':'Bearer ' + row['control']},
                        json={'action':'save'}, timeout=12)
                    if saved.status_code == 200:
                        await store_google_cookies(user_key, saved.json().get('cookies', []))
                    checkpoint = await refresh_client.post(
                        row['url'] + '/rpc',
                        headers={'Authorization':'Bearer ' + row['control']},
                        json={'action':'checkpoint'}, timeout=35)
                    if checkpoint.status_code != 200 or not checkpoint.json().get('profileSaved'):
                        raise RuntimeError('profile_checkpoint_failed')
                await sandbox.terminate.aio()
                await sessions.pop.aio(user_key, None)
                row = None
                sandbox = None
                print('hist_browser_updated_image_restarted', flush=True)
            except Exception:
                print('hist_browser_image_refresh_failed', flush=True)
                return {'active':True,'stage':'browser','generated':False,
                        'detail':'browser_update_pending'}
        if action=='disconnect':
            if row:
                try:
                    async with httpx.AsyncClient(timeout=20) as save_client:
                        saved = await save_client.post(row['url']+'/rpc', headers={'Authorization':'Bearer '+row['control']}, json={'action':'save'}, timeout=18)
                        if saved.status_code == 200:
                            await store_google_cookies(user_key, saved.json().get('cookies', []))
                except Exception:
                    print('hist_google_session_disconnect_save_failed', flush=True)
                try:
                    async with httpx.AsyncClient(timeout=45) as profile_client:
                        checkpoint = await profile_client.post(row['url']+'/rpc',
                            headers={'Authorization':'Bearer '+row['control']},
                            json={'action':'checkpoint'}, timeout=40)
                        if checkpoint.status_code != 200:
                            print('hist_chrome_profile_checkpoint_failed', flush=True)
                except Exception:
                    print('hist_chrome_profile_checkpoint_failed', flush=True)
            if sandbox:
                await sandbox.terminate.aio()
                await sessions.pop.aio(user_key,None)
            return {'active':False}
        if not row and action!='start': return {'active':False}
        async with httpx.AsyncClient(timeout=110, follow_redirects=False) as client:
            if not row:
                view_token=secrets.token_urlsafe(32); control_token=secrets.token_urlsafe(32)
                try:
                    sandbox=await modal.Sandbox.create.aio(
                        'uvicorn','browser:app','--host','0.0.0.0','--port','8000','--no-access-log',
                        app=app, image=modal.Image.from_id(os.environ['MV_FLOW_BROWSER_IMAGE']), workdir='/opt/flow', timeout=3600, idle_timeout=900,
                        cpu=1, memory=2048, encrypted_ports=[8000],
                        secrets=[modal.Secret.from_dict({'VIEW_TOKEN':view_token,'CONTROL_TOKEN':control_token,
                            'PROFILE_ENCRYPTION_KEY':hashlib.sha256(('hist-profile-v1:' + user_key + ':' + os.environ['MV_FLOW_EXECUTOR_SECRET']).encode()).hexdigest()})],
                        volumes={'/persist': modal.Volume.from_name('mv-hist-chrome-' + user_key[:32], create_if_missing=True)})
                    tunnels=await sandbox.tunnels.aio()
                    base=tunnels[8000].url.rstrip('/')
                    row={'id':sandbox.object_id,'url':base,'view':view_token,'control':control_token,'expires':time.time()+3600,'browserImage':os.environ['MV_FLOW_BROWSER_IMAGE']}
                    # Health wait is bounded; a failed boot always closes its sandbox.
                    for attempt in range(65):
                        if await sandbox.poll.aio() is not None: raise RuntimeError('browser_process_stopped')
                        try:
                            response=await client.post(base+'/rpc',headers={'Authorization':'Bearer '+control_token},json={'action':'health'},timeout=2)
                            if response.status_code==200:
                                browser_health = response.json()
                                break
                        except httpx.HTTPError: pass
                        await asyncio.sleep(1)
                    else:
                        print('hist_browser_health_timeout attempts=65', flush=True)
                        raise RuntimeError('browser_start_timeout')
                    cookies=[] if browser_health.get('profileRestored') else await load_google_cookies(user_key)
                    if cookies:
                        response=await client.post(base+'/rpc',headers={'Authorization':'Bearer '+control_token},json={'action':'restore','cookies':cookies})
                        if response.status_code!=200: raise RuntimeError('browser_restore_failed')
                    await sessions.put.aio(user_key,row)
                except Exception as error:
                    # Only a fixed, non-sensitive failure category leaves the executor.
                    # The exception type is useful for Modal logs without exposing
                    # credentials, browser cookies, volume names, or signed URLs.
                    print('hist_browser_start_failed exception_type=' + type(error).__name__, flush=True)
                    if sandbox:
                        try:
                            await sandbox.terminate.aio()
                        except Exception:
                            pass
                    if isinstance(error, RuntimeError) and str(error) in ('browser_process_stopped', 'browser_start_timeout', 'browser_restore_failed'):
                        detail = str(error)
                    else:
                        detail = 'sandbox_creation_failed' if sandbox is None else 'browser_start_failed'
                    raise HTTPException(503, detail) from None
            result={'active':True,'sessionId':row['id'],'expires':int(row['expires']*1000)}
            if action=='start': result['liveViewUrl']=row['url']+'/view#'+row['view']
            if action in ['verify','save','run-test','download-completed']:
                rpc_body = {'action':action}
                if action == 'run-test':
                    rpc_body.update({key:body.get(key) for key in ('prompt','images','imageRightsConfirmed','generateConfirmed')})
                response=await client.post(row['url']+'/rpc',headers={'Authorization':'Bearer '+row['control']},json=rpc_body,timeout=105 if action in ('run-test','download-completed') else 65)
                if response.status_code!=200:
                    if action in ('run-test','download-completed'):
                        # Return a bounded diagnostic code rather than hiding the
                        # browser's 400/409 state as executor_unavailable.
                        try:
                            code = response.json().get('detail')
                        except (ValueError, AttributeError):
                            code = None
                        safe_codes = ('flow_page_not_active','new_project_button_not_found',
                                      'prompt_field_not_unique','prompt_field_not_found','prompt_field_ambiguous','flow_upload_action_not_found',
                                      'invalid_prompt','invalid_images','invalid_image',
                                      'confirmation_required','images_too_large',
                                      'flow_file_chooser_unavailable',
                                      'image_rights_dialog_unresolved','flow_project_not_active',
                                      'flow_download_menu_unavailable','flow_720p_unavailable',
                                      'flow_download_not_completed','flow_download_invalid_mp4',
                                      'flow_video_menu_not_unique','browser_update_pending')
                        return {'active':True,'stage':'browser','generated':False,
                                'detail':code if code in safe_codes else 'browser_robot_step_failed'}
                    raise HTTPException(503,'browser_inspection_failed')
                if len(response.content)>140000: raise HTTPException(503,'browser_inspection_failed')
                payload = response.json()
                if action == 'save':
                    count = await store_google_cookies(user_key, payload.get('cookies', []))
                    result['loginSaved'] = True
                    result['cookieCount'] = count
                else:
                    result.update(payload)
                    if action == 'run-test':
                        if result.get('stage') in (None, '', 'unknown'):
                            result['stage'] = 'browser' if result.get('active') else 'executor'
                        if not result.get('generated') and not result.get('detail'):
                            result['detail'] = 'test_no_diagnostic'
                        print('hist_robot_test_finished stage=' + str(result['stage']) +
                              ' detail=' + str(result.get('detail', 'ok')) +
                              ' events=' + str(len(result.get('events', []))), flush=True)
            return result
    return api
