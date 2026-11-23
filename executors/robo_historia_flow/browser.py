"""Ephemeral, authenticated browser. Login cookies persist only in the app's encrypted vault."""
import asyncio
import hmac
import os
import subprocess
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import HTMLResponse, Response
from playwright.async_api import async_playwright

ALLOWED = ('google.com', 'labs.google', 'gstatic.com', 'googleapis.com', 'googleusercontent.com', 'recaptcha.net', 'googlevideo.com')

def allowed(url):
    parsed = urlsplit(url)
    return parsed.scheme == 'https' and any(parsed.hostname == host or (parsed.hostname or '').endswith('.' + host) for host in ALLOWED)

def authorize(request, variable):
    expected = os.environ.get(variable, '')
    if len(expected) < 32 or not hmac.compare_digest(request.headers.get('authorization', ''), 'Bearer ' + expected):
        raise HTTPException(401)

@asynccontextmanager
async def lifespan(app):
    # Chrome starts as an independent OS process; Playwright only attaches
    # afterward to provide the authenticated remote screen and input.
    display = subprocess.Popen(['Xvfb', ':99', '-screen', '0', '1280x900x24'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.environ['DISPLAY'] = ':99'
    os.environ['LANG'] = 'pt_BR.UTF-8'
    await asyncio.sleep(.5)
    chrome = subprocess.Popen([
        '/usr/bin/google-chrome-stable', '--no-sandbox', '--disable-dev-shm-usage',
        '--no-first-run', '--no-default-browser-check', '--window-size=1280,900',
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=9222',
        '--user-data-dir=/persist/chrome-profile', 'https://flow.google.com/'
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        async with async_playwright() as pw:
            browser = None
            for _ in range(40):
                if chrome.poll() is not None:
                    raise RuntimeError('chrome_process_exited')
                try:
                    browser = await pw.chromium.connect_over_cdp('http://127.0.0.1:9222', timeout=1500)
                    break
                except Exception:
                    await asyncio.sleep(.5)
            if browser is None:
                raise RuntimeError('chrome_cdp_not_ready')
            try:
                context = browser.contexts[0]
                async def guard(route):
                    if allowed(route.request.url): await route.continue_()
                    else: await route.abort()
                await context.route('**/*', guard)
                app.state.context = context
                app.state.page = context.pages[0] if context.pages else await context.new_page()
                app.state.lock = asyncio.Lock()
                yield
            finally:
                await browser.close()  # Disconnect the controller, not the Chrome process.
    finally:
        chrome.terminate()
        try:
            await asyncio.to_thread(chrome.wait, timeout=5)
        except subprocess.TimeoutExpired:
            chrome.kill()
        display.terminate()

app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

@app.middleware('http')
async def private_headers(request, call_next):
    response = await call_next(request)
    response.headers.update({'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff', 'Permissions-Policy':'camera=(), microphone=(), geolocation=()'})
    return response

def active_page():
    pages = [p for p in app.state.context.pages if not p.is_closed()]
    if not pages: raise HTTPException(410)
    return pages[-1]

@app.get('/view')
async def view():
    return HTMLResponse(Path('/opt/flow/view.html').read_text(), headers={'Content-Security-Policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'; frame-ancestors https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev http://localhost:3000"})

@app.get('/screenshot')
async def screenshot(request: Request):
    authorize(request, 'VIEW_TOKEN')
    async with app.state.lock:
        return Response(await active_page().screenshot(type='jpeg', quality=65), media_type='image/jpeg')

@app.post('/input')
async def remote_input(request: Request):
    authorize(request, 'VIEW_TOKEN')
    raw = await request.body()
    if len(raw) > 20000: raise HTTPException(413)
    import json
    body = json.loads(raw)
    async with app.state.lock:
        page = active_page()
        kind = body.get('kind')
        if kind == 'click':
            x, y = body.get('x'), body.get('y')
            if not isinstance(x, (int,float)) or not isinstance(y, (int,float)) or not (0 <= x <= 1280 and 0 <= y <= 900): raise HTTPException(400)
            await page.mouse.click(x,y)
        elif kind == 'text':
            text = body.get('text')
            if not isinstance(text,str) or len(text) > 4000: raise HTTPException(400)
            await page.keyboard.insert_text(text)
        elif kind == 'key':
            if body.get('key') not in ['Enter','Tab','Backspace','Escape','ArrowDown','ArrowUp','ArrowLeft','ArrowRight','ControlOrMeta+A']: raise HTTPException(400)
            await page.keyboard.press(body['key'])
        elif kind == 'scroll':
            delta = body.get('delta')
            if not isinstance(delta,(int,float)) or abs(delta)>2000: raise HTTPException(400)
            await page.mouse.wheel(0,delta)
        else: raise HTTPException(400)
    return {'ok':True}

@app.post('/rpc')
async def rpc(request: Request):
    authorize(request, 'CONTROL_TOKEN')
    raw = await request.body()
    if len(raw)>4100000: raise HTTPException(413)
    import json
    body=json.loads(raw)
    async with app.state.lock:
        action=body.get('action')
        if action == 'run-test':
            import base64
            import re
            from flow_diagnostics import FlowDiagnostics, wait_for_images, include_references, click_generate_arrow
            prompt = body.get('prompt')
            images = body.get('images', [])
            if not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 4000:
                raise HTTPException(400, 'invalid_prompt')
            if not isinstance(images, list) or len(images) > 3 or body.get('generateConfirmed') is not True:
                raise HTTPException(400, 'invalid_test_request')
            if images and body.get('imageRightsConfirmed') is not True:
                raise HTTPException(400, 'image_rights_confirmation_required')
            files = []
            for index, item in enumerate(images):
                if not isinstance(item, dict) or item.get('mime') not in ('image/png','image/jpeg','image/webp'):
                    raise HTTPException(400, 'invalid_image')
                try:
                    raw_image = base64.b64decode(item['data'], validate=True)
                except (ValueError, TypeError, KeyError):
                    raise HTTPException(400, 'invalid_image')
                mime = item['mime']
                valid = (mime == 'image/png' and raw_image.startswith(bytes.fromhex('89504e470d0a1a0a'))) or (mime == 'image/jpeg' and raw_image.startswith(bytes.fromhex('ffd8ff'))) or (mime == 'image/webp' and raw_image.startswith(b'RIFF') and raw_image[8:12] == b'WEBP')
                if not valid: raise HTTPException(400, 'invalid_image')
                files.append({'name': 'historia-img'+str(index+1)+'.'+{'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime], 'mimeType':mime,'buffer':raw_image})
            if sum(len(item['buffer']) for item in files)>2500000:
                raise HTTPException(413, 'images_too_large')
            page = active_page()
            if not page.url.startswith('https://flow.google.com/'):
                raise HTTPException(409, 'flow_page_not_active')
            if not page.url.startswith('https://flow.google.com/project/'):
                created = False
                for frame in page.frames[:8]:
                    btn = frame.get_by_role('button', name=re.compile(r'novo projeto|new project', re.I))
                    if await btn.count()==1 and await btn.is_visible():
                        await btn.click(timeout=8000)
                        created = True
                        break
                if not created: raise HTTPException(409, 'new_project_button_not_found')
                await page.wait_for_timeout(2200)
            if not page.url.startswith('https://flow.google.com/project/'):
                raise HTTPException(409, 'flow_project_not_active')
            matches = []
            for frame in page.frames[:8]:
                loc = frame.locator('[role="textbox"][data-placeholder], [role="textbox"][aria-label], [contenteditable="true"][data-placeholder], [contenteditable="true"][aria-label], [contenteditable="true"][placeholder]')
                for idx in range(min(await loc.count(),30)):
                    field = loc.nth(idx)
                    if await field.is_visible():
                        label = await field.evaluate("e => [e.getAttribute('aria-label'),e.getAttribute('data-placeholder'),e.getAttribute('placeholder')].filter(Boolean).join(' ')")
                        if re.search(r'o que você quer criar|what do you want to create',label or '',re.I):
                            matches.append(field)
            if len(matches)!=1: raise HTTPException(409, 'prompt_field_not_unique')
            field = matches[0]
            await field.fill(prompt.strip(), timeout=8000)
            if files:
                chooser_done = False
                for frame in page.frames[:8]:
                    file_inputs = frame.locator('input[type="file"]')
                    if await file_inputs.count() == 1:
                        await file_inputs.set_input_files(files, timeout=12000)
                        chooser_done = True
                        break
                if not chooser_done:
                    for frame in page.frames[:8]:
                        upload = frame.get_by_role('button', name=re.compile('fazer upload|upload', re.I))
                        if await upload.count() == 1 and await upload.is_visible():
                            async with page.expect_file_chooser(timeout=6000) as chooser_info:
                                await upload.click(timeout=5000)
                            await (await chooser_info.value).set_files(files, timeout=12000)
                            chooser_done = True
                            break
                if not chooser_done: raise HTTPException(409, 'upload_control_not_found')
                trace = FlowDiagnostics(None, 'prepare-draft', 'historias')
                await wait_for_images(page, files, trace)
                references = await include_references(page, files, field, trace)
                if not references.get('verified'):
                    return {'stage':'images_not_verified', 'generated':False}
            else:
                trace = FlowDiagnostics(None, 'click-generate', 'historias')
            generated = await click_generate_arrow(page, trace)
            return {'stage':'generate_attempted' if generated.get('clicked') else 'generate_not_clicked',
                    'generated':generated.get('clicked') is True,
                    'detail':generated.get('errorCode')}
        if action=='restore':
            cookies=body.get('cookies',[])
            if not isinstance(cookies,list) or len(cookies)>500: raise HTTPException(400)
            clean=[]
            for cookie in cookies:
                if not isinstance(cookie,dict): raise HTTPException(400)
                domain=str(cookie.get('domain','')).lstrip('.')
                if domain=='google.com' or domain.endswith('.google.com') or domain=='labs.google':
                    clean.append({key:value for key,value in cookie.items() if key in ['name','value','domain','path','expires','httpOnly','secure','sameSite']})
            await app.state.context.add_cookies(clean)
            await app.state.page.goto('https://flow.google.com/',wait_until='domcontentloaded',timeout=45000)
            return {'restored':True}
        if action not in ['verify','save']: raise HTTPException(400)
        pages=[p for p in app.state.context.pages if not p.is_closed()]
        page=next((p for p in reversed(pages) if urlsplit(p.url).hostname in ['flow.google.com','labs.google']),active_page())
        observed=await page.evaluate(Path('/opt/flow/inspection.js').read_text())
        result={'observed':observed}
        if action=='save':
            # Only the trusted controller can retrieve cookies; the view token cannot.
            result['cookies']=await app.state.context.cookies()
        return result
, re.I)), frame.get_by_role('button',name=re.compile(r'fazer upload|upload',re.I))):
                        for idx in range(min(await locator.count(),12)):
                            candidate = locator.nth(idx)
                            if not await candidate.is_visible(): continue
                            try:
                                async with page.expect_file_chooser(timeout=3500) as chooser_info:
                                    await candidate.click(timeout=3500)
                                await (await chooser_info.value).set_files(files,timeout=12000)
                                chooser_done=True
                                break
                            except Exception: pass
                        if chooser_done: break
                    if chooser_done: break
                if not chooser_done:
                    for frame in page.frames[:8]:
                        file_inputs=frame.locator('input[type="file"]')
                        if await file_inputs.count()==1:
                            await file_inputs.set_input_files(files,timeout=12000)
                            chooser_done=True
                            break
                if not chooser_done: raise HTTPException(409, 'upload_control_not_found')
                trace = FlowDiagnostics(None, 'prepare-draft','historias')
                await wait_for_images(page,files,trace)
                references = await include_references(page,files,field,trace)
                if not references.get('verified'):
                    return {'stage':'images_not_verified','generated':False}
            else:
                trace = FlowDiagnostics(None, 'click-generate','historias')
            generated = await click_generate_arrow(page,trace)
            return {'stage':'generate_attempted' if generated.get('clicked') else 'generate_not_clicked','generated':generated.get('clicked') is True,'detail':generated.get('errorCode')}
        if action=='health': return {'ready':True}
        if action=='restore':
            cookies=body.get('cookies',[])
            if not isinstance(cookies,list) or len(cookies)>500: raise HTTPException(400)
            clean=[]
            for cookie in cookies:
                if not isinstance(cookie,dict): raise HTTPException(400)
                domain=str(cookie.get('domain','')).lstrip('.')
                if domain=='google.com' or domain.endswith('.google.com') or domain=='labs.google':
                    clean.append({key:value for key,value in cookie.items() if key in ['name','value','domain','path','expires','httpOnly','secure','sameSite']})
            await app.state.context.add_cookies(clean)
            await app.state.page.goto('https://flow.google.com/',wait_until='domcontentloaded',timeout=45000)
            return {'restored':True}
        if action not in ['verify','save']: raise HTTPException(400)
        pages=[p for p in app.state.context.pages if not p.is_closed()]
        page=next((p for p in reversed(pages) if urlsplit(p.url).hostname in ['flow.google.com','labs.google']),active_page())
        observed=await page.evaluate(Path('/opt/flow/inspection.js').read_text())
        result={'observed':observed}
        if action=='save':
            # Only the trusted controller can retrieve cookies; the view token cannot.
            result['cookies']=await app.state.context.cookies()
        return result
