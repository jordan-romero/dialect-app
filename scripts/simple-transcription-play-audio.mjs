// Module 8 "Simple Transcription" (quiz 25): the instructions said "Click the
// word to hear it pronounced", but the word isn't clickable; there's a
// "Play Audio" button under it. Point the learner at the button instead.
//
// Writes the database and prisma/seed-data.json together, only if both still
// have the old sentence. Re-running is a no-op.
//
// Run: node --env-file=.env scripts/simple-transcription-play-audio.mjs [--dry-run]

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')
const QUIZ_ID = 25
// The first wording that went out, then the one it was briefly changed to.
const OLD = [
  'Click the word to hear it pronounced.',
  'Click the “Play Audio” button to hear the word pronounced.',
]
const NEW = 'Click the “Play Audio” button to hear the target word pronounced.'

const prisma = new PrismaClient()
const seed = JSON.parse(readFileSync(SEED, 'utf-8'))
const seedQuiz = seed.Quiz.find((q) => q.id === QUIZ_ID)
const quiz = await prisma.quiz.findUnique({ where: { id: QUIZ_ID } })

const stop = async (msg) => {
  console.error(`REFUSING TO WRITE: ${msg}`)
  await prisma.$disconnect()
  process.exit(1)
}
if (!quiz || !seedQuiz) await stop(`quiz ${QUIZ_ID} missing`)
if (quiz.instructions !== seedQuiz.instructions)
  await stop('seed-data.json differs from the database')

if (quiz.instructions.includes(NEW)) {
  console.log('already applied')
} else if (!OLD.some((o) => quiz.instructions.includes(o))) {
  await stop('instructions no longer contain the old sentence')
} else {
  const from = OLD.find((o) => quiz.instructions.includes(o))
  const next = quiz.instructions.replace(from, NEW)
  console.log(`  Quiz ${QUIZ_ID}.instructions = ${JSON.stringify(next)}`)
  if (DRY) console.log('--dry-run: nothing written')
  else {
    await prisma.quiz.update({
      where: { id: QUIZ_ID },
      data: { instructions: next },
    })
    seedQuiz.instructions = next
    writeFileSync(SEED, JSON.stringify(seed, null, 2) + '\n')
    console.log('database and prisma/seed-data.json updated')
  }
}
await prisma.$disconnect()
