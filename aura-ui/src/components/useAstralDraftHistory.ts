import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { AstralDraftHistory, historyInputType, type DraftHistoryStep, type DraftSnapshot } from "./astralDraftHistory";

type Editor = HTMLTextAreaElement;
function snapshot(editor: Editor): DraftSnapshot {
  return { value: editor.value, selection: {
    start: editor.selectionStart, end: editor.selectionEnd, direction: editor.selectionDirection,
  } };
}

export function useAstralDraftHistory({ value, active, blocked, onEdit, inputRef }: {
  value: string; active: boolean; blocked: boolean;
  onEdit: (value: string) => void; inputRef: Ref<Editor>;
}) {
  const localRef = useRef<Editor>(null);
  useImperativeHandle(inputRef, () => localRef.current!, []);
  const [history] = useState(() => new AstralDraftHistory(value));
  const pendingEdit = useRef<DraftSnapshot | null>(null);
  const pendingSelection = useRef<DraftSnapshot | null>(null);
  const composing = useRef<DraftSnapshot | null>(null);
  const [available, setAvailable] = useState(() => history.available);

  function publish() {
    const next = history.available;
    setAvailable(previous => previous.undo === next.undo && previous.redo === next.redo ? previous : next);
  }

  useLayoutEffect(() => {
    if (!active || blocked) {
      pendingEdit.current = null;
      pendingSelection.current = null;
      composing.current = null;
      history.pauseGrouping();
    }
    if (!composing.current && history.current !== value) {
      // A sent/replaced/imported draft is a new baseline. Never resurrect it.
      history.reset(value);
      publish();
    }
    const selection = pendingSelection.current;
    pendingSelection.current = null;
    const editor = localRef.current;
    if (active && editor && selection?.value === editor.value) {
      editor.setSelectionRange(selection.selection.start, selection.selection.end, selection.selection.direction);
    }
  }, [active, blocked, history, value]);

  function step(direction: DraftHistoryStep, editor: Editor) {
    if (!active || blocked || composing.current || editor.closest("[hidden]")) return;
    const next = history.step(direction, editor.value);
    publish();
    if (!next) return;
    pendingEdit.current = null;
    pendingSelection.current = next;
    onEdit(next.value);
  }

  useLayoutEffect(() => {
    const editor = localRef.current;
    const form = editor?.form;
    if (!editor || !form) return;
    function beforeInput(event: Event) {
      const input = event as InputEvent;
      const direction = historyInputType(input.inputType);
      if (direction && input.target instanceof HTMLTextAreaElement && input.target.form === form) {
        const ownsFocus = active && editor!.ownerDocument.activeElement === editor;
        // Chromium may target the last edited textarea even when now hidden.
        // Consume native history in this form, never apply it to a hidden value.
        if (input.cancelable) {
          input.preventDefault();
          if (ownsFocus && !input.isComposing) step(direction, editor!);
        }
        return;
      }
      if (active && !blocked && input.target === editor && !input.isComposing) pendingEdit.current = snapshot(editor);
    }
    form.addEventListener("beforeinput", beforeInput, true);
    return () => form.removeEventListener("beforeinput", beforeInput, true);
  }, [active, blocked, onEdit, history]);

  function acceptInput(editor: Editor, input: InputEvent) {
    if (!active || blocked || historyInputType(input.inputType) || editor.closest("[hidden]")) return;
    const after = snapshot(editor);
    if (!input.isComposing && !composing.current) {
      // Some browser edit actions send input without beforeinput. The last
      // committed text still gives a correct, conservative transaction.
      const current = history.current;
      const before = pendingEdit.current?.value === current ? pendingEdit.current : {
        value: current,
        selection: { start: current.length, end: current.length, direction: "none" as const },
      };
      history.record(before, after, input.inputType || "edit", input.timeStamp);
      publish();
    }
    pendingEdit.current = null;
    onEdit(after.value);
  }

  function startComposition(editor: Editor) {
    if (!active || blocked) return;
    pendingEdit.current = null;
    history.pauseGrouping();
    composing.current = snapshot(editor);
  }

  function endComposition(editor: Editor, time: number) {
    const before = composing.current;
    composing.current = null;
    if (!before || !active || blocked) return;
    const after = snapshot(editor);
    history.record(before, after, "composition", time);
    publish();
    onEdit(after.value);
  }

  return { localRef, available, step, acceptInput, startComposition, endComposition, pauseGrouping: () => history.pauseGrouping() };
}
