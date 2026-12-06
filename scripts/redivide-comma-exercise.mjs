// Module 14 "Distinct Features of RP in “Comma”" (quiz 43): one question per
// phrase line instead of 11 fixed-width chunks, ending at "headed for work."
//
// Before: 11 questions (432–442) cut every ~80 characters, mid-phrase
// ("…veterinary nurse who had been" / "working daily at…"), running on to
// "…in a dog or a goat."
// After: the 15 lines Jordan gave, from "Well, here's a story for you:" to
// "picked up her kit and headed for work." The RP answer key is the same
// transcription, split at the same words. "When she got there…" onwards is
// dropped from the exercise and becomes the start of the Extra challenge.
//
// Questions 432–442 are reused for lines 1–11 (text and answer key replaced);
// lines 12–15 are new questions. Guards: the current rows must be exactly the
// 11 expected ones, and the new lines joined back together must equal the
// current lines 1–7 joined together, for both the English and the RP, so no
// word is lost or changed. One transaction; seed-data.json is updated with
// the database's ids. Re-running is a no-op.
//
// Saved answers (UserAnswer) on these questions are left alone; they belong to
// the old line breaks, so clear them separately if wanted.
//
// Run: node --env-file=.env scripts/redivide-comma-exercise.mjs [--dry-run]

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')
const QUIZ_ID = 43
const REUSED_IDS = [432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442]
// The old questions whose words make up the new exercise.
const SOURCE_IDS = [432, 433, 434, 435, 436, 437, 438]

const LINES = [
  ["Well, here's a story for you:", 'wɛɫ hɪə̆z ə stɔɹĭ fɔ ju ‖'],
  ['Sarah Perry was a veterinary nurse', 'sɛɹə pɛɹĭ wəz ə ˈvɛtɹ̥ɪˌnɛɹĭ nɜs'],
  [
    'who had been working daily at an old zoo',
    'hu hæd bin wɜkɪŋ deɪ̆lĭ æt ən əʊ̆ɫd zu',
  ],
  [
    'in a deserted district of the territory,',
    'ɪn ə dɪzɜtɪd̚ ˈdɪstɹ̥ɪkt əv ðə ˈtɛɹɪˌtɹ̥ĭ |',
  ],
  [
    'so she was very happy to start a new job',
    'səʊ̆ ʃi wəz vɛɹĭ hæpĭ tʊ stɑt ə nɪ̆u d͡ʒɒb',
  ],
  [
    'at a superb private practice in north square',
    'æt ə sɪ̆uˈpɜb͜ pɹ̥aɪ̆vɪt pɹ̥æktɪs ɪn nɔθ skwɛː',
  ],
  ['near the Duke Street Tower.', 'nɪə̆ ðə dɪ̆uk stɹ̥it̚ taʊ̆ə̆ ‖'],
  ['That area was much nearer for her', 'ðæt ɛɹi.ə wəz mʌt͡ʃ nɪɹə fɔ hə'],
  ['and more to her liking.', 'ɹənd mɔ tʊ hɜ laɪ̆kɪŋ ‖'],
  [
    'Even so, on her first morning, she felt stressed.',
    'ivn̩ səʊ̆ | ɒn hə fɜst mɔnɪŋ ʃi fɛlt stɹ̥ɛst ‖',
  ],
  ['She ate a bowl of porridge,', 'ʃi eɪ̆t ə bəʊ̆ɫ əv pɔɹɪd͡ʒ |'],
  ['checked herself in the mirror', 't͡ʃɛkt həsɛɫf ɪn ðə mɪɹə'],
  ['and washed her face in a hurry.', 'ɹænd wɒʃt hə feɪ̆s ɪn ə hʌɹĭ ‖'],
  [
    'Then she put on a plain yellow dress and a fleece jacket,',
    'ðɛn ʃi pʊt ɒn ə pl̥eɪ̆n jɛləʊ̆ dɹɛs ənd ə flis d͡ʒækɪt |',
  ],
  [
    'picked up her kit and headed for work.',
    'pɪkt ʌp hə kɪt ænd hɛdɪd fə wɜk ‖',
  ],
]

const OLD_CHALLENGE = 'from “Sarah was sentimental” to the end'
const NEW_CHALLENGE = 'from “When she got there” to the end'

const squash = (parts) => parts.join(' ').replace(/\s+/g, ' ').trim()
// The stored key writes some marks as letter + combining mark (i + U+0306) and
// LINES may use the precomposed letter (ĭ); compare them in one form.
const same = (a, b) => a.normalize('NFD') === b.normalize('NFD')
const fail = async (msg) => {
  console.error(`REFUSING TO WRITE: ${msg}`)
  await prisma.$disconnect()
  process.exit(1)
}

const prisma = new PrismaClient()
const quiz = await prisma.quiz.findUnique({
  where: { id: QUIZ_ID },
  include: {
    questions: { orderBy: { id: 'asc' }, include: { answerOptions: true } },
  },
})
if (!quiz) await fail(`quiz ${QUIZ_ID} not found`)

const done =
  quiz.questions.length === LINES.length &&
  quiz.questions.every(
    (q, i) =>
      same(q.text, LINES[i][0]) &&
      q.answerOptions.length === 1 &&
      same(q.answerOptions[0].optionText, LINES[i][1]),
  ) &&
  quiz.instructions.includes(NEW_CHALLENGE)

const seed = JSON.parse(readFileSync(SEED, 'utf-8'))
const syncSeed = async () => {
  const fresh = await prisma.question.findMany({
    where: { quizId: QUIZ_ID },
    orderBy: { id: 'asc' },
    include: { answerOptions: { orderBy: { id: 'asc' } } },
  })
  const qIds = new Set(fresh.map((q) => q.id))
  const freshQuiz = await prisma.quiz.findUnique({ where: { id: QUIZ_ID } })
  seed.Quiz.find((q) => q.id === QUIZ_ID).instructions = freshQuiz.instructions
  // Replace this quiz's rows where they sit, so the rest of the file keeps
  // its order; rows not there yet go right after the quiz's last one.
  const splice = (rows, isOurs, freshRows) => {
    const at = rows.findLastIndex(isOurs)
    const kept = rows.filter((r) => !isOurs(r))
    const before = rows.slice(0, at + 1).filter((r) => !isOurs(r)).length
    return [...kept.slice(0, before), ...freshRows, ...kept.slice(before)]
  }
  seed.Question = splice(
    seed.Question,
    (q) => q.quizId === QUIZ_ID,
    fresh.map(({ answerOptions, ...q }) => q),
  )
  seed.AnswerOption = splice(
    seed.AnswerOption,
    (a) => qIds.has(a.questionId) || REUSED_IDS.includes(a.questionId),
    fresh.flatMap((q) => q.answerOptions),
  )
  writeFileSync(SEED, JSON.stringify(seed, null, 2) + '\n')
}

if (done) {
  console.log('already applied')
  if (!DRY) await syncSeed()
  await prisma.$disconnect()
  process.exit(0)
}

// Current state must be the 11 old chunks, each with one correct option.
const ids = quiz.questions.map((q) => q.id)
if (JSON.stringify(ids) !== JSON.stringify(REUSED_IDS))
  await fail(`quiz ${QUIZ_ID} has questions ${ids.join(', ')}`)
if (quiz.questions.some((q) => q.answerOptions.length !== 1))
  await fail('a question has more than one answer option')
if (!quiz.instructions.includes(OLD_CHALLENGE))
  await fail('the Extra challenge wording has changed')

const source = quiz.questions.filter((q) => SOURCE_IDS.includes(q.id))
const oldText = squash(source.map((q) => q.text))
const oldIpa = squash(source.map((q) => q.answerOptions[0].optionText))
// Cut the stored words at LINES' breaks, so what's written is the stored
// characters, then check each piece matches LINES and nothing is left over.
const cut = (all, col) => {
  const words = all.split(' ')
  let k = 0
  const pieces = LINES.map((line) => {
    const n = line[col].split(' ').length
    const piece = words.slice(k, k + n).join(' ')
    k += n
    return piece
  })
  return { pieces, leftover: words.slice(k) }
}
const texts = cut(oldText, 0)
const ipas = cut(oldIpa, 1)
if (texts.leftover.length || ipas.leftover.length)
  await fail('words left over after the last line')
for (const [i, line] of LINES.entries()) {
  if (!same(texts.pieces[i], line[0]))
    await fail(
      `line ${i + 1} English: stored ${JSON.stringify(texts.pieces[i])}`,
    )
  if (!same(ipas.pieces[i], line[1]))
    await fail(`line ${i + 1} RP: stored ${JSON.stringify(ipas.pieces[i])}`)
}
const PLAN = LINES.map((_, i) => [texts.pieces[i], ipas.pieces[i]])

const template = quiz.questions[0]
PLAN.forEach(([text, ipa], i) =>
  console.log(
    `  ${String(i + 1).padStart(2)}. ${
      REUSED_IDS[i] ? `Question ${REUSED_IDS[i]}` : 'new question'
    }: ${text}\n      ${ipa}`,
  ),
)
console.log(`  Quiz ${QUIZ_ID} Extra challenge: ${NEW_CHALLENGE}`)

if (DRY) {
  console.log('--dry-run: nothing written')
} else {
  await prisma.$transaction(
    async (tx) => {
      for (const [i, [text, ipa]] of PLAN.entries()) {
        const id = REUSED_IDS[i]
        if (id) {
          await tx.question.update({ where: { id }, data: { text } })
          const option = quiz.questions[i].answerOptions[0]
          await tx.answerOption.update({
            where: { id: option.id },
            data: { optionText: ipa },
          })
        } else {
          await tx.question.create({
            data: {
              text,
              questionType: template.questionType,
              quizId: QUIZ_ID,
              categories: template.categories,
              audioUrl: null,
              answerOptions: { create: [{ optionText: ipa, isCorrect: true }] },
            },
          })
        }
      }
      await tx.quiz.update({
        where: { id: QUIZ_ID },
        data: {
          instructions: quiz.instructions.replace(OLD_CHALLENGE, NEW_CHALLENGE),
        },
      })
    },
    { maxWait: 20000, timeout: 120000 },
  ) // remote DB: the 5s default is too short
  await syncSeed()
  console.log('database and prisma/seed-data.json updated')
}
await prisma.$disconnect()
