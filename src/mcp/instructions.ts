export const INSTRUCTIONS = `Wallmap is a local board of Images. A Board is an infinite canvas kept in one .wallmap file.
Everything on a Board is an Image (x, y, width, height, z-order, Caption). An Image with no picture is a Placeholder Image:
the app draws its Caption on a coloured tile. Give it a picture later (images picture) and its place, size, Stack and Links stay.
A Link is a directed arrow between two Images with an optional label and colour. A Stack is a named pile of Images that moves as one,
shows one Image on top, and can be fanned out and gathered. Positions are plain canvas numbers (y grows downward).
Every write is a Change by "mcp" and can be undone (history undo). An open dashboard updates live.
Open a Board first (boards open or create); writes are refused until you do. Refer to Images by id or exact Caption.
Use batch for many writes at once: one Change, taken back by one undo. In a batch, "as" names a new Image or Stack so later ops can say @name.`;
