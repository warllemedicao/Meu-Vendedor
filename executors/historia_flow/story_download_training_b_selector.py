"""Isolated Training B copy: select a narrow vertical first-row Flow video then download.

Never create projects, send prompts/references, click Generate or use the
ambiguous global or thumbnail three-dot menus.
"""
import asyncio
import re

# Training pace: leave each click visible in the private Chrome viewer.
CLICK_OBSERVATION_SECONDS = 2.5


async def gallery_thumbnail_fingerprints(page):
    """Collect opaque fingerprints of visible gallery thumbnails, not page content.

    Only visual media in the same gallery zone as the proven first-card locator.
    Returned signatures never leave the private browser process.
    """
    fingerprints = []
    for frame in page.frames[:8]:
        try:
            media = await frame.locator("body").evaluate(r"""body => {
                const all=[...body.querySelectorAll('*')], result=[], seen=new Set();
                for (const element of all.slice(0,4000)) {
                    const tag=element.tagName.toLowerCase();
                    const style=getComputedStyle(element);
                    const isVideo=tag==='video'||element.getAttribute('role')==='video';
                    const isImage=tag==='img';
                    const isBg=!isVideo&&!isImage&&style.backgroundImage.includes('url(');
                    if (!isVideo&&!isImage&&!isBg) continue;
                    const r=element.getBoundingClientRect(),w=innerWidth,h=innerHeight;
                    // Same narrow vertical gallery zone as the successful
                    // Training B first-video selector, including small cards.
                    if (style.display==='none'||style.visibility==='hidden'||
                        r.width<38||r.height<48||r.bottom<80||r.top>h||
                        r.right<0||r.left>w||r.left<Math.max(75,w*.12)||
                        r.left>w*.75||r.top<70||r.width>w*.23||r.height>h*.78||
                        r.height<r.width*1.12||r.top>h*.58) continue;
                    const key=[Math.round(r.left/8),Math.round(r.top/8),
                        Math.round(r.width/8),Math.round(r.height/8)].join(':');
                    if(seen.has(key))continue;
                    seen.add(key);
                    const source=isVideo?(element.currentSrc||element.getAttribute('poster')||element.getAttribute('src')||''):
                        isImage?(element.currentSrc||element.getAttribute('src')||''):style.backgroundImage;
                    result.push({source,top:r.top,left:r.left,kind:isVideo?'video':isImage?'image':'background'});
                }
                return result.sort((a,b)=>Math.round(a.top/40)-Math.round(b.top/40)||a.left-b.left);
            }""", timeout=3500)
            for item in media:
                # Do not store or log URLs: only an opaque stable digest.
                import hashlib
                source = str(item.get("source") or "")
                if source:
                    fingerprints.append(hashlib.sha256(source.encode()).hexdigest())
        except Exception:
            continue
    return fingerprints


async def _locate_editor_download(page, diagnostic):
    """Return one verified download toolbar button, or fail without clicking."""
    candidates = []
    for frame in page.frames[:8]:
        try:
            evidence = await frame.locator("body").evaluate(r"""body => {
                const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);
                    return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'};
                const buttons=[...body.querySelectorAll('button,[role="button"]')];
                const hint=e=>[e.getAttribute('aria-label'),e.getAttribute('title'),
                    e.getAttribute('data-testid'),e.getAttribute('data-tooltip'),
                    e.querySelector('svg')?.getAttribute('data-testid'),
                    e.querySelector('svg')?.getAttribute('class'),
                    e.querySelector('mat-icon')?.textContent].filter(Boolean).join(' ').toLowerCase();
                const matches=buttons.map((e,i)=>({e,i})).filter(({e})=>{
                    const r=e.getBoundingClientRect(), x=r.left+r.width/2;
                    return visible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&
                        r.top>=0&&r.top<170&&r.width>=20&&r.width<=75&&
                        x>=innerWidth*.35&&x<=innerWidth*.90&&
                        /(?:download|baixar|file_download|arrow_down_to_line)/i.test(hint(e));
                }).map(({i})=>i);
                return matches;
            }""", timeout=3500)
            buttons = frame.locator("button, [role='button']")
            for index in evidence:
                candidates.append((frame, buttons.nth(index)))
        except Exception:
            continue
    diagnostic.update({"stage": "find_download_button", "toolbarCandidates": len(candidates),
                       "reason": "toolbar_button_count_not_one" if len(candidates) != 1 else "verified"})
    if len(candidates) != 1:
        raise RuntimeError("flow_video_download_control_not_unique")
    return candidates[0]


async def _open_completed_video(page, event, show_click, diagnostic):
    if re.search(r"/edit/", page.url):
        diagnostic.update({"stage": "editor_open", "editorOpen": True, "reason": "already_in_editor"})
        return
    if not page.url.startswith("https://flow.google.com/project/"):
        diagnostic.update({"stage": "project_check", "reason": "not_flow_project"})
        raise RuntimeError("flow_video_project_not_unique")

    # Flow thumbnails may be <img> covers or CSS background images instead
    # of <video>. Look for visible media in the central library region,
    # excluding the left navigation and right-hand detail panel.
    candidates = []
    diagnostics = []
    for frame_index, frame in enumerate(page.frames[:8]):
        try:
            snapshot = await frame.locator("body").evaluate(r"""body => {
                const items=[], seen=new Set(), all=[...body.querySelectorAll('*')];
                let rawVideo=0,rawImage=0,rawBackground=0,visibleMedia=0;
                const vpW=innerWidth,vpH=innerHeight;
                for(let i=0;i<all.length && i<4000;i++){
                    const e=all[i],tag=e.tagName.toLowerCase();
                    const isVideo=tag==='video'||e.getAttribute('role')==='video';
                    const isImg=tag==='img';
                    const style=getComputedStyle(e);
                    const isBg=!isVideo&&!isImg&&style.backgroundImage!=='none'&&
                        style.backgroundImage.includes("url(");
                    if(!isVideo&&!isImg&&!isBg)continue;
                    if(isVideo)rawVideo++;else if(isImg)rawImage++;else rawBackground++;
                    const r=e.getBoundingClientRect();
                    if(style.display==='none'||style.visibility==='hidden'||
                        r.width<38||r.height<48||r.bottom<80||r.top>vpH||
                        r.right<0||r.left>vpW)continue;
                    visibleMedia++;
                    // Screenshot layout: left nav | gallery | right detail rail.
                    // Use ratios so the rule adapts to viewer size.
                    if(r.left<Math.max(75,vpW*.12)||r.left>vpW*.75||
                        r.top<70||r.width>vpW*.23||r.height>vpH*.78||
                        r.height<r.width*1.12||r.top>vpH*.58)continue;
                    const key=[Math.round(r.left/8),Math.round(r.top/8),
                        Math.round(r.width/8),Math.round(r.height/8)].join(':');
                    if(seen.has(key))continue;
                    seen.add(key);
                    items.push({index:i,kind:isVideo?'video':isImg?'image':'background',
                        left:r.left,top:r.top,width:r.width,height:r.height});
                }
                return {items,rawVideo,rawImage,rawBackground,visibleMedia};
            }""", timeout=5000)
            diagnostic_item = {"frame": frame_index,
                               "eligible": len(snapshot["items"]),
                               "raw": snapshot["rawVideo"] + snapshot["rawImage"] + snapshot["rawBackground"],
                               "visible": snapshot["visibleMedia"],
                               "rawVideo": snapshot["rawVideo"],
                               "rawImage": snapshot["rawImage"],
                               "rawBackground": snapshot["rawBackground"]}
            diagnostics.append(diagnostic_item)
            for item in snapshot["items"]:
                # Resolve by the same DOM order as the evaluate scan.
                element = frame.locator("body *").nth(item["index"])
                if element is not None:
                    candidates.append((element, item))
        except Exception as exc:
            diagnostics.append({"frame": frame_index, "eligible": -1,
                                "errorType": type(exc).__name__})

    import json
    print("mv_video_preview_diagnostic " + json.dumps({
        "candidates": len(candidates), "frames": diagnostics
    }), flush=True)
    diagnostic.update({"stage": "find_video_preview", "videoCandidates": len(candidates),
                       "frames": diagnostics, "reason": "no_eligible_video" if not candidates else "verified"})
    if not candidates:
        diagnostic["reason"] = ("no_video_dom_elements" if all(d.get("raw", 0) == 0 for d in diagnostics)
                                else "video_filtered_out")
        raise RuntimeError("flow_video_not_unique")

    # First VERTICAL video thumbnail in the upper-left gallery, per screenshot. Do not select the
    # similarly sized screenshot in the right-side prompt/details panel.
    candidates.sort(key=lambda pair: (round(pair[1]["top"] / 40),
                                      pair[1]["left"], pair[1]["top"]))
    video, chosen = candidates[0]
    diagnostic.update({"stage": "click_video_preview", "reason": "click_not_dispatched",
                       "selectedLeft": round(chosen["left"]), "selectedTop": round(chosen["top"])})
    print("mv_video_preview_selection " + json.dumps({
        "kind": chosen["kind"], "left": round(chosen["left"]),
        "top": round(chosen["top"]), "candidates": len(candidates)
    }), flush=True)
    # Use the left-hand interior of the FIRST gallery thumbnail, following the
    # user's successful manual click. A relative offset stays inside the card
    # when Flow changes its size. Never click the overlay at the right edge.
    preview_position = {
        "x": max(12, min(chosen["width"] - 12, chosen["width"] * 0.50)),
        "y": max(12, min(chosen["height"] - 12, chosen["height"] * 0.40)),
    }
    print("mv_video_preview_target " + json.dumps({
        "x": round(chosen["left"] + preview_position["x"]),
        "y": round(chosen["top"] + preview_position["y"]),
        "region": "left_inside_card"
    }), flush=True)
    await video.click(trial=True, timeout=3500, position=preview_position)
    await show_click(page, video, "click_video_preview", position=preview_position)
    await video.click(timeout=3500, position=preview_position)
    diagnostic.update({"stage": "wait_for_editor", "previewClicked": True,
                       "reason": "editor_navigation_pending"})
    try:
        await page.wait_for_url(re.compile(r"^https://flow\.google\.com/project/[^/]+/edit/"),
                                timeout=12000)
    except Exception:
        diagnostic.update({"reason": "editor_url_not_confirmed"})
        raise RuntimeError("flow_video_editor_not_open") from None


async def _conclude_editor_after_mp4(page, show_click, diagnostic):
    """Click only the exposed right-hand part of Flow's Concluir button.

    Chrome's native download bubble can cover the label/left edge, so
    avoid the center of the button and never click any downloaded file.
    """
    diagnostic.update({"stage": "find_conclude_button",
                       "reason": "conclude_button_not_verified"})
    matches = []
    for frame in page.frames[:8]:
        try:
            # The Flow header shifts lower as Chrome UI/zoom changes. Search
            # exact button text or accessible label within the TOP-RIGHT
            # editor header, not thumbnails or the right-hand history rail.
            indices = await frame.locator("body").evaluate(r"""body => {
                const buttons=[...body.querySelectorAll('button,[role="button"]')];
                const vw=innerWidth, vh=innerHeight;
                return buttons.flatMap((button, index) => {
                    const r=button.getBoundingClientRect();
                    const style=getComputedStyle(button);
                    const text=(button.innerText||button.textContent||'').trim();
                    const label=(button.getAttribute('aria-label')||'').trim();
                    const title=(button.getAttribute('title')||'').trim();
                    const exactlyDone=/^(concluir|finish|done)$/i;
                    const named=exactlyDone.test(text)||exactlyDone.test(label)||
                                exactlyDone.test(title);
                    if (!named || button.disabled || button.getAttribute('aria-disabled')==='true' ||
                        style.display==='none' || style.visibility==='hidden' ||
                        r.width<36 || r.width>180 || r.height<18 || r.height>76 ||
                        r.top<0 || r.top>Math.min(210,vh*.30) ||
                        r.bottom>Math.min(250,vh*.36) ||
                        r.left<vw*.65 || r.right<vw*.82 || r.right>vw+2) return [];
                    return [index];
                });
            }""", timeout=4500)
            buttons = frame.locator("button, [role='button']")
            for index in indices:
                control = buttons.nth(index)
                if not await control.is_visible() or not await control.is_enabled():
                    continue
                rect = await control.bounding_box()
                if rect:
                    matches.append((control, rect))
        except Exception:
            continue
    diagnostic["concludeCandidates"] = len(matches)
    if len(matches) != 1:
        raise RuntimeError("flow_video_finish_control_not_unique")

    button, rect = matches[0]
    # The native Chrome downloads bubble covers the LEFT portion of this
    # Flow button. The screenshot shows only the final "ncluir" on its right.
    # Aim 6px inward from the RIGHT edge, near mid-height; do not aim at
    # the bubble, its "Done" text, or a downloaded MP4.
    position = {"x": rect["width"] - 6, "y": rect["height"] * .48}
    if position["x"] <= 0:
        raise RuntimeError("flow_video_finish_control_not_unique")
    diagnostic.update({"stage": "click_conclude", "reason": "conclude_pending",
                       "concludeX": round(rect["x"] + position["x"]),
                       "concludeY": round(rect["y"] + position["y"]),
                       "concludeTarget": "right_visible_ncluir"})
    # Verify DOM hit-testing before dispatch; native Chrome popovers are not
    # represented in document.elementFromPoint, hence the right-edge target.
    target_valid = await button.evaluate("""(element, position) => {
        const box=element.getBoundingClientRect();
        const x=box.left+position.x, y=box.top+position.y;
        const hit=document.elementFromPoint(x,y);
        return !!hit && (hit===element || element.contains(hit));
    }""", position)
    diagnostic["targetVerified"] = bool(target_valid)
    if not target_valid:
        diagnostic["reason"] = "finish_target_covered"
        raise RuntimeError("flow_video_finish_control_not_unique")
    diagnostic["clickTrialPassed"] = False
    diagnostic["clickDispatched"] = False
    await button.click(trial=True, position=position, timeout=3500)
    diagnostic["clickTrialPassed"] = True
    await show_click(page, button, "click_video_conclude", position=position)
    await button.click(position=position, timeout=3500)
    diagnostic["clickDispatched"] = True
    try:
        await page.wait_for_url(
            re.compile(r"^https://flow\.google\.com/project/[^/]+/?(?:[?#].*)?$"),
            timeout=12000
        )
    except Exception:
        diagnostic["reason"] = "editor_did_not_close"
        raise RuntimeError("flow_video_finish_not_confirmed") from None
    diagnostic.update({"stage": "concluded", "reason": "editor_closed",
                       "editorConcluded": True})


async def download_existing_video(page, before_ids, finished_mp4_files, event, show_click, diagnostic):
    diagnostic.update({"stage": "start", "reason": "started", "videoCandidates": 0,
                       "toolbarCandidates": 0, "resolutionCandidates": 0,
                       "previewClicked": False, "editorOpen": False})
    await _open_completed_video(page, event, show_click, diagnostic)
    if not re.search(r"^https://flow\.google\.com/project/[^/]+/edit/", page.url):
        diagnostic.update({"stage": "editor_check", "reason": "editor_url_not_confirmed"})
        raise RuntimeError("flow_video_editor_not_open")
    diagnostic.update({"stage": "editor_open", "editorOpen": True, "reason": "verified"})
    # No extra click: pause after editor opens so the user sees the target.
    await asyncio.sleep(CLICK_OBSERVATION_SECONDS)

    frame, button = await _locate_editor_download(page, diagnostic)
    await button.click(trial=True, timeout=3500)
    await show_click(page, button, "click_video_download_menu")
    await button.click(timeout=3500)
    # Let the opened resolution menu remain visible before selecting 720p.
    await asyncio.sleep(CLICK_OBSERVATION_SECONDS)
    diagnostic.update({"stage": "find_720p", "downloadMenuClicked": True,
                       "reason": "resolution_not_verified"})

    # The open menu contains a single enabled "720p - Tamanho original"
    # option. Never choose 270p GIF or paid 1080p/4K.
    options = frame.get_by_role("menuitem", name=re.compile(r"^\s*720p(?:\s|$)", re.I))
    for _ in range(8):
        if await options.count() == 1 and await options.first.is_visible():
            break
        await asyncio.sleep(0.25)
    diagnostic["resolutionCandidates"] = await options.count()
    if diagnostic["resolutionCandidates"] != 1 or not await options.first.is_visible() or not await options.first.is_enabled():
        raise RuntimeError("flow_video_download_control_not_unique")

    # The manual trace places the correct 720p row directly below the
    # editor toolbar download button (not over the preview/image thumbnails).
    # Verify both the row subtitle and its actual screen position before a
    # click. Accessible role/name alone is insufficient on this Flow page.
    download_box = await button.bounding_box()
    option_box = await options.first.bounding_box()
    option_valid = await options.first.evaluate(r"""element => {
        const text=(element.innerText||element.textContent||'').toLowerCase();
        const r=element.getBoundingClientRect();
        const atCenter=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return /720p/i.test(text) &&
            /tamanho original|original size/i.test(text) &&
            !!atCenter && (element===atCenter || element.contains(atCenter)) &&
            r.width>30 && r.height>15 && r.top>=60 && r.bottom<innerHeight &&
            r.left>=0 && r.right<=innerWidth;
    }""", timeout=3500)
    if not download_box or not option_box or not option_valid:
        diagnostic["reason"] = "resolution_not_verified"
        raise RuntimeError("flow_video_download_control_not_unique")
    button_center = download_box["x"] + download_box["width"]/2
    option_center = option_box["x"] + option_box["width"]/2
    option_y = option_box["y"] + option_box["height"]/2
    if (abs(option_center - button_center) > 230 or
            option_y <= download_box["y"] + download_box["height"] or
            option_y > 300):
        diagnostic["reason"] = "resolution_not_verified"
        raise RuntimeError("flow_video_download_control_not_unique")
    import json
    print("mv_video_resolution_target " + json.dumps({
        "downloadButtonX": round(button_center),
        "downloadButtonY": round(download_box["y"] + download_box["height"]/2),
        "720pX": round(option_center), "720pY": round(option_y),
        "validated": True
    }), flush=True)
    # Keep the marker visible long enough to inspect before the final click.
    await show_click(page, options.first, "click_video_720p")
    await asyncio.sleep(1.6)
    await options.first.click(timeout=3500)
    print("mv_video_resolution_click_confirmed " + json.dumps({"x": round(option_center), "y": round(option_y)}), flush=True)
    # Flow renders its editor controls asynchronously after choosing 720p.
    # Let the Chrome downloads UI settle before looking for "Concluir".
    # This delay must occur AFTER the 720p click, even for very fast MP4s.
    diagnostic.update({"stage": "wait_for_mp4", "resolutionClicked": True,
                       "reason": "mp4_not_confirmed"})
    await asyncio.sleep(6.0)

    # Verify a finished new MP4; the download directory excludes .crdownload.
    for _ in range(50):
        await asyncio.sleep(0.5)
        new_files = [item for item in finished_mp4_files() if item["id"] not in before_ids]
        if len(new_files) == 1:
            diagnostic.update({"stage": "mp4_confirmed", "reason": "download_complete"})
            event("video_download_detected")
            await _conclude_editor_after_mp4(page, show_click, diagnostic)
            diagnostic.update({"stage": "completed", "reason": "mp4_and_editor_confirmed"})
            return {key: new_files[0][key] for key in ("id", "name", "bytes", "modifiedAt")}
        if len(new_files) > 1:
            raise RuntimeError("flow_video_download_control_not_unique")
    diagnostic.update({"reason": "download_timeout"})
    raise RuntimeError("flow_video_download_not_started")
