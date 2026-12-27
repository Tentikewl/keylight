# Keylight

A 3D rhythm game you play on a real light-up piano. Notes fly down a road through hell towards a burning portal that dances to the music. Keys on the piano light up orange when they are next and white when it is time, and good streaks set everything on fire.

- **iPhone:** open the page in the Bluefy browser.
- **Android or computer:** open the page in Chrome.

Made for the TuPTuP TS01, whose lights are confirmed working. The TP-01 commands are included but untested. You can also play on screen with no piano.

## Songs

The ten remixes in `songs/` are made for this game by the synthesiser in `src/music.js`. Nine arrange tunes whose composers died long ago (Grieg, Offenbach, Rossini, Beethoven, Bach, Pachelbel, Mozart, Leontovych, Rimsky-Korsakov) and one is original. No recordings are used.

You can add your own MP3s, Clone Hero, YARG and Rock Band-style songs (`.sng`, or folders with `notes.mid` or `notes.chart`) and MIDI files. An MP3 gets a chart made by listening to it, so expect rough edges. Songs you add stay on your device. Only add songs you have the right to use.

## Changing it

Run `npm install`, edit the files in `src/`, then run `npm run build` to rebuild `index.html`. After changing the music, `npm run audio` renders it again (needs Playwright and ffmpeg, takes a few minutes).

Tests: `node test/test.js` and `node test/music.js`. Browser tests need Playwright: `cd test && node game.js && node e2e.js && node ble.js && node ts01.js`.

## Credits

3D by [three.js](https://threejs.org) (MIT licence). Type is [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL Open Font License). The optional PartyKeys light format follows the [PartyKeys protocol](https://protocol.partykeys.org) and [OpenMidi](https://github.com/LinkyJayy/openmidi) (MIT licence).

## Recording reader

`capture.html` reads an iPhone or iPad sysdiagnose on the device itself and shows only the keyboard's Bluetooth messages. Nothing is uploaded. Test: `cd test && node capture.js`.
