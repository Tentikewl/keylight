# Keylight

A light-up piano game for the browser. It lights the next key on a TuPTuP keyboard, waits for you to play it, scrolls the lyrics and keeps score.

- **Android or computer:** open the page in Chrome.
- **iPhone:** open the page in the Bluefy browser.

It reads Clone Hero, YARG and Rock Band-style songs (`.sng`, or folders with `notes.mid` or `notes.chart`) and ordinary MIDI files. Songs you add stay on your device. Only add songs you have the right to use.

The light commands were written for the TuPTuP TP-01 and have not been confirmed on other models.

## Changing it

Edit the files in `src/`, then run `node build.js` to rebuild `index.html`.
Tests: `node test/test.js`. Browser tests need Playwright: `cd test && node e2e.js && node ble.js`.

## Credits

The optional PartyKeys light format follows the [PartyKeys protocol](https://protocol.partykeys.org) and [OpenMidi](https://github.com/LinkyJayy/openmidi) (MIT licence).

## Recording reader

`capture.html` reads an iPhone or iPad sysdiagnose on the device itself and shows only the keyboard's Bluetooth messages. Nothing is uploaded. Test: `cd test && node capture.js`.
