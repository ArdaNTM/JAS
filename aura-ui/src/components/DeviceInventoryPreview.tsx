import { useState } from "react";
import { compareDeviceInventories, inventoryExample } from "../devices/deviceInventoryPreview";
const groupLabels = { wired:"Kablolu", wireless:"Kablosuz", unassigned:"Bağlantı türü bilinmiyor" };

export default function DeviceInventoryPreview() {
  const [preview, setPreview] = useState<ReturnType<typeof compareDeviceInventories> | null>(null);
  return <section aria-label="Örnek cihaz envanteri" className="space-y-3 rounded border border-cyan-900 p-4">
    <h3 className="font-semibold text-cyan-100">Örnek cihaz envanteri</h3>
    <p className="text-sm text-slate-400">
      İki kurgusal envanter görüntüsü karşılaştırılır. Bu kart ağ taramaz, gerçek cihazlara bağlanmaz veya canlı bağlantı durumu göstermez.
    </p>
    <button className="astral-pill" type="button" onClick={() =>
      setPreview(compareDeviceInventories(inventoryExample.before, inventoryExample.after))}>Örnek karşılaştırmayı aç</button>
    {preview && <div className="space-y-2 text-sm">
      <p role="status">{preview.added.length} yeni · {preview.missing.length} listede yok · {preview.moved.length} grup değiştirdi</p>
      <ul className="list-disc space-y-1 pl-5">
        {preview.added.map(device => <li key={"add:"+device.id}>Yeni: {device.label}</li>)}
        {preview.missing.map(device => <li key={"missing:"+device.id}>Son listede yok: {device.label}</li>)}
        {preview.moved.map(device => <li key={"move:"+device.id}>{device.label}: {groupLabels[device.from]} → {groupLabels[device.to]}</li>)}
      </ul>
      <div className="grid gap-2 sm:grid-cols-3">
        {preview.groups.map(({group,devices}) => <section key={group} className="rounded border border-cyan-900 p-2" aria-label={groupLabels[group]}>
          <h4 className="font-medium">{groupLabels[group]}</h4>
          <ul>{devices.map(device => <li key={device.id}>{device.label}</li>)}</ul>
          {!devices.length && <span>Bu grupta kayıt yok</span>}
        </section>)}
      </div>
      <button className="astral-pill" type="button" onClick={() => setPreview(null)}>Karşılaştırmayı kapat</button>
    </div>}
  </section>;
}
