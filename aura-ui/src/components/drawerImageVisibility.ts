import { createContext } from "react";

/** Keep the main editor mounted, but never keep a scoped voice draft in a hidden tab. */
export const DrawerImageVisibility = createContext(false);
