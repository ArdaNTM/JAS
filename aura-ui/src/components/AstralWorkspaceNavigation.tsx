export type AstralWorkspace = "hud" | "capabilities";

type Props = {
  current: AstralWorkspace;
  onSelect: (workspace: AstralWorkspace) => void;
  focusComposer: () => boolean;
};

const workspaces = [
  ["hud", "Ana HUD"],
  ["capabilities", "Yetenek merkezi"],
] as const;

export default function AstralWorkspaceNavigation({ current, onSelect, focusComposer }: Props) {
  return <nav className="astral-workspace-nav" aria-label="AURA çalışma alanları">
    <div className="astral-workspace-switch" role="group" aria-label="Görünüm seç">
      {workspaces.map(([id, label]) => <button key={id} type="button" className="astral-pill"
        aria-pressed={current === id} aria-controls="aura-main-workspace"
        onClick={() => onSelect(id)}>{label}</button>)}
    </div>
    <a className="astral-composer-jump" href="#aura-composer" onClick={event => {
      if (focusComposer()) event.preventDefault();
    }}>Sohbet ve görev alanına geç<span aria-hidden="true"> ↓</span></a>
  </nav>;
}
