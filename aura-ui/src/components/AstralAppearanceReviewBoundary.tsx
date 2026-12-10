import { Component, lazy, Suspense, type ComponentProps } from "react";

// The complete inspection is optional. Do not fetch or parse its code/CSS
// during quiet-home startup, while editing a single option, or while talking.
const AppearanceReview = lazy(() => import("./AstralAppearanceReview"));

export default class AstralAppearanceReviewBoundary extends Component<
  ComponentProps<typeof AppearanceReview>,
  { unavailable:boolean }
> {
  state={unavailable:false};

  static getDerivedStateFromError() { return {unavailable:true}; }

  render(){
    if(this.state.unavailable)return <p className="crest-appearance-help" role="alert">
      Son kontrol açılamadı. Taslağın duruyor; diğer görünüm bölümlerine dönebilirsin.
    </p>;
    return <Suspense fallback={<p className="crest-appearance-help" role="status">Son kontrol hazırlanıyor…</p>}>
      <AppearanceReview {...this.props}/>
    </Suspense>;
  }
}
