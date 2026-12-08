import { astralSignalPaths, astralSignals, type AstralSignalMode } from "./astralSignals";

/** Decorative duplicate: the adjacent Turkish state name stays accessible. */
export default function AstralSignalMark({ mode }: { mode: AstralSignalMode }) {
  const { mark } = astralSignals[mode];
  return <svg className="astral-signal-mark" viewBox="71 121 18 18"
    aria-hidden="true" focusable="false" data-signal-mark={mark}>
    <path d={astralSignalPaths[mark]} />
  </svg>;
}
