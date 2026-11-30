// Library data: every resource grouped by phase -> lesson. A phase unlocks the
// same way its lessons do (the previous phase must be complete); paid-gated
// lessons stay locked without access; and within a phase a lesson's handouts
// stay locked until the learner reaches that lesson (every earlier lesson in
// the phase complete), the same rule the course sidebar uses. URLs are
// presigned only when accessible.
import type { NextApiRequest, NextApiResponse } from 'next'
import { PrismaClient } from '@prisma/client'
import { getSession } from '@auth0/nextjs-auth0'
import { signDeep } from '../../lib/s3'
import {
  hasPaidAccess,
  getUnlockedCourseIds,
  getCompletedLessonIds,
  reachedLessonIds,
} from '../../lib/access'

const prisma = new PrismaClient()

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET'])
    return res.status(405).end(`Method ${req.method} Not Allowed`)
  }

  const session = await getSession(req, res)
  if (!session?.user) return res.status(401).json({ message: 'Unauthorized' })

  try {
    const courses = await prisma.course.findMany({
      include: {
        lessons: {
          include: { resources: { orderBy: { order: 'asc' } } },
          orderBy: [
            { displayOrder: { sort: 'asc', nulls: 'last' } },
            { id: 'asc' },
          ],
        },
      },
      orderBy: { id: 'asc' },
    })

    const paid = await hasPaidAccess(prisma, session.user)
    const unlocked = await getUnlockedCourseIds(prisma, session.user)
    const completed = await getCompletedLessonIds(prisma, session.user)

    const phases = courses.map((c: any) => {
      const phaseUnlocked = unlocked.has(c.id)
      // Computed over the phase's full lesson list (before the filter below
      // drops lessons without resources) so it matches the sidebar's order.
      const reached = reachedLessonIds(c.lessons || [], completed)
      const lessons = (c.lessons || [])
        .filter((l: any) => (l.resources || []).length > 0)
        .map((l: any) => {
          const paidLocked = !paid && l.isGatedLesson
          const notReached = !reached.has(l.id)
          const locked = !phaseUnlocked || paidLocked || notReached
          const lockReason = !phaseUnlocked
            ? 'phase'
            : paidLocked
            ? 'paid'
            : notReached
            ? 'progress'
            : null
          return {
            id: l.id,
            title: l.title,
            displayOrder: l.displayOrder,
            locked,
            lockReason,
            resources: (l.resources || []).map((r: any) => ({
              id: r.id,
              name: r.name,
              type: r.type,
              order: r.order,
              // Only expose (and presign) the URL when the learner can access it.
              url: locked ? null : r.url,
            })),
          }
        })
      return {
        id: c.id,
        title: c.title,
        unlocked: phaseUnlocked,
        lessons,
      }
    })

    return res.status(200).json(await signDeep(phases))
  } catch (error) {
    console.error('Error fetching library:', error)
    return res.status(500).json({ message: 'Error fetching library' })
  } finally {
    await prisma.$disconnect()
  }
}
