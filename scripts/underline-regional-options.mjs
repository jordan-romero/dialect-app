// Underline the target word in Module 8's "Regional Options" (quiz 23).
//
// prisma/seed-data.json has carried the `{word}` markup for these 12 sentences
// since 21aa336 ("I write with a {pen}."), and MultipleChoiceExercise renders
// `{...}` as an underline, but the markup was never written to the database,
// so learners saw plain sentences with nothing marking the word being tested.
//
// Each row is updated only if the database still holds the seed sentence with
// the braces removed, so a hand edit is reported rather than overwritten. All
// writes run in one transaction. Re-running is a no-op.
//
// Run: node --env-file=.env scripts/underline-regional-options.mjs [--dry-run]

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')
const QUIZ_ID = 23

const seed = JSON.parse(readFileSync(SEED, 'utf-8'))
const wanted = seed.Question.filter((q) => q.quizId === QUIZ_ID)

const prisma = new PrismaClient()
const rows = await prisma.question.findMany({
  where: { quizId: QUIZ_ID },
  select: { id: true, text: true },
})
const byId = new Map(rows.map((r) => [r.id, r]))

const writes = []
const conflicts = []
if (rows.length !== wanted.length) {
  conflicts.push(
    `quiz ${QUIZ_ID} has ${rows.length} questions in the database, ${wanted.length} in seed-data.json`,
  )
}
for (const q of wanted) {
  const row = byId.get(q.id)
  if (!row) {
    conflicts.push(`Question ${q.id}: not in the database`)
    continue
  }
  if (row.text === q.text) continue
  if (!q.text.includes('{') || row.text !== q.text.replace(/[{}]/g, '')) {
    conflicts.push(
      `Question ${q.id}: DB has ${JSON.stringify(
        row.text,
      )}, seed has ${JSON.stringify(q.text)}`,
    )
    continue
  }
  writes.push({ id: q.id, text: q.text })
}

if (conflicts.length) {
  console.error('REFUSING TO WRITE:')
  conflicts.forEach((c) => console.error(`  ${c}`))
  await prisma.$disconnect()
  process.exit(1)
}

writes.forEach((w) =>
  console.log(`  Question ${w.id}.text = ${JSON.stringify(w.text)}`),
)
console.log(
  `\n${writes.length} writes, ${wanted.length - writes.length} already applied`,
)

if (DRY) console.log('--dry-run: nothing written')
else if (writes.length) {
  await prisma.$transaction(
    writes.map((w) =>
      prisma.question.update({ where: { id: w.id }, data: { text: w.text } }),
    ),
  )
  console.log('database updated (seed-data.json already had this markup)')
}
await prisma.$disconnect()
