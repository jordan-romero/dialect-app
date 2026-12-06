# Audio still needed

Everything on this page is blocking an exercise.

> **Renumbered Nov 2026.** Scott renamed modules 13–19 in Drive (13a→13,
> 13b→14, 13c→15, 14a→16, 14b→17, 15→18, Outro→19). Paths and filenames below
> use the new names; S3 still holds the old folders too.

**Nov 2026 batch attached.** Scott and Krista's Nov 14–23 uploads (14A, 16B,
8C ORANGE, 2B "Aired", the 4B.1 and 7C Flour re-records, and Krista's aɪ̆ and
ɛɚ̆) are on S3 and wired in. 16B is now registered as quiz 41 in Lesson 23.
What is left is below.

Compiled 2026-09-06 by auditing the Drive master content and the S3 bucket
against the course database; renamed 2026-11-07; updated 2026-11-29.

---

## 1. Recordings that don't exist anywhere

### 2B — Rhyming Words (4 words) — recorded Dec 2026

Scott uploaded Nuclear, Liar, Drier and Paired to `2B - Rhyming Words/` on
Dec 4. `scripts/apply-2026-12-beta-batch.mjs` attaches them to options 1276,
1277, 1278 and 1280 once `drive-to-s3.mjs` has copied
`scripts/manifests/2026-12-beta-batch.json`. The same batch adds Scott's 4B.2
"My Baby" re-record and the 17.1–17.14 Hamlet RP line clips.

### 6B Vowel Quadrilateral — Krista's [ɪ] (1 clip)

The quad plays Krista's 7B.Audio clips for every vowel except [ɪ]. She has
never recorded it: it is not on S3 (only Scott's `6B.Audio/ĭ.wav`,
`6E.Audio/ĭ.wav` and `MASTER IPA SOUNDS/SCOTT/ɪ.wav`) or in Drive. Until she
does, [ɪ] stays on Scott's `6B.Audio/ĭ.wav`. Drop her clip at
`7B.Audio/ɪ.mp3` and point `items` and `chartAudio` in
`data/vowelQuadData.json` at it.

### Monophthongs recorded, not yet used

Krista's and Scott's new [a] [e] [o] [ɒ] [ɔ] are on S3 under
`MASTER IPA SOUNDS/KRISTA/` and `MASTER IPA SOUNDS/SCOTT/`. Nothing references
them yet: they are for the reworked 6B Vowel Quadrilateral, which still has to
be built to match 7B.

### Replaced but kept

Re-records went to new keys so the old files stay for rollback:
`4B.Audio/4B.1.v2.mp3`, `Diphthongs & Triphtongs/audio/7C.Flour.v2.mp3`,
`7B.Audio/aɪ̆.v2.mp3`. 7B's ɛɚ̆ now plays Krista's `7B.Audio/ɛɚ̆.mp3` instead
of Scott's `7D.Audio/ɛɚ̆.wav`.

Lesson learned: before concluding a recording doesn't exist, sweep the audio
nothing references, on S3 and in Drive's `0. All Audio/`. "Nought" sat on S3
unreferenced since June.

## 2. Attached since this audit

All four sets are now on S3 and attached. Each was checked against its Drive
doc first, because a matching clip count is not a reason to attach audio — the
instruction has to ask for it.

| Set     | Clips | Exercise                            | Why it gets audio                                               |
| ------- | ----- | ----------------------------------- | --------------------------------------------------------------- |
| `8C.*`  | 19/20 | Simple Transcription (quiz 25)      | "Click the word to hear it pronounced"; ORANGE still unrecorded |
| `9C.*`  | 6     | Descriptive Transcription (quiz 27) | The clip _is_ the question — nothing to transcribe without it   |
| `CP2.C` | 6     | Hamlet's Advice 3 (quiz 38)         | "Play the provided sound clip, then choose…"                    |
| `7C`    | 1     | Match the Symbol (quiz 10)          | `aɪ̆ə̆`, found in an unreferenced folder                          |

9C and CP2.C are numbered rather than named, so the mapping was checked two
ways: the doc numbers its questions in the same order the seed holds them, and
clip size tracks phrase length across the whole set. Both hold. That is strong
but not the same as hearing them, so a listening pass is still worth doing.

---

## 3. Recordings that exist but are deliberately NOT attached

These sets are complete on S3 and were left unattached on purpose. Please don't
"fix" them without re-reading the doc first.

| Set     | Exercise                         | Why not                                                                          |
| ------- | -------------------------------- | -------------------------------------------------------------------------------- |
| `8A.*`  | Transcription Matching (quiz 22) | Instruction never mentions audio, and hearing "singing" answers Q8 outright      |
| `10C.*` | Stress Suprasegmentals (quiz 35) | The question _is_ which syllable is stressed; hearing it gives the answer away   |
| `CP1.E` | Corrections (Checkpoint 1)       | The learner must spot that `kɑts` is wrong by reading; hearing "cats" reveals it |

The rule, from Jordan: **read the instructions of the quizzes — if they don't
ask for audio, don't play it.** These three are the cases where a clip exists
and attaching it would quietly make the exercise easier than it should be.

While checking these, the answer keys for 10C (10/10) and CP2.C (6/6) were
verified against their docs. Both are correct.
