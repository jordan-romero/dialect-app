// // pages/api/courses.ts

// import type { NextApiRequest, NextApiResponse } from 'next'
// import { PrismaClient } from '@prisma/client'

// const prisma = new PrismaClient()

// export default async function handler(
//   req: NextApiRequest,
//   res: NextApiResponse,
// ) {
//   if (req.method === 'GET') {
//     try {
//       const courses = await prisma.course.findMany({
//         include: {
//           lessons: true,
//         },
//       })

//       res.status(200).json(courses)
//     } catch (error) {
//       res.status(500).json({ message: 'Error fetching courses', error })
//     }
//   } else {
//     res.setHeader('Allow', ['GET'])
//     res.status(405).end(`Method ${req.method} Not Allowed`)
//   }
// }
// pages/api/courses.ts

import type { NextApiRequest, NextApiResponse } from 'next'
import { PrismaClient } from '@prisma/client'
import { getSession } from '@auth0/nextjs-auth0'
import { signDeep } from '../../lib/s3'
import {
  hasPaidAccess,
  gateLessonFull,
  getUnlockedCourseIds,
} from '../../lib/access'

const prisma = new PrismaClient()
const COURSE_URL_TTL = 6 * 60 * 60 // seconds

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method === 'GET') {
    const session = await getSession(req, res)
    if (!session?.user) {
      res.status(401).json({ message: 'Unauthorized' })
      return
    }
    try {
      const courses = await prisma.course.findMany({
        include: {
          lessons: {
            include: {
              resources: {
                orderBy: {
                  order: 'asc',
                },
              },
              quiz: {
                orderBy: {
                  order: 'asc',
                },
                // Only to work out hasAudio below; stripped before sending.
                include: {
                  questions: {
                    select: {
                      audioUrl: true,
                      answerOptions: { select: { audioUrl: true } },
                    },
                  },
                },
              },
            },
            orderBy: [
              { displayOrder: { sort: 'asc', nulls: 'last' } },
              { id: 'asc' },
            ],
          },
        },
        orderBy: {
          id: 'asc',
        },
      })

      const email = session.user.email
      const paid = await hasPaidAccess(prisma, session.user)
      const unlockedCourses = await getUnlockedCourseIds(prisma, session.user)
      // Each quiz says whether any question or answer has audio (the lesson
      // shows a sound icon by its title); the questions themselves stay out.
      courses.forEach((c: any) =>
        (c.lessons || []).forEach((l: any) => {
          l.quiz = (l.quiz || []).map(({ questions, ...quiz }: any) => ({
            ...quiz,
            hasAudio: (questions || []).some(
              (q: any) =>
                !!q.audioUrl ||
                (q.answerOptions || []).some((o: any) => !!o.audioUrl),
            ),
          }))
        }),
      )
      const gated = courses.map((c: any) => {
        const phaseUnlocked = unlockedCourses.has(c.id)
        return {
          ...c,
          unlocked: phaseUnlocked,
          lessons: (c.lessons || []).map((l: any) =>
            gateLessonFull(l, { paidAccess: paid, phaseUnlocked }),
          ),
        }
      })
      // The dashboard fetches this once and keeps it for the whole sitting,
      // so the default 1h links went stale mid-session (a handout opened
      // after an hour came up empty until a refresh re-signed it).
      res.status(200).json(await signDeep(gated, COURSE_URL_TTL))
    } catch (error) {
      console.error('Error fetching courses:', error)
      res.status(500).json({ message: 'Error fetching courses' })
    } finally {
      await prisma.$disconnect()
    }
  } else {
    res.setHeader('Allow', ['GET'])
    res.status(405).end(`Method ${req.method} Not Allowed`)
  }
}
