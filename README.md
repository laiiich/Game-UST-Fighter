# UST Fighter (COMP4021 Group Project)

A 2D fighting game with multiple characters, ultimates, throws, training mode, CPU battles, and online pairing (Socket.io).

## Run

From this folder:

```bash
npm install
npm start
```

Then open:

- http://localhost:8000

Notes:
- Online pairing requires the dev server above (for Socket.io).
- Single-player modes can also work by opening `index.html` directly, but pairing will not.

## Home Page Requirements (Accounts + Session + Pair Up)

- **Register**: create an account (stored in `localStorage`).
- **Sign in**: verifies username + password.
- **Session maintenance**: refresh the page; you stay signed in.
- **Player pair up (online)**: sign in first, then click **JOIN MATCHMAKING**.

To test pairing locally:
- Open the game in two tabs/windows (or two different browsers).
- Sign in with two different accounts.
- Click **JOIN MATCHMAKING** in both.

## Controls

Default controls are shown in-game. You can rebind keys in the Settings menu.

## Cheat Mode

Cheat mode is toggled by a secret key:
- Press `C` (or `F2`) to toggle cheat mode on/off.

Effect:
- When enabled, the opponent’s HP decreases quickly so the player can win easily.

Notes:
- Cheat mode is **disabled in online multiplayer** and **training** (no HP drain).
- A **CHEAT MODE** indicator appears in the HUD when it is active.

## Game Over Page (Stats + Ranking)

After a match ends, the Game Over overlay shows:
- Result + mode + duration
- Per-player statistics (damage dealt/taken, hits, guard breaks, max combo, blocks, parries, throws, ultimates)
- **Overall ranking** table

Ranking rules:
- Ranking data is stored in `localStorage`.
- Names like `CPU`, `Player 1/2`, `You`, and `Opponent` are not ranked.

## Tests / Build

```bash
npm test
npm run build
```
