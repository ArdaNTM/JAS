import type { ReviewedTranscript } from "../voice/reviewTranscript";
import type { ComponentProps } from "react";
import LocalDeskShelf from "./LocalDeskShelf";
import LocalBookmarkVariants from "./LocalBookmarkVariants";
import LocalFurnitureContact from "./LocalFurnitureContact";
import LocalBoxedBookshelf from "./LocalBoxedBookshelf";
import LocalStackedShelf from "./LocalStackedShelf";
import LocalPrimitivePlan from "./LocalPrimitivePlan";
import LocalWindowPreview from "./LocalWindowPreview";
import LocalGlbPreview from "./LocalGlbPreview";
import LocalContourPlate from "./LocalContourPlate";
import LocalPerforatedPlate from "./LocalPerforatedPlate";
import OfflinePhotoStudio from "./OfflinePhotoStudio";
import LocalDecorativeTurntable from "./LocalDecorativeTurntable";
import LocalOrthographicEnvelope from "./LocalOrthographicEnvelope";

type StudioProps = Omit<ComponentProps<typeof LocalPrimitivePlan>, "voiceInput" | "onVoiceInputUsed"> & {
  contourVoiceSource?: ReviewedTranscript | null;
  shelfVoiceInput: ComponentProps<typeof LocalDeskShelf>["voiceInput"];
  onShelfVoiceInputUsed: ComponentProps<typeof LocalDeskShelf>["onVoiceInputUsed"];
  primitiveVoiceInput: ComponentProps<typeof LocalPrimitivePlan>["voiceInput"];
  onPrimitiveVoiceInputUsed: ComponentProps<typeof LocalPrimitivePlan>["onVoiceInputUsed"];
};

export default function LocalImageStudio({ shelfVoiceInput, onShelfVoiceInputUsed,
  primitiveVoiceInput, onPrimitiveVoiceInputUsed, contourVoiceSource, ...plan }: StudioProps) {
  return <>
    <LocalDeskShelf voiceInput={shelfVoiceInput} onVoiceInputUsed={onShelfVoiceInputUsed} />
    <LocalBookmarkVariants blocked={plan.blocked} />
    <LocalFurnitureContact blocked={plan.blocked} />
    <LocalBoxedBookshelf blocked={plan.blocked} />
    <LocalStackedShelf blocked={plan.blocked} />
    <LocalPrimitivePlan voiceInput={primitiveVoiceInput} onVoiceInputUsed={onPrimitiveVoiceInputUsed} {...plan} />
    <LocalContourPlate voiceSource={contourVoiceSource} blocked={plan.blocked} />
    <LocalPerforatedPlate blocked={plan.blocked} />
    <LocalWindowPreview />
    <LocalGlbPreview />
    <OfflinePhotoStudio />
    <LocalOrthographicEnvelope />
    <LocalDecorativeTurntable blocked={plan.blocked} />
  </>;
}
