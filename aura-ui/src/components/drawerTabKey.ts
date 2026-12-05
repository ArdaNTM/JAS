/** Manual tabs: navigation only; native buttons handle Enter and Space. */
export function drawerTabIndex(key: string, index: number, count: number): number | null {
  if (count < 1 || index < 0 || index >= count) return null;
  switch (key) {
    case "ArrowLeft": return (index + count - 1) % count;
    case "ArrowRight": return (index + 1) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}
