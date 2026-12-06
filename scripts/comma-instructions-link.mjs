// Module 14 "Distinct Features of RP in “Comma”" (quiz 43): italicize the
// passage title and link "Comma Gets a Cure from the previous module" to the
// Module 13 handout it means, "Segmental RP Features of Comma" (resource 28).
//
// The link is the handout's S3 URL, like the Answer Key link already in these
// instructions: the lesson API presigns S3 links embedded in text (signDeep),
// so it opens for learners even though the bucket is private.
//
// Writes the database and prisma/seed-data.json together, only if both still
// have the expected old text. Re-running is a no-op.
//
// Run: node --env-file=.env scripts/comma-instructions-link.mjs [--dry-run]

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')
const QUIZ_ID = 43
const HANDOUT_ID = 28

const OLD =
  'Using your existing transcription of Comma Gets a Cure from the previous module,'
const NEW = (url) =>
  `Using your existing transcription of [_Comma Gets a Cure_ from the previous module](${url}),`

const prisma = new PrismaClient()
const seed = JSON.parse(readFileSync(SEED, 'utf-8'))
const quiz = await prisma.quiz.findUnique({ where: { id: QUIZ_ID } })
const handout = await prisma.resource.findUnique({ where: { id: HANDOUT_ID } })
const seedQuiz = seed.Quiz.find((q) => q.id === QUIZ_ID)

const fail = (msg) => {
  console.error(`REFUSING TO WRITE: ${msg}`)
  process.exit(1)
}
if (!quiz || !seedQuiz) fail(`quiz ${QUIZ_ID} missing`)
if (!handout?.url?.includes('Segmental%20RP%20Features%20of%20Comma.pdf'))
  fail(`resource ${HANDOUT_ID} isn't the Segmental RP Features of Comma PDF`)

const next = quiz.instructions.replace(OLD, NEW(handout.url))
if (quiz.instructions.includes(NEW(handout.url))) {
  if (seedQuiz.instructions !== quiz.instructions)
    fail('seed-data.json differs from the database')
  console.log('already applied')
} else {
  if (!quiz.instructions.includes(OLD))
    fail('database instructions changed; not touching them')
  if (seedQuiz.instructions !== quiz.instructions)
    fail('seed-data.json differs from the database')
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
