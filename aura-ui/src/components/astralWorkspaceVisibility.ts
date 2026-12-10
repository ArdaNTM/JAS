/** Leave enough room to read and operate the review between its sticky controls. */
const MIN_REVIEW_SCROLLER = 142;

export function astralWorkspaceInsets(panelHeight: number, headerHeight: number, footerHeight: number) {
  const values = [panelHeight,headerHeight,footerHeight];
  if (!values.every(value=>Number.isFinite(value) && value>=0)
      || panelHeight-headerHeight-footerHeight<MIN_REVIEW_SCROLLER) {
    return { sticky:false, top:0, bottom:0 };
  }
  return {sticky:true,top:Math.ceil(headerHeight)+6,bottom:Math.ceil(footerHeight)+6};
}

export function astralFocusScrollOffset(itemTop:number,itemBottom:number,availableTop:number,availableBottom:number) {
  if (availableBottom<=availableTop) return 0;
  if (itemTop<availableTop) return itemTop-availableTop;
  if (itemBottom>availableBottom) return Math.min(itemTop-availableTop,itemBottom-availableBottom);
  return 0;
}

export function keepAstralWorkspaceFocus(panel:HTMLDivElement) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !panel.contains(focused)) return;
  // Header and footer only stay visible by themselves in the sticky layout.
  // Revealing the current action after a compact reflow must include both.
  if (panel.dataset.workspaceSticky === "true"
    && focused.closest(".crest-appearance-heading,.crest-profile-actions")) return;
  const outer=panel.getBoundingClientRect();
  const item=focused.getBoundingClientRect();
  const style=getComputedStyle(panel);
  const top=outer.top + (Number.parseFloat(style.scrollPaddingBlockStart) || 0) + 2;
  const bottom=outer.bottom - (Number.parseFloat(style.scrollPaddingBlockEnd) || 0) - 2;
  const distance=astralFocusScrollOffset(item.top,item.bottom,top,bottom);
  if (distance!==0) panel.scrollTop+=distance;
}
