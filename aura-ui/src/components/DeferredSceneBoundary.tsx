import { Component, Suspense, type ReactNode } from "react";

const copy = {
  hologram: { loading: "3B sahne hazırlanıyor…", failed: "3B sahne açılamadı." },
  section: { loading: "Yatay kesit aracı hazırlanıyor…", failed: "Yatay kesit aracı açılamadı." },
  game: { loading: "Yerel oyun hazırlanıyor…", failed: "Yerel oyun açılamadı." },
} as const;

/** Optional graphics failures do not remove the containing panel or its close control. */
export default class DeferredSceneBoundary extends Component<{
  surface: keyof typeof copy; children: ReactNode;
}, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    const { loading, failed } = copy[this.props.surface];
    if (this.state.failed) return <p className="astral-status" role="alert">{failed} Diğer AURA araçlarını kullanabilirsin.</p>;
    return <Suspense fallback={<p className="astral-status" role="status">{loading}</p>}>{this.props.children}</Suspense>;
  }
}
