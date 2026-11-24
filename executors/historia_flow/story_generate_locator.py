"""Safe semantic/toolbar fallback for the HIST_FLOW Generate arrow.

Used only if the byte-identical Training A locator cannot verify a unique
target. No image matching, hard-coded screen positions, or automatic retries.
The full prompt and any user material must never appear in diagnostics.
"""
import json


async def click_story_generate_fallback(page, record_event, show_red_click, prompt_control=None):
    # Reuse the exact composer input already resolved by Training A. A long
    # prompt can alter or hide placeholder metadata without changing identity.
    marked = False
    if prompt_control is not None:
        try:
            await prompt_control.evaluate(
                "(el) => el.setAttribute('data-mv-hist-input', '1')")
            marked = True
        except Exception:
            pass
    candidates = []
    for frame_index, frame in enumerate(page.frames[:8]):
        try:
            evidence = await frame.locator("body").evaluate(r"""body => {
                const visible = e => {
                    const rect=e.getBoundingClientRect(), style=getComputedStyle(e);
                    return rect.width>0 && rect.height>0 &&
                        style.visibility!=='hidden' && style.display!=='none';
                };
                const enabled = e => visible(e) && !e.disabled &&
                    e.getAttribute('aria-disabled')!=='true';
                const buttons=[...body.querySelectorAll('button,[role="button"]')];
                const prompts=[...body.querySelectorAll('[role="textbox"],[contenteditable="true"]')]
                     .filter(visible).filter(e=>e.getAttribute('data-mv-hist-input')==='1' ||
                        /o que você quer criar|what do you want to create/i
                        .test([e.getAttribute('aria-label'),e.getAttribute('placeholder'),
                               e.getAttribute('data-placeholder')].filter(Boolean).join(' ')));
                if (prompts.length!==1) return {indices:[],prompts:prompts.length,
                    gears:0,reason:'prompt_not_unique',strategy:'none'};
                const prompt=prompts[0];
                const label=e=>[e.getAttribute('aria-label'),e.getAttribute('title'),
                    e.getAttribute('data-testid'), e.getAttribute('data-state'),
                    e.querySelector('mat-icon')?.textContent,
                    e.querySelector('svg')?.getAttribute('data-testid'),
                    e.querySelector('svg')?.getAttribute('aria-label'),
                    e.querySelector('svg')?.getAttribute('class'),e.textContent]
                    .filter(Boolean).join(' ').trim();
                const gearLabel=e=>/configurações(?: do agente)?|agent settings|^settings$/i.test(label(e));
                const named=e=>/(?:^|[^a-z])(?:send|submit|generate|gerar|enviar|arrow_forward|arrow_upward|north|upward)(?:[^a-z]|$)/i.test(label(e));
                const compact=e=>{
                    const r=e.getBoundingClientRect();
                    return r.width>=18&&r.width<=90&&r.height>=18&&r.height<=90;
                };
                // Identify the closest composer ancestor containing the prompt
                // and its settings control, regardless of prompt height.
                let root=null, gears=[];
                for(let node=prompt.parentElement, depth=0;node&&depth<14;node=node.parentElement,depth++){
                    const inside=buttons.filter(e=>node.contains(e)&&enabled(e)&&compact(e));
                    const settings=inside.filter(gearLabel);
                    if(settings.length===1 && inside.length<=24){
                        root=node;gears=settings;break;
                    }
                }
                // Some Flow versions expose a named send button but no labelled gear.
                // In that case use only the closest explicit composer/form ancestor.
                if(!root){
                    for(let node=prompt.parentElement,depth=0;node&&depth<10;node=node.parentElement,depth++){
                        const matches=buttons.filter(e=>node.contains(e)&&enabled(e)&&compact(e)&&named(e)&&!gearLabel(e));
                        if(matches.length===1){
                            root=node;break;
                        }
                    }
                }
                if(!root)return {indices:[],prompts:1,gears:0,reason:'composer_not_found',strategy:'none'};
                const eligible=buttons.filter(e=>root.contains(e)&&enabled(e)&&compact(e)&&!gearLabel(e));
                const namedChoices=eligible.filter(named);
                if(namedChoices.length===1){
                    return {indices:[buttons.indexOf(namedChoices[0])],prompts:1,
                        gears:gears.length,reason:'ok',strategy:'semantic_composer'};
                }
                // Unnamed arrow: select only the unique compact control immediately
                // following the gear in its own toolbar, not relative to a tall prompt.
                if(gears.length===1){
                    const gear=gears[0], g=gear.getBoundingClientRect();
                    const relatives=eligible.filter(e=>{
                        const r=e.getBoundingClientRect();
                        let parent=gear.parentElement, related=false;
                        for(let depth=0;parent&&depth<4;parent=parent.parentElement,depth++){
                            if(parent.contains(e)){related=true;break;}
                        }
                        return related && r.left>=g.right-5 && r.left-g.right<=170 &&
                            Math.abs((r.top+r.bottom)/2-(g.top+g.bottom)/2)<=32;
                    });
                    if(relatives.length===1)return {indices:[buttons.indexOf(relatives[0])],
                        prompts:1,gears:1,reason:'ok',strategy:'same_toolbar'};
                    return {indices:[],prompts:1,gears:1,reason:'toolbar_ambiguous',
                        strategy:'same_toolbar',choices:relatives.length};
                }
                return {indices:[],prompts:1,gears:gears.length,
                    reason:'semantic_ambiguous',strategy:'semantic_composer',choices:namedChoices.length};
            }""", timeout=4500)
            print("mv_story_generate_fallback " + json.dumps({
                "frame": frame_index,
                "prompts": evidence.get("prompts"),
                "gears": evidence.get("gears"),
                "choices": len(evidence.get("indices", [])),
                "reason": evidence.get("reason"),
                "strategy": evidence.get("strategy"),
            }), flush=True)
            for index in evidence.get("indices", []):
                candidates.append((frame_index, frame.locator("button,[role='button']").nth(index),
                                   evidence.get("strategy")))
        except Exception as exc:
            print("mv_story_generate_fallback " + json.dumps({
                "frame": frame_index, "reason": "discovery_error",
                "error_type": type(exc).__name__,
            }), flush=True)

    if marked:
        try:
            await prompt_control.evaluate(
                "(el) => el.removeAttribute('data-mv-hist-input')")
        except Exception:
            pass
    if len(candidates) != 1:
        record_event("story_generate_target_not_unique")
        raise RuntimeError("flow_generate_button_unverified")
    frame_index, target, method = candidates[0]
    # Playwright's trial performs scrolling and hit testing without dispatching a click.
    await target.click(trial=True, timeout=3500)
    record_event("story_generate_target_verified")
    await show_red_click(page, target, "click_generate")
    await target.click(timeout=3500)
    record_event("story_generate_click_dispatched")
    print("mv_story_generate_fallback " + json.dumps({
        "frame": frame_index, "reason": "dispatched", "strategy": method
    }), flush=True)
    return True
