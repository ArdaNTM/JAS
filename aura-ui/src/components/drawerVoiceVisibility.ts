import { createContext } from "react";

/** A hidden drawer tab stays mounted; only the selected voice tab may use pending local controls. */
export const DrawerVoiceVisibility = createContext(true);
