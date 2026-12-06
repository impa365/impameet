import { z } from 'zod';
import { db } from '@/server/db';
import { notFound } from '@/server/errors';
import { readerUser } from '@/server/guard';
import { handle, json } from '@/server/http';
import { minutesText } from '@/server/insights/reports';
import { historyChatText, historyDetail, historySpeechText } from '@/server/history/service';

export const dynamic = 'force-dynamic';

const sessionId = z.string().uuid();

async function idOf(params: Promise<{ id: string }>): Promise<string> {
  const id = sessionId.safeParse((await params).id);
  if (!id.success) throw notFound('Reunião não encontrada');
  return id.data;
}

function textFile(text: string, name: string): Response {
  return new Response(text, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="reuniao.txt"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'private, no-store',
    },
  });
}

/** One saved meeting, or `?format=chat|speech` for a plain-text download. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return handle(async () => {
    const user = await readerUser();
    const id = await idOf(params);
    const format = new URL(req.url).searchParams.get('format');
    if (format === 'chat' || format === 'speech' || format === 'report') {
      const sql = db();
      const detail = await historyDetail(sql, user, id);
      const text =
        format === 'chat'
          ? await historyChatText(sql, user, id)
          : format === 'speech'
            ? await historySpeechText(sql, user, id)
            : historyReportText(detail);
      const label = format === 'chat' ? 'Chat' : format === 'speech' ? 'Transcricao' : 'Ata';
      const date = new Date(detail.startedAt).toISOString().slice(0, 10);
      return textFile(
        text,
        `${label} ${detail.roomName.replace(/[^\p{L}\p{N} _-]/gu, '').trim()} ${date}.txt`,
      );
    }
    return json({ session: await historyDetail(db(), user, id) });
  });
}

function historyReportText(detail: Awaited<ReturnType<typeof historyDetail>>): string {
  const report = detail.reports[0];
  if (!report || !report.minutes) throw notFound('Relatório não encontrado');
  return minutesText({
    roomName: detail.roomName,
    startedAt: new Date(detail.startedAt),
    endedAt: detail.endedAt ? new Date(detail.endedAt) : new Date(),
    participants: report.participants,
    minutes: report.minutes,
    workspace: null,
  });
}
