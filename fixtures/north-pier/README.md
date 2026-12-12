# North Pier Retail

North Pier Retail, its hiring team and its applicants are fictional. The [role brief](store-manager-brief.pdf), [Morgan Lau’s CV](morgan-lau-cv.pdf) and [24-second interview](opening-shift.mp3) follow the same Store manager application. The interview uses two synthetic voices. Its script, review and consent fields are part of the example.

## Check the handover

1. Run `npm run demo` and sign in as `lead` with `NorthPier-demo`.
2. Open **Interviews** and choose **Opening shift handover** for Morgan Lau. The transcript is marked **Reviewed**. Play **00:04** to hear how Morgan trained two cashiers, then **00:14** to hear who checked their work.
3. Choose **Interview debrief and follow-up** and then **Preview evidence**. Only Morgan’s two answers appear. Open the **0:14** link beside **A5** to return to the signed checklist passage in version 1. Press the timestamp to replay it.

The checklist is part of Morgan’s account. A useful follow-up is “What did the supervisor check before signing?” No microphone, speech model or provider account is needed to try this.

## Existing demos

The demo launcher uses `data/community-demo`. It adds the interview once to an older example when the North Pier marker, original application, names and management access still match. It leaves unmarked databases alone, including ones with similar names. Launching again preserves transcript edits and withdrawals. If you want a fresh example while keeping a changed workspace intact, run the demo from a separate clean copy of the project.

## Source and reuse

[The original dialogue and timestamps](opening-shift.json) are the source of the reviewed transcript and the recording. The script, renderer and rendered audio are distributed under the project’s [MIT license](../../LICENSE). Keep its notice with redistributed copies.

The [renderer](render-interview.py) runs [eSpeak NG 1.52.0](https://github.com/espeak-ng/espeak-ng/tree/1.52.0) locally. It uses the built-in formant variants `en+f2` for Ching Lam and `en-us+m3` for Morgan Lau. The build used for this clip disabled MBROLA. No external voice packs, system voices, participant recordings or hosted speech services were used.

eSpeak NG is licensed under GPL-3.0-or-later. [Section 2 of its license](https://github.com/espeak-ng/espeak-ng/blob/1.52.0/COPYING) covers when the license applies to output. [Original eSpeak author Jonathan Duddington’s explanation](https://sourceforge.net/p/espeak/discussion/538920/thread/c6944a60/) addresses reuse of generated speech. [LAME](https://lame.sourceforge.io/) is an LGPL-licensed MP3 encoder. The repository includes the resulting MP3 and our source files. Neither tool nor its voice data ships with the demo.

To regenerate the MP3, put `espeak-ng` 1.52.0 and `lame` 3.100 on your path. Run this from the repository root with Python 3. The command replaces `opening-shift.mp3` and leaves existing databases unchanged.

```sh
python3 fixtures/north-pier/render-interview.py
```

The renderer uses deterministic synthesis, leaves 100 ms before each spoken turn for seeking and encodes 22,050 Hz mono audio at 64 kbps. Tool builds can affect the encoded bytes. The bundled MP3 has SHA-256 `8541f0a173125e3af9e93d0fcf611dfd23b2ee735b146b95c99201670cfddc73`.
