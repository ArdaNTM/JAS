import type { ComponentProps } from "react";
import LocalDeskShelf from "./LocalDeskShelf";
import LocalPrimitivePlan from "./LocalPrimitivePlan";
import LocalWindowPreview from "./LocalWindowPreview";
import LocalGlbPreview from "./LocalGlbPreview";
import LocalContourPlate from "./LocalContourPlate";
import OfflinePhotoStudio from "./OfflinePhotoStudio";
import LocalOrthographicEnvelope from "./LocalOrthographicEnvelope";

type StudioProps = Omit<ComponentProps<typeof LocalPrimitivePlan>, "voiceInput" | "onVoiceInputUsed"> & {
  shelfVoiceInput: ComponentProps<typeof LocalDeskShelf>["voiceInput"];
  onShelfVoiceInputUsed: ComponentProps<typeof LocalDeskShelf>["onVoiceInputUsed"];
  primitiveVoiceInput: ComponentProps<typeof LocalPrimitivePlan>["voiceInput"];
  onPrimitiveVoiceInputUsed: ComponentProps<typeof LocalPrimitivePlan>["onVoiceInputUsed"];
};

export default function LocalImageStudio({ shelfVoiceInput, onShelfVoiceInputUsed,
  primitiveVoiceInput, onPrimitiveVoiceInputUsed, ...plan }: StudioProps) {
  return <>
    <LocalDeskShelf voiceInput={shelfVoiceInput} onVoiceInputUsed={onShelfVoiceInputUsed} />
    <LocalPrimitivePlan voiceInput={primitiveVoiceInput} onVoiceInputUsed={onPrimitiveVoiceInputUsed} {...plan} />
    <LocalContourPlate /><LocalWindowPreview /><LocalGlbPreview /><OfflinePhotoStudio /><LocalOrthographicEnvelope />
  </>;
}
