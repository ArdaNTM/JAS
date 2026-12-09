import type { ReviewedTranscript } from "../voice/reviewTranscript";
import type { ComponentProps } from "react";
import LocalDeskShelf from "./LocalDeskShelf";
import LocalBookmarkVariants from "./LocalBookmarkVariants";
import LocalFurnitureTravel from "./LocalFurnitureTravel";
import LocalHingedBoxMotion from "./LocalHingedBoxMotion";
import LocalFurnitureContact from "./LocalFurnitureContact";
import LocalBoxedBookshelf from "./LocalBoxedBookshelf";
import LocalStackedShelf from "./LocalStackedShelf";
import LocalPrimitivePlan from "./LocalPrimitivePlan";
import LocalWindowPreview from "./LocalWindowPreview";
import LocalGlbPreview from "./LocalGlbPreview";
import LocalSkinnedCharacterPreview from "./LocalSkinnedCharacterPreview";
import LocalStoryPackageReview from "./LocalStoryPackageReview";
import LocalStoryCastReview from "./LocalStoryCastReview";
import LocalStoryQuestRoute from "./LocalStoryQuestRoute";
import LocalGardenAuthoring from "./LocalGardenAuthoring";
import LocalStoryMotionAuthoring from "./LocalStoryMotionAuthoring";
import LocalStoryDialogueAuthoring from "./LocalStoryDialogueAuthoring";
import LocalStoryStaging from "./LocalStoryStaging";
import LocalStoryMontage from "./LocalStoryMontage";
import LocalStoryMotionDeck from "./LocalStoryMotionDeck";
import LocalStoryCostumeAuthoring from "./LocalStoryCostumeAuthoring";
import LocalStoryPortraitAuthoring from "./LocalStoryPortraitAuthoring";
import LocalStoryLevelAuthoring from "./LocalStoryLevelAuthoring";
import LocalContourPlate from "./LocalContourPlate";
import LocalPerforatedPlate from "./LocalPerforatedPlate";
import OfflinePhotoStudio from "./OfflinePhotoStudio";
import LocalDecorativeTurntable from "./LocalDecorativeTurntable";
import LocalSilhouetteVolume from "./LocalSilhouetteVolume";
import LocalOrthographicEnvelope from "./LocalOrthographicEnvelope";

type StudioProps = Omit<ComponentProps<typeof LocalPrimitivePlan>, "voiceInput" | "onVoiceInputUsed"> & {
  stackedShelfVoice?: ComponentProps<typeof LocalStackedShelf>["voiceDraft"];
  onStackedShelfVoiceUsed?: ComponentProps<typeof LocalStackedShelf>["onVoiceDraftUsed"];
  contourVoiceSource?: ReviewedTranscript | null;
  shelfVoiceInput: ComponentProps<typeof LocalDeskShelf>["voiceInput"];
  onShelfVoiceInputUsed: ComponentProps<typeof LocalDeskShelf>["onVoiceInputUsed"];
  primitiveVoiceInput: ComponentProps<typeof LocalPrimitivePlan>["voiceInput"];
  onPrimitiveVoiceInputUsed: ComponentProps<typeof LocalPrimitivePlan>["onVoiceInputUsed"];
};

export default function LocalImageStudio({ shelfVoiceInput, onShelfVoiceInputUsed,
  primitiveVoiceInput, onPrimitiveVoiceInputUsed, contourVoiceSource, stackedShelfVoice, onStackedShelfVoiceUsed, ...plan }: StudioProps) {
  return <>
    <LocalDeskShelf voiceInput={shelfVoiceInput} onVoiceInputUsed={onShelfVoiceInputUsed} />
    <LocalBookmarkVariants blocked={plan.blocked} />
    <LocalFurnitureContact blocked={plan.blocked} />
    <LocalFurnitureTravel blocked={plan.blocked} />
    <LocalHingedBoxMotion blocked={plan.blocked} />
    <LocalBoxedBookshelf blocked={plan.blocked} />
    <LocalStackedShelf blocked={plan.blocked} voiceDraft={stackedShelfVoice} onVoiceDraftUsed={onStackedShelfVoiceUsed} />
    <LocalPrimitivePlan voiceInput={primitiveVoiceInput} onVoiceInputUsed={onPrimitiveVoiceInputUsed} {...plan} />
    <LocalContourPlate voiceSource={contourVoiceSource} blocked={plan.blocked} />
    <LocalPerforatedPlate blocked={plan.blocked} />
    <LocalWindowPreview />
    <LocalGlbPreview blocked={plan.blocked} />
    <LocalSkinnedCharacterPreview blocked={plan.blocked} />
    <LocalStoryCastReview blocked={plan.blocked} />
    <LocalStoryQuestRoute blocked={plan.blocked} />
    <LocalStoryPackageReview blocked={plan.blocked} />
    <LocalGardenAuthoring blocked={plan.blocked} />
    <LocalStoryMotionAuthoring blocked={plan.blocked} />
    <LocalStoryDialogueAuthoring blocked={plan.blocked} />
    <LocalStoryStaging blocked={plan.blocked} />
    <LocalStoryMontage blocked={plan.blocked} />
    <LocalStoryMotionDeck blocked={plan.blocked} />
    <LocalStoryCostumeAuthoring blocked={plan.blocked} />
    <LocalStoryPortraitAuthoring blocked={plan.blocked} />
    <LocalStoryLevelAuthoring blocked={plan.blocked} />
    <OfflinePhotoStudio />
    <LocalOrthographicEnvelope />
    <LocalSilhouetteVolume />
    <LocalDecorativeTurntable blocked={plan.blocked} />
  </>;
}
