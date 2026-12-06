// Bring the dev database in line with seed-data.json for the content that
// changed in 21aa336 ("Beta testing fixes from Scott and
// Krista's notes") but was never written to the database:
//
//   Quiz 1 (2B Rhyming)   three instruction lines: "Drag or click", and no
//                         "from the words below"
//   Quiz 24 (Module 8)    the connected-speech phrases as the sentence with
//                         the phrase underlined, e.g. "Hand me that {pop bottle}."
//                         instead of "“POP BOTTLE” as in “Hand me that pop bottle.”"
//   Quiz 25 (Module 8 Simple Transcription)  instructions say "the provided
//                         IPA keyboard", not "the provided symbol bank"
//
// (Quiz 23 from the same commit is scripts/underline-regional-options.mjs.)
//
// Each row is updated only if the database still has the text from before
// 21aa336, so a hand edit is reported rather than overwritten. All writes run
// in one transaction, and the script checks seed-data.json agrees with `to`.
// Re-running is a no-op.
//
// Run: node --env-file=.env scripts/sync-21aa336-text.mjs [--dry-run]

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')

const CHANGES = [
  {
    table: 'Quiz',
    id: 25,
    field: 'instructions',
    from: 'Transcribe the following words into the IPA using the provided symbol bank. Click the word to hear it pronounced. Once you’re done, click “reveal answer.”',
    to: 'Transcribe the following words into the IPA using the provided IPA keyboard. Click the word to hear it pronounced. Once you’re done, click “reveal answer.”',
  },
  {
    table: 'Question',
    id: 2,
    field: 'text',
    from: 'Select the three words that {do not rhyme} with the word “THOUGHT” in a General American dialect from the words below.',
    to: 'Select the three words that {do not rhyme} with the word “THOUGHT” in a General American dialect.',
  },
  {
    table: 'Question',
    id: 3,
    field: 'text',
    from: 'Drag the words in the word-bank below beneath their rhyming counterparts. Be careful, some words in the bank do not have a rhyming partner.',
    to: 'Drag or click the words in the word-bank below to place them beneath their rhyming counterparts. Be careful, some words in the bank do not have a rhyming partner.',
  },
  {
    table: 'Question',
    id: 4,
    field: 'text',
    from: 'Drag the words in the word-bank below beneath their rhyming counterparts.',
    to: 'Drag or click the words in the word-bank below to place them beneath their rhyming counterparts.',
  },
  {
    table: 'Question',
    id: 145,
    field: 'text',
    from: '“POP BOTTLE” as in “Hand me that pop bottle.”',
    to: 'Hand me that {pop bottle}.',
  },
  {
    table: 'Question',
    id: 146,
    field: 'text',
    from: '“SCOTT TOOK” as in “Scott took his time.”',
    to: '{Scott took} his time.',
  },
  {
    table: 'Question',
    id: 147,
    field: 'text',
    from: '“HE’S SO” as in “He’s so attractive.”',
    to: '{He’s so} attractive.',
  },
  {
    table: 'Question',
    id: 148,
    field: 'text',
    from: '“BUT IF” as in “...but if you mouth it…”',
    to: '...{but if} you mouth it…',
  },
  {
    table: 'Question',
    id: 149,
    field: 'text',
    from: '“GOT HER”, as in “I got her number.”',
    to: 'I {got her} number.',
  },
  {
    table: 'Question',
    id: 150,
    field: 'text',
    from: '“WANT TO”, as in “I want to go out.”',
    to: 'I {want to} go out.',
  },
  {
    table: 'Question',
    id: 151,
    field: 'text',
    from: '“GOING TO”, as in “I’m going to call them.”',
    to: 'I’m {going to} call them.',
  },
  {
    table: 'Question',
    id: 152,
    field: 'text',
    from: '“THAT YOU”, as in “I’m glad that you called.”',
    to: 'I’m glad {that you} called.',
  },
  {
    table: 'Question',
    id: 153,
    field: 'text',
    from: '“WOULD YOU”, as in “Would you hear me out?”',
    to: '{Would you} hear me out?',
  },
  {
    table: 'Question',
    id: 154,
    field: 'text',
    from: '“WHAT’RE”, as in “What are you doing?”',
    to: '{What are} you doing?',
  },
  {
    table: 'Question',
    id: 155,
    field: 'text',
    from: '“YOU’RE”, as in “You’re driving me insane!”',
    to: '{You’re} driving me insane!',
  },
]

const seed = JSON.parse(readFileSync(SEED, 'utf-8'))
const prisma = new PrismaClient()
const writes = []
const conflicts = []
const MODEL = { Question: 'question', Quiz: 'quiz' }
for (const c of CHANGES) {
  const seedRow = seed[c.table].find((r) => r.id === c.id)
  if (seedRow?.[c.field] !== c.to) {
    conflicts.push(
      `${c.table} ${c.id}.${c.field}: seed-data.json doesn't have the new text`,
    )
    continue
  }
  const row = await prisma[MODEL[c.table]].findUnique({ where: { id: c.id } })
  if (!row) conflicts.push(`${c.table} ${c.id}: not in the database`)
  else if (row[c.field] === c.to) continue
  else if (row[c.field] !== c.from)
    conflicts.push(
      `${c.table} ${c.id}.${c.field}: DB has ${JSON.stringify(row[c.field])}`,
    )
  else writes.push(c)
}

if (conflicts.length) {
  console.error('REFUSING TO WRITE:')
  conflicts.forEach((c) => console.error(`  ${c}`))
  await prisma.$disconnect()
  process.exit(1)
}

writes.forEach((w) =>
  console.log(`  ${w.table} ${w.id}.${w.field} = ${JSON.stringify(w.to)}`),
)
console.log(
  `\n${writes.length} writes, ${
    CHANGES.length - writes.length
  } already applied`,
)

if (DRY) console.log('--dry-run: nothing written')
else if (writes.length) {
  await prisma.$transaction(
    writes.map((w) =>
      prisma[MODEL[w.table]].update({
        where: { id: w.id },
        data: { [w.field]: w.to },
      }),
    ),
  )
  console.log('database updated (seed-data.json already had this text)')
}
await prisma.$disconnect()
