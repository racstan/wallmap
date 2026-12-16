// Present only inside the Wallmap desktop app (apps/desktop/src/preload.ts); a plain browser has none.
interface WallmapDesktop {
  /** Asks where to save a new Wall (a save dialog); null when cancelled. */
  chooseNewWall(name: string): Promise<string | null>;
  /** Asks for an existing .wallmap file (an open dialog); null when cancelled. */
  chooseWallFile(): Promise<string | null>;
}
interface Window {
  wallmapDesktop?: WallmapDesktop;
}
