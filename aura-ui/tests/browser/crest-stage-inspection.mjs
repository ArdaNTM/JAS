/** Read actual browser paint eligibility and geometry, not SVG source presence. */
export function readCrestStage(face) {
  return face.locator("[data-stage-cut]").evaluateAll(nodes => nodes.flatMap(node => {
    if (getComputedStyle(node).display === "none") return [];
    const line = node.querySelector(".crest-stage-ink");
    const geometry = line.getBBox();
    const css = getComputedStyle(line);
    return [{
      name: node.dataset.stageCut, path: line.getAttribute("d"), stroke: css.stroke,
      animation: css.animationName, iterations: css.animationIterationCount,
      width: geometry.width, height: geometry.height,
    }];
  }));
}
