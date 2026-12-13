# Nami on the game (see-through overlay)

A tiny Electron app: a transparent, frameless, always-on-top window that shows only Nami
(the backend's `/desk` page) in a corner of the screen, with clicks passing through to the game.
The NAMI app keeps her voice and brain and mirrors what she does to this window.

- Start: 🪟 in NAMI → "On the game (see-through)". Or by hand: `npm install` then `npm start`
  here, with NAMI running.
- Ctrl+Alt+N: move mode (drag her; press again to give clicks back to the game).
- Ctrl+Alt+H: hide / show.
- Tray icon (right-click): corner, size, head-and-shoulders / full body, speech bubble, quit.
- Exclusive-fullscreen games cover every window. Use borderless or windowed mode.
- Settings live in Electron's userData folder (`settings.json`): corner, size, framing, position.
