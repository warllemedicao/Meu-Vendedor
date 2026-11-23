"""Ephemeral, authenticated browser. Login cookies persist only in the app's encrypted vault."""
import asyncio
import hmac
import os
import subprocess
import io
import tarfile
import hashlib
import secrets
import base64
import re
from contextlib import asynccontextmanager
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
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

PROFILE_DIR = Path('/tmp/historias-chrome-profile')
PROFILE_BACKUP = Path('/persist/chrome-profile.enc')

def profile_cipher():
    secret = os.environ.get('PROFILE_ENCRYPTION_KEY', '')
    if len(secret) < 32:
        raise RuntimeError('profile_encryption_key_missing')
    return AESGCM(hashlib.sha256(secret.encode()).digest())

def restore_profile():
    if not PROFILE_BACKUP.is_file():
        return
    raw = PROFILE_BACKUP.read_bytes()
    data = profile_cipher().decrypt(raw[:12], raw[12:], b'historias-chrome-profile-v1')
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        archive.extractall(PROFILE_DIR, filter='data')

def save_profile():
    if not Path('/persist').is_dir():
        raise RuntimeError('profile_volume_missing')
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode='w:gz') as archive:
        for item in PROFILE_DIR.iterdir():
            if item.name not in ('SingletonLock', 'SingletonSocket', 'SingletonCookie') and not item.is_symlink():
                archive.add(item, arcname=item.name, recursive=True)
    nonce = secrets.token_bytes(12)
    encrypted = nonce + profile_cipher().encrypt(nonce, output.getvalue(), b'historias-chrome-profile-v1')
    temp = PROFILE_BACKUP.with_suffix('.pending')
    temp.write_bytes(encrypted)
    temp.replace(PROFILE_BACKUP)

@asynccontextmanager
async def lifespan(app):
    # Chrome starts as an independent OS process; Playwright only attaches
    # afterward to provide the authenticated remote screen and input.
    display = subprocess.Popen(['Xvfb', ':99', '-screen', '0', '1280x900x24'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.environ['DISPLAY'] = ':99'
    os.environ['LANG'] = 'pt_BR.UTF-8'
    await asyncio.sleep(.5)
    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    app.state.profile_restored = PROFILE_BACKUP.is_file()
    restore_profile()
    chrome = subprocess.Popen([
        '/usr/bin/google-chrome-stable', '--no-sandbox', '--disable-dev-shm-usage',
        '--no-first-run', '--no-default-browser-check', '--window-size=1280,900',
        '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=9222',
        '--user-data-dir=' + str(PROFILE_DIR), 'https://flow.google.com/'
    ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    app.state.chrome_process = chrome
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
                # Deterministic 90% page zoom. Ctrl+- was not verified and can
                # be ignored when the remote Chrome window lacks focus.
                zoom_script = """(() => {
                  const apply = () => {
                    if (document.documentElement) document.documentElement.style.setProperty('zoom', '90%', 'important');
                  };
                  apply();
                  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, {once:true});
                })();"""
                await context.add_init_script(script=zoom_script)
                await app.state.page.evaluate(zoom_script)
                def attach_zoom(page):
                    page.on('domcontentloaded', lambda: asyncio.create_task(page.evaluate(zoom_script)))
                for existing_page in context.pages:
                    attach_zoom(existing_page)
                context.on('page', attach_zoom)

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

async def run_trained_flow(page, body):
    from flow_diagnostics import FlowDiagnostics, inspect_settings, click_generate_arrow, observe_generation_confirmation, include_references, wait_for_images
    prompt=body.get('prompt')
    images=body.get('images',[])
    if not isinstance(prompt,str) or not 1<=len(prompt.strip())<=4000: raise HTTPException(400,'invalid_prompt')
    if not isinstance(images,list) or len(images)>3: raise HTTPException(400,'invalid_images')
    if body.get('generateConfirmed') is not True or body.get('imageRightsConfirmed') is not True: raise HTTPException(400,'confirmation_required')
    image_files=[]
    for index,item in enumerate(images):
        if not isinstance(item,dict) or item.get('mime') not in ('image/png','image/jpeg','image/webp'): raise HTTPException(400,'invalid_image')
        try: data=base64.b64decode(item.get('data',''),validate=True)
        except (ValueError,TypeError): raise HTTPException(400,'invalid_image')
        mime=item['mime']
        if not data or not {'image/png':data.startswith(bytes.fromhex('89504e470d0a1a0a')),'image/jpeg':data.startswith(bytes.fromhex('ffd8ff')),'image/webp':data.startswith(b'RIFF') and data[8:12]==b'WEBP'}[mime]: raise HTTPException(400,'invalid_image')
        image_files.append({'name':'historia-'+str(index+1)+'.'+{'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime],'mimeType':mime,'buffer':data})
    if sum(len(x['buffer']) for x in image_files)>2500000: raise HTTPException(413,'images_too_large')
    trace=FlowDiagnostics(None,'prepare-draft','hist-chrome')
    if not page.url.startswith('https://flow.google.com/'): raise HTTPException(409,'flow_page_not_active')
    if not page.url.startswith('https://flow.google.com/project/'):
        clicked=False
        for frame in page.frames[:8]:
            button=frame.get_by_role('button',name=re.compile('novo projeto|new project',re.I))
            if await button.count()==1 and await button.is_visible():
                await button.click(timeout=8000)
                clicked=True
                break
        if not clicked: raise HTTPException(409,'new_project_button_not_found')
        await page.wait_for_timeout(2200)
    fields=[]
    for frame in page.frames[:8]:
        locator=frame.locator('[role="textbox"][data-placeholder], [role="textbox"][aria-label], [contenteditable="true"][data-placeholder], [contenteditable="true"][aria-label], [contenteditable="true"][placeholder]')
        for idx in range(min(await locator.count(),30)):
            field=locator.nth(idx)
            if not await field.is_visible(): continue
            metadata=await field.evaluate("el => [el.getAttribute('aria-label'),el.getAttribute('data-placeholder'),el.getAttribute('placeholder')].filter(Boolean).join(' ')")
            if re.search('o que você quer criar|what do you want to create',metadata or '',re.I): fields.append(field)
    if len(fields)!=1: raise HTTPException(409,'prompt_field_not_unique')
    await fields[0].fill(prompt.strip(),timeout=8000)
    if image_files:
        async def upload():
            for frame in page.frames[:8]:
                buttons=frame.get_by_role('button',name=re.compile('fazer upload|upload',re.I))
                for idx in range(min(await buttons.count(),12)):
                    button=buttons.nth(idx)
                    if not await button.is_visible(): continue
                    async with page.expect_file_chooser(timeout=3500) as chooser_info:
                        await button.click(timeout=3500)
                    await (await chooser_info.value).set_files(image_files,timeout=12000)
                    return True
            return False
        uploaded=await upload()
        if not uploaded:
            for frame in page.frames[:8]:
                for selector in ('button[aria-label*="Adicionar"]','button[aria-label*="Add"]','button[title*="Adicionar"]','button[title*="Add"]'):
                    button=frame.locator(selector)
                    if await button.count()==1 and await button.is_visible():
                        await button.click(timeout=4000)
                        break
            await page.wait_for_timeout(500)
            uploaded=await upload()
        if not uploaded: raise HTTPException(409,'flow_upload_action_not_found')
        for _ in image_files:
            accepted=False
            for attempt in range(12):
                for frame in page.frames[:8]:
                    dialog=frame.get_by_text('Direitos de uso desta imagem',exact=False)
                    if await dialog.count() and await dialog.first.is_visible():
                        agree=frame.get_by_role('button',name=re.compile('Concordo',re.I))
                        if await agree.count()==1 and await agree.is_visible():
                            await agree.click(timeout=5000)
                            accepted=True
                        break
                if accepted: break
                await page.wait_for_timeout(350)
            if not accepted: break
        await wait_for_images(page,image_files,trace)
        references=await include_references(page,image_files,fields[0],trace)
    else: references={'verified':True}
    settings=await inspect_settings(page,trace)
    if settings.get('vertical916') is not True or settings.get('singleOutput') is not True or settings.get('errorCode'):
        return {'stage':'settings','generated':False,'detail':'settings_not_verified'}
    generation=await click_generate_arrow(page,trace)
    if not generation.get('clicked'):
        return {'stage':'generation','generated':False,'detail':generation.get('errorCode') or 'generate_not_clicked'}
    await observe_generation_confirmation(page,trace)
    return {'stage':'generation','generated':True,'referencesVerified':references.get('verified',False)}

@app.post('/rpc')
async def rpc(request: Request):
    authorize(request, 'CONTROL_TOKEN')
    raw = await request.body()
    if len(raw)>4100000: raise HTTPException(413)
    import json
    body=json.loads(raw)
    async with app.state.lock:
        action=body.get('action')
        if action=='health': return {'ready':True,'pageZoom':'90%','profileRestored':app.state.profile_restored}
        if action=='checkpoint':
            chrome = app.state.chrome_process
            if chrome.poll() is None:
                chrome.terminate()
                await asyncio.to_thread(chrome.wait, timeout=12)
            await asyncio.to_thread(save_profile)
            return {'profileSaved':True}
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
        if action=='run-test':
            return await run_trained_flow(active_page(),body)
        if action not in ['verify','save']: raise HTTPException(400)
        pages=[p for p in app.state.context.pages if not p.is_closed()]
        page=next((p for p in reversed(pages) if urlsplit(p.url).hostname in ['flow.google.com','labs.google']),active_page())
        observed=await page.evaluate(Path('/opt/flow/inspection.js').read_text())
        result={'observed':observed}
        if action=='save':
            # Only the trusted controller can retrieve cookies; the view token cannot.
            result['cookies']=await app.state.context.cookies()
        return result
,re.I)),
                                frame.get_by_role('button',name=re.compile(r'fazer upload|upload',re.I)),
                                frame.get_by_text(re.compile(r'^\\s*Upload\\s*
async def rpc(request: Request):
    authorize(request, 'CONTROL_TOKEN')
    raw = await request.body()
    if len(raw)>140000: raise HTTPException(413)
    import json
    body=json.loads(raw)
    async with app.state.lock:
        action=body.get('action')
        if action=='health': return {'ready':True,'pageZoom':'90%','profileRestored':app.state.profile_restored}
        if action=='checkpoint':
            chrome = app.state.chrome_process
            if chrome.poll() is None:
                chrome.terminate()
                await asyncio.to_thread(chrome.wait, timeout=12)
            await asyncio.to_thread(save_profile)
            return {'profileSaved':True}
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
,re.I))):
                    for idx in range(min(await locator.count(),12)):
                        button=locator.nth(idx)
                        if not await button.is_visible():
                            continue
                        try:
                            async with page.expect_file_chooser(timeout=3500) as chooser_info:
                                await button.click(timeout=3500)
                            chooser=await chooser_info.value
                            await chooser.set_files(image_files,timeout=12000)
                            return True
                        except Exception:
                            for upload_frame in page.frames[:8]:
                                file_inputs=upload_frame.locator('input[type="file"]')
                                if await file_inputs.count()==1:
                                    await file_inputs.set_input_files(image_files,timeout=12000)
                                    return True
                            raise HTTPException(409,'flow_file_chooser_unavailable')
            return False
        uploaded=await upload()
        if not uploaded:
            for frame in page.frames[:8]:
                for selector in ('button[aria-label*="Adicionar"]','button[aria-label*="Add"]','button[title*="Adicionar"]','button[title*="Add"]'):
                    trigger=frame.locator(selector)
                    if await trigger.count()==1 and await trigger.is_visible():
                        await trigger.click(timeout=4000)
                        break
            await page.wait_for_timeout(500)
            uploaded=await upload()
        if not uploaded:
            raise HTTPException(409,'flow_upload_action_not_found')
        for _ in image_files:
            accepted=False
            for attempt in range(12):
                for frame in page.frames[:8]:
                    dialog=frame.get_by_text('Direitos de uso desta imagem',exact=False)
                    if await dialog.count() and await dialog.first.is_visible():
                        agree=frame.get_by_role('button',name=re.compile(r'^\\s*Concordo\\s*
async def rpc(request: Request):
    authorize(request, 'CONTROL_TOKEN')
    raw = await request.body()
    if len(raw)>140000: raise HTTPException(413)
    import json
    body=json.loads(raw)
    async with app.state.lock:
        action=body.get('action')
        if action=='health': return {'ready':True,'pageZoom':'90%','profileRestored':app.state.profile_restored}
        if action=='checkpoint':
            chrome = app.state.chrome_process
            if chrome.poll() is None:
                chrome.terminate()
                await asyncio.to_thread(chrome.wait, timeout=12)
            await asyncio.to_thread(save_profile)
            return {'profileSaved':True}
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
,re.I))
                        if await agree.count()==1 and await agree.is_visible():
                            await agree.click(timeout=5000)
                            accepted=True
                        break
                if accepted:
                    break
                await page.wait_for_timeout(350)
            if not accepted:
                break
        await wait_for_images(page,image_files,trace)
        references=await include_references(page,image_files,fields[0],trace)
    else:
        references={'verified':True,'included':False,'errorCode':None}
    settings=await inspect_settings(page,trace)
    if settings.get('vertical916') is not True or settings.get('singleOutput') is not True or settings.get('errorCode'):
        return {'stage':'settings','generated':False,'detail':'settings_not_verified'}
    # User explicitly confirmed that generation may consume credits.
    generation=await click_generate_arrow(page,trace)
    if not generation.get('clicked'):
        return {'stage':'generation','generated':False,'detail':generation.get('errorCode') or 'generate_not_clicked'}
    await observe_generation_confirmation(page,trace)
    return {'stage':'generation','generated':True,'referencesVerified':references.get('verified',False)}

@app.post('/rpc')
async def rpc(request: Request):
    authorize(request, 'CONTROL_TOKEN')
    raw = await request.body()
    if len(raw)>140000: raise HTTPException(413)
    import json
    body=json.loads(raw)
    async with app.state.lock:
        action=body.get('action')
        if action=='health': return {'ready':True,'pageZoom':'90%','profileRestored':app.state.profile_restored}
        if action=='checkpoint':
            chrome = app.state.chrome_process
            if chrome.poll() is None:
                chrome.terminate()
                await asyncio.to_thread(chrome.wait, timeout=12)
            await asyncio.to_thread(save_profile)
            return {'profileSaved':True}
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
