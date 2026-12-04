export type InventoryGroup = "wired" | "wireless" | "unassigned";
export type InventoryDevice = { id: string; label: string; group: InventoryGroup };
const groups: readonly InventoryGroup[] = ["wired", "wireless", "unassigned"];
const maximum = 24;
export const inventoryExample: Readonly<Record<"before" | "after", readonly InventoryDevice[]>> = {
  before: [
    {id:"desktop-a",label:"Atölye bilgisayarı",group:"wired"},
    {id:"display-a",label:"Salon ekranı",group:"wireless"},
    {id:"sensor-a",label:"Oda sensörü",group:"wireless"},
  ],
  after: [
    {id:"desktop-a",label:"Atölye bilgisayarı",group:"wired"},
    {id:"sensor-a",label:"Oda sensörü",group:"unassigned"},
    {id:"tablet-a",label:"Örnek tablet",group:"wireless"},
  ],
};

function indexInventory(input: readonly InventoryDevice[]) {
  if (input.length > maximum) throw new Error("Örnek cihaz sayısı sınırı aşıldı.");
  const output = new Map<string,InventoryDevice>();
  for (const item of input) {
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(item.id) || output.has(item.id)
        || !groups.includes(item.group) || !item.label.trim() || item.label.length > 64) {
      throw new Error("Geçersiz örnek cihaz kaydı.");
    }
    output.set(item.id,{id:item.id,label:item.label,group:item.group});
  }
  return output;
}
export function compareDeviceInventories(before: readonly InventoryDevice[], after: readonly InventoryDevice[]) {
  const prior = indexInventory(before);
  const latest = indexInventory(after);
  const sorted = [...latest.values()].sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    groups: groups.map(group=>({ group, devices: sorted.filter(device=>device.group===group) })),
    added: sorted.filter(device=>!prior.has(device.id)),
    missing: [...prior.values()].filter(device=>!latest.has(device.id)).sort((a,b)=>a.id.localeCompare(b.id,"en")),
    moved: sorted.flatMap(device=>{
      const old = prior.get(device.id);
      return old && old.group !== device.group ? [{id:device.id,label:device.label,from:old.group,to:device.group}] : [];
    }),
  };
}
