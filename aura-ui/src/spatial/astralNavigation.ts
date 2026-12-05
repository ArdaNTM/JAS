type FocusTarget = Pick<HTMLElement, "focus">;
type ComposerInput = FocusTarget & Pick<HTMLInputElement, "disabled">;

/** The composer remains a keyboard destination while its action input is disabled. */
export function focusAstralComposer(input: ComposerInput | null, form: FocusTarget | null) {
  const target = input && !input.disabled ? input : form;
  if (!target) return false;
  target.focus();
  return true;
}
