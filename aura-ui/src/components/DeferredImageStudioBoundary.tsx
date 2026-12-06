import { Component, Suspense, type ReactNode } from "react";

/** Confine a failed optional module to its tab; keep the drawer and its close control available. */
export default class DeferredImageStudioBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (this.state.failed) return <p role="alert">Görüntü stüdyosu açılamadı. Diğer bölümler çalışmaya devam eder.</p>;
    return <Suspense fallback={<p role="status">Görüntü stüdyosu hazırlanıyor…</p>}>{this.props.children}</Suspense>;
  }
}
