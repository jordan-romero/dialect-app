// Module 14 "Distinct Features of RP in Comma" (quiz 43): end the exercise at
// line 11 ("…a dog or a goat.") and offer the rest of the passage as an extra
// challenge, like Module 17's Hamlet exercise.
//
// From the BETA TESTING doc: 26 lines is too long. Scott: "we could end it at
// 'because normally you would only expect to see it in a dog or a goat.'
// However, I think we then need to give the option for an 'extra challenge'
// like we do in module 17, since we provide the full transcription answer PDF."
//
// Deletes questions 443–457 (lines 12–26) with their answer-key options and any
// saved learner answers on them (Jordan approved deleting the beta testers'
// answers, Dec 6 2026), and appends an "Extra challenge:" paragraph to the
// quiz instructions linking the Comma RP Answer Key PDF (resource 29).
//
// Checks every row against what it expects first and refuses to write if
// anything differs; all writes run in one transaction. Updates
// prisma/seed-data.json to match. Re-running is a no-op.
//
// Run: node --env-file=.env scripts/trim-comma-exercise.mjs [--dry-run]

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')

const QUIZ_ID = 43
const KEEP_LAST_ID = 442 // line 11
const DROP_IDS = Array.from({ length: 15 }, (_, i) => 443 + i) // lines 12–26
const ANSWER_KEY_RESOURCE_ID = 29

const OLD_INSTRUCTIONS =
  'Using your existing transcription of Comma Gets a Cure from the previous ' +
  'module, review your work and add in the distinctive features you’ve ' +
  'learned about within this module. Type each line in RP, then reveal the ' +
  'answer key for that line to check your work.'
const extraChallenge = (url) =>
  '\n\nExtra challenge: Transcribe the rest of the passage into RP, from ' +
  '“Sarah was sentimental” to the end, then check your work against the ' +
  `[Comma RP Answer Key](${url}) PDF.`

const data = JSON.parse(readFileSync(SEED, 'utf-8'))
const prisma = new PrismaClient()
const problems = []

const quiz = await prisma.quiz.findUnique({ where: { id: QUIZ_ID } })
const key = await prisma.resource.findUnique({
  where: { id: ANSWER_KEY_RESOURCE_ID },
})
if (!quiz) problems.push(`quiz ${QUIZ_ID} not found`)
if (!key || !/Comma RP Answer Key/.test(decodeURIComponent(key.url)))
  problems.push(
    `resource ${ANSWER_KEY_RESOURCE_ID} is not the Comma answer key`,
  )

const newInstructions = key ? OLD_INSTRUCTIONS + extraChallenge(key.url) : null
const instructionsDone = quiz?.instructions === newInstructions
if (quiz && !instructionsDone && quiz.instructions !== OLD_INSTRUCTIONS)
  problems.push(`quiz ${QUIZ_ID} instructions were edited by hand`)

const questions = await prisma.question.findMany({
  where: { quizId: QUIZ_ID },
  orderBy: { id: 'asc' },
})
const kept = questions.filter((q) => !DROP_IDS.includes(q.id))
const dropping = questions.filter((q) => DROP_IDS.includes(q.id))
if (kept.length !== 11 || kept.at(-1)?.id !== KEEP_LAST_ID)
  problems.push(`expected quiz ${QUIZ_ID} to keep questions 432–442`)
if (!kept.at(-1)?.text.endsWith('in a dog or a goat.'))
  problems.push(`question ${KEEP_LAST_ID} is not the "dog or a goat" line`)
const extra = await prisma.extraOption.count({
  where: { questionId: { in: DROP_IDS } },
})
if (extra) problems.push(`${extra} ExtraOption rows on lines 12–26`)

if (problems.length) {
  console.error('REFUSING TO WRITE:')
  problems.forEach((p) => console.error(`  ${p}`))
  await prisma.$disconnect()
  process.exit(1)
}

const answers = await prisma.userAnswer.count({
  where: { questionId: { in: DROP_IDS } },
})
const options = await prisma.answerOption.count({
  where: { questionId: { in: DROP_IDS } },
})
console.log(
  `delete ${dropping.length} questions (${
    dropping.map((q) => q.id).join(', ') || 'none'
  }), ${options} answer-key options, ${answers} saved answers`,
)
console.log(
  instructionsDone
    ? 'instructions already have the extra challenge'
    : 'append extra challenge to quiz 43 instructions',
)

// seed-data.json
const seedQuiz = data.Quiz.find((q) => q.id === QUIZ_ID)
const seedBefore = [data.Question.length, data.AnswerOption.length]
data.Question = data.Question.filter((q) => !DROP_IDS.includes(q.id))
data.AnswerOption = data.AnswerOption.filter(
  (o) => !DROP_IDS.includes(o.questionId),
)
data.ExtraOption = (data.ExtraOption ?? []).filter(
  (o) => !DROP_IDS.includes(o.questionId),
)
seedQuiz.instructions = newInstructions
const seedChanged =
  seedBefore[0] !== data.Question.length ||
  seedBefore[1] !== data.AnswerOption.length

if (DRY) {
  console.log(
    `seed-data.json: -${seedBefore[0] - data.Question.length} questions, ` +
      `-${seedBefore[1] - data.AnswerOption.length} options`,
  )
  console.log('--dry-run: nothing written')
} else {
  if (dropping.length || !instructionsDone) {
    await prisma.$transaction([
      prisma.userAnswer.deleteMany({ where: { questionId: { in: DROP_IDS } } }),
      prisma.answerOption.deleteMany({
        where: { questionId: { in: DROP_IDS } },
      }),
      prisma.question.deleteMany({ where: { id: { in: DROP_IDS } } }),
      prisma.quiz.update({
        where: { id: QUIZ_ID },
        data: { instructions: newInstructions },
      }),
    ])
  }
  if (seedChanged || dropping.length || !instructionsDone)
    writeFileSync(SEED, JSON.stringify(data, null, 2) + '\n')
  console.log('database and prisma/seed-data.json updated')
}
await prisma.$disconnect()
