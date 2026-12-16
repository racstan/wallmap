export const INSTRUCTIONS = `Wallmap is a local wall of Images. A Wall is an infinite canvas kept in one .wallmap file.
Everything on a Wall is an Image (x, y, width, height, z-order, Caption, Description). An Image with no picture is a Placeholder Image:
the app draws its Caption on a coloured tile. Give it a picture later (images picture) and its place, size, Stack and Links stay.
The Caption is the short title; the Description is the longer text. A picture may be a still, an animated GIF or WebP, or an MP4 or WebM video (always muted).
A Link is a directed arrow between two Images with an optional label and colour. A Stack is a named pile of Images that moves as one,
shows one Image on top, and can be fanned out and gathered. Positions are plain canvas numbers (y grows downward).
Every write is a Change by "mcp" and can be undone (history undo). An open dashboard updates live.
Open a Wall first (walls open or create); writes are refused until you do. Refer to Images by id or exact Caption.
Use batch for many writes at once: one Change, taken back by one undo. In a batch, "as" names a new Image or Stack so later ops can say @name.`;
