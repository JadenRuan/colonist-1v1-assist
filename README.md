# Colonist 1v1 Assist

Chrome extension that keeps count for you in 1v1 games on colonist.io and also advises you on starting placements. It reads the game log on the page and shows a small panel with:

- what your opponent is holding (each resource, plus their total)
- dev cards: how many each player bought, how many they haven't played yet, and which ones got played (Knight, Road Building, Year of Plenty, Monopoly) (This is mostly functional but some edge cases with Victory Points haven't been fixed yet)
- what's left in the bank, with bank and port trades counted, and how many dev cards are left in the deck
- your own hand too, so you can check the tracker against what you actually have
- at the start of a game, where to put your starting settlements. It reads the board off the screen when you press a shortcut (see below)

![The panel next to a game log](docs/preview.png)

(The screenshot is from the test page, which fakes the Colonist log. That's why the icons look different.)

This is an unofficial fan project. It isn't affiliated with or endorsed by Colonist.

## Install
It's not on the Chrome Web Store because I don't want to pay the 5$ fee but if there's enough interest I'll put it on there.

Instructions:
1. Get the code: on GitHub click Code, then Download ZIP, and unzip it (or clone the repo)
2. Go to `chrome://extensions`
3. Turn on Developer mode (top right)
4. Click "Load unpacked" and pick the folder with `manifest.json` in it
5. Open colonist.io, or reload it if it was already open, and start a 1v1 game

The panel shows up once the game log is on screen. You won't see anything in the lobby.

## Using it

- Drag the panel by its title bar. The little arrow collapses it. It remembers where you left it.
- It figures out which player is you the first time someone gets robbed ("You stole ... from Bob") and remembers your username after that. Until then each player has a "This is me" button. If it remembered the wrong name, click "Not you? Swap players".
- "Rescan" forgets everything and reads the log again from the top.
- "Copy debug info" copies what the tracker read: the last 80 log lines the way it understood them, plus what it has been doing. If the numbers look wrong, start there.

The counts aren't guesses. In 1v1 every card that moves shows up in the log: dice rolls, builds, discards, bank trades, and both sides of every steal, because you're always one of the two players involved.

### Starting spots

When a new game starts, the panel shows a small blank map. Once the board is on screen, press **Alt+Shift+B** (Option+Shift+B on a Mac), or click the extension's icon in Chrome's toolbar. The extension takes a screenshot of the tab, reads the hexes, numbers and ports off it, and fills in the map. The panel hides for a split second while the screenshot is taken, so it can't cover anything.

Why a key and not automatic: Colonist draws the board as a picture, so a screenshot is the only way to see it, and Chrome only lets an extension take one right after you press its shortcut or click its icon. If the key and the icon both do nothing, or the icon shows a red "!", reload the Colonist tab. Tabs that were open when the extension was installed or updated can't receive the screenshot. If only the key does nothing, another extension may have it, so set a different one at `chrome://extensions/shortcuts`. To have the icon handy, pin it from the puzzle-piece menu.

If it gets something wrong, press the key again. You can't fix the map by hand. Anything it couldn't read shows up as a `?`, and there are no suggestions until it has all 19 hexes (it can do without the ports).

#### Using the rankings

Once the board is in, you get three suggestions for the settlement that's about to go down. The bold line at the top says whose it is ("Your 1st settlement", or "Pick 1 of 4" if it doesn't know yet). It gives suggestions on your opponent's turn too, so you can see which spots they'll probably want.

The yellow circles 1, 2 and 3 on the map match the list underneath, and 1 is the best. A line in the list looks like this:

> **1** &nbsp; **11 pips** Grain 6, Brick 5, Ore 3

- Pips are the dots under the numbers on the board. Each one is a 1 in 36 chance, so 11 pips means 11 of the 36 possible rolls pay you something (a bit fewer if two of the hexes share a number).
- After that come the hexes the corner touches, best number first.
- Underneath it may mention a port, or which resources you'd still be missing ("with the 1st: no Wool", "together: all 5 resources").
- "Likely end of setup" is a guess at how many pips each player ends up with if you both keep taking good spots.

Step by step:

1. Read the board with the shortcut and check the map against it.
2. Pick one of the three and place your settlement in Colonist. If 1 is close to 2 or 3, go with whichever suits how you like to play.
3. Click that same corner on the panel's map. The log says when someone places a settlement but not where, so you have to mark it.
4. Do the same for your opponent's settlements. The panel asks for each one ("Click Bob's 1st settlement on the map") and the rankings update after every click. If you skip one, it may suggest a spot that's already taken.
5. Keep going until all four settlements are down. Then the whole section goes away.

If you go second, you place both settlements in a row. Each suggestion then has a "then" line with the spot for your second one, and the map shows a dashed ring for the one that goes with suggestion 1. Plan them as a pair.

Clicked the wrong corner? Click it again to remove it, or use "Clear marked spots" to start over. Corners right next to a marked settlement can't be picked. If the panel warns that the starting cards don't match, a settlement is marked in the wrong place or the board was misread. "Hide" closes the helper for this game.

#### How it ranks them

Each corner is scored on the dice rolls it pays out on (pips), weighted by how scarce each resource is on this board, with a bonus for a spread of resources and numbers and for ports. For the second settlement it looks at what the two give you together. For the first three picks it also looks ahead at what the other player can take next, which is why a slightly lower-pip corner sometimes comes out on top. It's a rule of thumb, not a solver, and it ignores roads and expansion room.

## Limitations

- 1v1 only. With 3 or more players you can't see what gets stolen between the other players, so exact counts aren't possible. The panel says so and gets out of the way.
- English only. It reads the log as text, so Colonist has to be set to English.
- The log has to be visible. If the window is narrow, Colonist tucks the log behind a tab and tracking stops until you open it again.
- It sometimes scrolls the log on you. Colonist only keeps the rows near the visible part of the log in the page. If rows got missed (you joined mid-game, reloaded, or left the mouse sitting on the log while new rows came in), the extension scrolls the log to read them and then puts it back. You'll see it flick for a moment.
- If there's a warning in the panel, the count might be off. Either some log lines couldn't be read, a line that moves cards wasn't understood, or the log contradicted the count (say, someone paid with a card the tracker didn't think they had). Rescan fixes it when the cause was missed rows.

It makes no network requests. The only things it saves are your Colonist username and where the panel sits, both in Chrome's extension storage. The screenshot is read on your computer and thrown away, and the board is forgotten when the game ends.

## Is this allowed/bannable?
Colonist's community guidelines ban extensions that show "hidden information". I personally don't interpret a card counter or placement advisor as showing "hidden information". I've personally used this for hundreds of games and never been banned but use at your own risk.

## How it's put together

- `src/logreader.js` finds the game log and turns each row into a line of text, with icons swapped for tokens (`Bob got [lumber] [brick]`). It also notices missing rows and scrolls to read them, and spots when a new game has started.
- `src/tracker.js` is the logic, with no page access. Lines in, hands and bank and dev card counts out. It replays the whole log each time, so the numbers can't drift. It also notes who placed each setup settlement.
- `src/advisor.js` is the starting-spot helper, also with no page access: the board layout and scoring corners.
- `src/boardreader.js` reads the board off a screenshot: finds the number tokens, fits the hex grid to them, then reads the colours, the dots and digits on each token, and the ports. Pixels in, board out.
- `src/background.js` takes the screenshot when you press the shortcut or click the icon, and hands it to the page.
- `src/panel.js` is the panel. It sits in a shadow root so the page's CSS can't touch it.
- `src/content.js` wires those together and remembers your name and the panel position.

## Found a bug?

Open an issue. The most useful thing to attach is the output of "Copy debug info" from a game where it went wrong. Heads up: that output has the player names from your game in it, so swap those out first if you'd rather not post them.

## License

MIT, see [LICENSE](LICENSE).
