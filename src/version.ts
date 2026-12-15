export const VERSION = "0.1.0";
declare const __WALLMAP_BUILD__: string | undefined;
/** Identifies one build, so `wallmap open` can replace a server left from an older one. */
export const BUILD: string = typeof __WALLMAP_BUILD__ === "string" ? __WALLMAP_BUILD__ : `dev-${VERSION}`;
