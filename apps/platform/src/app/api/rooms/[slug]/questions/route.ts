import { config } from '@/server/config';
import { db } from '@/server/db';
import { notFound, unauthorized } from '@/server/errors';
import { assertSameOrigin, clientIp, handle, json, readJson } from '@/server/http';
import { lk } from '@/server/livekit-client';
import { ROOM_TOKEN_HEADER } from '@/server/moderation/service';
import { answerQuestion, askQuestion, listQuestions } from '@/server/rooms/questions';
import { findRoom } from '@/server/rooms/service';
import { currentTenant, currentUser } from '@/server/request';
import { answerQuestionInput, questionInput, roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

async function loadRoom(params: Promise<{ slug: string }>) {
  const ctx = await currentTenant();
  if (!ctx) throw notFound('Organização não encontrada');
  const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
  if (!room) throw notFound('Sala não encontrada');
  return room;
}

/** The audience asks; the join token proves who is asking (guests have no session). */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    const room = await loadRoom(params);
    const input = await readJson(req, questionInput);
    const token = req.headers.get(ROOM_TOKEN_HEADER);
    if (!token) throw unauthorized('Entre na reunião para perguntar');
    const question = await askQuestion(db(), config(), lk(), room, token, input.question, clientIp(req));
    return json({ question }, 201);
  });
}

/** Moderators see the queue; everyone else sees their own questions and the public answers. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    const room = await loadRoom(params);
    return json(
      await listQuestions(
        db(),
        config(),
        lk(),
        room,
        await currentUser(),
        req.headers.get(ROOM_TOKEN_HEADER),
      ),
    );
  });
}

/** A moderator answers or hides a question. */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    const room = await loadRoom(params);
    const input = await readJson(req, answerQuestionInput);
    return json({
      question: await answerQuestion(
        db(),
        config(),
        lk(),
        room,
        await currentUser(),
        req.headers.get(ROOM_TOKEN_HEADER),
        input,
        clientIp(req),
      ),
    });
  });
}
