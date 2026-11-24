"""Only the new História Flow video-settings navigation.

Keeps the trained app.py and all image-reference selectors byte-identical.
Flow UI shown in 23 Nov screenshots:
Agent settings -> Video defaults -> 9:16 -> Back -> Back.
Does not select a model, image settings, response count, or click Generate.
"""
import re

VIDEO_EVENTS = frozenset({
    "story_video_settings_opened",
    "story_video_tab_opened",
    "story_video_never_clicked",
    "story_video_never_verified",
    "story_video_ratio_clicked",
    "story_video_ratio_verified",
    "story_video_back_to_agent",
    "story_video_back_to_composer",
})

AGENT_TITLE = re.compile(r"^\s*(?:Configurações do agente|Agent settings)\s*$", re.I)
VIDEO_TITLE = re.compile(r"^\s*(?:Padrões de vídeo|Video defaults|Video settings)\s*$", re.I)


async def _visible_items(locator, limit=16):
    result = []
    for idx in range(min(await locator.count(), limit)):
        item = locator.nth(idx)
        if await item.is_visible() and await item.is_enabled():
            result.append(item)
    return result


async def _heading(page, pattern, *, attempts=24):
    for _ in range(attempts):
        matches = []
        for frame in page.frames[:8]:
            for item in await _visible_items(frame.get_by_text(pattern), limit=15):
                matches.append((frame, item))
        if len(matches) == 1:
            return matches[0]
        # Transitions can momentarily show both old and new headings.
        # Retry instead of treating a transient overlap as a final failure.
        await page.wait_for_timeout(250)
    raise RuntimeError("flow_settings_panel_not_found")


async def _open_agent_settings(page, prompt_control, show_red_click, record_event):
    # The existing trained method selects the settings button near the composer.
    found = []
    prompt_handle = await prompt_control.element_handle()
    for frame in page.frames[:8]:
        buttons = frame.get_by_role("button", name=re.compile(
            r"configurações do agente|agent settings|configurações|settings", re.I))
        for control in await _visible_items(buttons):
            try:
                distance = await control.evaluate("""(el, prompt) => {
                    const a=el.getBoundingClientRect(),b=prompt.getBoundingClientRect();
                    return Math.hypot(a.right-b.right,a.bottom-b.bottom);
                }""", prompt_handle, timeout=1200)
                found.append((distance, control))
            except Exception:
                continue
    if not found:
        raise RuntimeError("flow_settings_button_not_found")
    found.sort(key=lambda x: x[0])
    if len(found) > 1 and found[1][0]-found[0][0] < 40:
        raise RuntimeError("flow_settings_button_ambiguous")
    button = found[0][1]
    await show_red_click(page, button, "click_settings")
    await button.click(timeout=4000)
    record_event("story_video_settings_opened")


async def _option(frame, name):
    # Prefer accessible radio/button semantics; fallback to the label's own
    # clickable ancestor. Do not click by absolute screen coordinates.
    pattern = re.compile(r"^\s*" + re.escape(name) + r"\s*$", re.I)
    for role in ("radio", "button"):
        found = await _visible_items(frame.get_by_role(role, name=pattern))
        if len(found) == 1:
            return found[0]
        if len(found) > 1:
            raise RuntimeError("flow_settings_option_not_found")
    labels = await _visible_items(frame.get_by_text(pattern))
    if len(labels) != 1:
        raise RuntimeError("flow_settings_option_not_found")
    for xpath in ('xpath=ancestor::button[1]', 'xpath=ancestor::*[@role="radio" or @role="button"][1]'):
        candidate = labels[0].locator(xpath)
        if await candidate.count() == 1 and await candidate.is_visible():
            return candidate
    return labels[0]


async def _confirmed_selected(item, alternate=None):
    """Use real accessibility state, then a bounded visual segmented-control check.

    Never assume a click changed the ratio. CSS is compared only between the
    9:16 and 16:9 options of the same panel, not the embedded viewer size.
    """
    try:
        alt_handle = await alternate.element_handle() if alternate is not None else None
        return await item.evaluate("""(node, other) => {
            const control = e => e?.closest('button,[role="radio"],[role="button"],[role="tab"]') || e;
            const el = control(node), alt = control(other);
            const explicit = n => {
                for (const a of ['aria-checked','aria-pressed','aria-selected']) {
                    if (n?.hasAttribute(a)) return n.getAttribute(a)==='true';
                }
                if (n?.hasAttribute('data-state')) {
                    const v=n.getAttribute('data-state');
                    if (v==='checked'||v==='active'||v==='selected') return true;
                    if (v==='unchecked'||v==='inactive'||v==='unselected') return false;
                }
                return null;
            };
            const v=explicit(el);
            if (v!==null) return v;
            if (!alt) return null;
            const otherState=explicit(alt);
            if (otherState!==null) return !otherState;
            const a=getComputedStyle(el), b=getComputedStyle(alt);
            if (a.backgroundColor!==b.backgroundColor &&
                a.backgroundColor!=='rgba(0, 0, 0, 0)' &&
                a.backgroundColor!=='transparent') return true;
            return null;
        }""", alt_handle, timeout=2000)
    except Exception:
        return None


async def _video_defaults_row(frame):
    rows = await _visible_items(frame.get_by_role(
        "button", name=re.compile(r"Padrões de vídeo|Video defaults|Video settings", re.I)))
    if len(rows) == 1:
        return rows[0]
    if len(rows) > 1:
        raise RuntimeError("flow_settings_option_not_found")
    labels = await _visible_items(frame.get_by_text(VIDEO_TITLE))
    if len(labels) != 1:
        raise RuntimeError("flow_settings_option_not_found")
    for xpath in ('xpath=ancestor::button[1]', 'xpath=ancestor::*[@role="button"][1]'):
        parent = labels[0].locator(xpath)
        if await parent.count() == 1 and await parent.is_visible():
            return parent
    raise RuntimeError("flow_settings_option_not_found")


async def _video_option_scope(title):
    """Limit 9:16 discovery to the video-settings sidebar, not media gallery.

    Uploaded images can also display a '9:16' badge in the project behind the
    settings panel, so searching the whole browser frame is ambiguous.
    """
    for depth in range(1, 9):
        root = title.locator("xpath=ancestor::*[" + str(depth) + "]")
        if await root.count() != 1:
            continue
        proportions = root.get_by_text(re.compile(
            r"^\s*(?:Proporção|Aspect ratio)\s*$", re.I))
        video_option = root.get_by_text(re.compile(r"^\s*9:16\s*$"))
        if await proportions.count() and await video_option.count():
            return root
    raise RuntimeError("flow_settings_option_not_found")


async def _click_back(page, frame, title, show_red_click):
    buttons = await _visible_items(frame.get_by_role(
        "button", name=re.compile(r"^\s*(?:Voltar|Back)\s*$", re.I)))
    if len(buttons) == 1:
        target = buttons[0]
    elif len(buttons) > 1:
        raise RuntimeError("flow_settings_option_not_found")
    else:
        # Icon-only arrow in the header. Identify it by its position relative
        # to the heading within a shared parent; never use fixed coordinates.
        marked = await title.evaluate("""el => {
            const title=el.getBoundingClientRect();
            for (let node=el.parentElement, depth=0; node && depth<6; node=node.parentElement,depth++) {
                const candidates=[...node.querySelectorAll('button,[role="button"]')].filter(b=>{
                    const r=b.getBoundingClientRect();
                    return r.width>=16&&r.width<=72&&r.height>=16&&r.height<=72 &&
                        title.left-r.right>=-5 && title.left-r.right<=90 &&
                        Math.abs((r.top+r.bottom)/2-(title.top+title.bottom)/2)<40;
                });
                if (candidates.length===1) {
                    candidates[0].setAttribute('data-mv-story-video-back','1');
                    return true;
                }
            }
            return false;
        }""", timeout=2500)
        if not marked:
            raise RuntimeError("flow_settings_option_not_found")
        target = frame.locator('[data-mv-story-video-back="1"]')
        if await target.count() != 1:
            raise RuntimeError("flow_settings_option_not_found")
    try:
        await show_red_click(page, target, "click_settings")
        await target.click(timeout=4000)
    finally:
        try:
            marked = frame.locator('[data-mv-story-video-back="1"]')
            if await marked.count() == 1:
                await marked.evaluate("(el)=>el.removeAttribute('data-mv-story-video-back')")
        except Exception:
            pass


async def configure_story_video_settings(page, prompt_control):
    """Click and verify Nunca, set only video 9:16, then return twice."""
    from app import record_event, show_red_click

    try:
        frame, agent_title = await _heading(page, AGENT_TITLE, attempts=1)
    except RuntimeError:
        await _open_agent_settings(page, prompt_control, show_red_click, record_event)
        frame, agent_title = await _heading(page, AGENT_TITLE)

    # Required step: explicitly click Nunca even when it already looks selected.
    # Never select Sempre. Verify the resulting control state before continuing.
    never = await _option(frame, "Nunca")
    always = await _option(frame, "Sempre")
    await show_red_click(page, never, "click_settings")
    await never.click(timeout=4000)
    record_event("story_video_never_clicked")
    for _ in range(8):
        if await _confirmed_selected(never, always) is True:
            record_event("story_video_never_verified")
            break
        await page.wait_for_timeout(250)
    else:
        raise RuntimeError("flow_settings_never_unverified")

    video_row = await _video_defaults_row(frame)
    await show_red_click(page, video_row, "click_settings")
    await video_row.click(timeout=4000)
    record_event("story_video_tab_opened")

    video_frame, video_title = await _heading(page, VIDEO_TITLE)
    video_scope = await _video_option_scope(video_title)
    ratio = await _option(video_scope, "9:16")
    other_ratio = await _option(video_scope, "16:9")
    # Click 9:16 explicitly as instructed, even if it already seems active.
    await show_red_click(page, ratio, "click_settings")
    await ratio.click(timeout=4000)
    record_event("story_video_ratio_clicked")
    for _ in range(8):
        if await _confirmed_selected(ratio, other_ratio) is True:
            record_event("story_video_ratio_verified")
            break
        await page.wait_for_timeout(250)
    else:
        raise RuntimeError("flow_settings_missing_video_ratio")

    # Two explicit back navigations, no Save (not present in the new UI).
    await _click_back(page, video_frame, video_title, show_red_click)
    frame, agent_title = await _heading(page, AGENT_TITLE)
    record_event("story_video_back_to_agent")
    await _click_back(page, frame, agent_title, show_red_click)

    for _ in range(20):
        visible = [x for frm in page.frames[:8]
                   for x in await _visible_items(frm.get_by_text(AGENT_TITLE))]
        if not visible:
            record_event("story_video_back_to_composer")
            return True
        await page.wait_for_timeout(250)
    raise RuntimeError("flow_settings_panel_not_found")
