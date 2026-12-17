"""Duration policy for the Products Flow executor."""
DURATION_INSTRUCTION = (
    "Technical generation requirement: create exactly one 10-second video with Omni Flash 1.2 at 360p; maximum 10 credits total. "
    "Deliver the original Brazilian Portuguese dialogue naturally across the scene, "
    "without speeding up, omitting words, or ending prematurely."
)
def generation_prompt(prompt):
    original = prompt.strip()
    if original.endswith(DURATION_INSTRUCTION):
        return original
    result = original + "\n\n" + DURATION_INSTRUCTION
    if len(result) > 12000:
        raise ValueError("invalid_prompt")
    return result

def duration_mode(option_count, menu_count):
    if option_count > 1 or menu_count > 1:
        raise RuntimeError("flow_settings_duration_ambiguous")
    return "option" if option_count else "menu" if menu_count else "prompt"
