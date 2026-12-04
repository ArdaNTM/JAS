import { localResearchMatches, type DemoSource } from "./localParallelResearch";

const port = self as unknown as {
  addEventListener(type: "message", handler: (event: MessageEvent<{ source: DemoSource; query: string }>) => void): void;
  postMessage(value: unknown): void;
};
port.addEventListener("message", event => {
  try { port.postMessage({ hits: localResearchMatches(event.data.source, event.data.query) }); }
  catch { port.postMessage({ failure: true }); }
});
